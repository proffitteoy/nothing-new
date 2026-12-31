import * as THREE from "three"
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js"
import { depositAt } from "./valley"

// Each visibility pass packs the live instances at the front of a reusable
// buffer. Changing mesh.count alone still uploads the entire allocated array.
export function updateInstances(
  mesh: THREE.InstancedMesh,
  count: number,
  extra?: THREE.InstancedBufferAttribute,
) {
  mesh.count = count
  if (!count) return
  for (const attribute of [mesh.instanceMatrix, mesh.instanceColor, extra]) {
    if (attribute?.usage !== THREE.DynamicDrawUsage) continue
    attribute.clearUpdateRanges()
    attribute.addUpdateRange(0, count * attribute.itemSize)
    attribute.needsUpdate = true
  }
}

// Intersect a rounded block with oblique joint planes. Weathering softens
// exposed edges, while the bedding survives on the sheltered lower faces.
export function weatheredRock(seed: number, wear: number) {
  const shell = new THREE.IcosahedronGeometry(1, 2)
  shell.deleteAttribute("uv")
  shell.deleteAttribute("normal")
  const rock = mergeVertices(shell)
  shell.dispose()
  const vertices = rock.getAttribute("position")
  const dir = new THREE.Vector3()
  const planes = Array.from({ length: 7 }, (_, i) => {
    const a = 2.4 * i + seed
    return new THREE.Vector3(Math.sin(a), 0.53 * Math.sin(7 * a), Math.cos(a))
      .normalize()
      .multiplyScalar(0.92 + 0.38 * Math.cos(11 * a) ** 2)
  })
  for (let i = 0; i < vertices.count; i++) {
    const { x, y, z } = dir.fromBufferAttribute(vertices, i)
    let cut = Math.max(Math.abs(x), Math.abs(z), Math.abs(y + 0.19 * x - 0.12 * z) * 1.28)
    for (const plane of planes) cut = Math.max(cut, plane.dot(dir))
    const layer = Math.sin(12 * y + 3 * x - 2 * z + seed)
    const chip = Math.sin(5 * x + 2 * z + seed) * Math.cos(6 * z - y)
    const r =
      THREE.MathUtils.lerp(1 / cut, 1, wear) + (1 - 0.6 * wear) * (0.093 * chip + 0.045 * layer)
    vertices.setXYZ(
      i,
      x * r + 0.13 * y,
      (y * r + 0.17 * z) * (0.94 + 0.13 * chip),
      z * r - 0.08 * x,
    )
  }
  rock.computeVertexNormals()
  return rock
}

// The packed channel has 24 spans across each section. Use its actual edges
// rather than a second approximation of the kilometre-long camera spline.
export const RIVER_COLUMNS = 24
export const RIVER_SHORE_START = -95
const smooth = THREE.MathUtils.smoothstep
// Positive z is upstream. The low-gradient outwash plain gives way to a
// steeper fan, then the meltwater gorge. Keep the camera-side pool level.
const headwaterRise = (z: number) =>
  0.046 * THREE.MathUtils.clamp(z - 1080, 0, 160) + 0.065 * THREE.MathUtils.clamp(z - 1240, 0, 230)
export const riverLevel = (z: number) => 0.006 * Math.max(0, z - 2.6) + headwaterRise(z)
const opening = (z: number) => smooth(z, 810, 1005)
const setback = (z: number) =>
  opening(z) * (112 + 29 * smooth(z, 985, 1120)) * (1 - smooth(z, 1115, 1300))
// The packed mesh supplies the actual margins on either side of this axis.
const axisAt = (z: number) => (z < 1200 ? -83 + 0.375 * (z - 1000) : -8 + 0.063 * (z - 1200))
const gorgeBend = (z: number) =>
  smooth(z, 1220, 1350) * (29 * Math.sin(z * 0.027) + 7 * Math.sin(z * 0.071))

// Curved recessional moraine left by the retreating glacier. The two
// unequal shoulders continue across the bank meshes to the incised throat.
function moraine(x: number, z: number) {
  if (z <= 810 || z >= 907) return 0
  const offset = x - axisAt(z)
  const r = Math.abs(offset)
  const crest = 841 + 0.016 * r * r + (offset > 0 ? 6 : -5)
  const debris =
    (offset < 0 ? 4.8 : 7.5) +
    1.2 * Math.sin(x * 0.51 + z * 0.11) +
    0.7 * Math.cos(0.92 * x - z * 0.4)
  return (
    debris *
    Math.exp(-(((z - crest) / 16) ** 2)) *
    smooth(r, 6.8, 26) *
    smooth(z, 810, 825) *
    (1 - smooth(z, 874, 907))
  )
}

