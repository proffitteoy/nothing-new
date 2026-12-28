import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { riverLevel } from "./river-shore"
import { lakeMaterial } from "./valley"
import type { OutdoorLight } from "./cabin-weather"
import { sampleSpectralFamily, spectralParameterAt, SPECTRAL_PLAYBACK_RATE } from "./spectral-field"

const gravity = 9.81

// Model in millimetres, facing +X. Merge the coloured pieces at each joint.
function animalParts() {
  const parts: THREE.BufferGeometry[] = []
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 })
  function part(
    color: number,
    x: number,
    y: number,
    z: number,
    length: number,
    height: number,
    width: number,
    angle = 0,
    shape: THREE.BufferGeometry = new THREE.SphereGeometry(
      1,
      length > 20 ? 20 : 10,
      length > 20 ? 14 : 7,
    ),
  ) {
    shape.scale(length, height, width).rotateZ(angle).translate(x, y, z)
    const paint = new THREE.Color(color)
    const rgb = new Float32Array(shape.getAttribute("position").count * 3)
    for (let i = 0; i < rgb.length; i += 3) paint.toArray(rgb, i)
    shape.setAttribute("color", new THREE.BufferAttribute(rgb, 3))
    parts.push(shape)
  }
  function joint() {
    const mesh = new THREE.Mesh(mergeGeometries(parts), material)
    parts.length = 0
    return mesh
  }
  // Loft elliptical sections along the spine. The dorsal and ventral
  // contours can taper independently of the breadth at each station.
  function profile(rows: number[][], back: number, belly: number, mottled = false) {
    const points: number[] = [],
      colors: number[] = [],
      indices: number[] = []
    const top = new THREE.Color(back),
      underside = new THREE.Color(belly),
      paint = new THREE.Color()
    const n = 24
    for (const [i, [x, low, high, r]] of rows.entries()) {
      for (let j = 0; j < n; j++) {
        const a = (j * 2 * Math.PI) / n,
          t = 0.5 + 0.5 * Math.sin(a)
        points.push(x, low + (high - low) * t, r * Math.cos(a))
        paint.lerpColors(underside, top, THREE.MathUtils.smoothstep(t, 0.23, 0.72))
        if (mottled)
          paint.multiplyScalar(0.79 + 0.26 * Math.sin(i * 5 + j * 17) + 0.13 * Math.cos(j * 7 + i))
        paint.toArray(colors, colors.length)
        const k = i * n + j,
          next = i * n + ((j + 1) % n)
        if (i) indices.push(k - n, k, next, next, next - n, k - n)
      }
    }
    const mesh = new THREE.BufferGeometry()
    mesh.setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
    mesh.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3))
    mesh.setAttribute("uv", new THREE.BufferAttribute(new Float32Array((points.length / 3) * 2), 2))
    mesh.setIndex(indices)
    mesh.computeVertexNormals()
    parts.push(mesh)
  }
  // A curved shaft expands into a vane, with a narrow, swept trailing tip.
  function feather(
    tint: number,
    x: number,
    y: number,
    z: number,
    length: number,
    width: number,
    angle: number,
  ) {
    const vane = new THREE.SphereGeometry(1, 12, 8)
    const p = vane.getAttribute("position")
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i)
      p.setXYZ(i, u, p.getY(i) * (0.9 + 0.49 * u) - 0.32 * u * u, p.getZ(i) * (0.88 + 0.32 * u))
    }
    vane.computeVertexNormals()
    part(tint, x, y, z, length, width, width * 0.48, angle, vane)
    const rgb = vane.getAttribute("color")
    for (let i = 0; i < p.count; i++) {
      const fade = 0.76 + 0.4 * Math.sin(Math.PI * vane.getAttribute("uv").getY(i))
      rgb.setXYZ(i, rgb.getX(i) * fade, rgb.getY(i) * fade, rgb.getZ(i) * fade)
    }
  }
  const p = new THREE.Vector3(),
    paint = new THREE.Color()
  const tex = new THREE.Vector2()
  // Closed cross sections. t runs along the spine or quill, (c,s) around it.
  function surface(
    rows: number,
    n: number,
    sample: (t: number, c: number, s: number) => void,
    skin = false,
  ) {
    const points: number[] = [],
      colors: number[] = [],
      uv: number[] = [],
      indices: number[] = []
    for (let i = 0; i <= rows; i++) {
      const t = 0.5 - 0.5 * Math.cos((i * Math.PI) / rows)
      for (let j = 0; j < n; j++) {
        const a = (2 * Math.PI * j) / n
        sample(t, Math.cos(a), Math.sin(a))
        p.toArray(points, points.length)
        paint.toArray(colors, colors.length)
        if (skin) uv.push(tex.x, tex.y)
        else uv.push(2 + t, Math.cos(a))
        const k = i * n + j,
          next = i * n + ((j + 1) % n)
        if (i) indices.push(k - n, k, next, next, next - n, k - n)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
    g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3))
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(indices)
    g.computeVertexNormals()
    parts.push(g)
  }

  return { parts, part, joint, profile, feather, surface, p, paint, tex }
}

// A single painted resin figure on the bookcase, in millimetres like the birds.
export function konataFigurine() {
  const { part, joint, surface, p, paint } = animalParts()
  const ink = 0x20182f,
    hair = 0x2f51c1,
    red = 0xd42a43,
    ivory = 0xfffaf3
  const skin = 0xffdcc3,
    gold = 0xffc840
  // Bevelled enamel plinth. The brass lip rises just above the inset top.
  const base = [
    [0, 0, ink],
    [68, 0, ink],
    [72, 2, 0x14215c],
    [72, 6, 0x243275],
    [71, 7, 0x394f9b],
    [71, 7.3, gold],
    [70, 9.8, gold],
    [68, 10.6, 0xffeba7],
    [66, 10.6, gold],
    [65, 9.6, 0xbf842e],
    [64, 9.6, ivory],
    [0, 9.6, ivory],
  ]
  const plinth = new THREE.LatheGeometry(
    base.map(([r, y]) => new THREE.Vector2(r, y)),
    36,
  )
  part(ivory, 0, 0, 0, 1, 1, 1, 0, plinth)
  const enamel = plinth.getAttribute("color")
  for (let i = 0; i < enamel.count; i++) {
    paint.set(base[i % base.length][2])
    enamel.setXYZ(i, paint.r, paint.g, paint.b)
  }

  // School uniform. The lower edge of each pleat opens away from the waist.
  for (const side of [-1, 1]) {
    const x = side * 16
    // Flat sole, contrasting welt, rounded toe box and raised heel counter.
    surface(10, 16, (t, c, s) => {
      const toe = Math.max(0, s)
      const r = Math.min(1, t * 9 + 0.76) * (1 - 0.24 * t ** 3)
      const z = 5 + r * s * 17 - t ** 3 * (6 + 4 * toe)
      p.set(x + side * z * 0.1 + 11 * r * c, 9.6 + t * (16 - 5.5 * toe), z)
      if (t < 0.04) p.y = 9.6
      if (t === 0) p.set(x, 9.6, 0)
      if (t === 1) p.set(x, 24, 0)
      paint.set(t < 0.2 ? 0x271f30 : t < 0.23 ? 0x926050 : 0x513040)
    })
    part(0x321f30, x + 1.1 * side, 22, 9, 9.6, 2.2, 3.7)
    part(ink, x, 39, 0, 1, 1, 1, 0, new THREE.CylinderGeometry(8.6, 7.5, 38, 16))
    part(0x3a304c, x, 56.5, 0, 1, 1, 1, 0, new THREE.CylinderGeometry(9.1, 9, 3.5, 16))
    part(skin, x, 74, 0, 1, 1, 1, 0, new THREE.CylinderGeometry(10, 8.4, 34, 14))
    // A single sleeve from wrist to shoulder, bent at the raised elbow.
    // The two piping edges follow its cross-section all the way around.
    const arm = new THREE.CatmullRomCurve3(
      side < 0
        ? [
            new THREE.Vector3(-47, 142, 46),
            new THREE.Vector3(-44, 126, 38),
            new THREE.Vector3(-37, 116, 20),
            new THREE.Vector3(-31, 130, 5),
            new THREE.Vector3(-23, 145, 0),
          ]
        : [
            new THREE.Vector3(41, 109, 4),
            new THREE.Vector3(33, 127, 2),
            new THREE.Vector3(23, 145, 0),
          ],
    )
    const tangent = new THREE.Vector3(),
      across = new THREE.Vector3(),
      out = new THREE.Vector3()
    const band = side < 0 ? 0.17 : 0.27
    surface(24, 12, (t, c, s) => {
      if (c === 1) {
        arm.getTangent(t, tangent)
        across.set(0, tangent.z, -tangent.y).normalize()
        out.crossVectors(across, tangent)
      }
      const r =
        (t < band ? 11 : 11.8 + 0.7 * Math.cos(t * 12)) *
        Math.min(1, Math.sqrt(6 * (1 - t)), t * 150)
      arm
        .getPoint(t, p)
        .addScaledVector(across, r * c)
        .addScaledVector(out, r * s)
      paint.set(t < band && Math.abs(t / band - 0.4) > 0.11 ? red : ivory)
    })
  }
  // Knuckles fold into the palms; the left index and middle fingers extend.
  part(skin, 42, 104, 5, 7.8, 9.6, 7.6)
  for (let i = -1; i <= 1; i++) part(skin, 42 + 3.4 * i, 100, 9, 2.6, 4.8, 3)
  part(skin, 37, 104, 10, 3.1, 5, 3, 0.5)
  part(skin, -48, 149, 47, 8.4, 11, 6.6)
  part(skin, -54.5, 162, 47, 3.2, 11.4, 3.1, 0.34)
  part(skin, -45, 162, 47, 3.2, 10.5, 3.1, -0.18)
  for (const x of [-53, -49]) part(skin, x, 152, 51.4, 2.8, 4.8, 3, 0.25)
  part(skin, -44, 150, 52, 3.6, 6.2, 3.3, -0.9)
  surface(7, 96, (t, c, s) => {
    const fold = Math.cos(16 * Math.atan2(s, c))
    const r = 25 + (1 - t) ** 1.4 * (18 + 2.6 * fold) - (t === 0 ? 2 : 0)
    p.set(r * c, 80 + 35 * t + (t === 0 ? 1.8 : 0) + 0.55 * fold * (1 - t), 0.86 * r * s)
    paint.set(red).multiplyScalar(t < 0.08 ? 0.6 : 0.87 + 0.23 * fold)
  })
  // A tucked hem and round shoulders under the striped sailor collar.
  const bodice = (t: number) =>
    (25.4 + 3 * t + 1.9 * Math.exp(-((t - 0.1) ** 2) * 180)) * Math.min(1, Math.sqrt(5 * (1 - t)))
  surface(14, 22, (t, c, s) => {
    const r = bodice(t)
    p.set(r * c, 111 + 46 * t, 0.87 * r * s)
    paint.set(ivory).multiplyScalar(t < 0.07 ? 0.81 : 1)
  })
  part(skin, 0, 157, 0, 1, 1, 1, 0, new THREE.CylinderGeometry(12, 12, 14, 16))
  for (const side of [-1, 1]) {
    surface(10, 16, (t, c, s) => {
      const angle = 0.08 + t * 1.04 + 0.32 * c
      const rise = 0.43 + t * 0.51
      const r = bodice(rise) + 0.55 + side * s * 2
      p.set(side * r * Math.sin(angle), 111 + 46 * rise, 0.87 * r * Math.cos(angle))
      paint.set(Math.abs(c + 0.38) < 0.1 ? ivory : red)
    })
    surface(7, 10, (t, c, s) => {
      const w = 6.5 - t * 3.8
      p.set(
        side * (12 - t * 10) + w * c,
        108 + 25 * t + side * 3 * c,
        27.5 + s * 2.4 + 3 * (1 - t) ** 3,
      )
      if (t === 0) p.set(side * 12, 110, 30.5)
      paint.set(gold).multiplyScalar(0.86 + 0.17 * s + 0.09 * c)
    })
  }
  part(gold, 0, 133, 26.5, 6.5, 6, 5)

  // Sweep a tapered section from the tip to the root. The glints follow
  // the curvature of the lock and remain attached when the figure is turned.
  function lock(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    w: number,
    depth: number,
    tint: number,
    bow = 0,
  ) {
    surface(12, 10, (t, c, s) => {
      const width = Math.sin(Math.PI * t ** 1.12) ** 0.76
      p.set(
        x + t * dx + w * c * width + bow * Math.sin(Math.PI * t),
        y + t * dy,
        z + dz * t * t + depth * s * width,
      )
      paint.set(tint).multiplyScalar(0.73 + 0.34 * width + 0.19 * c)
      if (dy < 100 && t > 0.48 && t < 0.65 && s > 0.45) paint.lerp(glint, 0.46)
    })
  }
  const glint = new THREE.Color(0x6999ff)
  // Long hair fans out behind the skirt, with separate tips at the bottom.
  for (let i = -3; i <= 3; i++) {
    const x = i * 23 + 9
    lock(
      x,
      26 + i * i * 2.8 + (i % 2) * 8,
      -39 + i * i * 3.6,
      i * 13 - x,
      207 - i * i * 3.2,
      -3,
      23,
      17,
      i % 2 ? 0x314abb : 0x293ea7,
      -10 + i * 3,
    )
  }
  part(hair, 0, 220, -8, 61, 47, 50)
  part(0x3554c5, 0, 237, 11, 53, 30, 40)
  part(skin, 0, 207, 10, 54, 49, 44, 0, new THREE.SphereGeometry(1, 48, 32))

  // Paint curved bands directly on the face. The upper lid cuts across
  // the iris, and the lashes must still sit flush in profile.
  function stroke(
    color: number,
    x: number,
    y: number,
    radius: number,
    offset: number,
    center: (u: number) => number,
    halfHeight: (u: number) => number,
  ) {
    const band = new THREE.PlaneGeometry(1, 1, 14, 4)
    const points = band.getAttribute("position")
    for (let i = 0; i < points.count; i++) {
      const u = 2 * points.getX(i),
        v = 2 * points.getY(i)
      const a = x + radius * u,
        b = y + center(u) + halfHeight(u) * v
      const z = 10 + 44 * Math.sqrt(1 - (a / 54) ** 2 - ((b - 207) / 49) ** 2)
      points.setXYZ(i, a, b, z + offset)
    }
    band.computeVertexNormals()
    part(color, 0, 0, 0, 1, 1, 1, 0, band)
  }
  const arc = (u: number) => Math.sqrt(Math.max(0, 1 - u * u))
  const flat = () => 0
  for (const side of [-1, 1]) {
    const x = side * 23
    const lid = (u: number) => -1.7 * u * side - 0.65 * u * u
    stroke(
      0x45274f,
      x,
      215,
      13,
      0.25,
      (u) => 1.4 * (1 - u * u) - side * u,
      (u) => arc(u) * 0.88,
    )
    stroke(
      ivory,
      x,
      197,
      15,
      0.3,
      (u) => lid(u) - 3 * arc(u),
      (u) => 10 * arc(u),
    )
    for (const [color, width, height, offset] of [
      [ink, 10.4, 21, 0.55],
      [0x229577, 9, 19, 0.8],
      [0x71dc98, 7.4, 18, 1.05],
      [0x13263a, 6.7, 14, 1.3],
    ]) {
      stroke(
        color,
        x - side,
        205,
        width,
        offset,
        (u) => lid(u) - height * arc(u) * 0.5,
        (u) => height * arc(u) * 0.5,
      )
    }
    stroke(0xfffefa, x - 3.5, 200, 2.8, 1.55, flat, (u) => 3 * arc(u))
    stroke(0xb5fff5, x + 3, 189.5, 1.8, 1.55, flat, (u) => 1.4 * arc(u))
    stroke(
      ink,
      x,
      205,
      17,
      1.8,
      (u) => lid(u) + 1.6 * (u * side) ** 6,
      (u) => 2.35 * arc(u),
    )
    stroke(
      ink,
      x + side * 15.2,
      205,
      4.4,
      1.8,
      (u) => 2.2 * u * side,
      (u) => 1.5 * arc(u),
    )
    stroke(0xffaca0, x + side * 10, 185, 6, 0.35, flat, (u) => 1.8 * arc(u))
  }
  stroke(ink, 34, 189, 1.5, 0.8, flat, (u) => 1.5 * arc(u))
  stroke(
    ink,
    0,
    181,
    10,
    0.65,
    (u) => 1.5 * Math.cos(2 * Math.PI * u),
    (u) => 1.18 * arc(u),
  )

  for (const side of [-1, 1]) {
    lock(side * 65, 72, 8, -side * 14, 163, -13, 14, 22, hair, side * 2)
    lock(side * 53, 131, 32, -side * 5, 113, -19, 12, 13, 0x3e60ce, side * 2)
    lock(side * 42, 153, 40, side * 6, 89, -20, 10, 10, hair, side * 2)
  }
  // The off-centre fringe and hooked cowlick define the silhouette.
  for (const [x, tip, z, root, w] of [
    [-55, 195, 26, -32, 17],
    [-43, 210, 40, -18, 16],
    [-30, 219, 49, -10, 17],
    [-7, 195, 56, 0, 16],
    [6, 210, 54, 9, 13],
    [26, 221, 46, 14, 16],
    [40, 211, 38, 26, 17],
    [54, 190, 26, 35, 15],
  ])
    lock(
      x,
      tip,
      z,
      root - x,
      264 - Math.abs(root) * 0.36 - tip,
      4 - z,
      w,
      15,
      0x345aca,
      x < 0 ? -2 : 3,
    )
  const curl = new THREE.CubicBezierCurve3(
    new THREE.Vector3(-7, 260, 4),
    new THREE.Vector3(-21, 315, 0),
    new THREE.Vector3(37, 303, 8),
    new THREE.Vector3(53, 276, 12),
  )
  const normal = new THREE.Vector3()
  surface(26, 8, (t, c, s) => {
    curl.getPoint(t, p)
    curl.getTangent(t, normal)
    const radius = 3.6 * (1 - t * t)
    p.x += normal.y * c * radius
    p.y -= normal.x * c * radius
    p.z += s * radius * 0.64
    paint.set(hair)
  })
  const figure = joint()
  figure.name = "konata-figurine"
  figure.userData.title = "幸运星 · 泉此方"
  figure.scale.setScalar(0.001)
  figure.position.set(1.285, 1.149, -1.235)
  figure.rotation.y = -0.26
  figure.castShadow = figure.receiveShadow = true
  return figure
}

