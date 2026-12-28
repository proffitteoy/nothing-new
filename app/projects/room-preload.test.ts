import assert from "node:assert/strict"
import test from "node:test"
import * as THREE from "three"
import {
  compileScene,
  roomModel,
  riverModel,
  preloadRoomLight,
  sceneImageUrl,
  sceneTexture,
} from "../../lib/scene-preload"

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

test("room prewarm shares compressed assets across visits and retries a failed download", async (t) => {
  let fail = true
  let calls = 0
  t.mock.method(globalThis, "fetch", async (_: string, options: RequestInit) => {
    calls++
    if (fail) return new Response(null, { status: 503 })
    if (calls === 2) return new Response("<html>partial response</html>")
    assert.equal(options.cache, "reload")
    return new Response(JSON.stringify({ asset: { version: "2.0" }, scenes: [{}] }))
  })
  const failed = roomModel.preload()
  assert.equal(roomModel.preload(), failed)
  await assert.rejects(failed)
  fail = false
  await assert.rejects(roomModel.parse(() => false))
  const pending = roomModel.preload()
  assert.equal(roomModel.preload(), pending)
  await assert.rejects(
    roomModel.parse(() => true),
    /cancelled/,
  )
  const first = await roomModel.parse(() => false)
  const second = await roomModel.parse(() => false)
  assert.notEqual(first.scene, second.scene)
  assert.equal(roomModel.preload(), pending)
  assert.equal(calls, 3, "retry bad bytes but share a successful download")
})

test("a failed river prefetch can retry without invalidating the room lighting", async (t) => {
  const timeout = Object.getOwnPropertyDescriptor(AbortSignal, "timeout")!
  Object.defineProperty(AbortSignal, "timeout", { value: undefined, configurable: true })
  t.after(() => Object.defineProperty(AbortSignal, "timeout", timeout))
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const calls: string[] = []
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    const river = url.startsWith("/home-river/")
    assert.ok(options.signal instanceof AbortSignal)
    if (river) assert.equal(options.priority, "low")
    calls.push(url)
    if (river && calls.length === 1) throw new Error("offline")
    return new Response(new Uint8Array([1, 2]))
  })
  const river = riverModel.preload()
  const light = preloadRoomLight()
  assert.equal(riverModel.preload(), river)
  await assert.rejects(river, /offline/)
  await riverModel.preload()
  assert.equal(await preloadRoomLight(), await light)
  assert.equal(calls.length, 3)
  assert.equal(calls[0], calls[2])
})
