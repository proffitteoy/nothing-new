import assert from "node:assert/strict"
import test from "node:test"
import { loadAnimeSnapshot, getCachedAnimeSnapshot } from "./client"

test("startup and shelf share requests, failures retry, and metadata expires", async (t) => {
  let fail = true
  let calls = 0
  let now = 1000
  t.mock.method(Date, "now", () => now)
  t.mock.method(console, "warn", () => {})
  t.mock.method(globalThis, "fetch", async (url: string) => {
    calls++
    if (fail) return new Response(null, { status: 503 })
    return Response.json(
      url === "/anime/latest.json"
        ? { snapshot: "/anime/snapshots/test.json" }
        : { version: 1, username: "test", items: [], updatedAt: "test" },
    )
  })
  const failed = loadAnimeSnapshot()
  assert.equal(loadAnimeSnapshot(), failed)
  await assert.rejects(failed)
  assert.equal(getCachedAnimeSnapshot(), null)
  assert.equal(calls, 2, "latest failure still tries the existing API fallback")
  fail = false
  const pending = loadAnimeSnapshot()
  assert.equal(loadAnimeSnapshot(), pending)
  const result = await pending
  assert.equal(await loadAnimeSnapshot(), result)
  assert.equal(calls, 4, "home, startup and shelf reuse the resolved snapshot")
  now += 300001
  assert.equal(getCachedAnimeSnapshot(), null)
  await loadAnimeSnapshot()
  assert.equal(calls, 6, "latest pointer is refreshed after its freshness window")
})

test("rejects foreign pointers, broken records and duplicates before caching", async (t) => {
  t.mock.method(console, "warn", () => {})
  const item = { id: 7, name: "test", status: "watched", cover: null }
  const good = { version: 1, updatedAt: "test", username: "test", items: [item] }
  let now = 1000000
  t.mock.method(Date, "now", () => now)
  const path = "/anime/blob/snapshots/v1.json"
  let pointer = path
  let items: unknown[] = []
  let calls: string[] = []
  t.mock.method(globalThis, "fetch", async (url: string) => {
    calls.push(url)
    if (url === "/anime/latest.json") return Response.json({ snapshot: pointer })
    if (url === "/api/anime") return Response.json(good)
    return Response.json({ ...good, items })
  })
  for (pointer of ["//example.org/feed.json", "https://example.org/", "/\\example.org/a", ""]) {
    calls = []
    now += 300001
    assert.deepEqual(await loadAnimeSnapshot(), good)
    assert.deepEqual(calls, ["/anime/latest.json", "/api/anime"])
  }
  pointer = path
  for (items of [
    [null],
    [item, item],
    [{ ...item, id: 0 }],
    [{ ...item, name: " " }],
    [{ ...item, tags: [1] }],
    [{ ...item, score: "9" }],
    [{ ...item, cover: "/anime/blob/covers/" }],
    [{ ...item, cover: "/anime/blob/covers/../image.jpg" }],
    [{ ...item, cover: "https:invalid" }],
  ]) {
    now += 300001
    calls = []
    assert.deepEqual(await loadAnimeSnapshot(), good)
    assert.deepEqual(calls, ["/anime/latest.json", path, "/api/anime"])
  }
})

test("a version, timestamp or count mismatch falls back without caching the broken snapshot", async (t) => {
  let now = 10_000_000
  t.mock.method(Date, "now", () => now)
  t.mock.method(console, "warn", () => {})
  const snapshot = "/anime/blob/snapshots/0123456789ab.json"
  const good = { version: "0123456789ab", updatedAt: "2026-01-02", count: 1, snapshot }
  const items = [{ id: 7, name: "Test", status: "watched", cover: null }]
  let pointer = good
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url === "/anime/latest.json") return Response.json(pointer)
    return Response.json({
      items,
      version: 1,
      username: url === snapshot ? "cdn" : "api",
      updatedAt: good.updatedAt,
    })
  })
  for (const change of [{ count: 2 }, { updatedAt: "2026-01-03" }, { version: "aaaaaaaaaaaa" }]) {
    pointer = { ...good, ...change }
    now += 300_001
    assert.equal((await loadAnimeSnapshot()).username, "api")
    assert.equal(getCachedAnimeSnapshot()?.username, "api")
  }
  pointer = good
  now += 300_001
  assert.equal((await loadAnimeSnapshot()).username, "cdn")
})

test("a snapshot timeout leaves the API a separate chance within the load budget", async (t) => {
  t.mock.method(Date, "now", () => 100000000)
  t.mock.method(console, "warn", () => {})
  const budgets: number[] = []
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    budgets.push(ms)
    return budgets.length === 1 ? AbortSignal.abort() : new AbortController().signal
  })
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    init.signal?.throwIfAborted()
    assert.equal(url, "/api/anime")
    return Response.json({ version: 1, updatedAt: "test", username: "api", items: [] })
  })
  assert.equal((await loadAnimeSnapshot()).username, "api")
  assert.equal(budgets.length, 2)
  assert.ok(budgets[0] + budgets[1] <= 12000)
})