export function dangoFamily() {
  const { joint, surface, p, paint } = animalParts()
  for (const [x, radius, color] of [
    [-152, 66, 0xff9aaa],
    [0, 86, 0xffdb77],
    [153, 67, 0x98dba7],
  ]) {
    // A weighted bottom spreads onto the sill. The side seams pull the
    // stuffing in a little along the join between front and back panels.
    const breadth = (t: number) => radius * 1.966 * Math.sqrt(t * (1 - t)) * (1.19 - 0.38 * t)
    const height = (t: number) => radius * 1.5 * Math.max(0, t - 0.1)
    const blush = new THREE.Color(0xff8a87)
    surface(24, 40, (t, c, s) => {
      const seam = (1 - Math.abs(s)) ** 17
      const r = breadth(t) * (1 - 0.013 * seam)
      p.set(x + r * c, height(t), r * 0.76 * s)
      const cheek = Math.exp(-58 * ((Math.abs(c) - 0.39) ** 2 + (t - 0.42) ** 2))
      paint
        .set(color)
        .lerp(blush, s > 0 ? 0.42 * cheek : 0)
        .multiplyScalar(
          (0.56 + 0.5 * THREE.MathUtils.smoothstep(t, 0.07, 0.58)) * (1 - 0.18 * seam),
        )
    })
    // Raised embroidery follows the same curved cloth at both ends of
    // each stroke. Sink its reverse side into the stuffing.
    for (const side of [-1, 1])
      surface(12, 8, (u, c, s) => {
        const t = 0.38 + 0.3 * u
        const width = (4 * u * (1 - u)) ** 0.25
        const dx = radius * (side * 0.18 + 0.043 * c * width)
        const z = 0.76 * Math.sqrt(breadth(t) ** 2 - dx * dx)
        p.set(x + dx, height(t), z + 1.55 * s * width - 0.28)
        paint.set(0x412d39).multiplyScalar(0.78 + 0.31 * s + 0.22 * u)
      })
  }
  const plush = joint()
  plush.name = "dango-family"
  plush.userData.title = "CLANNAD · 团子大家族"
  plush.scale.setScalar(0.001)
  plush.position.set(-1.326, 1.2795, -1.538)
  plush.castShadow = plush.receiveShadow = true
  return plush
}

function contactShade() {
  const shade = new THREE.Mesh(
    new THREE.PlaneGeometry(186, 100),
    new THREE.ShaderMaterial({
      uniforms: { opacity: { value: 0.56 } },
      vertexShader: `varying vec2 vUv;
        void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec2 vUv;
        uniform float opacity;
        void main(){ vec2 p=vUv-.5; gl_FragColor=vec4(.09,.05,.025,opacity*exp(-19.*dot(p,p))); }`,
      transparent: true,
      depthWrite: false,
    }),
  )
  shade.rotation.x = -Math.PI / 2
  shade.position.y = 0.8
  return shade
}