export function spreadBank(point: THREE.Vector3, treeGround?: typeof floodplainHeight) {
  const { x, z } = point
  // Break up the smooth outer ridges without displacing the inner bank.
  // Apply exactly the same field to the roots and the soil beneath them.
  const shoulder = smooth(Math.abs(x), 136, 300) * smooth(z, 12, 155) * (1 - smooth(z, 310, 525))
  point.y +=
    shoulder *
    (12 * Math.sin(x * 0.032 + z * 0.02) +
      9 * Math.cos(z * 0.053 - x * 0.054) +
      4 * Math.sin(x * 0.117) * Math.cos(z * 0.072) -
      18)
  if (z <= 810) return
  const offset = x - axisAt(z)
  if (treeGround && z < 875 && Math.abs(offset) > 20) {
    const ground = treeGround(x, z)
    if (ground > 1.3) {
      point.y = riverLevel(z) + ground - 0.32
      return
    }
  }
  // Keep small groups on older, higher deposits rather than lining both
  // sides with continuous forest. Leave the approach to the pool clear.
  if (treeGround && Math.abs(offset) < setback(z) - 8 && Math.abs(offset) > 33 && z < 1120) {
    const grove =
      Math.cos(x * 0.16 + z * 0.094) +
      Math.sin(z * 0.18 - x * 0.09) +
      0.6 * Math.sin(0.39 * x + z * 0.34)
    if (grove > 0.58) {
      const soil = treeGround(x, z)
      if (soil > 0.34) {
        point.y = riverLevel(z) + soil - 0.19
        return
      }
    }
  }
  point.x += Math.sign(offset) * setback(z) + gorgeBend(z)
  const flatten = 0.88 * opening(z) - 0.18 * smooth(z, 1080, 1380)
  point.y =
    THREE.MathUtils.lerp(point.y, 0.006 * (z - 2.6), flatten) +
    headwaterRise(z) +
    moraine(point.x, z)
  const flank = smooth(z, 1120, 1310) * smooth(Math.abs(offset), 38, 171)
  point.y +=
    flank *
    (13 * Math.cos(z * 0.053 + x * 0.046) +
      6 * Math.sin(x * 0.115) * Math.sin(z * 0.12) +
      0.03 * Math.abs(offset))
  // Drainage cuts across the higher ribs, tapering out at the valley floor.
  const relief = smooth(point.y - riverLevel(z), 5, 33) * smooth(z, 1060, 1250)
  const gully = Math.sin(
    0.12 * x + 0.057 * z + 1.26 * Math.sin(0.064 * z) + 0.37 * Math.cos(0.154 * x),
  )
  point.y +=
    relief *
    (5.3 * Math.abs(gully) - 4.4 + 1.72 * Math.cos(0.41 * x + 0.19 * z) * Math.sin(0.34 * z))
  // Exposed bedrock ribs frame the narrow source, well behind the fan.
  const spur = smooth(z, 1170, 1250) * (1 - smooth(z, 1310, 1430))
  const d = Math.abs(offset)
  point.y +=
    spur *
    smooth(d, 12, 37) *
    (1 - smooth(d, 47, 121)) *
    (10 + 2.7 * Math.sin(z * 0.082 + offset * 0.11) + 1.5 * Math.cos(x * 0.36 - z * 0.19))
  // The packed outer slopes use a coarse grid. Seat the trunks below
  // the interpolated crest even at the highest points of the rock ribs.
  if (treeGround) point.y -= spur * smooth(d, 16, 40) * 1.4
}

