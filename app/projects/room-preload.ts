// Keep only the self-contained model. Each mounted scene owns
// its decoded images, geometry, spatial index and GPU resources independently.
let pending: Promise<ArrayBuffer> | null = null
export function preloadRoomAssets(): Promise<ArrayBuffer> {
  if (!pending) {
    // The PBR model can need more than 20 seconds on a cold, slow connection.
    // Keep the readable poster/directory available while the download completes.
    const signal = AbortSignal.timeout(60000)
    pending = fetch("/projects-room/study.glb", { signal })
      .then((response) => {
        if (!response.ok) throw new Error("Room asset unavailable")
        return response.arrayBuffer()
      })
      .catch((error) => {
        pending = null
        throw error
      })
  }
  return pending
}
