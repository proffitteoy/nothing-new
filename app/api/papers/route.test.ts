import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import * as crypto from "node:crypto"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import ts from "typescript"
import type { PaperReport } from "../../../lib/papers"

const source = ts.transpileModule(readFileSync(new URL("./route.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const serverSource = ts.transpileModule(
  readFileSync(new URL("../../../lib/paper-reports-server.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText
const payload = (markdown = "revision A") => [{ path: "reports/2026-11-12.md", markdown }]
const readRequest = new Request("https://nothing-new.cn/api/papers")
const report = (introduction: string): PaperReport[] => [
  { date: "2026-11-12", introduction, conclusion: "", papers: [] },
]

function route(compile?: (value: unknown) => Promise<PaperReport[]>) {
  let stored = payload()
  let failWrite = false
  let compiles = 0
  let reads = 0
  let writes = 0
  let failRead = false
  let initialCache: unknown = null
  const revalidated: string[] = []
  const afterTasks: (() => Promise<void>)[] = []
  const env: Record<string, string> = {
    PAPERS_SYNC_SECRET: "test-only",
  }
  const exports = {} as typeof import("./route")
  const server = {} as typeof import("../../../lib/paper-reports-server")
  const context = {
    Response,
    Buffer,
    TextDecoder,
    URL,
    AbortSignal,
    fetch: async (url: URL) => {
      assert.ok(url.pathname === "/papers" || url.pathname === "/")
      await server.getInitialPaperReports()
      return new Response("Prepared page")
    },
    console: { error() {} },
    process: { env },
    require: (name: string): unknown => {
      if (name === "server-only") return {}
      if (name === "next/server")
        return { after: (task: () => Promise<void>) => afterTasks.push(task) }
      if (name === "node:crypto") return crypto
      if (name === "next/cache")
        return {
          unstable_cache: (load: () => Promise<unknown>) => async () => {
            if (!initialCache) initialCache = load()
            try {
              return await initialCache
            } catch (error) {
              initialCache = null
              throw error
            }
          },
          revalidateTag: (tag: string, profile: { expire: number }) => {
            assert.equal(tag, "paper-reports")
            assert.equal(profile.expire, 0)
            initialCache = null
            revalidated.push(tag)
          },
          revalidatePath: (path: string) => revalidated.push(path),
        }
      if (name.endsWith("paper-reports-server")) return server
      if (name.endsWith("tda-reports.json")) return { default: payload() }
      if (name.endsWith("/papers"))
        return {
          compilePaperReports: async (value: unknown) => {
            compiles++
            return compile
              ? compile(value)
              : report((value as ReturnType<typeof payload>)[0].markdown)
          },
        }
      if (name.endsWith("/blob"))
        return {
          hasBlobStorage: () => true,
          getBlobUrl: () => "cloudflare-kv://SITE_CONTENT/papers/reports.json",
          fetchBlob: async (pathname: string) => {
            assert.equal(pathname, "papers/reports.json")
            reads++
            if (failRead) return new Response(null, { status: 502 })
            return Response.json(stored)
          },
          putBlob: async (_pathname: string, value: string) => {
            writes++
            if (failWrite) throw new Error("write failed")
            stored = JSON.parse(value)
          },
        }
      throw new Error(`Unexpected dependency: ${name}`)
    },
  }
  runInNewContext(serverSource, { ...context, exports: server })
  runInNewContext(source, { ...context, exports })
  return {
    ...exports,
    POST: async (request: Request) => {
      const response = await exports.POST(request)
      for (const task of afterTasks.splice(0)) await task()
      return response
    },
    initial: server.getInitialPaperReports,
    revalidated,
    setSource: (value: ReturnType<typeof payload>) => {
      stored = value
    },
    failWrite: () => {
      failWrite = true
    },
    failRead: () => {
      failRead = true
    },
    recoverRead: () => {
      failRead = false
    },
    counts: () => ({ compiles, reads, writes }),
  }
}
const post = (value: unknown) =>
  new Request("http://localhost/api/papers", {
    method: "POST",
    headers: { authorization: "Bearer test-only", "content-type": "application/json" },
    body: JSON.stringify(value),
  })

test("concurrent GETs share compilation but each reads the latest site content and returns no-store", async () => {
  let finish!: (reports: PaperReport[]) => void
  const pending = new Promise<PaperReport[]>((resolve) => {
    finish = resolve
  })
  const api = route(() => pending)
  const first = api.GET(readRequest)
  const second = api.GET(readRequest)
  await new Promise(setImmediate)
  assert.deepEqual(api.counts(), { compiles: 1, reads: 2, writes: 0 })
  finish(report("revision A"))
  for (const response of await Promise.all([first, second])) {
    assert.equal(response.status, 200)
    assert.equal(response.headers.get("Cache-Control"), "no-store")
    assert.equal((await response.json()).reports[0].introduction, "revision A")
  }
})

test("a same-period Markdown correction is visible immediately and only one version is retained", async () => {
  const api = route()
  await api.GET(readRequest)
  await api.GET(readRequest)
  assert.equal(api.counts().compiles, 1)
  api.setSource(payload("revision B"))
  assert.equal((await (await api.GET(readRequest)).json()).reports[0].introduction, "revision B")
  await api.GET(readRequest)
  assert.equal(api.counts().compiles, 2)
  api.setSource(payload())
  await api.GET(readRequest)
  assert.deepEqual(api.counts(), { compiles: 3, reads: 5, writes: 0 })
})

test("a failed compilation is evicted and an unchanged source can retry", async () => {
  let attempts = 0
  const api = route(async () => {
    if (++attempts === 1) throw new Error("temporary compile failure")
    return report("recovered")
  })
  const failed = await api.GET(readRequest)
  assert.equal(failed.status, 502)
  assert.equal(failed.headers.get("Cache-Control"), "no-store")
  assert.equal((await (await api.GET(readRequest)).json()).reports[0].introduction, "recovered")
  assert.equal(api.counts().compiles, 2)
})

test("an older failed compilation cannot evict the current successful version", async () => {
  let reject!: (reason: Error) => void
  const old = new Promise<PaperReport[]>((_resolve, fail) => {
    reject = fail
  })
  const api = route(async (value) =>
    (value as ReturnType<typeof payload>)[0].markdown === "revision A" ? old : report("revision B"),
  )
  const first = api.GET(readRequest)
  await new Promise(setImmediate)
  api.setSource(payload("revision B"))
  assert.equal((await api.GET(readRequest)).status, 200)
  reject(new Error("old version failed"))
  assert.equal((await first).status, 502)
  assert.equal((await (await api.GET(readRequest)).json()).reports[0].introduction, "revision B")
  assert.equal(api.counts().compiles, 2)
})

test("POST validation compilation is reused by GET only after reading matching stored source", async () => {
  const api = route()
  assert.equal((await api.POST(post(payload("published revision")))).status, 200)
  assert.equal(
    (await (await api.GET(readRequest)).json()).reports[0].introduction,
    "published revision",
  )
  assert.deepEqual(api.counts(), { compiles: 2, reads: 2, writes: 1 })
  assert.deepEqual(api.revalidated, ["paper-reports", "/papers", "/api/search-index"])
})

test("a failed POST write cannot make GET serve an unpublished compiled revision", async () => {
  const api = route()
  api.failWrite()
  assert.equal((await api.POST(post(payload("unpublished")))).status, 502)
  assert.equal((await (await api.GET(readRequest)).json()).reports[0].introduction, "revision A")
  assert.deepEqual(api.counts(), { compiles: 2, reads: 1, writes: 1 })
  assert.deepEqual(api.revalidated, [], "failed publication must not invalidate the readable pages")
})

test("initial pages receive cached current reports, and publishing prepares the replacement", async () => {
  const api = route()
  api.setSource(payload("current week"))
  const first = await api.initial()
  assert.equal(first.reports[0].introduction, "current week")
  assert.ok(first.updatedAt > 0)
  assert.equal((await api.initial()).reports, first.reports)
  assert.deepEqual(api.counts(), { compiles: 1, reads: 1, writes: 0 })
  assert.equal((await api.POST(post(payload("next week")))).status, 200)
  const afterPublish = await api.initial()
  assert.equal(afterPublish.reports[0].introduction, "next week")
  assert.deepEqual(
    api.counts(),
    { compiles: 3, reads: 2, writes: 1 },
    "the visitor uses the version prepared during publication",
  )
})

test("an initial read failure returns retryable seed content without caching the failure", async () => {
  const api = route()
  api.failRead()
  assert.equal((await api.initial()).updatedAt, 0)
  api.recoverRead()
  api.setSource(payload("recovered current week"))
  const recovered = await api.initial()
  assert.equal(recovered.reports[0].introduction, "recovered current week")
  assert.ok(recovered.updatedAt > 0)
  assert.equal(api.counts().reads, 2)
})

test("POST rejects unauthorized and oversized streams before compiling or writing", async () => {
  const unauthorized = route()
  const request = post(payload())
  request.headers.set("authorization", "Bearer invalid")
  const denied = await unauthorized.POST(request)
  assert.equal(denied.status, 401)
  assert.doesNotMatch(await denied.text(), /test-only/)
  assert.deepEqual(unauthorized.counts(), { compiles: 0, reads: 0, writes: 0 })

  for (const contentLength of [null, "10"]) {
    const api = route()
    let pulls = 0
    let cancelled = false
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulls++
          controller.enqueue(new Uint8Array(pulls === 1 ? 1_000_000 : 1_000_001))
        },
        cancel() {
          cancelled = true
        },
      },
      { highWaterMark: 0 },
    )
    const headers: Record<string, string> = {
      authorization: "Bearer test-only",
      "content-type": "application/json",
    }
    if (contentLength) headers["content-length"] = contentLength
    const streamed = new Request("http://localhost/api/papers", {
      method: "POST",
      headers,
      body,
      duplex: "half",
    } as RequestInit & { duplex: "half" })
    assert.equal((await api.POST(streamed)).status, 413)
    assert.equal(pulls, 2)
    assert.equal(cancelled, true)
    assert.deepEqual(api.counts(), { compiles: 0, reads: 0, writes: 0 })
  }
})

test("POST discards incomplete or invalid UTF-8 uploads before publishing", async () => {
  const api = route()
  const incomplete = post(payload())
  incomplete.headers.set("content-length", "999")
  const malformed = new Request(readRequest.url, {
    method: "POST",
    headers: incomplete.headers,
    body: Buffer.concat([Buffer.from('[{"markdown":"'), Buffer.from([0xc3]), Buffer.from('"}]')]),
  })
  malformed.headers.delete("content-length")
  const wrongType = post(payload())
  wrongType.headers.set("content-type", "application/jsonp")
  assert.equal((await api.POST(wrongType)).status, 415)
  for (const request of [incomplete, malformed]) {
    assert.equal((await api.POST(request)).status, 400)
    assert.equal(request.body?.locked, false)
  }
  assert.deepEqual(api.counts(), { compiles: 0, reads: 0, writes: 0 })
  const valid = post(payload("周报"))
  valid.headers.set("content-type", "Application/JSON ; charset=UTF-8")
  assert.equal((await api.POST(valid)).status, 200)
})

test("POST accepts exactly two million bytes without changing the upload boundary", async () => {
  const api = route()
  const overhead = Buffer.byteLength(JSON.stringify(payload("")))
  const value = payload("x".repeat(2_000_000 - overhead))
  assert.equal(Buffer.byteLength(JSON.stringify(value)), 2_000_000)
  assert.equal((await api.POST(post(value))).status, 200)
  assert.equal(api.counts().writes, 1)
})
