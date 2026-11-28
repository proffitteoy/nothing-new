import { MeshoptDecoder } from "meshoptimizer"

// Exercise the bytes that the browser actually decodes, including embedded images.
export async function decodeProjectRoom(bytes: Buffer) {
  const jsonLength = bytes.readUInt32LE(12)
  const asset = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString("utf8"))
  const source = bytes.subarray(28 + jsonLength)
  const binary = Buffer.alloc(
    asset.buffers.reduce(
      (sum: number, buffer: { byteLength: number }) => sum + buffer.byteLength,
      0,
    ),
  )
  let cursor = asset.buffers[1]?.byteLength ?? 0
  await MeshoptDecoder.ready
  for (const view of asset.bufferViews) {
    const compressed = view.extensions?.EXT_meshopt_compression
    if (compressed) {
      MeshoptDecoder.decodeGltfBuffer(
        binary.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength),
        compressed.count,
        compressed.byteStride,
        source.subarray(
          compressed.byteOffset ?? 0,
          (compressed.byteOffset ?? 0) + compressed.byteLength,
        ),
        compressed.mode,
        compressed.filter,
      )
    } else {
      source.copy(binary, cursor, view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)
      view.byteOffset = cursor
      cursor += view.byteLength
    }
  }
  return { asset, binary }
}
