"use client"

import { memo, useEffect, useRef, useState } from "react"
import Link from "next/link"
import {
  Coffee,
  Frame,
  LampDesk,
  RotateCcw,
  RotateCw,
  Compass,
  X,
  Plus,
  Minus,
  ChevronLeft,
  ChevronRight,
  Undo2,
  Redo2,
  Eraser,
  Focus,
  MapPin,
  Grid2X2,
  Trash2,
  Download,
  Presentation,
} from "lucide-react"
import * as THREE from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { MeshBVH } from "three-mesh-bvh"
import { getConnection } from "../../lib/image-loading"
import { HOME_LAKE } from "../../lib/home-scene"
import {
  compileScene,
  loadRoomModel,
  loadRoomLight,
  preloadSceneModel,
  shaderBatches,
} from "../../lib/scene-preload"
import { lifeObjects, projects, roomTargets, type RoomTarget } from "./projects"
import { coffeeSteam, deskHit, findBooks, takeFromDesk, whiteboardInk, windowLights } from "./desk"
import { bindBooks, bookshelf, dressArchive, subject } from "./books"
import styles from "./room.module.css"
import CabinSounds from "../../components/CabinSounds"
import type { CabinSound } from "../../lib/cabin-audio"
import { useHomeProjectState, type SceneStatus } from "../../components/HomeProjectContext"
import {
  buildCabinWorld,
  clearRearWindow,
  disposeModel,
  floorOcclusion,
} from "../../lib/cabin-world"
import { directWorldCamera, DESK_TARGET, OUTDOOR_FAR } from "../../lib/world-camera"

const pens = [
  ["朱红", "#a43722"],
  ["松绿", "#16594f"],
  ["靛蓝", "#264584"],
] as const
const frameTitle = "终将成为你"

type RoomSceneProps = {
  paused: boolean
  onReady: () => void
  onRoomStatus: (status: "ready" | "error") => void
  onError: () => void
  onChoose: (target: RoomTarget) => void
}

const yieldToBrowser = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

async function prepareRoom(signal: AbortSignal) {
  const { scene: model } = await loadRoomModel(signal)
  try {
    await yieldToBrowser()
    signal.throwIfAborted()
    clearRearWindow(model)
    return model
  } catch (error) {
    disposeModel(model)
    throw error
  }
}

// The two 4K study atlases each expand to 64 MiB. Reserve their full storage,
// then upload strips from the decoded bitmap while the window keeps drawing.
async function uploadRoomTexture(
  renderer: THREE.WebGLRenderer,
  texture: THREE.Texture,
  signal: AbortSignal,
) {
  const image = texture.image
  if (
    typeof ImageBitmap === "undefined" ||
    !(image instanceof ImageBitmap) ||
    image.width < 4096 ||
    Math.max(image.width, image.height) > renderer.capabilities.maxTextureSize
  ) {
    renderer.initTexture(texture)
    return
  }
  const source = new THREE.Texture(image)
  const mipmaps = texture.generateMipmaps
  try {
    texture.source.dataReady = false
    renderer.initTexture(texture)
    texture.source.dataReady = true
    for (let y = 0; y < image.height; y += 256) {
      await yieldToBrowser()
      signal.throwIfAborted()
      const end = Math.min(y + 256, image.height)
      const start = new THREE.Vector2(0, y)
      const strip = new THREE.Box2(start, new THREE.Vector2(image.width, end))
      // Generate the mip chain once, when the last strip is in place.
      texture.generateMipmaps = mipmaps && end === image.height
      renderer.copyTextureToTexture(source, texture, strip, start)
    }
  } finally {
    texture.source.dataReady = true
    texture.generateMipmaps = mipmaps
    source.dispose()
  }
}

// scripts/encode-project-room.mjs --lighting stores the achromatic PMREM
// in one half-float channel. Expand it without a lossy sRGB conversion.
function roomLighting(bytes: ArrayBuffer | null) {
  if (!bytes) return null
  const light = new Uint16Array(bytes)
  const rgba = new Uint16Array(light.length * 4)
  for (let i = 0; i < light.length; i++) {
    rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = light[i]
    rgba[4 * i + 3] = 0x3c00
  }
  const texture = new THREE.DataTexture(rgba, 384, 512, THREE.RGBAFormat, THREE.HalfFloatType)
  texture.mapping = THREE.CubeUVReflectionMapping
  texture.colorSpace = THREE.LinearSRGBColorSpace
  texture.magFilter = texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}
