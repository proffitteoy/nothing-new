import * as THREE from "three"
import { outdoorLight, type OutdoorLight } from "./cabin-weather"
import { LAKE_LEVEL } from "./world-camera"
import { spectralParameterAt } from "./spectral-field"

// Islands, woodland and airborne wildlife have their own lighting. Keep one program
// across the studio, open lake and valley, even when the light count changes.
export function lakeMaterial(
  vertexShader: string,
  fragmentShader: string,
  seconds?: { value: number },
) {
  const linear = { value: false }
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    uniforms: seconds ? { linear, seconds } : { linear },
    vertexShader: `precision highp float;
      uniform mat4 modelMatrix, viewMatrix, modelViewMatrix, projectionMatrix;
      in vec3 position;
      ${vertexShader}`,
    fragmentShader: `precision highp float;
      uniform vec3 cameraPosition;
      uniform bool linear;
      out vec4 colour;
      #include <colorspace_pars_fragment>
      ${outdoorLight}
      ${fragmentShader}
      void main(){
        vec3 paint=shade();
        vec4 rgba=vec4(outsideColour(paint),1.);
        colour=linear?rgba:sRGBTransferOETF(rgba);
      }`,
  })
  material.onBeforeRender = (renderer) => {
    linear.value = renderer.getRenderTarget() !== null
  }
  return material
}

const step = THREE.MathUtils.smoothstep

// Linear colours from the summer panorama. Tint whole sprays, with a small
// warmer accent on the exposed tips. The atlas supplies the silhouette.
export const canopyShader = `
  vec3 canopy(float light,float warmth){
    vec3 shade=mix(vec3(.012,.05,.116),vec3(.017,.184,.167),smoothstep(.13,.47,light));
    vec3 leaf=mix(vec3(.054,.296,.151),vec3(.36,.563,.069),warmth);
    vec3 paint=mix(shade,leaf,smoothstep(.44,.69,light));
    return mix(paint,vec3(.63,.742,.125),smoothstep(.71,.94,light)*(.24+.76*warmth));
  }
`

// The same blue shadow, warm upper planes and wet margin on the island
// ledges, scanned boulders and small cobbles. Keep strokes fixed to the rock.
export const stoneShader = `
  float patchSeed(vec2 p){
    vec3 seed=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
    seed+=dot(seed,seed.yzx+33.33);
    return fract((seed.x+seed.y)*seed.z);
  }
  float washAt(vec2 p){
    vec2 cell=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(patchSeed(cell),patchSeed(cell+vec2(1.,0.)),f.x),
      mix(patchSeed(cell+vec2(0.,1.)),patchSeed(cell+1.),f.x),f.y);
  }
  float stoneWash(vec2 p){
    vec2 band=vec2(p.x+.34*p.y,p.y-.21*p.x);
    return washAt(.41*p)+.42*washAt(band*vec2(.92,2.37))-.71;
  }
  vec3 turfPaint(float light){
    vec3 turf=mix(vec3(.019,.128,.15),vec3(.091,.29,.105),smoothstep(.09,.48,light));
    return mix(turf,vec3(.356,.557,.085),smoothstep(.55,.78,light));
  }
  vec3 stonePaint(vec3 n,vec3 tint,float wash,float level){
    float light=dot(n,normalize(vec3(-1.22,.94,-.52)))+.33*wash;
    vec3 rock=mix(vec3(.055,.12,.218),vec3(.218,.316,.435),smoothstep(-.18,.15,light));
    rock=mix(rock,vec3(.451,.49,.505),smoothstep(.34,.53,light));
    rock=mix(rock,vec3(.79,.732,.576),smoothstep(.65,.81,light));
    rock*=mix(vec3(.63),vec3(1.15),smoothstep(vec3(.04),vec3(.39),tint));
    float moss=smoothstep(.52,.89,n.y)*smoothstep(.16,.39,wash)*smoothstep(.05,.42,level);
    rock=mix(rock,vec3(.27,.46,.102),moss*.8);
    return rock*mix(vec3(.36,.58,.72),vec3(1.),smoothstep(.015,.29,level+.064*wash));
  }
`

// Oblique contacts between the bedrock units, sampled by the cliff mesh
// and by individual boulders and pebbles in the same channel coordinates.
export function rockBelt(x: number, z: number) {
  return (
    Math.sin(0.024 * z + 0.037 * x + 0.8 * Math.cos(0.014 * z)) +
    0.46 * Math.cos(0.057 * x - 0.011 * z)
  )
}

