import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import type { findBooks } from "./desk"

// One entry per binding in study.glb, in the order of volume()'s atlas IDs.
// Keep only the public title and byline, never library paths, notes or attachments.
export const bookshelf = [
  ["Fourier Analysis", "Elias M. Stein · Rami Shakarchi"],
  ["Complex Analysis", "Elias M. Stein · Rami Shakarchi"],
  ["Real Analysis", "Elias M. Stein · Rami Shakarchi"],
  ["Functional Analysis", "Elias M. Stein · Rami Shakarchi"],
  ["绳圈的数学", "姜伯驹 · 走向数学丛书 10"],
  ["高等代数", "丘维声"],
  ["抽象代数", "丘维声"],
  ["解析几何", "丘维声"],
  ["解析几何", "尤承业"],
  ["Differential Geometry of Curves and Surfaces", "Manfredo P. do Carmo"],
  ["Real and Complex Analysis", "Walter Rudin"],
  ["高等代数学", "姚慕生 · 吴泉水 · 谢启鸿"],
  ["高等数学（第八版）", "同济大学数学科学学院"],
  ["数学分析", "卓里奇"],
  ["数学分析", "华东师范大学数学科学学院"],
  ["Algebraic Topology", "Allen Hatcher"],
  ["An Introduction to Manifolds", "Loring W. Tu"],
  ["Topology from the Differentiable Viewpoint", "John W. Milnor"],
  ["Morse Theory", "John Milnor"],
  ["Characteristic Classes", "John W. Milnor · James D. Stasheff"],
  ["Category Theory in Context", "Emily Riehl"],
  ["Homology", "Saunders Mac Lane"],
  ["Computational Homology", "T. Kaczynski · K. Mischaikow · M. Mrozek"],
  ["Computational Topology for Data Analysis", "Tamal K. Dey · Yusu Wang"],
  ["Generalized Inverses: Theory and Applications", "Adi Ben-Israel · Thomas N. E. Greville"],
  ["The Theory of Error-Correcting Codes", "F. J. MacWilliams · N. J. A. Sloane"],
  ["Knots and Links", "Dale Rolfsen"],
  ["Knot Theory and Its Applications", "Kunio Murasugi"],
  ["Hyperbolic Geometry", "James W. Anderson"],
  ["Hyperbolic Knot Theory", "Jessica S. Purcell"],
  ["Grid Homology for Knots and Links", "P. Ozsváth · A. Stipsicz · Z. Szabó"],
  [
    "Lectures on the Topology of 3-Manifolds: An Introduction to the Casson Invariant",
    "Nikolai Saveliev",
  ],
  ["4-Manifolds and Kirby Calculus", "Robert E. Gompf · András I. Stipsicz"],
  ["The Wild World of 4-Manifolds", "Alexandru Scorpan"],
  [
    "The Seiberg-Witten Equations and Applications to the Topology of Smooth Four-Manifolds",
    "John W. Morgan",
  ],
  ["The Geometry of Four-Manifolds", "S. K. Donaldson · P. B. Kronheimer"],
]

const topics = ["分析", "代数", "几何", "拓扑", "纽结", "流形"]
const group = [
  0, 0, 0, 0, 4, 1, 1, 2, 2, 2, 0, 1, 0, 0, 0, 3, 5, 3, 5, 5, 1, 3, 3, 3, 1, 1, 4, 4, 2, 4, 4, 5, 5,
  5, 5, 5,
]
export function subject(i: number) {
  return topics[group[i]]
}
const cloth = [
  "#1a5061",
  "#943f2d",
  "#40635a",
  "#353b60",
  "#914124",
  "#256067",
  "#3b4965",
  "#985029",
  "#534061",
  "#334d42",
  "#283951",
  "#7c3640",
]
const ink = "#ffeac0"
const number = (i: number) => String(i + 1).padStart(2, "0")

