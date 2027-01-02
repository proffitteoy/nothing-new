import assert from "node:assert/strict"
import test from "node:test"
import * as THREE from "three"
import {
  compileScene,
  loadRoomModel,
  loadRiverModel,
  loadRoomLight,
  preloadSceneModel,
  sceneImageUrl,
  sceneTexture,
} from "../../lib/scene-preload"

test("a bitmap stays cancellable during decode and a failed decode can be retried", async (t) => {
  const src = "/home-window/decode.webp"
  const lifetime = new AbortController()
  const loader = new THREE.Loader<ImageBitmap>()
  const abort = t.mock.method(loader, "abort")
  const close = t.mock.fn()
  let finish!: (image: ImageBitmap) => void
  const load = t.mock.method(
    loader,
    "loadAsync",
    () => new Promise((resolve) => (finish = resolve)),
  )
  const pending = sceneTexture(loader, src, lifetime.signal)
  lifetime.abort()
  await assert.rejects(pending, { name: "AbortError" })
  assert.equal(abort.mock.callCount(), 1)
  load.mock.mockImplementation(() => Promise.reject(Error("corrupt pixels")))
  await assert.rejects(sceneTexture(loader, src), /corrupt pixels/)
  assert.equal(sceneImageUrl(src), src + "?retry=2")
  const closeReplacement = t.mock.fn()
  const replacement = { close: closeReplacement } as unknown as ImageBitmap
  load.mock.mockImplementation(() => Promise.resolve(replacement))
  assert.equal(await sceneTexture(loader, src), replacement)
  finish({ close } as unknown as ImageBitmap)
  await Promise.resolve()
  assert.equal(close.mock.callCount(), 1)
  assert.equal(closeReplacement.mock.callCount(), 0)
  assert.equal(sceneImageUrl(src), src + "?retry=2")
})

test("a stalled texture fails in finite time and releases the late resource", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  let finish!: (texture: THREE.Texture) => void
  const image = new THREE.Texture()
  const dispose = t.mock.method(image, "dispose")
  const loader = new THREE.TextureLoader()
  const src = "/home-window/window.webp"
  const replacement = new THREE.Texture()
  t.mock.method(loader, "loadAsync", (url: string) =>
    url === src
      ? new Promise((resolve) => {
          finish = resolve
        })
      : Promise.resolve(replacement),
  )
  const load = sceneTexture(loader, src)
  assert.notEqual(sceneImageUrl(src), src, "the poster must not join a pending texture")
  assert.equal(await sceneTexture(loader, src), replacement)
  t.mock.timers.tick(15000)
  await assert.rejects(load, /timed out/)
  assert.equal(await sceneTexture(loader, src), replacement)
  finish(image)
  await Promise.resolve()
  assert.equal(dispose.mock.callCount(), 1)
})

test("a shader that never links can be retried", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const now = t.mock.method(performance, "now", () => 0)
  const renderer = {
    getContext: () => ({ isContextLost: () => false }),
    compile: () => new Set([{}]),
    properties: { get: () => ({ currentProgram: { isReady: () => false } }) },
  } as unknown as THREE.WebGLRenderer
  const pending = compileScene(
    renderer,
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    () => false,
  )
  now.mock.mockImplementation(() => 16000)
  t.mock.timers.tick(10)
  await assert.rejects(pending, /timed out/)
})

test("route cancellation stops the shader poll before disposed programs are queried", async () => {
  let cancelled = false,
    polls = 0
  const program = {
    isReady: () => {
      polls++
      return false
    },
    getUniforms: () => assert.fail("program was disposed"),
  }
  const renderer = {
    getContext: () => ({ isContextLost: () => false }),
    compile: () => new Set([{}]),
    properties: { get: () => ({ currentProgram: program }) },
  } as unknown as THREE.WebGLRenderer
  const pending = compileScene(
    renderer,
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    () => cancelled,
  )
  cancelled = true
  await assert.rejects(pending, /cancelled/)
  assert.equal(polls, 1)
})

