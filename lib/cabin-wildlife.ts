import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { riverLevel } from "./river-shore"
import { lakeMaterial } from "./lake-islands"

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
  return { parts, part, joint, profile, feather }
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
  const { parts, part, joint, profile } = animalParts()
  const bird = new THREE.Group()
  const step = THREE.MathUtils.smoothstep
  const ink = new THREE.Color(0x18203f)
  const blue = new THREE.Color(0x2355be)
  const sky = new THREE.Color(0x73cdf5)
  const pearl = new THREE.Color(0xfff9f4)
  const violet = new THREE.Color(0xa48cce)
  const p = new THREE.Vector3(),
    paint = new THREE.Color()
  let longitude = 0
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
        if (skin) uv.push(4 + longitude, p.y)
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
    [110, 74, -26, 47],
    [126, 76, -16, 44],
    [140, 73, -13, 42],
    [153, 64, -5, 35],
    [164, 47, 10, 20],
    [167, 36, 21, 8],
    [167.5, 28.5, 28.5, 0],
  ]
  const section = new THREE.CubicInterpolant(
    new Float32Array(stations.map((row) => row[0])),
    new Float32Array(stations.flatMap((row) => row.slice(1))),
    3,
  )
  function breast(y: number, c: number, s: number) {
    longitude = Math.acos(c) / Math.PI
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
    paint.lerp(blue, 0.16 * step(y, 137, 167)).multiplyScalar(1 + 0.04 * strand)
  }
  surface(56, 64, (t, c, s) => breast(19 + 148.5 * t, c, s), true)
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
      )
    }
    vane(
      side,
      [
        [10, 106, 45],
        [-28, 104, 60],
        [-65, 86, 50],
      ],
      2.2,
      0x263261,
      0xbfeaff,
      0.28,
    )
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
          [11, 31 - i * 3, 9 + i * 4],
          [-25, 28 - i * 6, 15 + i * 4],
          [-48 - i * 4, 48 - i * 10, 8 + i * 4],
        ],
        6.7,
        0x182242,
        [0x748cff, 0x5378df, 0x749fea, 0x5959af][i],
        0.28,
        0.64,
      )
    vane(
      side,
      [
        [26, -1, 36],
        [9, -8, 46],
        [-12, 0, 43],
      ],
      2.28,
      0xb7e5ff,
      0xfbfbff,
      0.47,
    )
    vane(
      side,
      [
        [12, 18, 39],
        [-4, 21, 40],
        [-25, 19, 31],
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
      [66, 5, 6, 0.3],
    ],
    0x586480,
    0x171b30,
  )
  profile(
    [
      [41, 1, 6, 8],
      [50, 1.8, 6, 9],
      [57, 3, 6, 5],
      [65, 5, 5.6, 0.2],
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
    for (const g of parts.slice(start)) g.rotateY(side * 0.45).translate(17, 0, side * 38.8)
  }
  const eyes = joint()
  eyes.name = "blinking-eyes"
  eyes.position.y = 7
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
      const dz = toe === 2 ? 2 : toe * 9
      const line = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(-4, 4, z),
        new THREE.Vector3(x * 0.45, 2, z + 0.5 * dz),
        new THREE.Vector3(x, 2, z + dz),
      )
      part(0x51445c, 0, 0, 0, 1, 1, 1, 0, new THREE.TubeGeometry(line, 6, 1.45, 7))
      part(0x4d425a, x, 2, z + dz, 1.58, 1.59, 1.54)
      const claw = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(x - 2 * Math.sign(x), 2, z + dz),
        new THREE.Vector3(x + 4 * Math.sign(x), 3.8, z + dz),
        new THREE.Vector3(x + 6 * Math.sign(x), 0.7, z + dz),
      )
      part(0x1c1c30, 0, 0, 0, 1, 1, 1, 0, new THREE.TubeGeometry(claw, 5, 0.72, 6))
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

