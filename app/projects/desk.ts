import * as THREE from "three"
import { bookCover, bookshelf } from "./books"

// Board centre and cup rim in world space after the Blender placement
// and the local modelling pass in scripts/study-props.mjs.
const boardWidth = 1.438,
  boardHeight = 0.817
const board = new THREE.Vector3(1.12, 1.88, -1.5385)
const cup = new THREE.Vector3(-1.0843, 0.851, -0.3987)

// volume() in build-project-room.py exports one continuous run per binding.
// Locate those runs by the two triangles of the printed spine in the atlas,
// so the original picking BVH still identifies every volume.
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
    books.push({ start, end: start + bookFaces, spine: i, number, title, author })
  }
  return books
}

// Extract a contiguous run from a shelf batch and hide precisely those faces,
// including in the shadow pass. Picking is suspended while inspecting.
function liftFaces(source: THREE.BufferGeometry, start: number, end: number) {
  const index = source.index!
  const faces = index.array.slice(start, end)
  const geometry = new THREE.BufferGeometry()
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const size = attribute.itemSize
    const copy = new THREE.BufferAttribute(new Float32Array(faces.length * size), size)
    for (let i = 0; i < faces.length; i++)
      for (let j = 0; j < size; j++) copy.setComponent(i, j, attribute.getComponent(faces[i], j))
    geometry.setAttribute(name, copy)
  }
  index.array.fill(faces[0], start, end)
  index.addUpdateRange(start, faces.length)
  index.needsUpdate = true
  return {
    geometry,
    restore() {
      index.array.set(faces, start)
      index.addUpdateRange(start, faces.length)
      index.needsUpdate = true
      geometry.dispose()
    },
  }
}

