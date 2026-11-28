// Independent experiment: no production route, audio, global pointer lock or storage.
// Procedural instancing / shader wind / adaptive detail are inspired by Abyssal
// Garden. Surface nets below is adapted from its MIT-licensed math.js.
import * as THREE from "three/webgpu"
import {
  attribute,
  bumpMap,
  cameraPosition,
  color,
  cos,
  dot,
  exp,
  float,
  fog,
  instanceIndex,
  length,
  max,
  mix,
  mx_noise_float,
  normalWorld,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  reflector,
  sin,
  smoothstep,
  texture,
  triplanarTexture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js"
import { HOME_FOV, HOME_POSITION, HOME_TARGET, REAR_WINDOW_Z } from "../lib/world-camera"
import { HOME_ROOM, homeWindowProjection, dampWorldProgress } from "../lib/home-scene"

const stage = document.querySelector("#lake-preview")
const canvas = stage.querySelector("canvas")
const status = stage.querySelector(".status")
const motion = matchMedia("(prefers-reduced-motion: reduce)")
const controls = [...stage.querySelectorAll("nav button")]
const tourButton = stage.querySelector("#tour")
const resources = new Set()
const own = (resource) => {
  if (disposed) {
    resource.dispose()
    return resource
  }
  resources.add(resource)
  return resource
}
const listeners = []
function listen(target, type, fn, options) {
  target.addEventListener(type, fn, options)
  listeners.push(() => target.removeEventListener(type, fn, options))
}
let renderer,
  mirror,
  frame = 0,
  disposed = false,
  tourStarted = null
let frames = 0,
  lastFrame = 0,
  lastDraw = 0,
  elapsed = 0,
  progress = 0,
  target = 0
let quality = Math.min(devicePixelRatio || 1, 1.25),
  sampleStart = 0,
  sampleFrames = 0
const seconds = uniform(0)
stage.querySelector("#retry").addEventListener("click", () => location.reload())

function dispose() {
  if (disposed) return
  disposed = true
  cancelAnimationFrame(frame)
  listeners.forEach((remove) => remove())
  mirror?.dispose()
  resources.forEach((resource) => resource.dispose())
  resources.clear()
  renderer?.dispose()
  canvas.width = canvas.height = 0
  stage.dataset.state = "disposed"
  stage.dataset.liveResources = "0"
}
function fail(error) {
  console.error(error)
  dispose()
  stage.dataset.ready = "false"
  stage.dataset.state = "error"
  stage.querySelector(".error").hidden = false
  status.textContent = "静态预览"
}
listen(window, "pagehide", dispose)

async function start() {
  const comparison = new URLSearchParams(location.search).get("backend") === "webgl"
  renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: comparison })
  await renderer.init()
  if (disposed) {
    renderer.dispose()
    return
  }
  const webgpu = renderer.backend.isWebGPUBackend === true
  stage.dataset.backend = webgpu ? "webgpu" : "webgl"
  stage.dataset.comparison = String(comparison)
  const device = renderer.backend.device
  const info = device?.adapterInfo
  if (info)
    stage.dataset.adapter = JSON.stringify({
      vendor: info.vendor,
      architecture: info.architecture,
      device: info.device,
      description: info.description,
    })
  device?.lost.then((info) => {
    if (!disposed) fail(Error(`WebGPU device lost: ${info.message}`))
  })
  status.textContent = webgpu ? "WebGPU" : comparison ? "WebGL 2 · 对照" : "WebGL 2 · 回退"
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.setPixelRatio(quality)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color("#b9d7e7")
  scene.fog = new THREE.FogExp2("#bad1dd", 0.00055)
  const camera = new THREE.PerspectiveCamera(HOME_FOV, innerWidth / innerHeight, 0.05, 6500)
  const reference = new THREE.PerspectiveCamera(HOME_FOV, innerWidth / innerHeight, 0.05, 700)
  reference.position.copy(HOME_POSITION)
  reference.lookAt(HOME_TARGET)
  reference.updateMatrixWorld(true)
  const projection = uniform(new THREE.Matrix4())
  const size = uniform(new THREE.Vector2())
  const roomRect = uniform(new THREE.Vector4())
  const load = async (name) => {
    const image = own(await new THREE.TextureLoader().loadAsync(`/home-window/${name}`))
    if (disposed) {
      image.dispose()
      throw Error("Preview cancelled")
    }
    image.colorSpace = THREE.SRGBColorSpace
    return image
  }
  const [roomImage, panorama] = await Promise.all([
    load("observation-room-open.webp"),
    load("lake-periphery-v1.webp"),
  ])
  const projected = projection.mul(vec4(positionWorld, 1))
  const pixel = vec2(
    projected.x.div(projected.w).mul(0.5).add(0.5),
    float(0.5).sub(projected.y.div(projected.w).mul(0.5)),
  ).mul(size)
  const roomUv = pixel.sub(roomRect.xy).div(roomRect.zw)
  const roomSample = texture(roomImage, vec2(roomUv.x, float(1).sub(roomUv.y)))
  const coverage = smoothstep(0, 0.015, roomUv.x)
    .mul(float(1).sub(smoothstep(0.985, 1, roomUv.x)))
    .mul(smoothstep(0, 0.015, roomUv.y))
    .mul(float(1).sub(smoothstep(0.94, 0.98, roomUv.y)))
  const roomMaterial = own(
    new THREE.MeshBasicNodeMaterial({
      colorNode: mix(color("#d0d2cd"), roomSample.rgb, coverage),
      opacityNode: mix(float(1), roomSample.a, coverage),
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      toneMapped: false,
      fog: false,
    }),
  )
  const room = new THREE.Mesh(own(new THREE.BufferGeometry()), roomMaterial)
  room.name = "window-architecture"
  scene.add(room)
  const registration = new THREE.Matrix3().set(
    0.3985677015,
    -0.0182282825,
    0.2939334549,
    -0.0086034341,
    0.6090405779,
    0.2288247034,
    -0.0193967742,
    -0.0440799696,
    1,
  )
  const mountains = new THREE.Mesh(
    own(new THREE.BufferGeometry()),
    own(
      new THREE.MeshBasicNodeMaterial({
        colorNode: texture(panorama, uv()).rgb,
        opacityNode: smoothstep(0, 0.025, uv().x).mul(float(1).sub(smoothstep(0.975, 1, uv().x))),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
        fog: false,
      }),
    ),
  )
  mountains.name = "photographic-distant-mountains"
  scene.add(mountains)
  // The photo is the distant horizon. The travel corridor uses real terrain;
  // turning reveals new slopes rather than exchanging background images.
  const skyDome = new THREE.Mesh(
    own(new THREE.SphereGeometry(5000, 32, 20)),
    own(
      new THREE.MeshBasicNodeMaterial({
        colorNode: mix(
          color("#bfd8e6"),
          color("#539bce"),
          smoothstep(0, 0.65, normalize(positionWorld.sub(cameraPosition)).y),
        ),
        side: THREE.BackSide,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      }),
    ),
  )
  skyDome.name = "sky-dome"
  scene.add(skyDome)
  // Continue the original shore positions upstream through an incised rock valley.
  const route = new THREE.CatmullRomCurve3(
    [
      HOME_POSITION,
      new THREE.Vector3(0, 1.8, 2.5),
      new THREE.Vector3(0, 1.85, 3),
      new THREE.Vector3(0.2, 1.4, 5.5),
      new THREE.Vector3(0.4, 1.8, 11),
      new THREE.Vector3(0, 2.0, 22),
      new THREE.Vector3(-3, 2.2, 48),
      new THREE.Vector3(-18, 2.5, 100),
      new THREE.Vector3(-48, 2.8, 185),
      new THREE.Vector3(-110, 3.5, 310),
      new THREE.Vector3(-157, 5, 440),
      new THREE.Vector3(-194, 7, 570),
      new THREE.Vector3(-185, 8, 700),
      new THREE.Vector3(-145, 10, 840),
      new THREE.Vector3(-82, 11, 1000),
    ],
    false,
    "centripetal",
  )
  const homeOrientation = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().lookAt(HOME_POSITION, HOME_TARGET, new THREE.Vector3(0, 1, 0)),
  )
  const direction = new THREE.Vector3(),
    lookTarget = new THREE.Vector3(),
    lookMatrix = new THREE.Matrix4(),
    lookOrientation = new THREE.Quaternion()
  function updateCamera(value) {
    route.getPoint(value, camera.position)
    camera.position.y += riverHeight(camera.position.z)
    route.getTangent(value, direction)
    // Keep the scenic gaze inside the authored horizon while the route curves.
    // Geometry and the camera still move through the full kilometre of terrain.
    const halfView = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect)
    const turnLimit = Math.max(0.03, THREE.MathUtils.degToRad(53) - halfView)
    const yaw = THREE.MathUtils.clamp(Math.atan2(direction.x, direction.z), -turnLimit, turnLimit)
    direction.set(Math.sin(yaw), 0, Math.cos(yaw))
    lookTarget.copy(camera.position).addScaledVector(direction.normalize(), 40)
    lookTarget.y -= 1.75
    lookMatrix.lookAt(camera.position, lookTarget, camera.up)
    lookOrientation.setFromRotationMatrix(lookMatrix)
    camera.quaternion.slerpQuaternions(
      homeOrientation,
      lookOrientation,
      THREE.MathUtils.smoothstep(value, 0, 0.08),
    )
  }
  stage.dataset.routeLength = route.getLength().toFixed(1)
  const riverSlope = 0.006
  const riverHeight = (z) => riverSlope * Math.max(0, z - 2.6)

  // TSL planar reflection: the same scene, including the new shore, is reflected.
  // Wave gradients use metres / seconds and omega²=g*k, as in the current lake.
  mirror = reflector({ resolutionScale: 0.65, bounces: false, samples: 0 })
  const wave = (x, z, wavelength, amplitude) => {
    const k = (Math.PI * 2) / wavelength
    return vec2(x, z)
      .mul(
        cos(
          dot(positionWorld.xz, vec2(x, z))
            .mul(k)
            .sub(seconds.mul(Math.sqrt(9.81 * k))),
        ),
      )
      .mul(amplitude * k)
  }
  const flow = vec3(uv().x.mul(9), uv().y.add(seconds.mul(0.06)).mul(5), seconds.mul(0.025))
  const currentNoise = mx_noise_float(flow)
  const gradient = wave(0.8, 0.6, 1.8, 0.006)
    .add(wave(-0.6, 0.8, 0.72, 0.002))
    .add(wave(0.28, -0.96, 0.31, 0.0007))
    .add(vec2(currentNoise.mul(0.055), mx_noise_float(flow.add(vec3(9.7, 1.3, 5.6))).mul(0.04)))
  const normal = normalize(vec3(gradient.x.negate(), 1, gradient.y.negate().sub(riverSlope)))
  const view = normalize(cameraPosition.sub(positionWorld))
  const fresnel = pow(float(1).sub(max(0, dot(normal, view))), 5)
    .mul(0.97963)
    .add(0.02037)
  mirror.uvNode = mirror.uvNode.add(
    gradient.mul(0.055).div(length(cameraPosition.sub(positionWorld)).mul(0.035).add(1)),
  )
  let riffle = float(0)
  for (const z of [72, 184, 426, 612, 895])
    riffle = max(riffle, float(1).sub(smoothstep(0, 6, positionWorld.z.sub(z).abs())))
  const foam = smoothstep(0.15, 0.55, mx_noise_float(flow.mul(2.4)))
    .mul(riffle)
    .mul(0.3)
  const riverColor = mix(color("#1a5159"), mirror.rgb, fresnel.mul(0.6))
  const water = new THREE.Mesh(
    own(new THREE.BufferGeometry()),
    own(
      new THREE.MeshBasicNodeMaterial({
        colorNode: mix(riverColor, color("#d1e3de"), foam),
        transparent: true,
        opacityNode: fresnel.mul(0.55).add(0.45),
        depthWrite: false,
        toneMapped: false,
        fog: false,
      }),
    ),
  )
  water.name = "flowing-bedrock-river"
  water.rotation.x = -Math.PI / 2 - Math.atan(riverSlope)
  water.position.y = -riverSlope * 2.6
  water.add(mirror.target)
  scene.add(water)

  const sky = new THREE.HemisphereLight("#dbeafa", "#5b6152", 1.65)
  const sun = new THREE.DirectionalLight("#fff5e2", 3.2)
  const sunOffset = new THREE.Vector3(-90, 140, -70)
  sun.position.copy(sunOffset)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, {
    left: -90,
    right: 90,
    top: 90,
    bottom: -90,
    near: 1,
    far: 360,
  })
  sun.shadow.normalBias = 0.12
  sun.shadow.bias = -0.0001
  scene.add(sky, sun, sun.target)
  let seed = 1827
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return (seed >>> 0) / 4294967296
  }
  const smooth = (a, b, value) => THREE.MathUtils.smoothstep(value, a, b)
  const bell = (z, center, width) => Math.exp(-Math.pow((z - center) / width, 2))
  const axis = Array.from({ length: 513 }, (_, i) => route.getPoint(i / 512)).map((p) => [p.z, p.x])
  axis.push([1200, -10], [1805, 30])
  const centerAt = (z) => {
    let lo = 0,
      hi = axis.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (axis[mid][0] < z) lo = mid
      else hi = mid
    }
    return THREE.MathUtils.lerp(
      axis[lo][1],
      axis[hi][1],
      THREE.MathUtils.clamp((z - axis[lo][0]) / Math.max(0.001, axis[hi][0] - axis[lo][0]), 0, 1),
    )
  }
  const halfWidth = (z) =>
    11 + 3 * Math.sin(z * 0.008) + 4 * bell(z, 230, 120) + 5 * bell(z, 940, 190)
  const shoreAt = (z, side) =>
    centerAt(z) +
    side * (halfWidth(z) * (side < 0 ? 1.06 : 1) + Math.sin(z * 0.035 + side * 0.8) * 1.4)
  // Continuous deterministic height noise, independent of instance placement.
  const hash = (x, z) => {
    const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453
    return n - Math.floor(n)
  }
  const noise = (x, z) => {
    const ix = Math.floor(x),
      iz = Math.floor(z),
      u = smooth(0, 1, x - ix),
      v = smooth(0, 1, z - iz)
    return THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(hash(ix, iz), hash(ix + 1, iz), u),
      THREE.MathUtils.lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), u),
      v,
    )
  }
  const heightAt = (x, z) => {
    const side = x >= centerAt(z) ? 1 : -1
    const distance = Math.max(0, (x - shoreAt(z, side)) * side)
    const toe = 1.6 * smooth(0, 3.4, distance)
    const talus = (0.24 * Math.max(0, distance - 2)) / (1 + distance / 170)
    const wall = 19 * (1 - Math.exp(-Math.max(0, distance - 8) / 24))
    const ridge = 12 + 25 * bell(z, 650, 220) + 110 * bell(z, side > 0 ? 1300 : 1500, 320)
    const detail = 0.62 + noise(x * 0.013, z * 0.013) * 0.45 + noise(x * 0.06, z * 0.06) * 0.12
    return (
      riverHeight(z) -
      0.18 +
      toe +
      talus +
      wall * (0.8 + noise(x * 0.025, z * 0.035) * 0.35) +
      smooth(28, 300, distance) * ridge * detail +
      (noise(x * 0.14, z * 0.12) - 0.5) * smooth(0.5, 8, distance) * 1.2
    )
  }
  // From Abyssal Garden's density-field approach: domain-warped rock masses,
  // stratified joints and surface extraction rather than smooth grass banks.
  const mesas = [
    [-1, 62, 7, 7, 15, 2.2],
    [1, 128, 9, 10, 23, 3],
    [-1, 212, 8, 10, 27, 3.6],
    [1, 335, 9, 11, 29, 4],
    [-1, 449, 9, 12, 31, 4.5],
    [1, 570, 8, 10, 28, 3.6],
    [-1, 705, 8, 10, 24, 3],
    [1, 862, 9, 12, 34, 4],
    [-1, 1020, 9, 11, 35, 4],
    [1, 1220, 9, 10, 29, 3],
    [-1, 1370, 8, 10, 29, 3],
  ]
  const noise3 = (x, y, z) => {
    const iy = Math.floor(y),
      f = smooth(0, 1, y - iy)
    return THREE.MathUtils.lerp(
      noise(x + iy * 7.13, z + iy * 3.71),
      noise(x + (iy + 1) * 7.13, z + (iy + 1) * 3.71),
      f,
    )
  }
  const union = (a, b, k) => Math.max(a, b) + Math.max(k - Math.abs(a - b), 0) ** 2 / (4 * k)
  const bankDensity = (u, y, z, side) => {
    const x = shoreAt(z, side) + side * u
    const h = heightAt(x, z) - riverHeight(z)
    let d = h - y
    const influence = smooth(0, 3, u) * (1 - smooth(24, 32, u))
    for (const [bank, center, inset, radius, top, overhang] of mesas) {
      if (side !== bank || Math.abs(z - center) > radius * 2.3) continue
      const warp = noise3(u * 0.09, y * 0.12, z * 0.08) - 0.5
      const radiusAt = radius + overhang * smooth(0.2, 0.8, y / top) - 2.5 * smooth(0.6, 1, y / top)
      const edge =
        Math.hypot(u - inset + warp * 3.4, Math.max(0, Math.abs(z - center) - radius * 0.5)) -
        radiusAt
      const mass = -union(edge, y - top * 0.35 - warp * 3 + Math.abs(z - center) * 0.08, 1.2)
      d = union(d, mass, 1.8)
    }
    if (Math.abs(d) < 6 && influence > 0) {
      const warp = noise3(u * 0.075, y * 0.12, z * 0.055)
      const fracture = (noise3(u * 0.42 + warp, y * 0.52, z * 0.24) - 0.5) * 4.5
      const bed = Math.abs(((((y * 0.43 + warp * 1.7) % 1) + 1) % 1) - 0.5) - 0.25
      d += influence * (fracture + bed * 2.0)
    }
    return Math.min(d, u + 0.6)
  }
  const bankFields = new Map()
  const densityAt = (u, y, z, side) => {
    const chunk = Math.floor((z - 2.6) / 60)
    const field = bankFields.get(side + ":" + chunk)
    if (field && u >= -2 && u <= 34 && y >= -3 && y <= 51)
      return field((u + 2) / 1.5, (y + 3) / 1.5, (z - (2.6 + chunk * 60)) / 1.5 + 1)
    return bankDensity(u, y, z, side)
  }
  const surfaceAt = (x, z) => {
    const side = x >= centerAt(z) ? 1 : -1
    const u = (x - shoreAt(z, side)) * side
    if (u < -0.6 || u > 32 || z > 1804) return heightAt(x, z)
    const h = heightAt(x, z) - riverHeight(z)
    let roof = h + 5
    for (const [bank, center, inset, radius, top] of mesas)
      if (bank === side && Math.hypot(u - inset, z - center) < radius + 5)
        roof = Math.max(roof, top + 5)
    let previous = densityAt(u, roof, z, side)
    for (let y = roof - 1; y >= -3; y--) {
      const d = densityAt(u, y, z, side)
      if (d >= 0) return riverHeight(z) + y + d / (d - previous)
      previous = d
    }
    return heightAt(x, z)
  }
  const slopeAt = (x, z) =>
    Math.hypot(
      surfaceAt(x + 0.6, z) - surfaceAt(x - 0.6, z),
      surfaceAt(x, z + 0.6) - surfaceAt(x, z - 0.6),
    ) / 1.2
  const fogDistance = length(positionWorld.sub(cameraPosition))
  const fogHeight = max(0, positionWorld.y.add(cameraPosition.y).mul(0.5).sub(4))
  scene.fogNode = fog(
    color("#b9cdd8"),
    float(1).sub(exp(fogDistance.mul(-0.0014).mul(exp(fogHeight.mul(-0.025))))),
  )
  // CC0 source models retain their irregular branch structure, UVs and PBR maps.
  const loader = new GLTFLoader()
  async function natureModel(id, tree = false, file = "model.gltf") {
    const assetResources = new Set()
    const assetOwn = (resource) => {
      assetResources.add(resource)
      return own(resource)
    }
    const source = await loader.loadAsync(`/nature/${id}/${file}`)
    const variants = []
    for (const root of source.scene.children) {
      root.position.set(0, 0, 0)
      root.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(root)
      const size = box.getSize(new THREE.Vector3())
      const center = box.getCenter(new THREE.Vector3())
      const extent = tree ? size.y : Math.max(size.x, size.z)
      const parts = []
      root.traverse((mesh) => {
        if (!mesh.isMesh) return
        assetOwn(mesh.geometry)
        const geometry = assetOwn(mesh.geometry.clone())
        geometry.applyMatrix4(mesh.matrixWorld)
        geometry.translate(-center.x, -box.min.y, -center.z)
        geometry.scale(1 / extent, 1 / extent, 1 / extent)
        geometry.computeBoundingSphere()
        const material = assetOwn(mesh.material)
        for (const property of Object.values(material)) if (property?.isTexture) assetOwn(property)
        material.roughness = 1
        material.side = THREE.DoubleSide
        if (material.alphaTest) material.alphaToCoverage = true
        parts.push({ geometry, material })
      })
      variants.push(parts)
    }
    if (disposed) throw Error("Preview cancelled")
    variants.release = () => {
      for (const resource of assetResources) {
        resources.delete(resource)
        resource.dispose()
      }
    }
    return variants
  }
  const loadGround = async (name, srgb = false) => {
    const image = own(await new THREE.TextureLoader().loadAsync(`/nature/${name}.webp`))
    if (srgb) image.colorSpace = THREE.SRGBColorSpace
    image.wrapS = image.wrapT = THREE.RepeatWrapping
    image.anisotropy = 8
    return image
  }
  const [
    treeModels,
    atlasModels,
    mossRocks,
    bareRocks,
    rockDiffuse,
    soilDiffuse,
    rockDisplacement,
    soilDisplacement,
  ] = await Promise.all([
    natureModel("fir_sapling_medium", true),
    natureModel("fir_sapling_medium", true, "atlas.gltf"),
    natureModel("rock_moss_set_01"),
    natureModel("boulder_01"),
    loadGround("boulder_01/boulder_01_diff", true),
    loadGround("forrest_ground_01_diff", true),
    loadGround("rocky_terrain_02_disp"),
    loadGround("forrest_ground_01_disp"),
  ])
  const planar = (image, scale) =>
    triplanarTexture(texture(image), null, null, float(scale), positionWorld, normalWorld)
  const rockSurface = planar(rockDiffuse, 0.22).rgb.mul(color("#b8c5c7"))
  const soilSurface = planar(soilDiffuse, 0.3).rgb.mul(color("#768476"))
  const soilCover = smoothstep(0.63, 0.87, normalWorld.y).mul(
    smoothstep(-0.22, 0.45, mx_noise_float(positionWorld.mul(0.035))),
  )
  const groundDetail = mix(
    planar(rockDisplacement, 0.22).r,
    planar(soilDisplacement, 0.3).r,
    soilCover,
  )
  const groundMaterial = own(
    new THREE.MeshStandardNodeMaterial({
      colorNode: mix(rockSurface, soilSurface, soilCover).mul(
        sin(positionWorld.y.mul(0.7).add(mx_noise_float(positionWorld.mul(0.05)).mul(4)))
          .mul(0.08)
          .add(0.92),
      ),
      aoNode: attribute("skylight"),
      normalNode: bumpMap(groundDetail, 0.2),
      roughness: 0.96,
    }),
  )
  function skylight(geometry, detailed = false) {
    const positions = geometry.attributes.position
    const values = new Float32Array(positions.count).fill(1)
    if (detailed)
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i),
          y = positions.getY(i),
          z = positions.getZ(i)
        const side = x >= centerAt(z) ? 1 : -1
        let open = 0
        for (const [dx, dz] of [
          [2.2, 0],
          [-2.2, 0],
          [0, 2.2],
          [0, -2.2],
        ]) {
          const qx = x + dx,
            qz = z + dz,
            u = (qx - shoreAt(qz, side)) * side
          const obstruction = densityAt(u, y + 3 - riverHeight(qz), qz, side)
          open += obstruction > 0.1 ? 0 : 1
        }
        values[i] = 0.42 + open * 0.145
      }
    geometry.setAttribute("skylight", new THREE.Float32BufferAttribute(values, 1))
  }
  let densityVertices = 0
  const voxel = 1.5,
    nx = 25,
    ny = 37,
    nz = 43
  for (const side of [-1, 1])
    for (let chunk = 0; chunk < 30; chunk++) {
      const start = 2.6 + chunk * 60,
        grid = new Float32Array(nx * ny * nz)
      for (let iz = 0; iz < nz; iz++)
        for (let iy = 0; iy < ny; iy++)
          for (let ix = 0; ix < nx; ix++) {
            const z = start + (iz - 1) * voxel
            grid[ix + nx * (iy + ny * iz)] = bankDensity(-2 + ix * voxel, -3 + iy * voxel, z, side)
          }
      bankFields.set(side + ":" + chunk, sampler3(grid, nx, ny, nz))
      const net = surfaceNets(grid, nx, ny, nz)
      const positions = net.pos
      for (let i = 0; i < positions.length; i += 3) {
        const u = -2 + positions[i] * voxel,
          z = start + (positions[i + 2] - 1) * voxel
        positions[i] = shoreAt(z, side) + side * u
        positions[i + 1] = -3 + positions[i + 1] * voxel + riverHeight(z)
        positions[i + 2] = z
      }
      const indices = []
      for (let i = 0; i < net.idx.length; i += 3) {
        const [a, b, c] = net.idx.subarray(i, i + 3)
        const z = (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2]) / 3
        if (z >= start && z < start + 60) indices.push(a, side > 0 ? b : c, side > 0 ? c : b)
      }
      const geometry = own(new THREE.BufferGeometry())
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
      geometry.setIndex(indices)
      geometry.computeVertexNormals()
      skylight(geometry, true)
      geometry.computeBoundingSphere()
      const mesh = new THREE.Mesh(geometry, groundMaterial)
      mesh.name = "density-bedrock-bank-" + side + "-" + chunk
      mesh.castShadow = mesh.receiveShadow = true
      scene.add(mesh)
      densityVertices += net.nv
    }
  stage.dataset.terrainMethod = "abyssal-surface-nets-density-field"
  stage.dataset.densityVertices = String(densityVertices)
  for (const side of [-1, 1]) {
    const positions = [],
      indices = []
    const rows = 640,
      columns = 72
    for (let z = 0; z <= rows; z++)
      for (let x = 0; x <= columns; x++) {
        const depth = 2.6 + 1800 * (z / rows) ** 1.7
        const across = shoreAt(depth, side) + side * (33.25 + (x / columns) ** 1.5 * 506.75)
        positions.push(across, heightAt(across, depth), depth)
        if (z < rows && x < columns) {
          const i = z * (columns + 1) + x
          if (side > 0)
            indices.push(i, i + columns + 1, i + 1, i + 1, i + columns + 1, i + columns + 2)
          else indices.push(i, i + 1, i + columns + 1, i + 1, i + columns + 2, i + columns + 1)
        }
      }
    const geometry = own(new THREE.BufferGeometry())
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    skylight(geometry)
    const ground = new THREE.Mesh(geometry, groundMaterial)
    ground.receiveShadow = true
    ground.name = side > 0 ? "wooded-headland" : "valley-ridge"
    scene.add(ground)
  }
  const riverPositions = [],
    riverIndices = [],
    riverUvs = []
  const waterRows = 512,
    waterColumns = 24
  for (let row = 0; row <= waterRows; row++)
    for (let col = 0; col <= waterColumns; col++) {
      const z = 2.6 + 1800 * (row / waterRows) ** 1.3,
        across = col / waterColumns
      const x = THREE.MathUtils.lerp(shoreAt(z, -1) - 1.2, shoreAt(z, 1) + 1.2, across)
      riverPositions.push(x, -z * Math.sqrt(1 + riverSlope * riverSlope), 0)
      riverUvs.push(across, z * 0.035)
      if (row < waterRows && col < waterColumns) {
        const i = row * (waterColumns + 1) + col
        riverIndices.push(
          i,
          i + waterColumns + 1,
          i + 1,
          i + 1,
          i + waterColumns + 1,
          i + waterColumns + 2,
        )
      }
    }
  replaceGeometry(water, riverPositions, riverIndices, riverUvs)
  const bedGeometry = own(water.geometry.clone())
  bedGeometry.translate(0, 0, -1.4)
  bedGeometry.computeVertexNormals()
  const bed = new THREE.Mesh(
    bedGeometry,
    own(
      new THREE.MeshStandardNodeMaterial({
        colorNode: planar(rockDiffuse, 0.8).rgb.mul(color("#758d84")),
        roughness: 1,
      }),
    ),
  )
  bed.rotation.copy(water.rotation)
  bed.position.copy(water.position)
  bed.name = "submerged-rock-bed"
  scene.add(bed)
  const widths = Array.from({ length: 101 }, (_, i) => shoreAt(i * 10, 1) - shoreAt(i * 10, -1))
  stage.dataset.riverWidths = JSON.stringify({ min: Math.min(...widths), max: Math.max(...widths) })
  stage.dataset.riverSlope = String(riverSlope)
  stage.dataset.geomorphology = "alpine-glacial-headwaters-bedrock-river"
  let clearance = Infinity
  for (let i = 0; i <= 2000; i++) {
    const point = route.getPoint(i / 2000)
    clearance = Math.min(clearance, point.x - shoreAt(point.z, -1), shoreAt(point.z, 1) - point.x)
    if (point.y < 0.2) throw Error("Camera route intersects terrain")
  }
  if (clearance < 2) throw Error("Camera route leaves the water corridor")
  stage.dataset.routeClearance = clearance.toFixed(2)
  const transform = new THREE.Object3D()
  // Different scans form boulders, angular bank blocks and local bedrock outcrops.
  const rockVariants = [...mossRocks, ...bareRocks]
  let rockCount = 0
  for (const [variant, parts] of rockVariants.entries()) {
    const count = variant === rockVariants.length - 1 ? 64 : 120
    const cells = new Map()
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1
      const z = i < 35 ? 7 + random() * 160 : 80 + random() * 1250
      const outcrop = variant === rockVariants.length - 1
      const inset = outcrop ? 3 + random() * 25 : random() ** 1.6 * 10 - 0.8
      const x = shoreAt(z, side) + side * inset
      const scale = outcrop ? 3.5 + random() ** 2 * 11 : 0.3 + random() ** 2 * 3.4
      const key = Math.floor(z / 90)
      if (!cells.has(key)) cells.set(key, [])
      cells
        .get(key)
        .push([
          x,
          surfaceAt(x, z) - scale * (outcrop ? 0.14 : 0.05),
          z,
          scale,
          (random() - 0.5) * 0.25,
          random() * Math.PI * 2,
          (random() - 0.5) * 0.22,
          0.9 + random() * 0.2,
        ])
    }
    for (const [cell, placements] of cells) {
      const lod = new THREE.LOD()
      lod.position.set(centerAt(cell * 90 + 45), riverHeight(cell * 90 + 45), cell * 90 + 45)
      const group = new THREE.Group()
      const meshes = parts.map(({ geometry, material }) =>
        own(new THREE.InstancedMesh(geometry, material, placements.length)),
      )
      for (const [i, [x, y, z, scale, rx, ry, rz, sx]] of placements.entries()) {
        transform.position.set(x - lod.position.x, y - lod.position.y, z - lod.position.z)
        transform.rotation.set(rx, ry, rz)
        transform.scale.set(scale * sx, scale, scale)
        transform.updateMatrix()
        for (const mesh of meshes) mesh.setMatrixAt(i, transform.matrix)
      }
      for (const mesh of meshes) {
        mesh.name = "scanned-river-rock-" + variant
        mesh.castShadow = mesh.receiveShadow = true
        mesh.computeBoundingSphere()
        group.add(mesh)
      }
      lod.addLevel(group, 0)
      lod.addLevel(new THREE.Group(), 420)
      scene.add(lod)
    }
    rockCount += count
  }

  // One instanced draw for blades. The seed affects placement once; wind is a
  // vertex shader driven by the same visible-time uniform as the water.
  const blade = own(new THREE.PlaneGeometry(0.055, 1, 1, 4))
  blade.translate(0, 0.5, 0)
  const bladeVertices = blade.attributes.position
  for (let i = 0; i < bladeVertices.count; i++)
    bladeVertices.setX(i, bladeVertices.getX(i) * Math.pow(1 - bladeVertices.getY(i), 0.7))
  blade.computeVertexNormals()
  const phase = float(instanceIndex).mul(0.618)
  const wind = sin(seconds.mul(1.3).add(phase))
    .mul(0.095)
    .add(sin(seconds.mul(0.43).add(phase.mul(0.13))).mul(0.07))
  const grassMaterial = own(
    new THREE.MeshStandardNodeMaterial({
      colorNode: mix(color("#304d2d"), color("#8caa68"), uv().y),
      positionNode: positionLocal.add(
        vec3(wind.mul(pow(uv().y, 2)), 0, wind.mul(pow(uv().y, 2)).mul(0.45)),
      ),
      side: THREE.DoubleSide,
      roughness: 0.9,
    }),
  )
  const grass = new THREE.InstancedMesh(blade, grassMaterial, 6000)
  own(grass)
  grass.name = "wind-grass"
  const grassPoints = []
  for (
    let attempts = 0;
    grassPoints.length < grass.count && attempts < grass.count * 30;
    attempts++
  ) {
    const side = random() > 0.5 ? 1 : -1,
      z = 12 + random() * 1350
    const x = shoreAt(z, side) + side * (3 + random() * 18)
    if (slopeAt(x, z) > 0.75 || noise(x * 0.12, z * 0.11) < 0.5) continue
    grassPoints.push([x, surfaceAt(x, z), z, 0.12 + random() * 0.25])
  }
  grass.count = grassPoints.length
  // Random order retains coverage along the whole route when detail is reduced.
  for (const [i, [x, y, z, height]] of grassPoints.entries()) {
    transform.position.set(x, y, z)
    transform.rotation.set(0, random() * Math.PI * 2, (random() - 0.5) * 0.25)
    transform.scale.set(0.8 + random() * 0.7, height, 1)
    transform.updateMatrix()
    grass.setMatrixAt(i, transform.matrix)
  }
  grass.computeBoundingSphere()
  scene.add(grass)
  // Bake two fixed views of each real model into a shared, transparent atlas.
  // Far trees keep the same silhouettes and light; they do not face the camera.
  const atlas = own(new THREE.RenderTarget(1536, 1024, { samples: 4 }))
  atlas.texture.colorSpace = THREE.SRGBColorSpace
  atlas.texture.generateMipmaps = true
  atlas.texture.minFilter = THREE.LinearMipmapLinearFilter
  atlas.scissorTest = true
  const bakeScene = new THREE.Scene()
  bakeScene.add(new THREE.HemisphereLight("#dbeafa", "#5b6152", 1.65))
  const bakeSun = new THREE.DirectionalLight("#fff5e2", 3.2)
  bakeSun.position.copy(sunOffset)
  bakeScene.add(bakeSun)
  const bakeCamera = new THREE.OrthographicCamera(-0.6, 0.6, 0.6, -0.6, 0.1, 10)
  renderer.setClearColor(0, 0)
  // A WebGPU attachment clear ignores scissor. Preserve all six baked cells.
  renderer.setRenderTarget(atlas)
  renderer.clear()
  renderer.autoClear = false
  for (const [variant, parts] of atlasModels.entries()) {
    const model = new THREE.Group()
    for (const { geometry, material } of parts) model.add(new THREE.Mesh(geometry, material))
    bakeScene.add(model)
    for (let view = 0; view < 2; view++) {
      atlas.viewport.set(variant * 512, view * 512, 512, 512)
      atlas.scissor.copy(atlas.viewport)
      renderer.setRenderTarget(atlas)
      bakeCamera.position.set(view ? 4 : 0, 0.5, view ? 0 : 4)
      bakeCamera.lookAt(0, 0.5, 0)
      await renderer.compileAsync(bakeScene, bakeCamera)
      renderer.render(bakeScene, bakeCamera)
    }
    bakeScene.remove(model)
  }
  renderer.setRenderTarget(null)
  renderer.autoClear = true
  atlasModels.release()
  const farMaterial = own(
    new THREE.MeshBasicNodeMaterial({
      map: atlas.texture,
      alphaTest: 0.16,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  )
  const farGeometries = treeModels.map((_, variant) => {
    const geometry = own(new THREE.BufferGeometry())
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        [
          -0.6, -0.1, 0, 0.6, -0.1, 0, 0.6, 1.1, 0, -0.6, 1.1, 0, 0, -0.1, -0.6, 0, -0.1, 0.6, 0,
          1.1, 0.6, 0, 1.1, -0.6,
        ],
        3,
      ),
    )
    const coordinates = []
    for (let view = 0; view < 2; view++)
      for (const [u, v] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ])
        coordinates.push((variant + u) / 3, (view + v) / 2)
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(coordinates, 2))
    geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])
    geometry.computeVertexNormals()
    return geometry
  })
  const forest = new THREE.Group()
  forest.name = "riparian-conifer-forest"
  scene.add(forest)
  let treeCount = 0,
    leftCount = 0,
    rightCount = 0,
    minTreeZ = Infinity
  const outerTrees = treeModels.map(() => [])
  function plantCell(variant, placements, near) {
    const lod = new THREE.LOD()
    lod.position.set(
      ...placements.reduce((sum, p) => sum.map((n, i) => n + p[i] / placements.length), [0, 0, 0]),
    )
    const detailed = new THREE.Group()
    const meshes = (near ? treeModels[variant] : []).map(({ geometry, material }) =>
      own(new THREE.InstancedMesh(geometry, material, placements.length)),
    )
    const distant = own(
      new THREE.InstancedMesh(farGeometries[variant], farMaterial, placements.length),
    )
    for (const [i, [x, y, z, height, yaw, side]] of placements.entries()) {
      transform.position.set(x - lod.position.x, y - lod.position.y, z - lod.position.z)
      transform.rotation.set((hash(x, z) - 0.5) * 0.035, yaw, (hash(z, x) - 0.5) * 0.045)
      transform.scale.set(height * (0.88 + hash(x + 1, z) * 0.24), height, height)
      transform.updateMatrix()
      for (const mesh of [...meshes, distant]) mesh.setMatrixAt(i, transform.matrix)
      if (side < 0) leftCount++
      else rightCount++
      minTreeZ = Math.min(minTreeZ, z)
    }
    for (const mesh of meshes) {
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.computeBoundingSphere()
      detailed.add(mesh)
    }
    distant.computeBoundingSphere()
    if (near) {
      lod.addLevel(detailed, 0)
      lod.addLevel(distant, 32, 0)
      forest.add(lod)
    } else {
      // LOD.clone() copies levels, not arbitrary children. Keep outer trees
      // in a level too so the authoring GLB includes every instance.
      lod.addLevel(distant, 0)
      forest.add(lod)
    }
    treeCount += placements.length
  }
  for (let chunk = 0; chunk < 48; chunk++) {
    const start = 12 + chunk * 30
    const cells = new Map()
    for (let attempt = 0, accepted = 0; accepted < 260 && attempt < 15000; attempt++) {
      const side = accepted % 2 ? 1 : -1,
        z = start + random() * 30
      const inset = random() < 0.55 ? 4.5 + random() ** 1.3 * 24 : 28 + random() * 100
      const x = shoreAt(z, side) + side * inset,
        y = surfaceAt(x, z)
      if (slopeAt(x, z) > 0.94 || y - riverHeight(z) > 95 || noise(x * 0.037, z * 0.025) < 0.27)
        continue
      const variant = Math.floor(random() * treeModels.length)
      const height = (inset < 16 ? 6 : 9) + random() ** 0.8 * (inset < 16 ? 10 : 15)
      const placement = [x, y, z, height, random() * Math.PI * 2, side]
      if (inset >= 18) {
        outerTrees[variant].push(placement)
        accepted++
        continue
      }
      const key = [side, variant].join(":")
      if (!cells.has(key)) cells.set(key, { variant, placements: [] })
      cells.get(key).placements.push(placement)
      accepted++
    }
    for (const { variant, placements } of cells.values()) plantCell(variant, placements, true)
  }
  for (const [variant, placements] of outerTrees.entries())
    if (placements.length) plantCell(variant, placements, false)
  stage.dataset.treeSource = "polyhaven-fir-three-variants"
  stage.dataset.treeAtlas = "model-derived-two-fixed-views"
  stage.dataset.treeInstances = String(treeCount)
  stage.dataset.treeCountLeft = String(leftCount)
  stage.dataset.treeCountRight = String(rightCount)
  stage.dataset.firstTreeZ = minTreeZ.toFixed(2)
  stage.dataset.forestChunks = String(forest.children.length)
  stage.dataset.bankRiseAt20 = JSON.stringify(
    [-1, 1].map((side) => surfaceAt(shoreAt(22, side) + side * 20, 22) - riverHeight(22)),
  )
  stage.dataset.grassInstances = String(grass.count)
  stage.dataset.rockInstances = String(rockCount)
  stage.dataset.sceneObjects = String(scene.children.length)
  const bankX = [0, 103, 252, 459, 802, 1118, 1414, 1672]
  const bankY = [579, 558, 552, 549, 548, 545, 546, 544]
  const bank = (x) => {
    const px = THREE.MathUtils.clamp(x * 1672, 0, 1672)
    for (let i = 0; i < bankX.length - 1; i++)
      if (px <= bankX[i + 1])
        return (
          THREE.MathUtils.lerp(
            bankY[i],
            bankY[i + 1],
            (px - bankX[i]) / (bankX[i + 1] - bankX[i]),
          ) / 877
        )
    return bankY[7] / 877
  }
  function replaceGeometry(mesh, vertices, indices, uvs) {
    resources.delete(mesh.geometry)
    mesh.geometry.dispose()
    mesh.geometry = own(new THREE.BufferGeometry())
    mesh.geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3))
    mesh.geometry.setIndex(indices)
    if (uvs) mesh.geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2))
    mesh.geometry.computeBoundingSphere()
  }
  function resize() {
    const width = innerWidth,
      height = innerHeight
    renderer.setSize(width, height)
    camera.aspect = reference.aspect = width / height
    camera.fov = reference.fov = Math.min(
      HOME_FOV,
      THREE.MathUtils.radToDeg(
        2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(48)) / camera.aspect),
      ),
    )
    camera.updateProjectionMatrix()
    reference.updateProjectionMatrix()
    projection.value.multiplyMatrices(reference.projectionMatrix, reference.matrixWorldInverse)
    const layout = homeWindowProjection(width, height),
      r = layout.room,
      l = layout.lake
    size.value.set(width, height)
    roomRect.value.set(r.x, r.y, r.width, r.height)
    const photoPoint = (x, y, z) => {
      const direction = new THREE.Vector3(
        (2 * (r.x + (x / HOME_ROOM.width) * r.width)) / width - 1,
        1 - (2 * (r.y + (y / HOME_ROOM.height) * r.height)) / height,
        0.5,
      )
        .unproject(reference)
        .sub(reference.position)
      return reference.position
        .clone()
        .addScaledVector(direction, (z - HOME_POSITION.z) / direction.z)
    }
    const outer = [
      new THREE.Vector3(2.22, 3.15, REAR_WINDOW_Z),
      new THREE.Vector3(-2.22, 3.15, REAR_WINDOW_Z),
      new THREE.Vector3(-2.22, 0, REAR_WINDOW_Z),
      new THREE.Vector3(2.22, 0, REAR_WINDOW_Z),
    ]
    const rim = [
      photoPoint(95, 43, REAR_WINDOW_Z),
      photoPoint(1492, 43, REAR_WINDOW_Z),
      photoPoint(1492, 796, REAR_WINDOW_Z - 0.12),
      photoPoint(95, 796, REAR_WINDOW_Z - 0.12),
    ]
    const opening = [
      photoPoint(197, 126, REAR_WINDOW_Z + 0.18),
      photoPoint(1390, 126, REAR_WINDOW_Z + 0.18),
      photoPoint(1390, 737, REAR_WINDOW_Z + 0.18),
      photoPoint(197, 737, REAR_WINDOW_Z + 0.18),
    ]
    const vertices = [],
      indices = []
    for (const [a, b] of [
      [outer, rim],
      [rim, opening],
    ])
      for (let i = 0; i < 4; i++) {
        const next = (i + 1) % 4,
          offset = vertices.length / 3
        for (const point of [a[i], a[next], b[next], b[i]]) vertices.push(...point.toArray())
        indices.push(offset, offset + 2, offset + 1, offset, offset + 3, offset + 2)
      }
    replaceGeometry(room, vertices, indices)
    const landscape = [],
      landscapeIndices = [],
      landscapeUvs = [],
      columns = 80,
      rows = 32
    for (let y = 0; y <= rows; y++)
      for (let x = 0; x <= columns; x++) {
        const px = -1 + (3 * x) / columns,
          py = THREE.MathUtils.lerp(-2, bank(px), y / rows)
        const ray = new THREE.Vector3(
          (2 * (l.x + px * l.width)) / width - 1,
          1 - (2 * (l.y + py * l.height)) / height,
          0.5,
        )
          .unproject(reference)
          .sub(reference.position)
          .normalize()
        const point = reference.position.clone().addScaledVector(ray, 3100 / ray.z)
        point.y = Math.max(0, point.y)
        landscape.push(...point.toArray())
        const registered = new THREE.Vector3(px, py, 1).applyMatrix3(registration)
        landscapeUvs.push(registered.x / registered.z, 1 - registered.y / registered.z)
        if (x < columns && y < rows) {
          const i = y * (columns + 1) + x
          landscapeIndices.push(i, i + 1, i + columns + 1, i + 1, i + columns + 2, i + columns + 1)
        }
      }
    replaceGeometry(mountains, landscape, landscapeIndices, landscapeUvs)
    mirror.reflector.resolutionScale = Math.min(
      0.65,
      1024 / Math.max(width * quality, height * quality),
    )
    stage.dataset.buffer = `${canvas.width}x${canvas.height}`
    requestDraw()
  }
  function stopTour() {
    tourStarted = null
    tourButton.textContent = "往返预览"
    tourButton.setAttribute("aria-pressed", "false")
  }
  function setPosition(value) {
    scrollTo({
      top: value * (document.documentElement.scrollHeight - innerHeight),
      behavior: "instant",
    })
    target = value
    requestDraw()
  }
  for (const button of stage.querySelectorAll("[data-position]"))
    listen(button, "click", () => {
      stopTour()
      setPosition(Number(button.dataset.position))
    })
  listen(tourButton, "click", () => {
    if (tourStarted !== null) {
      stopTour()
      return
    }
    if (motion.matches) {
      setPosition(target > 0.5 ? 0 : 1)
      return
    }
    tourStarted = performance.now()
    tourButton.textContent = "停止预览"
    tourButton.setAttribute("aria-pressed", "true")
    requestDraw()
  })
  for (const type of ["wheel", "touchstart", "keydown"])
    listen(window, type, stopTour, { passive: true })
  listen(
    window,
    "scroll",
    () => {
      target = scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)
      requestDraw()
    },
    { passive: true },
  )
  listen(window, "resize", resize)
  listen(motion, "change", () => {
    stopTour()
    lastFrame = sampleStart = sampleFrames = 0
    requestDraw()
  })
  listen(document, "visibilitychange", () => {
    cancelAnimationFrame(frame)
    frame = 0
    sampleStart = sampleFrames = 0
    if (document.visibilityState === "visible") {
      lastFrame = 0
      if (tourStarted !== null) stopTour()
      requestDraw()
    }
  })
  function requestDraw() {
    if (
      !frame &&
      !disposed &&
      stage.dataset.ready === "true" &&
      document.visibilityState === "visible"
    )
      frame = requestAnimationFrame(draw)
  }
  function draw(now) {
    frame = 0
    if (disposed || document.visibilityState !== "visible") return
    const period = 1000 / 45,
      interval = now - lastDraw
    if (!motion.matches && interval < period - 0.5) {
      requestDraw()
      return
    }
    const dt = lastFrame ? (now - lastFrame) / 1000 : 0
    lastFrame = now
    // An early tolerance hit still consumes a complete frame slot. Otherwise a
    // tick just under one period can be counted twice on the next RAF.
    lastDraw += Math.max(1, Math.floor(interval / period)) * period
    if (tourStarted !== null) {
      const t = Math.min(1, (now - tourStarted) / 60000)
      setPosition((1 - Math.cos(t * Math.PI * 2)) / 2)
      if (t === 1) stopTour()
    }
    if (!motion.matches) elapsed += dt
    seconds.value = motion.matches ? 0 : elapsed
    progress = motion.matches ? target : dampWorldProgress(progress, target, Math.min(dt, 0.1))
    updateCamera(progress)
    sun.target.position.set(
      Math.round(camera.position.x / 8) * 8,
      0,
      Math.round(camera.position.z / 8) * 8,
    )
    sun.position.copy(sun.target.position).add(sunOffset)
    // The physical aperture has passed out of view. Its back is a cutaway,
    // matching the current homepage's wall convention, with no opacity switch.
    room.visible = camera.position.z <= REAR_WINDOW_Z
    const began = performance.now()
    try {
      renderer.render(scene, camera)
    } catch (error) {
      fail(error)
      return
    }
    frames++
    Object.assign(stage.dataset, {
      frames: String(frames),
      progress: progress.toFixed(6),
      environmentTime: seconds.value.toFixed(4),
      cpuSubmitMs: (performance.now() - began).toFixed(3),
      camera: camera.position
        .toArray()
        .map((n) => n.toFixed(4))
        .join(","),
      orientation: camera.quaternion
        .toArray()
        .map((n) => n.toFixed(5))
        .join(","),
      drawCalls: String(renderer.info.render.drawCalls),
      triangles: String(renderer.info.render.triangles),
      liveResources: String(resources.size),
      region:
        progress < 5 / 14
          ? "window-shore"
          : progress < 9 / 14
            ? "forest-valley"
            : progress < 12 / 14
              ? "rock-gorge"
              : "headwaters",
    })
    for (const button of stage.querySelectorAll("[data-position]"))
      button.setAttribute(
        "aria-pressed",
        String(Math.abs(Number(button.dataset.position) - progress) < 0.02),
      )
    if (motion.matches) {
      sampleStart = sampleFrames = 0
    } else if (!sampleStart) {
      sampleStart = now
      sampleFrames = 0
    }
    if (!motion.matches) sampleFrames++
    if (now - sampleStart > 3000 && !motion.matches) {
      const fps = (sampleFrames * 1000) / (now - sampleStart)
      stage.dataset.sampleFps = fps.toFixed(2)
      if (fps < 27) {
        if (quality > 0.75) {
          quality = Math.max(0.75, quality - 0.25)
          renderer.setPixelRatio(quality)
          resize()
        } else if (grass.count > 2000) {
          grass.count = Math.max(2000, Math.round(grass.count * 0.75))
          stage.dataset.grassInstances = String(grass.count)
        }
      }
      sampleStart = now
      sampleFrames = 0
    }
    if (!motion.matches || Math.abs(progress - target) > 0.00001) requestDraw()
  }
  if (new URLSearchParams(location.search).get("export") === "river") {
    // Authoring only: preserve the reviewed world as a standard instanced glTF.
    // The website loads the packed result, never the source high-poly tree.
    const pixels = await renderer.readRenderTargetPixelsAsync(atlas, 0, 0, 1536, 1024)
    for (let cell = 0; cell < 6; cell++) {
      let covered = 0
      for (let y = 0; y < 512; y++)
        for (let x = 0; x < 512; x++)
          if (pixels[((Math.floor(cell / 3) * 512 + y) * 1536 + (cell % 3) * 512 + x) * 4 + 3] > 20)
            covered++
      if (covered < 500) throw Error(`Tree atlas cell ${cell} is empty`)
    }
    const image = document.createElement("canvas")
    image.width = 1536
    image.height = 1024
    const paint = image.getContext("2d")
    const rgba = paint.createImageData(1536, 1024)
    rgba.data.set(pixels)
    paint.putImageData(rgba, 0, 0)
    const atlasImage = own(new THREE.CanvasTexture(image))
    atlasImage.colorSpace = THREE.SRGBColorSpace
    const exported = new THREE.Group()
    exported.name = "river-world"
    exported.userData = {
      version: 1,
      routeLength: route.getLength(),
      riverSlope,
      trees: treeCount,
      treesLeft: leftCount,
      treesRight: rightCount,
      densityVertices,
      upstream: "Noniv/abyssal-garden@a596354eff400d458bc2aeb9bdf5e0a9734b2bcf",
    }
    for (const object of scene.children)
      if (![room, mountains, water, skyDome, sky, sun, sun.target].includes(object))
        exported.add(object.clone(true))
    const waterTemplate = new THREE.Mesh(water.geometry, new THREE.MeshBasicMaterial())
    waterTemplate.position.copy(water.position)
    waterTemplate.quaternion.copy(water.quaternion)
    waterTemplate.name = "river-water-template"
    exported.add(waterTemplate)
    const groundExport = new THREE.MeshStandardMaterial({ roughness: 0.96 })
    const grassExport = new THREE.MeshStandardMaterial({
      color: "#536d41",
      roughness: 1,
      side: THREE.DoubleSide,
    })
    const atlasExport = new THREE.MeshBasicMaterial({
      map: atlasImage,
      alphaTest: 0.16,
      side: THREE.DoubleSide,
      toneMapped: false,
    })
    exported.traverse((object) => {
      if (object.isLOD && object.levels.length)
        object.userData.riverLodDistances = object.levels.map((level) => level.distance)
      if (!object.isMesh) return
      object.userData.riverShadow = object.castShadow
      object.userData.riverReceiveShadow = object.receiveShadow
      if (
        object.material === groundMaterial ||
        object === exported.getObjectByName("submerged-rock-bed")
      ) {
        object.userData.riverMaterial = object.name === "submerged-rock-bed" ? "bed" : "terrain"
        object.material = groundExport
        object.geometry = object.geometry.clone()
        if (object.geometry.attributes.skylight) {
          object.geometry.setAttribute("_SKYLIGHT", object.geometry.attributes.skylight)
          object.geometry.deleteAttribute("skylight")
        }
      } else if (object.material === farMaterial) object.material = atlasExport
      else if (object.material === grassMaterial) {
        object.material = grassExport
        object.userData.riverMaterial = "grass"
      }
    })
    const binary = await new GLTFExporter().parseAsync(exported, {
      binary: true,
      onlyVisible: false,
      maxTextureSize: 2048,
    })
    const link = document.createElement("a")
    link.href = URL.createObjectURL(new Blob([binary], { type: "model/gltf-binary" }))
    link.download = "river.raw.glb"
    link.click()
    stage.dataset.exportState = "ready"
    return
  }
  resize()
  updateCamera(0)
  stage.dataset.ready = "true"
  stage.dataset.state = "running"
  stage.dataset.seed = "1827"
  controls.forEach((button) => {
    button.disabled = false
  })
  lastFrame = lastDraw = performance.now()
  requestDraw()
}
start().catch(fail)

