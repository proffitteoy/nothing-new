import * as THREE from "three"
import { MeshBVH } from "three-mesh-bvh"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import sharp from "sharp"
import { projects, roomTargets } from "./projects"
import { coffeeSteam, deskHit, findBooks, takeFromDesk } from "./desk"
import { bindBooks, bookshelf } from "./books"
import { DESK_POSITION, directWorldCamera } from "../../lib/world-camera"
import { decodeProjectRoom } from "../../scripts/project-room-test-utils"

const bytes = readFileSync(new URL("../../public/projects-room/study.glb", import.meta.url))
const { asset, binary } = await decodeProjectRoom(bytes)
const gltf = asset as {
  nodes: { name?: string; mesh?: number; translation?: number[] }[]
  meshes: {
    primitives: { indices?: number; attributes: { POSITION: number; NORMAL?: number } }[]
  }[]
  accessors: { count: number }[]
  materials: {
    extensions?: { KHR_materials_unlit?: object }
    normalTexture?: object
    occlusionTexture?: object
    emissiveTexture?: object
    pbrMetallicRoughness?: { baseColorTexture?: object; metallicRoughnessTexture?: object }
  }[]
  buffers: { uri?: string }[]
  images: { uri?: string; bufferView?: number }[]
}

test("the shipped GLB is self-contained and within the agreed scene budget", () => {
  assert.equal(bytes.toString("ascii", 0, 4), "glTF")
  assert.equal(bytes.readUInt32LE(4), 2)
  assert.equal(bytes.readUInt32LE(8), bytes.length)
  assert.ok(bytes.length < 8 * 1024 * 1024, "the complete PBR model must remain below 8 MiB")
  assert.ok(
    gltf.materials.filter((mat) => !mat.extensions?.KHR_materials_unlit).length >= 3 &&
      gltf.materials.some(
        (mat) =>
          mat.pbrMetallicRoughness?.metallicRoughnessTexture &&
          mat.normalTexture &&
          mat.occlusionTexture &&
          mat.emissiveTexture,
      ),
    "retain material response and independent screen emission instead of flattening the room into unlit colour",
  )
  assert.ok(
    gltf.buffers.every((buffer) => !buffer.uri),
    "no runtime dependency on remote model buffers",
  )
  assert.ok(
    gltf.images.every((image) => !image.uri && image.bufferView !== undefined),
    "textures are embedded",
  )
  const primitives = gltf.meshes.flatMap((mesh) => mesh.primitives)
  assert.ok(
    primitives.every((primitive) => primitive.attributes.NORMAL !== undefined),
    "PBR lighting needs the authored surface normals",
  )
  const triangles = primitives.reduce(
    (total, primitive) =>
      total + gltf.accessors[primitive.indices ?? primitive.attributes.POSITION].count / 3,
    0,
  )
  assert.ok(triangles < 100000, `all geometry, including hidden walls: ${triangles}`)
  assert.ok(primitives.length < 80, "asset primitives fit the draw call budget")
})

test("every accessible entry has both real geometry and a projection anchor in the exported asset", () => {
  const named = new Map(gltf.nodes.map((node) => [node.name, node]))
  for (const id of roomTargets) {
    assert.ok(named.get(id)?.mesh !== undefined, `${id} is clickable geometry`)
    assert.ok(named.has(`anchor_${id}`), `${id} has a label anchor`)
  }
  for (const wall of ["wall_back", "wall_left", "wall_right"])
    assert.ok(named.get(wall)?.mesh !== undefined)
})