export function takeFromDesk(source: THREE.Mesh, book?: ReturnType<typeof findBooks>[number]) {
  let geometry = source.geometry
  let binding: THREE.Mesh | undefined
  const front = new THREE.Quaternion()
  let restore: () => void
  if (book) {
    const volume = liftFaces(geometry, book.start * 3, book.end * 3)
    geometry = volume.geometry
    restore = volume.restore
    const bindings = source.getObjectByName("book-bindings")
    if (bindings instanceof THREE.Mesh) {
      const count = bindings.geometry.index.count / bookshelf.length
      const parts = liftFaces(bindings.geometry, book.number * count, (book.number + 1) * count)
      binding = new THREE.Mesh(parts.geometry, bindings.material)
      restore = () => {
        parts.restore()
        volume.restore()
      }
    }
    const corner = (i: number) =>
      new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, spineOffset * 3 + i)
    const right = corner(1).sub(corner(0)).normalize()
    const up = corner(2).sub(corner(1)).normalize()
    const normal = new THREE.Vector3().crossVectors(right, up)
    front.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, normal)).invert()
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
  if (!book) {
    for (const child of source.children) {
      const part = child.clone()
      // A part held in front of the camera is outside the room's baked shadow pass.
      part.castShadow = part.receiveShadow = false
      mesh.add(part)
    }
  }
  geometry.computeBoundingBox()
  const center = geometry.boundingBox!.getCenter(new THREE.Vector3())
  mesh.scale.copy(source.scale)
  mesh.position.copy(center).multiply(mesh.scale).negate()
  object.add(mesh)
  const origin = source.localToWorld(center)
  const home = source.getWorldQuaternion(new THREE.Quaternion())
  if (book) {
    geometry.translate(...mesh.position.toArray()).applyQuaternion(front)
    if (binding) {
      binding.geometry.translate(...mesh.position.toArray()).applyQuaternion(front)
      mesh.add(binding)
    }
    mesh.position.set(0, 0, 0)
    home.multiply(front.invert())
    front.identity()
  }
  const size = geometry.boundingBox!.getSize(new THREE.Vector3()).multiply(mesh.scale)
  const cover = book && typeof document !== "undefined" ? bookCover(book.number, size) : null
  if (cover) object.add(cover)
  const shade = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 8),
    new THREE.MeshBasicMaterial({ color: 0x100f0d, transparent: true, depthWrite: false }),
  )
  shade.renderOrder = 100
  const rotation = new THREE.Euler(
    book ? -0.02 : -0.06,
    book ? -Math.PI / 2 + 0.124 : -0.1,
    0,
    "YXZ",
  )
  const initial = rotation.clone()
  const turn = new THREE.Quaternion()
  return {
    object,
    shade,
    rotation,
    zoom: 1,
    reset() {
      rotation.copy(initial)
      this.zoom = 1
    },
    place(camera: THREE.PerspectiveCamera, t: number, wideLayout = false) {
      // Reserve the title column on wide desks. Constrain the largest binding
      // to the space between the page arrows and the top and bottom margins.
      const a = camera.aspect
      const wide = book && wideLayout
      const span = 0.84 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
      const extent = wide
        ? Math.min(0.422 * a, 0.68)
        : book
          ? Math.min(0.45, 0.56 * a)
          : 0.48 * Math.min(1, a)
      const scale = (span * extent * this.zoom) / Math.max(size.x, size.y, size.z)
      object.scale.setScalar(THREE.MathUtils.lerp(1, scale, t))
      object.position
        .set(
          wide ? -span * Math.min(0.405, 0.168 * a) : 0,
          book && !wide ? -0.043 * span : 0,
          -0.42,
        )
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
      shade.material.opacity = 0.78 * t ** 4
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
  if (writing && (mesh.name === "wall_back" || mesh.parent?.name === "wall_back")) {
    if (Math.abs(x - 1.52) < 0.084 && Math.abs(y - 1.45) < 0.038)
      return { action: "erase" as const }
    const u = (x - board.x) / boardWidth + 0.5
    const v = 0.5 - (y - board.y) / boardHeight
    if (Math.abs(z - board.z) < 0.002 && u >= 0 && u <= 1 && v >= 0 && v <= 1)
      return { action: "draw" as const, u, v }
  }
  return null
}

// The scene and the enlarged board share a single transparent sheet. The
// printed formulae remain in the original atlas, separate from personal ink.
export function whiteboardInk(scene: THREE.Scene, sheet: HTMLCanvasElement) {
  sheet.width = 1600
  sheet.height = Math.round((sheet.width * boardHeight) / boardWidth)
  const pen = sheet.getContext("2d")!
  pen.lineCap = "round"
  pen.lineJoin = "round"
  const map = new THREE.CanvasTexture(sheet)
  map.colorSpace = THREE.SRGBColorSpace
  map.generateMipmaps = false
  map.minFilter = THREE.LinearFilter
  const layer = new THREE.Mesh(
    new THREE.PlaneGeometry(boardWidth, boardHeight),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }),
  )
  layer.position.copy(board)
  layer.position.z += 0.0015
  layer.name = "whiteboard-ink"
  scene.add(layer)
  // Store points and pressure instead of a full bitmap per step. A null
  // entry clears the sheet. Undoing it restores all preceding strokes.
  type Stroke = { color: string; points: number[] }
  const history: (Stroke | null)[] = []
  const undone: (Stroke | null)[] = []
  let line: Stroke | undefined
  function segment(stroke: Stroke, i: number) {
    const { color, points: p } = stroke
    pen.globalCompositeOperation = color ? "source-over" : "destination-out"
    pen.strokeStyle = color || "#000"
    pen.lineWidth = p[i + 2]
    pen.beginPath()
    pen.moveTo(i ? p[i - 3] : p[i] - 0.1, i ? p[i - 2] : p[i + 1])
    pen.lineTo(p[i], p[i + 1])
    pen.stroke()
  }
  function repaint() {
    line = undefined
    pen.clearRect(0, 0, sheet.width, sheet.height)
    for (let k = history.lastIndexOf(null) + 1; k < history.length; k++) {
      const stroke = history[k]!
      for (let i = 0; i < stroke.points.length; i += 3) segment(stroke, i)
    }
    layer.visible = !!history.at(-1)
    map.needsUpdate = true
  }
  layer.visible = false
  const closeup = new THREE.PerspectiveCamera(40, 1, 0.02, 15)
  return {
    camera(frame: DOMRect, surface: DOMRect) {
      // Match a front-on camera to the hit area in CSS pixels, even when
      // the site scrollbar changes the width of the WebGL canvas.
      const pixel = boardWidth / surface.width
      closeup.aspect = frame.width / frame.height
      closeup.position.copy(layer.position)
      closeup.position.x +=
        (frame.left + frame.width / 2 - surface.left - surface.width / 2) * pixel
      closeup.position.y +=
        (surface.top + surface.height / 2 - frame.top - frame.height / 2) * pixel
      closeup.position.z +=
        (pixel * frame.height) / (2 * Math.tan(THREE.MathUtils.degToRad(closeup.fov / 2)))
      closeup.updateProjectionMatrix()
      return closeup
    },
    get marked() {
      return !!history.at(-1)
    },
    get canUndo() {
      return !!history.length
    },
    get canRedo() {
      return !!undone.length
    },
    draw(u: number, v: number, color: string, width: number) {
      if (!line) {
        if (!color && !this.marked) return
        line = { color, points: [] }
        history.push(line)
        undone.length = 0
      }
      const i = line.points.push(u * sheet.width, v * sheet.height, width) - 3
      segment(line, i)
      map.needsUpdate = true
      layer.visible = true
    },
    lift() {
      line = undefined
    },
    undo() {
      if (history.length) undone.push(history.pop()!)
      repaint()
    },
    redo() {
      if (undone.length) history.push(undone.pop()!)
      repaint()
    },
    clear() {
      if (!this.marked) return
      history.push(null)
      undone.length = 0
      repaint()
    },
  }
}

