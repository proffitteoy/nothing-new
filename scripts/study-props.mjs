// Millimetres, Y up. The Blender scene owns placement, project anchors and
// print atlases. These parts are built offline, in the owning node's frame.
import * as T from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"

const rad = T.MathUtils.degToRad
const ink = 0x1b3040,
  brass = 0xe7af65,
  copper = 0xb65832,
  porcelain = 0xffefd3,
  rubber = 0x16212c,
  lake = 0x207478,
  pine = 0x124a51,
  linen = 0xb4d1c4,
  steel = 0x9aaebe
const paint = (shape, color) => {
  const rgb = new T.Color(color)
  const colors = new T.BufferAttribute(new Float32Array(shape.attributes.position.count * 3), 3)
  for (let i = 0; i < colors.count; i++) colors.setXYZ(i, rgb.r, rgb.g, rgb.b)
  shape.setAttribute("color", colors)
  return shape
}
const box = (color, x, y, z, w, h, d) => paint(new T.BoxGeometry(w, h, d), color).translate(x, y, z)
const pipe = (color, r, points, steps = 12, edges = 6) =>
  paint(
    new T.TubeGeometry(
      new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p))),
      steps,
      r,
      edges,
      false,
    ),
    color,
  )
function lathe(profile, n = 20) {
  const g = new T.LatheGeometry(
    profile.map(([r, h]) => new T.Vector2(r, h)),
    n,
  )
  const colors = profile.flatMap(([, , c]) => new T.Color(c).toArray())
  g.setAttribute(
    "color",
    new T.Float32BufferAttribute(
      Array(n + 1)
        .fill(colors)
        .flat(),
      3,
    ),
  )
  return g
}
// A sampled surface with paint at each vertex. Parameter order follows
// PlaneGeometry (left to right, then from the top down).
function surface(w, h, point) {
  const g = new T.PlaneGeometry(1, 1, w, h)
  const colors = []
  for (let j = 0; j <= h; j++)
    for (let i = 0; i <= w; i++) {
      const [x, y, z, c] = point(i / w, j / h, i, j)
      g.attributes.position.setXYZ(j * (w + 1) + i, x, y, z)
      colors.push(...new T.Color(c).toArray())
    }
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3))
  g.computeVertexNormals()
  return g
}
const desk = (shape, x, y, z, angle = 0) =>
  shape
    .rotateY(rad(angle))
    .translate(x, y, z)
    .translate(220, 0, 500)
    .rotateY(rad(8))
    .translate(-220, 0, -500)

