// Optional, local-only CC0 asset preparation; never runs in the website build.
import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const cache = resolve(root, ".sync/tmp-home-river-assets")
const output = resolve(root, ".sync/tmp-home-lake-webgpu/nature")
if (process.argv.includes("--pack")) {
  await packRiver()
  process.exit(0)
}
if (process.argv.includes("--help")) {
  console.log(
    "Usage: node scripts/home-lake-webgpu-assets.mjs\nDownloads CC0 Poly Haven sources to ignored .sync/tmp-home-river-assets; writes simplified models / WebP textures to the local preview cache. Requires sharp and meshoptimizer.",
  )
  process.exit(0)
}
const headers = {
  "User-Agent": "NothingNew-Prototype/0.1 (+https://github.com/proffitteoy/nothing-new)",
}
await mkdir(cache, { recursive: true })
await mkdir(output, { recursive: true })
const manifest = {
  license: "CC0-1.0",
  licenseUrl: "https://polyhaven.com/license",
  sources: [],
  files: [],
}

async function get(url, path, md5) {
  let data = await readFile(path).catch(() => null)
  if (!data || (md5 && createHash("md5").update(data).digest("hex") !== md5)) {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(180000) })
    if (!response.ok) throw Error(`${response.status}: ${url}`)
    data = Buffer.from(await response.arrayBuffer())
    if (md5 && createHash("md5").update(data).digest("hex") !== md5)
      throw Error(`Source checksum mismatch: ${url}`)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, data)
  }
  return data
}
async function metadata(id) {
  const raw = await get(`https://api.polyhaven.com/files/${id}`, resolve(cache, `${id}.json`))
  manifest.sources.push({
    id,
    url: `https://polyhaven.com/a/${id}`,
    metadataSha256: createHash("sha256").update(raw).digest("hex"),
  })
  return JSON.parse(raw.toString("utf8").replace(/^\uFEFF/, ""))
}
async function save(name, data) {
  await mkdir(dirname(resolve(output, name)), { recursive: true })
  await writeFile(resolve(output, name), data)
  manifest.files.push({
    path: name,
    bytes: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
  })
}

