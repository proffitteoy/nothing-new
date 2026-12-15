import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { riverLevel } from "./river-shore"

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
  return { part, joint }
}

function contactShade() {
  const shade = new THREE.Mesh(
    new THREE.PlaneGeometry(186, 100),
    new THREE.ShaderMaterial({
      vertexShader: `varying vec2 vUv;
        void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec2 vUv;
        void main(){ vec2 p=vUv-.5; gl_FragColor=vec4(.09,.05,.025,.56*exp(-19.*dot(p,p))); }`,
      transparent: true,
      depthWrite: false,
    }),
  )
  shade.rotation.x = -Math.PI / 2
  shade.position.y = 0.8
  return shade
}

export function xuanling() {
  const { part, joint } = animalParts()
  const bird = new THREE.Group()
  const ink = 0x202849
  const navy = new THREE.Color(ink)
  const blue = new THREE.Color(0x335ed4)
  const ice = new THREE.Color(0x94dcff)
  const white = new THREE.Color(0xf6faff)
  const violet = new THREE.Color(0x9582ec)
  const paint = new THREE.Color()

  // Blend the blue bib into the white breast across a single rounded surface.
  const chest = new THREE.SphereGeometry(1, 32, 24)
  part(ink, 2, 81, 0, 74, 53, 49, 0.51, chest)
  const p = chest.getAttribute("position")
  const colors = chest.getAttribute("color")
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const y = p.getY(i)
    const front = THREE.MathUtils.smoothstep(x - 0.72 * y, -94, -10)
    paint.copy(blue).lerp(ice, THREE.MathUtils.smoothstep(105 - y, 0, 38))
    paint.lerp(white, THREE.MathUtils.smoothstep(88 - y, 0, 30))
    paint.lerp(violet, 0.38 * THREE.MathUtils.smoothstep(52 - y, 0, 32))
    paint.lerp(navy, 1 - front)
    colors.setXYZ(i, paint.r, paint.g, paint.b)
  }
  for (const side of [-1, 1]) {
    part(0x202d5f, -27, 83, 33 * side, 72, 28, 17, 0.53)
    part(0x293a81, -49, 69, 38 * side, 56, 11, 8, 0.47)
    part(0x3268ab, -40, 82, 43 * side, 49, 11, 9, 0.48)
    part(0x8172ca, -27, 71, 47 * side, 34, 10, 7, 0.57)
    part(0x4058b4, -17, 85, 49 * side, 32, 12, 8, 0.54)
    part(0xc3eaff, -28, 100, 48 * side, 22, 3, 4, 0.32)
    part(0x2b428b, -5, 102, 42 * side, 31, 13, 12, 0.38)
    part(0x312c42, 1, 19, side * 13, 3, 20, 3, -0.34)
    part(0x292635, -12, 3, side * 13, 10, 2, 2, 0.12)
    for (const toe of [-1, 1]) part(0x393542, 9, 2, side * (13 + toe * 3), 17, 2, 1.7)
  }
  const body = joint()
  // Keep some skylight on the shaded side facing into the room.
  body.material.roughness = 0.53
  body.material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
      float sheen=1.-abs(dot(normal,normalize(vViewPosition)));
      outgoingLight+=diffuseColor.rgb*.58 + vec3(.035,.065,.16)*sheen*sheen;
      #include <opaque_fragment>`,
    )
  }
  // Two tapered streamers with separate bends, as in journal-xuanlingque.webp.
  for (const upper of [true, false]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-62, upper ? 7 : -6, upper ? 8 : -8),
      new THREE.Vector3(-123, upper ? 43 : 13, upper ? 14 : -15),
      new THREE.Vector3(-170, upper ? 55 : 38, upper ? 13 : -19),
      new THREE.Vector3(-209, upper ? 87 : 42, upper ? 8 : -24),
    ])
    const plume = new THREE.TubeGeometry(curve, 36, 1, 10)
    part(ink, 0, 0, 0, 1, 1, 1, 0, plume)
    const points = plume.getAttribute("position")
    const uv = plume.getAttribute("uv")
    const rgb = plume.getAttribute("color")
    const center = new THREE.Vector3()
    const offset = new THREE.Vector3()
    for (let i = 0; i < points.count; i++) {
      const t = uv.getX(i)
      curve.getPointAt(t, center)
      const radius = (7 + 4 * Math.sin(t * Math.PI)) * (1 - THREE.MathUtils.smoothstep(t, 0.7, 1))
      offset.fromBufferAttribute(points, i).sub(center).multiplyScalar(radius)
      points.setXYZ(i, center.x + offset.x, center.y + offset.y, center.z + offset.z * 0.55)
      paint.copy(navy).lerp(blue, THREE.MathUtils.smoothstep(t, 0.2, 0.56))
      paint.lerp(ice, THREE.MathUtils.smoothstep(t, 0.5, 0.73))
      paint.lerp(upper ? white : violet, THREE.MathUtils.smoothstep(t, 0.63, 0.88))
      rgb.setXYZ(i, paint.r, paint.g, paint.b)
    }
    plume.computeVertexNormals()
  }
  const tail = joint()
  tail.name = "xuanling-tail"
  tail.position.set(-43, 59, 0)
  const crown = new THREE.SphereGeometry(1, 28, 20)
  part(ink, 0, 8, 0, 43, 38, 39, 0, crown)
  const headPoints = crown.getAttribute("position")
  const headColors = crown.getAttribute("color")
  for (let i = 0; i < headPoints.count; i++) {
    paint.copy(navy).lerp(blue, THREE.MathUtils.smoothstep(-headPoints.getY(i), 4, 30))
    headColors.setXYZ(i, paint.r, paint.g, paint.b)
  }
  part(0x2f407e, -30, 33, 0, 29, 8, 17, -0.35)
  for (const side of [-1, 1]) {
    part(0x526bcd, -39, 29, 11 * side, 23, 5, 7, -0.36)
    part(0x838ee8, -40, 19, 13 * side, 19, 5, 6, -0.17)
    part(0x69abff, 13, 12, 39 * side, 9, 9, 3)
    part(0x070e25, 13, 14, 40 * side, 8.2, 7.9, 3)
    part(0xffffff, 16, 17, 43 * side, 2.9, 2.9, 1.2)
    part(0xb6deff, 7, -1, 37 * side, 10, 1.9, 2.5, 0.08)
    part(0xb6deff, -7, 2, 37 * side, 7, 1.8, 2.5, -0.54)
  }
  part(0x16182c, 50, 11, 0, 14, 8, 9, 0.1, new THREE.ConeGeometry(1, 2, 12).rotateZ(-Math.PI / 2))
  part(0x677594, 46, 15, 0, 9, 2, 6, -0.14)
  const head = joint()
  head.name = "xuanling-head"
  head.position.set(32, 121, 0)
  bird.scale.setScalar(0.001)
  bird.add(body, head, tail, contactShade())
  return bird
}