function printSpines() {
  const canvas = document.createElement("canvas")
  canvas.width = 18 * 80
  // Leave a white strip for vertex-painted paper and gilding in the same batch.
  canvas.height = 2 * 480 + 64
  const ctx = canvas.getContext("2d")!
  ctx.fillStyle = "white"
  ctx.fillRect(0, 960, canvas.width, 64)
  bookshelf.forEach(([title, author], i) => {
    ctx.save()
    ctx.translate(80 * (i % 18), 480 * Math.floor(i / 18))
    ctx.fillStyle = cloth[i % 12]
    ctx.fillRect(0, 0, 80, 480)
    ctx.fillStyle = ink
    ctx.fillRect(11, 24, 58, 2)
    ctx.fillRect(11, 450, 58, 2)
    ctx.textAlign = "center"
    ctx.font = "bold 20px Georgia"
    ctx.fillText(number(i), 40, 48)
    ctx.translate(40, 248)
    ctx.rotate(Math.PI / 2)
    ctx.font = 'bold 23px Georgia, "Microsoft YaHei", serif'
    ctx.fillText(title.split(":")[0], 0, 0, 362)
    ctx.font = '16px Georgia, "Microsoft YaHei", serif'
    ctx.fillText(author, 0, 24, 355)
    ctx.restore()
  })
  const atlas = new THREE.CanvasTexture(canvas)
  atlas.colorSpace = THREE.SRGBColorSpace
  atlas.flipY = false
  atlas.anisotropy = 4
  return atlas
}

// Work in millimetres from each printed spine. This also handles books lying on
// their sides or leaning against the end of a shelf. Keep the same index count
// per book so takeFromDesk can lift its fittings out of this single batch.
export function bindBooks(library: THREE.Mesh, books: ReturnType<typeof findBooks>) {
  const source = library.geometry
  const index = source.index!
  const positions: number[] = [],
    colours: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  const point = new THREE.Vector3()
  const colour = new THREE.Color()
  const at = (i: number) => point.fromBufferAttribute(source.attributes.position, index.getX(i))
  for (const { number: i, spine, start, end } of books) {
    const bottom = at(spine).clone()
    const corner = at(spine + 1).clone()
    const top = at(spine + 2).clone()
    const right = corner.clone().sub(bottom),
      up = top.clone().sub(corner)
    const w = right.length() * 500 + 0.5,
      h = up.length() * 500 + 1
    const normal = new THREE.Vector3().crossVectors(right.normalize(), up.normalize()).normalize()
    const center = bottom.lerp(top, 0.5)
    const frame = new THREE.Matrix4().makeBasis(right, up, normal).setPosition(center)
    let depth = 0
    for (let j = start * 3; j < end * 3; j++)
      depth = Math.max(depth, -1000 * at(j).sub(center).dot(normal))

    const vertex = (x: number, y: number, z: number, tint: number, u = 0.5, v = 992 / 1024) => {
      point.set(x, y, z).multiplyScalar(0.001).applyMatrix4(frame)
      positions.push(point.x, point.y, point.z)
      colour.setHex(tint)
      colours.push(colour.r, colour.g, colour.b)
      uv.push(u, v)
    }
    const join = () => {
      const a = positions.length / 3 - 4
      indices.push(a, a + 2, a + 3, a, a + 3, a + 1)
    }
    // Bow the cloth across the spine, roll it onto the boards, and wrap two
    // raised bands around the same curvature. Keep the title clear of both.
    const crown = 1.6 + w * 0.055
    const arc = [
      [-w, -1],
      [1 - w, 0.9],
      [3 - w, 1.7],
      [-w * 0.48, crown],
      [0, crown + 0.4],
      [w * 0.48, crown],
      [w - 3, 1.7],
      [w - 1, 0.9],
      [w, -1],
    ]
    const stacked = right.y < -0.9
    const clothTint = colour.set(cloth[i % cloth.length]).getHex()
    for (const [j, [x, z]] of arc.entries()) {
      const u = ((i % 18) + 0.5 + ((stacked ? -0.47 : 0.47) * x) / w) / 18
      const v = Math.floor(i / 18) * 480
      vertex(x, -h, z, 0xffffff, u, (v + (stacked ? 3 : 477)) / 1024)
      vertex(x, h, z, 0xffffff, u, (v + (stacked ? 477 : 3)) / 1024)
      if (j) join()
    }
    for (const side of [-1, 1]) {
      for (const [j, [x, z]] of arc.entries()) {
        vertex(x, side * h, z, clothTint)
        vertex(x, side * (h - 0.1), -1.2, 0x372925)
        if (j) join()
      }
      const y = side * 0.935 * h
      for (const [j, [x, z]] of arc.entries()) {
        vertex(x, y - 1.5, z + 0.18, 0x865029)
        vertex(x, y + 1.5, z + 0.65, i % 3 ? 0xf4cf83 : 0xfbe4ae)
        if (j) join()
      }
    }
    // Folded signatures project unevenly from the recessed block, continuing
    // around the fore edge to the head and tail of the book.
    for (const edge of [-1, 0, 1]) {
      for (let j = 0; j <= 16; j++) {
        const x = ((j - 8) / 8) * (w - 3)
        const lift = j % 2 ? 0.25 + 0.22 * Math.sin(j * 9 + i) ** 2 : 0.05
        const tint = j % 2 ? 0xe3d4b8 : 0xc7b79b
        const y = h - 4 + lift,
          z = 3 - depth - lift
        if (edge) {
          vertex(x, edge * y, z, tint)
          vertex(x, edge * y, -7, tint)
        } else {
          vertex(x, y, z, tint)
          vertex(x, -y, z, tint)
        }
        if (j) join()
      }
    }
    // Turn the book over to see the cloth board, pressed hinge and a pair of
    // interlocking foil squares. The board faces up in the two horizontal piles.
    const board = [
      [1 - depth, 0.25],
      [-14, 0.25],
      [-10, 0.5],
      [-8, 0.06],
      [-6, 0.5],
      [-0.8, 0.2],
    ]
    for (const [j, [z, relief]] of board.entries()) {
      vertex(-w - relief, -h + 1, z, clothTint)
      vertex(-w - relief, h - 1, z, clothTint)
      if (j) join()
    }
    for (const turn of [0, Math.PI / 4]) {
      for (let j = 0; j <= 4; j++) {
        const a = turn + (j * Math.PI) / 2
        for (const r of [29, 31])
          vertex(-w - 0.45, r * Math.sin(a), r * Math.cos(a) - depth / 2, 0xeec785)
        if (j) join()
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3))
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const bindings = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      map: typeof document !== "undefined" ? printSpines() : null,
      roughness: 0.79,
    }),
  )
  bindings.name = "book-bindings"
  bindings.receiveShadow = true
  library.add(bindings)
  return bindings
}

