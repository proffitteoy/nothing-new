import * as THREE from "three"
import { bookCover, bookshelf } from "./books"

// The board and the mug share their meshes with the wall and the desk.
// These are their final world coordinates in scripts/build-project-room.py.
const boardWidth = 1.438,
  boardHeight = 0.817
const board = new THREE.Vector3(1.12, 1.88, -1.5385)
const cup = new THREE.Vector3(-1.0843, 0.851, -0.3987)

// volume() in build-project-room.py exports one continuous run per binding.
// Locate those runs by the two triangles of the printed spine in the atlas,
// so the room can keep its single draw call and its original picking BVH.
const bookFaces = 386
const spineOffset = 304

export function findBooks(geometry: THREE.BufferGeometry) {
  const index = geometry.index!
  const uv = geometry.getAttribute("uv")
  const books = []
  for (let i = spineOffset * 3; i < index.count; i += 3) {
    const a = index.getX(i)
    const v = uv.getY(a) * 4096
    if (v !== 3808 && v !== 4096) continue
    const u = uv.getX(a) * 4096
    const b = index.getX(i + 1)
    if (u >= 1728 || uv.getX(b) * 4096 !== u + 96 || uv.getY(b) !== uv.getY(a)) continue
    const start = i / 3 - spineOffset
    const number = u / 96 + (v === 4096 ? 18 : 0)
    const [title, author] = bookshelf[number]
    books.push({ start, end: start + bookFaces, number, title, author })
  }
  return books
}