export function redSquirrel() {
  const { part, joint } = animalParts()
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
  const tail = joint()
  const color = tail.geometry.getAttribute("color")
  const c = new THREE.Color(),
    chestnut = new THREE.Color(0x832710),
    tip = new THREE.Color(0xf38c40)
  for (let i = 0; i < color.count; i++) {
    c.lerpColors(chestnut, tip, 0.16 + (0.5 * i) / color.count + 0.1 * Math.sin(23.5 * i))
    color.setXYZ(i, c.r, c.g, c.b)
  }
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
        rise += 0.5 * 9.81 * flight * flight * u * (1 - u)
      }
      animal.rotation.y = sign * 1.48 * (2 * THREE.MathUtils.smootherstep(t, 4.85, 5.64) - 1)
      // Step towards the lip during the turn to clear the glass with the tail.
      const facing = Math.cos(animal.rotation.y)
      animal.position.set(-2.045 + 0.048 * facing, 0.878, -0.16 + sign * (0.39 - distance))
      runner.position.y = rise * 1000
      const crouch = Math.exp(-(((t - 5.67) / 0.09) ** 2)) + Math.exp(-(((t - 6.34) / 0.1) ** 2))
      runner.scale.y = 1 - 0.17 * crouch - (0.13 * rise) / 0.07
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
  const { part, joint } = animalParts()
  const neck = drake ? 0x075843 : 0x95633a
  part(drake ? 0xbfb7aa : 0xa97948, 0, 48, 0, 239, 114, 120)
  part(drake ? 0x693a28 : 0xba864d, 131, 69, 0, 122, 110, 106, 0.22)
  part(0x332d26, -210, 89, 0, 111, 33, 68, -0.34)
  part(neck, 148, 191, 0, 58, 97, 53, -0.15)
  if (drake) part(0xfff5da, 152, 176, 0, 61, 12, 56, -0.15)
  part(neck, 173, 259, 0, 76, 69, 64)
  part(drake ? 0xefad2e : 0xb4602b, 270, 243, 0, 71, 16, 36, -0.16)
  for (const side of [-1, 1]) {
    part(0x100e10, 192, 273, 59 * side, 9, 9, 6)
    part(drake ? 0x877c69 : 0x694427, -57, 88, 75 * side, 179, 63, 45, -0.1)
    part(0xf4e7c9, -90, 81, 115 * side, 80, 21, 7, -0.16)
    part(0x27376c, -90, 81, 117 * side, 76, 14, 8, -0.16)
  }
  const duck = joint()
  duck.scale.setScalar(0.001)
  return duck
}