// Coordinates in the exported objects' local frames, in millimetres. A batch
// belongs to its moving parent, including when the frame is turned over.
export function dressArchive(model: THREE.Object3D, register: (mesh: THREE.Mesh) => void) {
  const brass = 0xce974c,
    leather = 0x753c23,
    walnut = 0x583120
  const parts: THREE.BufferGeometry[] = []
  function add(geometry: THREE.BufferGeometry, tint: number, x: number, y: number, z: number) {
    const part = geometry.index ? geometry.toNonIndexed() : geometry
    const colour = new THREE.Color(tint)
    const count = part.attributes.position.count
    const paint = new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3)
    for (let i = 0; i < count; i++) paint.setXYZ(i, colour.r, colour.g, colour.b)
    part.setAttribute("color", paint)
    part.deleteAttribute("uv")
    parts.push(part.translate(x, y, z))
  }
  const strip = (w: number, h: number, d: number, tint: number, x: number, y: number, z: number) =>
    add(new THREE.BoxGeometry(w, h, d), tint, x, y, z)
  function rim(
    w: number,
    h: number,
    width: number,
    depth: number,
    tint: number,
    x: number,
    y: number,
    z: number,
  ) {
    const outline = new THREE.Shape()
    outline.moveTo(-w, -h).lineTo(w, -h).lineTo(w, h).lineTo(-w, h).closePath()
    w -= width
    h -= width
    const hole = new THREE.Path()
    hole.moveTo(-w, -h).lineTo(-w, h).lineTo(w, h).lineTo(w, -h).closePath()
    outline.holes.push(hole)
    add(
      new THREE.ExtrudeGeometry(outline, {
        depth,
        bevelSize: 0.4,
        bevelThickness: 0.4,
        bevelSegments: 1,
      }),
      tint,
      x,
      y,
      z,
    )
  }
  const rivet = (x: number, y: number, z: number) =>
    add(new THREE.SphereGeometry(2.25, 8, 4).scale(1, 1, 0.52), brass, x, y, z)
  function mount(parent: THREE.Object3D) {
    const hardware = new THREE.Mesh(
      mergeGeometries(parts).scale(0.001, 0.001, 0.001),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.49, metalness: 0.22 }),
    )
    hardware.name = parent.name + "-hardware"
    hardware.receiveShadow = true
    parent.add(hardware)
    register(hardware)
    parts.length = 0
    return hardware
  }

  // Label pocket, rolled eyelet and protective binding along the spine.
  rim(28, 68, 3.5, 2.5, brass, 36, 39, 152)
  strip(38, 7, 2.5, leather, 36, -17, 154.2)
  add(new THREE.TorusGeometry(11.7, 1.9, 6, 24), brass, 36, -98, 161)
  for (const x of [2, 70]) strip(2.5, 306, 1.6, 0x312a24, x, 0, 148)
  for (const side of [-1, 1]) {
    strip(74, 8, 4, leather, 36, 153 * side, 148)
    for (const x of [7, 65]) rivet(x, 153 * side, 150)
  }
  mount(model.getObjectByName("gudhi")!)

  // Folded lid, brass label holder and a bent leather pull with two fasteners.
  rim(89, 38.5, 5, 5, brass, 0, 25.5, 152)
  for (const x of [-85, 85]) for (const y of [-9, 60]) rivet(x, y, 157)
  strip(278.5, 5, 304.5, 0x293c43, 0, 125, 0)
  for (const side of [-1, 1]) {
    strip(21, 23, 3, brass, 124 * side, -116, 148)
    strip(3, 23, 28, brass, 134 * side, -116, 135.5)
    rivet(123 * side, -113, 149.5)
    strip(20, 18, 4, leather, 52 * side, -54, 149)
    rivet(55 * side, -54, 151)
    add(new THREE.BoxGeometry(21, 16, 3).rotateY(side * 0.92), leather, side * 36, -54, 158)
  }
  strip(61, 16, 3, leather, 0, -54, 166)
  for (const y of [-59, -49]) strip(58, 0.8, 0.8, 0xd4a069, 0, y, 167.5)
  mount(model.getObjectByName("animeko")!)

  // Mitred moulding wraps around the inset photograph instead of leaving
  // the print floating in front of the frame. Keep its full 176 mm aperture.
  rim(114.5, 144.5, 13.5, 14, walnut, 108, 0, 11)
  rim(113, 143, 3, 2.5, 0x946037, 108, 0, 25)
  rim(104, 134, 3, 1.5, brass, 108, 0, 25)
  rim(100.5, 130.5, 4, 7, 0xe5ccaa, 108, 0, 16)
  rim(96.5, 130.5, 8, 1.5, 0xf4e4c8, 108, 0, 22)
  // The wide easel is hinged just below the upper retaining tab.
  strip(209, 264, 1, 0x573d2d, 108, 0, -11)
  strip(48, 22, 3, brass, 108, 61, -12)
  add(new THREE.CylinderGeometry(4, 4, 54, 12).rotateZ(Math.PI / 2), brass, 108, 66, -16)
  for (const x of [91, 125])
    add(new THREE.BoxGeometry(12, 216, 7).rotateX(0.425), walnut, x, -32, -60.6)
  add(new THREE.BoxGeometry(45, 14, 7).rotateX(0.425), walnut, 108, -124, -102)
  add(new THREE.BoxGeometry(46, 4, 18).rotateX(0.122), 0x34271f, 108, -131.75, -103)
  for (const x of [22, 194]) {
    for (const y of [-100, 100]) {
      strip(36, 8, 3, 0x554737, x, y, -12)
      rivet(x, y, -13.5)
    }
  }
  mount(model.getObjectByName("anime")!)

  // Rolled brass lips and braced feet on the steel bookends. The cabinet
  // pivot and yaw match archive_contents in build-project-room.py.
  for (const side of [-1, 1]) {
    const x = side === -1 ? -314 : 300
    strip(8, 181, 6, brass, x, 205, 100)
    strip(8, 6, 201, brass, x, 295, 0)
    strip(39, 7, 190, 0x423529, x + side * 16, 112.5, 0)
    for (const z of [-70, 83])
      add(new THREE.BoxGeometry(5, 103, 5).rotateZ(side * 0.29), brass, x + side * 17, 164, z)
    for (const y of [125, 285]) rivet(x, y, 103)
  }
  const bookends = mount(model)
  bookends.name = "bookends"
  bookends.position.set(1.46, 0, -1.33)
  bookends.rotation.y = THREE.MathUtils.degToRad(1.2)
}