export function xuanling() {
  const { parts, part, joint, profile, surface, p, paint, tex } = animalParts()
  const bird = new THREE.Group()
  const step = THREE.MathUtils.smoothstep
  const ink = new THREE.Color(0x18203f)
  const blue = new THREE.Color(0x2355be)
  const sky = new THREE.Color(0x73cdf5)
  const pearl = new THREE.Color(0xfff9f4)
  const violet = new THREE.Color(0xa48cce)
  // One contour from the belly to the crown. Each station is
  // [height, front, back, half breadth], in millimetres.
  const stations = [
    [19, 5.5, 5.5, 0],
    [21, 25, -16, 18],
    [30, 46, -42, 36],
    [45, 63, -68, 48],
    [61, 76, -84, 54],
    [76, 80, -74, 56],
    [93, 77, -53, 52],
    [108, 72, -34, 45],
    [119, 72, -27, 41],
    [128, 77, -24, 40],
    [137, 72, -21, 37],
    [147, 61, -16, 31],
    [154, 47, -10, 22],
    [157, 34, -1, 12],
    [158, 16, 16, 0],
  ]
  const section = new THREE.CubicInterpolant(
    new Float32Array(stations.map((row) => row[0])),
    new Float32Array(stations.flatMap((row) => row.slice(1))),
    3,
  )
  function breast(y: number, c: number, s: number) {
    tex.set(4 + Math.acos(c) / Math.PI, y)
    const [front, back, r] = section.evaluate(y)
    const x = back + (front - back) * (0.5 + 0.5 * c)
    const down = 1 - step(y, 76, 112)
    const strand =
      Math.sin(c * 53 + s * 21 + y * 0.07) + 0.55 * Math.cos(71 * s + c * 49 - y * 0.14)
    const edge = 1 + down * strand * 0.009
    p.set(x * edge, y, r * s * edge)
    const h =
      y +
      strand * (1.6 + 2.2 * down) +
      6 * (1 - c) +
      7 * Math.sin(c * 11 + s * 32 + y * 0.05) * step(y, 61, 87) * (1 - step(y, 85, 111))
    paint
      .copy(pearl)
      .lerp(violet, 0.48 * (1 - step(h, 25, 52)))
      .lerp(sky, step(h, 63, 92))
      .lerp(blue, step(h, 83, 105))
      .lerp(ink, step(h, 99, 122))
      .lerp(ink, 1 - step(x + 0.33 * (100 - y), -37, 14))
    paint.lerp(blue, 0.16 * step(y, 134, 158)).multiplyScalar(1 + 0.04 * strand)
  }
  surface(56, 64, (t, c, s) => breast(19 + 139 * t, c, s), true)
  // Small tufts turn outwards along the bib and break the silhouette.
  for (let i = 0; i < 116; i++) {
    const start = 49 + 58 * ((0.618034 * i) % 1)
    const angle = 1.37 * Math.sin(i * 1.86 + Math.cos(i))
    const length = 11 + 5 * Math.sin(i * 7.1) ** 2
    surface(
      5,
      6,
      (t, c, s) => {
        const width = Math.sin(Math.PI * t)
        const a = angle * (1 + 0.09 * t) + 0.031 * width * c
        const y = start - t * length
        const x = Math.cos(a),
          z = Math.sin(a)
        breast(y, x, z)
        const sweep = 3.85 * t + width * (0.56 * s + 0.75) - 2.9
        p.x += x * sweep
        p.z += z * sweep
        paint.multiplyScalar(0.91 + 0.085 * t + 0.06 * Math.cos(i * 52))
      },
      true,
    )
  }
  const body = joint()
  body.name = "xuanling-breast"
  body.material.roughness = 0.78
  // A swept, cambered blade. Its two faces meet along the edges, with a
  // raised rachis and a different colour at the exposed end of each vane.
  function vane(
    side: number,
    path: number[][],
    width: number,
    root: number,
    tip: number,
    depth = 0.24,
    twist = 0,
    silver = false,
  ) {
    const line = new THREE.CatmullRomCurve3(
      path.map(([x, y, z]) => new THREE.Vector3(x, y, side * z)),
    )
    const a = new THREE.Color(root),
      b = new THREE.Color(tip)
    const center = new THREE.Vector3(),
      tangent = new THREE.Vector3()
    const across = new THREE.Vector3(),
      out = new THREE.Vector3()
    const streamer = path.length > 3
    surface(streamer ? 32 : 12, 16, (t, c, s) => {
      if (c === 1) {
        line.getPoint(t, center)
        line.getTangent(t, tangent)
        across
          .set(tangent.y, -tangent.x, 0)
          .normalize()
          .applyAxisAngle(tangent, side * twist * (t - 0.28))
        out.crossVectors(across, tangent)
      }
      const w = width * Math.sin(Math.PI * t ** (streamer ? 1.05 : 1.1)) ** (streamer ? 0.65 : 0.68)
      const shaft = (1 - Math.abs(c)) ** 8
      p.copy(center)
        .addScaledVector(across, w * c)
        .addScaledVector(out, w * (depth * s + side * (0.14 * (1 - c * c) + 0.035 * shaft)))
      paint
        .lerpColors(a, b, step(t + 0.09 * c, 0.22, 0.96))
        .multiplyScalar(
          (0.62 + 0.38 * step(t, 0, 0.53)) * (1 - 0.61 * c * c + 0.18 * shaft + 0.1 * c),
        )
      if (streamer)
        paint
          .lerp(sky, 0.58 * step(t, 0.36, 0.74) * (1 - step(t, 0.71, 0.97)))
          .multiplyScalar(1 + 0.46 * t)
      // Put the pale wing bar on the actual coverts so that it cannot
      // emerge from under the shoulder as a detached, pointed sliver.
      if (silver) paint.lerp(pearl, 0.74 * step(t - 0.08 * c, 0.73, 0.97))
    })
  }

  for (const side of [-1, 1]) {
    // The remiges fan out from a common wrist. Shorter, rounder coverts
    // overlap their roots and curve around the rib cage.
    vane(
      side,
      [
        [24, 103, 30],
        [-26, 83, 31],
        [-99, 53, 21],
      ],
      28,
      0x18244d,
      0x101a38,
      0.43,
    )
    for (let i = 0; i < 6; i++) {
      vane(
        side,
        [
          [9, 96 - i * 5, 34],
          [-56, 94 - i * 8, 47 - i * 0.4],
          [-121 + i * 6, 54 - i * 2, 18 + i * 4],
        ],
        10,
        0x183357,
        i < 2 ? 0x258cae : i < 4 ? 0x304f9e : 0x464383,
        0.29,
      )
    }
    for (let i = 0; i < 5; i++) {
      vane(
        side,
        [
          [19, 103 - i * 5, 34],
          [-34, 103 - i * 8, 54 + i * 1.1],
          [-94 + i * 8, 66 - i * 4, 38 + i * 4],
        ],
        10.6,
        0x1d2f58,
        [0x437caf, 0x327db2, 0x3865b1, 0x6356b0, 0x915fc4][i],
        0.32,
      )
    }
    vane(
      side,
      [
        [18, 98, 39],
        [-4, 95, 51],
        [-47, 65, 55],
      ],
      17,
      0x1a2750,
      0x263d7d,
      0.36,
    )
    for (let i = 0; i < 4; i++) {
      vane(
        side,
        [
          [34, 96 - i * 3, 33],
          [-2, 108 - i * 6, 55 + i * 2],
          [-56 + i * 10, 85 - i * 10, 54 + i * 3],
        ],
        9.6,
        0x29325e,
        [0x506eaf, 0x314991, 0x4158ac, 0x525abc][i],
        0.4,
        0,
        i < 3,
      )
    }
    const wing = joint()
    wing.name = side > 0 ? "wing-left" : "wing-right"
    wing.position.set(9, 99, side * 43)
    wing.geometry.translate(-9, -99, -side * 43)
    body.add(wing)
  }

  for (const side of [-1, 1]) {
    vane(
      side,
      [
        [5, 5, 0],
        [-48, -6, 10],
        [-102, 0, 21],
      ],
      10,
      0x182743,
      0x273c84,
      0.4,
      1,
    )
    vane(
      side,
      [
        [0, 0, 5],
        [-47, -2, 12],
        [-89, 4, 18],
      ],
      8,
      0x213165,
      0x244fa0,
      0.33,
      0.63,
    )
    const upper = side > 0
    vane(
      side,
      [
        [0, 2, 3],
        [-54, -2, 10],
        [-111, upper ? 22 : 8, 19],
        [-165, upper ? 31 : 23, 19],
        [-201, upper ? 62 : 17, 19],
      ],
      upper ? 11.9 : 9.3,
      0x18378f,
      upper ? 0xf8feff : 0x9e82e9,
      0.14,
      upper ? 0.84 : -0.72,
    )
  }
  const tail = joint()
  tail.name = "xuanling-tail"
  tail.position.set(-52, 59, 0)
  body.add(tail)

  // Head accessories share the same pivot as the flexible neck.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++)
      vane(
        side,
        [
          [13, 28 - i * 3, 9 + i * 4],
          [-28, 28 - i * 6, 15 + i * 4],
          [-66 + i * 3, 45 - i * 11, 8 + i * 4],
        ],
        5.2,
        0x182242,
        [0x748cff, 0x5378df, 0x749fea, 0x5959af][i],
        0.28,
        0.64,
      )
    vane(
      side,
      [
        [26, -2, 30],
        [9, -8, 42],
        [-16, -1, 40],
      ],
      2.28,
      0xb7e5ff,
      0xfbfbff,
      0.47,
    )
    vane(
      side,
      [
        [22, 15, 31],
        [-3, 19, 35],
        [-29, 18, 30],
      ],
      1.25,
      0x1a2646,
      0x485891,
      0.45,
    )
  }
  profile(
    [
      [39, 5, 14, 6],
      [45, 5, 16, 10],
      [50, 5, 15, 9],
      [57, 5, 12, 6],
      [73, 4, 4.4, 0.3],
    ],
    0x586480,
    0x171b30,
  )
  profile(
    [
      [41, 1, 6, 8],
      [50, 1.8, 6, 9],
      [57, 3, 6, 5],
      [71, 3.9, 4.6, 0.2],
    ],
    0x10152b,
    0x363c58,
  )
  for (const side of [-1, 1]) part(0x101526, 49, 11.6, 8.6 * side, 2.5, 1, 1, -0.18)
  const head = joint()
  head.name = "xuanling-head"
  head.position.set(29, 123, 0)
  body.add(head)
  for (const side of [-1, 1]) {
    const start = parts.length
    function iris(tint: number, x: number, y: number, z: number, r: number, h: number, d: number) {
      part(
        tint,
        x,
        y,
        z * side,
        r,
        h,
        d,
        0,
        new THREE.SphereGeometry(1, r > 4 ? 28 : 12, r > 4 ? 16 : 8),
      )
    }
    iris(0x11152d, 0, 0, 0, 12, 11.9, 3)
    iris(0x536b93, 0, -0.6, 1, 10.2, 10.7, 3.2)
    iris(0x122143, 0, 0.2, 1.6, 9.8, 9.8, 3.8)
    iris(0x2f629f, 0, -1.6, 2.5, 8.9, 7.5, 3.2)
    iris(0x05091d, 0, 0.2, 3.6, 8.18, 8.1, 3)
    iris(0xffffff, 3.2, 3.6, 6.1, 2.4, 2.4, 0.86)
    iris(0xb9e7ff, -0.7, 5.5, 5.9, 1, 0.8, 0.45)
    iris(0x9ae6ff, -3.3, -5.5, 5.3, 1.65, 1.1, 0.76)
    for (const g of parts.slice(start))
      g.rotateY(side * 0.45)
        .scale(0.84, 0.82, 0.83)
        .translate(16, 0, side * 35.4)
  }
  const eyes = joint()
  eyes.name = "blinking-eyes"
  eyes.position.y = 6
  head.add(eyes)

  // Three forward toes and an opposing hallux. The tarsus compresses
  // independently of the feet, so the tips stay on the sill at rest.
  for (const side of [-1, 1]) {
    const z = side * 16
    part(0x474058, 3, 23, z, 3.4, 21, 3.1, -0.38)
    part(0x4f465b, -4, 5, z, 4, 4, 3.3)
    for (let i = 0; i < 5; i++) part(0x655267, -2 + i * 1.6, 9 + i * 4, z, 3.3, 1.4, 3.2, -0.4)
    for (const toe of [-1, 0, 1, 2]) {
      const x = toe === 2 ? -24 : 26 - 5 * Math.abs(toe)
      const dz = side * (toe === 2 ? 2 : toe * 9)
      const length = Math.hypot(x + 4, dz)
      const dx = (x + 4) / length,
        spread = dz / length
      // Each toe follows its own axis. The soft pads reach y=0 and
      // the hard claw narrows to a point as it curls back to the sill.
      tex.set(0, 0)
      surface(
        12,
        8,
        (t, c, s) => {
          const pad = Math.sin(2 * Math.PI * t) ** 2
          const r = (1.8 - 0.5 * t + 0.35 * pad) * Math.min(1, (1 - t) * 15)
          const h = Math.max(0, 1.7 * (1 - t) ** 5 + 0.1 - 0.2 * pad + 0.9 * t ** 8)
          p.set(-4 + t * (x + 4) - spread * r * c, h + r * (1 + s), z + t * dz + dx * r * c)
          paint.set(0x625068).multiplyScalar(0.79 + 0.16 * s + 0.2 * pad)
        },
        true,
      )
      surface(
        6,
        6,
        (t, c, s) => {
          const r = 1.08 * (1 - t ** 1.5)
          const along = 8 * t - 2
          p.set(
            x + dx * along - spread * r * c,
            (1 - t) * (2 + 6 * t) + s * r,
            z + dz + spread * along + dx * r * c,
          )
          paint.set(0x231f35).multiplyScalar(1 + 0.6 * s)
        },
        true,
      )
    }
  }
  const feet = joint()
  feet.name = "xuanling-feet"
  const hop = new THREE.Group()
  hop.name = "xuanling-hop"
  hop.add(body, feet)
  const shade = contactShade()
  shade.name = "perch-shadow"
  bird.add(hop, shade)
  bird.scale.setScalar(0.001)
  return bird
}

// Each time slot owns one event, with enough resting time on both sides.
// R2 selects the parameters, never the frame number. The two adjacent slots
// share the very same landing mark, even after seeking backwards.
function encounter(t: number, span: number, seed: number) {
  const i = Math.floor(t / span)
  const { u, v } = spectralParameterAt(13 * i + seed)
  const offset = 0.5 + 0.5 * Math.sin(2 * Math.PI * u + 3 * Math.cos(2 * Math.PI * v))
  return { i, elapsed: t - span * i, u, v, offset }
}