// Adapted from Noniv/abyssal-garden, a596354, source/src/math.js.
// Copyright (c) 2026 Maksymilian Dendura. MIT; see docs/licenses/Abyssal-Garden-MIT.txt.
function surfaceNets(D, nx, ny, nz) {
  let pos = new Float32Array(1 << 20),
    nv = 0
  let idx = new Uint32Array(1 << 21),
    ni = 0
  const sl = nx * ny
  let cur = new Int32Array(sl),
    prev = new Int32Array(sl)
  for (let z = 0; z < nz - 1; z++) {
    for (let y = 0; y < ny - 1; y++) {
      let i0 = nx * (y + ny * z)
      for (let x = 0; x < nx - 1; x++, i0++) {
        const d0 = D[i0],
          d1 = D[i0 + 1],
          d2 = D[i0 + nx],
          d3 = D[i0 + nx + 1]
        const d4 = D[i0 + sl],
          d5 = D[i0 + sl + 1],
          d6 = D[i0 + sl + nx],
          d7 = D[i0 + sl + nx + 1]
        const m =
          (d0 > 0) |
          ((d1 > 0) << 1) |
          ((d2 > 0) << 2) |
          ((d3 > 0) << 3) |
          ((d4 > 0) << 4) |
          ((d5 > 0) << 5) |
          ((d6 > 0) << 6) |
          ((d7 > 0) << 7)
        if (m === 0 || m === 255) continue
        let sx = 0,
          sy = 0,
          sz = 0,
          n = 0,
          t
        if (d0 > 0 !== d1 > 0) {
          t = d0 / (d0 - d1)
          sx += t
          n++
        }
        if (d2 > 0 !== d3 > 0) {
          t = d2 / (d2 - d3)
          sx += t
          sy += 1
          n++
        }
        if (d4 > 0 !== d5 > 0) {
          t = d4 / (d4 - d5)
          sx += t
          sz += 1
          n++
        }
        if (d6 > 0 !== d7 > 0) {
          t = d6 / (d6 - d7)
          sx += t
          sy += 1
          sz += 1
          n++
        }
        if (d0 > 0 !== d2 > 0) {
          t = d0 / (d0 - d2)
          sy += t
          n++
        }
        if (d1 > 0 !== d3 > 0) {
          t = d1 / (d1 - d3)
          sy += t
          sx += 1
          n++
        }
        if (d4 > 0 !== d6 > 0) {
          t = d4 / (d4 - d6)
          sy += t
          sz += 1
          n++
        }
        if (d5 > 0 !== d7 > 0) {
          t = d5 / (d5 - d7)
          sy += t
          sx += 1
          sz += 1
          n++
        }
        if (d0 > 0 !== d4 > 0) {
          t = d0 / (d0 - d4)
          sz += t
          n++
        }
        if (d1 > 0 !== d5 > 0) {
          t = d1 / (d1 - d5)
          sz += t
          sx += 1
          n++
        }
        if (d2 > 0 !== d6 > 0) {
          t = d2 / (d2 - d6)
          sz += t
          sy += 1
          n++
        }
        if (d3 > 0 !== d7 > 0) {
          t = d3 / (d3 - d7)
          sz += t
          sx += 1
          sy += 1
          n++
        }
        if (nv * 3 + 3 > pos.length) {
          const p2 = new Float32Array(pos.length * 2)
          p2.set(pos)
          pos = p2
        }
        const vi = nv++
        pos[vi * 3] = x + sx / n
        pos[vi * 3 + 1] = y + sy / n
        pos[vi * 3 + 2] = z + sz / n
        const ci = x + nx * y
        cur[ci] = vi
        if (ni + 18 > idx.length) {
          const i2 = new Uint32Array(idx.length * 2)
          i2.set(idx)
          idx = i2
        }
        const s0 = d0 > 0
        let a, b, c, d
        if (d1 > 0 !== s0 && y > 0 && z > 0) {
          a = vi
          b = cur[ci - nx]
          c = prev[ci - nx]
          d = prev[ci]
          if (s0) {
            idx[ni++] = a
            idx[ni++] = b
            idx[ni++] = c
            idx[ni++] = a
            idx[ni++] = c
            idx[ni++] = d
          } else {
            idx[ni++] = a
            idx[ni++] = c
            idx[ni++] = b
            idx[ni++] = a
            idx[ni++] = d
            idx[ni++] = c
          }
        }
        if (d2 > 0 !== s0 && x > 0 && z > 0) {
          a = vi
          b = prev[ci]
          c = prev[ci - 1]
          d = cur[ci - 1]
          if (s0) {
            idx[ni++] = a
            idx[ni++] = b
            idx[ni++] = c
            idx[ni++] = a
            idx[ni++] = c
            idx[ni++] = d
          } else {
            idx[ni++] = a
            idx[ni++] = c
            idx[ni++] = b
            idx[ni++] = a
            idx[ni++] = d
            idx[ni++] = c
          }
        }
        if (d4 > 0 !== s0 && x > 0 && y > 0) {
          a = vi
          b = cur[ci - 1]
          c = cur[ci - 1 - nx]
          d = cur[ci - nx]
          if (s0) {
            idx[ni++] = a
            idx[ni++] = b
            idx[ni++] = c
            idx[ni++] = a
            idx[ni++] = c
            idx[ni++] = d
          } else {
            idx[ni++] = a
            idx[ni++] = c
            idx[ni++] = b
            idx[ni++] = a
            idx[ni++] = d
            idx[ni++] = c
          }
        }
      }
    }
    const tmp = cur
    cur = prev
    prev = tmp
  }
  return { pos: pos.subarray(0, nv * 3), idx: idx.subarray(0, ni), nv, ni }
}

// Trilinear density sampling adapted from the same MIT source.
const sampler3 = (D, nx, ny, nz) => (x, y, z) => {
  x = THREE.MathUtils.clamp(x, 0, nx - 1.001)
  y = THREE.MathUtils.clamp(y, 0, ny - 1.001)
  z = THREE.MathUtils.clamp(z, 0, nz - 1.001)
  const ix = x | 0,
    iy = y | 0,
    iz = z | 0,
    fx = x - ix,
    fy = y - iy,
    fz = z - iz
  const i = ix + nx * (iy + ny * iz),
    sl = nx * ny
  const a = THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(D[i], D[i + 1], fx),
    THREE.MathUtils.lerp(D[i + nx], D[i + nx + 1], fx),
    fy,
  )
  const b = THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(D[i + sl], D[i + sl + 1], fx),
    THREE.MathUtils.lerp(D[i + sl + nx], D[i + sl + nx + 1], fx),
    fy,
  )
  return THREE.MathUtils.lerp(a, b, fz)
}
