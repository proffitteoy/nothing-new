import * as THREE from "three"

// The packed channel has 24 spans across each section. Use its actual edges
// rather than a second approximation of the kilometre-long camera spline.
export const RIVER_COLUMNS = 24
export const riverLevel = (z: number) => 0.006 * Math.max(0, z - 2.6)

export function buildShore(template: THREE.Mesh, bed: THREE.Mesh) {
  const corridor = template.geometry.getAttribute("position")
  const bottom = bed.geometry.getAttribute("position")
  const stride = RIVER_COLUMNS + 1
  const step = (low: number, high: number, x: number) => THREE.MathUtils.smoothstep(x, low, high)
  const bell = (x: number, width: number) => Math.exp(-((x / width) ** 2))
  const positions: number[] = [],
    indices: number[] = []
  const stones: THREE.Matrix4[] = [],
    tints: THREE.Color[] = []
  const headlands: THREE.Vector3[] = []
  const outcrops: THREE.Vector3[] = []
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
  // Gravel fans project into the channel where it slows down on the inside
  // of a bend. The shoal continues under the water, intersecting the bed.
  const crossSection = [
    -5, -2.6, -1.2, -0.6, -0.22, 0, 0.22, 0.51, 0.92, 1.5, 2.3, 3.6, 5.5, 9, 16, 28, 50, 90, 165,
    340, 750,
  ]
  for (const side of [-1, 1]) {
    // Interpolate the varying section spacing to keep the shoreline curved
    // even in the last bend, where source sections are over four metres apart.
    for (let row = -64; row <= (corridor.count / stride - 1) * 3; row++) {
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
        const beach = d < 0 ? d * 0.47 : Math.min(0.78, d * (0.33 - 0.018 * shoal))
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
          step(4, 14, d) * (1 - cape) * 2.7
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
      if (z < -95 || z > 1130) continue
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
        transform.position.set(
          edge + side * d,
          height(d) - 0.14 * size,
          z + (random() - 0.5) * 0.36,
        )
        if (size > 0.12)
          cast(
            transform.position.x + size * 0.28,
            transform.position.z + size * 0.12,
            size * 1.82,
            0.86,
          )
        transform.rotation.set((random() - 0.5) * 0.54, random() * Math.PI, (random() - 0.5) * 0.43)
        transform.scale.set(size * (0.8 + 0.42 * random()), size * (0.32 + random() * 0.46), size)
        transform.updateMatrix()
        stones.push(transform.matrix.clone())
        tints.push(
          new THREE.Color().setHSL(
            0.05 + random() * 0.07,
            0.035 + random() * 0.11,
            (0.075 + random() * 0.125) * (0.6 + 0.4 * step(-0.3, 0.6, d)),
          ),
        )
      }
    }
  }
  for (let i = 0; i < bottom.count; i++) {
    const bank = Math.abs((2 * (i % stride)) / RIVER_COLUMNS - 1)
    const z = -bottom.getY(i)
    const depth = 1.75 - 1.43 * bank ** 2 - 0.29 * Math.sin(z * 0.09) + 0.14 * Math.sin(i * 4.34)
    bottom.setZ(i, -Math.max(0.12, depth))
  }
  bottom.needsUpdate = true
  bed.geometry.computeVertexNormals()
  bed.geometry.computeBoundingSphere()
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const shore = new THREE.Mesh(geometry, bed.material)
  shore.name = "gravel-fans"
  shore.userData.riverMaterial = "terrain"
  // Rounded, fractured cobbles share one mesh. Displace by position so that
  // duplicated vertices along the sphere's UV seam stay welded.
  const cobble = new THREE.IcosahedronGeometry(1, 2)
  const vertices = cobble.getAttribute("position")
  for (let i = 0; i < vertices.count; i++) {
    const { x, y, z } = point.fromBufferAttribute(vertices, i)
    const r =
      0.96 + 0.073 * Math.sin(4 * x + 2 * z) * Math.cos(6 * y + z) + 0.052 * Math.sin(8 * z + 5 * x)
    vertices.setXYZ(i, x * r + 0.125 * y, Math.min(0.74, y * r) + 0.075 * x, z * r + 0.06 * y)
  }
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
  const showStones = (eye: THREE.Vector3) => {
    let count = 0
    for (let i = 0; i < stones.length; i++) {
      point.setFromMatrixPosition(stones[i])
      if (point.z < eye.z - 4 || point.distanceToSquared(eye) > 110 * 110) continue
      pebbles.setMatrixAt(count, stones[i])
      pebbles.setColorAt(count++, tints[i])
    }
    pebbles.count = count
    pebbles.instanceMatrix.needsUpdate = true
    pebbles.instanceColor!.needsUpdate = true
  }
  return { shore, pebbles, showStones, headlands, outcrops, contact, cast }
}
