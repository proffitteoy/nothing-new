import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import test from "node:test"
import * as THREE from "three"
import { MeshoptDecoder } from "meshoptimizer"
import { buildShore, RIVER_COLUMNS, riverLevel } from "./river-shore"

test("gravel fans meet the sloping water, expose dry ground and sit above a submerged bed", () => {
  const geometry = new THREE.PlaneGeometry(32, 1150, RIVER_COLUMNS, 290)
  geometry.translate(0, -577.6, 0)
  const template = new THREE.Mesh(geometry)
  template.rotation.x = -Math.PI / 2 - Math.atan(0.006)
  template.updateMatrix()
  const bed = new THREE.Mesh(geometry.clone())
  const { shore, pebbles, showStones, headlands, contact } = buildShore(template, bed)
  assert.ok(contact.image.data)
  assert.ok(contact.image.data.some((value) => value > 100))
  assert.equal(contact.image.data[320 * 1024 + 768], 0)
  assert.ok(headlands.some((p) => p.x < 0) && headlands.some((p) => p.x > 0))
  const eye = new THREE.Vector3(0, 3, 990)
  showStones(eye)
  assert.ok(pebbles.count > 0 && pebbles.count < pebbles.instanceMatrix.count)
  const p = shore.geometry.getAttribute("position")
  let edge = 0,
    wet = 0,
    dry = 0
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i)
    if (z < -80) continue
    const above = p.getY(i) - riverLevel(z)
    if (Math.abs(above) < 0.025) edge++
    if (above < -0.2) wet++
    if (above > 0.25) dry++
  }
  assert.ok(edge > 300 && dry > 1000 && wet > 1000)
  const gravel = new THREE.Matrix4()
  let exposed = 0
  for (let i = 0; i < pebbles.count; i++) {
    pebbles.getMatrixAt(i, gravel)
    const point = new THREE.Vector3().setFromMatrixPosition(gravel)
    assert.ok(point.distanceTo(eye) <= 110 && point.z >= eye.z - 4)
    const { y, z } = point
    if (y > riverLevel(z)) exposed++
  }
  assert.ok(exposed > pebbles.count * 0.4)
  showStones(new THREE.Vector3(0, 10, -600))
  assert.equal(pebbles.count, 0)
  bed.geometry.computeBoundingBox()
  assert.ok(bed.geometry.boundingBox!.max.z < 0)
  assert.ok(bed.geometry.boundingBox!.min.z < -1.4)
})

const assetRoot = new URL("../public/home-river/", import.meta.url)
const manifest = JSON.parse(readFileSync(new URL("manifest.json", assetRoot), "utf8")) as {
  world: string
  files: { file: string; bytes: number; sha256: string }[]
}

test("published river is self-contained, content-addressed and within the static asset budget", () => {
  let total = 0
  for (const file of manifest.files) {
    const data = readFileSync(new URL(file.file, assetRoot))
    assert.equal(data.length, file.bytes)
    assert.equal(createHash("sha256").update(data).digest("hex"), file.sha256)
    assert.ok(file.file.includes(file.sha256.slice(0, 12)))
    assert.ok(data.length < 25 * 1024 * 1024)
    assert.ok(!/atlas\.bin|source|8k/.test(file.file))
    total += data.length
  }
  assert.ok(total < 16 * 1024 * 1024)
  const notice = readFileSync(new URL("NOTICE.txt", assetRoot), "utf8")
  assert.ok(notice.includes("Maksymilian Dendura") && notice.includes("CC0"))
  assert.ok(notice.includes("CC BY-SA 3.0"))
})