// Time in seconds, trajectory in the bird's local millimetres. The two
// flights have equal duration and opposite velocities. See also redSquirrel.
export function perchMotion(bird: THREE.Group) {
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
        diffuseColor.rgb*=1.+.19*tuft;
        diffuseColor.rgb+=vec3(.016,.026,.05)*max(0.,tuft);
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
      outgoingLight+=diffuseColor.rgb*(.36+.14*normal.y)+vec3(.035,.075,.12)*pow(rim,3.);
      #include <opaque_fragment>`,
        )
  }
  const up = new THREE.Vector3(),
    inverse = new THREE.Quaternion()
  return (t: number) => {
    const phase = THREE.MathUtils.euclideanModulo(t, 13.6)
    const duration = 0.18
    const u = THREE.MathUtils.clamp((phase - 3.4) / duration, 0, 1)
    const v = THREE.MathUtils.clamp((phase - 9.42) / duration, 0, 1)
    const air = 4 * (u * (1 - u) + v * (1 - v))
    const height = ((gravity * duration ** 2) / 8) * air
    // Impulse at takeoff, free flight y = g τ (T - τ) / 2, then absorption.
    const compress = (start: number) => {
      const d = Math.abs(phase - start - duration / 2) - duration / 2
      return d > 0 && d < 0.2 ? Math.sin((Math.PI * d) / 0.2) ** 2 : 0
    }
    const crouch = compress(3.4) + compress(9.42)
    // The sill slopes, and the narrow layout scales the model. Gravity
    // stays vertical in world metres in either case.
    up.set(0, 1, 0).applyQuaternion(inverse.copy(bird.quaternion).invert())
    shade.position.x = 96 * (u - v)
    hop.position.set(shade.position.x, 0, 0).addScaledVector(up, height / bird.scale.y)
    shade.scale.set(1 + 0.21 * air, 1 + 0.21 * air, 1)
    shade.material.uniforms.opacity.value = 0.56 / (1 + 1.7 * air)
    const breath = Math.sin(5.2 * t + 0.18 * Math.sin(1.67 * t))
    const dip = (s: number) => Math.max(0, Math.sin(1.46 * s)) ** 16
    const tuck = 7 * crouch + 4 * air
    feet.scale.y = 1 - tuck / 36
    body.position.y = 1.15 * breath - tuck
    const glance = (s: number) => Math.tanh(3 * Math.sin(1.25 * s) + Math.sin(3.33 * s))
    head.rotation.y = 0.32 * glance(t - 1.1) + 0.07
    head.rotation.z = 0.037 - 0.37 * dip(t) + 0.024 * breath
    head.rotation.x = 0.115 * Math.sin(1.69 * t)
    head.position.y = 123 - 3 * dip(t)
    const blink = Math.sin(0.84 * t + 0.14 * Math.sin(t) - 0.88)
    eyes.scale.y = 1 - 0.97 * Math.exp(-((blink * 19) ** 2))
    tail.rotation.z =
      0.075 - 0.29 * dip(t - 0.12) + 0.043 * Math.sin(3.51 * t) + 0.17 * air - 0.14 * crouch
    tail.rotation.y = -0.16 * head.rotation.y
    left.rotation.x =
      0.026 * breath - 0.37 * air - 0.15 * Math.max(0, Math.cos(t * 1.16 + 1.8)) ** 24
    right.rotation.x = -left.rotation.x
    left.rotation.z = right.rotation.z = -0.03 * breath + 0.06 * dip(t - 0.1) - 0.12 * air
    head.updateMatrix()
    return crouch > 0 || air > 0
  }
}

