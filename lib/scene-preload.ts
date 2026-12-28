import type * as THREE from "three"
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import manifest from "../public/home-river/manifest.json"
import { requestTimeout } from "./request-timeout"

async function download(url: string, priority: RequestPriority, timeout: number, reload = false) {
  const response = await fetch(url, {
    signal: requestTimeout(timeout),
    priority,
    cache: reload ? "reload" : "default",
  })
  if (!response.ok) throw new Error(`Scene asset unavailable: ${url}`)
  return response.arrayBuffer()
}

// Share bytes, never decoded resources. A successful HTTP response can still
// contain a truncated model. Only discard the attempt that failed to decode.
function modelLoader(url: string, priority: RequestPriority) {
  let pending: Promise<ArrayBuffer> | null = null
  let reload = false
  function preload() {
    pending ??= download(url, priority, 60000, reload).catch((error) => {
      pending = null
      throw error
    })
    return pending
  }
  async function parse(cancelled: () => boolean, configure?: (loader: GLTFLoader) => void) {
    const attempt = preload()
    const [bytes, { GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
      attempt,
      import("three/addons/loaders/GLTFLoader.js"),
      import("three/addons/libs/meshopt_decoder.module.js"),
    ])
    if (cancelled()) throw Error("Model loading cancelled")
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    configure?.(loader)
    try {
      return await loader.parseAsync(bytes, url.slice(0, url.lastIndexOf("/") + 1))
    } catch (error) {
      if (pending === attempt) {
        pending = null
        reload = true
      }
      throw error
    }
  }
  return { preload, parse }
}

export const roomModel = modelLoader("/projects-room/study.glb", "high")
export const riverModel = modelLoader("/home-river/" + manifest.world, "low")
let light: Promise<ArrayBuffer> | null = null
export function preloadRoomLight() {
  light ??= download("/projects-room/light-r184.bin", "auto", 3500).catch((error) => {
    light = null
    throw error
  })
  return light
}

// A scene can time out before its TextureLoader does. Let both the poster
// and a new renderer bypass just the unfinished request.
const textureRetries = new Map<string, number>()
export function sceneImageUrl(url: string, posterRetry = 0) {
  if (posterRetry) return `${url}?poster=${posterRetry}`
  const retry = textureRetries.get(url)
  return retry ? `${url}?retry=${retry}` : url
}

export function sceneTexture(loader: THREE.TextureLoader, url: string) {
  const retry = textureRetries.get(url) ?? 0
  const pending = loader.loadAsync(sceneImageUrl(url))
  textureRetries.set(url, retry + 1)
  return new Promise<THREE.Texture>((resolve, reject) => {
    let expired = false
    const timeout = setTimeout(() => {
      expired = true
      reject(Error(`Scene texture timed out: ${url}`))
    }, 15000)
    pending.then(
      (texture) => {
        clearTimeout(timeout)
        if (expired) return texture.dispose()
        if (textureRetries.get(url) === retry + 1) textureRetries.set(url, retry)
        resolve(texture)
      },
      (error) => {
        clearTimeout(timeout)
        reject(error)
      },
    )
  })
}

// Three's compileAsync keeps polling mutable material properties even after
// dispose. Snapshot this pass synchronously and check cancellation before
// touching its programs again, including after a route change.
export async function compileScene(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  cancelled: () => boolean,
  pause?: () => Promise<void>,
) {
  type Program = { isReady(): boolean; getUniforms(): unknown }
  const programs = new Set<Program>()
  const gl = renderer.getContext()
  for (const material of renderer.compile(scene, camera)) {
    const { currentProgram } = renderer.properties.get(material) as { currentProgram: Program }
    programs.add(currentProgram)
  }
  const check = () => {
    if (cancelled() || gl.isContextLost()) throw Error("Scene compilation cancelled")
  }
  const deadline = performance.now() + 15000
  for (const program of programs) {
    check()
    while (!program.isReady()) {
      if (performance.now() >= deadline) throw Error("Scene compilation timed out")
      await new Promise((resolve) => setTimeout(resolve, 10))
      check()
    }
    // Resolve the link log and uniform locations before the first draw.
    program.getUniforms()
    if (pause) await pause()
  }
}