function mug() {
  // A turned stoneware cup, bare clay at the foot and a thin rolled lip.
  const wall = lathe(
    [
      [0, 4, copper],
      [25, 4, copper],
      [27, 2.8, copper],
      [31, 2.8, copper],
      [34, 6, 0x9a5934],
      [35, 11, 0xde9551],
      [35.7, 12, pine],
      [36.8, 18, pine],
      [38, 37, pine],
      [38.1, 38, lake],
      [38.8, 46, lake],
      [38.9, 47, linen],
      [39.3, 54, linen],
      [39.4, 55, porcelain],
      [40, 88, porcelain],
      [40, 89, pine],
      [40, 91, lake],
      [40, 92, porcelain],
      [39.7, 108, porcelain],
      [39.2, 110, brass],
      [38, 111, brass],
      [36.7, 110.5, porcelain],
      [36, 109, porcelain],
      [35.7, 98, porcelain],
      [33, 16, 0xe6c899],
      [0, 16, porcelain],
    ],
    40,
  )
  // Wrap two mountain ridgelines around the vessel, without a decal seam.
  const pos = wall.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const theta = Math.atan2(pos.getX(i), pos.getZ(i))
    const h = pos.getY(i)
    if (h < 37 || h > 55) continue
    const lift =
      h < 40
        ? 4 * Math.sin(5 * theta) + 2 * Math.cos(8 * theta)
        : h < 50
          ? 5 * Math.cos(6 * theta) - 3 * Math.sin(3 * theta)
          : 6 + 7 * Math.sin(theta * 4) + 4 * Math.cos(9 * theta)
    pos.setY(i, h + lift)
    const radius = 36.8 + (h + lift - 18) * 0.048
    pos.setX(i, Math.sin(theta) * radius)
    pos.setZ(i, Math.cos(theta) * radius)
  }
  wall.computeVertexNormals()
  const handle = pipe(
    pine,
    6.2,
    [
      [-36, 83, 0],
      [-56, 87, 0],
      [-71, 80, 0],
      [-73, 63, 0],
      [-66, 46, 0],
      [-51, 35, 0],
      [-35, 32, 0],
    ],
    20,
    10,
  )
  // Flare the handle where the potter presses it into the wall.
  const hp = handle.attributes.position
  for (let i = 0; i < hp.count; i++) {
    const flare = 1 + 0.56 * Math.max(0, 1 - (Math.abs(hp.getX(i)) - 36) / 12)
    hp.setZ(i, hp.getZ(i) * flare)
  }
  handle.computeVertexNormals()
  const moon = paint(new T.CircleGeometry(7, 20), 0xdb7339)
  const mp = moon.attributes.position
  for (let i = 0; i < mp.count; i++) {
    const a = mp.getX(i) / 40 + 0.23,
      y = mp.getY(i) + 76,
      r = 39.55 + (y - 55) * 0.018
    mp.setXYZ(i, Math.sin(a) * r, y, Math.cos(a) * r)
  }
  moon.computeVertexNormals()
  const coaster = lathe(
    [
      [0, 0, ink],
      [52, 0, ink],
      [53, 1, ink],
      [53, 2, 0x5e3529],
      [51, 2.8, 0x7f4f31],
      [48, 2.8, 0x92502c],
      [47, 2.8, 0x3e251b],
      [45, 2.8, 0x835132],
      [0, 2.8, 0x39251d],
    ],
    32,
  )
  const coffee = lathe(
    [
      [36, 102, 0x492016],
      [35, 100.5, 0x673111],
      [32, 100, 0xb47640],
      [31, 100, 0x562910],
      [24, 100, 0x612813],
      [0, 100, 0x834524],
    ],
    40,
  )
  const foam = [surface(1, 1, (u, v) => [(u - 0.5) * (2 - v), 100.16, -19 + v * 43, porcelain])]
  for (const side of [-1, 1])
    for (let j = 0; j < 5; j++) {
      foam.push(
        surface(1, 8, (u, v) => [
          side * ((22 - j * 3) * v + 0.12),
          100.13,
          16 - j * 7 - 8 * v * v + (u - 0.5) * (6 - j * 0.48) * Math.sin(Math.PI * v) ** 0.55,
          porcelain,
        ]),
      )
    }
  return mergeGeometries([coaster, wall, handle, moon, coffee, ...foam])
}