// Longitudinal coordinate in metres, measured upstream from the lake inlet.
// The same relative water level, drainage and relief govern both deposits
// and recruitment. This is a synthetic eastern Sierra basin, not a survey.
export function depositAt(x: number, z: number, above: number) {
  const delta = step(z, -110, -75) * (1 - step(z, -8, 36))
  const floodplain = step(z, 854, 926) * (1 - step(z, 1080, 1160))
  const lowland = Math.max(delta, floodplain)
  const scour = step(z, 1080, 1280) + 0.75 * step(z, 804, 837) * (1 - step(z, 850, 891))
  const wet = 1 - step(above, 0.08, 0.68 + lowland * 0.32)
  const belt = rockBelt(x, z)
  const rock = belt < -0.42 ? "hornfels" : belt > 0.83 ? "marble" : "granite"
  const wear =
    z < -110
      ? 0.12 + 0.18 * wet
      : THREE.MathUtils.clamp(0.12 + 0.58 * wet + 0.24 * lowland - 0.42 * scour, 0.04, 0.95)
  return { rock, wear, wet, lowland, delta, scour } as const
}

export function valleySite(x: number, z: number, above: number, slope: number) {
  const { delta, lowland, wet, scour } = depositAt(x, z, above)
  const drain = step(slope, 0.16, 0.82)
  const soil = (1 - drain) * (1 - 0.72 * scour) * step(above, 0.015, 0.16)
  const grove =
    0.5 +
    0.24 * Math.sin(x * 0.19 + z * 0.112) +
    0.18 * Math.cos(z * 0.27 - x * 0.08) +
    0.08 * Math.sin(x * 0.57 - z * 0.47)
  const cover = soil * (0.21 + 0.57 * lowland + 0.2 * wet + 0.43 * grove)
  const plant =
    above < 0.055 || slope > 0.82
      ? null
      : above < 0.19 + 0.17 * grove
        ? "willow"
        : above < 0.36 + 0.23 * grove || (delta > 0.5 && above < 0.75)
          ? "alder"
          : lowland > 0.45 || (slope < 0.31 && grove > 0.47)
            ? "aspen"
            : "pine"
  return { plant, cover, wet, lowland } as const
}

type Species = NonNullable<ReturnType<typeof valleySite>["plant"]>