test("leaving a scene retires its pending image and disposes any late texture", async (t) => {
  const lifetime = new AbortController()
  const loader = new THREE.TextureLoader()
  const image = new THREE.Texture()
  const dispose = t.mock.method(image, "dispose")
  let finish!: (value: THREE.Texture) => void
  t.mock.method(loader, "loadAsync", () => new Promise((resolve) => (finish = resolve)))
  const url = "/home-window/late.webp"
  const pending = sceneTexture(loader, url, lifetime.signal)
  lifetime.abort()
  await assert.rejects(pending, { name: "AbortError" })
  assert.notEqual(sceneImageUrl(url), url)
  finish(image)
  await Promise.resolve()
  assert.equal(dispose.mock.callCount(), 1)
})

test("room downloads share bytes and only retry a failed attempt on demand", async (t) => {
  let fail = true
  let calls = 0
  t.mock.method(globalThis, "fetch", async (_: string, options: RequestInit) => {
    calls++
    if (fail) {
      assert.equal(options.priority, "low")
      return new Response(null, { status: 503 })
    }
    assert.equal(options.priority, "high")
    if (calls === 2) return new Response("<html>partial response</html>")
    assert.equal(options.cache, "reload")
    return new Response(JSON.stringify({ asset: { version: "2.0" }, scenes: [{}] }))
  })
  const visit = new AbortController()
  await Promise.all([
    assert.rejects(preloadSceneModel("room", visit.signal), /unavailable/),
    assert.rejects(loadRoomModel(visit.signal), /unavailable/),
  ])
  assert.equal(calls, 1)
  fail = false
  await assert.rejects(loadRoomModel(visit.signal))
  const first = await loadRoomModel(visit.signal)
  visit.abort()
  await assert.rejects(loadRoomModel(visit.signal), { name: "AbortError" })
  const second = await loadRoomModel(new AbortController().signal)
  assert.notEqual(first.scene, second.scene)
  assert.equal(calls, 3, "retry bad bytes but share a successful download")
})

test("a stalled or truncated studio light cannot poison the next visit", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  let calls = 0
  t.mock.method(globalThis, "fetch", async (_: string, options: RequestInit) => {
    calls++
    if (calls === 1)
      return new Promise((_, reject) => {
        options.signal!.addEventListener("abort", () => reject(options.signal!.reason))
      })
    if (calls === 2) return new Response(new ArrayBuffer(20))
    assert.equal(options.cache, "reload")
    return new Response(new ArrayBuffer(384 * 512 * 2))
  })
  const visit = new AbortController()
  const pending = loadRoomLight(visit.signal)
  t.mock.timers.tick(3500)
  await assert.rejects(pending, { name: "AbortError" })
  assert.equal(await loadRoomLight(visit.signal), null)
  const light = await loadRoomLight(visit.signal)
  assert.ok(light)
  visit.abort()
  assert.equal(await loadRoomLight(new AbortController().signal), light)
  assert.equal(calls, 3)
})

test("leaving during a river download lets the next visit start immediately", async (t) => {
  const calls: string[] = []
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.ok(url.startsWith("/home-river/"))
    assert.ok(options.signal instanceof AbortSignal)
    assert.equal(options.priority, calls.length ? "high" : "low")
    calls.push(url)
    if (calls.length === 1)
      return new Promise((_, reject) => {
        options.signal!.addEventListener("abort", () => reject(options.signal!.reason))
      })
    return new Response(JSON.stringify({ asset: { version: "2.0" }, scenes: [{}] }))
  })
  const first = new AbortController()
  const river = preloadSceneModel("river", first.signal)
  first.abort()
  const { signal } = new AbortController()
  const next = loadRiverModel(signal)
  await assert.rejects(river, { name: "AbortError" })
  await next
  await loadRiverModel(signal)
  assert.equal(calls.length, 2)
  assert.equal(calls[0], calls[1])
})