function mouse() {
  // Sweep transverse sections, keeping the thumb rest lower than the palm.
  // Two independent buttons meet at a recessed scroll well.
  const rows = [
    [-53, 11, 13],
    [-51, 19, 17],
    [-46, 24, 20],
    [-37, 26, 23],
    [-29, 26.5, 26],
    [-19, 26, 30],
    [-8, 25, 34],
    [2, 26, 37],
    [13, 29, 39],
    [24, 31, 38],
    [33, 30, 35],
    [42, 27, 29],
    [49, 21, 20],
    [54, 12, 12],
    [55, 5, 9],
  ]
  const base = lathe(
    [
      [0, 0, rubber],
      [23, 0, rubber],
      [24, 2, ink],
      [24, 6, ink],
      [0, 6, ink],
    ],
    32,
  ).scale(1, 1, 2)
  const pieces = [base]
  for (const side of [-1, 1]) {
    // Separate edge rings give the part line a shadow even under flat light.
    const section = (i, j, palm) => {
      const [z, w, h] = rows[j]
      const seam = palm ? 0 : j >= 3 && j <= 6 ? 4.3 : 0.65
      const x = [
        seam,
        seam,
        seam + 1,
        w * 0.48,
        w * 0.78,
        w * 0.93,
        w,
        w * 1.025,
        w * 1.04,
        w * 1.065,
        w * 1.05,
        w * 0.92,
        0,
      ][i]
      const y = [
        h - 3,
        palm ? h : h - 0.45,
        h,
        h - 0.65,
        h - 3,
        h - 6,
        h - 9,
        h - 10,
        h - 10.8,
        h * 0.37,
        5,
        1,
        1,
      ][i]
      const color = [
        ink,
        palm ? porcelain : linen,
        porcelain,
        porcelain,
        porcelain,
        porcelain,
        linen,
        ink,
        rubber,
        pine,
        pine,
        rubber,
        rubber,
      ][i]
      return [side * x, Math.max(1, y), z, color]
    }
    pieces.push(surface(12, 7, (_u, _v, i, j) => section(side === 1 ? i : 12 - i, j, false)))
    if (side === 1) {
      // One continuous palm shell with a common normal across the crown.
      pieces.push(
        surface(22, 8, (_u, _v, i, j) => {
          const [x, y, z, c] = section(1 + Math.abs(i - 11), Math.max(7, j + 6), true)
          return [
            i < 11 ? -x : x,
            j === 0 ? Math.max(1, y - 2) : y,
            z + (j === 0 ? 0 : 0.62),
            j === 0 ? ink : c,
          ]
        }),
      )
    }
    for (const j of [0, 14]) {
      pieces.push(
        surface(j ? 11 : 12, 1, (_u, v, i) => {
          const [x, y, z, c] = section(j ? i + 1 : i, j, j > 0)
          return [x * (1 - v), y * (1 - v) + 6 * v, z + (j ? 0.62 + v : -v), c]
        }),
      )
    }
  }
  pieces.push(
    surface(1, 7, (u, _v, _i, j) => [(u - 0.5) * 11, rows[j][2] - 2, rows[j][0] + 0.1, ink]),
  )
  const wheel = lathe(
    [
      [0, -3.6, ink],
      [6, -3.6, brass],
      [7, -3, brass],
      [7, 0.0, rubber],
      [7, 3, brass],
      [6, 3.6, brass],
      [0, 3.6, ink],
    ],
    20,
  )
  pieces.push(wheel.rotateZ(Math.PI / 2).translate(0, 27, -23))
  for (let i = -5; i <= 5; i++)
    pieces.push(
      box(ink, 0, 7, 0, 4, 0.84, 0.8)
        .rotateX(i * 0.246)
        .translate(0, 27, -23),
    )
  for (const z of [-8, 5]) pieces.push(box(brass, -27, 19 + z * 0.16, z, 4, 3.4, 10))
  // Small brass lozenge follows the falling back of the palm.
  pieces.push(
    paint(new T.CircleGeometry(3.4, 6), brass)
      .rotateX(-Math.PI / 2 + 0.32)
      .translate(0, 37.9, 27),
  )
  return mergeGeometries(pieces)
}

function pencil() {
  // Turned nose, lead sleeve, ribbed brass grip and hexagonal enamel barrel.
  const parts = [
    lathe(
      [
        [0, -3, ink],
        [0.45, -3, ink],
        [0.45, -1, ink],
        [0.8, -1, steel],
        [0.8, 3, steel],
        [1.5, 4, brass],
        [4, 14, brass],
        [4.3, 15, ink],
        ...Array.from({ length: 13 }, (_, i) => [
          i % 2 ? 4.05 : 4.4,
          16 + i * 1.7,
          i % 2 ? 0x996031 : brass,
        ]),
        [4, 37, ink],
        [3.8, 39, brass],
        [0, 39, brass],
      ],
      12,
    ),
    lathe(
      [
        [3.9, 38, pine],
        [3.9, 126, lake],
        [3.9, 128, ink],
      ],
      6,
    ),
    lathe(
      [
        [3.6, 126, ink],
        [4, 127, brass],
        [4, 131, brass],
        [3.5, 132, ink],
        [3.5, 139, pine],
        [2.5, 139, ink],
        [2.5, 146, brass],
        [2, 147, steel],
        [0, 147, brass],
      ],
      12,
    ),
    pipe(
      brass,
      1.15,
      [
        [0, 129, 3],
        [0, 129, 6],
        [0, 124, 7],
        [0, 104, 6.6],
        [0, 101, 4],
        [0, 99, 5],
      ],
      10,
    ),
  ]
  return mergeGeometries(parts)
    .rotateZ(-Math.PI / 2)
    .rotateX(-0.8)
    .translate(0, 4.4, 0)
}