export function perchMotion(bird: THREE.Group, index = 0) {
  const hop = bird.getObjectByName("xuanling-hop")!
  const feet = bird.getObjectByName("xuanling-feet")!
  const shade = bird.getObjectByName("perch-shadow") as THREE.Mesh<
    THREE.PlaneGeometry,
    THREE.ShaderMaterial
  >
  const body = bird.getObjectByName("xuanling-breast") as THREE.Mesh<
    THREE.BufferGeometry,
    THREE.MeshStandardMaterial
  >
  const head = bird.getObjectByName("xuanling-head")!
  const eyes = head.getObjectByName("blinking-eyes")!
  const tail = bird.getObjectByName("xuanling-tail")!
  const left = bird.getObjectByName("wing-left")!,
    right = bird.getObjectByName("wing-right")!
  // The two birds share geometry. Give each its own neck transform, while
  // keeping a single shader program for feathers, beak, feet and eyes.
  shade.material = shade.material.clone()
  const original = body.material
  const material = original.clone()
  bird.traverse((mesh) => {
    if (mesh instanceof THREE.Mesh && mesh.material === original) mesh.material = material
  })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.headFrame = { value: head.matrix }
    shader.vertexShader =
      `uniform mat4 headFrame;
      varying vec2 plume;
      ` +
      shader.vertexShader
        .replace(
          "#include <beginnormal_vertex>",
          `
      #include <beginnormal_vertex>
      float neck=uv.x>3.5 ? smoothstep(86.,121.,position.y) : 0.;
      objectNormal=mix(objectNormal,mat3(headFrame)*objectNormal,neck);`,
        )
        .replace(
          "#include <begin_vertex>",
          `
      #include <begin_vertex>
      transformed=mix(position,(headFrame*vec4(position-vec3(29.,123.,0.),1.)).xyz,neck);
      plume=uv;`,
        )
    shader.fragmentShader =
      `varying vec2 plume;
      // Fine filaments fade out before they fall below one screen pixel.
      float fibre(float x){
        return sin(x)*(1.-smoothstep(1.,4.,fwidth(x)));
      }
      ` +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
      #include <color_fragment>
      if(plume.x>3.5){
        float y=plume.y;
        float a=(plume.x-4.)*3.14159;
        float flow=a*51.+(y-86.)*.26-6.*sin(.043*y+a);
        float w=flow+.78*sin(flow*.43+y*.113)+.32*cos(flow*.75-y*.11);
        float nap=.31*fibre(w*2.4+y*.26)+.65*fibre(w*5.21-y*.04)+.39*fibre(w*10.68);
        float barb=.5+.5*sin(w*1.24+y*.45+sin(flow*.6-y*.1));
        float tuft=(.3+.7*barb)*nap;
        diffuseColor.rgb*=1.+.105*tuft;
        diffuseColor.rgb+=vec3(.01,.02,.04)*max(0.,tuft);
      }else if(plume.x>1.5){
        float u=plume.x-2.,v=plume.y;
        float stripes=1.1*u-.18*abs(v)-.095*v*v;
        float ridge=1.-smoothstep(.015,.045+fwidth(v),abs(v));
        diffuseColor.rgb*=.92+.15*v+.075*fibre(175.*stripes)+.055*fibre(346.*stripes);
        diffuseColor.rgb+=vec3(.068,.11,.16)*ridge*(1.-u)*smoothstep(0.,.2,u);
      }
      `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
      float rim=1.-abs(dot(normal,normalize(vViewPosition)));
      // Two soft-edged cel bands and a cool edge light, keeping the eye glints.
      float sun=dot(normal,vec3(-.56,.77,.31));
      float lit=smoothstep(-.14,-.055,sun);
      float tip=smoothstep(.68,.76,sun);
      vec3 shade=mix(vec3(.48,.55,.78),vec3(1.12,1.11,1.18),lit)+.27*tip;
      outgoingLight=.48*outgoingLight+diffuseColor.rgb*shade;
      outgoingLight+=vec3(.065,.16,.29)*smoothstep(.59,.88,rim)*(.4+.6*lit);
      #include <opaque_fragment>`,
        )
  }
  const up = new THREE.Vector3(),
    inverse = new THREE.Quaternion()
  return (t: number, gaze?: THREE.Vector2, greeting = Infinity) => {
    const { i, elapsed, u, v, offset } = encounter(t, 6.8, 17 + index)
    const mark = (n: number) => {
      if (!index && n >= 0 && n <= 2) return n === 1 ? 96 : 0
      const r = spectralParameterAt(11 * n + index).u
      return n % 2 ? 61 + 35 * r : 32 * r
    }
    const first = !index && (i === 0 || i === 1)
    const start = first ? 3.4 - 0.78 * i : 1.18 + 4.1 * offset
    const duration = first ? 0.18 : 0.124 + 0.064 * u
    const dt = elapsed - start
    const f = THREE.MathUtils.clamp(dt / duration, 0, 1)
    // A tap adds a vertical bounce without changing the scheduled landing mark.
    const jump = THREE.MathUtils.clamp((greeting - 0.11) / 0.22, 0, 1)
    const bounce = 4 * jump * (1 - jump)
    const flight = 4 * f * (1 - f)
    const air = Math.max(flight, bounce)
    const height = (gravity / 8) * Math.max(duration ** 2 * flight, 0.22 ** 2 * bounce)
    // Impulse at takeoff, free flight y = g τ (T - τ) / 2, then absorption.
    const d = Math.max(-dt, dt - duration)
    const tuckTime = Math.abs(greeting - 0.22) - 0.11
    const crouch = Math.max(
      d > 0 && d < 0.2 ? Math.sin((Math.PI * d) / 0.2) ** 2 : 0,
      tuckTime > 0 && tuckTime < 0.11 ? Math.sin((Math.PI * tuckTime) / 0.11) ** 2 : 0,
    )
    // The sill slopes, and the narrow layout scales the model. Gravity
    // stays vertical in world metres in either case.
    up.set(0, 1, 0).applyQuaternion(inverse.copy(bird.quaternion).invert())
    shade.position.x = THREE.MathUtils.lerp(mark(i), mark(i + 1), f)
    hop.position.set(shade.position.x, 0, 0).addScaledVector(up, height / bird.scale.y)
    shade.scale.set(1 + 0.21 * air, 1 + 0.21 * air, 1)
    shade.material.uniforms.opacity.value = 0.56 / (1 + 1.7 * air)
    const look = sampleSpectralFamily(spectralParameterAt(7 + index), 1.47 * t)
    const breath = Math.sin(5.2 * t + 0.65 * look.y)
    const dip = (s: number) => Math.max(0, Math.sin(1.46 * s + 2.4 * look.x)) ** 16
    const tuck = 7 * crouch + 4 * air
    feet.scale.y = 1 - tuck / 36
    body.position.y = 1.15 * breath - tuck
    head.rotation.y = 0.37 * Math.tanh(4 * look.y + look.x) + 0.07
    head.rotation.z = 0.037 - 0.37 * dip(t) + 0.024 * breath
    head.rotation.x = 0.16 * look.x
    head.position.y = 123 - 3 * dip(t)
    if (gaze) {
      // The bill points along local +X. Turn toward the visitor and tilt
      // toward the pointer, blending back into foraging as it moves away.
      const x = gaze.x - hop.position.x - head.position.x
      const y = gaze.y - hop.position.y - head.position.y
      const attention = 1 - THREE.MathUtils.smoothstep(Math.hypot(x, y), 115, 460)
      head.rotation.y = THREE.MathUtils.lerp(
        head.rotation.y,
        0.79 - 0.37 * Math.tanh(x / 145),
        attention,
      )
      head.rotation.z = THREE.MathUtils.lerp(head.rotation.z, 0.35 * Math.tanh(y / 95), attention)
      head.rotation.x += 0.22 * attention * Math.tanh(x / 80)
    }
    const blink = Math.sin(0.84 * t + 0.43 * look.y - 0.88)
    eyes.scale.y = 1 - 0.97 * Math.exp(-((blink * 19) ** 2))
    tail.rotation.z =
      0.075 - 0.29 * dip(t - 0.12) + 0.043 * Math.sin(3.51 * t) + 0.17 * air - 0.14 * crouch
    tail.rotation.y = -0.16 * head.rotation.y
    left.rotation.x =
      0.026 * breath -
      (0.26 + 0.17 * v) * air -
      0.15 * THREE.MathUtils.smoothstep(look.x, 0.32, 0.67)
    right.rotation.x = -left.rotation.x
    left.rotation.z = right.rotation.z = -0.03 * breath + 0.06 * dip(t - 0.1) - 0.12 * air
    if (greeting < 1) {
      const flutter = greeting < 0.48 ? Math.sin((Math.PI * greeting) / 0.24) ** 2 : 0
      left.rotation.x -= 0.72 * flutter
      right.rotation.x = -left.rotation.x
      left.rotation.z -= 0.48 * flutter
      right.rotation.z = left.rotation.z
      head.rotation.z += 0.22 * bounce - 0.39 * Math.exp(-(((greeting - 0.54) / 0.1) ** 2))
      tail.rotation.z -= 0.18 * flutter
    }
    head.updateMatrix()
    return crouch > 0 || air > 0
  }
}