// The two windows are close enough to see individual branch forks. A leader
// with a flared foot carries swept limbs and their smaller, paired shoots.
function windowTree(pine: boolean) {
  let seed = pine ? 981 : 1023
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const xyz: number[] = [],
    rgb: number[] = [],
    uv: number[] = [],
    triangles: number[] = []
  const up = new THREE.Vector3(0, 1, 0)
  const radial = (a: number) => new THREE.Vector3(Math.sin(a), 0, Math.cos(a))

  // Negative U identifies aspen bark, pine bark and wood respectively.
  // Store the local bark normal in the same attribute as the leaf pigment.
  function limb(points: THREE.Vector3[], radii: number[], sides: number, kind = -3) {
    const normal = new THREE.Vector3(1, 0, 0)
    for (const [i, p] of points.entries()) {
      const axis = (points[i + 1] ?? p)
        .clone()
        .sub(points[i - 1] ?? p)
        .normalize()
      if (!i && Math.abs(axis.x) > 0.95) normal.set(0, 0, 1)
      const across = new THREE.Vector3().crossVectors(axis, normal).normalize()
      normal.crossVectors(across, axis).normalize()
      const base = xyz.length / 3
      for (let j = 0; j < sides; j++) {
        const a = (2 * Math.PI * j) / sides
        const n = normal.clone().multiplyScalar(Math.cos(a)).addScaledVector(across, Math.sin(a))
        n.toArray(rgb, rgb.length)
        p.clone().addScaledVector(n, radii[i]).toArray(xyz, xyz.length)
        uv.push(kind, p.y)
        if (i) {
          const v = base + j,
            next = base + ((j + 1) % sides)
          triangles.push(v - sides, next - sides, v, v, next - sides, next)
        }
      }
    }
  }

  // Fold each spray about its own stem. Roll the whole frame together so
  // even a vertical shoot retains its width when viewed obliquely.
  function spray(
    p: THREE.Vector3,
    yaw: number,
    pitch: number,
    size: number,
    light: number,
    needles = pine,
  ) {
    const dir = radial(yaw).multiplyScalar(Math.cos(pitch)).addScaledVector(up, Math.sin(pitch))
    const across = radial(yaw + Math.PI / 2).applyAxisAngle(
      dir,
      (random() - 0.5) * (needles ? 1.77 : 2.5),
    )
    const face = new THREE.Vector3().crossVectors(dir, across)
    const bend = needles ? 0.12 + random() * 0.2 : 0.08 + random() * 0.27
    const base = xyz.length / 3
    for (let row = 0; row <= 2; row++) {
      const t = row * 0.5
      for (let col = -1; col <= 1; col++) {
        p.clone()
          .addScaledVector(dir, size * (t - 0.12 * col * col))
          .addScaledVector(across, size * 0.52 * col)
          .addScaledVector(face, -size * (0.105 * col * col + bend * t * t))
          .toArray(xyz, xyz.length)
        rgb.push(light, t, needles ? 0 : 1)
        // The cut stems on the 896px atlas are off-centre at their bases.
        const u =
          !row && !col ? (needles ? 665 : 207.5) / 896 : (needles ? 0.75 : 0.25) + 0.242 * col
        uv.push(u, (needles ? 0.005 : 0.505) + 0.49 * t)
        const v = base + row * 3 + col + 1
        if (row && col > -1) triangles.push(v - 4, v - 3, v, v - 4, v, v - 1)
      }
    }
  }
  const radius = pine ? 0.021 : 0.012
  const heights = [
    -0.036,
    0,
    0.035,
    0.09,
    ...Array.from({ length: 15 }, (_, i) => 0.15 + 0.06 * i),
    1,
  ]
  const trunk = heights.map((y) => {
    const t = Math.max(0, y)
    if (!pine)
      return new THREE.Vector3(
        0.065 * t + 0.019 * Math.sin(10 * t) + 0.006 * Math.sin(25 * t),
        y,
        0.025 * Math.sin(7 * t) - 0.012 * Math.sin(15 * t),
      )
    return new THREE.Vector3(
      0.039 * t + 0.012 * Math.sin(13 * t) * t,
      y,
      0.008 * Math.sin(18 * t) * t,
    )
  })
  limb(
    trunk,
    heights.map(
      (y) => radius * (0.08 + 0.92 * (1 - Math.max(y, 0)) ** 0.74 + 0.88 * (1 - step(y, 0, 0.066))),
    ),
    12,
    pine ? -2 : -1,
  )
  const limbs = pine ? 55 : 26
  for (let i = 0; i < limbs; i++) {
    // Whorls of descending pine branches, ascending alternate aspen forks.
    const f = pine ? (Math.floor(i / 5) + random() * 0.65) / 11 : (i + random() * 0.52) / limbs
    const y = pine ? 0.17 + 0.83 * f : 0.19 + 0.766 * f
    const j = heights.findIndex((h) => h > y)
    const root = trunk[j - 1]
      .clone()
      .lerp(trunk[j], (y - heights[j - 1]) / (heights[j] - heights[j - 1]))
    const a = i * (pine ? 1.38 : 2.4) + 0.47 * random()
    const length =
      (pine
        ? 0.204 * (1.04 - f) ** 0.78
        : 0.18 * (0.62 + 0.38 * Math.sin(Math.PI * f)) * (1 - 0.69 * f * f)) *
      (0.78 + 0.43 * random())
    const lift = pine
      ? -0.045 + 0.063 * f + 0.05 * random()
      : (0.048 + 0.125 * random()) * (1 - 0.79 * f * f)
    const mid = root
      .clone()
      .addScaledVector(radial(a), 0.51 * length)
      .addScaledVector(up, lift * (pine ? 0.82 : 0.72))
    const tip = root
      .clone()
      .addScaledVector(radial(a + (random() - 0.5) * 0.38), length)
      .addScaledVector(up, lift)
    const r = (pine ? 0.005 : 0.0045) * (1 - 0.65 * f)
    limb([root, mid, tip], [r, 0.57 * r, 0.16 * r], 4, !pine && i % 4 === 0 ? -1 : -3)
    const size =
      (pine ? 0.115 * (1 - 0.61 * f) : 0.073 * (1 - 0.35 * f * f)) * (0.85 + 0.35 * random())
    const sun = random()
    for (const sign of [-1, 1]) {
      const origin = sign === 1 ? mid : root.clone().lerp(mid, 0.61)
      const yaw = a + sign * (0.57 + random() * 0.78)
      const fork = origin
        .clone()
        .addScaledVector(radial(yaw), length * 0.36)
        .addScaledVector(up, pine ? 0.006 : 0.065 * (random() - 0.4))
      limb([origin, fork], [r * 0.5, r * 0.13], 3)
      // Young twigs hang below the sunlit leader, in loose, uneven curtains.
      const droop = pine ? 0 : (0.36 + random()) * (1 - 0.67 * f)
      spray(origin, yaw + sign * 0.3, pine ? 0.11 : 0.48 - droop, size * 0.85, sun * 0.75)
      spray(fork, yaw, pine ? 0.17 : -droop, size, random())
      spray(fork, yaw + sign * 1.21, pine ? 0.38 : 0.21 - droop, size * 0.78, sun)
    }
    for (const sign of [-1, 1])
      spray(tip, a + sign * 0.56, pine ? 0.22 + 0.36 * f : 0.45 + random(), size, sun)
    spray(mid, a, pine ? 0.4 : 1.24, size * 0.93, random())
  }
  // An upright terminal shoot, then exposed buttress roots and the low
  // ground cover that breaks up the junction with the painted bank.
  for (let i = 0; i < 5; i++) spray(trunk.at(-2)!, i * 2.4, 1.14, 0.048, 0.92)
  for (let i = 0; i < 7; i++) {
    const a = i * 0.898 + random() * 0.39
    const elbow = radial(a).multiplyScalar(0.031).setY(0.012)
    const toe = radial(a + 0.17)
      .multiplyScalar(0.074)
      .setY(-0.028)
    limb([trunk[2], elbow, toe], [radius * 0.65, radius * 0.44, 0.002], 4)
    for (let j = 0; j < 4; j++) {
      const p = radial(a + 0.4 * random())
        .multiplyScalar(0.028 + 0.043 * random())
        .setY(-0.013)
      spray(
        p,
        a + j * 1.68,
        0.65 + random() * 0.8,
        0.049 + 0.048 * random(),
        0.6 + random() * 0.4,
        false,
      )
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(xyz, 3))
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(rgb, 3))
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(triangles)
  geometry.setDrawRange(0, triangles.length)
  return { geometry, full: triangles.length, cuts: [] }
}