function keyboard(keys, surfaces, laptop) {
  const result = []
  for (const key of keys.filter((k) => k.laptop === laptop)) {
    const pitch = laptop ? 20 : 19.05
    const x = (laptop ? -150 : -176) + (key.x + key.units * 0.5) * pitch
    const z = laptop ? 14 - key.row * 17 : 58 - key.row * pitch - (key.row === 5 ? 9 : 0)
    const h = laptop ? 1.8 : 8 + key.row * 0.65
    const w = (pitch * key.units - (laptop ? 2.4 : 1.6)) * 0.5,
      d = laptop ? 7.3 : 8.725
    const [tx, ty] = surfaces[key.surface]
    const color = laptop
      ? 0xffffff
      : key.label === "Esc"
        ? 0xfc7544
        : key.label === "Enter" || ("←↑↓→".includes(key.label) && key.label)
          ? 0x6dc8bd
          : (key.units > 1 && key.label) || key.row === 5
            ? 0xa1b8bf
            : 0xfff6e7
    const vertices = [],
      uv = [],
      indices = [],
      colors = []
    // Chamfered skirt, shoulder and bevel. Print directly onto the top,
    // avoiding a floating coplanar quad over every key.
    for (let ring = 0; ring < 3; ring++) {
      const inset = (laptop ? [0, 0.35, 1] : [0, 1.45, 2.35])[ring]
      const a = w - inset,
        b = d - inset,
        r = laptop ? 1 : 1.45
      const y = [0, h - (laptop ? 0.5 : 1.25), h][ring]
      const corners = [
        [-a + r, b],
        [a - r, b],
        [a, b - r],
        [a, -b + r],
        [a - r, -b],
        [-a + r, -b],
        [-a, -b + r],
        [-a, b - r],
      ]
      for (const [j, [u, v]] of corners.entries()) {
        const n = vertices.length / 3
        vertices.push(u, y, v)
        colors.push(...new T.Color(color).multiplyScalar([0.36, 0.83, 1][ring]).toArray())
        uv.push((tx + 8 + 16 * ring) / 4096, (ty + 60) / 4096)
        const next = j === 7 ? n - 7 : n + 1
        if (ring) indices.push(n - 8, next - 8, next, n - 8, next, n)
      }
      if (ring !== 2) continue
      // Give every legend one key's width. Sample blank enamel on the
      // remaining part of wide keys so Enter and Shift keep their type size.
      const width = 2 * a - pitch * (key.units - 1)
      const top = (points, printed) => {
        const start = vertices.length / 3
        for (const [u, v] of points) {
          vertices.push(u, y, v)
          colors.push(...new T.Color(color).toArray())
          uv.push(
            (tx + (printed ? 2 + (60 * (u + a)) / width : 32)) / 4096,
            (ty + (printed ? 28 + (27 * v) / b : 55)) / 4096,
          )
        }
        for (let i = 1; i < points.length - 1; i++) indices.push(start, start + i, start + i + 1)
      }
      if (key.units === 1 || !key.label) top(corners, !!key.label)
      else {
        const front = [width - a, b],
          back = [width - a, -b]
        top([corners[0], front, back, ...corners.slice(5)], true)
        top([front, ...corners.slice(1, 5), back], false)
      }
    }
    const g = new T.BufferGeometry()
    g.setIndex(indices)
    g.setAttribute("position", new T.Float32BufferAttribute(vertices, 3))
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2))
    g.setAttribute("color", new T.Float32BufferAttribute(colors, 3))
    g.computeVertexNormals()
    result.push(g.translate(x, 0, z))
  }
  return mergeGeometries(result)
}