test("resting assemblies keep surface contact and distinct orientations in the shipped geometry", () => {
  const parents = new Map<number, number>()
  asset.nodes.forEach((node: { children?: number[] }, index: number) => {
    for (const child of node.children ?? []) parents.set(child, index)
  })
  const matrixFor = (index: number): THREE.Matrix4 => {
    const node = asset.nodes[index]
    const local = node.matrix
      ? new THREE.Matrix4().fromArray(node.matrix)
      : new THREE.Matrix4().compose(
          new THREE.Vector3().fromArray(node.translation ?? [0, 0, 0]),
          new THREE.Quaternion().fromArray(node.rotation ?? [0, 0, 0, 1]),
          new THREE.Vector3().fromArray(node.scale ?? [1, 1, 1]),
        )
    return parents.has(index) ? matrixFor(parents.get(index)!).multiply(local) : local
  }
  for (const [name, support] of [
    ["gudhi", 0.459],
    ["animeko", 0.459],
    ["notes", 0.74],
    ["headphones", 0.76516],
    ["stoneware", 0.74],
    ["drafting-pencil", 0.74],
    ["mouse", 0.746],
    ["mechanical-keys", 0.765],
    ["notebook-keys", 0.9198],
    ["wall_back-tools", 1.437],
    ["book-ribbon", 0.74],
  ] as const) {
    const index = asset.nodes.findIndex((node: { name: string }) => node.name === name)
    const node = asset.nodes[index],
      matrix = matrixFor(index)
    let bottom = Infinity
    for (const primitive of asset.meshes[node.mesh].primitives) {
      const accessor = asset.accessors[primitive.attributes.POSITION]
      const view = asset.bufferViews[accessor.bufferView]
      for (let i = 0; i < accessor.count; i++) {
        const offset =
          (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0) + i * (view.byteStride ?? 12)
        const point = new THREE.Vector3(
          binary.readFloatLE(offset),
          binary.readFloatLE(offset + 4),
          binary.readFloatLE(offset + 8),
        ).applyMatrix4(matrix)
        bottom = Math.min(bottom, point.y)
      }
    }
    assert.ok(
      Math.abs(bottom - support) < 0.0015,
      `${name} rests on its support: ${bottom} vs ${support}`,
    )
  }
  for (const name of ["animeko", "headphones", "notes"]) {
    const index = asset.nodes.findIndex((node: { name: string }) => node.name === name)
    const rotation = new THREE.Quaternion().setFromRotationMatrix(matrixFor(index))
    assert.ok(
      rotation.angleTo(new THREE.Quaternion()) > Math.PI / 180,
      `${name} keeps its authored resting angle`,
    )
  }
})

test("movable fittings stay with their owners and the keyboard cannot replace the book mesh", () => {
  for (const [name, owner] of [
    ["wall_back-tools", "wall_back"],
    ["wall_right-pins", "wall_right"],
    ["book-ribbon", "notes"],
    ["manuscript-clip", "rumor"],
    ["mechanical-keys", "room"],
    ["notebook-keys", "iris"],
    ["stoneware", "room"],
    ["lamp-hardware", "room"],
  ]) {
    const id = gltf.nodes.findIndex((node) => node.name === name)
    const parent = asset.nodes.find((node: { children?: number[] }) => node.children?.includes(id))
    assert.equal(parent?.name, owner, name)
    const [part] = asset.meshes[asset.nodes[id].mesh].primitives
    const mat = asset.materials[part.material]
    if (owner === "room") assert.notEqual(mat.name, "Interior PBR surfaces")
    if (name === "lamp-hardware") assert.match(mat.name, /^desk_lamp_arm_01/)
    if (name === "stoneware") {
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute(
        "position",
        new THREE.BufferAttribute(attribute(part.attributes.POSITION, 3), 3),
      )
      geometry.setIndex(Array.from(attribute(part.indices, 1)))
      const origin = new THREE.Vector3(-1.0843, 0.851, -0.3987).sub(
        new THREE.Vector3().fromArray(parent.translation),
      )
      const hit = new MeshBVH(geometry).raycastFirst(
        new THREE.Ray(origin, new THREE.Vector3(0, -1, 0)),
        THREE.DoubleSide,
      )
      assert.ok(
        hit && hit.distance > 0.009 && hit.distance < 0.013,
        "coffee sits below the steam and rim",
      )
      geometry.dispose()
    }
  }
})