const printGrid = [66, 76, 32, 1.121, 1.161, 520, 197, 0.456]
// Break at word boundaries. Test the actual typeface on this device, including
// CJK fallback, before choosing a size. Never squeeze an individual line.
function typeset(ctx: CanvasRenderingContext2D, text: string, author = false) {
  const [roman, cjk, byline, leading, spacing, width, headHeight, balance] = printGrid
  const family = 'Georgia, "SimSun", serif'
  const cap = author ? byline : /[\u4e00-\u9fff]/.test(text) ? cjk : roman
  const height = author ? 80 : headHeight
  const gap = author ? spacing : leading
  const words = text.split(" ")
  const font = (size: number) => (author ? "" : "bold ") + size + "px " + family
  for (let size = cap; size >= 16; size--) {
    ctx.font = font(size)
    const lines = [""]
    for (const word of words) {
      const line = (lines.at(-1) + " " + word).trim()
      if (lines.at(-1) && ctx.measureText(line).width > width) lines.push(word)
      else lines[lines.length - 1] = line
    }
    if (
      size * (1 + gap * (lines.length - 1)) > height ||
      lines.some((line) => ctx.measureText(line).width > width)
    )
      continue
    // Rebalance the last line without stranding an initial or a separator.
    for (let j = lines.length - 1; j > 0; j--) {
      const prev = lines[j - 1].split(" ")
      while (prev.length > 1) {
        const next = prev.at(-1) + " " + lines[j]
        if (
          ctx.measureText(next).width > width ||
          ctx.measureText(lines[j]).width >= balance * ctx.measureText(lines[j - 1]).width
        )
          break
        prev.pop()
        lines[j - 1] = prev.join(" ")
        lines[j] = next
      }
    }
    return { lines, size, step: gap * size }
  }
  return { lines: [text], size: 16, step: 18 }
}