function boardTools() {
  const parts = []
  // Match the three ink swatches. The raised pocket clips face the writer.
  for (const [i, color] of [0xa43722, 0x16594f, 0x264584].entries()) {
    const marker = lathe(
      [
        [0, 0, color],
        [6, 0, color],
        [7, 2, color],
        [7, 12, color],
        [6.6, 13, porcelain],
        [6.6, 36, porcelain],
        [6.6, 37, color],
        [6.6, 40, color],
        [6.6, 41, porcelain],
        [6.6, 98, porcelain],
        [7, 99, color],
        [7.6, 101, color],
        [7.6, 102, brass],
        [7.6, 103, color],
        [7, 130, color],
        [5, 132, color],
        [0, 132, color],
      ],
      12,
    )
    const clip = pipe(
      color,
      1.45,
      [
        [0, 127, 6],
        [0, 124, 10],
        [0, 106, 10],
        [0, 98, 9],
        [0, 95, 7],
      ],
      6,
      5,
    )
    parts.push(
      mergeGeometries([marker, clip])
        .rotateZ(-Math.PI / 2)
        .rotateY(rad([3, -5, 7][i]))
        .translate(700 + i * 190, 1444.6, -1495),
    )
  }
  // Rounded rubber grip and replaceable layers of felt.
  const eraser = lathe(
    [
      [0, 0, ink],
      [20, 0, ink],
      [20, 5, steel],
      [20, 7, ink],
      [20, 10, rubber],
      [20, 11, brass],
      [20, 13, brass],
      [19, 15, lake],
      [17, 20, pine],
      [19, 25, lake],
      [18, 29, pine],
      [16, 30, pine],
      [0, 30, lake],
    ],
    24,
  )
  const p = eraser.attributes.position
  for (let i = 0; i < p.count; i++) {
    const bend = (t) => Math.sign(t) * Math.abs(t / 20) ** 0.52
    p.setXYZ(i, p.getX(i) + 32 * bend(p.getX(i)), p.getY(i), 20 * bend(p.getZ(i)))
  }
  eraser.computeVertexNormals()
  parts.push(eraser.translate(1520, 1437, -1496))
  for (let i = -2; i <= 2; i++) parts.push(box(linen, 1520 + i * 10, 1467, -1496, 3, 1.4, 22))
  // Magnetic buttons on the unused rim of the enamel.
  for (const [y, color] of [
    [2220, pine],
    [2180, brass],
    [2140, copper],
  ]) {
    parts.push(
      lathe(
        [
          [0, 0, rubber],
          [14, 0, rubber],
          [14, 5, ink],
          [13, 7, color],
          [11, 11, color],
          [0, 12, color],
        ],
        16,
      )
        .rotateX(Math.PI / 2)
        .translate(1855, y, -1540),
    )
  }
  return mergeGeometries(parts)
}

function corkboard() {
  const pins = []
  for (let i = 0; i < 5; i++) {
    const z = 530 - (i % 3) * 210,
      y = 110 + Math.floor(i / 3) * 200
    const c = [copper, pine, brass, lake, 0xb34030][i]
    pins.push(
      lathe(
        [
          [7, 0, c],
          [7, 2, c],
          [5, 4, c],
          [5, 11, c],
          [7, 12, c],
          [7, 16, c],
          [0, 17, c],
        ],
        12,
      )
        .rotateZ(Math.PI / 2)
        .translate(-105, y, z),
    )
    // Woven colour tab folded back over the right edge of each sheet.
    pins.push(
      box(c, 0, -94, 76, 1, 15, 34)
        .rotateX(rad([-5, 3, -2, 6, -4][i]))
        .translate(-106, y, z),
    )
  }
  const board = mergeGeometries(pins)
    .translate(0, -180, -230)
    .rotateX(rad(1.2))
    .translate(0, 180, 230)
  return mergeGeometries([
    board,
    box(brass, -85, -1190, -770, 3, 71, 71),
    box(porcelain, -88, -1190, -770, 4, 65, 65),
    ...[-1, 1].map((s) => box(ink, -90, -1185, -770 + s * 12, 1, 14, 5)),
    box(ink, -90, -1163, -770, 1, 5, 6),
  ])
}