// Boughs follow the local branch frame, including the drooping pine tips.
// Each texture quadrant contains one spray, not a whole tree.
function crown(species: Species, distant: boolean) {
  let state = { willow: 172, alder: 633, pine: 981, aspen: 1023 }[species]
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  const xyz: number[] = [],
    rgb: number[] = [],
    uv: number[] = [],
    triangles: number[] = [],
    silhouettes: number[] = []
  // Keep both lists in branch order. A single draw can then take the tail
  // of the fine list and the matching head of the coarse list.
  const cuts = [[0, 0]]
  const paint = new THREE.Color()
  const pine = species === "pine",
    shrub = species === "willow",
    white = species === "aspen"
  const bark = white ? 0xc4bfa6 : pine ? 0x5e422f : 0x644e34
  function stem(
    x: number,
    y: number,
    z: number,
    tx: number,
    ty: number,
    tz: number,
    r: number,
    top: number,
  ) {
    const k = xyz.length / 3
    const n = r < 0.007 ? 3 : 5
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n,
        dx = Math.cos(a),
        dz = Math.sin(a)
      xyz.push(x + dx * r, y, z + dz * r, tx + dx * top, ty, tz + dz * top)
      uv.push(-1, 0, -1, 1)
      paint
        .setHex(bark)
        .multiplyScalar(0.48 - 0.19 * dx)
        .toArray(rgb, rgb.length)
      paint
        .setHex(bark)
        .multiplyScalar(0.76 - 0.27 * dx)
        .toArray(rgb, rgb.length)
      const j = k + 2 * i,
        next = k + 2 * ((i + 1) % n)
      triangles.push(j, j + 1, next, next, j + 1, next + 1)
      if (distant && r >= 0.007) silhouettes.push(j, j + 1, next, next, j + 1, next + 1)
    }
  }
  const stems = pine || white ? 1 : shrub ? 6 : 4
  const boughs = pine ? 37 : white ? 29 : shrub ? 5 : 7
  for (let j = 0; j < stems; j++) {
    const spread = stems === 1 ? 0.038 : shrub ? 0.43 : 0.22
    const angle = j * 2.4
    const tx = spread * Math.cos(angle),
      tz = spread * Math.sin(angle)
    const top = j === 0 ? 0.97 : 0.53 + 0.31 * random()
    const radius = shrub ? 0.017 : white ? 0.012 : 0.016
    if (stems === 1) {
      stem(0, -0.04, 0, tx * 0.08, 0.09, tz * 0.08, 1.72 * radius, 0.9 * radius)
      stem(
        tx * 0.08,
        0.09,
        tz * 0.08,
        tx * 0.46,
        0.55 * top,
        tz * 0.46,
        0.9 * radius,
        0.64 * radius,
      )
    } else stem(0, -0.06, 0, tx * 0.46, 0.55 * top, tz * 0.46, radius, 0.64 * radius)
    stem(tx * 0.46, 0.55 * top, tz * 0.46, tx, top, tz, 0.64 * radius, 0.002)
    for (let i = 0; i < boughs; i++) {
      const f = (i + 0.8) / boughs
      const a = 2.4 * i + angle + random() * 0.83
      const y =
        top * ((pine ? 0.19 : white ? 0.29 : 0.17) + (pine ? 0.81 : white ? 0.71 : 0.83) * f)
      const reach =
        (pine
          ? 0.196 * (1.18 - f) ** 0.69
          : (shrub ? 0.31 : 0.165) * Math.sin(Math.PI * 0.93 * f) ** 0.53) *
        (0.69 + 0.47 * random())
      const dx = reach * Math.sin(a),
        dz = reach * Math.cos(a)
      const x = (tx * y) / top,
        z = (tz * y) / top
      const lift = pine ? -0.026 + 0.074 * random() : 0.029 + random() * 0.106
      if (white || pine)
        stem(x, y - lift, z, x + dx * 0.8, y - 0.2 * lift, z + dz * 0.8, 0.004, 0.001)
      const sprays = white ? 3 : 2
      for (let k = 0; k < sprays; k++) {
        const q = (k / sprays) * (white || pine ? 1 : 0.39)
        const yaw = a + (random() - 0.5) * 1.7
        const w =
          (pine ? 0.16 * (1.34 - f) : shrub ? 0.44 : white ? 0.19 : 0.26) *
          (0.74 + 0.41 * random()) *
          (white ? 0.83 : 1.06)
        const up = pine ? 0.04 + 0.67 * random() : 0.36 + 0.63 * random()
        const twist = (random() - 0.5) * (pine ? 1.65 : 2.57)
        const curl = shrub ? 0.64 : pine ? 0.39 : 0.09 + 0.2 * random()
        const spread = Math.sqrt(1 - up * up)
        const shade = (0.56 + 0.46 * f) * (0.69 + 0.58 * random())
        const b = xyz.length / 3
        const segments = 2
        // Below a few pixels per spray retain its tip, bend and outer
        // silhouette. Reuse the exact vertices and alpha mask in both passes.
        if (distant)
          silhouettes.push(
            b,
            b + 2,
            b + 4,
            b + 2,
            b + 8,
            b + 4,
            b + 8,
            b + 6,
            b + 4,
            b + 6,
            b,
            b + 4,
          )
        for (let row = 0; row <= segments; row++) {
          const t = row / segments
          for (let col = -1; col <= 1; col++) {
            const d = w * (spread * t - 0.16 * col * col),
              side = w * 0.52 * col * Math.cos(twist)
            xyz.push(
              x + q * dx + Math.sin(yaw) * d + Math.cos(yaw) * side,
              y -
                lift * (1 - q) +
                w * (up * t - curl * t * t - 0.08 * col * col + 0.52 * col * Math.sin(twist)),
              z + q * dz + Math.cos(yaw) * d - Math.sin(yaw) * side,
            )
            const l = shade * (0.57 + 0.52 * t)
            rgb.push(l * (pine ? 0.69 : 0.73), l * (pine ? 0.95 : 0.79), l * (pine ? 1.34 : 0.81))
            uv.push(
              (pine || species === "alder" ? 0.75 : 0.25) + 0.242 * col,
              (white || species === "alder" ? 0.505 : 0.005) + 0.49 * t,
            )
            const v = b + row * 3 + col + 1
            if (row && col > -1) triangles.push(v - 4, v - 3, v, v - 4, v, v - 1)
          }
        }
      }
      if (distant) cuts.push([triangles.length, silhouettes.length])
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(xyz, 3))
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(rgb, 3))
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(triangles.concat(silhouettes))
  geometry.setDrawRange(0, triangles.length)
  return { geometry, full: triangles.length, cuts }
}

