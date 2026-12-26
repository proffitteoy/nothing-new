import assert from "node:assert/strict"
import test from "node:test"
import * as THREE from "three"
import {
  compileScene,
  preloadRoomAssets,
  preloadRiverModel,
  preloadRoomLight,
} from "../../lib/scene-preload"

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
  t.mock.method(globalThis, "fetch", async () => {
    calls++
    return fail ? new Response(null, { status: 503 }) : new Response(new Uint8Array([1, 2, 3]))
  })
  const failed = preloadRoomAssets()
  assert.equal(preloadRoomAssets(), failed)
  await assert.rejects(failed)
  fail = false
  const pending = preloadRoomAssets()
  assert.equal(preloadRoomAssets(), pending)
  const model = await pending
  assert.equal(model.byteLength, 3)
  assert.equal(await preloadRoomAssets(), await pending)
  assert.equal(calls, 2, "only the self-contained model downloads per attempt")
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
  const river = preloadRiverModel()
  const light = preloadRoomLight()
  assert.equal(preloadRiverModel(), river)
  await assert.rejects(river, /offline/)
  await preloadRiverModel()
  assert.equal(await preloadRoomLight(), await light)
  assert.equal(calls.length, 3)
  assert.equal(calls[0], calls[2])
})