export function redSquirrel() {
  const { part, joint, surface, p, paint, tex, parts } = animalParts()
  const animal = new THREE.Group()
  animal.name = "sill-squirrel"
  animal.scale.setScalar(0.001)
  const step = THREE.MathUtils.smoothstep
  const chestnut = new THREE.Color(0x713827),
    copper = new THREE.Color(0xc16a36),
    honey = new THREE.Color(0xe6a262),
    ivory = new THREE.Color(0xffedcd)
  // Stations from the pelvis up to the nape, then the jaw up to the brow.
  // Between the shoulders and the haunches the flanks narrow independently.
  function coat(stations: number[][], face = false) {
    const curve = new THREE.CubicInterpolant(
      new Float32Array(stations.map((r) => r[0])),
      new Float32Array(stations.flatMap((r) => r.slice(1))),
      3,
    )
    surface(
      42,
      56,
      (t, c, s) => {
        const y = THREE.MathUtils.lerp(stations[0][0], stations[stations.length - 1][0], t)
        const [front, back, r] = curve.evaluate(y)
        const cheek = face ? Math.exp(-(((y + 8) / 14) ** 2)) : 0
        const muzzle = cheek * c ** 6 * step(c, 0, 1)
        const x = back + (front - back) * (0.5 + 0.5 * c) + 10 * muzzle
        p.set(x, y, r * s * (1 + 0.23 * cheek * c))
        const a = Math.acos(c)
        const grain = 0.019 * Math.sin(21 * a + 0.12 * y) + 0.016 * Math.cos(36 * a - y * 0.23)
        paint.lerpColors(chestnut, copper, step(c, -0.91, 0.54))
        if (face) {
          const eye = ((x - 24) / 18) ** 2 + ((y - 10) / 15) ** 2
          paint
            .lerp(honey, 0.53 * cheek + 0.34 * step(y, 9, 40))
            .lerp(ivory, 1 - step(y - 9 * c + grain * 78, -22, -12))
            .lerp(ivory, 0.87 * (1 - step(eye, 0.33, 1.1)))
            .lerp(chestnut, 1 - step(eye, 0.42, 0.61))
        } else {
          paint
            .lerp(honey, 0.46 * step(c, -0.17, 0.6))
            .lerp(ivory, step(c + grain - 0.08 * Math.sin(0.048 * y), 0.55, 0.68))
            .multiplyScalar(0.57 + 0.43 * step(y, 12, 66) - 0.26 * step(y, 112, 137))
        }
        tex.set(2 + a / Math.PI, face ? y + 0.62 * x : y - 0.27 * x)
      },
      true,
    )
  }
  coat([
    [7, -24, -24, 0],
    [13, 7, -55, 30],
    [34, 30, -68, 45],
    [56, 38, -69, 48],
    [86, 45, -54, 42],
    [113, 46, -31, 36],
    [136, 43, -13, 29],
    [155, 27, 4, 14],
    [158, 17, 17, 0],
  ])
  // Bent tapered limbs and digits. Rows give the centres and radius of
  // transverse sections. The moving frame follows the tendon around the nut.
  const axis = new THREE.Vector3(),
    lateral = new THREE.Vector3(),
    radial = new THREE.Vector3()
  function limb(rows: number[][], root: number, tip: number, n = 8) {
    const line = new THREE.CatmullRomCurve3(rows.map(([x, y, z]) => new THREE.Vector3(x, y, z)))
    const base = new THREE.Color(root),
      end = new THREE.Color(tip)
    const tangent = line.getTangent(0.5)
    const reference =
      Math.abs(tangent.z) > Math.abs(tangent.x)
        ? new THREE.Vector3(1, 0, 0)
        : new THREE.Vector3(0, 0, -1)
    const thickness = new THREE.CubicInterpolant(
      new Float32Array(rows.map((_, i) => i)),
      new Float32Array(rows.map((r) => r[3])),
      1,
    )
    surface(
      (rows.length - 1) * (n > 10 || n === 4 ? 6 : 2),
      n,
      (t, c, s) => {
        const radius = Math.max(0, thickness.evaluate(t * (rows.length - 1))[0])
        line.getPoint(t, p)
        line.getTangent(t, axis)
        lateral.crossVectors(axis, reference).normalize()
        radial.crossVectors(lateral, axis)
        p.addScaledVector(lateral, radius * c).addScaledVector(radial, radius * s)
        paint.lerpColors(base, end, t)
        tex.set(2 + Math.acos(c) / Math.PI, t * 50)
      },
      true,
    )
  }
  for (const side of [-1, 1]) {
    // Hock, long metatarsals and four load-bearing toes.
    surface(
      22,
      28,
      (t, c, s) => {
        const a = 2 * t - 1,
          r = Math.sqrt(1 - a * a)
        const x = 42 * r * c,
          y = 34 * a
        p.set(-15 + 0.92 * x - 0.56 * y, 44 + 0.56 * x + 0.92 * y, side * 28 + 29 * r * s)
        paint.lerpColors(chestnut, copper, 0.5 + 0.35 * a + 0.18 * c)
        tex.set(2 + Math.acos(c) / Math.PI, y - 0.4 * x)
      },
      true,
    )
    limb(
      [
        [-41, 20, side * 33, 0],
        [-27, 14, side * 34, 13],
        [10, 10, side * 35, 10],
        [35, 7, side * 35, 7],
        [42, 6, side * 35, 0],
      ],
      0x7f3f29,
      0xc37a49,
      14,
    )
    for (let i = 0; i < 4; i++) {
      const z = side * (26 + 6 * i),
        x = 53 - 2 * (i - 1.4) ** 2
      limb(
        [
          [25, 7, side * 35, 3],
          [38, 6, z, 4.2],
          [x - 3, 4, z, 3],
          [x, 3, z, 1.7],
          [x + 4, 0.5, z, 0],
        ],
        0xad6336,
        0x47251a,
      )
    }
  }
  const body = joint()
  body.name = "squirrel-coat"
  // The paws and the acorn pivot together about the shoulders.
  for (const s of [-1, 1]) {
    limb(
      [
        [-4, 113, 21 * s, 0],
        [11, 107, 27 * s, 16],
        [32, 91, 34 * s, 13],
        [44, 89, 32 * s, 10],
        [54, 94, 26 * s, 8],
        [68, 100, 17 * s, 7],
        [75, 103, 16 * s, 0],
      ],
      0xbd6431,
      0x76331f,
      16,
    )
    for (let i = 0; i < 4; i++) {
      const y = 94 + 4 * i
      limb(
        [
          [62, y - 1, 19 * s, 2],
          [71, y, 17 * s, 2.5],
          [79, y + 2, 13 * s, 2],
          [84, y + 2, 9 * s, 1],
          [85, y, 7 * s, 0],
        ],
        0xa85630,
        0x4e271f,
      )
    }
  }
  const bark = new THREE.Color(0x593726),
    shell = new THREE.Color(0xb87938)
  surface(
    20,
    40,
    (t, c, s) => {
      const a = Math.acos(c)
      const w = 16 * Math.sin(Math.PI * t) ** 0.63 * (0.69 + 0.56 * t)
      p.set(72 + w * c, 83 + 39 * t, w * s)
      paint.lerpColors(bark, shell, t).multiplyScalar(1 + 0.1 * Math.cos(a * 15) + 0.08 * s)
      tex.set(0, 0)
    },
    true,
  )
  surface(
    14,
    48,
    (t, c, s) => {
      const scale =
        Math.sin(21 * Math.acos(c) + Math.floor(t * 5) * 3.14) * Math.sin(5 * Math.PI * t) ** 2
      const w = (17 + 0.78 * scale) * Math.sin(Math.PI * t) ** 0.47
      p.set(72 + w * c, 108 + 16 * t, w * s)
      paint.copy(bark).lerp(honey, 0.28 + 0.19 * scale)
      tex.set(0, 0)
    },
    true,
  )
  limb(
    [
      [72, 121, 0, 2.6],
      [73, 125, 0, 2],
      [78, 128, 0, 1],
      [80, 127, 0, 0],
    ],
    0x74432a,
    0x60301c,
  )
  const paws = joint()
  paws.geometry.translate(-12, -108, 0)
  paws.position.set(12, 108, 0)
  paws.name = "squirrel-paws"

  coat(
    [
      [-28, 14, 14, 0],
      [-24, 35, -10, 21],
      [-17, 48, -26, 32],
      [-7, 52, -34, 37],
      [7, 48, -36, 36],
      [21, 40, -33, 32],
      [33, 28, -25, 24],
      [40, 12, -12, 12],
      [42, 1, 1, 0],
    ],
    true,
  )
  part(0x37201e, 61, -5, 0, 4.6, 3.9, 6.1, 0, new THREE.SphereGeometry(1, 20, 12))
  for (const side of [-1, 1]) {
    part(0x1c1110, 64.3, -4.8, side * 2.5, 1.4, 1.2, 1.45)
    limb(
      [
        [63, -7, 0, 0.56],
        [60, -12, 0, 0.58],
        [56, -15, side * 6, 0.59],
        [50, -15, side * 14, 0],
      ],
      0x36201e,
      0x6e3622,
      5,
    )
    for (let i = 0; i < 6; i++) {
      const y = -6 - i * 1.28
      limb(
        [
          [53 - i, y, side * 12, 0.32],
          [61 - i * 1.8, y + 4 - i * 0.83, side * 30, 0.23],
          [60 - i * 4, y + 7 - 2 * i, side * 49, 0.135],
          [50 - 6 * i, y + 12 - 5 * i, side * (61 + i), 0],
        ],
        0x583326,
        0xd8a465,
        4,
      )
    }
  }
  const head = joint()
  head.name = "squirrel-head"
  head.position.set(27, 154, 0)
  for (const side of [-1, 1]) {
    // The cornea faces partly forwards. A fine dark lid surrounds the iris.
    function lens(tint: number, x: number, y: number, z: number, w: number, h: number, d: number) {
      part(
        tint,
        x - 0.91,
        y,
        (z - 1.6) * side,
        1,
        1,
        1,
        0,
        new THREE.SphereGeometry(1, 24, 16).scale(w, h, d).rotateY(0.54 * side),
      )
    }
    lens(0x522b20, 24, 0, 30.2, 11.9, 11, 5.2)
    lens(0xa6652c, 24.7, -0.6, 31.6, 10.35, 9.6, 5.3)
    lens(0x160f13, 25.6, 0.4, 32.5, 9.35, 9.3, 5)
    lens(0xfff7e6, 30, 3.7, 35.1, 2.23, 2.06, 0.66)
    lens(0xc3dbe2, 24.6, -2, 37, 0.97, 0.84, 0.6)
  }
  const eyes = joint()
  eyes.name = "squirrel-eyes"
  eyes.position.y = 10
  eyes.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.23 })
  head.add(eyes)
  const ears = [-1, 1].map((side) => {
    // A cupped pinna with a folded, pale rim and a swept brush of dark hair.
    const rose = new THREE.Color(0xe49a78)
    surface(
      23,
      32,
      (t, c, s) => {
        const w = Math.sin(Math.PI * t) ** 0.61 * (18 - 6 * t)
        const edge = step(Math.abs(s), 0.69, 0.95)
        const front = w * c * (0.33 + 0.36 * edge) - 4 * c * c * step(c, 0, 1)
        p.set(-12 * t + front - 0.49 * s * w * side, 44 * t, side * (6 * t + 0.54 * front) + w * s)
        paint
          .lerpColors(chestnut, copper, 1 - t)
          .lerp(rose, step(c, 0.12, 0.58) * step(t, 0, 0.45))
          .lerp(honey, edge * 0.74)
        tex.set(2 + Math.acos(c) / Math.PI, 44 * t)
      },
      true,
    )
    for (let i = 0; i < 19; i++) {
      const q = spectralParameterAt(i + 11)
      const z = (q.u - 0.5) * 18
      limb(
        [
          [-12 - 0.52 * z * side, 28, side * 2 + z, 0.7],
          [-13 - 0.47 * z * side, 36, side * 3.5 + 0.78 * z, 1.5],
          [-16 - 0.39 * z * side, 42, side * 4 + 0.7 * z, 1.18],
          [-16 - q.v * 9 - 0.35 * z * side, 44 + q.u * 5 + q.v * 11, side * 7 + 0.86 * z, 0],
        ],
        i % 3 ? 0x8f4525 : 0xbc7034,
        0x48241c,
        5,
      )
    }
    const ear = joint()
    ear.position.set(-10, 25, side * 21)
    ear.name = side > 0 ? "squirrel-ear-left" : "squirrel-ear-right"
    head.add(ear)
    return ear
  })
  // Sweep the brush along a bent spine. Fur grows towards the tip, with
  // longer silver guard hairs on the outside of the curl.
  const curl = new THREE.CatmullRomCurve3(
    [
      [0, 0],
      [-48, -3],
      [-102, 23],
      [-119, 79],
      [-117, 142],
      [-91, 194],
      [-46, 210],
      [-12, 194],
    ].map(([x, y]) => new THREE.Vector3(x, y, 0)),
  )
  const brush = new THREE.Vector3()
  function fur(t: number, c: number, s: number) {
    curl.getPointAt(t, p)
    curl.getTangentAt(t, axis)
    const a = Math.acos(c)
    const wave = Math.sin(17 * a - 4 * t) + 0.5 * Math.cos(37 * a + 6 * t)
    const r = 15 * (1 - t) + (40 + 14 * step(t, 0.22, 0.65)) * Math.sin(Math.PI * t) ** 0.68
    brush.set(-axis.y * c, axis.x * c, -0.79 * s)
    p.addScaledVector(brush, r * (1 + 0.038 * wave))
    paint
      .lerpColors(chestnut, copper, 0.17 + 0.63 * t + 0.14 * wave)
      .lerp(honey, 0.5 * step(c, 0.08, 0.96))
      .lerp(ivory, 0.65 * step(t + 0.036 * wave, 0.81, 1))
    tex.set(2 + a / Math.PI, t * 390)
  }
  surface(56, 64, fur, true)
  // Tapered strips share the surface normal so their edges catch skylight
  // without reading as separate quills. All strands are one indexed mesh.
  const points: number[] = [],
    normals: number[] = [],
    colors: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  for (let i = 0; i < 1370; i++) {
    const { u, v } = spectralParameterAt(i)
    const start = 0.035 + 0.89 * u,
      angle = 2 * Math.PI * v
    const length = (0.053 + 0.085 * Math.sin(13 * i) ** 2) * (1 - 0.53 * step(start, 0.79, 0.95))
    const width = 0.45 + 1.6 * Math.cos(21 * i) ** 2
    for (let j = 0; j <= 4; j++) {
      const f = j / 4,
        t = start + length * f
      const a = angle + 0.035 * Math.sin(i + f * 2)
      const k = points.length / 3
      fur(t, Math.cos(a), Math.sin(a))
      brush.normalize()
      p.addScaledVector(brush, -2 + f * (6 + 7 * Math.cos(i * 34) ** 2))
      paint.lerp(ivory, 0.06 * f * (1 + Math.sin(i * 73))).multiplyScalar(0.87 + 0.21 * Math.cos(i))
      lateral.crossVectors(axis, brush).normalize()
      for (const side of [-1, 1]) {
        const d = side * width * (1 - f * f)
        points.push(p.x + d * lateral.x, p.y + d * lateral.y, p.z + d * lateral.z)
        brush.toArray(normals, normals.length)
        paint.toArray(colors, colors.length)
        uv.push(tex.x + side * 0.003, tex.y)
      }
      if (j) indices.push(k - 2, k - 1, k, k, k - 1, k + 1)
    }
  }
  const strands = new THREE.BufferGeometry()
  for (const [name, data] of Object.entries({
    position: points,
    color: colors,
    normal: normals,
    uv,
  }))
    strands.setAttribute(name, new THREE.Float32BufferAttribute(data, name === "uv" ? 2 : 3))
  strands.setIndex(indices)
  parts.push(strands)
  const tail = joint()
  tail.name = "squirrel-tail"
  tail.position.set(-39, 52, 0)
  body.material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec2 coat;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n coat=uv;")
    shader.fragmentShader =
      `varying vec2 coat;
      float hair(float a){return sin(a)*(1.-smoothstep(1.,4.,fwidth(a)));}
      ` +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
        #include <color_fragment>
        float along=coat.y;
        float across=(coat.x-2.)*157.+2.8*sin(along*.072+coat.x*8.)+.66*cos(along*.35+coat.x*42.);
        float flow=across+.67*sin(across*.61+along*.104)+.24*sin(across*1.41-along*.2);
        float guard=.32*hair(flow*1.83+along*.29)+.49*hair(flow*4.41-along*.33)+.43*hair(flow*9.58+along*.6);
        guard+=.36*hair(11.1*flow+1.9*along+1.3*cos(.72*flow+along));
        if(coat.x>1.5) diffuseColor.rgb*=1.+.43*guard+.06*hair(.61*flow+along*.17);
      `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
        float rim=1.-abs(dot(normal,normalize(vViewPosition)));
        if(coat.x>1.5) outgoingLight+=.19*diffuseColor.rgb+vec3(.17,.083,.039)*pow(rim,3.);
        #include <opaque_fragment>`,
        )
  }
  const shadow = contactShade()
  shadow.scale.set(1.35, 1.5, 1)
  const runner = new THREE.Group()
  runner.add(body, head, tail, paws)
  animal.add(runner, shadow)
  return {
    animal,
    update(seconds: number) {
      const { i, elapsed, u, v, offset } = encounter(seconds, 7.4, 37)
      const mark = (n: number) => {
        const spot = spectralParameterAt(n + 31)
        const extent = 0.24 + 0.15 * Math.cos(6.28 * spot.u + 3.7 * spot.v)
        return (n % 2 ? -1 : 1) * (n === 0 || n === 1 ? 0.39 : extent)
      }
      const from = mark(i),
        to = mark(i + 1)
      const launch = i === 0 ? 5.72 : 1.68 + 3.85 * offset
      const t = elapsed - launch
      const turn = THREE.MathUtils.smootherstep(t, -0.87, -0.08)
      animal.rotation.y = Math.sign(from) * 1.48 * (2 * turn - 1)
      const facing = Math.cos(animal.rotation.y)
      const distance = Math.abs(to - from)
      const count = i === 0 ? 2 : distance < 0.38 ? 1 : v < 0.34 ? 3 : 2
      const flight = i === 0 ? 0.238 : 0.142 + (0.19 * distance) / count + 0.038 * u
      const interval = i === 0 ? 0.36 : flight + 0.08 + 0.17 * v
      let advance = 0,
        rise = 0,
        crouch = 0
      for (let j = 0; j < count; j++) {
        const dt = t - j * interval
        const f = THREE.MathUtils.clamp(dt / flight, 0, 1)
        advance += f / count
        rise += 0.5 * gravity * flight ** 2 * f * (1 - f)
        const gap = Math.max(-dt, dt - flight)
        if (gap > 0 && gap < 0.115) crouch += Math.sin((Math.PI * gap) / 0.115) ** 2
      }
      // Step toward the sill lip as the brush sweeps past the glass.
      animal.position.set(
        -2.045 + 0.048 * facing,
        0.878,
        -0.16 + THREE.MathUtils.lerp(from, to, advance),
      )
      runner.position.y = rise * 1000
      const tuck = rise / ((gravity * flight ** 2) / 8)
      runner.scale.y = 1 - 0.115 * crouch - 0.11 * tuck
      runner.rotation.z = -0.21 * tuck
      const look = sampleSpectralFamily(spectralParameterAt(43), seconds * 1.21)
      const listen = THREE.MathUtils.smoothstep(look.y + 0.34 * look.x, -0.12, 0.4)
      const nibble = (1 - listen) * (1 - tuck)
      const bite = nibble * Math.sin(seconds * 23 + 3 * look.y)
      const breath = Math.sin(5.7 * seconds + 1.6 * look.x)
      body.scale.y = 1 + 0.006 * breath
      head.position.y = 154 + breath + 4 * listen
      head.rotation.z = -0.21 + 0.34 * listen + 0.038 * bite - 0.09 * tuck
      head.rotation.y = (0.22 + 0.5 * listen) * Math.tanh(3.1 * look.x)
      head.rotation.x = 0.16 * look.y
      paws.rotation.z = 0.054 * nibble - 0.18 * listen - 0.033 * bite + 0.14 * tuck
      paws.rotation.y = 0.48 * head.rotation.y
      eyes.scale.y =
        1 - 0.96 * Math.exp(-((19 * (Math.sin(seconds * 0.89 + look.x * 0.54) - 0.47)) ** 2))
      ears[0].rotation.x = 0.27 * look.x + 0.18 * listen
      ears[1].rotation.x = 0.19 * look.y - 0.21 * listen
      for (const ear of ears) ear.rotation.z = 0.14 - 0.24 * listen + 0.12 * tuck
      tail.rotation.y = 0.32 * look.y + 0.16 * look.x + 0.12 * tuck
      tail.rotation.z = -0.03 + 0.087 * look.x + 0.045 * breath - 0.26 * tuck - 0.51 * facing ** 2
      shadow.scale.x = 1.35 + rise * 3
      shadow.material.uniforms.opacity.value = 0.56 / (1 + 1.7 * tuck)
      return t > -0.88 && t < (count - 1) * interval + flight + 0.12
    },
  }
}