export const coveProjection = `
  uniform vec3 uTwilight;
  vec3 coveLight(vec3 hill){
    hill=mix(hill,hill*vec3(.51,.57,.64)+vec3(.06,.09,.13),uWeather.x);
    hill=mix(hill,hill*vec3(1.,.7,.52)+vec3(.18,.046,.01),uTwilight.x*(1.-uWeather.x));
    return mix(hill,hill*vec3(.14,.25,.49)+vec3(.018,.041,.092),uTwilight.y)*sqrt(uTwilight.z);
  }
  vec2 coveUV(vec3 sight){
    vec3 d=normalize(sight);
    float pitch=asin(clamp(d.y,-1.,1.));
    // The desk looks along the path. Widen its field on both axes while
    // keeping the lake, rocks and trail continuous through the side window.
    float yaw=-atan(d.z,-d.x);
    float trail=smoothstep(.96,1.98,yaw);
    // The treeline sits behind the trees. Account for the distance from
    // the eye to that bank so the scene opens up as the eye draws near.
    float range=1.-clamp(dot(cameraPosition.xz,d.xz)/8.,-.45,.34);
    float height=d.y*range*mix(1.04,.79,smoothstep(-.3,.16,pitch));
    vec2 st=vec2(.228+.334*yaw+.166*trail,.516+height);
    // Leave room for both oblique shorelines and the high canopy.
    vec2 centre=clamp(st,vec2(.18,.125),vec2(.86,.927));
    vec2 offset=st-centre;
    vec2 margin=mix(centre,1.-centre,step(vec2(0.),offset));
    return centre+offset*margin/(margin+abs(offset));
  }`