test("desk interactions stay on the lamp, cup and writing surface and leave orbit drags alone", () => {
  const group = new THREE.Group()
  group.name = "room"
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial())
  group.add(mesh)
  const point = new THREE.Vector3(-1.0843, 0.82, -0.3987)
  assert.equal(deskHit(mesh, point, false)?.action, "coffee")
  assert.equal(deskHit(mesh, point.setY(0.74), true), null)
  const lamp = asset.materials.find((m: { name: string }) => m.name === "desk_lamp_arm_01")
  mesh.material.name = lamp.name
  assert.equal(deskHit(mesh, point, false)?.action, "lamp")
  group.remove(mesh)
  mesh.material.name = "Interior PBR surfaces"
  mesh.name = "wall_back"
  point.set(1.12, 1.88, -1.5385)
  assert.deepEqual(deskHit(mesh, point, true), { action: "draw", u: 0.5, v: 0.5 })
  assert.equal(deskHit(mesh, point, false), null)
  assert.equal(deskHit(mesh, point.setX(0.38), true), null)
  assert.equal(deskHit(mesh, point.set(1.52, 1.45, -1.49), true)?.action, "erase")
  const eraser = new THREE.Mesh()
  mesh.add(eraser)
  assert.equal(deskHit(eraser, point, true)?.action, "erase")

  const scene = new THREE.Scene()
  const update = coffeeSteam(scene)
  const camera = new THREE.PerspectiveCamera()
  directWorldCamera(camera, -1)
  update(0.6, camera)
  const steam = scene.getObjectByName("coffee-steam") as THREE.Mesh
  assert.ok(steam.visible)
  assert.ok(steam.position.distanceTo(new THREE.Vector3(-1.0843, 0.851, -0.3987)) < 0.001)
  update(5, camera)
  assert.ok(!steam.visible)
})

test("phone framing includes the paper area and side cabinet entrances", () => {
  for (const [width, height] of [
    [390, 844],
    [320, 568],
  ]) {
    const camera = new THREE.PerspectiveCamera(47, width / height, 0.05, 35)
    directWorldCamera(camera, -1)
    camera.updateMatrixWorld()
    for (const name of roomTargets) {
      const index = asset.nodes.findIndex(
        (node: { name: string }) => node.name === `anchor_${name}`,
      )
      const node = asset.nodes[index]
      assert.ok(
        !asset.nodes.some((parent: { children?: number[] }) => parent.children?.includes(index)),
        "exported anchors use world coordinates",
      )
      const point = new THREE.Vector3().fromArray(node.translation).project(camera)
      assert.ok(
        Math.abs(point.x) < 0.94 && Math.abs(point.y) < 0.9 && Math.abs(point.z) < 1,
        `${name} remains inside the ${width}x${height} frame`,
      )
    }
    for (const x of [-1, 0, 1]) {
      const ray = new THREE.Raycaster()
      ray.setFromCamera(new THREE.Vector2(x, -1), camera)
      const floor = ray.ray.intersectPlane(
        new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
        new THREE.Vector3(),
      )
      assert.ok(
        floor && Math.abs(floor.x) < 2.25 && floor.z < 2.4,
        "the floor fills the lower frame",
      )
    }
  }
})

test("surface charts do not overlap and contaminate other room materials", () => {
  const resolution = 512
  const owners = new Int32Array(resolution * resolution).fill(-1)
  let triangle = 0
  let covered = 0
  let overlaps = 0
  for (const mesh of asset.meshes) {
    for (const primitive of mesh.primitives) {
      if (primitive.attributes.TEXCOORD_0 === undefined) {
        assert.equal(
          asset.accessors[primitive.attributes.COLOR_0]?.count,
          asset.accessors[primitive.attributes.POSITION].count,
          "unmapped parts need paint on every vertex",
        )
        assert.equal(
          asset.materials[primitive.material].pbrMetallicRoughness.baseColorTexture,
          undefined,
        )
        continue
      }
      const accessor = asset.accessors[primitive.attributes.TEXCOORD_0]
      const view = asset.bufferViews[accessor.bufferView]
      const indices = asset.accessors[primitive.indices]
      const indexView = asset.bufferViews[indices.bufferView]
      const indexBytes = indices.componentType === 5123 ? 2 : 4
      const uvAt = (index: number) => {
        const offset = (indexView.byteOffset ?? 0) + (indices.byteOffset ?? 0) + index * indexBytes
        const vertex = indexBytes === 2 ? binary.readUInt16LE(offset) : binary.readUInt32LE(offset)
        const uvOffset =
          (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0) + vertex * (view.byteStride ?? 8)
        return [binary.readFloatLE(uvOffset), binary.readFloatLE(uvOffset + 4)]
      }
      for (let i = 0; i < indices.count; i += 3) {
        triangle++
        const uv = [uvAt(i), uvAt(i + 1), uvAt(i + 2)]
        // Screens, print and pooled key colours intentionally use the other bands.
        if (uv.some(([u, v]) => u < 0 || u > 0.75 || v < 0.25 || v > 1)) continue
        const [a, b, c] = uv.map(([u, v]) => [
          (u / 0.75) * resolution,
          ((v - 0.25) / 0.75) * resolution,
        ])
        const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if (Math.abs(area) < 0.01) continue
        const left = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])))
        const right = Math.min(resolution - 1, Math.ceil(Math.max(a[0], b[0], c[0])))
        const top = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])))
        const bottom = Math.min(resolution - 1, Math.ceil(Math.max(a[1], b[1], c[1])))
        for (let y = top; y <= bottom; y++) {
          for (let x = left; x <= right; x++) {
            const px = x + 0.5 - a[0],
              py = y + 0.5 - a[1]
            const u = (px * (c[1] - a[1]) - py * (c[0] - a[0])) / area
            const v = ((b[0] - a[0]) * py - (b[1] - a[1]) * px) / area
            // Ignore shared edges; only intersecting triangle interiors are defects.
            if (u <= 0.025 || v <= 0.025 || u + v >= 0.975) continue
            const pixel = y * resolution + x
            if (owners[pixel] !== -1) overlaps++
            else covered++
            owners[pixel] = triangle
          }
        }
      }
    }
  }
  assert.ok(covered > 10000, "exercise actual baked surfaces, rather than only print patches")
  assert.equal(overlaps, 0, `overlapping lightmap interiors: ${overlaps} sampled texels`)
})