// Signed elevation above water. Broad meanders part around long bars, then
// rejoin. A smaller anabranch through the irises feeds the sheltered pool.
export function floodplainHeight(x: number, z: number) {
  const step = smooth
  const s = z - 1000
  const plain = step(z, 818, 965)
  const bend = s - 8
  const braid = axisAt(z) + plain * (8 * Math.sin(0.092 * bend) - 28 * Math.cos(0.043 * bend))
  // Below the canyon mouth, two distributaries spread radially across
  // the cone. Their separation increases downstream, towards smaller z.
  const fan = step(z, 1060, 1112)
  const radius = Math.max(0, 1240 - z)
  const apex = axisAt(z) + gorgeBend(z) + 2.4 * Math.sin(z * 0.12)
  const main = THREE.MathUtils.lerp(braid, apex + 0.06 * radius * Math.sin(z * 0.107), fan)
  const fork = THREE.MathUtils.lerp(
    braid + plain * (29 + 29 * Math.cos(0.035 * bend) + 6 * Math.sin(0.073 * s)),
    apex + radius * (0.41 + 0.055 * Math.sin(z * 0.09)),
    fan,
  )
  const outer = THREE.MathUtils.lerp(
    braid - plain * (21 + 24 * Math.cos(0.056 * s + 2)),
    apex - radius * (0.39 + 0.073 * Math.cos(z * 0.072)),
    fan,
  )
  const split = step(s, -74, -15) * (1 - step(s, 19, 50))
  const pool = Math.exp(-(((s - 10) / 3.8) ** 2))
  const axis = -76 + 0.3 * s
  const creek = THREE.MathUtils.lerp(
    main,
    axis - 1.85 * pool + 2.7 * Math.sin(0.32 * (s - 10)) * step(s, 10, 18),
    split,
  )
  const width = 1.05 + 2.65 * pool + 0.17 * Math.cos(s * 1.06) + 3.8 * (1 - step(s, -21, 4))
  const branch = THREE.MathUtils.lerp(
    fork,
    axis - (7.4 + 2 * Math.sin(0.23 * s)) * step(s, 3, 14),
    split,
  )
  const throat = Math.exp(-(((z - 841) / 22) ** 2))
  const widthMain = THREE.MathUtils.lerp(
    18 - plain * (9 + 2.8 * Math.sin(s * 0.087)) - 10.5 * throat,
    3.7 + 0.017 * radius,
    fan,
  )
  const margin = Math.min(
    Math.abs(x - main) - widthMain,
    Math.abs(x - fork) - (5.3 + 1.8 * Math.cos(0.125 * s)) * (1 - 0.4 * fan),
    Math.abs(x - outer) - (3.4 + 1.5 * Math.cos(0.17 * s)) * (1 - 0.15 * fan),
    Math.abs(x - creek) - width,
    Math.abs(x - branch) - 0.82 - 0.39 * Math.sin(s * 0.47),
  )
  const broad = step(Math.hypot(x - axis, s - 8), 10, 32)
  const ripple = THREE.MathUtils.lerp(
    Math.sin(x * 2.8 + s) * Math.sin(1.73 * s) + 0.7 * Math.cos(0.94 * x - s * 2),
    Math.sin(x * 0.36 + s * 0.4) + 0.7 * Math.cos(x * 0.59 - s * 0.22),
    broad,
  )
  const bar = broad * (0.5 + 0.5 * Math.cos(0.16 * x - 0.14 * s + Math.sin(0.08 * s)))
  const rise = step(margin + ripple * (0.22 + broad * 0.55), -1.42 - broad * 2, 0.94 + broad)
  const levee = step(margin, 0, 2.6 + 8 * bar)
  const land =
    0.51 +
    0.06 * ripple +
    0.105 * levee +
    0.05 * (1 - broad) * Math.sin(0.8 * x + s * 0.4) +
    broad * (0.36 * levee - 0.085 + 0.093 * Math.sin(x * 0.14 + s * 0.08))
  const fanLobe =
    fan * step(margin, 0, 3.5) * (1 - step(Math.abs(x - apex), 0.25 * radius, 4 + 0.61 * radius))
  const h = -0.38 + rise * (land + 0.009 * radius * fanLobe) * step(z, 810, 832) + moraine(x, z)
  // Small inlets between the moraine and the flower beds.
  if (z < 833 || z > 938 || h < -0.15 || h > 0.3) return h
  const pocket = Math.sin(0.81 * x + 0.63 * z) + 0.76 * Math.cos(1.19 * z - x * 0.31)
  return h + 0.045 * pocket * step(h, -0.15, 0) * (1 - step(h, 0, 0.3))
}