// Rings, horizontal lenticels and old knots stay on the stem in the wind.
const windowBark = `
  float grain(vec2 p) {
    vec3 a=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
    a+=dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
  }
  vec3 bark(vec3 n,vec2 stem,float id){
    n=normalize(n);
    float sun=dot(n,vec3(-.84,.42,.17));
    float v=stem.y;
    float dapple=.16*sin(67.*v+id*8.)+.08*sin(174.*v+3.*n.x);
    float light=smoothstep(-.11,.34,sun+dapple);
    float foot=smoothstep(-.014,.092,v);
    if(stem.x< -2.5)
      return mix(vec3(.04,.025,.036),vec3(.29,.125,.044),light)*(.36+.64*foot);
    float a=atan(n.z,n.x)*.159155+.5;
    if(stem.x< -1.5){
      vec2 p=vec2(a*32.+.25*sin(78.*v+35.*a)+.13*sin(142.*v),v*19.);
      p.y+=grain(vec2(floor(p.x),id));
      float plate=grain(floor(p));
      float groove=smoothstep(.38,.5,abs(fract(p.x)-.5));
      return mix(vec3(.047,.038,.077),vec3(.50,.166,.065),light)
          *(.42+.74*plate+.14*grain(floor(p*3.))-.32*groove)*(.32+.68*foot);
    }
    vec3 ivory=mix(vec3(.19,.35,.61),vec3(.74,.84,.95),smoothstep(-.54,-.29,sun+dapple));
    ivory=mix(ivory,vec3(1.,.94,.73),light);
    vec2 p=vec2(4.*a+id,v*92.+.14*sin(19.*a+v*58.));
    p.x+=grain(vec2(floor(p.y),id));
    float chip=grain(floor(p));
    vec2 q=fract(p)-.5;
    q.y+=.48*(grain(floor(p)+3.)-.5)+q.x*(.86-chip);
    float fleck=smoothstep(.41,.83,chip)*(1.-smoothstep(.16,.39,abs(q.x)+3.4*abs(q.y)));
    vec2 k=vec2(3.*a+id,v*29.+.19*sin(a*23.+id*27.));
    k.x+=grain(vec2(floor(k.y),id));
    vec2 s=fract(k)-.5;
    s.y+=.47*abs(s.x)+.08*(chip-.5);
    float peel=grain(floor(k))+.32*(1.-smoothstep(0.,.2,v));
    float scar=1.-smoothstep(.13,.22,abs(s.x)*.47+abs(s.y)*1.3+.07*chip);
    scar*=smoothstep(.51,.83,peel);
    float mottling=grain(floor(p*vec2(1.7,.66)));
    float shadow=smoothstep(-.7,.34,sun+dapple+.25*mottling);
    ivory*=mix(vec3(.52,.67,.92),vec3(1.),shadow);
    ivory*=.9+.09*mottling+.06*sin(71.*a+v*39.);
    return mix(vec3(.042,.068,.057),mix(ivory,vec3(.035,.046,.091),.85*max(fleck,scar)),foot);
  }`

// In the study only rays through the two physical openings can reach the
// landward terrace. Keep the room's short far plane when orbiting the desk.
export const aperture = `
  bool throughWindow(vec3 p){
    vec3 ray=p-cameraPosition;
    if(ray.x<-.001){
      vec3 hit=cameraPosition+ray*((-2.295-cameraPosition.x)/ray.x);
      if(p.x< -2.295 && cameraPosition.x> -2.295 && abs(hit.z-.1)<1.63 && abs(hit.y-1.8)<1.03) return true;
    }
    if(ray.z<-.001){
      vec3 hit=cameraPosition+ray*((-1.716-cameraPosition.z)/ray.z);
      if(p.z< -1.716 && cameraPosition.z> -1.716 && abs(hit.x+.99)<.83 && abs(hit.y-1.92)<.75) return true;
    }
    return false;
  }`