test("packed tree instances decode correctly and retain real placements on both riverbanks", async () => {
  await MeshoptDecoder.ready
  const data = readFileSync(new URL(manifest.world, assetRoot))
  const length = data.readUInt32LE(12)
  const binary = data.subarray(28 + length)
  const asset = JSON.parse(data.subarray(20, 20 + length).toString("utf8")) as {
    nodes: {
      mesh?: number
      children?: number[]
      matrix?: number[]
      translation?: number[]
      rotation?: number[]
      scale?: number[]
      extensions?: { EXT_mesh_gpu_instancing?: { attributes: { TRANSLATION: number } } }
    }[]
    meshes: { primitives: { material: number }[] }[]
    materials: {
      extensions?: { KHR_materials_unlit?: object }
      pbrMetallicRoughness?: { baseColorTexture?: object }
    }[]
    accessors: {
      bufferView: number
      byteOffset?: number
      count: number
      componentType: number
      type: string
    }[]
    bufferViews: {
      byteOffset?: number
      byteLength: number
      byteStride?: number
      extensions?: {
        EXT_meshopt_compression?: {
          byteOffset: number
          byteLength: number
          byteStride: number
          count: number
          mode: "ATTRIBUTES" | "TRIANGLES" | "INDICES"
        }
      }
    }[]
    scenes: { nodes: number[] }[]
  }
  const decoded = new Map<number, Uint8Array>()
  function buffer(index: number) {
    if (decoded.has(index)) return decoded.get(index)!
    const view = asset.bufferViews[index],
      compressed = view.extensions?.EXT_meshopt_compression
    const bytes = new Uint8Array(view.byteLength)
    if (compressed) {
      assert.ok(compressed.byteOffset + compressed.byteLength <= binary.length)
      MeshoptDecoder.decodeGltfBuffer(
        bytes,
        compressed.count,
        compressed.byteStride,
        binary.subarray(compressed.byteOffset, compressed.byteOffset + compressed.byteLength),
        compressed.mode,
      )
    } else
      bytes.set(binary.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength))
    decoded.set(index, bytes)
    return bytes
  }
  const farMaterial = asset.materials.findIndex(
    (material) =>
      material.extensions?.KHR_materials_unlit && material.pbrMetallicRoughness?.baseColorTexture,
  )
  assert.ok(farMaterial >= 0)
  let trees = 0,
    nearLeft = 0,
    nearRight = 0
  function visit(index: number, parent: THREE.Matrix4) {
    const node = asset.nodes[index]
    const matrix = node.matrix
      ? new THREE.Matrix4().fromArray(node.matrix)
      : new THREE.Matrix4().compose(
          new THREE.Vector3().fromArray(node.translation || [0, 0, 0]),
          new THREE.Quaternion().fromArray(node.rotation || [0, 0, 0, 1]),
          new THREE.Vector3().fromArray(node.scale || [1, 1, 1]),
        )
    matrix.premultiply(parent)
    const instances = node.extensions?.EXT_mesh_gpu_instancing
    if (
      instances &&
      node.mesh !== undefined &&
      asset.meshes[node.mesh].primitives.some((p) => p.material === farMaterial)
    ) {
      const accessor = asset.accessors[instances.attributes.TRANSLATION]
      assert.equal(accessor.componentType, 5126)
      assert.equal(accessor.type, "VEC3")
      const bytes = buffer(accessor.bufferView)
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      const stride = asset.bufferViews[accessor.bufferView].byteStride || 12
      trees += accessor.count
      for (let i = 0; i < accessor.count; i++) {
        const offset = (accessor.byteOffset || 0) + i * stride
        const point = new THREE.Vector3(
          view.getFloat32(offset, true),
          view.getFloat32(offset + 4, true),
          view.getFloat32(offset + 8, true),
        ).applyMatrix4(matrix)
        assert.ok(point.toArray().every(Number.isFinite))
        assert.ok(point.z >= 12 && point.z <= 1453)
        if (point.z < 50 && point.x < -5) nearLeft++
        if (point.z < 50 && point.x > 5) nearRight++
      }
    }
    for (const child of node.children || []) visit(child, matrix)
  }
  for (const index of asset.scenes[0].nodes) visit(index, new THREE.Matrix4())
  assert.equal(trees, 12480)
  assert.ok(nearLeft > 40 && nearRight > 40)
})