test("project migration preserves destinations, research status, and upstream attribution", () => {
  assert.equal(new Set(projects.map((project) => project.id)).size, 6)
  assert.deepEqual(
    projects
      .filter((project) => project.contribution)
      .map((project) => new URL(project.href).pathname)
      .sort(),
    ["/GUDHI/gudhi-devel", "/open-ani/animeko"],
  )
  assert.equal(projects.filter((project) => project.category.includes("论文在投")).length, 2)
  assert.ok(projects.every((project) => new URL(project.href).protocol === "https:"))
})

test("screen artwork survives export at its dedicated atlas resolution", async () => {
  const texture = asset.materials.find(
    (mat: { name: string }) => mat.name === "Interior PBR surfaces",
  ).emissiveTexture.index
  const imageIndex = asset.textures[texture].extensions.EXT_texture_webp.source
  const image = asset.bufferViews[asset.images[imageIndex].bufferView]
  const metadata = await sharp(
    binary.subarray(image.byteOffset, image.byteOffset + image.byteLength),
  ).metadata()
  assert.equal(metadata.width, 4096)
  assert.equal(metadata.height, 4096)
  const regions = {
    competitions: [3072, 0, 1024, 576],
    iris: [3072, 592, 1024, 640],
    topp: [3072, 1248, 768, 1344],
  }
  for (const [name, [x, y, w, h]] of Object.entries(regions)) {
    const node = asset.nodes.find((node: { name: string }) => node.name === name)
    const uv: number[][] = asset.meshes[node.mesh].primitives.flatMap(
      (primitive: { attributes: { TEXCOORD_0: number } }) => {
        const uvAccessor = asset.accessors[primitive.attributes.TEXCOORD_0]
        const view = asset.bufferViews[uvAccessor.bufferView]
        return Array.from({ length: uvAccessor.count }, (_, i) => {
          const offset =
            (view.byteOffset ?? 0) + (uvAccessor.byteOffset ?? 0) + i * (view.byteStride ?? 8)
          return [binary.readFloatLE(offset), binary.readFloatLE(offset + 4)]
        })
      },
    )
    const housingUVs = uv.filter(([u, v]) => u < 0.75 && v < 0.75)
    assert.ok(
      new Set(housingUVs.map(([u, v]) => `${u},${v}`)).size > 100,
      `${name} retains the housing lightmap, not zero-filled detail UVs`,
    )
    for (const [u, v] of [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ])
      assert.ok(
        uv.some(([a, b]) => Math.abs(a - u / 4096) < 1e-6 && Math.abs(b - v / 4096) < 1e-6),
        `${name} keeps its screen corners outside the room light bake`,
      )
  }
})