// One wire across the casement. The same world positions drive the bulbs and
// the soft light around them so the glow stays attached from side views too.
export function windowLights() {
  const line = new THREE.CatmullRomCurve3(
    Array.from({ length: 17 }, (_, i) => {
      const x = i / 16
      return new THREE.Vector3(
        -1.72 + 1.46 * x,
        2.53 - 1.08 * x * (1 - x),
        -1.5 + 0.04 * Math.sin(x * Math.PI),
      )
    }),
  )
  const wire = new THREE.Mesh(
    new THREE.TubeGeometry(line, 40, 0.003, 5),
    new THREE.MeshStandardMaterial({ color: 0x6f4726 }),
  )
  wire.name = "window-lights"
  // Fold each point up to a central ridge, with a narrow return around
  // the five tips. The front and back both catch light at oblique angles.
  const starShape = new THREE.BufferGeometry()
  const faces: number[] = []
  const rim = (j: number, side: number) => {
    const angle = (Math.PI * j) / 5
    const r = j % 2 ? 0.022 : 0.049
    return [r * Math.sin(angle), r * Math.cos(angle), 0.0025 * side]
  }
  for (let j = 0; j < 10; j++) {
    const a = rim(j, 1),
      b = rim(j + 1, 1),
      c = rim(j + 1, -1),
      d = rim(j, -1)
    faces.push(0, 0, 0.016, ...b, ...a)
    faces.push(0, 0, -0.016, ...d, ...c)
    faces.push(...a, ...b, ...c, ...a, ...c, ...d)
  }
  starShape.setAttribute("position", new THREE.Float32BufferAttribute(faces, 3))
  starShape.computeVertexNormals()
  const glass = new THREE.MeshStandardMaterial({
    color: 0xffca67,
    emissive: 0xffa539,
    metalness: 0.18,
    roughness: 0.35,
  })
  // Both shades pivot at the ferrule, never through the middle of the glass.
  const stars = new THREE.InstancedMesh(starShape.translate(0, -0.045, 0), glass, 3)
  const turned = (segments: number, profile: number[][]) =>
    new THREE.LatheGeometry(
      profile.map(([r, y]) => new THREE.Vector2(r, y)),
      segments,
    ).scale(0.001, 0.001, 0.001)
  const bulbs = new THREE.InstancedMesh(
    turned(12, [
      [0, -29],
      [6, -28],
      [11, -24],
      [14, -18],
      [14, -13],
      [12, -8],
      [7, -3],
      [6, 1],
      [0, 2],
    ]),
    glass,
    10,
  )
  const sockets = new THREE.InstancedMesh(
    turned(8, [
      [0, 0],
      [8, 0],
      [8, 2],
      [6, 3],
      [6, 7],
      [7, 8],
      [7, 9],
      [4, 11],
      [2, 11],
    ]),
    new THREE.MeshStandardMaterial({ color: 0xd39950, roughness: 0.36, metalness: 0.58 }),
    15,
  )
  const cord = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.002, 0.002, 1, 6),
    wire.material,
    15,
  )
  const positions = []
  const pose = new THREE.Object3D()
  let star = 0,
    bulb = 0
  for (let i = 0; i < 13; i++) {
    const p = line.getPointAt((i + 0.5) / 13)
    const pendant = i % 5 === 1
    const neck = pendant ? 0.045 : 0.012
    const length = (pendant ? (i === 6 ? 0.176 : 0.123) : 0.025) - neck
    pose.position.copy(p)
    pose.position.y -= length / 2
    pose.scale.set(1, length, 1)
    pose.rotation.set(0, 0, 0)
    pose.updateMatrix()
    cord.setMatrixAt(i, pose.matrix)
    p.y -= length
    pose.position.copy(p)
    pose.scale.setScalar(1)
    pose.updateMatrix()
    sockets.setMatrixAt(i, pose.matrix)
    pose.rotation.set(0, 0.2 * Math.cos(i), pendant ? 0.29 * Math.sin(i) : 0)
    pose.updateMatrix()
    if (pendant) stars.setMatrixAt(star++, pose.matrix)
    else bulbs.setMatrixAt(bulb++, pose.matrix)
    p.set(0, -neck, 0).applyMatrix4(pose.matrix)
    positions.push(p.x, p.y, p.z + 0.022)
  }
  // The two ends of the suspended cable sit on brass pegs in the lintel.
  for (const end of [0, 1]) {
    pose.position.copy(line.getPoint(end))
    pose.rotation.set(Math.PI / 2, 0, 0)
    pose.position.z -= 0.09
    pose.scale.setScalar(2)
    pose.updateMatrix()
    sockets.setMatrixAt(13 + end, pose.matrix)
    pose.position.z += 0.045
    pose.scale.set(2, 0.09, 2)
    pose.updateMatrix()
    cord.setMatrixAt(13 + end, pose.matrix)
  }
  const dots = new THREE.BufferGeometry()
  dots.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  const glow = new THREE.Points(
    dots,
    new THREE.ShaderMaterial({
      uniforms: { brightness: { value: 0 }, height: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `uniform float height;
      void main(){
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=.155*height*projectionMatrix[1][1]/gl_Position.w;
      }`,
      fragmentShader: `uniform float brightness;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float d=dot(p,p);
        gl_FragColor=vec4(1.,.6,.18,brightness*(.56*exp(-22.*d)+.6*exp(-240.*d)));
      }`,
    }),
  )
  glow.renderOrder = 5
  wire.add(bulbs, stars, cord, sockets, glow)
  return {
    wire,
    update(level: number, height: number) {
      glass.emissiveIntensity = 0.12 + level * 2.8
      glow.visible = level > 0
      glow.material.uniforms.brightness.value = level
      glow.material.uniforms.height.value = height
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
