import type * as THREE from "three"
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import manifest from "../public/home-river/manifest.json"

// Only the current canvas owns in-flight work. Keep completed bytes across
// visits, never the GLTF objects or a rejected/aborted download.
function sceneAsset(url: string, priority: RequestPriority, timeout: number) {
  let pending: Promise<ArrayBuffer> | null = null
  let reload = false
  function load(signal: AbortSignal, requestPriority = priority) {
    signal.throwIfAborted()
    if (pending) return pending
    const controller = new AbortController()
    const cancel = () => {
      if (pending === attempt) pending = null
      controller.abort()
    }
    const timer = setTimeout(cancel, timeout)
    signal.addEventListener("abort", cancel, { once: true })
    const attempt: Promise<ArrayBuffer> = fetch(url, {
      signal: controller.signal,
      priority: requestPriority,
      cache: reload ? "reload" : "default",
    })
      .then((response) => {
        if (!response.ok) throw Error(`Scene asset unavailable: ${url}`)
        return response.arrayBuffer()
      })
      .catch((error) => {
        if (pending === attempt) pending = null
        throw error
      })
      .finally(() => {
        clearTimeout(timer)
        signal.removeEventListener("abort", cancel)
      })
    pending = attempt
    return attempt
  }
  function invalidate(attempt: Promise<ArrayBuffer>) {
    if (pending !== attempt) return
    pending = null
    reload = true
  }
  return { url, load, invalidate }
}

const models = {
  room: sceneAsset("/projects-room/study.glb", "high", 60000),
  river: sceneAsset("/home-river/" + manifest.world, "high", 60000),
}

// These large transfers can yield to a change of direction until decoding starts.
export function preloadSceneModel(target: keyof typeof models, signal: AbortSignal) {
  return models[target].load(signal, "low")
}

function modelLoader(asset: ReturnType<typeof sceneAsset>) {
  const { url } = asset
  return async (signal: AbortSignal, configure?: (loader: GLTFLoader) => void) => {
    const attempt = asset.load(signal)
    const [bytes, { GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
      attempt,
      import("three/addons/loaders/GLTFLoader.js"),
      import("three/addons/libs/meshopt_decoder.module.js"),
    ])
    signal.throwIfAborted()
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    configure?.(loader)
    try {
      return await loader.parseAsync(bytes, url.slice(0, url.lastIndexOf("/") + 1))
    } catch (error) {
      asset.invalidate(attempt)
      throw error
    }
  }
}

export const loadRoomModel = modelLoader(models.room)
export const loadRiverModel = modelLoader(models.river)
const roomLight = sceneAsset("/projects-room/light-r184.bin", "auto", 3500)
export async function loadRoomLight(signal: AbortSignal) {
  const attempt = roomLight.load(signal)
  const bytes = await attempt
  if (bytes.byteLength === 384 * 512 * 2) return bytes
  roomLight.invalidate(attempt)
  return null
}

// A scene can time out before its TextureLoader does. Let both the poster
// and a new renderer bypass just the unfinished request.
const textureRetries = new Map<string, number>()
export function sceneImageUrl(url: string, posterRetry = 0) {
  if (posterRetry) return `${url}?poster=${posterRetry}`
  const retry = textureRetries.get(url)
  return retry ? `${url}?retry=${retry}` : url
}

// Decode while the island meshes are being built. Chromium can reject
// response.blob() when a fetch joins an unfinished preload.
export function sceneBitmap(url: string, signal: AbortSignal) {
  const controller = new AbortController()
  return sceneTexture(
    {
      abort: () => controller.abort(),
      async loadAsync(src) {
        const response = await fetch(src, { signal: controller.signal })
        if (!response.ok) throw Error(`Scene texture unavailable: ${src}`)
        const bytes = await response.arrayBuffer()
        controller.signal.throwIfAborted()
        return createImageBitmap(
          new Blob([bytes], { type: response.headers.get("content-type") ?? "" }),
          {
            imageOrientation: "flipY",
            premultiplyAlpha: "none",
            colorSpaceConversion: "none",
          },
        )
      },
    },
    url,
    signal,
  )
}

export function sceneTexture<T extends THREE.Texture | ImageBitmap>(
  loader: { loadAsync(url: string): Promise<T>; abort(): void },
  url: string,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  const retry = textureRetries.get(url) ?? 0
  const pending = loader.loadAsync(sceneImageUrl(url))
  textureRetries.set(url, retry + 1)
  return new Promise<T>((resolve, reject) => {
    let abandoned = false
    const timeout = setTimeout(expire, 15000)
    signal?.addEventListener("abort", expire, { once: true })
    function stop() {
      clearTimeout(timeout)
      signal?.removeEventListener("abort", expire)
    }
    function expire() {
      stop()
      abandoned = true
      loader.abort()
      reject(signal?.reason ?? Error(`Scene texture timed out: ${url}`))
    }
    pending.then(
      (texture) => {
        stop()
        if (abandoned) return "close" in texture ? texture.close() : texture.dispose()
        if (textureRetries.get(url) === retry + 1) textureRetries.set(url, retry)
        resolve(texture)
      },
      (error) => {
        stop()
        reject(error)
      },
    )
  })
}

// Submitting every shader at once can stall a live canvas even when linking
// is asynchronous. The staging scene borrows the objects without reparenting.
export function shaderBatches(root: THREE.Object3D) {
  const batches: THREE.Object3D[][] = []
  function collect(object: THREE.Object3D) {
    // compile() already traverses children of a mesh in the batch.
    if (!("material" in object)) {
      for (const child of object.children) collect(child)
      return
    }
    const batch = batches.at(-1)
    if (!batch || batch.length === 16) batches.push([object])
    else batch.push(object)
  }
  collect(root)
  return batches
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