// Six families of drawn plates. The binding number changes the projection,
// frequency or section, never a source image from the published book.
function plate(ctx: CanvasRenderingContext2D, i: number) {
  const tau = Math.PI * 2
  const { sin, cos } = Math
  const gold = "#ffbf6b"
  ctx.save()
  ctx.translate(333, 494)
  ctx.beginPath()
  ctx.rect(-320, -159, 640, 318)
  ctx.clip()
  ctx.lineWidth = 2.4
  ctx.lineCap = "round"
  const curve = (point: (t: number) => [number, number], color: string, width = 2.4) => {
    ctx.beginPath()
    for (let j = 0; j <= 280; j++) {
      const [x, y] = point(j / 280)
      ctx.lineTo(x, y)
    }
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.stroke()
  }
  const disc = (x: number, y: number, r: number, color: string) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, r, 0, tau)
    ctx.fill()
  }
  if (group[i] === 0) {
    // Superposed wave packets across the full bleed.
    disc(i % 2 ? -123 : 133, -59, 64, gold)
    for (let m = -12; m <= 12; m++) {
      const phase = m * 0.074 + i
      curve(
        (t) => {
          const x = (t - 0.5) * 2
          const amplitude = 102 * Math.exp(-1.8 * x * x)
          return [
            x * 330,
            3.6 * m +
              amplitude * sin((1 + (i % 4)) * Math.PI * x + phase) +
              23 * cos((i + 2) * x - m * 0.12),
          ]
        },
        m === 0 ? gold : ink,
        m === 0 ? 5 : 2.3,
      )
    }
  } else if (group[i] === 1) {
    const n = 5 + (i % 6)
    const p = (k: number) => [142 * cos((tau * k) / n + i), 142 * sin((tau * k) / n + i)]
    ctx.rotate(-0.28)
    ctx.scale(1.5, 0.9)
    for (let a = 0; a < n; a++) {
      const [x, y] = p(a)
      for (let b = 0; b < a; b++) {
        const [u, v] = p(b)
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(u, v)
        ctx.strokeStyle = (a + b) % 3 ? ink : gold
        ctx.stroke()
      }
    }
    for (let a = 0; a < n; a++) {
      const [x, y] = p(a)
      disc(x, y, 8, gold)
    }
  } else if (group[i] === 2) {
    for (let n = -13; n <= 13; n++)
      curve(
        (t) => {
          const a = n * 0.064 + i
          const x = 199 * cos(tau * t),
            y = 72 * sin(tau * t)
          return [x * cos(a) - y * sin(a) + n * 5, 0.74 * (y * cos(a) + x * sin(a))]
        },
        n % 5 ? ink : gold,
      )
  } else if (group[i] === 4) {
    // Weave the strands in depth order, leaving a gap at each underpass.
    const q = i === 4 ? 3 : i === 26 ? 5 : i === 27 ? 7 : i === 29 ? 4 : 8
    const strand = (t: number) => {
      const a = t * tau,
        r = 94 + 42 * cos(q * a)
      return [1.44 * r * cos((q % 2 ? 2 : 3) * a), r * sin((q % 2 ? 2 : 3) * a), sin(q * a)]
    }
    // Stroke whole underpasses first. Drawing an outline on each tiny
    // segment would cut its preceding neighbour into a dotted line.
    ctx.lineCap = "butt"
    for (const over of [false, true]) {
      ctx.beginPath()
      for (let j = 0; j < q; j++) {
        for (let k = 0; k <= 70; k++) {
          const [x, y] = strand((j + (over ? 0 : 0.5) + k / 140) / q)
          if (!k) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
      }
      ctx.lineWidth = 24
      ctx.strokeStyle = cloth[i % 12]
      ctx.stroke()
      ctx.lineWidth = 14
      ctx.strokeStyle = over ? ink : gold
      ctx.stroke()
    }
  } else {
    // Sections of a torus and a ruled surface.
    const rings = group[i] === 3
    for (let j = 0; j < 42; j++) {
      const a = (tau * j) / 42
      curve(
        (t) => {
          const b = tau * t
          if (rings) {
            const r = 148 + 59 * cos(b)
            return [r * cos(a), 54 * sin(b) + r * 0.48 * sin(a) + 26 * sin((2 + (i % 4)) * a + i)]
          }
          const phase = b + a * (1 + (i % 3))
          return [181 * cos(b) + 36 * cos(phase), 88 * sin(phase) + 57 * sin(a + i)]
        },
        j % 7 === 0 ? gold : ink,
        j % 7 === 0 ? 3 : 1.65,
      )
    }
  }
  ctx.restore()
}