export function mallard(drake: boolean) {
  const { part, joint, profile, feather } = animalParts()
  const neck = drake ? 0x075843 : 0x95633a
  profile(
    [
      [-295, 105, 108, 1],
      [-221, 18, 136, 69],
      [-133, -32, 157, 105],
      [-42, -59, 162, 121],
      [78, -52, 155, 118],
      [164, -24, 171, 91],
      [215, 21, 142, 58],
      [237, 75, 98, 3],
    ],
    drake ? 0x554f45 : 0x694329,
    drake ? 0xe4ded0 : 0xc09060,
    !drake,
  )
  part(drake ? 0x693a28 : 0xa77845, 144, 84, 0, 98, 98, 98, 0.22)
  for (const side of [-1, 1]) {
    part(drake ? 0x877c69 : 0x694427, -57, 88, 75 * side, 179, 63, 45, -0.1)
    for (let i = 0; i < 8; i++) {
      feather(
        i % 2 ? 0x443c38 : 0x574e43,
        -181 + i * 12,
        111 + i * 4,
        side * (33 + i * 8),
        110,
        11,
        -0.24,
      )
      feather(
        drake ? 0xc5bcac : i % 2 ? 0x8b5b31 : 0xb78d61,
        -63 + i * 11,
        61 + i * 9,
        side * (115 - i * 1.4),
        105 - i * 4,
        10,
        -0.27,
      )
    }
    feather(0xf4e7c9, -115, 90, 118 * side, 80, 23, -0.21)
    feather(0x293f81, -115, 91, 126 * side, 76, 14, -0.21)
  }
  const duck = joint()
  part(neck, 0, 17, 0, 57, 77, 53, -0.15)
  if (drake) part(0xfff5da, 1, 8, 0, 59, 8, 55, -0.15)
  profile(
    [
      [-58, 82, 87, 1],
      [-48, 56, 126, 36],
      [-21, 36, 154, 57],
      [21, 27, 158, 65],
      [63, 35, 145, 54],
      [88, 48, 117, 34],
      [104, 67, 79, 2],
    ],
    neck,
    drake ? 0x123531 : 0xdab386,
    !drake,
  )
  profile(
    [
      [71, 64, 99, 21],
      [109, 59, 88, 27],
      [139, 54, 78, 33],
      [176, 54, 68, 24],
      [188, 55, 61, 2],
    ],
    drake ? 0xf7c650 : 0xd27a42,
    0x9c5629,
  )
  for (const side of [-1, 1]) {
    if (!drake) feather(0x462c22, 15, 99, side * 58, 56, 9, -0.14)
    part(0x100e10, 43, 106, 57 * side, 10, 10, 6)
    part(0xf4f9ff, 46, 110, 63 * side, 2.5, 2.5, 1)
    part(0x6c4223, 119, 81, 17 * side, 8, 2, 3, -0.18)
  }
  const head = joint()
  head.position.set(148, 163, 0)
  head.name = "mallard-neck"
  duck.add(head)
  duck.scale.setScalar(0.001)
  return duck
}

export function paddle(duck: THREE.Mesh, wake: THREE.Vector4, seconds: number, index: number) {
  // A shared current and slightly different strokes vary the separation.
  // Differentiate the actual path so the wake always trails the swimming bird.
  const t = seconds - index * 4.98
  const a = 0.21 * t + 0.105 * Math.sin(0.76 * t) + 0.3
  const speed = 0.21 + 0.105 * 0.76 * Math.cos(0.76 * t)
  const accel = -0.105 * 0.76 ** 2 * Math.sin(0.76 * t)
  const s = Math.sin(a),
    c = Math.cos(a)
  const rate = SPECTRAL_PLAYBACK_RATE
  const stream = sampleSpectralFamily(spectralParameterAt(13), seconds * rate)
  const x = -74.85 + 2.1 * s + 0.31 * stream.x,
    z = 1010 + 1.28 * c + 0.19 * stream.y
  const vx = 2.1 * c * speed + 0.31 * rate * stream.dx,
    vz = -1.28 * s * speed + 0.19 * rate * stream.dy
  const ax = 2.1 * (c * accel - s * speed ** 2) + 0.31 * rate ** 2 * stream.ddx
  const az = -1.28 * (s * accel + c * speed ** 2) + 0.19 * rate ** 2 * stream.ddy
  const yaw = Math.atan2(-vz, vx)
  // The local bill axis is +X. Use signed lateral acceleration, including
  // the drift, so the bird leans into a bend and its wake stays astern.
  const stroke = 3.8 * t + 0.4 * Math.sin(0.76 * t)
  const roll = Math.atan2(vx * az - vz * ax, gravity * Math.hypot(vx, vz))
  const feed = encounter(t, 6.3, 82 + index)
  const bite = feed.i === 0 ? (Math.PI / 2 - 0.57) / 0.83 : 1.2 + 3.9 * feed.offset
  const dip =
    1 - THREE.MathUtils.smootherstep(Math.abs(feed.elapsed - bite), 0.08, 0.55 + 0.48 * feed.v)
  duck.position.set(x, riverLevel(z) + 0.008 * Math.sin(stroke), z)
  duck.rotation.set(
    roll + 0.037 * Math.cos(stroke * 0.5),
    yaw,
    0.027 * Math.sin(stroke - 0.43) - 0.14 * dip,
    "YZX",
  )
  const head = duck.getObjectByName("mallard-neck")!
  head.rotation.z = -0.98 * dip + 0.044 * Math.sin(stroke - 0.95)
  head.rotation.y = 0.47 * Math.tanh(2 * stream.y + Math.sin(1.48 * t)) * (1 - dip)
  wake.set(x, z, Math.cos(yaw), -Math.sin(yaw))
}