test("research writing and display pixels retain their source colours through float transfer and compression", async () => {
  const original = readFileSync(
    new URL("../../design/projects-room/study-details.png", import.meta.url),
  )
  const material = asset.materials.find(
    (mat: { name: string }) => mat.name === "Interior PBR surfaces",
  )
  for (const [texture, region] of [
    [
      material.pbrMetallicRoughness.baseColorTexture.index,
      { left: 3072, top: 2608, width: 1024, height: 576 },
    ],
    [material.emissiveTexture.index, { left: 3072, top: 592, width: 1024, height: 640 }],
  ] as const) {
    const imageIndex = asset.textures[texture].extensions.EXT_texture_webp.source
    const view = asset.bufferViews[asset.images[imageIndex].bufferView]
    const encoded = binary.subarray(view.byteOffset, view.byteOffset + view.byteLength)
    const sourcePixels = await sharp(original).extract(region).removeAlpha().raw().toBuffer()
    const actual = await sharp(encoded).extract(region).removeAlpha().raw().toBuffer()
    const difference =
      actual.reduce((sum, value, index) => sum + Math.abs(value - sourcePixels[index]), 0) /
      actual.length
    assert.ok(
      difference < 5,
      `print/emission must not receive a second sRGB transform: mean channel error ${difference}`,
    )
  }
})

test("the photographed floor retains repeating source UVs instead of a stretched atlas patch", async () => {
  const materialIndex = asset.materials.findIndex(
    (mat: { name: string }) => mat.name === "Pale oak floor",
  )
  assert.ok(materialIndex >= 0)
  const material = asset.materials[materialIndex]
  assert.equal(material.pbrMetallicRoughness.baseColorTexture.texCoord, 1)
  assert.equal(material.normalTexture.texCoord, 1)
  const primitive = asset.meshes
    .flatMap(
      (mesh: { primitives: { material: number; attributes: { TEXCOORD_1?: number } }[] }) =>
        mesh.primitives,
    )
    .find((part: { material: number }) => part.material === materialIndex)
  const accessor = asset.accessors[primitive.attributes.TEXCOORD_1]
  const view = asset.bufferViews[accessor.bufferView]
  const u = Array.from({ length: accessor.count }, (_, i) =>
    binary.readFloatLE(
      (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0) + i * (view.byteStride ?? 8),
    ),
  )
  assert.ok(
    Math.max(...u) - Math.min(...u) > 2.5,
    "the 1.7 m photographic tile repeats over the 4.5 m floor",
  )
})

test("the authored keyboard uses an ANSI layout with a populated reference library", () => {
  const details = JSON.parse(
    readFileSync(new URL("../../design/projects-room/study-details.json", import.meta.url), "utf8"),
  ) as {
    keys: { label: string; laptop: boolean; units: number }[]
    books: { id: string; title: string }[]
  }
  const keyboard = details.keys.filter((key) => !key.laptop)
  assert.equal(keyboard.length, 87)
  assert.equal(keyboard.find((key) => key.label === "")?.units, 6.25)
  assert.equal(keyboard.find((key) => key.label === "Backspace")?.units, 2)
  assert.equal(keyboard.find((key) => key.label === "Enter")?.units, 2.25)
  for (const label of ["F1", "F12", "↑", "↓", "←", "→", "Home", "PgDn"])
    assert.ok(keyboard.some((key) => key.label === label))
  assert.equal(details.books.length, 36)
  assert.equal(new Set(details.books.map((book) => book.id)).size, 36)
  assert.ok(details.books.every((book) => book.title.length > 0))
})

function attribute(index: number, size: number) {
  const accessor = asset.accessors[index]
  const view = asset.bufferViews[accessor.bufferView]
  const data = new Float32Array(accessor.count * size)
  const elementBytes = accessor.componentType === 5123 ? 2 : 4
  for (let i = 0; i < accessor.count; i++) {
    for (let axis = 0; axis < size; axis++) {
      const offset =
        (view.byteOffset ?? 0) +
        (accessor.byteOffset ?? 0) +
        i * (view.byteStride ?? size * elementBytes) +
        axis * elementBytes
      data[i * size + axis] =
        accessor.componentType === 5126
          ? binary.readFloatLE(offset)
          : accessor.componentType === 5123
            ? binary.readUInt16LE(offset)
            : binary.readUInt32LE(offset)
    }
  }
  return data
}