function clip() {
  // Folded spring steel with two wire handles, opening along +Z.
  const parts = [box(ink, 0, 0.8, 0, 24, 1.6, 12), box(ink, 0, 0.1, -6, 24, 1.8, 1)]
  for (const s of [-1, 1]) {
    parts.push(
      pipe(
        brass,
        0.72,
        [
          [s * 9, 1.6, 5],
          [s * 8, 3.3, 7],
          [s * 4, 4.4, 14],
          [s * 4, 4.2, 22],
          [s * 3, 4, 25],
          [0, 4, 26],
        ],
        8,
        5,
      ),
    )
  }
  return mergeGeometries(parts)
}

function notebook() {
  const result = []
  // A flat woven bookmark that crosses the gutter, drapes over the edge
  // and splits into two cut ends. Its lowest point meets the desktop.
  result.push(
    surface(4, 7, (u, v, i, j) => {
      const [x, y, z] = [
        [0, 9, -92],
        [0, 8, -15],
        [0, 8, 68],
        [2, 8, 95],
        [4, 7, 99],
        [7, 4, 105],
        [11, -3, 112],
        [18, -3.25, 134],
      ][j]
      return [
        x + (u - 0.5) * 7,
        y + 0.4 * Math.sin(Math.PI * u),
        z - (j === 7 ? 4 * (1 - Math.abs(2 * u - 1)) : 0),
        i === 0 || i === 4 ? brass : 0xae372e,
      ]
    }),
  )
  for (const s of [-1, 1]) {
    // Page signatures follow the same arched cross-section as the manuscript.
    for (const end of [-1, 1])
      result.push(
        surface(16, 6, (u, v, i, j) => [
          s * (3 + 137 * u),
          4 + (1 - v) * (3 + 10 * Math.sin(Math.PI * u)),
          end * (97 + (j % 2 ? 0.25 : 0.5)),
          j % 2 ? 0xc3a685 : 0xfff3ce,
        ]),
      )
    for (let i = 0; i < 3; i++)
      result.push(
        box([copper, brass, lake][i], s * 143, 4.5 + i * 0.7, s * 36 + i * 21, 16, 0.48, 15),
      )
    for (const end of [-1, 1]) {
      result.push(
        box(brass, s * 143, 1, end * 96, 5, 6, 18),
        box(brass, s * 135, 1, end * 103, 17, 6, 5),
      )
    }
  }
  for (let i = -4; i <= 4; i++) result.push(box(linen, 0, 8.45, i * 18, 8, 0.7, 1.3))
  return mergeGeometries(result)
}

// A trefoil and a cinquefoil on the loose study sheets.
function sketch() {
  const lines = [box(pine, -51, 0, -70, 73, 0.2, 3), box(copper, 80, 0, -70, 14, 0.2, 3)]
  for (let i = 0; i < 4; i++)
    lines.push(box(steel, -8, 0, 47 + i * 8, 166 - (i === 3 ? 45 : 0), 0.2, 1.2))
  for (const s of [-1, 1]) {
    lines.push(
      surface(64, 1, (u, v) => {
        const angle = u * Math.PI * 2
        const a = 2 * angle,
          b = (4 + s) * angle
        const r = 24 + 8 * Math.cos(b) + (v - 0.5) * 2.4
        return [
          s * 52 + r * Math.cos(a),
          0.35 + 0.25 * Math.sin(b),
          -12 + r * Math.sin(a),
          Math.sin(b) > 0 ? pine : copper,
        ]
      }),
    )
  }
  return mergeGeometries(lines)
}