export async function buildShore(
  template: THREE.Mesh,
  bed: THREE.Mesh,
  pause?: () => Promise<void>,
) {
  const corridor = template.geometry.getAttribute("position")
  const bottom = bed.geometry.getAttribute("position")
  const stride = RIVER_COLUMNS + 1
  // Expand the bed and the one continuous reflector by the same amount.
  for (let i = 0; i < corridor.count; i++) {
    const z = corridor.getY(i) * template.matrix.elements[6]
    if (z <= 810) continue
    const x =
      corridor.getX(i) + setback(z) * ((2 * (i % stride)) / RIVER_COLUMNS - 1) + gorgeBend(z)
    corridor.setX(i, x)
    corridor.setZ(i, headwaterRise(z))
    bottom.setX(i, x)
  }
  const step = (low: number, high: number, x: number) => THREE.MathUtils.smoothstep(x, low, high)
  const bell = (x: number, width: number) => Math.exp(-((x / width) ** 2))
  const positions: number[] = [],
    indices: number[] = []
  const stones: THREE.Matrix4[] = [],
    tints: THREE.Color[] = []
  const wearLevels: number[] = []
  const headlands: THREE.Vector3[] = []
  const outcrops: THREE.Vector3[] = []
  const marsh: THREE.Vector3[] = []
  const banks: THREE.Vector3[] = []
  // Bake soft contact shadows once, in channel coordinates. One byte per
  // texel covers the whole approach, including the outside of the last bend.
  const shade = new Uint8Array(1024 * 4096)
  const contact = new THREE.DataTexture(shade, 1024, 4096, THREE.RedFormat)
  contact.magFilter = THREE.LinearFilter
  contact.minFilter = THREE.LinearMipmapLinearFilter
  contact.generateMipmaps = contact.needsUpdate = true
  function cast(x: number, z: number, radius: number, strength: number) {
    const cx = x * 3 + 768,
      cy = z * 3 + 320,
      r = 3 * radius
    for (let j = Math.max(0, Math.floor(cy - r)); j < Math.min(4096, cy + r); j++) {
      const dy = (j + 0.5 - cy) / r
      for (let i = Math.max(0, Math.floor(cx - r)); i < Math.min(1024, cx + r); i++) {
        const dx = (i + 0.5 - cx) / r
        const falloff = Math.max(0, 1 - dx * dx - dy * dy)
        const offset = j * 1024 + i
        shade[offset] = Math.max(shade[offset], 255 * strength * falloff * falloff)
      }
    }
  }
  const transform = new THREE.Object3D()
  const point = new THREE.Vector3(),
    next = new THREE.Vector3()
  let seed = 714
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  function stone(x: number, y: number, z: number, size: number, d: number) {
    const site = depositAt(x, z, y - riverLevel(z))
    // Bedded hornfels splits into plates. Jointed granite tends to produce
    // equant blocks and marble wears to paler, rounder cobbles.
    // A fraction of till and reworked gravel comes from upstream. Keep
    // neighbouring fragments of a block in the same source assemblage.
    const till = step(797, 825, z) * (1 - step(855, 893, z))
    const source = 0.5 + 0.5 * Math.sin(x * 7.3 + z * 1.9 + size * 38)
    const rock =
      source < 0.085 + 0.17 * site.wet + 0.18 * till
        ? depositAt(x, z + 38 + 138 * source * 2.2, y - riverLevel(z)).rock
        : site.rock
    const plate = rock === "hornfels"
    const marble = rock === "marble"
    const wear = Math.min(
      0.98,
      site.wear * (plate ? 0.7 : 1) + (marble ? 0.14 : 0) + random() * 0.085,
    )
    wearLevels.push(wear)
    const scale = size * (1 - 0.24 * site.lowland * site.wet)
    transform.position.set(x, y - (plate ? 0.115 : 0.19) * scale, z)
    if (size > 0.12) cast(x + size * 0.28, z + size * 0.12, size * 1.82, 0.86)
    transform.rotation.set((random() - 0.5) * 0.54, random() * Math.PI, (random() - 0.5) * 0.43)
    transform.scale.set(
      scale * (0.73 + 0.79 * random()) * (plate ? 1.28 : 1),
      scale * (0.4 + random() * 0.61) * (plate ? 0.55 : 1),
      scale * 0.82,
    )
    transform.updateMatrix()
    stones.push(transform.matrix.clone())
    tints.push(
      new THREE.Color(plate ? 0x575f68 : marble ? 0xb4a996 : 0x8f8980).multiplyScalar(
        (0.59 + 0.56 * random()) * (0.7 + 0.3 * step(-0.3, 0.6, d)),
      ),
    )
  }
  // Gravel fans project into the channel where it slows down on the inside
  // of a bend. The shoal continues under the water, intersecting the bed.
  const wetSlope = 0.47
  const crossSection = [
    -5, -2.6, -1.2, -0.6, -0.22, 0, 0.22, 0.51, 0.92, 1.5, 2.3, 3.6, 5.5, 9, 16, 28, 50, 90, 165,
    340, 750,
  ]
  for (const side of [-1, 1]) {
    // Interpolate the varying section spacing to keep the shoreline curved
    // even in the last bend, where source sections are over four metres apart.
    for (let row = -64; row <= (corridor.count / stride - 1) * 3; row++) {
      if (row % 64 === 0) await pause?.()
      const index = Math.max(0, Math.floor(row / 3)) * stride + (side > 0 ? RIVER_COLUMNS : 0)
      point.fromBufferAttribute(corridor, index).applyMatrix4(template.matrix)
      if (row > 0 && row % 3)
        point.lerp(
          next.fromBufferAttribute(corridor, index + stride).applyMatrix4(template.matrix),
          (row % 3) / 3,
        )
      const z = point.z + Math.min(row, 0) * 2
      const level = riverLevel(z)
      const cape = step(-124, -42, z) * (1 - step(2, 105, z))
      const shoal =
        side > 0
          ? 6.5 * bell(z - 1021, 13) + 3.4 * bell(z - 86, 21) + 3 * bell(z - 702, 45)
          : 4 * bell(z - 442, 42) + 3 * bell(z - 992, 12) + 3 * bell(z - 174, 25)
      const ripple =
        0.38 * Math.sin(z * 0.55 + side) +
        0.16 * Math.sin(z * 1.73) +
        0.82 * Math.sin(z * 0.119 + side)
      const mouth = Math.max(0, -z)
      const edge =
        point.x +
        side *
          (mouth * (side > 0 ? 0.64 : 0.36) +
            mouth * mouth * 0.0036 -
            2.1 -
            shoal +
            ripple -
            13 * bell(mouth - (side > 0 ? 42 : 64), 17) * step(0, 24, mouth))
      const offset = positions.length / 3
      const height = (d: number) => {
        const beach = d < 0 ? d * wetSlope : Math.min(0.78, d * (0.33 - 0.018 * shoal))
        const headland =
          cape *
          (1 - Math.exp(-Math.max(d, 0) * 0.055)) *
          (4.1 +
            1.7 * Math.sin(z * 0.084 + side) +
            1.08 * Math.sin(d * 0.16 + z * 0.12) +
            0.3 * Math.sin(d * 0.75 + z * 0.3))
        const relief =
          (0.105 * Math.sin(z * 0.67 + d * 2.4) + 0.07 * Math.cos(z * 1.42 - d * 3.2)) *
          step(-0.35, 1, d)
        return (
          level +
          beach +
          headland +
          relief -
          (1 - step(-123, -88, z)) * 3 -
          step(4, 14, d) * (1 - cape) * 2.7 +
          moraine(edge + side * d, z)
        )
      }
      for (const [i, d] of crossSection.entries()) {
        positions.push(edge + side * d, height(d), z)
        if (row === -64 || i === 0) continue
        const a = offset + i - 1,
          b = a - crossSection.length
        if (side > 0) indices.push(b, a, b + 1, b + 1, a, a + 1)
        else indices.push(b, b + 1, a, b + 1, a + 1, a)
      }
      if (z < RIVER_SHORE_START || z > 1130) continue
      // Group the rushes in sheltered reaches. Interpolate on the actual
      // triangles between this section and the previous one.
      if (
        z > 6 &&
        z < 833 &&
        Math.sin(0.153 * z + side) + 0.64 * Math.cos(0.35 * z - side) > -0.45
      ) {
        for (let k = 0; k < 20; k++) {
          // Flooded sedges give way to loose tussocks on the upper bank.
          const i = 6 + (k % 7)
          const j = offset + i
          const u = 0.5 + 0.48 * Math.sin(z * 12.7 + k * 77)
          const v = (1 - u) * (0.5 + 0.5 * Math.cos(k * 3.1 + z * 5.6))
          const at = (k: number) =>
            positions[3 * j + k] * (1 - u - v) +
            positions[3 * (j - 1) + k] * u +
            positions[3 * (j - crossSection.length) + k] * v
          if (at(1) < level - 0.04 || at(1) > level + 1.15) continue
          banks.push(new THREE.Vector3(at(0), at(1), at(2)))
          cast(at(0), at(2), 0.53, 0.37)
        }
      }
      // Stagger groups of firs around the lip of the inlet. Use actual mesh
      // vertices for the roots, especially on the steeper side of the cape.
      if (row < 0 && z > -86) {
        for (const d of [5.5, 9, 16, 28, 50, 90]) {
          const gap = Math.sin(z * 0.19 + d * 0.25 + side) + Math.cos(d * 0.33 - z * 0.047)
          if (gap > -0.32 && random() < 0.36)
            headlands.push(new THREE.Vector3(edge + side * d, height(d) - 0.22, z))
        }
        if (row % 4 === 0) {
          const d = random() * 3
          outcrops.push(new THREE.Vector3(edge + side * d, height(d) - 0.45, z))
        }
      }
      const cluster = 0.5 + 0.5 * Math.sin(z * 0.33 + side) * Math.cos(z * 0.16)
      const count = Math.round((2.2 + shoal * 1.8 + cape * 5) * cluster)
      for (let k = 0; k < count; k++) {
        const d = random() * 3.55 - 0.9
        const size = 0.04 + random() ** 3 * (0.39 + 0.15 * shoal + cape * 0.81)
        stone(edge + side * d, height(d), z + (random() - 0.5) * 0.36, size, d)
      }
    }
  }
  // At the lake the last split spills around two reed-covered lobes. Keep
  // the central distributary and the side cuts on the original lake plane.
  const bankEnd = indices.length
  const deltaStart = positions.length / 3
  const bankRows = deltaStart / (2 * crossSection.length)
  const waterline = crossSection.indexOf(0)
  const deltaCols = 180,
    deltaRows = 184,
    spacing = 0.45
  for (let row = 0; row <= deltaRows; row++) {
    if (row % 32 === 0) await pause?.()
    const z = (row - deltaRows) * spacing
    const lakeward = -z
    for (let col = 0; col <= deltaCols; col++) {
      const x = (col - deltaCols / 2) * spacing
      const side = x < 0 ? -1 : 1
      const lobe = 7.6 + lakeward * (0.226 + 0.047 * side) + 1.36 * Math.sin(0.14 * lakeward + side)
      const spread = step(0, 25, lakeward) * (1 - step(48 + side * 9, 71 + side * 8, lakeward))
      const margin = (2.6 + lakeward * 0.135) * spread - Math.abs(Math.abs(x) - lobe)
      const wash = Math.sin(z * 0.43 + x * 0.6) + 0.55 * Math.sin(x * 1.35 - z * 0.32)
      const h = -0.34 + step(-1, 1.1, margin + 0.9 * wash) * spread * (0.56 + 0.086 * wash)
      const a = positions.length / 3
      positions.push(x, h, z)
      const b = a - deltaCols - 1
      if (row && col) indices.push(b - 1, a - 1, a, b - 1, a, b)
      if (h > -0.08 && Math.sin(0.41 * x - 0.22 * z) + wash > -0.84)
        marsh.push(new THREE.Vector3(x, h, z))
    }
  }
  // Grade the spacing away from the pool in both directions. The outermost
  // columns tuck under the gravel generated from the same section above.
  const half = 110
  const columns = half * 2 + 1
  const first = positions.length / 3
  const deltaEnd = indices.length
  let section = 0
  const depth = (i: number) => corridor.getY(i) * template.matrix.elements[6]
  for (
    let z = 810;
    z < depth(corridor.count - 1);
    z += z < 896 ? 0.66 : Math.min(z < 1270 ? 2.25 : 6.9, 0.24 + 0.00055 * (z - 1010) ** 2)
  ) {
    await pause?.()
    while (depth(section + stride) < z) section += stride
    const t = (z - depth(section)) / (depth(section + stride) - depth(section))
    const edgeAt = (i: number) =>
      THREE.MathUtils.lerp(corridor.getX(i), corridor.getX(i + stride), t)
    const left = edgeAt(section),
      right = edgeAt(section + RIVER_COLUMNS)
    const middle = (left + right) / 2
    for (let col = -half; col <= half; col++) {
      const u = col / half
      const x = middle + u * (0.2 + 0.8 * u * u) * ((right - left) / 2 + 2)
      const a = positions.length / 3
      const h = floodplainHeight(x, z)
      const y = riverLevel(z) + h
      positions.push(x, y, z)
      if (z > 833 && z < 938 && h > -0.04 && h < 0.3 && col > -half) {
        // Scatter the rushes along the two edges of the bar triangle.
        const patch = Math.sin(x * 0.93 + z * 0.52) + 0.71 * Math.cos(z * 1.28 - x * 0.37)
        for (const i of [a - 1, a - columns]) {
          const t = 0.41 + 0.4 * Math.cos(3.21 * i + 12.4 * z)
          if (patch < t - 0.42) continue
          const root = new THREE.Vector3(x, y, z).lerp(point.fromArray(positions, 3 * i), t)
          if (root.y < riverLevel(root.z) - 0.045) continue
          banks.push(root)
          cast(root.x, root.z, 0.64, 0.58)
        }
      }
      if (z < 897 && h > 0.22 && moraine(x, z) > 0.15 && random() < 0.043) {
        const size = 0.08 + 1.08 * random() ** 2
        stone(x, y, z, size, h)
        // Smaller fragments accumulate around the foot of exposed blocks.
        if (size > 0.58)
          for (let i = 0; i < 4; i++) {
            const a = i * 2.4 + z * 0.75
            const px = x + Math.cos(a) * size * (0.81 + 0.69 * random())
            const pz = z + Math.sin(a) * size * (0.86 + 0.41 * random())
            const level = floodplainHeight(px, pz)
            stone(px, riverLevel(pz) + level, pz, size * (0.14 + 0.33 * random()), level)
          }
      }
      // Cobbles settle in pockets on the lower, bare tips of the bars.
      if (
        z < 1100 &&
        h > -0.06 &&
        h < 0.18 &&
        Math.sin(x * 0.63 + z * 0.45) > 0.43 &&
        random() < 0.34
      )
        stone(x, y, z, 0.038 + (z < 938 ? 0.64 : 0.21) * random() ** 2, h * 3)
      const b = a - columns
      if (z > 810 && col > -half) indices.push(b - 1, a - 1, a, b - 1, a, b)
    }
  }
  await pause?.()
  for (let i = 0; i < bottom.count; i++) {
    const bank = Math.abs((2 * (i % stride)) / RIVER_COLUMNS - 1)
    const z = -bottom.getY(i)
    const depth = 1.75 - 1.43 * bank ** 2 - 0.29 * Math.sin(z * 0.09) + 0.14 * Math.sin(i * 4.34)
    bottom.setZ(i, corridor.getZ(i) - Math.max(0.12, depth))
  }
  bottom.needsUpdate = true
  bed.geometry.computeVertexNormals()
  bed.geometry.computeBoundingBox()
  bed.geometry.computeBoundingSphere()
  const geometry = new THREE.BufferGeometry()
  await pause?.()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  await pause?.()
  geometry.computeVertexNormals()
  await pause?.()
  // Outside the pool the triangles span several metres. Intersect the
  // vertical through each root with the actual triangle, not the unmeshed
  // height function. Rows and the two ends of every section are ordered.
  const grid = geometry.getAttribute("position")
  function barHeight(x: number, z: number) {
    let row = 0,
      last = (grid.count - first) / columns - 1
    if (last < 1 || z < grid.getZ(first) || z > grid.getZ(first + last * columns)) return -Infinity
    while (last - row > 1) {
      const mid = (row + last) >> 1
      if (grid.getZ(first + mid * columns) > z) last = mid
      else row = mid
    }
    let a = first + row * columns,
      b = a + columns - 1
    const t = (z - grid.getZ(a)) / (grid.getZ(a + columns) - grid.getZ(a))
    const lerp = THREE.MathUtils.lerp
    const edge = (i: number) => lerp(grid.getX(i), grid.getX(i + columns), t)
    if (x < edge(a) || x > edge(b)) return -Infinity
    while (b - a > 1) {
      const mid = (a + b) >> 1
      if (edge(mid) > x) b = mid
      else a = mid
    }
    const diagonal = lerp(grid.getX(a), grid.getX(b + columns), t)
    const y = lerp(grid.getY(a), grid.getY(b + columns), t)
    const i = x < diagonal ? a + columns : a
    const slope = (grid.getY(i + 1) - grid.getY(i)) / (grid.getX(i + 1) - grid.getX(i))
    return y + (x - diagonal) * slope - riverLevel(z)
  }
  // Positive below the waterline. The highest of the banks, bars and
  // delta triangles determines whether a simulation cell is wet.
  function waterDepth(x: number, z: number) {
    if (z < RIVER_SHORE_START) return Infinity
    const stride = crossSection.length
    let row = 0,
      last = bankRows - 1
    while (last - row > 1) {
      const mid = (row + last) >> 1
      if (grid.getZ(mid * stride) > z) last = mid
      else row = mid
    }
    const t = (z - grid.getZ(row * stride)) / (grid.getZ(last * stride) - grid.getZ(row * stride))
    const i = row * stride + waterline,
      j = i + bankRows * stride
    const left = THREE.MathUtils.lerp(grid.getX(i), grid.getX(i + stride), t)
    const right = THREE.MathUtils.lerp(grid.getX(j), grid.getX(j + stride), t)
    let depth = wetSlope * Math.min(x - left, right - x)
    if (z >= 810) depth = Math.min(depth, -barHeight(x, z))
    if (z <= 0 && z >= -deltaRows * spacing && Math.abs(x) <= (deltaCols / 2) * spacing) {
      const col = x / spacing + deltaCols / 2,
        row = z / spacing + deltaRows
      const c = Math.min(Math.floor(col), deltaCols - 1),
        r = Math.min(Math.floor(row), deltaRows - 1)
      const u = col - c,
        v = row - r
      const a = deltaStart + r * (deltaCols + 1) + c
      // The diagonal runs from (0,0) to (1,1), just as in the index buffer.
      const y =
        (1 - Math.max(u, v)) * grid.getY(a) +
        Math.min(u, v) * grid.getY(a + deltaCols + 2) +
        Math.abs(u - v) * grid.getY(a + (u > v ? 1 : deltaCols + 1))
      depth = Math.min(depth, -y)
    }
    return depth
  }
  const shore = new THREE.Mesh(geometry, bed.material)
  shore.name = "gravel-fans"
  shore.userData.riverMaterial = "terrain"
  // Equal topology lets each instance interpolate between the exposed
  // fracture and a water-worn cobble in the same draw.
  const cobble = weatheredRock(2.4, 0.11)
  const worn = weatheredRock(5.7, 0.79)
  cobble.setAttribute("wornPosition", worn.getAttribute("position"))
  cobble.setAttribute("wornNormal", worn.getAttribute("normal"))
  worn.dispose()
  const wear = new THREE.InstancedBufferAttribute(new Float32Array(stones.length), 1)
  wear.setUsage(THREE.DynamicDrawUsage)
  cobble.setAttribute("wear", wear)
  const pebbles = new THREE.InstancedMesh(
    cobble,
    new THREE.MeshStandardMaterial({ roughness: 0.78 }),
    stones.length,
  )
  pebbles.name = "waterline-stones"
  pebbles.userData.riverMaterial = "gravel"
  pebbles.count = 0
  pebbles.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  pebbles.setColorAt(0, tints[0])
  pebbles.instanceColor!.setUsage(THREE.DynamicDrawUsage)
  pebbles.frustumCulled = false
  // Each strip was built in increasing z. Both the route and its reflection
  // look upstream, so entire rows behind the eye can stay in the index buffer.
  const index = geometry.index!
  function drawStrip(start: number, end: number, width: number, behind: number) {
    const rowSize = (width - 1) * 6
    let low = 0
    let high = (end - start) / rowSize
    while (low < high) {
      const mid = (low + high) >> 1
      const vertex = index.getX(start + mid * rowSize)
      if (grid.getZ(vertex + width) < behind) low = mid + 1
      else high = mid
    }
    const first = start + low * rowSize
    if (first < end) geometry.addGroup(first, end - first, 0)
  }
  const showStones = (eye: THREE.Vector3) => {
    // The raised moraine hides the detailed upstream bars from the lake
    // and the lower bends. The delta itself lies entirely behind z=0.
    // Visibility is refreshed after 1.5 m of travel, including in reverse.
    const behind = eye.z - 2
    geometry.clearGroups()
    drawStrip(0, bankEnd / 2, crossSection.length, behind)
    drawStrip(bankEnd / 2, bankEnd, crossSection.length, behind)
    if (eye.z < 12) drawStrip(bankEnd, deltaEnd, deltaCols + 1, behind)
    if (eye.z >= 350) drawStrip(deltaEnd, index.count, columns, behind)
    let count = 0
    for (let i = 0; i < stones.length; i++) {
      point.setFromMatrixPosition(stones[i])
      if (point.z < eye.z - 4 || point.distanceToSquared(eye) > 110 * 110) continue
      pebbles.setMatrixAt(count, stones[i])
      wear.setX(count, wearLevels[i])
      pebbles.setColorAt(count++, tints[i])
    }
    updateInstances(pebbles, count, wear)
  }
  return {
    shore,
    pebbles,
    showStones,
    headlands,
    outcrops,
    contact,
    cast,
    barHeight,
    waterDepth,
    marsh,
    banks,
  }
}