test("both ear cups offer broad pickable faces from the desk and the band rests on its saddle", () => {
  const node = asset.nodes.find((node: { name: string }) => node.name === "headphones")
  const [headset] = asset.meshes[node.mesh].primitives
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(attribute(headset.attributes.POSITION, 3), 3),
  )
  geometry.setIndex(Array.from(attribute(headset.indices, 1)))
  const bvh = new MeshBVH(geometry, { indirect: true })
  const eye = DESK_POSITION.clone()
    .sub(new THREE.Vector3().fromArray(node.translation))
    .applyQuaternion(new THREE.Quaternion().fromArray(node.rotation).invert())
  const across = new THREE.Vector3(0, 1, 0).cross(eye).normalize()
  // Sample both edges of a 40 mm target on each cup, in the projected desk view.
  for (const x of [-0.094, -0.054, 0.054, 0.094]) {
    const direction = new THREE.Vector3(0, 0.184, 0).addScaledVector(across, x).sub(eye).normalize()
    assert.ok(bvh.raycastFirst(new THREE.Ray(eye, direction), THREE.DoubleSide), String(x))
  }
  const down = new THREE.Ray(new THREE.Vector3(0.003, 0.5, 0.004), new THREE.Vector3(0, -1, 0))
  const hits = bvh.raycast(down, THREE.DoubleSide).sort((a, b) => a.distance - b.distance)
  assert.ok(hits.length >= 4, "band and saddle each have two surfaces")
  assert.ok(hits[1].distance - hits[0].distance > 0.01, "padded headband")
  assert.ok(hits[2].distance - hits[1].distance < 0.001, "saddle touches the padding")
})

test("each printed spine identifies one complete, removable volume in the shipped study", () => {
  const room = asset.nodes.find((node: { name: string }) => node.name === "room")
  const primitive = asset.meshes[room.mesh].primitives.find(
    (part: { material: number }) => asset.materials[part.material].name === "Interior PBR surfaces",
  )
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(attribute(primitive.attributes.POSITION, 3), 3),
  )
  geometry.setAttribute(
    "uv",
    new THREE.BufferAttribute(attribute(primitive.attributes.TEXCOORD_0, 2), 2),
  )
  geometry.setIndex(Array.from(attribute(primitive.indices, 1)))
  const library = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial())
  library.position.fromArray(room.translation)
  const original = geometry.index!.array.slice()
  const books = findBooks(geometry)
  assert.equal(books.length, 36)
  const bindings = bindBooks(library, books)
  library.updateMatrixWorld()
  const details = bindings.geometry.index!.array.slice()
  const count = details.length / books.length
  const picks = new MeshBVH(bindings.geometry, { indirect: true })
  const corner = (index: number) =>
    new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, original[index])
  assert.equal(new Set(bookshelf.map((item) => item.join("/"))).size, books.length)
  assert.deepEqual(
    books.map((book) => book.number),
    bookshelf.map((_, i) => i),
  )
  const camera = new THREE.PerspectiveCamera()
  for (const [i, book] of books.entries()) {
    assert.ok(!i || books[i - 1].end <= book.start)
    const a = corner(book.spine)
    const b = corner(book.spine + 1)
    const c = corner(book.spine + 2)
    const normal = b.sub(a).cross(c.clone().sub(a)).normalize()
    const eye = a.lerp(c, 0.5).addScaledVector(normal, 0.012)
    const hit = picks.raycastFirst(new THREE.Ray(eye, normal.negate()), THREE.DoubleSide)
    assert.ok(hit && hit.distance > 0.007 && hit.distance < 0.01, book.title + " rounded spine")
    assert.equal(Math.floor((hit.faceIndex! * 3) / count), i)
    const held = takeFromDesk(library, book)
    const mesh = held.object.children[0] as THREE.Mesh
    const binding = mesh.children[0] as THREE.Mesh
    assert.equal(binding.geometry.attributes.position.count, count)
    assert.equal(new Set(bindings.geometry.index!.array.slice(i * count, (i + 1) * count)).size, 1)
    const size = mesh.geometry.boundingBox!.getSize(new THREE.Vector3())
    assert.ok(size.x > 0.024 && size.x < 0.056, book.title)
    assert.ok(size.y > 0.21 && size.y < 0.31, book.title)
    assert.ok(size.z > 0.229 && size.z < 0.256, book.title)
    assert.equal(new Set(geometry.index!.array.slice(book.start * 3, book.end * 3)).size, 1)
    held.place(camera, 0)
    held.object.updateMatrixWorld()
    const vertex = new THREE.Vector3()
    for (let j = 0; j < count; j++) {
      const before = vertex
        .fromBufferAttribute(bindings.geometry.attributes.position, details[i * count + j])
        .applyMatrix4(bindings.matrixWorld)
      const back = new THREE.Vector3()
        .fromBufferAttribute(binding.geometry.attributes.position, j)
        .applyMatrix4(binding.matrixWorld)
      assert.ok(back.distanceTo(before) < 1e-5, book.title + " attached binding")
    }
    for (let j = 0; j < mesh.geometry.attributes.position.count; j++) {
      const before = vertex
        .fromBufferAttribute(geometry.attributes.position, original[book.start * 3 + j])
        .applyMatrix4(library.matrixWorld)
      const back = new THREE.Vector3()
        .fromBufferAttribute(mesh.geometry.attributes.position, j)
        .applyMatrix4(mesh.matrixWorld)
      assert.ok(back.distanceTo(before) < 1e-5, book.title)
    }
    held.place(camera, 1)
    const initial = held.object.quaternion.clone()
    const scale = held.object.scale.x
    held.rotation.y += Math.PI / 4
    held.zoom = 1.2
    held.place(camera, 1)
    assert.ok(held.object.quaternion.angleTo(initial) > 0.7)
    assert.ok(Math.abs(held.object.scale.x / scale - 1.2) < 1e-6)
    held.reset()
    held.place(camera, 1)
    assert.ok(held.object.quaternion.angleTo(initial) < 1e-6)
    assert.equal(held.object.scale.x, scale)
    // Check the actual transformed vertices against the title and the
    // browsing controls. Long bindings and thick volumes have different limits.
    for (const [width, height] of [
      [1440, 900],
      [800, 600],
      [640, 360],
      [360, 640],
    ]) {
      const wide = width >= 800 && width / height >= 1.25
      camera.aspect = width / height
      directWorldCamera(camera, -1)
      camera.updateMatrixWorld()
      held.place(camera, 1, wide)
      held.object.updateMatrixWorld()
      const bounds = new THREE.Box3()
      for (let j = 0; j < mesh.geometry.attributes.position.count; j++) {
        bounds.expandByPoint(
          vertex
            .fromBufferAttribute(mesh.geometry.attributes.position, j)
            .applyMatrix4(mesh.matrixWorld)
            .project(camera),
        )
      }
      const key = book.title + " " + width
      assert.ok(((1 + bounds.min.x) * width) / 2 > 50, key)
      assert.ok(((1 + bounds.max.x) * width) / 2 < (wide ? 0.57 * width : width - 50), key)
      assert.ok(((1 - bounds.max.y) * height) / 2 > (wide ? 0.1 : 0.29) * height, key)
      assert.ok(((1 + bounds.min.y) * height) / 2 > 55, key)
    }
    held.putBack()
    assert.deepEqual(geometry.index!.array, original, book.title)
    assert.deepEqual(bindings.geometry.index!.array, details, book.title)
  }
  bindings.geometry.dispose()
  bindings.material.dispose()
  geometry.dispose()
  library.material.dispose()
})

