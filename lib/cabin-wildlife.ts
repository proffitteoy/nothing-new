import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"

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
