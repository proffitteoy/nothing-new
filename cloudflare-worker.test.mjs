import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { runInNewContext } from "node:vm"
import ts from "typescript"

const source = ts.transpileModule(
  readFileSync(new URL("./cloudflare-worker.mjs", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText

function runtime(pages = {}, cache) {
  const actors = new Map()
  const states = new Map()
  const legacy = new Map()
  const contexts = []
  let legacyWrites = 0
  let legacyReads = 0
  let handler = async () => new Response("ok")
  class Base {
    constructor(ctx, env) {
      this.ctx = ctx
      this.env = env
    }
  }
  const exports = {}
  runInNewContext(source, {
    exports,
    caches: { default: cache },
    Response,
    Request,
    URL,
    TextEncoder,
    TextDecoder,
    ArrayBuffer,
    Uint8Array,
    Map,
    require(name) {
      if (name === "cloudflare:workers") return { DurableObject: Base, WorkerEntrypoint: Base }
      if (name === "./.open-next/site-pages.json") return { default: pages }
      if (name === "./.open-next/worker.js")
        return {
          default: {
            fetch: (request, env, ctx) => {
              contexts.push(ctx)
              return handler(request, env, ctx)
            },
          },
          DOQueueHandler: Base,
          DOShardedTagCache: Base,
          BucketCachePurge: Base,
        }
      throw new Error(`Unexpected dependency: ${name}`)
    },
  })
  let entry
  const root = {
    exports: { default: { fetch: (request) => entry.fetch(request) } },
    waitUntil() {},
  }
  const env = {
    SITE_CONTENT: {
      async getWithMetadata(key) {
        legacyReads++
        return structuredClone(legacy.get(key) ?? { value: null, metadata: null })
      },
      async put() {
        legacyWrites++
        throw new Error("KV daily write limit exceeded")
      },
    },
  }
  env.SITE_RUNTIME = {
    getByName(name) {
      if (!actors.has(name)) {
        let data = new Map()
        let failPut = false
        const storage = {
          async get(key) {
            if (Array.isArray(key))
              return new Map(
                key.filter((k) => data.has(k)).map((k) => [k, structuredClone(data.get(k))]),
              )
            return structuredClone(data.get(key))
          },
          async put(key, value) {
            for (const [k, v] of typeof key === "string" ? [[key, value]] : Object.entries(key)) {
              data.set(k, structuredClone(v))
              if (failPut) {
                failPut = false
                throw new Error("SQLite write failed")
              }
            }
          },
          async delete(keys) {
            for (const key of Array.isArray(keys) ? keys : [keys]) data.delete(key)
          },
          async transaction(callback) {
            const before = structuredClone(data)
            try {
              return await callback(storage)
            } catch (error) {
              data = before
              throw error
            }
          },
        }
        states.set(name, {
          failNextPut: () => {
            failPut = true
          },
          keys: () => [...data.keys()],
        })
        actors.set(name, new exports.SiteRuntime({ ...root, storage }, env))
      }
      return actors.get(name)
    },
  }
  entry = { fetch: (request) => new exports.default({ ...root }, env).fetch(request) }
  return {
    entry,
    env,
    states,
    legacy,
    contexts,
    setHandler: (next) => {
      handler = next
    },
    metrics: () => ({ legacyReads, legacyWrites }),
  }
}

test("package only public static pages, preserving full flight bytes and note redirects", (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "site-pages-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const app = path.join(dir, ".next/server/app")
  mkdirSync(path.join(app, "blog"), { recursive: true })
  const entry = {
    srcRoute: "/blog/[...path]",
    routeType: "page",
    compute: "static",
    response: "complete",
    initialRevalidateSeconds: false,
  }
  const routes = {
    "/blog/数学": entry,
    "/blog/old": entry,
    "/": { ...entry, srcRoute: "/" },
    "/projects": { ...entry, srcRoute: "/projects" },
    "/papers": { ...entry, srcRoute: "/papers", initialRevalidateSeconds: 60 },
    "/friends": { ...entry, srcRoute: "/friends", initialRevalidateSeconds: 60 },
    "/about": { ...entry, srcRoute: "/about" },
  }
  writeFileSync(path.join(dir, ".next/prerender-manifest.json"), JSON.stringify({ routes }))
  const headers = { "x-nextjs-prerender": "1", "x-nextjs-stale-time": "300" }
  writeFileSync(path.join(app, "blog/数学.meta"), JSON.stringify({ headers }))
  writeFileSync(path.join(app, "blog/数学.html"), "数学")
  const flight = new Uint8Array([0, 255, 1])
  writeFileSync(path.join(app, "blog/数学.rsc"), flight)
  writeFileSync(
    path.join(app, "blog/old.meta"),
    JSON.stringify({ status: 308, headers: { ...headers, location: "/chatter/new" } }),
  )
  writeFileSync(
    path.join(app, "about.meta"),
    JSON.stringify({ headers: { ...headers, "cache-control": "private" } }),
  )
  execFileSync(
    process.execPath,
    [fileURLToPath(new URL("./scripts/package-site-pages.mjs", import.meta.url))],
    {
      cwd: dir,
      windowsHide: true,
    },
  )
  const index = JSON.parse(readFileSync(path.join(dir, ".open-next/site-pages.json"), "utf8"))
  assert.deepEqual(index, {
    [encodeURI("/blog/数学")]: { id: 1, stale: "300" },
    "/blog/old": { status: 308, location: "/chatter/new" },
  })
  const asset = path.join(dir, ".open-next/assets/cdn-cgi/site-pages/1")
  assert.equal(readFileSync(asset + ".html.txt", "utf8"), "数学")
  assert.deepEqual(new Uint8Array(readFileSync(asset + ".rsc.txt")), flight)
})

test("static HTML, full RSC and redirects use the current deployment's private assets", async () => {
  const note = "/blog/" + encodeURIComponent("数学")
  const app = runtime({
    [note]: { id: 7, stale: "300" },
    "/blog": { status: 307, location: note },
  })
  app.env.ASSETS = {
    async fetch(url, init) {
      const req = new Request(url, init)
      assert.equal(req.headers.has("cookie"), false)
      if (req.headers.get("if-none-match") === '"known"') return new Response(null, { status: 304 })
      return new Response(req.method === "HEAD" ? null : url.pathname, {
        headers: { "Content-Type": "text/plain", ETag: '"known"' },
      })
    },
  }
  const url = "https://site.test" + note
  const html = await app.entry.fetch(new Request(url, { headers: { Cookie: "color=red" } }))
  assert.equal(await html.text(), "/cdn-cgi/site-pages/7.html.txt")
  assert.equal(html.headers.get("content-type"), "text/html; charset=utf-8")
  assert.equal(html.headers.get("etag"), '"known"')
  assert.match(html.headers.get("vary"), /RSC/)
  const rsc = await app.entry.fetch(
    new Request(url + "?_rsc=abc", { headers: { RSC: "1", "Next-Router-State-Tree": "[]" } }),
  )
  assert.equal(await rsc.text(), "/cdn-cgi/site-pages/7.rsc.txt")
  assert.equal(rsc.headers.get("content-type"), "text/x-component")
  assert.equal(rsc.headers.get("x-nextjs-stale-time"), "300")
  const redirect = await app.entry.fetch(new Request("https://site.test/blog"))
  assert.equal(redirect.status, 307)
  assert.equal(redirect.headers.get("location"), note)
  assert.equal((await app.entry.fetch(new Request(url, { method: "HEAD" }))).body, null)
  const conditional = await app.entry.fetch(
    new Request(url, { headers: { "If-None-Match": '"known"' } }),
  )
  assert.equal(conditional.status, 304)
  assert.equal(app.states.size, 0)
})

test("dynamic, preview, segment and missing asset requests keep Next semantics", async () => {
  const app = runtime({ "/about": { id: 1 } })
  let reads = 0
  app.env.ASSETS = {
    async fetch() {
      reads++
      return new Response("missing", { status: 404 })
    },
  }
  for (const request of [
    ...["/", "/projects", "/papers", "/api/search-index", "/about?q=x", "/about"].map(
      (path) => new Request("https://site.test" + path),
    ),
    ...[
      { method: "POST" },
      { headers: { "Next-Router-Segment-Prefetch": "/_tree", RSC: "1" } },
      { headers: { "x-prerender-revalidate": "test" } },
      { headers: { cookie: "__prerender_bypass=test" } },
      { headers: { authorization: "test" } },
    ].map((options) => new Request("https://site.test/about", options)),
  ])
    assert.equal(await (await app.entry.fetch(request)).text(), "ok")
  assert.equal(reads, 1)
  app.env.ASSETS.fetch = async () => {
    throw new Error("Asset service unavailable")
  }
  assert.equal(await (await app.entry.fetch(new Request("https://site.test/about"))).text(), "ok")
})

test("Free runtime executes Next inside a Durable Object and stores cache without KV writes", async () => {
  const app = runtime()
  app.setHandler(async (_request, env) => {
    assert.equal(await env.NEXT_INC_CACHE_KV.get("missing", "json"), null)
    await env.NEXT_INC_CACHE_KV.put("page", JSON.stringify({ html: "rendered" }))
    return Response.json(await env.NEXT_INC_CACHE_KV.get("page", "json"))
  })
  const result = await app.entry.fetch(new Request("https://site.test/papers"))
  assert.deepEqual(await result.json(), { html: "rendered" })
  assert.equal(app.states.has("request:/papers"), true)
  assert.equal(app.states.has("store:cache:page"), true)
  assert.deepEqual(app.metrics(), { legacyReads: 0, legacyWrites: 0 })
})

test("image optimizer reads dynamic sources within the same deployment without wrapping their ASSETS", async () => {
  const app = runtime()
  const staticReads = []
  app.env.ASSETS = {
    async fetch(request) {
      staticReads.push(new URL(request.url).pathname)
      return new Response("static image")
    },
  }
  app.setHandler(async (request, env) => {
    const url = new URL(request.url)
    if (url.pathname.startsWith("/_next/image")) {
      const source = new URL(url.searchParams.get("url"), url)
      return env.ASSETS.fetch(url.pathname.endsWith("/") ? new Request(source) : source)
    }
    assert.equal(env.ASSETS, app.env.ASSETS)
    if (url.pathname.startsWith("/assets/")) {
      return env.ASSETS.fetch(new Request(new URL("/avatar.jpg", url)))
    }
    return new Response("stored cover", { headers: { "Content-Type": "image/jpeg" } })
  })
  const cover = "/anime/blob/covers/123-abcdef123456.jpg"
  for (const optimizer of ["/_next/image", "/_next/image/"]) {
    const result = await app.entry.fetch(
      new Request(`https://preview.test${optimizer}?url=${encodeURIComponent(cover)}`),
    )
    assert.equal(await result.text(), "stored cover")
    assert.equal(result.headers.get("content-type"), "image/jpeg")
  }
  const legacy = await app.entry.fetch(
    new Request("https://preview.test/_next/image?url=%2Fassets%2Favatar.jpg"),
  )
  assert.equal(await legacy.text(), "static image")
  assert.deepEqual(staticReads, ["/avatar.jpg"])
  assert.equal(app.states.has(`request:${cover}`), true)
  assert.equal(app.states.has("request:/assets/avatar.jpg"), true)
  assert.equal(new Set(app.contexts).size, app.contexts.length)
})

test("optimizer keeps static images and unrelated or cross-origin paths on the real ASSETS binding", async () => {
  const app = runtime()
  const sources = []
  app.env.ASSETS = {
    async fetch(request) {
      sources.push(request.url)
      return new Response("static binding")
    },
  }
  app.setHandler((request, env) =>
    env.ASSETS.fetch(new URL(new URL(request.url).searchParams.get("url"), request.url)),
  )
  for (const path of [
    "/avatar.jpg",
    "/api/papers",
    "/anime/blob/snapshots/abcdef123456.json",
    "https://other.test/anime/blob/covers/123-abcdef123456.jpg",
  ]) {
    const response = await app.entry.fetch(
      new Request(`https://preview.test/_next/image?url=${encodeURIComponent(path)}`),
    )
    assert.equal(await response.text(), "static binding")
    assert.equal(sources.at(-1), new URL(path, "https://preview.test").href)
  }
  assert.equal(app.states.size, 0, "the optimizer runs at the edge")
})

test("edge cache separates formats and sizes and only reuses successful public assets", async () => {
  const cache = new Map()
  const app = runtime(
    {},
    {
      async match(key) {
        return cache.get(key)?.clone()
      },
      async put(key, value) {
        cache.set(key, value)
      },
    },
  )
  let calls = 0
  app.setHandler(async () => {
    calls++
    if (calls === 1) return new Response(null, { status: 503 })
    return new Response(String(calls), { headers: { "Content-Type": "image/jpeg" } })
  })
  const read = (w, accept = "image/webp") =>
    app.entry.fetch(
      new Request(`https://site.test/_next/image?url=%2Favatar.jpg&w=${w}&q=75`, {
        headers: { accept },
      }),
    )
  assert.equal((await read(128)).status, 503)
  assert.equal(await (await read(128)).text(), "2")
  assert.equal(await (await read(128)).text(), "2")
  assert.equal(await (await read(256)).text(), "3")
  assert.equal(await (await read(128, "image/jpeg")).text(), "4")
  assert.equal(cache.size, 3)
  assert.equal(app.states.size, 0)
  app.setHandler(async () =>
    Response.json(++calls, {
      headers: { "Cache-Control": "public, max-age=31536000, immutable" },
    }),
  )
  const get = async (path) =>
    (await app.entry.fetch(new Request("https://site.test" + path))).json()
  const snapshot = "/anime/blob/snapshots/abcdef123456.json"
  assert.equal(await get(snapshot), await get(snapshot))
  assert.notEqual(await get("/anime/latest.json"), await get("/anime/latest.json"))
  assert.notEqual(await get("/api/papers"), await get("/api/papers"))
  app.setHandler(async () => Response.json(++calls, { headers: { "Cache-Control": "private" } }))
  const other = "/anime/blob/snapshots/abcdef123457.json"
  assert.notEqual(await get(other), await get(other))
  assert.equal(cache.size, 4)
})

test("content reads legacy KV, then shares new binary data and metadata across request actors", async () => {
  const app = runtime()
  app.legacy.set("cover", { value: new Uint8Array([1, 2, 3]).buffer, metadata: { type: "old" } })
  const body = new Uint8Array(2 * 1024 * 1024 + 7)
  body[0] = 42
  body[body.length - 1] = 255
  let returnedMetadata
  app.setHandler(async (request, env) => {
    if (request.method === "PUT") {
      await env.SITE_CONTENT.put("cover", await request.arrayBuffer(), {
        metadata: { type: "image/png" },
      })
      return new Response("written")
    }
    const stored = await env.SITE_CONTENT.getWithMetadata("cover", { type: "arrayBuffer" })
    returnedMetadata = stored.metadata
    return new Response(stored.value)
  })
  const old = await app.entry.fetch(new Request("https://site.test/old-cover"))
  assert.deepEqual(new Uint8Array(await old.arrayBuffer()), new Uint8Array([1, 2, 3]))
  await app.entry.fetch(new Request("https://site.test/upload", { method: "PUT", body }))
  const updated = await app.entry.fetch(new Request("https://site.test/new-cover"))
  assert.deepEqual(new Uint8Array(await updated.arrayBuffer()), body)
  assert.deepEqual(returnedMetadata, { type: "image/png" })
  assert.deepEqual(app.states.get("store:content:cover").keys().sort(), ["0", "1", "meta"])
  assert.equal(app.metrics().legacyWrites, 0)
  assert.equal(new Set(app.contexts).size, 3)
})

test("deletion shadows legacy content and failed transactions preserve the published value", async () => {
  const app = runtime()
  app.legacy.set("reports", {
    value: new TextEncoder().encode('{"version":0}').buffer,
    metadata: null,
  })
  app.setHandler(async (request, env) => {
    if (request.method === "DELETE") await env.SITE_CONTENT.delete("reports")
    if (request.method === "PUT") await env.SITE_CONTENT.put("reports", await request.text())
    return Response.json(await env.SITE_CONTENT.get("reports", "json"))
  })
  await app.entry.fetch(
    new Request("https://site.test/reports", { method: "PUT", body: '{"version":1}' }),
  )
  app.states.get("store:content:reports").failNextPut()
  await assert.rejects(
    app.entry.fetch(
      new Request("https://site.test/reports", { method: "PUT", body: '{"version":2}' }),
    ),
    /SQLite write failed/,
  )
  assert.deepEqual(await (await app.entry.fetch(new Request("https://site.test/reports"))).json(), {
    version: 1,
  })
  assert.equal(
    await (
      await app.entry.fetch(new Request("https://site.test/reports", { method: "DELETE" }))
    ).json(),
    null,
  )
  assert.deepEqual(app.states.get("store:content:reports").keys(), ["meta"])
  assert.equal(new Set(app.contexts).size, app.contexts.length)
})