await MeshoptSimplifier.ready
for (const id of ["fir_sapling_medium", "rock_moss_set_01", "boulder_01"]) {
  const meta = await metadata(id)
  const source = meta.gltf["1k"].gltf
  const folder = resolve(cache, id)
  const gltf = JSON.parse(await get(source.url, resolve(folder, "model.gltf"), source.md5))
  for (const [name, info] of Object.entries(source.include))
    await get(info.url, resolve(folder, name), info.md5)
  const bin = await readFile(resolve(folder, gltf.buffers[0].uri))
  // Poly Haven's JPEG glTF export omits twig alpha; restore the separate CC0 mask.
  let twigAlpha
  if (id === "fir_sapling_medium") {
    const alpha = meta.twigs_alpha["1k"].png
    twigAlpha = await get(alpha.url, resolve(folder, "twigs_alpha.png"), alpha.md5)
  }
  for (const image of gltf.images) {
    const input = await readFile(resolve(folder, image.uri))
    let encoder = sharp(input).resize({
      width: 1024,
      height: 1024,
      fit: "inside",
      withoutEnlargement: true,
    })
    if (twigAlpha && image.name.includes("twigs_diff")) {
      const { width, height } = await sharp(input).metadata()
      const alpha = await sharp(twigAlpha)
        .resize(width, height)
        .removeAlpha()
        .greyscale()
        .raw()
        .toBuffer()
      encoder = encoder.removeAlpha().joinChannel(alpha, { raw: { width, height, channels: 1 } })
    }
    const name = `${id}/${image.name.replace(/[^a-zA-Z0-9_-]/g, "_")}.webp`
    await save(name, await encoder.webp({ quality: 86, alphaQuality: 95 }).toBuffer())
    image.uri = name.slice(id.length + 1)
    image.mimeType = "image/webp"
  }
  for (const material of gltf.materials) {
    material.doubleSided = true
    if (material.alphaMode === "BLEND") {
      material.alphaMode = "MASK"
      material.alphaCutoff = 0.35
    }
  }
  // Full source is used only to bake the distant atlas once, then released.
  if (id === "fir_sapling_medium") {
    const atlasSource = structuredClone(gltf)
    atlasSource.buffers[0].uri = "atlas.bin"
    await save(`${id}/atlas.bin`, bin)
    await save(`${id}/atlas.gltf`, Buffer.from(JSON.stringify(atlasSource)))
  }
  const sourceAccessors = gltf.accessors,
    sourceViews = gltf.bufferViews
  function readAccessor(index) {
    const a = sourceAccessors[index],
      v = sourceViews[a.bufferView]
    const Type = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[a.componentType]
    const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type]
    if (!Type || !size || v.byteStride || a.sparse) throw Error("Unexpected source accessor layout")
    return new Type(
      bin.buffer,
      bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0),
      a.count * size,
    )
  }
  const chunks = [],
    accessors = [],
    views = []
  let offset = 0
  function accessor(data, type, componentType, bounds) {
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
    const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4)
    bytes.copy(padded)
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length })
    chunks.push(padded)
    offset += padded.length
    accessors.push({
      bufferView: views.length - 1,
      componentType,
      count: data.length / { SCALAR: 1, VEC2: 2, VEC3: 3 }[type],
      type,
      ...bounds,
    })
    return accessors.length - 1
  }
  const counts = []
  for (const mesh of gltf.meshes)
    for (const primitive of mesh.primitives) {
      const positions = readAccessor(primitive.attributes.POSITION)
      const original = Uint32Array.from(readAccessor(primitive.indices))
      const tree = id === "fir_sapling_medium"
      const target = tree
        ? primitive.material === 1
          ? 18000
          : 700
        : id === "boulder_01"
          ? 8000
          : 3500
      const [indices] = MeshoptSimplifier.simplify(
        original,
        positions,
        3,
        Math.min(original.length, target * 3),
        tree ? 0.02 : 0.04,
        tree ? ["Prune"] : ["Prune", "Permissive"],
      )
      const [remap, count] = MeshoptSimplifier.compactMesh(indices)
      const attributes = {}
      for (const [key, index] of Object.entries(primitive.attributes)) {
        const src = readAccessor(index),
          size = src.length / (positions.length / 3)
        const dst = new Float32Array(count * size)
        for (let i = 0; i < remap.length; i++)
          if (remap[i] !== 0xffffffff)
            for (let j = 0; j < size; j++) dst[remap[i] * size + j] = src[i * size + j]
        let bounds
        if (key === "POSITION") {
          const min = [Infinity, Infinity, Infinity],
            max = [-Infinity, -Infinity, -Infinity]
          for (let i = 0; i < dst.length; i++) {
            min[i % 3] = Math.min(min[i % 3], dst[i])
            max[i % 3] = Math.max(max[i % 3], dst[i])
          }
          bounds = { min, max }
        }
        attributes[key] = accessor(dst, sourceAccessors[index].type, 5126, bounds)
      }
      primitive.attributes = attributes
      primitive.indices = accessor(indices, "SCALAR", 5125)
      counts.push(indices.length / 3)
    }
  gltf.accessors = accessors
  gltf.bufferViews = views
  gltf.buffers = [{ uri: "model.bin", byteLength: offset }]
  await save(`${id}/model.bin`, Buffer.concat(chunks))
  await save(`${id}/model.gltf`, Buffer.from(JSON.stringify(gltf)))
  console.log(`${id}: ${counts.join(" + ")} triangles; ${offset} geometry bytes`)
}
for (const id of ["rocky_terrain_02", "forrest_ground_01"]) {
  const meta = await metadata(id)
  for (const channel of ["diff", "rough", "disp"]) {
    const entry = meta[{ diff: "Diffuse", rough: "Rough", disp: "Displacement" }[channel]]?.["1k"]
    const source = entry?.jpg || entry?.png
    if (!source) continue
    const input = await get(
      source.url,
      resolve(cache, `${id}_${channel}.${entry.jpg ? "jpg" : "png"}`),
      source.md5,
    )
    await save(`${id}_${channel}.webp`, await sharp(input).webp({ quality: 90 }).toBuffer())
  }
}
await save(
  "NOTICE.txt",
  Buffer.from(
    "Local river prototype assets: Poly Haven, CC0-1.0.\nLicense: https://polyhaven.com/license\n" +
      manifest.sources.map((s) => s.url).join("\n") +
      "\nModified: meshoptimizer simplification; WebP conversion; restored fir twig alpha; runtime model-derived distant tree atlas.\nThe distant landscape photo is separately CC BY-SA 3.0: /home-window/NOTICE-day-study.txt\n",
  ),
)
await writeFile(resolve(output, "manifest.json"), JSON.stringify(manifest, null, 2))
console.log(`Prepared ${manifest.files.length} local preview files in ${output}`)

