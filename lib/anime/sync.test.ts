import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import ts from "typescript"
import * as cache from "./cache"
import * as normalize from "./normalize"
import * as schema from "./schema"

// Exercise the server-only modules against in-memory storage and a controlled feed.
function fixture(fetch: typeof globalThis.fetch) {
  const files = new Map<string, string>()
  const writes: string[] = []
  const modules: Record<string, unknown> = {
    "server-only": {},
    "node:crypto": { createHash },
    "./cache": cache,
    "./schema": schema,
    "./normalize": normalize,
    "./blob": {
      getAnimePublicAssetPath: (key: string) => "/anime/blob/" + key.slice(6),
      fetchAnimeBlob: async (key: string) =>
        files.has(key) ? new Response(files.get(key)) : new Response(null, { status: 404 }),
      readAnimeBlobText: async (key: string) => files.get(key),
      readAnimeBlobJson: async (key: string) => JSON.parse(files.get(key) ?? "{}"),
      putAnimeBlob: async (key: string, body: string) => {
        writes.push(key)
        files.set(key, body)
      },
    },
  }
  for (const name of ["bgm-client", "source", "snapshot", "covers", "sync"]) {
    const source = ts.transpileModule(
      readFileSync(new URL("./" + name + ".ts", import.meta.url), "utf8"),
      {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      },
    ).outputText
    const exports = {}
    runInNewContext(source, {
      exports,
      fetch,
      AbortSignal,
      URL,
      URLSearchParams,
      Buffer,
      process: { env: { BANGUMI_USERNAME: "fixture" } },
      require: (key: string) => modules[key],
    })
    modules["./" + name] = exports
  }
  return {
    files,
    writes,
    ...(modules["./bgm-client"] as typeof import("./bgm-client")),
    ...(modules["./sync"] as typeof import("./sync")),
  }
}

test("a capped page advances by its actual size and refuses a changed collection", async () => {
  let changed = false
  const api = fixture(async (input) => {
    const offset = Number(new URL(String(input)).searchParams.get("offset"))
    assert.ok(offset === 0 || offset === 1)
    return Response.json({
      offset,
      limit: 1,
      total: changed && offset ? 3 : 2,
      data: [{ subject_id: offset + 1 }],
    })
  })
  assert.equal((await api.getBangumiCollections("fixture", "watched")).length, 2)
  changed = true
  await assert.rejects(api.getBangumiCollections("fixture", "watched"), /changed during sync/)
})

test("only a missing pointer permits first publication and a corrupt snapshot prevents any further writes", async () => {
  const api = fixture(async (input) => {
    const url = new URL(String(input))
    if (url.hostname === "example.org")
      return new Response("error", { headers: { "content-type": "text/html" } })
    const data =
      url.searchParams.get("type") === "2"
        ? [{ subject: { id: 42, name: "A", images: { large: "https://example.org/a.png" } } }]
        : []
    return Response.json({ offset: 0, limit: 50, total: data.length, data })
  })
  const metrics = await api.syncAnimeData()
  assert.equal(metrics.newCount, 1)
  assert.equal(metrics.coverFailed, 1)
  const path = "anime/snapshots/" + metrics.snapshotVersion + ".json"
  const original = api.files.get(path)!
  assert.equal(JSON.parse(original).items[0].cover, null)
  api.writes.length = 0
  api.files.set(path, original.replace('"name":"A"', '"name":"B"'))
  await assert.rejects(api.syncAnimeData(), /hash mismatch/)
  api.files.set(path, original)
  const latest = JSON.parse(api.files.get("anime/latest.json")!)
  api.files.set("anime/latest.json", JSON.stringify({ ...latest, count: 2 }))
  await assert.rejects(api.syncAnimeData(), /does not match/)
  assert.deepEqual(api.writes, [])
})