export function woodland(
  time: { value: number },
  atlas: { value: THREE.Texture | null },
  light: OutdoorLight,
  cabin = false,
) {
  const plots = new Map<Species, THREE.Matrix4[]>()
  function plant(kind: Species, x: number, y: number, z: number, height: number, seed: number) {
    let row = plots.get(kind)
    if (!row) plots.set(kind, (row = []))
    const { u, v } = spectralParameterAt(seed)
    const width = height * (0.71 + 0.64 * u) * (cabin && kind === "pine" ? 1.16 : 1)
    const matrix = new THREE.Matrix4().makeRotationY(Math.PI * 2 * v)
    matrix.scale(new THREE.Vector3(width, height, width)).setPosition(x, y, z)
    row.push(matrix)
  }
  function build(islandRadius = 0) {
    const group = new THREE.Group()
    const material = lakeMaterial(
      `
        uniform float seconds;
        in mat4 instanceMatrix;
        in vec3 color; in vec2 uv;
        out vec3 world, pigment; out vec2 leaf;
        out float crownLight, vigour;
        void main(){
          float id=dot(instanceMatrix[3].xz,vec2(.83,.49));
          vec3 branch=position;
          // Bend the leader, then vary exposure along the crown without
          // detaching branch collars or lifting the root off its triangle.
          float rise=max(0.,branch.y);
          branch.xz*=1.+.15*sin(8.2*rise+id)+.08*sin(17.8*rise-id);
          branch.xz+=rise*rise*vec2(.083*sin(id*1.39),.064*cos(id*.59));
          branch.y+=rise*.23*dot(position.xz,vec2(sin(id),cos(id)));
          vec4 p=modelMatrix*instanceMatrix*vec4(branch,1.);
          float gust=.52*sin(seconds*1.47+p.x*.38+.22*p.z)+.31*sin(.64*seconds+p.z*.27)+.17*sin(seconds*3.24+p.y*1.4);
          p.xz+=vec2(1.,.42)*gust*position.y*position.y*min(.19,.023*length(instanceMatrix[1].xyz));
          #ifdef CABIN_TREES
            // Green is distance from the spray joint. Keep its base fixed.
            if(uv.x>0.) p.xy+=vec2(.012,.017)*color.g*gust*sin(seconds*4.7+id+8.*p.y+color.r*5.);
            pigment=uv.x<0.?normalize(mat3(modelMatrix*instanceMatrix)*color):color;
          #else
            pigment=uv.x<0.?color*(.18+.82*smoothstep(.01,.34,rise)):color;
          #endif
          world=p.xyz; leaf=uv;
          vec3 side=mat3(modelMatrix*instanceMatrix)*vec3(position.x,0.,position.z);
          float west=dot(side.xz,vec2(-.92,-.39))/max(.01,length(side.xz));
          vigour=.5+.5*sin(id*.63);
          crownLight=.043+.382*rise+.148*west+.103*sin(id);
          gl_Position=projectionMatrix*viewMatrix*p;
        }`,
      `
        in vec3 world,pigment; in vec2 leaf;
        in float crownLight, vigour;
        uniform sampler2D boughs;
        ${canopyShader}
        ${cabin ? aperture + windowBark : ""}
        vec3 shade(){
          ${cabin ? "if(!throughWindow(world)) discard;" : ""}
          float d=length(world-cameraPosition);
          vec4 spray=texture(boughs,leaf,.15);
          vec3 col;
          if(leaf.x<0.){
            #ifdef CABIN_TREES
              col=bark(pigment,leaf,vigour);
            #else
              col=(pigment*vec3(.87,.96,1.18)+vec3(.013,.02,.036))*(.21+.91*smoothstep(.01,.48,crownLight));
            #endif
          }else{
            if(spray.a<.31-.10*smoothstep(55.,180.,d)) discard;
            #ifdef CABIN_TREES
              float aspen=pigment.b;
              float warmth=.19+.48*aspen+.19*vigour;
              float tone=.038+.68*crownLight+.255*pigment.r+.29*pigment.g+.75*(spray.g-.37)+.008*aspen;
              col=canopy(tone,warmth)*(.52+.71*spray.g+.14*spray.a);
              col=mix(col,vec3(.87,.88,.19),aspen*.63*smoothstep(.85,1.12,tone));
            #else
              float warmth=.055+.23*(1.-step(.5,leaf.x))+.16*step(.5,leaf.y)+.24*vigour;
              float tone=crownLight+.24*pigment.g+.37*spray.g+.032*warmth-.11;
              col=canopy(tone,warmth)*(.54+.58*spray.g+.22*spray.a);
            #endif
          }
          col*=mix(vec3(1.),vec3(.49,.62,.77),uWeather.x);
          float haze=.72*(1.-exp(-d*${cabin ? ".005" : ".00165"}));
          ${!cabin && !islandRadius ? "haze=mix(haze,.82,smoothstep(145.,415.,d));" : ""}
          col=mix(col,vec3(.129,.335,.594),haze);
          return col;
        }`,
      time,
    )
    material.uniforms.boughs = atlas
    if (cabin) material.defines.CABIN_TREES = 1
    Object.assign(material.uniforms, light)
    for (const [kind, matrices] of plots) {
      const { geometry, full, cuts } = cabin
        ? windowTree(kind === "pine")
        : crown(kind, islandRadius > 0)
      const batch = new THREE.InstancedMesh(geometry, material, matrices.length)
      batch.name = kind + "-stand"
      for (const [i, m] of matrices.entries()) batch.setMatrixAt(i, m)
      if (cabin) batch.frustumCulled = false
      if (cuts.length > 1) {
        const centre = new THREE.Vector3()
        const height = matrices.reduce((h, m) => Math.max(h, m.elements[5]), 0)
        batch.onBeforeRender = (_renderer, _scene, camera) => {
          const distance = centre
            .setFromMatrixPosition(batch.matrixWorld)
            .distanceTo(camera.position)
          const limit = (islandRadius + height * 19) * batch.matrixWorld.getMaxScaleOnAxis()
          const blend = step(distance / limit, 0.8, 1.19)
          const [start, coarse] = cuts[Math.round(blend * (cuts.length - 1))]
          geometry.setDrawRange(start, full - start + coarse)
        }
      }
      group.add(batch)
    }
    return group
  }
  return { plant, build }
}