export function rainbowTrout(seconds: { value: number }) {
  const { part, joint, profile, feather } = animalParts()
  profile(
    [
      [-234, 3, 6, 1],
      [-203, -14, 21, 11],
      [-176, -20, 27, 17],
      [-111, -37, 49, 32],
      [-44, -48, 64, 42],
      [25, -52, 66, 45],
      [93, -43, 57, 38],
      [141, -32, 46, 31],
      [181, -23, 27, 22],
      [205, -12, 9, 5],
      [208, -5, 1, 1],
    ],
    0x456359,
    0xeee4cd,
    true,
  )
  for (const side of [-1, 1]) {
    part(0xc77b78, 11, 0, side * 35, 148, 12, 11)
    part(0xd1a753, 158, 19, side * 26, 12, 12, 7)
    part(0x181820, 158, 19, side * 29, 8, 8, 6)
    part(0xffffff, 161, 21, side * 35, 2, 2, 1)
    part(0x364839, 124, 8, side * 33, 4, 36, 3, -0.23)
    part(0x573937, 182, -11, side * 19, 23, 2, 3, 0.3)
    part(0x8a5836, 46, -38, side * 31, 47, 12, 6, 0.49)
    for (let ray = 0; ray < 8; ray++)
      feather(
        ray % 2 ? 0x626758 : 0x818370,
        -238,
        4 + side * (3 + ray * 3.5),
        0,
        34 + ray * 2.6,
        6,
        -side * 0.09 * ray,
      )
    for (let j = 0; j < 12; j++) {
      const x = 21 * j - 130,
        y = 29 + 11 * Math.sin(j * 4)
      part(0x283328, x, y, side * 44 * Math.sqrt(1 - (x / 202) ** 2 - ((y - 8) / 58) ** 2), 4, 3, 2)
    }
  }
  part(0x415448, -46, 64, 0, 43, 19, 6, -0.37)
  const fish = joint()
  fish.name = "rainbow-trout"
  fish.scale.setScalar(0.001)
  fish.material.onBeforeCompile = (shader) => {
    shader.uniforms.seconds = seconds
    shader.vertexShader =
      "uniform float seconds;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      float tail=smoothstep(-80.,260.,-position.x);
      transformed.z+=tail*tail*48.*sin(seconds*17.+position.x*.021);`,
      )
  }
  const ripples = [new THREE.Vector3(), new THREE.Vector3()]
  const cx = -74.88,
    cz = 1006.8
  const slope = riverLevel(cz + 1) - riverLevel(cz)
  return {
    fish,
    ripples,
    update() {
      const { i, elapsed, u, v, offset } = encounter(seconds.value, 9.3, 95)
      const peak = i === 0 ? 4.1 : 2.91 + 3.48 * offset
      const height = i === 0 ? 0.41 : 0.15 + 0.32 * v
      const velocity = i === 0 ? 2.28 : 1.85 + 0.63 * u
      const crossing = Math.sqrt((2 * height) / gravity)
      const t = elapsed - peak
      // Match the orbit's phase and rate at both submerged ends. The phase
      // shift vanishes there, and is flat at the apex of each leap.
      const span = t < 0 ? peak : 9.3 - peak
      const w = Math.abs(t) / span
      const shift = 4.65 - peak
      const rate = (2 * Math.PI) / 9.3
      const a = rate * (t - shift * THREE.MathUtils.smootherstep(w, 0, 1))
      const da = rate * (1 - (shift * 30 * w ** 2 * (1 - w) ** 2 * Math.sign(t)) / span)
      const angle = a + 1.365 * Math.sin(a) + 0.24 * Math.sin(2 * a)
      const angularSpeed = da * (1 + 1.365 * Math.cos(a) + 0.48 * Math.cos(2 * a))
      const s = Math.sin(angle),
        c = Math.cos(angle)
      const q = THREE.MathUtils.clamp((Math.abs(t) - 0.32) / 0.47, 0, 1)
      const blend = THREE.MathUtils.smootherstep(q, 0, 1)
      const blendRate = (30 * q ** 2 * (1 - q) ** 2 * Math.sign(t)) / 0.47
      const launchX = i === 0 ? 0 : 0.48 * (v - 0.5),
        launchZ = i === 0 ? 0 : 0.31 * (u - 0.5)
      const line = launchX + velocity * t,
        orbit = 0.54 * (1 - c)
      const z = cz + THREE.MathUtils.lerp(launchZ, orbit, blend)
      const h = height - 0.5 * gravity * t * t
      const depth = Math.tanh(h / 0.22)
      fish.position.set(
        cx + THREE.MathUtils.lerp(line, 1.19 * s, blend),
        riverLevel(z) + (h >= 0 ? h : 0.22 * depth),
        z,
      )
      // Product rule through both blends. At the two water crossings
      // the velocity is exactly (velocity, -g t, 0).
      const vx =
        THREE.MathUtils.lerp(velocity, 1.19 * c * angularSpeed, blend) +
        (1.19 * s - line) * blendRate
      const vz = 0.54 * s * angularSpeed * blend + (orbit - launchZ) * blendRate
      const vy = slope * vz - gravity * t * (h >= 0 ? 1 : 1 - depth ** 2)
      fish.rotation.set(0, Math.atan2(-vz, vx), Math.atan2(vy, Math.hypot(vx, vz)), "YXZ")
      ripples[0].set(cx + launchX - velocity * crossing, cz + launchZ, t + crossing)
      ripples[1].set(cx + launchX + velocity * crossing, cz + launchZ, t - crossing)
    },
  }
}

// A folded hind leg, webbed toes and gold-rimmed eyes above a notched lily pad.
function pondFrog() {
  const { part, joint, profile } = animalParts()
  const leaf = new THREE.CylinderGeometry(1, 0.96, 1, 36, 1, false, 0.17, 2 * Math.PI - 0.34)
  const rim = leaf.getAttribute("position")
  for (let i = 0; i < rim.count; i++) {
    const angle = Math.atan2(rim.getX(i), rim.getZ(i))
    const radius = Math.hypot(rim.getX(i), rim.getZ(i))
    rim.setY(i, rim.getY(i) + radius * (0.6 + 0.48 * Math.sin(angle * 5)))
  }
  leaf.computeVertexNormals()
  part(0x598947, 0, 0, 0, 156, 7, 142, 0, leaf)
  const green = leaf.getAttribute("color")
  for (let i = 0; i < rim.count; i++) {
    const edge = Math.hypot(rim.getX(i), rim.getZ(i)) > 90
    const tint = edge ? 1 + 0.25 * Math.sin(i * 1.71) : 0.43
    green.setXYZ(i, green.getX(i) * tint, green.getY(i) * tint, green.getZ(i) * tint)
  }
  for (let i = 0; i < 11; i++) {
    const angle = 0.34 + i * 0.56
    const vein = new THREE.SphereGeometry(1, 6, 4).scale(1.8, 1.5, 64).rotateY(angle)
    part(0x91ac55, 70 * Math.sin(angle), 8, 70 * Math.cos(angle), 1, 1, 1, 0, vein)
  }
  profile(
    [
      [-78, 24, 25, 1],
      [-63, 14, 45, 25],
      [-28, 6, 64, 41],
      [18, 10, 82, 48],
      [51, 24, 84, 44],
      [76, 42, 66, 31],
      [85, 51, 54, 1],
    ],
    0x75ac38,
    0xffedab,
  )
  for (const side of [-1, 1]) {
    part(0x497c32, -41, 33, side * 43, 43, 23, 23, 0.35)
    part(0x78ab36, -48, 16, side * 55, 40, 10, 12, -0.12)
    part(0x91c74a, 27, 28, side * 39, 30, 10, 11, -0.9)
    for (let toe = -1; toe <= 1; toe++) {
      const finger = new THREE.SphereGeometry(1, 8, 5).scale(17, 3, 3).rotateY(toe * 0.45)
      part(0xe2ba52, 55, 10, side * 45 - toe * 6, 1, 1, 1, 0, finger)
      part(0xffd572, 70, 10, side * 45 - toe * 13, 5, 4, 5)
    }
    part(0x34572d, 23, 55, side * 43, 35, 7, 7, 0.25)
    part(0x86b841, 46, 75, side * 31, 22, 24, 19)
    part(0xffcb62, 56, 78, side * 41, 14, 15, 12)
    part(0x151f13, 61, 79, side * 46, 12, 6, 9)
    part(0xffffe8, 66, 83, side * 50, 3, 3, 3)
    part(0x304321, 76, 61, side * 22, 3, 2, 3)
  }
  const frog = joint()
  frog.name = "pond-frog"
  return frog
}

export function riverPool(time: { value: number }, light: OutdoorLight) {
  const ducks = [mallard(true), mallard(false)]
  const wakes = ducks.map(() => new THREE.Vector4())
  const trout = rainbowTrout(time)
  const frog = pondFrog()
  const frogs = [frog, frog.clone()]
  for (const [i, animal] of frogs.entries()) {
    const z = i ? 1007.68 : 1006.1
    animal.position.set(i ? -76.75 : -73.62, riverLevel(z) + 0.003, z)
    animal.scale.setScalar(i ? 0.00122 : 0.00144)
    animal.rotation.y = i ? 0.65 : 2.3
  }
  // One draw for both banks. Pulse and drift use the same pausable clock as the water.
  const points = []
  for (let i = 0; i < 58; i++) {
    const z = 1004.3 + 12 * ((i * 0.618034) % 1)
    points.push(
      -75 + (i % 2 ? -1 : 1) * (2 + 2 * Math.sin(i * 5) ** 2),
      riverLevel(z) + 0.54 + 1.13 * Math.sin(i * 3.72) ** 2,
      z,
    )
  }
  const fireflies = new THREE.Points(
    new THREE.BufferGeometry().setAttribute(
      "position",
      new THREE.Float32BufferAttribute(points, 3),
    ),
    new THREE.ShaderMaterial({
      uniforms: { seconds: time, ...light },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      vertexShader: `
        uniform float seconds;
        uniform vec3 uTwilight;
        varying float pulse;
        void main(){
          float phase=position.z*13.+position.x;
          float t=seconds*(.7+.24*sin(phase))+phase;
          vec3 p=position+vec3(.42*sin(t),.19*cos(t*1.67),.28*cos(t));
          vec4 eye=modelViewMatrix*vec4(p,1.);
          pulse=smoothstep(.1,.86,uTwilight.y)*(.12+.88*pow(.5+.5*cos(2.7*t),3.));
          gl_PointSize=clamp((135.+120.*pulse)/max(1.,-eye.z),2.,44.);
          gl_Position=projectionMatrix*eye;
        }`,
      fragmentShader: `
        varying float pulse;
        void main(){
          vec2 p=gl_PointCoord-.5;
          float r=dot(p,p);
          vec3 glow=vec3(.76,1.,.14)*.4*exp(-26.*r)+vec3(1.,.94,.53)*exp(-460.*r);
          gl_FragColor=vec4(glow,pulse);
        }`,
    }),
  )
  fireflies.name = "bank-fireflies"
  return {
    animals: [...ducks, trout.fish, ...frogs, fireflies],
    ducks,
    wakes,
    ripples: trout.ripples,
    update(z: number) {
      const near = z > 895
      const night = light.uTwilight.value.y
      const { y: rain, z: snow } = light.uWeather.value
      fireflies.visible = near && night > 0.1 && rain < 0.1 && snow < 0.1
      for (const [i, animal] of frogs.entries()) {
        animal.visible = near && rain > 0.1
        if (animal.visible) animal.rotation.z = 0.018 * Math.sin(time.value * 2.3 + i * 4)
      }
      trout.fish.visible = near && night < 0.75 && snow < 0.1
      if (trout.fish.visible) trout.update()
      else for (const ring of trout.ripples) ring.z = -1
      for (const [i, duck] of ducks.entries()) {
        duck.visible = near && rain < 0.5 && (night < 0.7 || snow > 0.1)
        if (duck.visible) paddle(duck, wakes[i], time.value, i)
        else wakes[i].set(0, 0, 0, 0)
      }
    },
  }
}

// Birds face +Z. Span, camber and chord of each wing section.
function flyingBirds(time: { value: number }, swallow: boolean) {
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = []
  const sections = swallow
    ? [
        [0.035, 0.052, 0.142, -0.14],
        [0.22, 0.091, 0.17, -0.127],
        [0.39, 0.155, 0.184, -0.025],
        [0.54, 0.18, 0.09, -0.084],
        [0.67, 0.194, -0.064, -0.21],
        [0.8, 0.19, -0.33, -0.33],
      ]
    : [
        [0.035, 0.035, 0.112, -0.14],
        [0.19, 0.085, 0.14, -0.12],
        [0.36, 0.125, 0.175, -0.045],
        [0.51, 0.104, 0.128, -0.06],
        [0.62, 0.052, 0.054, -0.103],
        [0.72, 0.016, -0.037, -0.145],
        [0.81, -0.018, -0.183, -0.183],
      ]
  for (const side of [-1, 1]) {
    // Each section has a rounded leading edge, a cambered underside
    // and swept, separately tapered primaries beyond the wrist.
    const n = 12
    let previous = 0
    for (const [row, [span, rise, front, back]] of sections.entries()) {
      const start = positions.length / 3
      const chord = front - back
      for (let j = 0; j < n; j++) {
        const a = (2 * Math.PI * j) / n,
          u = 0.5 - 0.5 * Math.cos(a)
        const thickness = 0.095 * Math.sin(a) * (1 - 0.82 * u)
        const y = rise + chord * (0.27 * u * (1 - u) - 0.12 * u + thickness)
        positions.push(side * span, y, front - chord * u)
        const tint = (swallow ? 0.047 : span > 0.61 ? 0.039 : 0.82) * (1 - 0.38 * u)
        colors.push(tint * 0.76, tint * 0.89, tint)
        const i = start + j,
          next = start + ((j + 1) % n)
        if (row) indices.push(previous + j, i, next, next, previous + ((j + 1) % n), previous + j)
      }
      previous = start
      if (row < 3) continue
      const [inner, h, , tail] = sections[row - 1]
      for (let j = 0; j < 4; j++) {
        const f = (j + 0.5) / 4,
          w = (span - inner) * 0.165
        const x = THREE.MathUtils.lerp(inner, span, f)
        const z = THREE.MathUtils.lerp(tail, back, f)
        const y = THREE.MathUtils.lerp(h, rise, f) - 0.016
        const i = positions.length / 3
        positions.push(
          side * (x - w),
          y,
          z + 0.045,
          side * (x + w),
          y,
          z + 0.045,
          side * (x + 0.04),
          y - 0.017,
          z - 0.045,
          side * (x + 0.005),
          y + 0.007,
          z,
        )
        const tint = swallow || x > 0.54 ? 0.036 : 0.6
        for (const l of [0.64, 0.76, 1.22, 0.95])
          colors.push(tint * l * 0.86, tint * l * 0.9, tint * l)
        indices.push(i, i + 1, i + 3, i + 3, i + 1, i + 2, i, i + 3, i + 2)
      }
    }
  }
  // Tapered body, tail and bill. The wings hinge beyond the shoulders.
  const firstBody = positions.length / 3,
    ring = 20
  for (const [z, radius, y] of [
    [-0.36, 0.108, 0.04],
    [-0.23, 0.033, 0.012],
    [-0.14, 0.057, 0.004],
    [-0.046, 0.077, -0.002],
    [0.055, 0.078, 0],
    [0.115, 0.063, 0.004],
    [0.165, 0.049, 0.022],
    [0.21, 0.05, 0.03],
    [0.241, 0.041, 0.031],
    [0.255, 0.022, 0.027],
    [0.28, 0.014, 0.026],
    [0.34, 0.002, 0.016],
  ]) {
    const start = positions.length / 3
    for (let j = 0; j < ring; j++) {
      const a = (j * Math.PI * 2) / ring,
        i = start + j,
        next = start + ((j + 1) % ring)
      const fork = swallow && z < -0.3
      positions.push(
        radius * Math.cos(a) * (fork ? 1.7 : 1),
        y + Math.min(0.068, radius * (z < -0.3 ? 0.1 : 1)) * Math.sin(a),
        fork ? -0.32 - 0.42 * Math.abs(Math.cos(a)) : z,
      )
      if (swallow && (j <= ring / 2 || fork || z > 0.25)) colors.push(0.015, 0.028, 0.073)
      else if (swallow && z > 0.16) colors.push(0.73, 0.12, 0.04)
      else if (z > 0.25) colors.push(0.95, 0.46, 0.04)
      else colors.push(1, 0.98, 0.93)
      if (z > -0.36) indices.push(i - ring, next, i, next, i - ring, next - ring)
    }
  }
  for (const side of [-1, 1]) {
    const eye = new THREE.SphereGeometry(0.009, 8, 5).translate(0.048 * side, 0.042, 0.221)
    const p = eye.getAttribute("position"),
      start = positions.length / 3
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i))
      colors.push(0.004, 0.004, 0.008)
    }
    for (const i of eye.index!.array) indices.push(start + i)
    eye.dispose()
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const material = lakeMaterial(
    `
      uniform float seconds;
      in vec3 color, normal;
      out vec3 bodyNormal, feather;
      in mat4 instanceMatrix;
      out vec3 plumage, birdPoint;
      void main(){
        // Stable wing phase even as distant groups leave the instance buffer.
        float size=length(instanceMatrix[0].xyz);
        float id=floor(size*100.+.5);
        // Dynamic similarity: the beat period varies with sqrt(span / g).
        float beat=seconds*15.*inversesqrt(size)+id*2.3;
        float activeBeat=smoothstep(.05,.62,sin(seconds*1.8+id*3.1)
          +.64*sin(.71*seconds+id*1.3)+.46*cos(.37*seconds-id));
        vec3 p=position;
        bool wing=gl_VertexID < ${firstBody};
        bodyNormal=wing?vec3(0.):mat3(instanceMatrix)*normal;
        feather=wing?vec3(abs(p.x),p.y,p.z):vec3(0.);
        float arm=wing?clamp(abs(p.x)-.055,0.,.305):0., tip=max(0.,abs(p.x)-.36);
        float a=activeBeat*.66*sin(beat), b=activeBeat*.88*sin(beat-.73);
        p.y+=arm*sin(a)+tip*sin(b);
        p.y+=activeBeat*tip*(p.z+.05)*cos(beat-.73)*.62;
        p.x+=sign(p.x)*(arm*(cos(a)-1.)+tip*(cos(b)-1.));
        vec4 point=instanceMatrix*vec4(p,1.);
        plumage=color;
        birdPoint=point.xyz;
        gl_Position=projectionMatrix*modelViewMatrix*point;
      }`,
    `in vec3 plumage, birdPoint, bodyNormal, feather;
      vec3 shade(){
        // Shade the actual folding wing surfaces, including in the reflection.
        vec3 n=normalize(cross(dFdx(birdPoint),dFdy(birdPoint)));
        if(dot(bodyNormal,bodyNormal)>.00001) n=normalize(bodyNormal);
        // Stagger the two rows of coverts and filter the vanes at distance.
        float quill=feather.x*32.+feather.z*(4.+8.*feather.x);
        float tips=smoothstep(.38,.78,feather.x);
        float fine=1.-smoothstep(.05,.64,fwidth(quill));
        float line=.5+.5*cos(6.283*quill);
        float vanes=1.-fine*(.11+.21*tips)*smoothstep(.78,1.,line)*smoothstep(.04,.21,feather.x);
        float sun=max(dot(n,normalize(vec3(-1.,.8,-.4))),0.);
        vec3 light=mix(vec3(.08,.115,.165),vec3(.78,.84,.89),n.y*.5+.5);
        return plumage*vanes*(light+vec3(.45,.39,.3)*sun);
      }`,
    time,
  )
  const birds = new THREE.InstancedMesh(geometry, material, swallow ? 12 : 64)
  birds.name = swallow ? "barn-swallows" : "lake-gulls"
  return birds
}

// Each panel spans two veins. The dark edge, orange cells and pale spots
// are attached to the folding wing geometry, including on the underside.
function monarchs(time: { value: number }) {
  const vertices: number[] = [],
    panels: number[] = []
  const rims = [
    [
      [2, 10],
      [24, 32],
      [41, 39],
      [54, 39],
      [61, 32],
      [60, 20],
      [55, 10],
      [46, 3],
      [28, -3],
      [2, 0],
    ],
    [
      [2, 2],
      [36, 1],
      [45, -6],
      [44, -15],
      [38, -23],
      [28, -30],
      [17, -32],
      [9, -28],
      [2, -12],
    ],
  ]
  for (const side of [-1, 1]) {
    for (const rim of rims) {
      for (let i = 1; i < rim.length; i++) {
        const [x, z] = rim[i - 1],
          [u, v] = rim[i]
        // Arched veins, with the forewing riding above the hindwing.
        for (const [t, a, b] of [
          [0, x, z],
          [0.56, x, z],
          [0.56, u, v],
          [0.56, x, z],
          [1, x, z],
          [1, u, v],
          [0.56, x, z],
          [1, u, v],
          [0.56, u, v],
        ]) {
          const bend = t * (1 - t) * a * 0.29 + 0.05 * t * b
          vertices.push(side * (2 + t * (a - 2)), bend, 4 + t * (b - 4))
          panels.push(0.5 + (a === x && b === z ? -0.5 : 0.5) * t, t)
        }
      }
    }
    vertices.push(0, 0, 10, side * 1.05, 0, 10, side * 8, 3, 26)
    for (let i = 0; i < 3; i++) panels.push(0, -1)
  }
  for (const [z, r, h] of [
    [-7, 2.2, 14],
    [6, 3.25, 6],
    [12, 2.6, 2.9],
  ]) {
    const body = new THREE.SphereGeometry(1, 10, 8)
    const p = body.getAttribute("position")
    for (const i of body.index!.array) {
      vertices.push(p.getX(i) * r, p.getY(i) * r, p.getZ(i) * h + z)
      panels.push(0, -1)
    }
    body.dispose()
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(panels, 2))
  const material = lakeMaterial(
    `
      uniform float seconds;
      in vec2 uv;
      in mat4 instanceMatrix;
      out vec2 cell;
      out vec3 wingPoint;
      void main(){
        cell=uv;
        vec3 p=position*.001;
        float id=length(instanceMatrix[0].xyz)*30.;
        float beat=seconds*(26.+2.*cos(id))+id;
        float angle=.53+(.55+.26*sin(seconds*2.5+id))*sin(beat+p.z*7.);
        float arm=uv.y<0.?0.:max(0.,abs(p.x)-.002);
        p.y+=arm*sin(angle);
        p.x+=sign(p.x)*arm*(cos(angle)-1.);
        wingPoint=(instanceMatrix*vec4(p,1.)).xyz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(wingPoint,1.);
      }`,
    `
      in vec2 cell;
      in vec3 wingPoint;
      vec3 shade(){
        float d=abs(cell.x-.5);
        float fill=smoothstep(0.,.08,min(.82-cell.y,cell.y*.5-d));
        vec3 amber=mix(vec3(.66,.092,.01),vec3(1.,.37,.018),max(0.,cell.y));
        vec3 col=mix(vec3(.012,.007,.014),amber,fill);
        float dotSize=length(vec2(.22*d,cell.y-.91));
        vec3 n=normalize(cross(dFdx(wingPoint),dFdy(wingPoint)));
        float light=.58+.59*abs(dot(n,normalize(vec3(-1.,.8,-.4))));
        return light*mix(col,vec3(1.,.94,.8),1.-smoothstep(.029,.051,dotSize));
      }`,
    time,
  )
  const mesh = new THREE.InstancedMesh(geometry, material, 6)
  mesh.name = "monarch-butterflies"
  return mesh
}

export function flights(world: THREE.Group, time: { value: number }, light?: OutdoorLight) {
  const flock = flyingBirds(time, false)
  const swallows = flyingBirds(time, true)
  const butterflies = monarchs(time)
  const groups = [flock, swallows, butterflies]
  for (const mesh of groups) {
    Object.assign(mesh.material.uniforms, light)
    mesh.count = 0
    mesh.frustumCulled = false
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    world.add(mesh)
  }
  const pose = new THREE.Object3D()
  const velocity = new THREE.Vector3(),
    acceleration = new THREE.Vector3()
  const quarter = Math.PI / 2
  function origin(x: number, y: number, z: number) {
    pose.position.set(x, y, z)
    velocity.setScalar(0)
    acceleration.setScalar(0)
  }
  // For f = A sin θ(t), f' = A θ' cos θ and f'' = A θ'' cos θ − f θ'².
  // Sum the three quantities together, including the nonuniform butterfly clock.
  function wave(axis: "x" | "y" | "z", amplitude: number, angle: number, rate: number, accel = 0) {
    const sine = amplitude * Math.sin(angle),
      cosine = amplitude * Math.cos(angle)
    pose.position[axis] += sine
    velocity[axis] += rate * cosine
    acceleration[axis] += accel * cosine - rate * rate * sine
  }
  // Transport the entire flight path by the original six spectral modes.
  // The time scale enters the first and second derivatives once and twice.
  function wind(seed: number, amplitude: number, rate: number) {
    const f = sampleSpectralFamily(spectralParameterAt(seed), time.value * rate + 0.73 * seed)
    pose.position.x += amplitude * f.x
    pose.position.z += amplitude * f.y
    velocity.x += amplitude * rate * f.dx
    velocity.z += amplitude * rate * f.dy
    acceleration.x += amplitude * rate ** 2 * f.ddx
    acceleration.z += amplitude * rate ** 2 * f.ddy
  }
  // A single gull peels away, climbs and rejoins. The compact envelope
  // (1-q²)³ has zero value, velocity and acceleration at both ends.
  function stray(seed: number, member: number, count: number, reach: number) {
    const { elapsed, u, v, offset } = encounter(time.value, 14, seed)
    if (member !== Math.floor(u * count)) return
    const half = 2.6 + 1.4 * v
    const q = (elapsed - 4.2 - 5.6 * offset) / half
    if (Math.abs(q) >= 1) return
    const a = 1 - q * q,
      heading = 2 * Math.PI * v
    excursion.set(Math.cos(heading), 0.38 + 0.27 * u, Math.sin(heading)).multiplyScalar(reach)
    pose.position.addScaledVector(excursion, a ** 3)
    velocity.addScaledVector(excursion, (-6 * q * a * a) / half)
    acceleration.addScaledVector(excursion, (6 * a * (5 * q * q - 1)) / half ** 2)
  }
  const excursion = new THREE.Vector3()
  function fly(mesh: THREE.InstancedMesh, size: number) {
    const { x: vx, y: vy, z: vz } = velocity
    const { x: ax, y: ay, z: az } = acceleration
    const horizontal = Math.hypot(vx, vz)
    if (horizontal < 1e-8) return
    // +Z follows v. Project a − g onto the bank-free right and up axes,
    // removing the longitudinal thrust before resolving the lift angle.
    const lateral = (vz * ax - vx * az) / horizontal
    const lift =
      ((gravity + ay) * horizontal - (vy * (vx * ax + vz * az)) / horizontal) / velocity.length()
    const bank = Math.atan2(-lateral, lift)
    pose.rotation.set(
      -Math.atan2(vy, horizontal),
      Math.atan2(vx, vz),
      THREE.MathUtils.clamp(bank, -1.12, 1.12),
      "YXZ",
    )
    pose.scale.setScalar(size)
    pose.updateMatrix()
    mesh.setMatrixAt(mesh.count++, pose.matrix)
  }
  // Wind drift runs at √2 times the angular velocity of the gliding circuit.
  function circle(x: number, y: number, z: number, radius: number, phase: number, count: number) {
    const rate = (5.3 + 0.6 * Math.cos(phase)) / radius
    const drift = rate * Math.SQRT2
    for (let i = 0; i < count; i++) {
      const r = radius * (1 + 0.18 * Math.sin(3.8 * i + phase))
      const a = time.value * rate + phase - i * 0.45
      const b = Math.SQRT2 * a + 0.7 * phase
      origin(x, y, z)
      wave("x", r, a, rate)
      wave("x", 0.21 * r, b + quarter, drift)
      wave("y", 1.19, 2 * a + 2.1 * i, 2 * rate)
      wave("y", 0.28, b + quarter, drift)
      wave("z", r, a + quarter, rate)
      wave("z", 0.15 * r, b, drift)
      const seed = Math.round(phase * 71)
      wind(seed + i, 0.19 * r, 0.17)
      stray(seed, i, count, Math.min(0.48 * r, 5.5))
      fly(flock, 1.11 + 0.04 * Math.sin(phase) - 0.06 * i)
    }
  }
  // A 1:2 Lissajous figure. At the two crossings the term .32 cos a
  // separates the low pass from the return by 64 cm.
  function skim(x: number, y: number, z: number, r: number, phase: number) {
    const rate = 7.6 / r,
      a = rate * time.value + phase
    origin(x, y + 0.625, z)
    wave("x", r, a, rate)
    wave("y", -0.625, 2 * a + quarter, 2 * rate)
    wave("y", 0.32, a + quarter, rate)
    wave("z", 0.41 * r, 2 * a, 2 * rate)
    wind(Math.round(phase * 59), 0.27 * r, 0.28)
    fly(swallows, 0.265 + 0.025 * Math.cos(phase))
  }
  function flutter(x: number, y: number, z: number, r: number, phase: number, size: number) {
    // Monarchs settle below the sill and among the reeds before dark.
    const rest = THREE.MathUtils.smoothstep(
      Math.max(
        light?.uTwilight.value.y ?? 0,
        3 * (light?.uWeather.value.y ?? 0),
        light?.uWeather.value.z ?? 0,
      ),
      0.05,
      0.68,
    )
    if (rest === 1) return
    const cycle = 1.43 * time.value + phase
    const a = 1.74 * time.value + phase + 0.61 * Math.sin(cycle)
    const rate = 1.74 + 0.61 * 1.43 * Math.cos(cycle)
    const accel = -0.61 * 1.43 ** 2 * Math.sin(cycle)
    const high = Math.sqrt(5)
    origin(x, y - rest * (1.2 + r), z)
    wave("x", r, a, rate, accel)
    wave("y", 0.36 * r, 2 * a + 0.6, 2 * rate, 2 * accel)
    wave("y", 0.044, high * a + quarter, high * rate, high * accel)
    wave("z", 0.52 * r, 2 * a, 2 * rate, 2 * accel)
    wave("z", 0.18 * r, Math.SQRT2 * a + quarter, Math.SQRT2 * rate, Math.SQRT2 * accel)
    wind(Math.round(phase * 43), 0.53 * r, 0.56)
    fly(butterflies, size)
  }
  const bends = [
    [0, 32, 9],
    [-31, 144, 8],
    [-95, 280, 9],
    [-158, 442, 10],
    [-195, 601, 9],
    [-169, 762, 10],
    [-122, 906, 8],
    [-71, 1025, 6],
  ]
  return {
    update(
      entry: THREE.Vector3,
      camera: THREE.PerspectiveCamera,
      opening: THREE.Vector3 | null,
      deskWindow = false,
    ) {
      for (const mesh of groups) mesh.count = 0
      if (light && (light.uTwilight.value.y >= 0.7 || light.uWeather.value.y > 0.8)) {
        for (const mesh of groups) mesh.visible = false
        return
      }
      const z = camera.position.z
      if (z < 16) {
        if (opening) flutter(0.57 * opening.x, opening.y + 0.23, 2.39, 0.29 * opening.x, 0.65, 1)
        if (deskWindow) flutter(-1.31, 1.69, -2.06, 0.29, 2.7, 0.88)
        skim(0.8, 2.32, 8.5, 6.7, 0.83)
        skim(-0.9, 1.89, -6.7, 5.2, 2.34)
        // A smaller flock wheels around the house, crossing all three openings.
        for (let i = 0; i < 3; i++) {
          const rate = 0.38,
            a = time.value * rate + 3.16 - i * 0.17
          origin(0, 2.55, 0)
          wave("x", -14, a, rate)
          wave("z", 14, a + quarter, rate)
          wave("y", 0.31, 4 * a + i * 2.3, 4 * rate)
          // max(cos a, 0)³ keeps the climb C² at both ends.
          const c = Math.max(0, Math.cos(a)),
            s = Math.sin(a)
          pose.position.y += 2.2 * c ** 3
          velocity.y -= 6.6 * c * c * s * rate
          acceleration.y += 6.6 * c * (2 * s * s - c * c) * rate ** 2
          wind(18 + i, 2.1, 0.18)
          stray(55, i, 3, 4.2)
          fly(flock, 0.55 - i * 0.05)
        }
      }
      if (z < 55) circle(0, 9.3, 36, 10, 1.96, 4)
      if (z < 160) circle(-11, entry.y + 4.2, 124, 24, -0.62, 5)
      // Keep the skimming birds to either side of the descent over open water.
      for (let i = 1; i <= 8; i++) {
        const distance = 150 + ((entry.z - 150) * i) / 9
        if (distance < 220 || distance < z - 40 || distance > z + 240) continue
        const channel = Math.min(1, entry.z / 1430)
        circle(
          (i % 2 ? -11 : 11) * channel,
          entry.y + 3.2 + (i % 3),
          distance,
          5.8 * channel,
          i * 2.8,
          3,
        )
        skim(0, entry.y + 1.1, distance + 12, 8.5, i)
      }
      for (const [x, along, height] of bends) {
        if (entry.z + along < z - 20 || entry.z + along > z + 180) continue
        circle(entry.x + x, entry.y + riverLevel(along) + height, entry.z + along, 7, along, 3)
        skim(entry.x + x, entry.y + riverLevel(along) + 0.94, entry.z + along, 5.7, along)
      }
      if (z > entry.z + 936) {
        const y = entry.y + riverLevel(1006)
        flutter(-72.6, y + 1.12, entry.z + 1006, 0.76, 1.1, 1.16)
        flutter(-77.45, y + 1.23, entry.z + 1005, 0.54, 5.6, 1.03)
        flutter(-70.1, y + 1.32, entry.z + 1011, 0.92, 3.8, 1.22)
      }
      for (const mesh of groups) {
        mesh.visible = mesh.count > 0
        if (mesh.visible) mesh.instanceMatrix.needsUpdate = true
      }
    },
    dispose: () => groups.forEach((mesh) => mesh.dispose()),
  }
}