// The runtime shades rocks and branches procedurally. Keep only the twig
// and distant canopy cutouts, including their original sampler settings.
function pruneRiverTextures(gltf) {
  const masks = []
  for (const material of gltf.materials) {
    delete material.normalTexture
    const pbr = material.pbrMetallicRoughness
    if (!pbr) continue
    delete pbr.metallicRoughnessTexture
    if (material.alphaMode !== "MASK") delete pbr.baseColorTexture
    else if (pbr.baseColorTexture) masks.push(pbr.baseColorTexture)
  }

  // The river export embeds all images and uses dense accessors. Compact
  // references before packing so omitted views never enter the binary.
  function retain(table, references, field) {
    const indices = [...new Set(references.map((ref) => ref[field]))].sort((a, b) => a - b)
    const remap = new Map(indices.map((index, i) => [index, i]))
    gltf[table] = indices.map((index) => gltf[table][index])
    for (const ref of references) ref[field] = remap.get(ref[field])
  }
  retain("textures", masks, "index")
  retain("samplers", gltf.textures, "sampler")
  const sources = gltf.textures.map((texture) => texture.extensions?.EXT_texture_webp ?? texture)
  retain("images", sources, "source")
  retain("bufferViews", [...gltf.accessors, ...gltf.images], "bufferView")
  if (!masks.some((mask) => mask.extensions?.KHR_texture_transform))
    gltf.extensionsUsed = gltf.extensionsUsed.filter((name) => name !== "KHR_texture_transform")
}