// This component owns all GPU resources. React owns the accessible text layer.
// Both URLs use the same canvas, including during the turn towards the desk.
export const UnifiedScene = memo(function UnifiedScene(props: RoomSceneProps) {
  const navigation = useHomeProjectState()
  const navigationRef = useRef(navigation)
  const hostRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [lampOn, setLampOn] = useState(true)
  const [marked, setMarked] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const [pins, setPins] = useState(false)
  const [pen, setPen] = useState<string>(pens[0][1])
  const penColor = useRef<string>(pens[0][1])
  const pad = useRef<HTMLDialogElement>(null)
  const paper = useRef<HTMLCanvasElement>(null)
  const writer = useRef<number | null>(null)
  const [grid, setGrid] = useState(false)
  const [weight, setWeight] = useState(1)
  const tip = useRef(1)
  const [canUndo, setCanUndo] = useState(false)
  function selectPen(color: string) {
    penColor.current = color
    setPen(color)
  }
  const swatches = pens.map(([name, color]) => (
    <button
      key={name}
      type="button"
      title={name}
      aria-label={name}
      aria-pressed={pen === color}
      onClick={() => selectPen(color)}
    >
      <i style={{ background: color }} />
    </button>
  ))
  const hint = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState("")
  const [bookNumber, setBookNumber] = useState<number | null>(null)
  const inspection = useRef<HTMLDialogElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const latest = useRef(props)
  const controller = useRef<{
    update: () => void
    highlight: (id: RoomTarget | null) => void
    activateDesk: (action: "lamp" | "coffee" | "erase" | "undo" | "redo") => void
    zoom: (delta: number) => void
    pickUp: (item: number | "frame") => void
    turn: (x: number, y: number) => void
    putBack: () => void
    openBoard: () => void
    stroke: (u: number, v: number, event: PointerEvent) => void
    lift: () => void
  } | null>(null)

  useEffect(() => {
    navigationRef.current = navigation
    latest.current = props
    controller.current?.update()
  }, [props, navigation])

  useEffect(() => {
    const host = hostRef.current
    const canvas = canvasRef.current
    if (!host || !canvas) return
    const reduceMedia = matchMedia("(prefers-reduced-motion: reduce)")
    const isReduced = () => reduceMedia.matches
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
      })
    } catch {
      latest.current.onError()
      return
    }
    renderer.setClearColor(0x000000, 0)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.VSMShadowMap
    // Include shadow and reflected draws in the published frame diagnostics.
    renderer.info.autoReset = false
    const scene = new THREE.Scene()
    let environment: THREE.WebGLRenderTarget | null = null
    let lighting: THREE.Texture | null = null
    scene.environmentIntensity = 0.42
    const sunIntensity = 3.05
    const sunWash = { value: 1 }
    const nightMix = { value: new THREE.Vector4() }
    const garland = windowLights()
    scene.add(garland.wire)
    const deskGlow = { value: 1 }
    const evening = new THREE.Color(0xffb875)
    const daylightColor = new THREE.Color(0xffda9f)
    const nightColor = new THREE.Color(0x9fbcff)
    const coolSky = new THREE.Color(0xadc5db)
    const daylight = new THREE.DirectionalLight(0xffdda5, sunIntensity)
    daylight.position.set(-3.85, 3.5, 0.78)
    daylight.target.position.set(0, 0.5, -0.2)
    daylight.castShadow = true
    daylight.shadow.mapSize.set(2048, 2048)
    Object.assign(daylight.shadow.camera, {
      left: -3.6,
      right: 3.6,
      top: 3.6,
      bottom: -3.6,
      near: 0.2,
      far: 10,
    })
    daylight.shadow.normalBias = 0.004
    daylight.shadow.bias = -0.00015
    daylight.shadow.radius = 2.5
    daylight.shadow.blurSamples = 8
    daylight.shadow.needsUpdate = true
    // Camera motion and water animation do not change room shadow casters.
    // Preserve the full VSM map, updating it when a caster actually changes.
    daylight.shadow.autoUpdate = false
    scene.add(daylight, daylight.target)
    // Cone starts just below the actual bulb in the orange reading lamp.
    let lit = true
    const lampIntensity = 4.2
    const taskLight = new THREE.SpotLight(0xffaf54, lampIntensity, 1.45, 0.87, 0.87)
    taskLight.position.set(-1.19, 1.205, -0.645)
    taskLight.target.position.set(-0.93, 0.74, -0.22)
    scene.add(taskLight, taskLight.target)
    // A soft bloom around the actual lamp aperture, depth-tested against the shade.
    const halo = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.46),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { power: { value: 1 } },
        vertexShader: `varying vec2 offset;
      void main(){offset=uv-.5; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `varying vec2 offset; uniform float power;
      void main(){
        float r=length(offset);
        float glow=.24*exp(-19.*r*r)+.46*exp(-180.*r*r);
        gl_FragColor=vec4(1.,.58,.18,power*glow*(1.-smoothstep(.3,.5,r)));
      }`,
      }),
    )
    halo.position.copy(taskLight.position)
    halo.position.y -= 0.018
    halo.renderOrder = 4
    scene.add(halo)
    let bulb: THREE.MeshStandardMaterial | undefined
    let ink: ReturnType<typeof whiteboardInk> | undefined
    let steam: ReturnType<typeof coffeeSteam> | undefined
    let library: THREE.Mesh | undefined
    let books: ReturnType<typeof findBooks> = []
    let carried: ReturnType<typeof takeFromDesk> | null = null
    let liftProgress = 0
    let returning = false
    let warmedAt = -Infinity
    let inkTimer: ReturnType<typeof setTimeout>
    function showInkTools() {
      clearTimeout(inkTimer)
      host!.dataset.writing = "true"
      inkTimer = setTimeout(() => delete host!.dataset.writing, 6000)
    }
    const camera = new THREE.PerspectiveCamera(47, 1, 0.05, 700)
    const controls = new OrbitControls(camera, canvas)
    controls.enablePan = false
    controls.minPolarAngle = 0.45
    controls.maxPolarAngle = Math.PI / 2 - 0.18
    controls.enableDamping = !isReduced()
    controls.dampingFactor = 0.12
    controls.rotateSpeed = 0.65
    controls.zoomSpeed = 0.65
    controls.target.set(0, 1.1, 0)
    // Surface maps preserve material differences; daylight and IBL provide live shading.
    const nodeGeometry = new THREE.SphereGeometry(0.004, 8, 6)
    const nodeMaterial = new THREE.MeshBasicMaterial({ color: 0xafd9e9, toneMapped: false })
    const signalNodes = new THREE.InstancedMesh(nodeGeometry, nodeMaterial, 7)
    const nodePoints = [
      [-0.45, 0.09],
      [-0.5, 0.14],
      [-0.4, 0.14],
      [-0.535, 0.18],
      [-0.475, 0.18],
      [-0.425, 0.18],
      [-0.365, 0.18],
    ]
    nodePoints.forEach(([x, z], index) =>
      signalNodes.setMatrixAt(index, new THREE.Matrix4().makeTranslation(x, 0.759, -z)),
    )
    signalNodes.visible = false
    scene.add(signalNodes)
    let signalStarted = 0
    let world: Awaited<ReturnType<typeof buildCabinWorld>> | null = null
    const homePointer = new THREE.Vector2(),
      homeLook = new THREE.Vector2()
    const parallax = new THREE.Vector3()
    let visibleTime = 0
    let clockTimer: ReturnType<typeof setTimeout> | undefined
    let previousFree = false
    let returnStarted = 0
    const returnPosition = new THREE.Vector3()
    const returnQuaternion = new THREE.Quaternion()

    let model: THREE.Group | null = null
    const lifetime = new AbortController()
    const { signal } = lifetime
    let windowPhase: "loading" | "compiled" | "drawn" = "loading"
    let study: "idle" | "building" | "built" | "failed" = "idle"
    let riverTimer: ReturnType<typeof setTimeout> | undefined
    let frame = 0
    let lastFrame = 0
    let quality = Math.min(window.devicePixelRatio || 1, 1.25)
    let sampleStart = 0,
      sampleFrames = 0,
      lastProgress = 0
    let highlighted: RoomTarget | null = null
    let paintedTarget: RoomTarget | null | undefined
    let mobile = false
    const wideView = window.matchMedia("(min-width: 800px) and (min-aspect-ratio: 5/4)")
    const media = window.matchMedia("(max-width: 767px), (pointer: coarse)")
    const ray = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    const projected = new THREE.Vector3()
    const worldPosition = new THREE.Vector3()
    const hitTrees = new Map<THREE.Mesh, { bounds: THREE.Box3; tree: MeshBVH }>()
    const localRay = new THREE.Ray()
    const localHit = new THREE.Vector3()
    const inverse = new THREE.Matrix4()
    const bakedTextures = new Set<THREE.Texture>()
    const targets = new Map<RoomTarget, THREE.Object3D>()
    const anchors = new Map<RoomTarget, THREE.Object3D>()
    const basePositions = new Map<THREE.Object3D, THREE.Vector3>()
    const buttons = new Map<RoomTarget, HTMLElement>()
    const leaders = new Map<RoomTarget, SVGLineElement>()
    const walls: {
      object: THREE.Mesh
      material: THREE.MeshStandardMaterial
      axis: "x" | "z"
      sign: number
    }[] = []
    for (const id of roomTargets) {
      const button = host.querySelector<HTMLElement>(`[data-room-hotspot="${id}"]`)
      if (button) buttons.set(id, button)
      const line = host.querySelector<SVGLineElement>(`[data-room-leader="${id}"]`)
      if (line) leaders.set(id, line)
    }

    function resetCamera() {
      const portrait = host!.clientWidth / Math.max(host!.clientHeight, 1) < 1
      controls.minDistance = portrait ? 3.1 : 2.4
      controls.maxDistance = portrait ? 7 : 5.8
      if (navigationRef.current.mode !== "free") {
        directWorldCamera(camera, navigationRef.current.progress.current, world?.route)
        return
      }
      // Human-scale view: eyes above the desktop, looking slightly down into the room.
      directWorldCamera(camera, -1)
      controls.target.set(
        camera.aspect < 0.65 ? 0.25 : DESK_TARGET.x,
        camera.aspect < 0.65 ? 1.5 : DESK_TARGET.y,
        DESK_TARGET.z,
      )
      controls.update()
    }

    function schedule() {
      if (frame || signal.aborted || windowPhase === "loading" || document.hidden) return
      clearTimeout(clockTimer)
      frame = requestAnimationFrame(render)
    }

    function stopFrames() {
      clearTimeout(clockTimer)
      cancelAnimationFrame(frame)
      frame = lastFrame = sampleStart = sampleFrames = 0
    }

    function targetFor(object: THREE.Object3D): RoomTarget | null {
      for (let node: THREE.Object3D | null = object; node; node = node.parent) {
        if (roomTargets.includes(node.name as RoomTarget)) return node.name as RoomTarget
      }
      return null
    }

    function visible(mesh: THREE.Object3D) {
      for (let node: THREE.Object3D | null = mesh; node; node = node.parent)
        if (!node.visible) return false
      return true
    }

    // Static local BVHs accelerate both label occlusion and pointer selection.
    // Transform each ray into the mesh's baked local space, so hover lifts stay correct.
    function closestHit() {
      let closest: { distance: number; object: THREE.Mesh; face: number } | null = null
      for (const [mesh, { bounds, tree }] of hitTrees) {
        if (Array.isArray(mesh.material) || mesh.material.opacity <= 0.5 || !visible(mesh)) continue
        inverse.copy(mesh.matrixWorld).invert()
        localRay.copy(ray.ray).applyMatrix4(inverse)
        if (!localRay.intersectBox(bounds, localHit)) continue
        const hit = tree.raycastFirst(localRay, mesh.material.side)
        if (!hit) continue
        localHit.copy(hit.point)
        const distance = localHit.applyMatrix4(mesh.matrixWorld).distanceTo(ray.ray.origin)
        if (!closest || distance < closest.distance)
          closest = { distance, object: mesh, face: hit.faceIndex ?? -1 }
      }
      return closest
    }

    const labelView = new THREE.Matrix4()
    const viewProjection = new THREE.Matrix4()
    function updateLabels(changed: boolean) {
      // The pins and their occluders are static during ambient animation.
      viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      if (!changed && labelView.equals(viewProjection)) return
      labelView.copy(viewProjection)
      const width = host!.clientWidth
      const height = host!.clientHeight
      const occupied: { left: number; right: number; top: number; bottom: number }[] = []
      for (const [id, anchor] of anchors) {
        const button = buttons.get(id)
        if (!button) continue
        if (carried || navigationRef.current.progress.current > -0.78) {
          button.hidden = true
          const leader = leaders.get(id)
          if (leader) leader.style.display = "none"
          continue
        }
        anchor.getWorldPosition(worldPosition)
        projected.copy(worldPosition).project(camera)
        let visible =
          projected.z > -1 &&
          projected.z < 1 &&
          Math.abs(projected.x) < (mobile ? 1 : 0.94) &&
          Math.abs(projected.y) < 0.9
        if (visible) {
          const distance = camera.position.distanceTo(worldPosition)
          ray.set(camera.position, worldPosition.clone().sub(camera.position).normalize())
          const hit = closestHit()
          visible = !hit || hit.distance > distance - 0.045 || targetFor(hit.object) === id
        }
        button.hidden = !visible
        const leader = leaders.get(id)
        if (leader) leader.style.display = "none"
        if (!visible) continue
        const originalX = ((projected.x + 1) * width) / 2
        const originalY = ((1 - projected.y) * height) / 2
        const halfWidth = 24,
          topSpace = 24
        const offsets = [0, -50, 50, -100, 100, -150, 150, -200, 200]
        let position: { x: number; y: number } | null = null
        for (const dy of offsets) {
          for (const dx of [0, -60, 60, -120, 120]) {
            const x = Math.max(
              halfWidth + 8,
              Math.min(width - halfWidth - (mobile ? 55 : 8), originalX + dx),
            )
            const y = Math.max(topSpace + 15, Math.min(height - 62, originalY + dy))
            const rect = {
              left: x - halfWidth,
              right: x + halfWidth,
              top: y - topSpace,
              bottom: y + 24,
            }
            if (
              occupied.some(
                (other) =>
                  rect.left < other.right + 3 &&
                  rect.right > other.left - 3 &&
                  rect.top < other.bottom + 3 &&
                  rect.bottom > other.top - 3,
              )
            )
              continue
            occupied.push(rect)
            position = { x, y }
            break
          }
          if (position) break
        }
        if (!position) {
          button.hidden = true
          continue
        }
        button.style.transform = `translate(${position.x}px,${position.y}px) translate(-50%,-50%)`
        button.style.setProperty(
          "--label-offset",
          `${Math.max(102 - position.x, Math.min(0, width - 102 - position.x))}px`,
        )
        button.toggleAttribute("data-below", position.y < 130)
        if (leader && Math.hypot(position.x - originalX, position.y - originalY) > 6) {
          leader.setAttribute("x1", String(originalX))
          leader.setAttribute("y1", String(originalY))
          leader.setAttribute("x2", String(position.x))
          leader.setAttribute("y2", String(position.y))
          leader.style.display = "block"
        }
      }
    }

    function targetPixelRatio() {
      return navigationRef.current.progress.current > 0
        ? quality
        : Math.min(window.devicePixelRatio || 1, mobile ? 1.25 : 1.75)
    }

    function render(now: number) {
      frame = 0
      if (signal.aborted || !world || windowPhase === "loading" || document.hidden) return
      if (navigationRef.current.progress.current < 0 && study !== "built") return
      if (lastFrame && !isReduced() && now - lastFrame < 1000 / 60 - 1) {
        schedule()
        return
      }
      const elapsed = lastFrame ? Math.max(0, (now - lastFrame) / 1000) : 0
      const dt = lastFrame ? Math.min(elapsed, 0.05) : 1 / 60
      lastFrame = now
      const pixelRatio = targetPixelRatio()
      if (renderer.getPixelRatio() !== pixelRatio) renderer.setPixelRatio(pixelRatio)
      const narrative = navigationRef.current.mode !== "free"
      if (controls.enabled) controls.update()
      const progress = navigationRef.current.progress.current
      const moving = Math.abs(lastProgress - progress) > 0.00001
      if (narrative) {
        directWorldCamera(camera, progress, world?.route)
        if (returnStarted) {
          const t = isReduced() ? 1 : Math.min(1, (now - returnStarted) / 350)
          const blend = t * t * (3 - 2 * t)
          camera.position.lerpVectors(returnPosition, camera.position, blend)
          camera.quaternion.slerpQuaternions(returnQuaternion, camera.quaternion, blend)
          if (t === 1) returnStarted = 0
        }
      }
      if ((!narrative || returnStarted) && camera.far !== OUTDOOR_FAR) {
        camera.far = OUTDOOR_FAR
        camera.updateProjectionMatrix()
      }
      // Always use the same still pose, including when the OS preference
      // changes while the lake and the birds are already moving.
      if (isReduced()) {
        visibleTime = 0
        warmedAt = -Infinity
      } else if (document.documentElement.classList.contains("splash-seen")) visibleTime += elapsed
      steam?.(visibleTime - warmedAt, camera)
      const looking = narrative && !isReduced() && Math.abs(progress) < 0.25
      if (looking) {
        homeLook.lerp(homePointer, -Math.expm1(-10 * dt))
        if (homeLook.distanceToSquared(homePointer) < 0.000001) homeLook.copy(homePointer)
        // Pointer observation moves the actual eye. Architecture, shoreline
        // and reflections therefore share the same perspective/parallax.
        const weight = 1 - THREE.MathUtils.smoothstep(Math.abs(progress), 0, 0.25)
        camera.position.add(
          parallax
            .set(homeLook.x * 0.012, -homeLook.y * 0.008, 0)
            .applyQuaternion(camera.quaternion)
            .multiplyScalar(weight),
        )
      } else homeLook.copy(homePointer)
      // Native hit areas and picking use the pose before renderer.render does.
      // Reduced motion may draw only this frame, so no stale view matrix can remain.
      camera.updateMatrixWorld()
      const outdoors = progress >= 0
      if (model) model.visible = !outdoors
      // Resolve cutaways before positioning the sill animals and window views.
      let changing = false
      if (!outdoors) {
        const wallCamera = camera.position
        for (const wall of walls) {
          const outside = wallCamera[wall.axis] * wall.sign > (wall.axis === "x" ? 1.95 : 1.5)
          const goal = outside ? 0 : 1
          const previousOpacity = wall.material.opacity
          const difference = goal - wall.material.opacity
          wall.material.opacity =
            isReduced() || windowPhase === "compiled"
              ? goal
              : Math.abs(difference) < 0.015
                ? goal
                : wall.material.opacity + difference * Math.min(dt * 12, 1)
          const transparent = wall.material.opacity < 0.995
          if (wall.material.transparent !== transparent) {
            wall.material.transparent = transparent
            wall.material.depthWrite = !transparent
            wall.material.needsUpdate = true
          }
          wall.object.visible = wall.material.opacity > 0.005
          if (wall.axis === "z") garland.wire.visible = wall.object.visible && !!model?.visible
          if (wall.material.opacity !== previousOpacity) daylight.shadow.needsUpdate = true
          changing ||= Math.abs(goal - wall.material.opacity) > 0.005
        }
      }
      const pose = world.update(
        navigationRef.current.progress.current,
        visibleTime,
        homeLook,
        true,
        camera,
        (point) => {
          ray.set(camera.position, point.clone().sub(camera.position).normalize())
          const hit = closestHit()
          return !hit || hit.distance >= camera.position.distanceTo(point) - 0.004
        },
      )
      // The room and both views through the glass share the visitor's clock.
      const light = 1 - pose.twilight.y
      const dusk = pose.twilight.x
      const irradiance = pose.twilight.z
      const inside = THREE.MathUtils.smoothstep(-navigationRef.current.progress.current, 0.07, 0.83)
      const sun = light * irradiance * (1 - pose.shade)
      sunWash.value = inside * sun
      daylight.color
        .copy(daylightColor)
        .lerp(evening, dusk)
        .lerp(nightColor, 1 - light)
        .lerp(coolSky, pose.shade)
      const dark = inside * (1 - light)
      const lights = inside * Math.max(1 - light, dusk * 0.56, pose.shade * 0.32)
      garland.update(lights, canvas!.height)
      // Keep the desk lamp and the displays independent of the sky.
      nightMix.value.set(
        dark,
        0.176 * dark,
        0.26 * dark,
        pad.current?.open ? Math.max(dark, pose.shade * 0.45) : 0,
      )
      daylight.intensity =
        sunIntensity * irradiance * (1 - 0.74 * pose.shade) * (0.139 + 0.861 * light)
      scene.environmentIntensity = 0.42 - inside * (0.13 + 0.05 * pose.shade * light) - dark * 0.188
      if (canvas!.dataset.weather !== pose.weather) {
        canvas!.dataset.weather = pose.weather
        scrollRoot?.dispatchEvent(new Event("cabin-weather"))
      }
      const phase = light < 0.45 ? "night" : dusk > 0.48 ? "dusk" : "day"
      if (host!.dataset.light !== phase) host!.dataset.light = phase
      if (host!.dataset.weather !== pose.weather) host!.dataset.weather = pose.weather
      const power = lit ? lampIntensity : 0
      if (taskLight.intensity !== power) {
        taskLight.intensity =
          isReduced() || Math.abs(taskLight.intensity - power) < 0.025
            ? power
            : THREE.MathUtils.lerp(taskLight.intensity, power, 1 - Math.exp(-dt * (lit ? 17 : 24)))
        changing ||= taskLight.intensity !== power
      }
      const fraction = Math.min(1, taskLight.intensity / lampIntensity)
      deskGlow.value = fraction
      if (bulb) bulb.emissiveIntensity = 1.6 * fraction
      halo.visible =
        fraction > 0 && camera.position.z < 12 && navigationRef.current.progress.current < 0
      halo.quaternion.copy(camera.quaternion)
      halo.material.uniforms.power.value = fraction
      if (carried) {
        const step = isReduced() ? 1 : dt / 0.36
        liftProgress = THREE.MathUtils.clamp(liftProgress + (returning ? -step : step), 0, 1)
        carried.place(camera, THREE.MathUtils.smootherstep(liftProgress, 0, 1), wideView.matches)
        changing ||= returning || liftProgress < 1
        if (returning && liftProgress === 0) {
          finishInspection()
          daylight.shadow.needsUpdate = true
          update()
        }
      }
      const selection = latest.current.paused ? null : highlighted
      if (!outdoors && selection !== paintedTarget) {
        paintedTarget = selection
        for (const [id, object] of targets) {
          const base = basePositions.get(object)!
          const active = id === selection
          const lift =
            active && ["rumor", "gudhi", "animeko"].includes(id) && !isReduced() ? 0.008 : 0
          const y = base.y + (id === "rumor" ? lift : 0)
          const z = base.z + (["gudhi", "animeko"].includes(id) ? lift * 2 : 0)
          if (object.position.y !== y || object.position.z !== z) {
            object.position.y = y
            object.position.z = z
            daylight.shadow.needsUpdate = true
          }
          object.traverse((child) => {
            if (
              child instanceof THREE.Mesh &&
              (child.material instanceof THREE.MeshStandardMaterial ||
                child.material instanceof THREE.MeshBasicMaterial)
            )
              child.material.color.set(
                child.name === "framed-cover"
                  ? 0xffffff
                  : active
                    ? 0xc7dcff
                    : child.material instanceof THREE.MeshBasicMaterial
                      ? 0xd3dee7
                      : 0xffffff,
              )
          })
        }
      }
      signalNodes.visible = !outdoors && selection === "rumor"
      if (signalNodes.visible) {
        signalNodes.count = isReduced()
          ? 7
          : Math.min(7, 1 + Math.floor((now - signalStarted) / 100))
        changing ||= signalNodes.count < 7
      }
      const labelsChanged = daylight.shadow.needsUpdate || windowPhase === "compiled"
      // The room is behind the eye here. Its studio environment and second sun
      // must not light every leaf in the valley, or differ from the baked atlas.
      if (outdoors) garland.wire.visible = false
      scene.environment = outdoors ? null : lighting
      daylight.visible = !outdoors
      taskLight.visible = !outdoors
      renderer.info.reset()
      const view =
        pad.current?.open && ink && paper.current
          ? ink.camera(canvas!.getBoundingClientRect(), paper.current.getBoundingClientRect())
          : camera
      renderer.render(scene, view)
      if (windowPhase === "compiled") {
        windowPhase = "drawn"
        canvas!.dataset.homeArtwork = "ready"
        latest.current.onReady()
        scheduleWarmup()
      }
      if (study === "built" && navigationRef.current.roomStatus !== "ready") {
        latest.current.onRoomStatus("ready")
      }
      if (!outdoors || lastProgress < 0) updateLabels(labelsChanged)
      // Standard DOM diagnostics; no global debug API or persistent counters.
      canvas!.dataset.triangles = String(renderer.info.render.triangles)
      canvas!.dataset.drawCalls = String(renderer.info.render.calls)
      canvas!.dataset.renderScale = renderer.getPixelRatio().toFixed(2)
      canvas!.dataset.renderFrames = String(Number(canvas!.dataset.renderFrames ?? 0) + 1)
      canvas!.dataset.cameraPosition = view.position
        .toArray()
        .map((n) => n.toFixed(5))
        .join(",")
      canvas!.dataset.cameraQuaternion = view.quaternion
        .toArray()
        .map((n) => n.toFixed(6))
        .join(",")
      canvas!.dataset.riverReveal = world.riverReveal.toFixed(6)
      canvas!.dataset.riverEntry = world.riverEntry
        .toArray()
        .map((value) => value.toFixed(5))
        .join(",")
      if (moving && progress > 0 && !isReduced()) {
        if (!sampleStart) sampleStart = now
        sampleFrames++
        if (now - sampleStart > 3000) {
          if ((sampleFrames * 1000) / (now - sampleStart) < 40) {
            if (quality > 0.75) {
              // Apply at the start of the next render. Resizing here clears the frame just drawn.
              quality = Math.max(0.75, quality - 0.25)
            } else world.lowerDetail()
          }
          sampleStart = now
          sampleFrames = 0
        }
      } else sampleStart = sampleFrames = 0
      lastProgress = progress
      // Water, weather and wildlife keep moving while the page is visible,
      // even when the pointer leaves or another window has keyboard focus.
      if (latest.current.paused || pad.current?.open) {
        lastFrame = 0
      } else if (changing || (!isReduced() && !carried)) {
        schedule()
      } else {
        // Keep local lighting current in the still pose and during inspection.
        lastFrame = 0
        clockTimer = setTimeout(schedule, 60000)
      }
    }

    function update() {
      if (signal.aborted) return
      paintedTarget = undefined
      if (navigationRef.current.roomStatus === "loading") {
        if (study === "failed") return latest.current.onError()
        if (study === "idle") {
          cancelWarmup("room")
          study = "building"
          void loadRoom()
        }
      }
      mobile = media.matches
      const free = navigationRef.current.mode === "free"
      const interactive = !latest.current.paused && free
      if (free && !previousFree) {
        controls.target.copy(DESK_TARGET)
        if (camera.aspect < 0.65) controls.target.set(0.25, 1.5, DESK_TARGET.z)
        controls.update()
      }
      if (!free && previousFree) {
        returnPosition.copy(camera.position)
        returnQuaternion.copy(camera.quaternion)
        returnStarted = performance.now()
      }
      previousFree = free
      controls.enabled = interactive && !carried && !pad.current?.open
      controls.enableZoom = free
      controls.enableDamping = !isReduced()
      canvas!.style.touchAction = mobile && !free ? "pan-y" : "none"
      schedule()
      scheduleWarmup()
    }

    function highlight(id: RoomTarget | null) {
      if (highlighted === id) return
      if (id === "rumor") signalStarted = performance.now()
      highlighted = id
      for (const [target, button] of buttons) button.dataset.active = String(target === id)
      schedule()
    }

    const viewport = new THREE.Vector2()
    function resize() {
      // Route teardown can deliver a final zero-sized ResizeObserver entry.
      // Keep the last valid projection and shoreline rather than a NaN route.
      if (signal.aborted || host!.clientWidth <= 0 || host!.clientHeight <= 0) return
      const wasMobile = mobile
      mobile = media.matches
      const width = host!.clientWidth
      const height = host!.clientHeight
      const ratio = targetPixelRatio()
      if (viewport.x === width && viewport.y === height && renderer.getPixelRatio() === ratio)
        return
      viewport.set(width, height)
      renderer.setDrawingBufferSize(width, height, ratio)
      const aspect = width / Math.max(height, 1)
      const orientationChanged = camera.aspect < 1 !== aspect < 1
      camera.aspect = aspect
      camera.updateProjectionMatrix()
      world?.resize(width, height)
      daylight.shadow.needsUpdate = true
      if (world) scene.getObjectByName("home-window-architecture")?.traverse(register)
      if (windowPhase === "loading" || wasMobile !== mobile || orientationChanged) resetCamera()
      update()
    }

    function setPointer(event: PointerEvent) {
      const rect = canvas!.getBoundingClientRect()
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      )
    }
    function roomHit() {
      if (windowPhase === "loading" || !model || carried) return null
      if (navigationRef.current.progress.current >= 0) return null
      ray.setFromCamera(pointer, camera)
      const hit = closestHit()
      if (!hit) return null
      const scroll = hit.object.parent
      if (
        scroll instanceof THREE.Mesh &&
        (scroll.name === "wall-scroll" || scroll.name === "shikishi")
      )
        return { action: "take" as const, mesh: scroll, title: scroll.userData.title as string }
      const id = targetFor(hit.object)
      if (library && hit.object.name === "book-bindings") {
        const faces = hit.object.geometry.index!.count / (3 * books.length)
        const book = books[Math.floor(hit.face / faces)]
        if (book) return { action: "take" as const, mesh: library, book, title: book.title }
      }
      if (hit.object === library) {
        const book = books.find(({ start, end }) => hit.face >= start && hit.face < end)
        if (book) return { action: "take" as const, mesh: hit.object, book, title: book.title }
      }
      const title =
        id === "anime"
          ? frameTitle
          : id === "notes"
            ? "研究笔记"
            : (hit.object.userData.title as string | undefined)
      if (title) {
        const item = id && targets.get(id)
        return {
          action: "take" as const,
          mesh: item instanceof THREE.Mesh ? item : hit.object,
          title,
        }
      }
      if (id) return id
      return deskHit(hit.object, ray.ray.at(hit.distance, worldPosition), true)
    }
    function playSound(detail: CabinSound) {
      scrollRoot?.dispatchEvent(new CustomEvent("home-sound", { detail }))
    }
    let penTime = -Infinity
    function liftPen() {
      ink?.lift()
      if (penTime !== -Infinity) playSound("lift")
      penTime = -Infinity
    }
    function syncInk() {
      setMarked(!!ink?.marked)
      setCanUndo(!!ink?.canUndo)
      setCanRedo(!!ink?.canRedo)
      schedule()
    }
    function stroke(u: number, v: number, event: PointerEvent) {
      const pressure = event.pointerType === "pen" ? 0.28 + 1.44 * event.pressure : 1
      const color = penColor.current
      ink ??= whiteboardInk(scene, paper.current!)
      ink.draw(u, v, color, (color ? [4, 8, 14][tip.current] : 44) * pressure)
      if (event.timeStamp - penTime >= 45) {
        playSound(color ? "pen" : "eraser")
        penTime = event.timeStamp
      }
      syncInk()
    }
    function openBoard() {
      ink ??= whiteboardInk(scene, paper.current!)
      liftPen()
      highlight(null)
      if (hint.current) hint.current.hidden = true
      pad.current?.showModal()
      update()
    }
    function activateDesk(action: "lamp" | "coffee" | "erase" | "undo" | "redo") {
      if (latest.current.paused || carried || navigationRef.current.progress.current >= 0) return
      if (action === "lamp") {
        lit = !lit
        setLampOn(lit)
        playSound("lamp")
      } else if (action === "coffee") {
        if (!isReduced()) {
          steam ??= coffeeSteam(scene)
          warmedAt = visibleTime
        }
        playSound("coffee")
      } else if (ink) {
        showInkTools()
        if (action === "erase") {
          if (ink.marked) playSound("eraser")
          ink.clear()
        } else ink[action]()
        syncInk()
      }
      schedule()
    }
    function take(mesh: THREE.Mesh, title: string, book?: (typeof books)[number]) {
      if (latest.current.paused) return
      const switchingBooks = !!carried && !!book
      if (carried && !switchingBooks) return
      carried?.putBack()
      carried = takeFromDesk(mesh, book)
      if (book) playSound(switchingBooks ? "page" : "book")
      scene.add(carried.object, carried.shade)
      liftProgress = switchingBooks ? 1 : 0
      returning = false
      daylight.shadow.needsUpdate = true
      highlight(null)
      if (hint.current) hint.current.hidden = true
      setHeld(title)
      setBookNumber(book?.number ?? null)
      drag.current = null
      if (!inspection.current?.open) inspection.current?.showModal()
      update()
    }
    function pickUp(item: number | "frame") {
      const frame = targets.get("anime")
      if (item === "frame" && frame instanceof THREE.Mesh) take(frame, frameTitle)
      const book = books.find((entry) => entry.number === item)
      if (library && book) take(library, book.title, book)
    }
    function turn(x: number, y: number) {
      if (!carried || returning) return
      carried.rotation.y += x
      carried.rotation.x = THREE.MathUtils.clamp(carried.rotation.x + y, -Math.PI / 2, Math.PI / 2)
      schedule()
    }
    function zoom(delta: number) {
      if (!carried || returning) return
      if (!delta) carried.reset()
      else carried.zoom = THREE.MathUtils.clamp(carried.zoom + delta, 0.68, 1.27)
      schedule()
    }
    function putBack() {
      returning = true
      schedule()
    }
    function finishInspection() {
      if (!carried) return
      carried.putBack()
      carried = null
      inspection.current?.close()
      setHeld("")
      setBookNumber(null)
    }
    function playableWorld() {
      const nav = navigationRef.current
      return windowPhase !== "loading" &&
        !latest.current.paused &&
        nav.mode === "narrative" &&
        nav.progress.current >= 0
        ? world
        : null
    }
    function play(event: Event) {
      const view = playableWorld()
      if (!view || !(event instanceof CustomEvent)) return
      const name: unknown = event.detail === "breeze" ? "chime" : event.detail
      const hit = name === "bird" || name === "chime" ? name : view.pick(camera)
      if (hit) {
        if (isReduced()) playSound(typeof hit === "string" ? hit : "water")
        else view.interact(hit)
      }
    }
    let pointerDown: {
      x: number
      y: number
      id: number
      gesture: "draw" | "water" | "bird" | "chime" | "select"
      item: ReturnType<typeof roomHit>
    } | null = null
    let lastSplash = 0
    let dragged = false
    function down(event: PointerEvent) {
      if (pointerDown || !event.isPrimary) {
        dragged = true
        return
      }
      if (event.button !== 0 || latest.current.paused) return
      setPointer(event)
      const view = playableWorld()
      const hit = view?.pick(camera, pointer)
      const item = view ? null : roomHit()
      if (hint.current) hint.current.hidden = true
      const drawing = item && typeof item !== "string" && item.action === "draw"
      if (drawing) {
        // Whiteboard strokes take priority over OrbitControls on this surface.
        event.stopImmediatePropagation()
        showInkTools()
        // A tap brings the board closer. Only a drag commits ink.
        canvas!.dataset.projectNavigationBlocked = "true"
        schedule()
      }
      if (view && hit) {
        if (isReduced()) playSound(typeof hit === "string" ? hit : "water")
        else view.interact(hit)
        lastSplash = event.timeStamp
      }
      if (hit || item) canvas!.setPointerCapture(event.pointerId)
      pointerDown = {
        x: event.clientX,
        y: event.clientY,
        id: event.pointerId,
        item,
        gesture: drawing ? "draw" : typeof hit === "string" ? hit : hit ? "water" : "select",
      }
      dragged = false
    }
    function move(event: PointerEvent) {
      setPointer(event)
      homePointer.set(pointer.x, -pointer.y)
      const view = playableWorld()
      if (pointerDown && pointerDown.id === event.pointerId) {
        if (pointerDown.gesture === "draw") {
          if (!dragged) {
            if (Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) < 3) return
            dragged = true
            const start = pointerDown.item
            if (start && typeof start !== "string" && start.action === "draw")
              stroke(start.u, start.v, event)
          }
          const item = roomHit()
          if (item && typeof item !== "string" && item.action === "draw")
            stroke(item.u, item.v, event)
          else liftPen()
          return
        }
        const distance = Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y)
        if (distance > 6) dragged = true
        // Limit both spacing and frequency on high-rate mice. A stroke
        // starting on water must never trigger the bird or a room object.
        if (
          view &&
          !isReduced() &&
          pointerDown.gesture === "water" &&
          distance >= 22 &&
          event.timeStamp - lastSplash >= 75
        ) {
          const hit = view.pick(camera, pointer)
          if (hit && typeof hit !== "string") {
            view.interact(hit, true)
            pointerDown.x = event.clientX
            pointerDown.y = event.clientY
            lastSplash = event.timeStamp
          }
        }
      }
      if (event.pointerType === "mouse" && !pointerDown && !latest.current.paused) {
        const item = roomHit()
        if (ink && item && typeof item !== "string" && item.action === "draw") showInkTools()
        highlight(typeof item === "string" ? item : null)
        const label = hint.current
        if (label) {
          let text = ""
          if (item && typeof item !== "string") {
            if (item.action === "take")
              text = item.title + (item.book ? " · " + item.book.author : "")
            if (item.action === "lamp") text = lit ? "关灯" : "开灯"
            if (item.action === "coffee") text = "热咖啡"
            if (item.action === "erase" && ink?.marked) text = "板擦"
          }
          label.hidden = !text
          if (text) {
            if (label.textContent !== text) label.textContent = text
            label.style.left =
              Math.min(event.clientX + 16, host!.clientWidth - label.offsetWidth - 12) + "px"
            label.style.top = Math.max(12, event.clientY - label.offsetHeight - 12) + "px"
          }
        }
        canvas!.style.cursor =
          typeof item === "object" && item?.action === "draw"
            ? "crosshair"
            : item || view?.pick(camera, pointer)
              ? "pointer"
              : controls.enabled
                ? "grab"
                : "default"
      }
    }
    function up(event: PointerEvent) {
      if (pointerDown?.id !== event.pointerId) return
      if (pointerDown.gesture === "draw" && !dragged && !latest.current.paused) openBoard()
      if (pointerDown.gesture === "select" && !dragged && !latest.current.paused) {
        // Resolve the object on press. The camera may have moved by release.
        const item = pointerDown.item
        if (typeof item === "string") latest.current.onChoose(item)
        else if (item?.action === "take") take(item.mesh, item.title, item.book)
        else if (item && item.action !== "draw") activateDesk(item.action)
      }
      finishGesture()
      schedule()
    }
    function finishGesture() {
      if (pointerDown?.gesture === "draw") {
        liftPen()
        showInkTools()
        delete canvas!.dataset.projectNavigationBlocked
      }
      pointerDown = null
    }
    function cancel() {
      if (hint.current) hint.current.hidden = true
      finishGesture()
      dragged = true
      highlight(null)
    }
    function leave() {
      homePointer.set(0, 0)
      cancel()
    }
    function visibility() {
      stopFrames()
      if (!document.hidden) schedule()
      scheduleWarmup()
    }

    // Only spend idle bandwidth after the window is interactive. A foreground
    // journey can take over the same bytes or stop the opposite transfer.
    const connection = getConnection()
    const attempted = new Set<string>()
    let warmup: { target: "room" | "river"; controller: AbortController } | undefined
    let warmTimer: number | undefined
    let idle: number | undefined
    function fastConnection() {
      if (
        !navigator.onLine ||
        connection?.saveData ||
        (connection?.effectiveType && connection.effectiveType !== "4g") ||
        (connection?.rtt ?? 0) > 200
      )
        return false
      if (connection?.downlink !== undefined) return connection.downlink >= 5
      // Without a bandwidth estimate, require a real transfer at >= 5 Mbps.
      // A local cache hit tells us nothing about the cost of the two models.
      const url = new URL("/home-window/" + HOME_LAKE.image, location.href)
      const sample = performance.getEntriesByName(url.href, "resource").at(-1) as
        | PerformanceResourceTiming
        | undefined
      return (
        sample && sample.transferSize > 256000 && sample.transferSize * 8 >= sample.duration * 5000
      )
    }
    function nextScene() {
      const navigation = navigationRef.current
      const river = navigation.riverStatus.current
      if (
        signal.aborted ||
        windowPhase !== "drawn" ||
        document.documentElement.dataset.startupPhase !== "ready" ||
        document.hidden ||
        latest.current.paused ||
        navigation.mode !== "narrative" ||
        study === "building" ||
        river === "loading" ||
        !fastConnection()
      )
        return
      if (study === "idle" && navigation.roomStatus === "idle" && !attempted.has("room"))
        return "room"
      if (river === "idle" && !attempted.has("river")) return "river"
    }
    function cancelWarmup(preferred?: "room" | "river") {
      window.clearTimeout(warmTimer)
      warmTimer = undefined
      if (idle !== undefined) window.cancelIdleCallback(idle)
      idle = undefined
      if (warmup && warmup.target !== preferred) warmup.controller.abort()
      warmup = undefined
    }
    function scheduleWarmup() {
      if (!nextScene()) return cancelWarmup()
      if (warmup || warmTimer !== undefined || idle !== undefined) return
      warmTimer = window.setTimeout(() => {
        warmTimer = undefined
        if (window.requestIdleCallback) idle = window.requestIdleCallback(warmScene)
        else void warmScene()
      }, 400)
    }
    async function warmScene() {
      idle = undefined
      const target = nextScene()
      if (!target) return
      const controller = new AbortController()
      warmup = { target, controller }
      // A shared transfer still belongs to the canvas after a user takes over.
      const stop = () => controller.abort()
      signal.addEventListener("abort", stop, { once: true })
      try {
        await preloadSceneModel(target, controller.signal)
      } catch {
        if (warmup?.controller === controller) {
          attempted.add(target)
          warmup = undefined
          scheduleWarmup()
        }
        return
      } finally {
        signal.removeEventListener("abort", stop)
      }
      if (warmup?.controller !== controller) return
      warmup = undefined
      if (nextScene() !== target) return
      attempted.add(target)
      if (target === "room") {
        study = "building"
        void loadRoom()
      } else startRiver(true)
    }
    function setRiverStatus(state: SceneStatus) {
      navigationRef.current.riverStatus.current = state
      canvas!.dataset.riverState = state
      if (state !== "loading") scheduleWarmup()
    }
    function startRiver(background = false) {
      const state = navigationRef.current.riverStatus.current
      if (
        !world ||
        signal.aborted ||
        windowPhase === "loading" ||
        (state !== "idle" && state !== "error")
      )
        return
      cancelWarmup("river")
      setRiverStatus("loading")
      riverTimer = setTimeout(() => {
        void world?.loadRiver(renderer, camera).then(
          () => {
            if (signal.aborted || !world?.river) return
            setRiverStatus("ready")
            canvas!.dataset.river = JSON.stringify(world?.river)
            scrollRoot?.dispatchEvent(new Event("home-river-ready"))
            schedule()
          },
          () => {
            if (!signal.aborted && !renderer.getContext().isContextLost())
              setRiverStatus(
                background && navigationRef.current.progress.current <= 0 ? "idle" : "error",
              )
          },
        )
      }, 0)
    }
    function retryRiver() {
      if (navigationRef.current.riverStatus.current !== "error") return
      startRiver()
    }
    function lost(event: Event) {
      event.preventDefault()
      lifetime.abort()
      stopFrames()
      finishInspection()
      latest.current.onError()
    }
    function editBoard(event: KeyboardEvent) {
      if (
        !(event.ctrlKey || event.metaKey) ||
        !ink ||
        (!pad.current?.open && document.querySelector("dialog[open]")) ||
        carried ||
        latest.current.paused ||
        navigationRef.current.progress.current > -0.95 ||
        event.altKey ||
        (event.target as Element)?.closest?.("input,textarea,select,[contenteditable]")
      )
        return
      const key = event.key.toLowerCase()
      if (key !== "z" && key !== "y") return
      const redo = key === "y" || event.shiftKey
      if (!(redo ? ink.canRedo : ink.canUndo)) return
      event.preventDefault()
      activateDesk(redo ? "redo" : "undo")
    }
    controller.current = {
      update,
      highlight,
      activateDesk,
      pickUp,
      turn,
      zoom,
      putBack,
      openBoard,
      stroke,
      lift: liftPen,
    }
    window.addEventListener("keydown", editBoard, { signal })
    controls.addEventListener("change", schedule)
    const scrollRoot = document.getElementById("app-scroll-root")
    scrollRoot?.addEventListener("home-project-frame", schedule, { signal })
    scrollRoot?.addEventListener("home-interact", play, { signal })
    scrollRoot?.addEventListener("home-river-request", () => startRiver(), { signal })
    window.addEventListener("online", retryRiver, { signal })
    window.addEventListener("site-startup-phase", schedule, { signal })
    window.addEventListener("site-startup-phase", scheduleWarmup, { signal })
    window.addEventListener("online", scheduleWarmup, { signal })
    window.addEventListener("offline", scheduleWarmup, { signal })
    connection?.addEventListener?.("change", scheduleWarmup, { signal })
    signal.addEventListener("abort", () => cancelWarmup(), { once: true })
    reduceMedia.addEventListener("change", update, { signal })
    canvas.addEventListener("pointerdown", down, { capture: true, signal })
    canvas.addEventListener("pointermove", move, { signal })
    canvas.addEventListener("pointerup", up, { signal })
    canvas.addEventListener("pointercancel", cancel, { signal })
    canvas.addEventListener("pointerleave", leave, { signal })
    window.addEventListener("blur", leave, { signal })
    canvas.addEventListener("webglcontextlost", lost, { signal })
    document.addEventListener("visibilitychange", visibility, { signal })
    const observer = new ResizeObserver(resize)
    observer.observe(host)

    function register(object: THREE.Object3D) {
      if (!(object instanceof THREE.Mesh)) return
      object.geometry.computeBoundingBox()
      hitTrees.set(object, {
        bounds: object.geometry.boundingBox!,
        tree: new MeshBVH(object.geometry, { indirect: true }),
      })
    }

    async function loadRoom() {
      try {
        // A direct visit starts both transfers alongside the window. Attach
        // only after its compile pass so it cannot pick up the study materials.
        const light = loadRoomLight(signal).catch(() => null)
        const room = await prepareRoom(signal)
        await windowReady
        if (signal.aborted || !world || windowPhase === "loading") return disposeModel(room)
        model = room
        model.visible = false
        scene.add(model)
        const bytes = await light
        if (signal.aborted) return
        const bakedLight = roomLighting(bytes)
        if (bakedLight) lighting = bakedLight
        else {
          const { RoomEnvironment } = await import("three/addons/environments/RoomEnvironment.js")
          if (signal.aborted) return
          const environmentScene = new RoomEnvironment()
          const pmrem = new THREE.PMREMGenerator(renderer)
          environment = pmrem.fromScene(environmentScene, 0.04)
          environmentScene.dispose()
          pmrem.dispose()
          lighting = environment.texture
        }
        await yieldToBrowser()
        if (signal.aborted) return
        await world.mountStudy(model)
        if (signal.aborted) return
        model.updateMatrixWorld(true)
        const sourceMaterials = new Set<THREE.Material>()
        let sliceStart = performance.now()
        const parts: THREE.Mesh[] = []
        model.traverse((object) => {
          if (object instanceof THREE.Mesh) parts.push(object)
        })
        for (const object of parts) {
          if (performance.now() - sliceStart > 6) {
            await yieldToBrowser()
            if (signal.aborted) return
            sliceStart = performance.now()
          }
          // Independent feedback/opacity, while retaining all authored PBR channels.
          sourceMaterials.add(object.material as THREE.Material)
          object.material = (object.material as THREE.Material).clone()
          const mat = object.material as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial
          mat.side = THREE.DoubleSide
          mat.toneMapped = mat instanceof THREE.MeshStandardMaterial
          if (mat instanceof THREE.MeshStandardMaterial) {
            if (mat.name === "desk_lamp_arm_01_light") bulb = mat
            if (mat.aoMap) mat.aoMapIntensity = 1.35
            if (mat.emissiveMap) mat.emissiveIntensity = 0.42
            if (mat.aoMap && ["competitions", "topp", "iris"].includes(object.parent?.name ?? "")) {
              // The LCDs use their own unlit material. Soft light from the
              // desk window picks out the vents and hinge on the dark cases.
              mat.aoMapIntensity = 0.85
              mat.onBeforeCompile = (shader) => {
                shader.uniforms.nightMix = nightMix
                shader.fragmentShader =
                  "uniform vec4 nightMix;\n" +
                  shader.fragmentShader.replace(
                    "#include <opaque_fragment>",
                    `vec3 nWorld=inverseTransformDirection(normal,viewMatrix);
                  float back=smoothstep(.05,.94,-nWorld.z+.35*nWorld.y);
                  float edge=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
                  float skylight=(.022*back+.036*edge*edge)*(1.-.64*nightMix.x);
                  outgoingLight+=skylight*vec3(.82,.93,1.)*ambientOcclusion;
                  #include <opaque_fragment>`,
                  )
              }
            }
            if (mat.name === "Pale oak floor") {
              mat.color.set(0xc3a784)
              mat.aoMap = floorOcclusion(object)
            }
            if (object.name.startsWith("wall_")) {
              mat.color.set(0xebe1cd)
              // The baked atlas has no contact shade between separate walls.
              mat.onBeforeCompile = (shader) => {
                shader.uniforms.sunWash = sunWash
                shader.uniforms.nightMix = nightMix
                shader.uniforms.deskGlow = deskGlow
                shader.fragmentShader =
                  "uniform float sunWash, deskGlow; uniform vec4 nightMix;\n" +
                  shader.fragmentShader
                shader.fragmentShader = shader.fragmentShader.replace(
                  "#include <opaque_fragment>",
                  `vec3 wallPoint=cameraPosition-(vec4(vViewPosition,0.)*viewMatrix).xyz;
                    // Omit the two baked sky boards behind the live views.
                    if(wallPoint.z < -1.74 || wallPoint.x < -2.32) discard;
                    float dx=abs(abs(wallPoint.x)-2.16);
                    float dz=min(abs(wallPoint.z-1.85),abs(wallPoint.z+1.59));
                    outgoingLight*=1.-.45*exp(-12.*length(vec2(dx,dz)))
                      -.22*exp(-6.*max(0.,wallPoint.y));
                    // Afternoon light across the plaster. Project from the side
                    // window in room space so orbiting doesn't move the shadows.
                    vec2 sunUV=wallPoint.xy;
                    sunUV.y+=.47*wallPoint.x;
                    float s=sunUV.y;
                    float stripes=smoothstep(.65,.71,s)*(1.-smoothstep(1.58,1.65,s))
                      *smoothstep(.014,.045,abs(s-1.14));
                    float dapples=sin(31.*wallPoint.x+sin(26.*s)*2.)+sin(59.*s+3.*cos(17.*wallPoint.x));
                    float leaf=smoothstep(-1.6,1.6,dapples);
                    float plaster=step(wallPoint.z,-1.575)*(1.-smoothstep(.12,.7,wallPoint.x));
                    outgoingLight+=sunWash*plaster*stripes*(.12+.3*leaf)*vec3(1.,.66,.29);
                    // Moonlit plaster, warm bounce off the desk and the cold spill behind the screens.
                    outgoingLight*=1.-.625*nightMix.x*vec3(.87,.53,.03);
                    if(wallPoint.z < -1.49){
                      vec2 lamp=wallPoint.xy-vec2(-1.15,.91);
                      vec2 screens=wallPoint.xy-vec2(.05,1.03);
                      outgoingLight+=nightMix.y*deskGlow*exp(-4.3*dot(lamp,lamp))*vec3(1.,.39,.075);
                      outgoingLight+=nightMix.z*exp(-dot(screens*screens,vec2(1.85,10.)))*vec3(.28,.63,1.);
                    }
                    // Direct a reading light onto the board only during close-up.
                    vec2 boardUV=(wallPoint.xy-vec2(1.12,1.88)) / vec2(.72,.41);
                    float pool=1.-smoothstep(.65,1.7,length(boardUV));
                    outgoingLight+=nightMix.w*step(wallPoint.z,-1.48)*pool*diffuseColor.rgb*vec3(.61,.52,.36);
                    #include <opaque_fragment>`,
                )
              }
            }
            if (mat.name === "Interior PBR surfaces" && object.parent?.name === "room") {
              mat.color.set(0xe6c7a4)
              library = object
              books = findBooks(object.geometry)
            }
          }
          for (const texture of Object.values(mat)) {
            if (!(texture instanceof THREE.Texture)) continue
            texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
            bakedTextures.add(texture)
          }
          object.castShadow = mat instanceof THREE.MeshStandardMaterial
          object.receiveShadow = true
          register(object)

          if (object.name.startsWith("wall_")) {
            const back = object.name.startsWith("wall_back")
            walls.push({
              object,
              material: mat as THREE.MeshStandardMaterial,
              axis: back ? "z" : "x",
              sign: object.name.startsWith("wall_right") ? 1 : -1,
            })
          }
        }
        await yieldToBrowser()
        if (signal.aborted) return
        scene.getObjectByName("anime-collection")?.traverse(register)
        for (const material of sourceMaterials) material.dispose()
        for (const id of roomTargets) {
          const object = model.getObjectByName(id)
          const anchor = model.getObjectByName(`anchor_${id}`)
          if (!object || !anchor) throw new Error(`Missing room object: ${id}`)
          targets.set(id, object)
          basePositions.set(object, object.position.clone())
          anchors.set(id, anchor)
        }
        if (library) {
          await yieldToBrowser()
          if (signal.aborted) return
          const bindings = bindBooks(library, books)
          if (bindings.material.map) bakedTextures.add(bindings.material.map)
          register(bindings)
        }
        dressArchive(model, register)
        // Keep the original wooden frame, mat and folding easel. Leave the
        // inset landscape visible if the new print cannot be loaded.
        const print = new THREE.Mesh(
          new THREE.PlaneGeometry(0.176, (0.176 * 765) / 540),
          new THREE.MeshBasicMaterial({ toneMapped: false }),
        )
        print.name = "framed-cover"
        print.position.set(0.108, 0, 0.024)
        // The copy in hand shares this material, even if picked up before the JPEG loads.
        print.material.visible = false
        targets.get("anime")!.add(print)
        print.material.map = new THREE.TextureLoader().load(
          "/projects-room/243981-a9995ad20c29.jpg",
          () => {
            print.material.visible = true
            schedule()
          },
        )
        print.material.map.colorSpace = THREE.SRGBColorSpace
        // Give input and route changes a turn between geometry, shaders and uploads.
        await yieldToBrowser()
        if (signal.aborted) return
        performance.mark("site:room-compile")
        // Include the new window views before the first shadow pass.
        const textures = [...bakedTextures, ...world.textures]
        const upload = async () => {
          await yieldToBrowser()
          let slice = performance.now()
          for (const texture of textures) {
            if (signal.aborted) return
            await uploadRoomTexture(renderer, texture, signal)
            if (performance.now() - slice > 6) {
              await yieldToBrowser()
              slice = performance.now()
            }
          }
        }
        if (bakedLight) renderer.initTexture(bakedLight)
        const compile = async () => {
          const staging = new THREE.Scene()
          staging.environment = lighting
          // compile() skips the depth and blur passes. Warm them with one
          // receiver and the window mask before uploading all the geometry.
          const target = new THREE.WebGLRenderTarget(1, 1)
          const previous = renderer.getRenderTarget()
          staging.children.push(daylight, taskLight)
          const receiver = scene.getObjectByName("oak-plinth")
          const mask = scene.getObjectByName("lake-window-mask")
          if (receiver && mask instanceof THREE.Mesh) {
            staging.children.push(receiver, mask)
            staging.overrideMaterial = mask.material
          }
          try {
            daylight.visible = taskLight.visible = true
            renderer.setRenderTarget(target)
            renderer.render(staging, camera)
          } finally {
            renderer.setRenderTarget(previous)
            daylight.visible = taskLight.visible = false
            staging.overrideMaterial = null
            target.dispose()
          }
          await yieldToBrowser()
          const windowScene = new THREE.Scene()
          for (const batch of shaderBatches(scene)) {
            if (signal.aborted) return
            staging.children.length = windowScene.children.length = 0
            staging.children.push(daylight, taskLight, ...batch)
            daylight.visible = taskLight.visible = true
            const compiled = compileScene(renderer, staging, camera, () => signal.aborted)
            daylight.visible = taskLight.visible = false
            // Reselect cached programs for any window meshes still on screen.
            windowScene.children.push(...batch.filter(visible))
            if (windowScene.children.length) renderer.compile(windowScene, camera)
            await Promise.all([compiled, yieldToBrowser()])
          }
        }
        await Promise.all([compile(), upload()])
        if (signal.aborted) return
        study = "built"
        performance.mark("site:room-prepared")
        daylight.shadow.needsUpdate = true
        update()
      } catch (error) {
        if (signal.aborted) return
        // Never replace a working window or show a retry prompt for idle work.
        if (navigationRef.current.roomStatus === "idle") {
          study = model ? "failed" : "idle"
          scheduleWarmup()
          return
        }
        console.error("Study scene could not load", error)
        // A failed download can retry without discarding a working window.
        if (model || windowPhase !== "drawn") latest.current.onError()
        else {
          study = "idle"
          latest.current.onRoomStatus("error")
        }
      }
    }

    const windowReady = buildCabinWorld(scene, schedule, {
      signal,
      onInteract: playSound,
    })
      .then(async (windowWorld) => {
        if (signal.aborted) {
          windowWorld.dispose()
          return
        }
        world = windowWorld
        setRiverStatus("idle")
        world.resize(host.clientWidth, host.clientHeight)
        scene.getObjectByName("rear-floor-window")?.traverse(register)
        garland.wire.visible = daylight.visible = taskLight.visible = false
        world.update(0, 0, homeLook, false, camera)
        performance.mark("site:compile")
        const compiled = compileScene(renderer, scene, camera, () => signal.aborted)
        for (const texture of world.textures) renderer.initTexture(texture)
        await compiled
        if (signal.aborted) return
        performance.mark("site:compiled")
        windowPhase = "compiled"
        update()
      })
      .catch((error: unknown) => {
        if (signal.aborted) return
        console.error("Window scene could not load", error)
        latest.current.onError()
      })

    resize()
    return () => {
      lifetime.abort()
      clearTimeout(riverTimer)
      clearTimeout(inkTimer)
      stopFrames()
      observer.disconnect()
      world?.dispose()
      controls.removeEventListener("change", schedule)
      controls.dispose()
      controller.current = null
      carried?.putBack()
      disposeModel(scene, bakedTextures)
      hitTrees.clear()
      daylight.shadow.dispose()
      if (environment) environment.dispose()
      else lighting?.dispose()
      renderer.dispose()
      // Strict Mode reuses the connected canvas immediately after effect cleanup.
      // Losing that context asynchronously would also kill the replacement renderer.
      queueMicrotask(() => {
        if (!canvas.isConnected) renderer.forceContextLoss()
      })
    }
  }, [])

  function write(event: PointerEvent) {
    const bounds = paper.current!.getBoundingClientRect()
    const u = (event.clientX - bounds.left) / bounds.width
    const v = (event.clientY - bounds.top) / bounds.height
    if (u < 0 || u > 1 || v < 0 || v > 1) controller.current?.lift()
    else controller.current?.stroke(u, v, event)
  }
  function browse(step: number) {
    if (bookNumber !== null)
      controller.current?.pickUp((bookNumber + step + bookshelf.length) % bookshelf.length)
  }
  function boardAction(action: "lamp" | "coffee" | "erase" | "undo" | "redo") {
    controller.current?.activateDesk(action)
  }
  return (
    <div
      ref={hostRef}
      className={styles.scene}
      data-unified-scene
      data-pins={pins}
      inert={props.paused}
    >
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        data-world-canvas
        data-home-canvas
        data-home-artwork="loading"
        aria-hidden="true"
      />
      <div className={styles.objectHint} ref={hint} hidden />
      {navigation.sceneStatus === "ready" && <CabinSounds />}
      {navigation.sceneStatus === "ready" && (
        <div className={`${styles.sceneTools} ${styles.lakeReturn}`} data-home-project-controls>
          <button
            type="button"
            onClick={(event) => {
              if (event.detail === 0)
                document
                  .querySelector<HTMLElement>("[data-home-scene] h1")
                  ?.focus({ preventScroll: true })
              navigation.returnWindow()
            }}
          >
            <Undo2 size={17} aria-hidden />
            回窗边
          </button>
        </div>
      )}
      <dialog
        ref={pad}
        className={styles.pad}
        data-home-project-controls
        aria-label="白板"
        onClose={() => {
          writer.current = null
          controller.current?.lift()
          controller.current?.update()
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close()
        }}
      >
        <button
          type="button"
          className={styles.putBack}
          aria-label="退出白板"
          title="退出白板 (Esc)"
          onClick={() => pad.current?.close()}
        >
          <X size={21} />
        </button>
        <canvas
          ref={paper}
          aria-label="白板笔迹"
          data-grid={grid}
          data-eraser={!pen}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0 || writer.current !== null) return
            e.currentTarget.setPointerCapture(e.pointerId)
            writer.current = e.pointerId
            write(e.nativeEvent)
          }}
          onPointerMove={(e) => {
            if (writer.current !== e.pointerId) return
            const batch = e.nativeEvent.getCoalescedEvents?.()
            if (batch?.length) batch.forEach(write)
            else write(e.nativeEvent)
          }}
          onLostPointerCapture={(e) => {
            if (writer.current !== e.pointerId) return
            writer.current = null
            controller.current?.lift()
          }}
        />
        <div className={styles.markers} role="group" aria-label="白板工具">
          {swatches}
          <button
            type="button"
            aria-label="调整笔宽"
            title={["细笔", "中笔", "粗笔"][weight]}
            onClick={() => {
              tip.current = (tip.current + 1) % 3
              setWeight(tip.current)
            }}
          >
            <i
              style={{ background: "currentColor", width: 6 + weight * 4, height: 6 + weight * 4 }}
            />
          </button>
          <button
            type="button"
            title="局部橡皮"
            aria-label="局部橡皮"
            aria-pressed={!pen}
            onClick={() => selectPen("")}
          >
            <Eraser size={19} />
          </button>
          <button
            type="button"
            title="撤销 (Ctrl Z)"
            aria-label="撤销"
            disabled={!canUndo}
            onClick={() => boardAction("undo")}
          >
            <Undo2 size={19} />
          </button>
          <button
            type="button"
            title="重做 (Ctrl Y)"
            aria-label="重做"
            disabled={!canRedo}
            onClick={() => boardAction("redo")}
          >
            <Redo2 size={19} />
          </button>
          <button
            type="button"
            title="清空笔迹"
            aria-label="清空笔迹"
            disabled={!marked}
            onClick={() => boardAction("erase")}
          >
            <Trash2 size={18} />
          </button>
          <button
            type="button"
            title="空白点阵纸"
            aria-label="空白点阵纸"
            aria-pressed={grid}
            onClick={() => setGrid(!grid)}
          >
            <Grid2X2 size={18} />
          </button>
          <button
            type="button"
            title="导出笔迹 PNG"
            aria-label="导出笔迹"
            disabled={!marked}
            onClick={() => {
              paper.current?.toBlob((blob) => {
                if (!blob) return
                const url = URL.createObjectURL(blob)
                const link = document.createElement("a")
                link.download = "白板笔迹.png"
                link.href = url
                link.click()
                window.setTimeout(() => URL.revokeObjectURL(url), 1000)
              })
            }}
          >
            <Download size={18} />
          </button>
        </div>
      </dialog>
      <dialog
        className={styles.inspect}
        data-book={bookNumber !== null ? bookNumber + 1 : undefined}
        ref={inspection}
        aria-label={held || "查看物件"}
        onCancel={(event) => {
          event.preventDefault()
          controller.current?.putBack()
        }}
        onWheel={(event) => {
          if (!event.ctrlKey && event.deltaY)
            controller.current?.zoom(-Math.sign(event.deltaY) * 0.07)
        }}
        onDoubleClick={(event) => {
          if (event.target === event.currentTarget) controller.current?.zoom(0)
        }}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === "PageUp" || event.key === "PageDown") {
            event.preventDefault()
            browse(event.key === "PageUp" ? -1 : 1)
          } else if (["+", "=", "-", "0"].includes(event.key) && !event.ctrlKey && !event.metaKey) {
            event.preventDefault()
            controller.current?.zoom(event.key === "0" ? 0 : event.key === "-" ? -0.1 : 0.1)
          } else if (event.key.startsWith("Arrow")) {
            event.preventDefault()
            controller.current?.turn(
              event.key === "ArrowLeft" ? -0.22 : event.key === "ArrowRight" ? 0.22 : 0,
              event.key === "ArrowUp" ? -0.22 : event.key === "ArrowDown" ? 0.22 : 0,
            )
          }
        }}
        onPointerDown={(event) => {
          if (event.target !== event.currentTarget || !event.isPrimary || event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { x: event.clientX, y: event.clientY }
        }}
        onPointerMove={(event) => {
          if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return
          controller.current?.turn(
            (event.clientX - drag.current.x) * 0.012,
            (event.clientY - drag.current.y) * 0.012,
          )
          drag.current = { x: event.clientX, y: event.clientY }
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
      >
        <div className={styles.inspectionTitle} aria-live="polite">
          {bookNumber !== null && (
            <small>
              {subject(bookNumber)}　·　{String(bookNumber + 1).padStart(2, "0")} /{" "}
              {bookshelf.length}
            </small>
          )}
          <strong>{held}</strong>
          {bookNumber !== null && <span>{bookshelf[bookNumber][1]}</span>}
        </div>
        <button
          type="button"
          className={styles.putBack}
          onClick={() => controller.current?.putBack()}
          aria-label="放回"
          title="放回 (Esc)"
        >
          <X size={21} />
        </button>
        {bookNumber !== null && (
          <>
            <button
              type="button"
              className={styles.prev}
              aria-label="上一本"
              title="上一本 (Page Up)"
              onClick={() => browse(-1)}
            >
              <ChevronLeft />
            </button>
            <button
              type="button"
              className={styles.next}
              aria-label="下一本"
              title="下一本 (Page Down)"
              onClick={() => browse(1)}
            >
              <ChevronRight />
            </button>
          </>
        )}
        <div className={styles.inspectionBar} data-home-project-controls>
          <button
            type="button"
            aria-label="向左转"
            title="向左转"
            onClick={() => controller.current?.turn(-Math.PI / 4, 0)}
          >
            <RotateCcw size={17} />
          </button>
          <button
            type="button"
            aria-label="缩小"
            title="缩小"
            onClick={() => controller.current?.zoom(-0.1)}
          >
            <Minus size={17} />
          </button>
          <button
            type="button"
            aria-label="复位"
            title="复位 (0)"
            onClick={() => controller.current?.zoom(0)}
          >
            <Focus size={18} />
          </button>
          <button
            type="button"
            aria-label="放大"
            title="放大"
            onClick={() => controller.current?.zoom(0.1)}
          >
            <Plus size={17} />
          </button>
          <button
            type="button"
            aria-label="向右转"
            title="向右转"
            onClick={() => controller.current?.turn(Math.PI / 4, 0)}
          >
            <RotateCw size={17} />
          </button>
          {held === frameTitle && <Link href="/anime">看番剧</Link>}
          {held === "研究笔记" && <Link href="/blog">读笔记</Link>}
        </div>
      </dialog>
      {navigation.roomStatus === "ready" && !held && (
        <>
          <div className={styles.explore} data-home-project-controls>
            <button type="button" title="探索书房" aria-label="探索书房" popoverTarget="desk-items">
              <Compass size={20} aria-hidden />
            </button>
            <div
              id="desk-items"
              className={styles.items}
              popover="auto"
              role="group"
              aria-label="书房互动"
            >
              <div>
                <strong>书房</strong>
                <button
                  type="button"
                  aria-label="关闭探索"
                  popoverTarget="desk-items"
                  popoverTargetAction="hide"
                >
                  <X size={17} />
                </button>
              </div>
              <button type="button" aria-pressed={pins} onClick={() => setPins(!pins)}>
                <MapPin size={16} />
                标记项目
              </button>
              <button type="button" aria-pressed={lampOn} onClick={() => boardAction("lamp")}>
                <LampDesk size={16} />
                台灯
              </button>
              <button type="button" onClick={() => boardAction("coffee")}>
                <Coffee size={16} />
                热咖啡
              </button>
              <button type="button" onClick={() => controller.current?.pickUp("frame")}>
                <Frame size={16} />
                相框
              </button>
              <button type="button" onClick={() => controller.current?.openBoard()}>
                <Presentation size={16} />
                白板
              </button>
              <div role="group" aria-label="白板笔色">
                {swatches}
              </div>
            </div>
          </div>
          {(canUndo || canRedo) && (
            <div className={styles.inkActions} data-home-project-controls>
              <button
                type="button"
                aria-label="撤销"
                title="撤销 (Ctrl Z)"
                disabled={!canUndo}
                onClick={() => boardAction("undo")}
              >
                <Undo2 size={17} />
              </button>
              <button
                type="button"
                aria-label="重做"
                title="重做 (Ctrl Y)"
                disabled={!canRedo}
                onClick={() => boardAction("redo")}
              >
                <Redo2 size={17} />
              </button>
              <button
                type="button"
                aria-label="擦除笔迹"
                title="擦除笔迹"
                disabled={!marked}
                onClick={() => boardAction("erase")}
              >
                <Eraser size={17} />
              </button>
            </div>
          )}
        </>
      )}
      <svg className={styles.leaders} aria-hidden="true">
        {roomTargets.map((id) => (
          <line key={id} data-room-leader={id} />
        ))}
      </svg>
      <div className={styles.hotspots}>
        {projects.map((project, index) => (
          <button
            key={project.id}
            hidden
            data-room-hotspot={project.id}
            className={styles.hotspot}
            aria-label={`${project.label}：${project.description}`}
            onPointerEnter={() => controller.current?.highlight(project.id)}
            onPointerLeave={() => controller.current?.highlight(null)}
            onFocus={() => controller.current?.highlight(project.id)}
            onBlur={() => controller.current?.highlight(null)}
            onClick={() => props.onChoose(project.id)}
          >
            <span className={styles.dot}>{String(index + 1).padStart(2, "0")}</span>
            <span className={styles.hotspotLabel}>
              <strong>{project.label}</strong>
              <small>
                {project.object} · {project.contribution ? "开源贡献" : "项目"}
              </small>
            </span>
          </button>
        ))}
        {lifeObjects.map((object) => (
          <button
            key={object.id}
            hidden
            data-room-hotspot={object.id}
            className={`${styles.hotspot} ${styles.lifeHotspot}`}
            aria-label={
              object.id === "headphones"
                ? "打开桌边音乐控制"
                : `${object.label}：${object.description}`
            }
            onFocus={() => controller.current?.highlight(object.id)}
            onBlur={() => controller.current?.highlight(null)}
            onClick={() => props.onChoose(object.id)}
          >
            <span className={styles.dot}>
              {object.id === "notes" ? "记" : object.id === "anime" ? "映" : "♪"}
            </span>
            <span className={styles.hotspotLabel}>
              <strong>{object.label}</strong>
              <small>{object.description}</small>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
})