function paintJacket(canvas: HTMLCanvasElement, i: number, width: number) {
  const [title, author] = bookshelf[i]
  canvas.width = width
  canvas.height = width * 1.25
  const ctx = canvas.getContext("2d")!
  ctx.scale(width / 640, width / 640)
  const color = cloth[i % 12]
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 640, 800)
  ctx.fillStyle = "#fbefce"
  ctx.fillRect(0, 0, 640, 335)
  ctx.fillRect(0, 653, 640, 147)
  ctx.fillStyle = color
  ctx.font = 'bold 24px Georgia,"SimSun",serif'
  ctx.fillText(subject(i), 70, 67)
  ctx.font = "20px Georgia"
  ctx.fillText("M A T H E M A T I C S", 151, 67)
  ctx.font = "bold 46px Georgia"
  ctx.fillText(number(i), 532, 74)
  ctx.fillRect(70, 92, 516, 2)
  ctx.fillRect(70, 677, 516, 2)
  ctx.textBaseline = "middle"
  for (const byline of [false, true]) {
    const { lines, step } = typeset(ctx, byline ? author : title, byline)
    lines.forEach((line, j) =>
      ctx.fillText(line, 70, (byline ? 730 : 216) + (j - (lines.length - 1) / 2) * step),
    )
  }
  plate(ctx, i)
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 22, 800)
  const gutter = ctx.createLinearGradient(0, 0, 62, 0)
  gutter.addColorStop(0, "#180b0677")
  gutter.addColorStop(0.24, "#fff8e422")
  gutter.addColorStop(0.49, "#25100a38")
  gutter.addColorStop(1, "#25100a00")
  ctx.fillStyle = gutter
  ctx.fillRect(0, 0, 62, 800)
  ctx.fillStyle = "#53371b0a"
  for (let j = 0; j < 800; j += 4) ctx.fillRect(0, j, 640, 1)
}

// The book opens towards +X in binding coordinates.
export function bookCover(i: number, size: THREE.Vector3) {
  const canvas = document.createElement("canvas")
  paintJacket(canvas, i, 960)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  const cover = new THREE.Mesh(
    new THREE.PlaneGeometry(size.z * 0.987, size.y * 0.989),
    new THREE.MeshStandardMaterial({
      map,
      emissiveMap: map,
      emissive: 0xffeed7,
      emissiveIntensity: 0.065,
      roughness: 0.86,
      envMapIntensity: 1.4,
    }),
  )
  cover.rotation.y = Math.PI / 2
  cover.position.x = size.x / 2 + 0.0002
  return cover
}