async function packRiver() {
  const sourcePath = resolve(root, ".sync/tmp-home-river-export/river.raw.glb")
  const raw = await readFile(sourcePath)
  if (raw.readUInt32LE(0) !== 0x46546c67) throw Error("Expected the authoring GLB export")
  const jsonLength = raw.readUInt32LE(12)
  const gltf = JSON.parse(raw.subarray(20, 20 + jsonLength).toString("utf8"))
  const binary = raw.subarray(28 + jsonLength)
  pruneRiverTextures(gltf)
  const imageViews = new Map(gltf.images.map((image) => [image.bufferView, image]))
  const accessors = new Map(gltf.accessors.map((accessor) => [accessor.bufferView, accessor]))
  const pieces = []
  let byteOffset = 0,
    fallbackOffset = 0
  const converted = new Set()
  await MeshoptEncoder.ready
  for (const [index, view] of gltf.bufferViews.entries()) {
    let bytes = binary.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength)
    const image = imageViews.get(index)
    const accessor = accessors.get(index)
    const originalLength = bytes.length
    if (image && image.mimeType !== "image/webp") {
      bytes = await sharp(bytes).webp({ quality: 88, alphaQuality: 98 }).toBuffer()
      image.mimeType = "image/webp"
      converted.add(gltf.images.indexOf(image))
    }
    const componentBytes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[
      accessor?.componentType
    ]
    const itemSize = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[accessor?.type]
    const stride = view.byteStride || componentBytes * itemSize
    const indices = view.target === 34963
    if (!image && accessor && originalLength >= 512 && (indices || stride % 4 === 0)) {
      const mode = indices ? "TRIANGLES" : "ATTRIBUTES"
      bytes = Buffer.from(MeshoptEncoder.encodeGltfBuffer(bytes, accessor.count, stride, mode))
      view.extensions = {
        EXT_meshopt_compression: {
          buffer: 0,
          byteOffset,
          byteLength: bytes.length,
          byteStride: stride,
          count: accessor.count,
          mode,
        },
      }
      view.buffer = 1
      view.byteOffset = fallbackOffset
      fallbackOffset += Math.ceil(originalLength / 4) * 4
    } else {
      view.buffer = 0
      view.byteOffset = byteOffset
      view.byteLength = bytes.length
    }
    const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4)
    bytes.copy(padded)
    pieces.push(padded)
    byteOffset += padded.length
  }
  for (const texture of gltf.textures)
    if (converted.has(texture.source)) {
      texture.extensions = { ...texture.extensions, EXT_texture_webp: { source: texture.source } }
      delete texture.source
    }
  for (const field of ["extensionsUsed", "extensionsRequired"])
    gltf[field] = [...new Set([...gltf[field], "EXT_meshopt_compression", "EXT_texture_webp"])]
  gltf.buffers = [
    { byteLength: byteOffset },
    { byteLength: fallbackOffset, extensions: { EXT_meshopt_compression: { fallback: true } } },
  ]
  const json = Buffer.from(JSON.stringify(gltf))
  const jsonPadded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 0x20)
  json.copy(jsonPadded)
  const bin = Buffer.concat(pieces)
  const header = Buffer.alloc(20)
  header.writeUInt32LE(0x46546c67, 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(28 + jsonPadded.length + bin.length, 8)
  header.writeUInt32LE(jsonPadded.length, 12)
  header.writeUInt32LE(0x4e4f534a, 16)
  const binHeader = Buffer.alloc(8)
  binHeader.writeUInt32LE(bin.length, 0)
  binHeader.writeUInt32LE(0x004e4942, 4)
  const packed = Buffer.concat([header, jsonPadded, binHeader, bin])
  if (packed.length > 25 * 1024 * 1024) throw Error("River exceeds the static-asset size limit")
  const published = resolve(root, "public/home-river")
  await mkdir(published, { recursive: true })
  const files = []
  async function publish(label, extension, data) {
    const sha256 = createHash("sha256").update(data).digest("hex")
    const name = `${label}-${sha256.slice(0, 12)}.${extension}`
    await writeFile(resolve(published, name), data)
    files.push({ file: name, bytes: data.length, sha256 })
    return name
  }
  const world = await publish("river", "glb", packed)
  const textures = {}
  for (const [key, name] of Object.entries({
    rockHeight: "rocky_terrain_02_disp.webp",
    soilHeight: "forrest_ground_01_disp.webp",
  }))
    textures[key] = await publish(key, "webp", await readFile(resolve(output, name)))
  const metadata = {
    version: 1,
    world,
    textures,
    files,
    sourceSha256: createHash("sha256").update(raw).digest("hex"),
    upstream: "Noniv/abyssal-garden@a596354eff400d458bc2aeb9bdf5e0a9734b2bcf",
    license: "CC0-1.0 (models/textures); MIT (adapted procedural code)",
  }
  await writeFile(resolve(published, "manifest.json"), JSON.stringify(metadata, null, 2) + "\n")
  const cc0 = await readFile(resolve(output, "NOTICE.txt"), "utf8")
  const mit = await readFile(resolve(root, "docs/licenses/Abyssal-Garden-MIT.txt"), "utf8")
  const photo = await readFile(resolve(root, "public/home-window/NOTICE-day-study.txt"), "utf8")
  await writeFile(
    resolve(published, "NOTICE.txt"),
    cc0 +
      "\nAdapted procedural code: https://github.com/Noniv/abyssal-garden\n" +
      mit +
      "\nDistant landscape photograph and derivatives:\n" +
      photo,
  )
  console.log(
    `Packed ${raw.length} -> ${packed.length} bytes; published ${files.length} hashed assets`,
  )
}
