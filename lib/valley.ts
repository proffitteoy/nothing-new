import * as THREE from "three"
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
      ${fragmentShader}
      void main(){
        vec4 rgba=vec4(shade(),1.);
        colour=linear?rgba:sRGBTransferOETF(rgba);
      }`,
  })
  material.onBeforeRender = (renderer) => {
    linear.value = renderer.getRenderTarget() !== null
  }
  return material
}

const step = THREE.MathUtils.smoothstep

// Keep filtering inside each mineral sample. Mirroring the tile prevents
// discontinuities and explicit gradients keep distant veins from sparkling.
export const outcropShader = `
  uniform sampler2D outcrops;
  vec3 mineral(vec2 st,vec2 quadrant){
    vec2 tile=1.-abs(2.*fract(st*.5)-1.);
    vec2 p=.5*quadrant+.014+.472*tile;
    vec3 rgb=textureGrad(outcrops,p,.472*dFdx(st),.472*dFdy(st)).rgb;
    return rgb*rgb;
  }
  vec3 exposure(vec3 p,vec3 n,float kind,float growth){
    vec2 rockId=kind<-.5?vec2(1.,1.):kind>.5?vec2(0.):vec2(0.,1.);
    vec3 w=n*n; w*=w; w/=max(.001,w.x+w.y+w.z);
    vec3 rock= w.x*mineral(p.zy,rockId)+w.y*mineral(p.xz,rockId)+w.z*mineral(p.xy,rockId);
    vec3 moss= mineral(p.xz+vec2(.4,1.2)*p.y,vec2(1.,0.));
    return mix(rock,moss,growth);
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
    stem(0, -0.06, 0, tx * 0.46, 0.55 * top, tz * 0.46, radius, 0.64 * radius)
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
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(xyz, 3))
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(rgb, 3))
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(triangles.concat(silhouettes))
  geometry.setDrawRange(0, triangles.length)
  return { geometry, full: triangles.length, far: silhouettes.length }
}

export const coveProjection = `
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
          world=p.xyz; leaf=uv;
          pigment=color*vec3(.86+.22*sin(id),.95+.11*cos(id),1.+.17*cos(2.7*id));
          gl_Position=projectionMatrix*viewMatrix*p;
        }`,
      `
        in vec3 world,pigment; in vec2 leaf;
        uniform sampler2D boughs;
        ${cabin ? aperture : ""}
        vec3 shade(){
          ${cabin ? "if(!throughWindow(world)) discard;" : ""}
          vec3 normal=normalize(cross(dFdx(world),dFdy(world)));
          float light=abs(dot(normal,normalize(vec3(-1.,.86,-.47))));
          float d=length(world-cameraPosition);
          float sun=.66+.22*cos(world.z*.71-world.x*.37)+.12*cos(.92*world.y+.63*world.x);
          vec4 albedo=texture(boughs,leaf);
          float grain=sin(133.*world.y+5.*sin(19.*world.x+27.*world.z));
          float fleck=sin(33.*world.y+grain+6.*cos(65.*world.x))*sin(8.4*world.y+37.*world.z);
          vec3 col=pigment*(.75+.16*grain-.56*smoothstep(.43,.84,fleck));
          if(leaf.x>0.){
            if(albedo.a<.42)discard;
            vec3 bounce=vec3(.31,.54,.89);
            vec3 direct=vec3(1.23,1.08,.52)*(.13+.87*light)*sun;
            vec3 leafColor=pow(albedo.rgb,vec3(2.2));
            float exposure=dot(leafColor,vec3(.22,.69,.09));
            // Blue skylight reaches the shaded underside. Only exposed
            // foliage receives the warm direct light from the west.
            float gap=smoothstep(.23,.84,sun+.16*sin(.53*world.x+.29*world.z));
            vec3 skylight=mix(leafColor,exposure*vec3(.37,.84,.62),.64);
            col=pigment*(skylight*bounce+mix(skylight,leafColor,.68)*direct*(.12+.88*gap))
              +vec3(.004,.012,.014);
            ${
              islandRadius > 0
                ? `// Match the painted shore's cool shadows and sunlit yellow-green canopies.
            col+=vec3(.003,.027,.051)+vec3(.126,.24,.017)*smoothstep(.31,.68,light*sun)*gap;`
                : ""
            }
          }
          float haze=.57*(1.-exp(-d*${cabin ? ".005" : ".0006"}));
          return mix(col,vec3(.17,.32,.43),haze);
        }`,
      time,
    )
    material.uniforms.boughs = atlas
    for (const [kind, matrices] of plots) {
      const { geometry, full, far } = crown(kind, cabin, islandRadius > 0)
      const batch = new THREE.InstancedMesh(geometry, material, matrices.length)
      batch.name = kind + "-stand"
      for (const [i, m] of matrices.entries()) batch.setMatrixAt(i, m)
      if (cabin) batch.frustumCulled = false
      if (far) {
        const centre = new THREE.Vector3()
        const height = matrices.reduce((h, m) => Math.max(h, m.elements[5]), 0)
        batch.onBeforeRender = (_renderer, _scene, camera) => {
          const distance = centre
            .setFromMatrixPosition(batch.matrixWorld)
            .distanceTo(camera.position)
          const limit = (islandRadius + height * 19) * batch.matrixWorld.getMaxScaleOnAxis()
          if (distance > limit) geometry.setDrawRange(full, far)
          else geometry.setDrawRange(0, full)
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
  const trees = woodland(time, atlas, true)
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
      uniforms: { cove, uWeather },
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
        field=mix(field,field*vec3(.51,.57,.64)+vec3(.06,.09,.13),uWeather.x);
        gl_FragColor=vec4(field,1.);
      }`,
    }),
  )
  soil.name = "cabin-woodland-floor"
  terrace.add(soil)
  return terrace
}