export function redSquirrel() {
  const { part, joint, feather } = animalParts()
  const rust = 0xb54213,
    gold = 0xde6923,
    cream = 0xffdc9c
  const animal = new THREE.Group()
  animal.name = "sill-squirrel"
  animal.scale.setScalar(0.001)
  part(rust, -8, 85, 0, 88, 51, 48, 1.22)
  part(cream, 22, 89, 0, 65, 32, 37, 1.34)
  for (const s of [-1, 1]) {
    part(0xc85317, -6, 47, 32 * s, 45, 40, 27, -0.42)
    part(0x8b2e13, 18, 9, 35 * s, 38, 9, 14, 0.04)
    part(gold, 42, 111, 30 * s, 39, 12, 13, -0.5)
    part(0x853114, 77, 108, 17 * s, 16, 8, 9, 0.75)
    for (let i = 0; i < 4; i++) {
      part(0x713221, 51, 5, s * (26 + 5 * i), 12, 2.6, 2.4, -0.11)
      part(0x8c431a, 83, 105 + i * 4, s * 16, 10, 2.6, 3.3, 0.45)
      feather(i % 2 ? 0xae4e21 : 0xde7932, 9 - i * 5, 68 + i * 6, 44 * s, 21, 4, 1.26)
    }
  }
  part(0x8c481c, 78, 114, 0, 18, 21, 17)
  part(0x582714, 78, 126, 0, 19, 10, 19)
  const body = joint()
  part(gold, 7, 9, 0, 50, 42, 45, -0.18)
  part(cream, 33, -7, 0, 32, 21, 31, -0.31)
  part(0x382024, 61, 0, 0, 7, 5, 10)
  for (const s of [-1, 1]) {
    part(rust, -14, 48, s * 24, 14, 32, 13, 0.24)
    part(0x6d2517, -18, 68, s * 26, 7, 24, 7, 0.31)
    part(0xef9b68, -4, 50, s * 31, 6, 18, 6, 0.23)
    part(0xffc583, 26, 9, s * 38, 13, 15, 5)
    part(0x241312, 27, 11, s * 40, 11, 12, 7)
    part(0xffffff, 30, 15, s * 46, 3, 3, 2)
    for (let i = 0; i < 5; i++) {
      feather(
        i % 2 ? rust : 0x712716,
        -18 + i * 2,
        65 + 4 * Math.sin(i * 3),
        s * (25 + i * 1.3),
        25,
        2.1,
        1.8 + i * 0.06,
      )
      const whisker = new THREE.CatmullRomCurve3([
        new THREE.Vector3(49, -4, 14 * s),
        new THREE.Vector3(56 - i * 2, i * 3 - 9, 37 * s),
        new THREE.Vector3(45 - i * 4, 6 * i - 19, 60 * s),
      ])
      part(0x6c3a2e, 0, 0, 0, 1, 1, 1, 0, new THREE.TubeGeometry(whisker, 5, 0.47, 4))
    }
  }
  const head = joint()
  head.position.set(27, 155, 0)
  const curl = new THREE.CatmullRomCurve3([
    new THREE.Vector3(),
    new THREE.Vector3(-83, 12, 0),
    new THREE.Vector3(-123, 93, 0),
    new THREE.Vector3(-102, 170, 0),
    new THREE.Vector3(-41, 202, 0),
    new THREE.Vector3(-7, 181, 0),
  ])
  const plume = new THREE.TubeGeometry(curl, 32, 1, 16)
  const p = plume.getAttribute("position")
  const v = new THREE.Vector3(),
    centre = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    const t = Math.floor(i / 17) / 32
    curl.getPointAt(t, centre)
    const radius = (1 - t) * 12 + 48 * Math.sin(Math.PI * t) ** 0.62
    v.fromBufferAttribute(p, i)
      .sub(centre)
      .multiplyScalar(radius * (1 + 0.046 * Math.cos(i * 4.8)))
      .add(centre)
    p.setXYZ(i, v.x, v.y, v.z * 0.72)
  }
  plume.computeVertexNormals()
  part(rust, 0, 0, 0, 1, 1, 1, 0, plume)
  const color = plume.getAttribute("color")
  const c = new THREE.Color(),
    chestnut = new THREE.Color(0x832710),
    tip = new THREE.Color(0xf38c40)
  for (let i = 0; i < color.count; i++) {
    c.lerpColors(chestnut, tip, 0.16 + (0.5 * i) / color.count + 0.1 * Math.sin(23.5 * i))
    color.setXYZ(i, c.r, c.g, c.b)
  }
  // Guard hairs lean with the tangent instead of forming a uniform tube.
  for (let i = 0; i < 165; i++) {
    const t = 0.16 + 0.79 * (i / 165)
    curl.getPointAt(t, centre)
    curl.getTangentAt(t, v)
    const a = i * 2.4,
      radius = 12 * (1 - t) + 46 * Math.sin(t * Math.PI) ** 0.62
    const along = radius * Math.sin(a)
    feather(
      i % 3 ? 0xbd5925 : 0xee9248,
      centre.x - v.y * along,
      centre.y + v.x * along,
      radius * 0.72 * Math.cos(a),
      17 + 6 * Math.cos(i * 7),
      3.8,
      Math.atan2(v.y, v.x) + 0.35 * Math.sin(a),
    )
  }
  const tail = joint()
  tail.position.set(-39, 53, 0)
  const shadow = contactShade()
  shadow.scale.set(1.35, 1.5, 1)
  const runner = new THREE.Group()
  runner.add(body, head, tail)
  animal.add(runner, shadow)
  return {
    animal,
    update(seconds: number) {
      // Two short ballistic bounds between feeding spots. The paws remain
      // planted throughout each rest and the shadow stays on the sill.
      const turn = Math.floor(seconds / 6.8)
      const t = seconds - 6.8 * turn
      const sign = turn % 2 ? -1 : 1
      const flight = 0.238
      let distance = 0,
        rise = 0
      for (const launch of [5.72, 6.08]) {
        const u = THREE.MathUtils.clamp((t - launch) / flight, 0, 1)
        distance += 0.39 * u
        rise += 0.5 * gravity * flight * flight * u * (1 - u)
      }
      animal.rotation.y = sign * 1.48 * (2 * THREE.MathUtils.smootherstep(t, 4.85, 5.64) - 1)
      // Step towards the lip during the turn to clear the glass with the tail.
      const facing = Math.cos(animal.rotation.y)
      animal.position.set(-2.045 + 0.048 * facing, 0.878, -0.16 + sign * (0.39 - distance))
      runner.position.y = rise * 1000
      const crouch = Math.exp(-(((t - 5.67) / 0.09) ** 2)) + Math.exp(-(((t - 6.34) / 0.1) ** 2))
      const tuck = rise / ((gravity * flight * flight) / 8)
      runner.scale.y = 1 - 0.17 * crouch - 0.13 * tuck
      runner.rotation.z = -0.24 * tuck
      tail.rotation.y = 0.26 * Math.sin(3.4 * seconds) * (0.6 + 0.4 * tuck)
      head.rotation.z =
        -0.22 + 0.09 * Math.sin(17 * seconds) + 0.23 * Math.tanh(3 * Math.sin(1.59 * seconds))
      head.rotation.y = 0.32 * Math.sin(seconds * 2.32)
      tail.rotation.z =
        0.09 * Math.sin(seconds * 2.1) + rise * 3 + 0.075 * crouch - 0.67 * facing ** 2
      shadow.scale.x = 1.35 + rise * 3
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
    c = Math.cos(a),
    drift = 0.14 * Math.sin(0.43 * seconds)
  const x = -74.85 + 2.1 * s + drift,
    z = 1010 + 1.28 * c
  const vx = 2.1 * c * speed + 0.14 * 0.43 * Math.cos(0.43 * seconds),
    vz = -1.28 * s * speed
  const ax = 2.1 * (c * accel - s * speed ** 2) - 0.43 ** 2 * drift
  const az = -1.28 * (s * accel + c * speed ** 2)
  const yaw = Math.atan2(-vz, vx)
  // The local bill axis is +X. Use signed lateral acceleration, including
  // the drift, so the bird leans into a bend and its wake stays astern.
  const stroke = 3.8 * t + 0.4 * Math.sin(0.76 * t)
  const roll = Math.atan2(vx * az - vz * ax, gravity * Math.hypot(vx, vz))
  const dip = Math.max(0, Math.sin(0.83 * t + 0.57)) ** 10
  duck.position.set(x, riverLevel(z) + 0.008 * Math.sin(stroke), z)
  duck.rotation.set(
    roll + 0.037 * Math.cos(stroke * 0.5),
    yaw,
    0.027 * Math.sin(stroke - 0.43) - 0.14 * dip,
    "YZX",
  )
  const head = duck.getObjectByName("mallard-neck")!
  head.rotation.z = -0.98 * dip + 0.044 * Math.sin(stroke - 0.95)
  head.rotation.y = 0.33 * Math.sin(1.48 * t) * (1 - dip)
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
    cz = 1006.8,
    height = 0.41,
    velocity = 2.28
  const crossing = Math.sqrt((2 * height) / gravity)
  const rate = (2 * Math.PI) / 9.3
  const slope = riverLevel(cz + 1) - riverLevel(cz)
  function swim(t: number) {
    // Follow a closed orbit underwater. Only the submerged parts blend into
    // the straight horizontal motion and free fall of the jump.
    const a = t * rate
    const angle = a + 1.365 * Math.sin(a) + 0.24 * Math.sin(2 * a)
    const angularSpeed = rate * (1 + 1.365 * Math.cos(a) + 0.48 * Math.cos(2 * a))
    const s = Math.sin(angle),
      c = Math.cos(angle)
    const u = THREE.MathUtils.clamp((Math.abs(t) - 0.32) / 0.47, 0, 1)
    const blend = THREE.MathUtils.smootherstep(u, 0, 1)
    const blendRate = (30 * u ** 2 * (1 - u) ** 2 * Math.sign(t)) / 0.47
    const z = cz + 0.54 * (1 - c) * blend
    const h = height - 0.5 * gravity * t * t
    const depth = Math.tanh(h / 0.22)
    fish.position.set(
      cx + THREE.MathUtils.lerp(velocity * t, 1.19 * s, blend),
      riverLevel(z) + (h >= 0 ? h : 0.22 * depth),
      z,
    )
    // Product rule through the two underwater joins. During the jump
    // these reduce exactly to (velocity, -g t, 0).
    const vx =
      THREE.MathUtils.lerp(velocity, 1.19 * c * angularSpeed, blend) +
      (1.19 * s - velocity * t) * blendRate
    const vz = 0.54 * (s * angularSpeed * blend + (1 - c) * blendRate)
    const vy = slope * vz - gravity * t * (h >= 0 ? 1 : 1 - depth ** 2)
    fish.rotation.set(0, Math.atan2(-vz, vx), Math.atan2(vy, Math.hypot(vx, vz)), "YXZ")
  }
  return {
    fish,
    ripples,
    update() {
      const t = THREE.MathUtils.euclideanModulo(seconds.value + 0.55, 9.3) - 4.65
      swim(t)
      ripples[0].set(cx - velocity * crossing, cz, t + crossing)
      ripples[1].set(cx + velocity * crossing, cz, t - crossing)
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
    for (let j = 0; j < 8; j++) {
      const a = (j * Math.PI) / 4,
        i = start + j,
        next = start + ((j + 1) % 8)
      const fork = swallow && z < -0.3
      positions.push(
        radius * Math.cos(a) * (fork ? 1.7 : 1),
        y + Math.min(0.068, radius * (z < -0.3 ? 0.1 : 1)) * Math.sin(a),
        fork ? -0.32 - 0.42 * Math.abs(Math.cos(a)) : z,
      )
      if (swallow && (j <= 4 || fork || z > 0.25)) colors.push(0.015, 0.028, 0.073)
      else if (swallow && z > 0.16) colors.push(0.73, 0.12, 0.04)
      else if (z > 0.25) colors.push(0.95, 0.46, 0.04)
      else colors.push(1, 0.98, 0.93)
      if (z > -0.36) indices.push(i - 8, i, next, next, next - 8, i - 8)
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
  const material = lakeMaterial(
    `
      uniform float seconds;
      in vec3 color;
      in mat4 instanceMatrix;
      out vec3 plumage, birdPoint;
      void main(){
        // Stable wing phase even as distant groups leave the instance buffer.
        float size=length(instanceMatrix[0].xyz);
        float id=floor(size*100.+.5);
        // Dynamic similarity: the beat period varies with sqrt(span / g).
        float beat=seconds*15.*inversesqrt(size)+id*2.3;
        float activeBeat=smoothstep(.04,.67,sin(seconds*1.8+id*3.1));
        vec3 p=position;
        float arm=p.z<-.3 && abs(p.x)<.24?0.:clamp(abs(p.x)-.055,0.,.305), tip=max(0.,abs(p.x)-.36);
        float a=activeBeat*.66*sin(beat), b=activeBeat*.88*sin(beat-.73);
        p.y+=arm*sin(a)+tip*sin(b);
        p.y+=activeBeat*tip*(p.z+.05)*cos(beat-.73)*.62;
        p.x+=sign(p.x)*(arm*(cos(a)-1.)+tip*(cos(b)-1.));
        vec4 point=instanceMatrix*vec4(p,1.);
        plumage=color;
        birdPoint=point.xyz;
        gl_Position=projectionMatrix*modelViewMatrix*point;
      }`,
    `in vec3 plumage, birdPoint;
      vec3 shade(){
        // Shade the actual folding wing surfaces, including in the reflection.
        vec3 n=normalize(cross(dFdx(birdPoint),dFdy(birdPoint)));
        float sun=max(dot(n,normalize(vec3(-1.,.8,-.4))),0.);
        vec3 light=mix(vec3(.08,.115,.165),vec3(.78,.84,.89),n.y*.5+.5);
        return plumage*(light+vec3(.45,.39,.3)*sun);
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

export function flights(world: THREE.Group, time: { value: number }) {
  const flock = flyingBirds(time, false)
  const swallows = flyingBirds(time, true)
  const butterflies = monarchs(time)
  const groups = [flock, swallows, butterflies]
  for (const mesh of groups) {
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
    fly(swallows, 0.265 + 0.025 * Math.cos(phase))
  }
  function flutter(x: number, y: number, z: number, r: number, phase: number, size: number) {
    const cycle = 1.43 * time.value + phase
    const a = 1.74 * time.value + phase + 0.61 * Math.sin(cycle)
    const rate = 1.74 + 0.61 * 1.43 * Math.cos(cycle)
    const accel = -0.61 * 1.43 ** 2 * Math.sin(cycle)
    const high = Math.sqrt(5)
    origin(x, y, z)
    wave("x", r, a, rate, accel)
    wave("y", 0.36 * r, 2 * a + 0.6, 2 * rate, 2 * accel)
    wave("y", 0.044, high * a + quarter, high * rate, high * accel)
    wave("z", 0.52 * r, 2 * a, 2 * rate, 2 * accel)
    wave("z", 0.18 * r, Math.SQRT2 * a + quarter, Math.SQRT2 * rate, Math.SQRT2 * accel)
    fly(butterflies, size)
  }
  const bends = [
    [0, 32, 6],
    [-31, 144, 8],
    [-95, 280, 9],
    [-158, 442, 10],
    [-195, 601, 9],
    [-169, 762, 10],
    [-122, 906, 8],
    [-71, 1025, 6],
  ]
  return {
    update(entry: THREE.Vector3, camera: THREE.PerspectiveCamera, opening: THREE.Vector3) {
      for (const mesh of groups) mesh.count = 0
      const z = camera.position.z
      if (z < 16) {
        flutter(0.57 * opening.x, opening.y + 0.23, 2.39, 0.29 * opening.x, 0.65, 1)
        flutter(-1.31, 1.69, -2.06, 0.29, 2.7, 0.88)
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
          (i % 2 ? -6 : 6) * channel,
          entry.y + 2.6 + (i % 3),
          distance,
          7 * channel,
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