export function paddle(duck: THREE.Mesh, wake: THREE.Vector4, seconds: number, index: number) {
  // A shared current and slightly different strokes vary the separation.
  // Differentiate the actual path so the wake always trails the swimming bird.
  const t = seconds - index * 4.98
  const a = 0.21 * t + 0.105 * Math.sin(0.76 * t) + 0.3
  const speed = 0.21 + 0.105 * 0.76 * Math.cos(0.76 * t)
  const x = -74.85 + 2.1 * Math.sin(a) + 0.14 * Math.sin(0.43 * seconds)
  const z = 1010 + 1.28 * Math.cos(a)
  const yaw = Math.atan2(
    1.28 * speed * Math.sin(a),
    2.1 * speed * Math.cos(a) + 0.14 * 0.43 * Math.cos(0.43 * seconds),
  )
  duck.position.set(x, riverLevel(z) + 0.009 * Math.sin(seconds * 3.2 + index), z)
  duck.rotation.set(0, yaw, 0.035 * Math.sin(seconds * 2.7 + index), "YXZ")
  wake.set(x, z, Math.cos(yaw), -Math.sin(yaw))
}

export function rainbowTrout(seconds: { value: number }) {
  const { part, joint } = animalParts()
  part(0x657657, 0, 8, 0, 202, 58, 44)
  part(0xdcd9bb, 10, -15, 0, 189, 43, 40)
  part(0x61705a, -163, 4, 0, 69, 25, 19)
  for (const side of [-1, 1]) {
    part(0xbc665c, 11, 0, side * 36, 148, 12, 8)
    part(0x282328, 158, 21, side * 26, 9, 9, 6)
    part(0x8a5836, 46, -38, side * 31, 47, 12, 6, 0.49)
    part(0x475346, -229, 4 + side * 21, 0, 57, 21, 6, -side * 0.68)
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
  const crossing = Math.sqrt((2 * height) / 9.81)
  function swim(t: number, p: THREE.Vector3) {
    // Follow a closed orbit underwater. Only the submerged parts blend into
    // the straight horizontal motion and free fall of the jump.
    const a = (t * 2 * Math.PI) / 9.3
    const angle = a + 1.365 * Math.sin(a) + 0.24 * Math.sin(2 * a)
    const blend = THREE.MathUtils.smootherstep(Math.abs(t), 0.32, 0.79)
    const z = cz + 0.54 * (1 - Math.cos(angle)) * blend
    const h = height - 0.5 * 9.81 * t * t
    p.set(
      cx + THREE.MathUtils.lerp(velocity * t, 1.19 * Math.sin(angle), blend),
      riverLevel(z) + (h >= 0 ? h : 0.22 * Math.tanh(h / 0.22)),
      z,
    )
  }
  const tangent = new THREE.Vector3(),
    previous = new THREE.Vector3()
  return {
    fish,
    ripples,
    update() {
      const t = ((seconds.value + 0.55) % 9.3) - 4.65
      swim(t, fish.position)
      swim(t - 0.012, previous)
      swim(t + 0.012, tangent)
      tangent.sub(previous)
      fish.rotation.set(
        0,
        Math.atan2(-tangent.z, tangent.x),
        Math.atan2(tangent.y, Math.hypot(tangent.x, tangent.z)),
        "YXZ",
      )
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
    for (const [span, rise, front, back] of sections) {
      const i = positions.length / 3
      positions.push(side * span, rise, front, side * span, rise - 0.035, back)
      const tint = swallow ? 0.036 : span > 0.61 ? 0.045 : 0.86
      colors.push(tint, tint, tint, 0.65 * tint, 0.75 * tint, 0.94 * tint)
      if (span > 0.04) indices.push(i - 2, i - 1, i, i, i - 1, i + 1)
    }
  }
  // Tapered body, tail and bill. The wings hinge beyond the shoulders.
  for (const [z, radius, y] of [
    [-0.36, 0.108, 0.04],
    [-0.19, 0.041, 0.008],
    [0.055, 0.078, 0],
    [0.21, 0.05, 0.03],
    [0.256, 0.032, 0.027],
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
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  const material = new THREE.ShaderMaterial({
    uniforms: { seconds: time },
    side: THREE.DoubleSide,
    vertexColors: true,
    toneMapped: false,
    vertexShader: `
      uniform float seconds;
      varying vec3 plumage, birdPoint;
      void main(){
        // Stable wing phase even as distant groups leave the instance buffer.
        float id=floor(length(instanceMatrix[0].xyz)*100.+.5);
        float beat=seconds*(${swallow ? "30." : "15."}+1.7*sin(id*3.7))+id*2.3;
        float activeBeat=smoothstep(.04,.67,sin(seconds*1.8+id*3.1));
        vec3 p=position;
        float arm=p.z<-.335?0.:clamp(abs(p.x)-.055,0.,.305), tip=max(0.,abs(p.x)-.36);
        float a=activeBeat*.66*sin(beat), b=activeBeat*.88*sin(beat-.73);
        p.y+=arm*sin(a)+tip*sin(b);
        p.x+=sign(p.x)*(arm*(cos(a)-1.)+tip*(cos(b)-1.));
        vec4 point=instanceMatrix*vec4(p,1.);
        plumage=color;
        birdPoint=point.xyz;
        gl_Position=projectionMatrix*modelViewMatrix*point;
      }`,
    fragmentShader: `varying vec3 plumage, birdPoint;
      void main(){
        // Shade the actual folding wing surfaces, including in the reflection.
        vec3 n=normalize(cross(dFdx(birdPoint),dFdy(birdPoint)));
        float sun=max(dot(n,normalize(vec3(-1.,.8,-.4))),0.);
        vec3 light=mix(vec3(.08,.115,.165),vec3(.78,.84,.89),n.y*.5+.5);
        gl_FragColor=vec4(plumage*(light+vec3(.45,.39,.3)*sun),1.);
        #include <colorspace_fragment>
      }`,
  })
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
        vertices.push(side * 2, 0, 4, side * x, 0.052 * x, z, side * u, 0.052 * u, v)
        panels.push(0.5, 0, 0, 1, 1, 1)
      }
    }
    vertices.push(0, 0, -20, side * 3, 1, 8, 0, 0, 16, 0, 0, 9, side * 1.2, 0, 10, side * 8, 2, 26)
    for (let i = 0; i < 6; i++) panels.push(0, -1)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(panels, 2))
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { seconds: time },
    vertexShader: `
      uniform float seconds;
      varying vec2 cell;
      void main(){
        cell=uv;
        vec3 p=position*.001;
        float id=length(instanceMatrix[0].xyz)*30.;
        float beat=seconds*(26.+2.*cos(id))+id;
        float angle=.53+(.55+.26*sin(seconds*2.5+id))*sin(beat+p.z*7.);
        float arm=max(0.,abs(p.x)-.002);
        p.y+=arm*sin(angle);
        p.x+=sign(p.x)*arm*(cos(angle)-1.);
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      varying vec2 cell;
      void main(){
        float d=abs(cell.x-.5);
        float fill=smoothstep(0.,.08,min(.82-cell.y,cell.y*.5-d));
        vec3 amber=mix(vec3(.81,.19,.028),vec3(1.,.66,.09),max(0.,cell.y));
        vec3 col=mix(vec3(.08,.049,.064),amber,fill);
        float dotSize=length(vec2(.22*d,cell.y-.91));
        gl_FragColor=vec4(mix(col,vec3(1.,.94,.8),1.-smoothstep(.029,.051,dotSize)),1.);
      }`,
  })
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
  const before = new THREE.Vector3(),
    after = new THREE.Vector3()
  function fly(
    mesh: THREE.InstancedMesh,
    size: number,
    path: (t: number, p: THREE.Vector3) => void,
  ) {
    // A fixed, symmetric time sample gives velocity and acceleration without
    // integrating frame deltas. The lift tilts into turns by tan(bank)=a/g.
    const h = 1 / 60
    path(time.value - h, before)
    path(time.value, pose.position)
    path(time.value + h, after)
    const dx = after.x - before.x,
      dy = after.y - before.y,
      dz = after.z - before.z
    const speed = Math.hypot(dx, dz)
    const accel = before
      .add(after)
      .addScaledVector(pose.position, -2)
      .divideScalar(h * h)
    const bank = Math.atan2(dx * accel.z - dz * accel.x, 9.81 * speed)
    pose.rotation.set(
      -Math.atan2(dy, speed),
      Math.atan2(dx, dz),
      THREE.MathUtils.clamp(bank, -1, 1),
      "YXZ",
    )
    pose.scale.setScalar(size)
    pose.updateMatrix()
    mesh.setMatrixAt(mesh.count++, pose.matrix)
  }
  // Two incommensurate rotations let each gliding circuit drift in the wind.
  function circle(x: number, y: number, z: number, radius: number, phase: number, count: number) {
    for (let i = 0; i < count; i++) {
      const r = radius * (1 + 0.18 * Math.sin(3.8 * i + phase))
      fly(flock, 1.11 + 0.04 * Math.sin(phase) - 0.06 * i, (t, p) => {
        const a = (t * (5.3 + 0.6 * Math.cos(phase))) / radius + phase - i * 0.45
        const b = Math.SQRT2 * a + 0.7 * phase
        p.set(
          x + r * (Math.sin(a) + 0.21 * Math.cos(b)),
          y + 1.19 * Math.sin(2 * a + 2.1 * i) + 0.28 * Math.cos(b),
          z + r * (Math.cos(a) + 0.15 * Math.sin(b)),
        )
      })
    }
  }
  // A 1:2 Lissajous curve: long fast passes, then a climbing turn. The two
  // crossings differ in height so the birds can return over the same pool.
  function skim(x: number, y: number, z: number, r: number, phase: number) {
    fly(swallows, 0.265 + 0.025 * Math.cos(phase), (t, p) => {
      const a = (7.6 * t) / r + phase
      p.set(
        x + r * Math.sin(a),
        y + 1.25 * Math.sin(a) ** 2 + 0.32 * Math.cos(a),
        z + 0.41 * r * Math.sin(2 * a),
      )
    })
  }
  function flutter(x: number, y: number, z: number, r: number, phase: number, size: number) {
    fly(butterflies, size, (t, p) => {
      // Slow at the flowers, accelerate across the gap. A third frequency
      // moves the turning points independently of the wing strokes.
      const a = 1.74 * t + phase + 0.61 * Math.sin(1.43 * t + phase)
      p.set(
        x + r * Math.sin(a),
        y + 0.36 * r * Math.sin(2 * a + 0.6) + 0.044 * Math.cos(Math.sqrt(5) * a),
        z + 0.52 * r * Math.sin(2 * a) + 0.18 * r * Math.cos(a * Math.SQRT2),
      )
    })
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
          fly(flock, 0.55 - i * 0.05, (t, p) => {
            const a = t * 0.38 + 3.16 - i * 0.17
            const height =
              2.55 + 0.31 * Math.sin(a * 4 + i * 2.3) + 2.2 * Math.max(0, Math.cos(a)) ** 2
            p.set(-14 * Math.sin(a), height, 14 * Math.cos(a))
          })
        }
      }
      if (z < 55) circle(0, 9.3, 36, 10, 1.96, 4)
      if (z < 160) circle(-11, entry.y + 4.2, 124, 24, -0.62, 5)
      // Keep the skimming birds to either side of the descent over open water.
      for (let i = 1; i <= 8; i++) {
        const distance = 150 + ((entry.z - 150) * i) / 9
        if (distance < 220 || distance < z - 40 || distance > z + 240) continue
        circle(i % 2 ? -15 : 15, entry.y + 2.6 + (i % 3), distance, 10, i * 2.8, 3)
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