export function studyProps(keys, surfaces) {
  const props = []
  function add(name, parent, shape, finish, metal, roughness) {
    if (parent === "room") shape.translate(0, 22, -150)
    props.push({
      name,
      parent,
      geometry: shape.scale(0.001, 0.001, 0.001),
      finish,
      metal,
      roughness,
    })
  }
  add("stoneware", "room", desk(mug(), -1090, 740, -520, -32), "Mountain glaze", 0.03, 0.32)
  add("mouse", "room", desk(mouse(), 20, 746, -260, -24), "Shell and rubber", 0.05, 0.49)
  add(
    "drafting-pencil",
    "room",
    desk(pencil(), 350, 740, -160, -24),
    "Enamel and brass",
    0.44,
    0.32,
  )
  // Measured axis of the angled Poly Haven shade. The rolled brass rim,
  // socket collar and push switch are part of the lamp's click target.
  const lamp = mergeGeometries([
    lathe(
      [
        [71, -3, ink],
        [74, -4.4, brass],
        [75, -3, brass],
        [75, 1, brass],
        [73, 3, copper],
      ],
      40,
    ),
    lathe(
      [
        [26, 55, copper],
        [28, 56, brass],
        [28, 60, brass],
        [26, 61, copper],
      ],
      24,
    ),
    lathe(
      [
        [10, 120, ink],
        [12, 122, rubber],
        [12, 126, brass],
        [9, 127, ink],
        [8, 131, pine],
        [0, 131, lake],
      ],
      16,
    ),
  ])
    .applyQuaternion(
      new T.Quaternion().setFromUnitVectors(
        new T.Vector3(0, 1, 0),
        new T.Vector3(0.3735, 0.8809, -0.2907).normalize(),
      ),
    )
    .translate(-1201.29, 1197.16, -644.86)
  add("lamp-hardware", "room", lamp, "desk_lamp_arm_01_brass", 0.64, 0.31)
  add("mechanical-keys", "room", desk(keyboard(keys, surfaces, false), -300, 765, -340, 17))
  add("notebook-keys", "iris", keyboard(keys, surfaces, true).translate(0, 7.8, 0))
  add("wall_back-tools", "wall_back", boardTools(), "Marker enamel", 0.09, 0.42)
  add("wall_right-pins", "wall_right", corkboard(), "Marker enamel", 0.09, 0.42)
  add("book-ribbon", "notes", notebook(), "Bookcloth", 0.05, 0.71)
  add(
    "manuscript-clip",
    "rumor",
    clip().rotateY(rad(3.6)).translate(51, 1, -103),
    "Enamel and brass",
    0.44,
    0.32,
  )
  const keyboardCase = [
    box(pine, 0, 16, 71, 363, 5, 4),
    box(brass, 0, 16, 73, 352, 1, 1),
    box(pine, 0, 16, -71, 363, 5, 4),
    ...[-1, 1].map((s) => box(pine, s * 181, 16, 0, 5, 5, 140)),
  ]
  for (const [i, c] of [0x7ec7bc, brass, copper].entries())
    keyboardCase.push(box(c, 126 + 10 * i, 20, -19, 6, 2, 3))
  for (const x of [-75.9875, -18.8375]) keyboardCase.push(box(ink, x, 28.55, 23.9, 4, 0.65, 0.9))
  const extras = [
    desk(mergeGeometries(keyboardCase), -300, 746, -340, 17),
    // Riveted leather tab on the stitched edge of the mat.
    desk(
      mergeGeometries([
        box(copper, 367, 1, 185, 42, 2, 22),
        box(brass, 367, 2, 185, 23, 0.7, 3),
        ...[-1, 1].map((s) => box(brass, 367 + s * 15, 2, 185, 2, 1, 2)),
      ]),
      -220,
      746,
      -380,
      -1.5,
    ),
    desk(clip(), -834, 741.66, -888, 12),
    desk(sketch().scale(0.66, 1, 0.66), -791, 741.91, -833.6, 12),
    sketch().rotateY(rad(6)).translate(92, 800.96, -50).rotateY(rad(-25)).translate(1700, 0, -50),
    clip().rotateY(rad(6)).translate(13, 801, -142).rotateY(rad(-25)).translate(1700, 0, -50),
    // The keyboard lead used to end on the tabletop beside the monitor.
    desk(
      mergeGeometries([
        box(ink, 0, 6, 0, 46, 12, 28),
        box(steel, 0, 12, 0, 44, 1, 26),
        box(lake, 13, 12.7, 6, 7, 1, 2),
        box(rubber, 8, 6, 14, 12, 5, 4),
        box(ink, -14, 6, 14, 13, 5, 1),
        box(brass, -14, 6, 15, 9, 1, 1),
        box(rubber, 26, 6, 6, 10, 7, 12),
      ]),
      -680,
      740,
      -587,
      0,
    ),
    desk(
      pipe(
        rubber,
        2.2,
        [
          [-683, 746, -598],
          [-696, 743, -651],
          [-707, 743, -744],
          [-683, 743, -896],
          [-688, 739, -929],
          [-686, 687, -931],
          [-678, 654, -848],
        ],
        16,
      ),
      0,
      0,
      0,
    ),
  ]
  add("desk-fittings", "room", mergeGeometries(extras), "Enamel and brass", 0.44, 0.32)
  for (const [name, w, h, y, z, angle] of [
    ["topp", 303, 527, 365, -60, -5],
    ["competitions", 610, 356, 308, -40, -6],
  ]) {
    const fittings = [
      // A stepped collar where the arm enters the die-cast stand.
      lathe(
        [
          [113, 4, ink],
          [115.4, 5, brass],
          [115.4, 6, brass],
          [113, 7, ink],
        ],
        32,
      ).scale(1, 1, 0.72),
      box(steel, 0, 16, z - 50, 35, 10, 34),
      box(ink, 0, 28, z - 50, 32, 18, 32),
      box(ink, 0, 7, z - 21, 34, 13, 90),
      box(steel, 0, y * 0.42, z - 38, 13, y * 0.58, 3),
    ]
    const chin = [
      box(steel, 0, -h / 2 + 5, 8.15, 26, 2, 1),
      box(lake, w / 2 - 18, -h / 2 + 6, 8.6, 7, 2.4, 1),
    ]
    for (let i = 0; i < 4; i++) chin.push(box(ink, w / 2 - 31 - i * 11, -h / 2 - 1, 0, 8, 2, 4))
    for (const s of [-1, 1]) chin.push(box(steel, s * (w / 2 - 1), 0, 5.6, 1.5, h - 12, 2))
    fittings.push(mergeGeometries(chin).rotateX(rad(angle)).translate(0, y, z))
    add(name + "-fittings", name, mergeGeometries(fittings), "Anodized aluminium", 0.55, 0.36)
  }
  const laptop = [
    box(steel, 0, -3, 123.4, 339, 2, 1.3),
    box(ink, 0, 6.3, 123.5, 59, 2.2, 1),
    box(lake, 131, 1, 123.6, 8, 1.5, 0.8),
  ]
  for (const side of [-1, 1]) {
    // Non-slip stops on the front of the laptop riser.
    laptop.push(
      box(rubber, side * 165, -10, 14, 36, 12, 10),
      box(steel, side * 165, -14, 31, 26, 6, 30),
    )
    laptop.push(
      box(steel, side * 58.6, 7.9, 77, 1, 0.7, 68),
      box(steel, 0, 7.9, 77 + side * 34.2, 117, 0.7, 1),
    )
    laptop.push(
      lathe(
        [
          [7, 0, steel],
          [7, 10, steel],
          [6, 11, ink],
        ],
        12,
      )
        .rotateZ(Math.PI / 2)
        .translate(side * 137, 13, -122),
    )
  }
  add("iris-fittings", "iris", mergeGeometries(laptop), "Anodized aluminium", 0.55, 0.36)
  return props
}
