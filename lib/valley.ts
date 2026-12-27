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
    vec3 shade=mix(vec3(.007,.031,.072),vec3(.013,.114,.106),smoothstep(.13,.47,light));
    vec3 leaf=mix(vec3(.042,.236,.117),vec3(.29,.482,.061),warmth);
    vec3 paint=mix(shade,leaf,smoothstep(.39,.73,light));
    return mix(paint,vec3(.65,.78,.144),smoothstep(.72,1.02,light)*(.25+.75*warmth));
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
    vec3 turf=mix(vec3(.015,.078,.089),vec3(.065,.216,.096),smoothstep(.09,.48,light));
    return mix(turf,vec3(.322,.464,.075),smoothstep(.53,.87,light));
  }
  vec3 stonePaint(vec3 n,vec3 tint,float wash,float level){
    float light=dot(n,normalize(vec3(-1.22,.94,-.52)))+.33*wash;
    vec3 rock=mix(vec3(.055,.12,.218),vec3(.218,.316,.435),smoothstep(-.18,.15,light));
    rock=mix(rock,vec3(.451,.49,.505),smoothstep(.34,.53,light));
    rock=mix(rock,vec3(.71,.672,.524),smoothstep(.65,.86,light));
    rock*=mix(vec3(.63),vec3(1.15),smoothstep(vec3(.04),vec3(.39),tint));
    float moss=smoothstep(.41,.86,n.y)*smoothstep(.08,.37,wash)*smoothstep(.05,.42,level);
    rock=mix(rock,vec3(.14,.26,.056),moss*.86);
    return rock*mix(vec3(.17,.32,.43),vec3(1.),smoothstep(.035,.48,level+.13*wash));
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

// Boughs follow the local branch frame, including the drooping pine tips.
// Each texture quadrant contains one spray, not a whole tree.
function crown(species: Species, close: boolean, distant: boolean) {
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
    const n = r < 0.007 ? (close ? 5 : 3) : close ? 10 : 5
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
  const boughs = pine ? (close ? 71 : 37) : white ? 29 : shrub ? 5 : 7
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
      if (close || white || pine)
        stem(x, y - lift, z, x + dx * 0.8, y - 0.2 * lift, z + dz * 0.8, 0.004, 0.001)
      const sprays = close ? 4 + Math.floor(3 * random()) : white ? 3 : 2
      for (let k = 0; k < sprays; k++) {
        const q = (k / sprays) * (close || white || pine ? 1 : 0.39)
        const yaw = a + (random() - 0.5) * 1.7
        const w =
          (pine ? 0.16 * (1.34 - f) : shrub ? 0.44 : white ? 0.19 : 0.26) *
          (0.74 + 0.41 * random()) *
          (close ? 0.81 : white ? 0.83 : 1.06)
        const up = pine ? 0.04 + 0.67 * random() : 0.36 + 0.63 * random()
        const twist = (random() - 0.5) * (pine ? 1.65 : 2.57)
        const curl = shrub ? 0.64 : pine ? 0.39 : 0.09 + 0.2 * random()
        const spread = Math.sqrt(1 - up * up)
        const shade = (0.56 + 0.46 * f) * (0.69 + 0.58 * random())
        const b = xyz.length / 3
        const segments = close ? 3 : 2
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
  uniform vec2 uTwilight;
  vec3 coveLight(vec3 hill){
    hill=mix(hill,hill*vec3(.51,.57,.64)+vec3(.06,.09,.13),uWeather.x);
    hill=mix(hill,hill*vec3(1.,.7,.52)+vec3(.18,.046,.01),uTwilight.x*(1.-uWeather.x));
    return mix(hill,hill*vec3(.14,.25,.49)+vec3(.018,.041,.092),uTwilight.y);
  }
  vec2 coveUV(vec3 sight){
    vec3 d=normalize(sight);
    vec2 st=vec2(.228-.334*atan(d.z,-d.x),.539+.93*asin(clamp(d.y,-1.,1.)));
    return clamp(st,.045,.955)+.044*tanh((st-clamp(st,.045,.955))*22.);
  }`

// In the study only rays through the two physical openings can reach the
// landward terrace. Keep the room's short far plane when orbiting the desk.
const aperture = `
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
    const width = height * (0.71 + 0.64 * u)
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
          pigment=uv.x<0.?color*(.18+.82*smoothstep(.01,.34,rise)):color;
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
        ${cabin ? aperture : ""}
        vec3 shade(){
          ${cabin ? "if(!throughWindow(world)) discard;" : ""}
          float d=length(world-cameraPosition);
          vec4 spray=texture(boughs,leaf,.15);
          vec3 col;
          if(leaf.x<0.){
            col=(pigment*vec3(.87,.96,1.18)+vec3(.013,.02,.036))*(.21+.91*smoothstep(.01,.48,crownLight));
          }else{
            if(spray.a<.31-.10*smoothstep(55.,180.,d)) discard;
            float warmth=.055+.23*(1.-step(.5,leaf.x))+.16*step(.5,leaf.y)+.24*vigour;
            float tone=crownLight+.24*pigment.g+.37*spray.g+.032*warmth-.11;
            col=canopy(tone,warmth)*(.54+.58*spray.g+.22*spray.a);
          }
          col*=mix(vec3(1.),vec3(.49,.62,.77),uWeather.x);
          float haze=.72*(1.-exp(-d*${cabin ? ".005" : ".00165"}));
          ${!cabin && !islandRadius ? "haze=mix(haze,.82,smoothstep(145.,415.,d));" : ""}
          col=mix(col,vec3(.063,.173,.334),haze);
          return col;
        }`,
      time,
    )
    material.uniforms.boughs = atlas
    Object.assign(material.uniforms, light)
    for (const [kind, matrices] of plots) {
      const { geometry, full, cuts } = crown(kind, cabin, islandRadius > 0)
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
  uTwilight: { value: THREE.Vector2 },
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
  for (let i = 0; i < vertices.count; i++)
    vertices.setY(i, relief(vertices.getX(i), vertices.getZ(i)))
  // Keep the sightline across the cove clear, with the nearest stand on the
  // rocky corner and the second on the higher side of the trail.
  for (const [i, [x, z, h]] of [
    [-4.7, -5.3, 7.2],
    [-5.8, -5.5, 6.1],
    [-6.5, -6.7, 7.2],
    [2.6, -6.3, 6.9],
    [-2.3, -8.6, 7.4],
    [-9, 5.8, 7.5],
  ].entries()) {
    const y = relief(x, z)
    const slope = Math.hypot(
      relief(x + 0.5, z) - relief(x - 0.5, z),
      relief(x, z + 0.5) - relief(x, z - 0.5),
    )
    const site = valleySite(x, z - 1430, y - LAKE_LEVEL, slope)
    if (site.plant) trees.plant(site.plant, x, y, z, h, i)
  }
  const terrace = trees.build()
  terrace.name = "cabin-terrace"
  const soil = new THREE.Mesh(
    ground,
    new THREE.ShaderMaterial({
      toneMapped: false,
      uniforms: { cove, uWeather, uTwilight },
      vertexShader: `
      varying vec3 world;
      void main(){
        world=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: `
      uniform sampler2D cove;
      uniform vec3 uWeather;
      varying vec3 world;
      ${aperture}
      ${coveProjection}
      void main(){
        if(!throughWindow(world)) discard;
        float blend=(1.-smoothstep(6.,14.,length(world)))*smoothstep(-8.,-3.,world.x-world.z);
        vec3 origin=mix(cameraPosition,vec3(0.,1.68,0.),.38*blend);
        vec3 field=texture2D(cove,coveUV(world-origin)).rgb;
        gl_FragColor=vec4(coveLight(field),1.);
      }`,
    }),
  )
  soil.name = "cabin-woodland-floor"
  terrace.add(soil)
  return terrace
}