// A small bedrock bench rises behind the desk and drops to the west.
// Project the panorama from the standing eye onto the near slope; at the
// perimeter it rejoins the far field. Both windows see the same geometry.
export function cabinTerrace(
  time: { value: number },
  atlas: { value: THREE.Texture | null },
  cove: { value: THREE.Texture | null },
  uWeather: { value: THREE.Vector3 },
  uTwilight: { value: THREE.Vector3 },
) {
  function relief(x: number, z: number) {
    const cut = step(-x + 0.85 * z, 3, 68)
    return (
      -0.18 +
      0.84 * step(-z, 3, 13) +
      (LAKE_LEVEL - 2) * cut +
      0.13 * Math.sin(x * 0.94) * Math.cos(0.68 * z)
    )
  }
  const trees = woodland(time, atlas, { uWeather, uTwilight }, true)
  const ground = new THREE.PlaneGeometry(28, 22, 84, 66)
  ground.rotateX(-Math.PI / 2).translate(-4, 0, -6)
  const vertices = ground.getAttribute("position")
  const shade = new Float32Array(vertices.count)
  for (let i = 0; i < vertices.count; i++)
    vertices.setY(i, relief(vertices.getX(i), vertices.getZ(i)))
  // Keep the sightline across the cove clear, with the nearest stand on the
  // rocky corner and the second on the higher side of the trail.
  for (const [i, [x, z, h]] of [
    [-4.7, -5.3, 7.2],
    [0.3, -5.85, 5.8],
    [-6.7, -4, 7.2],
    [2.6, -6.3, 6.9],
    [-2.3, -8.6, 7.4],
    [-8.6, 3.82, 6.75],
  ].entries()) {
    const y = relief(x, z)
    const slope = Math.hypot(
      relief(x + 0.5, z) - relief(x - 0.5, z),
      relief(x, z + 0.5) - relief(x, z - 0.5),
    )
    const site = valleySite(x, z - 1430, y - LAKE_LEVEL, slope)
    if (!site.plant) continue
    trees.plant(site.plant, x, y, z, h, i)
    for (let j = 0; j < vertices.count; j++) {
      const dx = vertices.getX(j) - x,
        dz = vertices.getZ(j) - z
      shade[j] = Math.max(shade[j], 1 - step(dx * dx + dz * dz, 0, 1.16))
    }
  }
  ground.setAttribute("shade", new THREE.BufferAttribute(shade, 1))
  const terrace = trees.build()
  terrace.name = "cabin-terrace"
  // The lake painting extends to the bottom of the side window. Bring the
  // near lip of the bank in front of it where the pine meets the hillside.
  const ledge = lakeMaterial(
    `
      in vec3 normal;
      in mat4 instanceMatrix;
      out vec3 world, face;
      void main(){
        world=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
        face=normalize(normal / vec3(1.,.57,.89));
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    `
      in vec3 world, face;
      ${aperture}
      ${stoneShader}
      vec3 shade(){
        vec3 n=normalize(cross(dFdx(world),dFdy(world)));
        if(!throughWindow(world)) discard;
        float wash=stoneWash(world.xz*13.);
        vec3 rock=stonePaint(normalize(n+face),vec3(.4),wash,.55);
        float moss=smoothstep(.74,.89,face.y+.32*wash);
        return mix(rock,turfPaint(.57+.46*wash),moss)*(.55+.45*smoothstep(.04,.55,face.y));
      }`,
  )
  Object.assign(ledge.uniforms, { uWeather, uTwilight })
  const stones = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), ledge, 12)
  stones.name = "pine-outcrop"
  for (let i = 0; i < stones.count; i++) {
    const x = -6.48 + 0.85 * Math.sin(i * 2.4),
      z = 1.92 + i * 0.25
    const w = 0.33 + 0.15 * Math.cos(i * 1.85)
    stones.setMatrixAt(
      i,
      new THREE.Matrix4().makeScale(w, 0.57 * w, 0.89 * w).setPosition(x, relief(x, z) - 0.04, z),
    )
  }
  terrace.add(stones)
  const soil = new THREE.Mesh(
    ground,
    new THREE.ShaderMaterial({
      toneMapped: false,
      uniforms: { cove, uWeather, uTwilight },
      vertexShader: `
      attribute float shade;
      varying float contact;
      varying vec3 world;
      void main(){
        contact=shade;
        world=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: `
      uniform sampler2D cove;
      uniform vec3 uWeather;
      varying float contact;
      varying vec3 world;
      ${aperture}
      ${coveProjection}
      ${stoneShader}
      void main(){
        if(!throughWindow(world)) discard;
        float blend=(1.-smoothstep(6.,14.,length(world)))*smoothstep(-8.,-3.,world.x-world.z);
        vec3 origin=mix(cameraPosition,vec3(0.,1.68,0.),.38*blend);
        vec3 field=texture2D(cove,coveUV(world-origin)).rgb;
        if(world.z>0.){
          float wash=stoneWash(world.xz*9.);
          float bank=smoothstep(.94,1.65,world.z+.36*wash)*smoothstep(-10.,-8.,world.x);
          field=mix(field,sqrt(turfPaint(.46+.49*wash)),bank);
        }
        // A steep orbit looks straight down at the near bank. Its soil and
        // trail have metre-scale texture even below the panorama's bottom row.
        float down=smoothstep(.39,.72,normalize(cameraPosition-world).y);
        if(down>0.){
          float wash=stoneWash(world.xz*5.);
          float grit=stoneWash(world.xz*29.);
          float trail=abs(world.x+.9+.45*sin(world.z*.76)+.26*wash);
          vec3 turf=sqrt(turfPaint(.48+.49*wash+.22*grit));
          vec3 sand=vec3(.8,.68,.5)+.18*wash+.12*grit;
          field=mix(field,mix(sand,turf,smoothstep(.46,.82,trail)),down);
        }
        field=mix(field,vec3(.085,.22,.19),.88*contact);
        gl_FragColor=vec4(coveLight(field),1.);
      }`,
    }),
  )
  soil.name = "cabin-woodland-floor"
  terrace.add(soil)
  return terrace
}
