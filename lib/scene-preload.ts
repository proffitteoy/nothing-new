import type * as THREE from "three"
import manifest from "../public/home-river/manifest.json"
import { requestTimeout } from "./request-timeout"

// Share only asset bytes. Each mounted scene owns
// its decoded images, geometry, spatial index and GPU resources independently.
function assetLoader(url: string, priority: RequestPriority, timeout = 60000) {
  let pending: Promise<ArrayBuffer> | null = null
  return () => {
    pending ??= fetch(url, { signal: requestTimeout(timeout), priority })
      .then((response) => {
        if (!response.ok) throw new Error(`Scene asset unavailable: ${url}`)
        return response.arrayBuffer()
      })
      .catch((error) => {
        pending = null
        throw error
      })
    return pending
  }
}

export const preloadRoomAssets = assetLoader("/projects-room/study.glb", "high")
export const preloadRiverModel = assetLoader("/home-river/" + manifest.world, "low")
export const preloadRoomLight = assetLoader("/projects-room/light-r184.bin", "auto", 3500)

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
  for (const program of programs) {
    check()
    while (!program.isReady()) {
      await new Promise((resolve) => setTimeout(resolve, 10))
      check()
    }
    // Resolve the link log and uniform locations before the first draw.
    program.getUniforms()
    if (pause) await pause()
  }
}