test("BVH selection agrees with independent triangle raycasts on the shipped room", () => {
  let hits = 0
  for (const primitive of asset.meshes.flatMap(
    (mesh: { primitives: { indices?: number; attributes: { POSITION: number } }[] }) =>
      mesh.primitives,
  )) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(attribute(primitive.attributes.POSITION, 3), 3),
    )
    if (primitive.indices !== undefined)
      geometry.setIndex(Array.from(attribute(primitive.indices, 1)))
    const originalIndex = geometry.index?.array.slice()
    const tree = new MeshBVH(geometry, { indirect: true })
    assert.deepEqual(geometry.index?.array, originalIndex, "do not mutate shared GLB indices")
    const surface = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    )
    geometry.computeBoundingBox()
    const box = geometry.boundingBox!
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    for (const axis of ["x", "y", "z"] as const) {
      for (const sign of [-1, 1]) {
        for (const offset of [-0.3, 0, 0.3]) {
          const origin = center.clone().addScaledVector(size, offset)
          origin[axis] = (sign > 0 ? box.max[axis] : box.min[axis]) + sign
          const ray = new THREE.Raycaster(origin, center.clone().sub(origin).normalize())
          const expected = ray.intersectObject(surface, false)[0]
          const actual = tree.raycastFirst(ray.ray, THREE.DoubleSide)
          assert.equal(Boolean(actual), Boolean(expected))
          if (actual && expected) {
            hits++
            assert.ok(Math.abs(actual.distance - expected.distance) < 1e-5)
          }
        }
      }
    }
    geometry.dispose()
    surface.material.dispose()
  }
  assert.ok(hits > 50, "exercise real surfaces from both sides")
})