export function takeFromDesk(source: THREE.Mesh, book?: ReturnType<typeof findBooks>[number]) {
  let geometry = source.geometry
  const front = new THREE.Quaternion()
  let restore: () => void
  if (book) {
    const index = geometry.index!
    const start = book.start * 3
    const faces = index.array.slice(start, book.end * 3)
    // Copy only this volume's vertices, including its original normals, paint and AO.
    geometry = new THREE.BufferGeometry()
    for (const [name, attribute] of Object.entries(source.geometry.attributes)) {
      const size = attribute.itemSize
      const copy = new THREE.BufferAttribute(new Float32Array(faces.length * size), size)
      for (let i = 0; i < faces.length; i++)
        for (let j = 0; j < size; j++) copy.setComponent(i, j, attribute.getComponent(faces[i], j))
      geometry.setAttribute(name, copy)
    }
    const corner = (i: number) =>
      new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, spineOffset * 3 + i)
    const right = corner(1).sub(corner(0)).normalize()
    const up = corner(2).sub(corner(1)).normalize()
    const normal = new THREE.Vector3().crossVectors(right, up)
    front.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, normal)).invert()
    // Leave the other 35 books in place. Degenerate triangles are invisible,
    // including to the shadow pass. Picking is suspended while inspecting.
    index.array.fill(faces[0], start, start + faces.length)
    index.addUpdateRange(start, faces.length)
    index.needsUpdate = true
    restore = () => {
      index.array.set(faces, start)
      index.addUpdateRange(start, faces.length)
      index.needsUpdate = true
      geometry.dispose()
    }
  } else {
    if (source.name === "notes") front.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)
    source.visible = false
    restore = () => {
      source.visible = true
    }
  }
  const original = source.material as THREE.Material
  const material = original.clone()
  material.onBeforeCompile = original.onBeforeCompile
  if (source.name === "shikishi" || source.name === "wall-scroll") {
    material.side = THREE.DoubleSide
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        if(!gl_FrontFacing) diffuseColor.rgb=vec3(.91,.86,.72);`,
      )
    }
  }
  if (material instanceof THREE.MeshStandardMaterial) {
    material.color.set(0xffffff)
    material.aoMapIntensity = 0.28
    material.envMapIntensity = 1.65
  }
  const object = new THREE.Group()
  const mesh = new THREE.Mesh(geometry, material)
  for (const child of source.children) mesh.add(child.clone())
  geometry.computeBoundingBox()
  const center = geometry.boundingBox!.getCenter(new THREE.Vector3())
  mesh.scale.copy(source.scale)
  mesh.position.copy(center).multiply(mesh.scale).negate()
  object.add(mesh)
  const origin = source.localToWorld(center)
  const home = source.getWorldQuaternion(new THREE.Quaternion())
  if (book) {
    geometry.translate(...mesh.position.toArray()).applyQuaternion(front)
    mesh.position.set(0, 0, 0)
    home.multiply(front.invert())
    front.identity()
  }
  const size = geometry.boundingBox!.getSize(new THREE.Vector3()).multiply(mesh.scale)
  const cover = book && typeof document !== "undefined" ? bookCover(book.number, size) : null
  if (cover) object.add(cover)
  const shade = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 8),
    new THREE.MeshBasicMaterial({ color: 0x101c29, transparent: true, depthWrite: false }),
  )
  shade.renderOrder = 100
  const rotation = new THREE.Euler(-0.12, book ? -1.08 : -0.1, 0, "YXZ")
  const turn = new THREE.Quaternion()
  return {
    object,
    shade,
    rotation,
    place(camera: THREE.PerspectiveCamera, t: number) {
      const span =
        0.84 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect)
      const scale = (span * 0.51) / Math.max(size.x, size.y, size.z)
      object.scale.setScalar(THREE.MathUtils.lerp(1, scale, t))
      object.position
        .set(0, 0, -0.42)
        .applyMatrix4(camera.matrixWorld)
        .lerp(origin, 1 - t)
      object.position.y += 0.08 * Math.sin(t * Math.PI)
      object.quaternion
        .copy(camera.quaternion)
        .multiply(turn.setFromEuler(rotation))
        .multiply(front)
        .slerp(home, 1 - t)
      shade.position.set(0, 0, -0.72).applyMatrix4(camera.matrixWorld)
      shade.quaternion.copy(camera.quaternion)
      shade.material.opacity = 0.62 * t ** 8
    },
    putBack() {
      restore()
      object.removeFromParent()
      shade.removeFromParent()
      material.dispose()
      cover?.material.map?.dispose()
      cover?.material.dispose()
      cover?.geometry.dispose()
      shade.geometry.dispose()
      shade.material.dispose()
    },
  }
}

export function deskHit(mesh: THREE.Mesh, point: THREE.Vector3, writing: boolean) {
  const { x, y, z } = point
  if (!Array.isArray(mesh.material) && mesh.material.name.startsWith("desk_lamp_arm_01"))
    return { action: "lamp" as const }
  if (
    mesh.parent?.name === "room" &&
    y > 0.741 &&
    y < 0.854 &&
    Math.hypot(x - cup.x, z - cup.z) < 0.089
  )
    return { action: "coffee" as const }
  if (writing && mesh.name === "wall_back") {
    if (Math.abs(x - 1.52) < 0.084 && Math.abs(y - 1.45) < 0.038)
      return { action: "erase" as const }
    const u = (x - board.x) / boardWidth + 0.5
    const v = 0.5 - (y - board.y) / boardHeight
    if (Math.abs(z - board.z) < 0.002 && u >= 0 && u <= 1 && v >= 0 && v <= 1)
      return { action: "draw" as const, u, v }
  }
  return null
}

// A transparent sheet in front of the printed board. Erasing never
// modifies the original atlas shared with the rest of the room.
export function whiteboardInk(scene: THREE.Scene) {
  const sheet = document.createElement("canvas")
  sheet.width = 1024
  sheet.height = Math.round((sheet.width * boardHeight) / boardWidth)
  const pen = sheet.getContext("2d")!
  pen.lineWidth = 7
  pen.lineCap = "round"
  pen.strokeStyle = "#b33923"
  const map = new THREE.CanvasTexture(sheet)
  map.colorSpace = THREE.SRGBColorSpace
  const layer = new THREE.Mesh(
    new THREE.PlaneGeometry(boardWidth, boardHeight),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }),
  )
  layer.position.copy(board)
  layer.position.z += 0.0015
  layer.name = "whiteboard-ink"
  scene.add(layer)
  let last: THREE.Vector2 | null = null
  return {
    draw(u: number, v: number) {
      const x = u * sheet.width,
        y = v * sheet.height
      pen.beginPath()
      pen.moveTo(last?.x ?? x, last?.y ?? y)
      pen.lineTo(x, y)
      pen.stroke()
      last = new THREE.Vector2(x, y)
      map.needsUpdate = true
      layer.visible = true
    },
    lift() {
      last = null
    },
    clear() {
      last = null
      pen.clearRect(0, 0, sheet.width, sheet.height)
      layer.visible = false
    },
  }
}

export function coffeeSteam(scene: THREE.Scene) {
  const age = { value: 0 }
  const steam = new THREE.Mesh(
    new THREE.PlaneGeometry(0.19, 0.29).translate(0, 0.145, 0),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { age },
      vertexShader: `
        varying vec2 st;
        void main(){
          st=uv;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `
        varying vec2 st;
        uniform float age;
        void main(){
          float h=st.y, density=0.;
          for(int i=0;i<3;i++){
            float phase=2.1*float(i);
            float drift=sin(8.*h-2.2*age+phase)+.38*cos(16.*h-3.1*age+phase);
            float x=st.x-.5-.09*(float(i)-1.)-(.022+.105*h)*drift;
            float w=.026+.078*h;
            density+=exp(-x*x/(w*w))*(.7+.3*cos(14.*h-4.4*age+phase));
          }
          float fade=smoothstep(0.,.09,h)*(1.-smoothstep(.28,1.,h));
          fade*=1.-smoothstep(.0,.38,h-age*1.3+.38);
          fade*=1.-smoothstep(2.1,3.6,age-h);
          gl_FragColor=vec4(1.,.985,.946,min(1.,density)*fade*.54);
        }`,
    }),
  )
  steam.position.copy(cup)
  steam.name = "coffee-steam"
  scene.add(steam)
  return (seconds: number, camera: THREE.Camera) => {
    steam.visible = seconds >= 0 && seconds < 4.6
    if (steam.visible) {
      age.value = seconds
      steam.rotation.y = Math.atan2(camera.position.x - cup.x, camera.position.z - cup.z)
    }
  }
}
