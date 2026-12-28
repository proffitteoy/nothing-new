import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { Reflector } from "three/addons/objects/Reflector.js"
import {
  HOME_POSITION,
  HOME_TARGET,
  HOME_FOV,
  REAR_WINDOW_Z,
  LAKE_SCALE,
  LAKE_LEVEL,
  mountainEntry,
  lakeRoute,
} from "./world-camera"
import { HOME_LAKE, HOME_ROOM, STUDIO_PRINT, homeWindowProjection } from "./home-scene"
import {
  windowVertex,
  windowFragment,
  panoramaFragment,
  sunCenter,
  moonCenter,
} from "./home-window-shader"
import { cabinWeather } from "./cabin-weather"
import { sceneTexture } from "./scene-preload"
import {
  dangoFamily,
  flights,
  konataFigurine,
  perchMotion,
  redSquirrel,
  xuanling,
} from "./cabin-wildlife"
import { lakeIslands, lakeWaves, MAX_SPLASHES } from "./lake-islands"
import { cabinTerrace, coveProjection } from "./valley"

export function disposeModel(root: THREE.Object3D, extraTextures: Iterable<THREE.Texture> = []) {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  const textures = new Set(extraTextures)
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Points)) return
    if (object instanceof THREE.InstancedMesh) object.dispose()
    if (object instanceof Reflector) object.getRenderTarget().dispose()
    geometries.add(object.geometry)
    for (const mat of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(mat)
      for (const value of Object.values(mat))
        if (value instanceof THREE.Texture) textures.add(value)
      if (mat instanceof THREE.ShaderMaterial)
        for (const uniform of Object.values(mat.uniforms))
          if (uniform.value instanceof THREE.Texture) textures.add(uniform.value)
    }
  })
  for (const geometry of geometries) geometry.dispose()
  for (const mat of materials) mat.dispose()
  for (const texture of textures) {
    const bitmap = texture.source.data
    if (typeof ImageBitmap !== "undefined" && bitmap instanceof ImageBitmap) bitmap.close()
    texture.dispose()
  }
}

// These unlabelled props are merged into the room mesh. Clear only the reading
// chair and standing lamp in front of the rear opening; keep the floor and desk.
export function clearRearWindow(model: THREE.Group) {
  model.updateMatrixWorld(true)
  model.getObjectByName("room")!.traverse((room) => {
    if (!(room instanceof THREE.Mesh)) return
    const geometry = room.geometry,
      positions = geometry.getAttribute("position"),
      index = geometry.index!
    const remove = new Uint8Array(positions.count),
      point = new THREE.Vector3()
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(room.matrixWorld)
      if (point.y < 0 || point.y > 1.7) continue
      const chair =
        point.x >= 0.66 && point.x <= 1.2 && point.z >= 1.25 && point.z <= 1.84 && point.y <= 1.05
      const lamp = point.x >= 1.38 && point.x <= 1.74 && point.z >= 1.47 && point.z <= 1.84
      if (chair || lamp) remove[i] = 1
    }
    const keep: number[] = []
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i),
        b = index.getX(i + 1),
        c = index.getX(i + 2)
      if (!(remove[a] && remove[b] && remove[c])) keep.push(a, b, c)
    }
    geometry.setIndex(keep)
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
  })
}

// The oak material tiles its PBR maps on UV1 and has no baked floor occlusion.
// Project contacts from the surviving furniture, once, onto the 4.5 m floor.
export function floorOcclusion(floor: THREE.Mesh) {
  const size = 256
  const data = new Uint8Array(size * size).fill(255)
  const point = new THREE.Vector3()
  const inverse = floor.matrixWorld.clone().invert()
  const pixels = size / 4.5
  const uv = floor.geometry.getAttribute("uv")
  for (let i = 0; i < uv.count; i++) {
    point.fromBufferAttribute(floor.geometry.getAttribute("position"), i)
    uv.setXY(i, point.x / 4.5 + 0.5, point.z / 4.5 + 0.5)
  }
  // Soft indirect shade under the rotated desktop in build-project-room.py.
  const angle = THREE.MathUtils.degToRad(8),
    c = Math.cos(angle),
    s = Math.sin(angle)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - size / 2) / pixels + 0.22,
        dz = (y + 0.5 - size / 2) / pixels + 0.65
      const u = Math.max(0, Math.abs(c * dx - s * dz) - 0.72)
      const v = Math.max(0, Math.abs(s * dx + c * dz) - 0.2)
      data[y * size + x] = 255 - 98 * Math.exp(-4 * u * u - 6 * v * v)
    }
  const contacts = new Set<number>()
  floor.parent?.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh) || mesh === floor) return
    const positions = mesh.geometry.getAttribute("position")
    const local = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)
    const index = mesh.geometry.index
    for (let i = 0; i < (index?.count ?? positions.count); i++) {
      point.fromBufferAttribute(positions, index?.getX(i) ?? i).applyMatrix4(local)
      if (point.y < 0.018 || point.y > 0.095) continue
      const x = Math.floor(point.x * pixels + size / 2),
        y = Math.floor(point.z * pixels + size / 2)
      if (x >= 0 && x < size && y >= 0 && y < size) contacts.add(y * size + x)
    }
  })
  for (const pixel of contacts) {
    const x = pixel % size,
      y = Math.floor(pixel / size)
    for (let j = Math.max(0, y - 10); j <= Math.min(size - 1, y + 10); j++)
      for (let i = Math.max(0, x - 10); i <= Math.min(size - 1, x + 10); i++) {
        const r2 = (i - x) ** 2 + (j - y) ** 2
        const occlusion = 115 * Math.exp(-r2 * 0.26) + 52 * Math.exp(-r2 * 0.04)
        data[j * size + i] = Math.min(data[j * size + i], 255 - occlusion)
      }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RedFormat)
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = texture.needsUpdate = true
  return texture
}

// Draw the existing accessible controls into the architectural material. There
// is no visible DOM panel or extra coplanar mesh above the wooden surface.
function createWindowInk(reference: THREE.PerspectiveCamera, invalidate: () => void) {
  const canvas = document.createElement("canvas")
  canvas.width = 2048
  canvas.height = Math.round((canvas.width * HOME_ROOM.height) / HOME_ROOM.width)
  const context = canvas.getContext("2d")!
  const texture = new THREE.CanvasTexture(canvas)
  texture.generateMipmaps = false
  texture.minFilter = THREE.LinearFilter
  const ray = new THREE.Raycaster()
  const plane = new THREE.Plane()
  const screen = new THREE.Vector2()
  const anchors = new Map<HTMLElement, { box: DOMRect; corners: THREE.Vector3[] }>()
  const projectedFrom = new THREE.Matrix4()
  const viewProjection = new THREE.Matrix4()
  let stage: HTMLElement | null = null
  let dirty = true
  let disposed = false
  let width = 0
  let height = 0
  let revision = 0
  let layout = ""
  const changed = () => {
    if (disposed) return
    dirty = true
    invalidate()
  }
  const observer = new MutationObserver(changed)
  const events = ["input", "focusin", "focusout", "pointerover", "pointerout", "load"]
  void document.fonts.ready.then(changed)

  function detach() {
    observer.disconnect()
    for (const event of events) stage?.removeEventListener(event, changed, true)
    if (stage) delete stage.dataset.homeSurface
    for (const element of anchors.keys()) {
      element.style.removeProperty("transform")
      element.style.removeProperty("pointer-events")
      element.inert = false
    }
    anchors.clear()
  }

  function draw(root: HTMLElement) {
    // Only draw the ink: the actual wood, its depth and lighting stay in the
    // architecture shader. Respect the DOM's font metrics and clipping.
    const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    while (nodes.nextNode()) {
      const node = nodes.currentNode as Text
      const parent = node.parentElement!
      if (!node.textContent?.trim() || parent.closest("svg")) continue
      const style = getComputedStyle(parent)
      const range = document.createRange()
      range.selectNodeContents(node)
      const box = range.getBoundingClientRect()
      if (!box.width || !box.height) continue
      context.save()
      for (let clip: HTMLElement | null = parent; clip; clip = clip.parentElement) {
        const css = getComputedStyle(clip)
        if (css.overflow === "hidden") {
          const rect = clip.getBoundingClientRect()
          context.beginPath()
          context.rect(rect.x, rect.y, rect.width, rect.height)
          context.clip()
        }
        if (clip === root) break
      }
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      context.fillStyle = style.color
      context.textBaseline = "middle"
      context.letterSpacing = style.letterSpacing
      if (style.writingMode === "vertical-rl") {
        for (let i = 0; i < node.length; i++) {
          range.setStart(node, i)
          range.setEnd(node, i + 1)
          const char = range.getBoundingClientRect()
          context.fillText(node.data[i], char.x, char.y + char.height / 2)
        }
      } else {
        let text = node.data
        const available = parent.clientWidth
        if (style.textOverflow === "ellipsis" && context.measureText(text).width > available) {
          while (text.length && context.measureText(text + "…").width > available)
            text = text.slice(0, -1)
          text += "…"
        }
        context.fillText(text, box.x, box.y + box.height / 2)
      }
      context.restore()
    }
    for (const svg of root.querySelectorAll("svg")) {
      const box = svg.getBoundingClientRect()
      context.save()
      context.translate(box.x, box.y)
      context.scale(box.width / 24, box.height / 24)
      context.strokeStyle = getComputedStyle(svg).color
      context.lineWidth = Number(svg.getAttribute("stroke-width") ?? 2)
      context.lineCap = "round"
      context.lineJoin = "round"
      for (const shape of svg.children) {
        const n = (name: string) => Number(shape.getAttribute(name) ?? 0)
        context.beginPath()
        if (shape.tagName === "path") {
          context.stroke(new Path2D(shape.getAttribute("d") ?? ""))
          continue
        }
        if (shape.tagName === "circle") context.arc(n("cx"), n("cy"), n("r"), 0, Math.PI * 2)
        if (shape.tagName === "rect") context.rect(n("x"), n("y"), n("width"), n("height"))
        if (shape.tagName === "line") {
          context.moveTo(n("x1"), n("y1"))
          context.lineTo(n("x2"), n("y2"))
        }
        if (shape.tagName === "polyline" || shape.tagName === "polygon") {
          const points = (shape.getAttribute("points") ?? "").trim().split(/[ ,]+/).map(Number)
          for (let i = 0; i < points.length; i += 2)
            if (i === 0) context.moveTo(points[i], points[i + 1])
            else context.lineTo(points[i], points[i + 1])
          if (shape.tagName === "polygon") context.closePath()
        }
        context.stroke()
      }
      context.restore()
    }
    for (const input of root.querySelectorAll<HTMLInputElement>('input[type="range"]')) {
      const box = input.getBoundingClientRect()
      const progress =
        (Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min))
      context.save()
      context.strokeStyle = getComputedStyle(input).color
      context.fillStyle = context.strokeStyle
      context.lineWidth = 2
      context.globalAlpha = input.disabled ? 0.25 : 0.7
      context.beginPath()
      context.moveTo(box.x + 4, box.y + box.height / 2)
      context.lineTo(box.right - 4, box.y + box.height / 2)
      context.stroke()
      context.beginPath()
      context.arc(
        box.x + 4 + progress * (box.width - 8),
        box.y + box.height / 2,
        3.5,
        0,
        Math.PI * 2,
      )
      context.fill()
      context.restore()
    }
    for (const image of root.querySelectorAll("img")) {
      if (!image.complete || !image.naturalWidth) continue
      // Never taint the material canvas with an unqualified external image.
      if (image.crossOrigin !== "anonymous" && new URL(image.currentSrc).origin !== location.origin)
        continue
      const box = image.getBoundingClientRect()
      context.save()
      context.beginPath()
      context.ellipse(
        box.x + box.width / 2,
        box.y + box.height / 2,
        box.width / 2,
        box.height / 2,
        0,
        0,
        Math.PI * 2,
      )
      context.clip()
      context.drawImage(image, box.x, box.y, box.width, box.height)
      context.restore()
    }
    const focus = root.matches(":focus-visible")
      ? root
      : root.querySelector<HTMLElement>(":focus-visible")
    if (focus) {
      const box = focus.getBoundingClientRect()
      context.strokeStyle = getComputedStyle(focus).color
      context.lineWidth = 1
      context.setLineDash([3, 3])
      context.strokeRect(box.x - 2, box.y - 2, box.width + 4, box.height + 4)
      context.setLineDash([])
    }
  }

  function update(
    nextStage: HTMLElement | null,
    surface: THREE.Mesh,
    photo: THREE.Mesh,
    camera: THREE.PerspectiveCamera,
    unoccluded?: (point: THREE.Vector3) => boolean,
  ) {
    if (stage !== nextStage) {
      detach()
      stage = nextStage
      dirty = true
      if (stage) {
        observer.observe(stage, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
          attributeFilter: [
            "aria-label",
            "aria-expanded",
            "aria-busy",
            "hidden",
            "title",
            "src",
            "value",
          ],
        })
        for (const event of events) stage.addEventListener(event, changed, true)
      }
    }
    if (!stage) return
    if (
      width !== stage.clientWidth ||
      height !== stage.clientHeight ||
      layout !== stage.style.cssText
    )
      dirty = true
    // Waves and wildlife do not move the links or the walls occluding them.
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    if (!dirty && projectedFrom.equals(viewProjection)) return
    projectedFrom.copy(viewProjection)
    if (dirty) {
      layout = stage.style.cssText
      width = stage.clientWidth
      height = stage.clientHeight
      const view = homeWindowProjection(width, height)
      const elements = stage.querySelectorAll<HTMLElement>("[data-home-ink], [data-home-photo]")
      for (const element of anchors.keys()) element.style.removeProperty("transform")
      anchors.clear()
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, canvas.width, canvas.height)
      const scale = canvas.width / view.room.width
      context.setTransform(scale, 0, 0, scale, -view.room.x * scale, -view.room.y * scale)
      surface.updateMatrixWorld(true)
      for (const element of elements) {
        const box = element.getBoundingClientRect()
        if (!box.width || !box.height) continue
        const isPhoto = element.hasAttribute("data-home-photo")
        if (isPhoto) element.toggleAttribute("data-printed", photo.visible)
        else draw(element)
        screen.set(
          (2 * (box.x + box.width / 2)) / width - 1,
          1 - (2 * (box.y + box.height / 2)) / height,
        )
        ray.setFromCamera(screen, reference)
        const target = isPhoto ? photo : surface
        const hit = ray.intersectObject(target)[0]
        if (!hit?.face) continue
        plane.setFromNormalAndCoplanarPoint(
          hit.face.normal.clone().transformDirection(target.matrixWorld),
          hit.point,
        )
        const corners = [
          [box.left, box.top],
          [box.right, box.top],
          [box.right, box.bottom],
          [box.left, box.bottom],
        ].map(([x, y]) => {
          screen.set((2 * x) / width - 1, 1 - (2 * y) / height)
          ray.setFromCamera(screen, reference)
          return ray.ray.intersectPlane(plane, new THREE.Vector3())!
        })
        anchors.set(element, { box, corners })
      }
      texture.needsUpdate = true
      stage.dataset.homeSurface = "material"
      stage.dataset.homeInkRevision = String(++revision)
      dirty = false
    }
    // Invisible native hit areas share the material's projective map. They
    // retain real links, keyboard focus and the browser's native range drag.
    for (const [element, { box, corners }] of anchors) {
      const points = corners.map((corner) => corner.clone().project(camera))
      const visible =
        points.every((point) => point.z > -1 && point.z < 1) &&
        camera.position.z < REAR_WINDOW_Z &&
        (!unoccluded || unoccluded(corners[0].clone().add(corners[2]).multiplyScalar(0.5)))
      element.inert = !visible
      element.style.pointerEvents = visible ? "" : "none"
      if (!visible) continue
      const [a, b, c, d] = points.map((point) => ({
        x: ((point.x + 1) * width) / 2,
        y: ((1 - point.y) * height) / 2,
      }))
      const dx1 = b.x - c.x,
        dx2 = d.x - c.x,
        dx3 = a.x - b.x + c.x - d.x
      const dy1 = b.y - c.y,
        dy2 = d.y - c.y,
        dy3 = a.y - b.y + c.y - d.y
      const denominator = dx1 * dy2 - dx2 * dy1
      const g = Math.abs(denominator) < 1e-8 ? 0 : (dx3 * dy2 - dx2 * dy3) / denominator
      const h = Math.abs(denominator) < 1e-8 ? 0 : (dx1 * dy3 - dx3 * dy1) / denominator
      element.style.transform = `matrix3d(${(b.x - a.x + g * (b.x - box.x)) / box.width},${(b.y - a.y + g * (b.y - box.y)) / box.width},0,${g / box.width},${(d.x - a.x + h * (d.x - box.x)) / box.height},${(d.y - a.y + h * (d.y - box.y)) / box.height},0,${h / box.height},0,0,1,0,${a.x - box.x},${a.y - box.y},0,1)`
    }
  }
  return {
    texture,
    update,
    refresh: changed,
    dispose: () => {
      disposed = true
      detach()
    },
  }
}

// Batch differently coloured fittings into one draw per movable part.
function fittings(parts: [number, THREE.BufferGeometry][]) {
  const pieces = parts.map(([tint, geometry]) => {
    const color = new THREE.Color(tint)
    // Bake the small bevels into the painted colours. The window is lit
    // even before the study's environment map or shadow pass exists.
    const normal = geometry.getAttribute("normal")
    const rgb = new Float32Array(normal.count * 3)
    const shade = new THREE.Color()
    for (let i = 0; i < normal.count; i++) {
      const light = 0.86 + 0.36 * normal.getY(i) - 0.22 * normal.getX(i)
      shade
        .copy(color)
        .multiplyScalar(light)
        .toArray(rgb, i * 3)
    }
    return geometry.setAttribute("color", new THREE.BufferAttribute(rgb, 3))
  })
  return new THREE.Mesh(
    mergeGeometries(pieces),
    new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  )
}

// Each sheet is a pair of prints. Inset the UVs to keep the neighbouring
// illustration out of the border when the camera is close to the desk.
function animePrint(title: string, kind: "wall-scroll" | "shikishi", half: 0 | 1) {
  const scroll = kind === "wall-scroll"
  const width = scroll ? 0.39 : 0.19
  const height = scroll ? width * 2 : width
  const sheet = new THREE.PlaneGeometry(width, height, scroll ? 32 : 1, scroll ? 12 : 1)
  const { uv, position } = sheet.attributes
  const colors = []
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i)
    if (scroll) {
      // The hem is taut against both rods. Folds open up in the free fabric.
      const v = uv.getY(i)
      const slack = Math.sin(Math.PI * v)
      const angle = 6 * Math.PI * u + 0.55 * slack * Math.sin(4 * u + half)
      position.setZ(i, slack * (0.005 * Math.sin(angle) + 0.002 * Math.sin(2 * angle)))
      const light = 0.96 + slack * (0.07 * Math.cos(angle) + 0.035 * Math.cos(2 * angle))
      colors.push(light, light, light)
    }
    uv.setX(i, 0.5 * half + 0.002 + 0.496 * u)
  }
  if (scroll) {
    sheet.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3))
    sheet.computeVertexNormals()
  }
  const art = new THREE.Mesh(
    sheet,
    new THREE.MeshBasicMaterial({ toneMapped: false, vertexColors: scroll }),
  )
  art.name = kind
  art.userData.title = title
  art.castShadow = true
  const wood = 0x663a30,
    brass = 0xd5a25f
  const parts: [number, THREE.BufferGeometry][] = []
  // Dimensions below are in mm, in the plane of the print.
  if (scroll) {
    for (const y of [-390, 390]) {
      parts.push([
        wood,
        new THREE.CylinderGeometry(8, 8, 410, 12).rotateZ(Math.PI / 2).translate(0, y, 0),
      ])
      for (const side of [-1, 1]) {
        parts.push(
          [
            brass,
            new THREE.CylinderGeometry(9, 9, 6, 12)
              .rotateZ(Math.PI / 2)
              .translate(side * 202, y, 0),
          ],
          [wood, new THREE.SphereGeometry(10, 12, 8).scale(1.28, 1, 1).translate(side * 211, y, 0)],
          [
            brass,
            new THREE.TorusGeometry(9, 1.3, 5, 12).rotateY(Math.PI / 2).translate(side * 216, y, 0),
          ],
        )
      }
    }
    for (const side of [-1, 1]) {
      const line = new THREE.LineCurve3(
        new THREE.Vector3(0, 495, -6),
        new THREE.Vector3(side * 186, 402, 0),
      )
      parts.push(
        [0x53292a, new THREE.TubeGeometry(line, 1, 2, 6)],
        [brass, new THREE.TorusGeometry(6, 1.6, 5, 12).translate(side * 186, 398, 0)],
      )
    }
    parts.push(
      [wood, new THREE.CylinderGeometry(4, 4, 18, 10).rotateX(Math.PI / 2).translate(0, 491, -9)],
      [brass, new THREE.SphereGeometry(7, 12, 8).scale(1, 1, 0.55).translate(0, 491, 0)],
    )
  } else {
    // Gold-edged card, recessed paper backing and a hinged easel. The
    // front edge and the end of the open foot both rest on the desktop.
    parts.push(
      [brass, new THREE.BoxGeometry(194, 190, 4).translate(0, 0, -2.2)],
      [0xf2dfbd, new THREE.BoxGeometry(189, 185, 1).translate(0, 0, -4.6)],
      [brass, new THREE.BoxGeometry(32, 14, 1.5).translate(0, 31, -5.7)],
      [wood, new THREE.BoxGeometry(40, 121.7, 4).rotateX(0.49).translate(0, -29, -36)],
      [brass, new THREE.BoxGeometry(32, 14, 1.5).rotateX(0.49).translate(0, 17, -14)],
      [brass, new THREE.CylinderGeometry(4, 4, 50, 10).rotateZ(Math.PI / 2).translate(0, 24, -8)],
    )
    for (const side of [-1, 1]) {
      parts.push(
        [brass, new THREE.BoxGeometry(194, 2.5, 1.4).translate(0, 93.75 * side, 0.3)],
        [wood, new THREE.SphereGeometry(1.6, 8, 5).translate(side * 10, 33, -6.5)],
        [wood, new THREE.SphereGeometry(1.6, 8, 5).translate(side * 10, 15, -16)],
      )
    }
  }
  const mount = fittings(parts)
  mount.scale.setScalar(0.001)
  art.add(mount)
  return art
}

// The print has a transparent margin and a pressed flower at the top left.
// Work in its original 460 × 368 coordinates so the backing stays inside it.
function studioPrint() {
  const sheet = new THREE.PlaneGeometry(1, 1, 9, 9)
  const { position, uv } = sheet.attributes
  for (let i = 0; i < position.count; i++) {
    // Concentrate the grid in the flower's 104 × 92 px corner. The flat
    // portion needs only one more row and column, with undistorted UVs.
    const x = i % 10,
      y = Math.floor(i / 10)
    const u = x === 9 ? 1 : (104 * x) / (8 * 460)
    const v = y === 9 ? 0 : 1 - (92 * y) / (8 * 368)
    const dx = 460 * u - 52,
      dy = 368 * v - 322
    const petal = 37 + 7 * Math.sin(5 * Math.atan2(dy, dx))
    uv.setXY(i, u, v)
    position.setXYZ(i, u - 0.5, v - 0.5, Math.max(0, 1 - Math.hypot(dx, dy) / petal) * 0.025)
  }
  const photo = new THREE.Mesh(
    sheet,
    new THREE.MeshBasicMaterial({ alphaTest: 0.5, toneMapped: false }),
  )
  photo.name = "window-studio-print"
  photo.rotation.set(0, Math.PI, 0.07)
  // A small slotted walnut block stays level under the tilted card.
  const stand = fittings([
    [0xdbbb84, new THREE.BoxGeometry(414, 323, 4).translate(-1, -13, -2.8)],
    [0x985630, new THREE.BoxGeometry(140, 29, 49).translate(89, -174, -7).rotateZ(-0.07)],
    [0xd6a157, new THREE.BoxGeometry(143, 3, 51).translate(89, -181, -7).rotateZ(-0.07)],
    [
      0xd6a157,
      new THREE.CylinderGeometry(2, 2, 139, 8)
        .rotateZ(Math.PI / 2)
        .translate(89, -160, 17)
        .rotateZ(-0.07),
    ],
    [0xd6a157, new THREE.SphereGeometry(3, 8, 6).translate(33, -170, 17).rotateZ(-0.07)],
    [0xd6a157, new THREE.SphereGeometry(3, 8, 6).translate(145, -170, 17).rotateZ(-0.07)],
    [0xf3b847, new THREE.SphereGeometry(3.5, 8, 6).translate(-178, 138, 11)],
  ])
  stand.scale.set(1 / 460, 1 / 368, 1 / 460)
  photo.add(stand)
  return photo
}

// A blown-glass bell, a brass clapper and a bent paper sail. Dimensions
// below are in millimetres. Both suspension points move in local space.
function windChime() {
  const hook = new THREE.Group()
  hook.name = "wind-chime"
  const cord = 0xbf442d,
    brass = 0xe9a446
  hook.add(
    fittings([
      [brass, new THREE.CylinderGeometry(10, 7, 6, 12)],
      [brass, new THREE.TorusGeometry(7, 1.8, 6, 16).translate(0, -8, 0)],
      [cord, new THREE.CylinderGeometry(1.6, 1.6, 64, 7).translate(0, -46, 0)],
      [brass, new THREE.SphereGeometry(7, 12, 8).translate(0, -75, 0)],
      [0x46838e, new THREE.CylinderGeometry(8, 13, 5, 16).translate(0, -80, 0)],
      [brass, new THREE.TorusGeometry(13, 1.6, 6, 24).rotateX(Math.PI / 2).translate(0, -82, 0)],
      [cord, new THREE.CylinderGeometry(1.4, 1.4, 16, 7).translate(0, -90, 0)],
    ]),
  )
  const shell = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        [46, -59],
        [45, -63],
        [46, -65],
        [48, -65],
        [50, -62],
        [48, -59],
        [49, -55],
        [53, -46],
        [54, -32],
        [50, -18],
        [42, -6],
        [26, 5],
        [13, 8],
        [5, 9],
        [3, 8],
        [3, 5],
        [13, 5],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      48,
    ),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { night: { value: 0 } },
      vertexShader: `varying vec3 norm,pos;
        void main(){
          norm=normalMatrix*normal;
          pos=position;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
        }`,
      fragmentShader: `varying vec3 norm,pos;
        uniform float night;
        void main(){
          vec3 n=normalize(norm);
          float edge=pow(1.-abs(n.z),2.);
          float arc=atan(pos.x,pos.z);
          float wave=pos.y+46.+6.*sin(arc*5.)+3.*sin(arc*9.);
          float glaze=1.-smoothstep(0.,1.6,wave);
          float trim=1.-smoothstep(1.,2.5,abs(wave-5.));
          float sheen=pow(max(0.,dot(n,normalize(vec3(-.55,.68,.67)))),32.);
          float spot=1.-smoothstep(8.,10.,length(vec2(48.*(arc+2.88),pos.y+21.)));
          vec3 color=mix(vec3(.65,.94,1.),vec3(.05,.34,.57),glaze);
          color=mix(color,vec3(1.,.54,.2),spot);
          color+=vec3(.88,.92,.84)*(.72*trim+sheen+.68*edge);
          if(pos.y< -59.)color=vec3(.92,.65,.29)*(.84+.16*sin(3.*arc))+.34*edge+sheen;
          float a=clamp(.22+.52*glaze+.68*edge+trim+sheen+spot,0.,1.);
          gl_FragColor=vec4(color*(1.-.39*night),a);
        }`,
    }),
  )
  shell.position.y = -90
  shell.name = "chime-glass"
  shell.renderOrder = 6
  hook.add(shell)
  const pendulum = new THREE.Group()
  pendulum.position.y = -97
  const striker = new THREE.LatheGeometry(
    [
      [0, -14],
      [5, -13],
      [8, -9],
      [12, -7],
      [13, -4],
      [12, -2],
      [12, 2],
      [10, 6],
      [6, 8],
      [5, 12],
      [0, 12],
    ].map(([r, y]) => new THREE.Vector2(r, y)),
    16,
  )
  pendulum.add(
    fittings([
      [cord, new THREE.CylinderGeometry(1.4, 1.4, 108, 7).translate(0, -54, 0)],
      [brass, striker.translate(0, -63, 0)],
      [0x903f23, new THREE.TorusGeometry(12, 1, 6, 16).rotateX(Math.PI / 2).translate(0, -63, 0)],
      [cord, new THREE.SphereGeometry(3.8, 10, 6).translate(0, -108, 0)],
    ]),
  )
  const sail = new THREE.PlaneGeometry(35, 122, 6, 16)
  const { position, uv } = sail.attributes
  for (let i = 0; i < position.count; i++) {
    const x = 2 * uv.getX(i) - 1,
      y = uv.getY(i)
    position.setZ(i, (1 - y) * (3 * x * x + 7 * x * Math.sin(5 * y)))
    if (y === 0) position.setY(i, -61 + 7 * (1 - Math.abs(x)))
  }
  const paper = new THREE.Mesh(
    sail,
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { time: { value: 0 }, night: { value: 0 } },
      vertexShader: `uniform float time;
        varying vec2 st;
        void main(){
          st=uv;
          vec3 p=position;
          p.z+=(1.-uv.y)*19.*sin(time*3.+5.*uv.y);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        }`,
      fragmentShader: `varying vec2 st;
        uniform float night;
        void main(){
          vec2 p=st;
          vec3 color=mix(vec3(.91,.79,.58),vec3(1.,.98,.84),p.x);
          if(length((p-vec2(.48,.73))*vec2(1.,3.49))<.206)color=vec3(.85,.22,.095);
          float crest=p.y+.1*sin(3.5*p.x)+.025*sin(p.x*11.);
          if(crest<.31)color=vec3(.23,.61,.68);
          if(crest+.07*cos(p.x*6.)<.25)color=vec3(.045,.25,.42);
          if(abs(crest-.35)<.012||p.y>.95)color=vec3(.52,.3,.115);
          color*=.94+.06*cos(5.*p.x+3.*p.y);
          gl_FragColor=vec4(color*(1.-.35*night),1.);
        }`,
    }),
  )
  paper.name = "chime-paper"
  paper.position.y = -165
  pendulum.add(paper)
  hook.add(pendulum)
  let struck = -Infinity
  return {
    hook,
    hit(ray: THREE.Raycaster) {
      return (
        ray.intersectObject(shell, false).length > 0 || ray.intersectObject(paper, false).length > 0
      )
    },
    ring(time: number) {
      if (time - struck < 0.48) return false
      struck = time
      return true
    },
    update(time: number, night: number) {
      if (time < struck) struck = -Infinity
      const t = time - struck
      const swing = t < 6 ? Math.exp(-t * 0.94) * Math.cos(8.8 * t) : 0
      hook.rotation.z = 0.034 * Math.sin(1.82 * time) + 0.088 * swing
      // The broad striking ring just meets the inside of the rolled lip.
      const rest = 0.17 + 0.09 * Math.sin(2.12 * time) + 0.045 * Math.cos(1.21 * time)
      pendulum.rotation.z = rest + (0.5 - rest) * swing
      paper.rotation.y = 0.36 + 0.38 * Math.sin(time * 1.2)
      paper.material.uniforms.time.value = time
      shell.material.uniforms.night.value = paper.material.uniforms.night.value = night
      return t < 1.5
    },
  }
}

export async function buildCabinWorld(
  scene: THREE.Scene,
  invalidate = () => {},
  options: {
    river?: boolean
    isCancelled?: () => boolean
    onInteract?: (target: "bird" | "water" | "chime") => void
  } = {},
) {
  let river: Awaited<ReturnType<typeof import("./river-world").buildRiverWorld>> | undefined
  let riverReady = false
  const world = new THREE.Group()
  world.name = "home-interior-world"
  const outside = new THREE.Group()
  outside.name = "lake-environment"
  if (options.river) {
    outside.scale.setScalar(LAKE_SCALE)
    outside.position.copy(HOME_POSITION).multiplyScalar(1 - LAKE_SCALE)
  }
  world.add(outside)
  const interior = new THREE.Group()
  interior.name = "rear-floor-window"
  world.add(interior)
  const clock = { value: 0 }
  const climate = cabinWeather(clock)
  world.add(climate.precipitation)
  const homeUniforms = {
    uRoom: { value: null as THREE.Texture | null },
    uClouds: { value: null as THREE.Texture | null },
    uSkyRegion: { value: null as THREE.Texture | null },
    uRoomLight: { value: null as THREE.Texture | null },
    uPanorama: { value: null as THREE.Texture | null },
    uCove: { value: null as THREE.Texture | null },
    uBoughs: { value: null as THREE.Texture | null },
    uPanoramaCrop: { value: new THREE.Vector4(...HOME_LAKE.crop) },
    uSize: { value: new THREE.Vector2() },
    uRoomRect: { value: new THREE.Vector4() },
    uLakeRect: { value: new THREE.Vector4() },
    uWorldTime: clock,
    uAmbientBlend: { value: 0 },
    uLandscapeBlend: { value: 0 },
    uRiverEntry: { value: new THREE.Vector3() },
  }
  let islands: THREE.Group | undefined
  // The homepage is built from world geometry from the first frame. The photo
  // supplies materials, never a screen-space layer swapped out on departure.
  const reference = new THREE.PerspectiveCamera(HOME_FOV, 1, 0.05, 700)
  reference.position.copy(HOME_POSITION)
  reference.lookAt(HOME_TARGET)
  reference.updateMatrixWorld(true)
  const ink = typeof document === "undefined" ? null : createWindowInk(reference, invalidate)
  // Geometry-only callers do not need a browser canvas.
  const inkTexture = ink?.texture ?? new THREE.DataTexture(new Uint8Array(4), 1, 1)
  inkTexture.needsUpdate = true
  const projection = new THREE.Matrix4()
  const outdoor = { uWeather: climate.weather, uTwilight: climate.twilight }
  const projectionUniforms = {
    homeProjection: { value: projection },
    uSize: homeUniforms.uSize,
    uLakeRect: homeUniforms.uLakeRect,
    ...outdoor,
    uWorldTime: clock,
    uAmbientBlend: homeUniforms.uAmbientBlend,
    uClouds: homeUniforms.uClouds,
  }
  const roomMaterial = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      ...projectionUniforms,
      uRoom: homeUniforms.uRoom,
      uRoomLight: homeUniforms.uRoomLight,
      uRoomRect: homeUniforms.uRoomRect,
      uWindowInk: { value: inkTexture },
    },
    vertexShader: windowVertex,
    fragmentShader: windowFragment,
    toneMapped: false,
    side: THREE.FrontSide,
  })
  const roomSurface = new THREE.Mesh(new THREE.BufferGeometry(), roomMaterial)
  roomSurface.name = "home-window-architecture"
  interior.add(roomSurface)
  const photo = studioPrint()
  interior.add(photo)
  const bell = windChime()
  interior.add(bell.hook)
  const sillBird = xuanling()
  sillBird.name = "window-xuanling"
  sillBird.rotation.y = 0.22
  world.add(sillBird)
  const animateSill = perchMotion(sillBird)
  const gaze = new THREE.Vector2()
  let greetedAt = -Infinity
  const perchScreen = new THREE.Vector3()
  function inView(bird: THREE.Group, camera?: THREE.PerspectiveCamera) {
    if (!camera) return false
    const { x, y, z } = perchScreen.copy(bird.position).project(camera)
    return Math.abs(x) <= 1 && Math.abs(y) <= 1 && Math.abs(z) <= 1
  }
  const exteriorUniforms = {
    ...projectionUniforms,
    uSkyRegion: homeUniforms.uSkyRegion,
    uPanorama: homeUniforms.uPanorama,
    uPanoramaCrop: homeUniforms.uPanoramaCrop,
    uLandscapeBlend: homeUniforms.uLandscapeBlend,
    uLinearOutput: { value: 0 },
  }
  const exteriorMaterial = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: exteriorUniforms,
    vertexShader: windowVertex,
    fragmentShader: panoramaFragment,
    side: options.river ? THREE.BackSide : THREE.DoubleSide,
    toneMapped: false,
  })
  // Reflect the actual scene about y=0. No photographed reflection, mirrored
  // texture tile or screen-space water layer is stretched across the lake.
  const lake = new Reflector(new THREE.BufferGeometry(), {
    textureWidth: 512,
    textureHeight: 512,
    multisample: 0,
    clipBias: 0.0003,
    shader: {
      name: "LakeWater",
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        seconds: { value: 0 },
      },
      vertexShader: `
        uniform mat4 textureMatrix;
        varying vec4 reflectionUv;
        varying vec3 waterPoint;
        void main() {
          waterPoint=(modelMatrix*vec4(position,1.)).xyz;
          reflectionUv=textureMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float seconds;
        varying vec4 reflectionUv;
        varying vec3 waterPoint;
        ${lakeWaves}
        void main() {
          if(waterPoint.z<2.6) discard;
          vec2 gradient=waveSlope();
          float glint=splashWaves(gradient);
          vec3 normal=normalize(vec3(-gradient.x,1.,-gradient.y));
          vec3 view=normalize(cameraPosition-waterPoint);
          float incidence=clamp(dot(normal,view),0.,1.);
          // Air/water n=1.333; Schlick's approximation to Fresnel reflectance.
          float fresnel=.02037+.97963*pow(1.-incidence,5.);
          vec2 uv=reflectionUv.xy/reflectionUv.w;
          float distanceToEye=length(cameraPosition-waterPoint);
          uv+=reflectionOffset(gradient,distanceToEye);
          vec3 reflected=texture2D(tDiffuse,clamp(uv,vec2(.001),vec2(.999))).rgb;
          vec3 water=waterColour(lakeLight(gradient),reflected,fresnel,glint,view,gradient);
          gl_FragColor=linearToOutputTexel(vec4(water,1.));
        }`,
    },
  })
  lake.rotation.x = -Math.PI / 2
  // The water shader still animates every frame. Reuse the mirrored scene
  // briefly while the eye is still or only drifting a few mm at the window.
  const reflect = lake.onBeforeRender
  const reflectedEye = new THREE.Vector3()
  const reflectedLook = new THREE.Quaternion()
  const reflectedProjection = new THREE.Matrix4()
  let reflectedAt = -Infinity
  lake.onBeforeRender = (...args) => {
    const camera = args[2]
    const age = clock.value - reflectedAt
    if (
      !lake.forceUpdate &&
      clock.value > 0 &&
      age >= 0 &&
      age < 0.125 &&
      reflectedEye.distanceToSquared(camera.position) < 0.02 ** 2 &&
      reflectedLook.equals(camera.quaternion) &&
      reflectedProjection.equals(camera.projectionMatrix)
    )
      return
    reflect.apply(lake, args)
    reflectedAt = clock.value
    reflectedEye.copy(camera.position)
    reflectedLook.copy(camera.quaternion)
    reflectedProjection.copy(camera.projectionMatrix)
  }
  // Keep the same depth ordering along island edges before and after the
  // river extends the lake mesh and changes its bounding sphere.
  if (options.river) lake.renderOrder = 2
  const waterMaterial = lake.material as THREE.ShaderMaterial
  waterMaterial.toneMapped = false
  const depth = options.river
    ? new THREE.DataTexture(new Uint8Array(512 * 640), 512, 640, THREE.RedFormat)
    : new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat)
  depth.magFilter = depth.minFilter = THREE.LinearFilter
  depth.needsUpdate = true
  waterMaterial.uniforms.shoalDepth = { value: depth }
  Object.assign(waterMaterial.uniforms, outdoor)
  const sunRay = new THREE.Vector3(),
    moonRay = new THREE.Vector3()
  waterMaterial.uniforms.sunRay = { value: sunRay }
  waterMaterial.uniforms.moonRay = { value: moonRay }
  waterMaterial.uniforms.uLandscapeBlend = homeUniforms.uLandscapeBlend
  waterMaterial.uniforms.islandScale = { value: 1 }
  const splashes = Array.from({ length: MAX_SPLASHES }, () => new THREE.Vector4(0, 0, 0, 0))
  waterMaterial.uniforms.splashes = { value: splashes }
  const mountains = new THREE.Mesh(new THREE.BufferGeometry(), exteriorMaterial)
  // Draw the distant sky after opaque foregrounds so depth rejects covered pixels.
  if (options.river) mountains.renderOrder = 1
  if (options.river) mountains.frustumCulled = false
  if (options.river)
    mountains.onBeforeRender = (renderer) => {
      exteriorUniforms.uLinearOutput.value = renderer.getRenderTarget() ? 1 : 0
    }
  mountains.name = "distant-mountains"
  lake.name = "lake-water"
  outside.rotation.y = 0
  outside.add(mountains, lake)
  const bankX = [0, 103, 252, 459, 802, 1118, 1414, 1672]
  const bankY = [579, 558, 552, 549, 548, 545, 546, 544]
  const bank = (x: number) => {
    const p = THREE.MathUtils.clamp(x * 1672, 0, 1672)
    for (let i = 0; i < bankX.length - 1; i++)
      if (p <= bankX[i + 1])
        return (
          THREE.MathUtils.lerp(bankY[i], bankY[i + 1], (p - bankX[i]) / (bankX[i + 1] - bankX[i])) /
          877
        )
    return bankY[7] / 877
  }
  let width = 1,
    height = 1,
    homeProjection = homeWindowProjection(1, 1)
  let route = lakeRoute(mountainEntry(1440, 900))
  const openingCorner = new THREE.Vector3()
  const lakeBounds = new THREE.Box3()
  const viewBounds = new THREE.Box3()
  const inverseView = new THREE.Matrix4()
  const resize = (w: number, h: number) => {
    reflectedAt = -Infinity
    width = w
    height = h
    study?.resize(w, h)
    homeProjection = homeWindowProjection(w, h)
    const r = homeProjection.room,
      l = homeProjection.lake
    homeUniforms.uSize.value.set(w, h)
    homeUniforms.uRoomRect.value.set(r.x, r.y, r.width, r.height)
    homeUniforms.uLakeRect.value.set(l.x, l.y, l.width, l.height)
    reference.aspect = w / h
    if (options.river)
      reference.fov = Math.min(
        HOME_FOV,
        THREE.MathUtils.radToDeg(
          2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(48)) / reference.aspect),
        ),
      )
    reference.updateProjectionMatrix()
    projection.multiplyMatrices(reference.projectionMatrix, reference.matrixWorldInverse)
    // Anchor specular paths to the same two points on the 10 km panorama.
    for (const [ray, [x, y]] of [
      [sunRay, sunCenter],
      [moonRay, moonCenter],
    ] as const) {
      ray
        .set((2 * (l.x + x * l.width)) / w - 1, 1 - (2 * (l.y + y * l.height)) / h, 0.5)
        .unproject(reference)
        .sub(reference.position)
        .normalize()
    }
    if (options.river) {
      const entry = mountainEntry(w, h)
      islands?.scale.setScalar(entry.z / 1430)
      waterMaterial.uniforms.islandScale.value = entry.z / 1430
      homeUniforms.uRiverEntry.value.copy(entry)
      route = lakeRoute(entry)
      river?.place(entry)
    }
    const photoPoint = (x: number, y: number, z: number) => {
      const direction = new THREE.Vector3(
        (2 * (r.x + (x / HOME_ROOM.width) * r.width)) / w - 1,
        1 - (2 * (r.y + (y / HOME_ROOM.height) * r.height)) / h,
        0.5,
      )
        .unproject(reference)
        .sub(reference.position)
      return reference.position
        .clone()
        .addScaledVector(direction, (z - HOME_POSITION.z) / direction.z)
    }
    // A flush plaster surround, projecting oak lip and recessed jamb. Each
    // bevel has its own depth while keeping the ink on the same projected grain.
    const outer = [
      new THREE.Vector3(2.22, 3.15, REAR_WINDOW_Z),
      new THREE.Vector3(-2.22, 3.15, REAR_WINDOW_Z),
      new THREE.Vector3(-2.22, 0, REAR_WINDOW_Z),
      new THREE.Vector3(2.22, 0, REAR_WINDOW_Z),
    ]
    const [frameX, frameY, frameWidth, frameHeight] = HOME_ROOM.frame
    const sillY = frameY + frameHeight - 6
    const rim = (inset: number, depth: number, sill: number) => [
      photoPoint(frameX + inset, frameY + inset, REAR_WINDOW_Z + depth),
      photoPoint(frameX + frameWidth - inset, frameY + inset, REAR_WINDOW_Z + depth),
      photoPoint(frameX + frameWidth - inset, sillY - inset, REAR_WINDOW_Z + sill),
      photoPoint(frameX + inset, sillY - inset, REAR_WINDOW_Z + sill),
    ]
    const [left, top, span, rise] = HOME_ROOM.opening
    const opening = [
      photoPoint(left, top, REAR_WINDOW_Z + 0.18),
      photoPoint(left + span, top, REAR_WINDOW_Z + 0.18),
      photoPoint(left + span, top + rise, REAR_WINDOW_Z + 0.18),
      photoPoint(left, top + rise, REAR_WINDOW_Z + 0.18),
    ]
    bell.hook.position.copy(photoPoint(left + span * 0.887, top - 4, REAR_WINDOW_Z + 0.1))
    bell.hook.scale.setScalar(Math.min(0.001, opening[1].distanceTo(opening[2]) * 0.00112))
    const photoDepth = REAR_WINDOW_Z + 0.08
    const centre = photoPoint(left + span * 0.075, top + rise * 1.024 - span * 0.06, photoDepth)
    const printWidth = 2 * (photoPoint(left, top, photoDepth).x - centre.x)
    photo.position.copy(centre)
    photo.scale.set(printWidth, printWidth * 0.8, printWidth)
    photo.updateMatrixWorld()
    const architecture: number[] = [],
      architectureIndices: number[] = []
    const section = [
      outer,
      rim(-6, 0, 0),
      rim(0, -0.012, -0.112),
      rim(5, -0.018, -0.12),
      rim(20, -0.018, -0.12),
      rim(23, -0.012, -0.112),
      opening,
    ]
    // Follow the actual slope of the sill just inside the lip of the opening.
    const lip = section[section.length - 2]
    openingCorner.copy(opening[3])
    const perch = lip[3].clone().lerp(opening[3], 0.9)
    sillBird.position.copy(perch).lerp(lip[2].clone().lerp(opening[2], 0.9), 0.82)
    // Keep both tail tips inside the jamb when a narrow viewport shrinks the opening.
    sillBird.scale.setScalar(0.001 * Math.min(1, opening[2].distanceTo(opening[3]) / 1.85))
    sillBird.rotation.x = -Math.atan2(opening[3].y - lip[3].y, opening[3].z - lip[3].z)
    for (let ring = 1; ring < section.length; ring++) {
      const a = section[ring - 1],
        b = section[ring]
      for (let i = 0; i < 4; i++) {
        const next = (i + 1) % 4,
          offset = architecture.length / 3
        for (const point of [a[i], a[next], b[next], b[i]]) architecture.push(...point.toArray())
        architectureIndices.push(offset, offset + 2, offset + 1, offset, offset + 3, offset + 2)
      }
    }
    roomSurface.geometry.dispose()
    roomSurface.geometry = new THREE.BufferGeometry()
    roomSurface.geometry.setAttribute("position", new THREE.Float32BufferAttribute(architecture, 3))
    roomSurface.geometry.setIndex(architectureIndices)
    roomSurface.geometry.computeBoundingSphere()
    // Reflection resolution is bounded and follows the viewport, not DPR.
    const reflectionScale = Math.min(1, 1024 / Math.max(w, h))
    lake
      .getRenderTarget()
      .setSize(
        Math.max(1, Math.round(w * reflectionScale)),
        Math.max(1, Math.round(h * reflectionScale)),
      )
    for (const [mesh, water] of [
      [mountains, false],
      [lake, true],
    ] as const) {
      const positions: number[] = [],
        indices: number[] = []
      const columns = options.river ? 1 : 80,
        rows = options.river ? 1 : water ? 24 : 32
      for (let y = 0; y <= rows; y++) {
        for (let x = 0; x <= columns; x++) {
          const px = -1 + (3 * x) / columns
          const edge = bank(px)
          if (options.river) {
            // A fixed far plane beyond the entire valley. The photograph never
            // folds down towards the camera or intersects the physical banks.
            const z = (homeUniforms.uRiverEntry.value.z + 2.6 - outside.position.z) / LAKE_SCALE
            if (water) positions.push((0.5 - x / columns) * 2.6 * z, y ? -0.5 : -z, 0)
            else positions.push((0.5 - x / columns) * 2400, y ? -550 : 550, 10000 / LAKE_SCALE)
            if (x < columns && y === 0) {
              const i = x,
                j = i + columns + 1
              if (water) indices.push(i, j, i + 1, i + 1, j, j + 1)
              else indices.push(i, i + 1, j, i + 1, j + 1, j)
            }
            continue
          }
          const py = water
            ? THREE.MathUtils.lerp(edge, 3, y / rows)
            : THREE.MathUtils.lerp(-2, edge, y / rows)
          const screen = new THREE.Vector3(
            (2 * (l.x + px * l.width)) / w - 1,
            1 - (2 * (l.y + py * l.height)) / h,
            0.5,
          )
            .unproject(reference)
            .sub(reference.position)
            .normalize()
          // Keep terrain above the lake. At the photographed waterline these
          // two surfaces share exactly the same vertices, with no overlapping
          // water photograph underneath the mountains.
          const groundDistance = screen.y < 0 ? -HOME_POSITION.y / screen.y : Infinity
          const distance = water ? groundDistance : Math.min(180 / screen.z, groundDistance)
          const point = reference.position.clone().addScaledVector(screen, distance)
          if (water) positions.push(point.x, -point.z, 0)
          else positions.push(point.x, point.y, point.z)
          if (x < columns && y < rows) {
            const i = y * (columns + 1) + x
            if (water)
              indices.push(i, i + columns + 1, i + 1, i + 1, i + columns + 1, i + columns + 2)
            else indices.push(i, i + 1, i + columns + 1, i + 1, i + columns + 2, i + columns + 1)
          }
        }
      }
      mesh.geometry.dispose()
      mesh.geometry = new THREE.BufferGeometry()
      mesh.geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
      mesh.geometry.setIndex(indices)
      mesh.geometry.computeBoundingSphere()
      if (water && options.river) {
        // The appended river makes the bounding sphere span kilometres.
        // Read the quad directly, leaving no lake-only boundingBox on the
        // shared geometry that would reject upstream picking rays.
        lake.position.y = 0
        lake.updateWorldMatrix(true, false)
        lakeBounds.setFromObject(lake, true)
        if (riverReady) river?.resizeWater(mesh.geometry)
      }
    }
    ink?.refresh()
  }
  const loaded = new Set<THREE.Texture>([inkTexture, depth])
  let failed = false
  function dispose() {
    if (failed) return
    failed = true
    river?.dispose()
    ink?.dispose()
    world.removeFromParent()
    disposeModel(world, loaded)
  }
  const textures = [
    [homeUniforms.uRoom, HOME_ROOM.image],
    [homeUniforms.uClouds, "ambient-clouds.webp"],
    [homeUniforms.uSkyRegion, "ambient-sky-region.png"],
    [homeUniforms.uRoomLight, "ambient-room-light.png"],
    [homeUniforms.uPanorama, HOME_LAKE.image],
    [homeUniforms.uBoughs, "boughs.webp"],
  ] as const
  async function loadPrint(url: string, ...prints: (typeof photo)[]) {
    const map = await sceneTexture(new THREE.TextureLoader().loadAsync(url)).catch(() => null)
    if (failed || !map) {
      map?.dispose()
      for (const print of prints) print.visible = false
      return
    }
    map.colorSpace = THREE.SRGBColorSpace
    loaded.add(map)
    for (const print of prints) print.material.map = map
  }
  async function loadTexture(uniform: { value: THREE.Texture | null }, file: string) {
    const texture = await sceneTexture(new THREE.TextureLoader().loadAsync("/home-window/" + file))
    if (failed) {
      texture.dispose()
      return
    }
    texture.colorSpace = THREE.NoColorSpace
    const mipmaps = uniform === homeUniforms.uBoughs
    texture.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.generateMipmaps = mipmaps
    loaded.add(texture)
    uniform.value = texture
  }
  // The study faces away from the lake. Add its geometry to this world only
  // when the camera needs it. The window, water and clock stay alive.
  let study: Awaited<ReturnType<typeof attachStudy>> | undefined
  async function attachStudy(model: THREE.Group) {
    const details = new THREE.Group()
    details.visible = false
    world.add(details)
    const deskBird = sillBird.clone()
    deskBird.name = "desk-xuanling"
    deskBird.position.set(-0.58, 1.293, -1.64)
    deskBird.rotation.y = Math.PI + 0.28
    const deskWall = model.getObjectByName("wall_back")
    const rightWall = model.getObjectByName("wall_right")
    const collection = new THREE.Group()
    collection.name = "anime-collection"
    const frieren = animePrint("葬送的芙莉莲", "wall-scroll", 0)
    const eightySix = animePrint("86 · 蕾娜与辛", "wall-scroll", 1)
    const backHook = new THREE.Group().add(frieren)
    const rightHook = new THREE.Group().add(eightySix)
    const liz = animePrint("莉兹与青鸟 · 霙与希美", "shikishi", 0)
    const bloom = animePrint("终将成为你 · 侑与灯子", "shikishi", 1)
    frieren.position.set(0.055, 1.79, -1.572)
    eightySix.position.set(2.142, 1.73, -0.88)
    eightySix.rotation.y = -Math.PI / 2
    liz.rotation.set(-0.19, -0.29, 0, "YXZ")
    liz.position.set(0.734, 0.834, -0.59)
    bloom.rotation.set(-0.19, 0.28, 0, "YXZ")
    bloom.position.set(-0.98, 0.834, -0.645)
    if (deskWall) {
      collection.add(backHook, rightHook, liz, bloom, konataFigurine(), dangoFamily())
      details.add(deskBird, collection)
    }
    const sideWall = model.getObjectByName("wall_left")
    const squirrel = sideWall && redSquirrel()
    if (squirrel) details.add(squirrel.animal)
    // These apertures look across the near shore, away from the snowy range.
    const terrace =
      sideWall || deskWall
        ? cabinTerrace(
            homeUniforms.uWorldTime,
            homeUniforms.uBoughs,
            homeUniforms.uCove,
            climate.weather,
            climate.twilight,
          )
        : null
    if (terrace) details.add(terrace)
    const panes: {
      pane: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
      wall: THREE.Mesh
    }[] = []
    for (const side of [false, true]) {
      const wall = model.getObjectByName(side ? "wall_left" : "wall_back")
      if (!(wall instanceof THREE.Mesh)) continue
      const material = new THREE.ShaderMaterial({
        uniforms: {
          seconds: homeUniforms.uWorldTime,
          uWeather: climate.weather,
          uTwilight: climate.twilight,
          lakeLevel: { value: LAKE_LEVEL },
          cove: homeUniforms.uCove,
          fade: { value: 1 },
        },
        vertexShader: `
        varying vec3 sight;
        void main(){
          vec4 point=modelMatrix*vec4(position,1.);
          // Project the aperture beyond the birds but inside the desk camera's
          // 35 m far plane. Rays through the physical mullions stay unchanged.
          sight=normalize(point.xyz-cameraPosition);
          gl_Position=projectionMatrix*viewMatrix*vec4(cameraPosition+34.*sight,1.);
        }`,
        fragmentShader: `
        uniform float seconds, fade, lakeLevel;
        uniform vec3 uWeather;
        uniform sampler2D cove;
        ${coveProjection}
        varying vec3 sight;
        void main(){
          vec3 ray=normalize(sight);
          vec2 st=coveUV(ray);
          if(st.x<.4 && st.y<.445 && ray.y<0.){
            vec2 water=cameraPosition.xz+ray.xz*(lakeLevel-cameraPosition.y)/ray.y;
            float mask=(1.-smoothstep(.24,.4,st.x))*(1.-smoothstep(.35,.445,st.y));
            st.y+=mask*.0014*sin(.47*water.x+.11*water.y+seconds*1.85);
          }
          vec3 hill=texture2D(cove,st).rgb;
          gl_FragColor=vec4(coveLight(hill),fade);
        }`,
        transparent: true,
        toneMapped: false,
      })
      const pane = new THREE.Mesh(
        new THREE.PlaneGeometry(side ? 3.26 : 1.66, side ? 2.06 : 1.5),
        material,
      )
      pane.name = side ? "side-window-view" : "desk-window-view"
      if (side) {
        pane.rotation.y = Math.PI / 2
        pane.position.set(-2.295, 1.8, 0.1)
      } else pane.position.set(-0.99, 1.92, -1.716)
      panes.push({ pane, wall })
      details.add(pane)
    }
    const animateDesk = perchMotion(deskBird, 1)
    await Promise.all([
      deskWall && loadPrint("/projects-room/wall-scrolls.webp", frieren, eightySix),
      deskWall && loadPrint("/projects-room/shikishi.webp", liz, bloom),
      terrace && loadTexture(homeUniforms.uCove, "wooded-cove.webp"),
    ])
    function resize(w: number, h: number) {
      // Keep the cords below the fixed header and the side print in frame.
      const drop = THREE.MathUtils.clamp((800 - h) * 0.00065, 0, 0.21)
      backHook.position.y = rightHook.position.y = -drop
      rightHook.position.z = -0.44 * THREE.MathUtils.smoothstep(1.3 - w / h, 0, 0.5)
    }
    resize(width, height)
    function update(seconds: number, camera?: THREE.PerspectiveCamera) {
      details.visible = model.visible
      if (!details.visible) return false
      deskBird.visible = !!deskWall?.visible
      backHook.visible = !!deskWall?.visible
      rightHook.visible = !!rightWall?.visible
      const deskHop = deskBird.visible && animateDesk(seconds + 2.3)
      if (terrace)
        terrace.visible =
          (sideWall?.visible || deskWall?.visible) === true &&
          (!camera || (camera.position.z < 8 && camera.getWorldDirection(perchScreen).z < 0.89))
      let squirrelHop = false
      if (squirrel && sideWall) {
        squirrel.animal.visible = sideWall.visible
        squirrelHop =
          squirrel.animal.visible && squirrel.update(seconds) && inView(squirrel.animal, camera)
      }
      for (const { wall, pane } of panes) {
        pane.visible = wall.visible
        pane.material.uniforms.fade.value = (wall.material as THREE.Material).opacity
      }
      return squirrelHop || (deskHop && inView(deskBird, camera))
    }
    return { resize, update }
  }
  try {
    await Promise.all([
      loadPrint(STUDIO_PRINT, photo),
      // Start the downloads alongside the island mesh jobs, before compilation.
      options.river &&
        lakeIslands(homeUniforms.uWorldTime, homeUniforms.uBoughs, outdoor, depth).then((group) => {
          islands = group
          if (failed) disposeModel(group)
          else world.add(group)
        }),
      ...textures.map(([uniform, file]) => loadTexture(uniform, file)),
    ])
  } catch (error) {
    dispose()
    throw error
  }
  scene.add(world)
  const flock = options.river ? flights(world, homeUniforms.uWorldTime, outdoor) : null
  const pickRay = new THREE.Raycaster()
  pickRay.firstHitOnly = true
  const hop = sillBird.getObjectByName("xuanling-hop")!
  const localRay = new THREE.Ray()
  const inverse = new THREE.Matrix4()
  const breast = new THREE.Vector3(0, 67, 0)
  const crown = new THREE.Vector3(30, 129, 0)
  const tail = new THREE.Vector3(-233, 99, 0)
  function pick(camera: THREE.PerspectiveCamera, pointer?: THREE.Vector2) {
    const view = homeProjection.opening
    // The keyboard action aims through the middle of the open water.
    pickRay.setFromCamera(
      pointer ?? new THREE.Vector2(0, 1 - (2 * (view.y + 0.89 * view.height)) / height),
      camera,
    )
    pickRay.far = Infinity
    if (pointer && interior.visible && bell.hit(pickRay)) return "chime"
    if (sillBird.visible) {
      // Two soft hit areas follow the hop, without testing every feather.
      localRay.copy(pickRay.ray).applyMatrix4(inverse.copy(hop.matrixWorld).invert())
      if (
        localRay.distanceSqToSegment(breast, crown) < 70 ** 2 ||
        localRay.distanceSqToSegment(breast, tail) < 38 ** 2
      )
        return "bird"
    }
    if (pickRay.ray.direction.y >= 0) return null
    if (interior.visible && pickRay.intersectObject(roomSurface, false).length) return null
    // The river shader offsets the vertices back down from its moving
    // reflection plane. Apply the inverse offset to the picking ray.
    pickRay.ray.origin.y += lake.position.y * LAKE_SCALE
    const hit = pickRay.intersectObject(lake, false)[0]
    if (!hit) return null
    const entry = homeUniforms.uRiverEntry.value
    if (hit.point.z > entry.z + 2.6) {
      if (river && river.barHeight(hit.point.x - entry.x, hit.point.z - entry.z) > 0) return null
    } else if (islands) {
      pickRay.far = hit.distance
      if (pickRay.intersectObjects(islands.children, false).length) return null
    }
    return hit
  }
  function interact(hit: NonNullable<ReturnType<typeof pick>>, trail = false) {
    const now = homeUniforms.uWorldTime.value
    if (hit === "chime") {
      if (!bell.ring(now)) return
    } else if (hit === "bird") {
      if (now - greetedAt < 0.44) return
      greetedAt = now
    } else {
      // Fix the scale at impact so both distant and nearby rings are legible.
      const drop = splashes.pop()!
      const radius = Math.max(0.42, hit.distance * 0.063) * (trail ? 0.64 : 1)
      splashes.unshift(drop.set(hit.point.x, hit.point.z, now, radius))
    }
    invalidate()
    // A drag can add many ripples, but only its first impact gets a sound.
    if (!trail) options.onInteract?.(typeof hit === "string" ? hit : "water")
  }
  const update = (
    progress: number,
    seconds: number,
    pointer: THREE.Vector2,
    publish = true,
    camera?: THREE.PerspectiveCamera,
    unoccluded?: (point: THREE.Vector3) => boolean,
  ) => {
    if (seconds < homeUniforms.uWorldTime.value) {
      greetedAt = -Infinity
      for (const drop of splashes) drop.w = 0
    }
    homeUniforms.uWorldTime.value = seconds
    const weather = climate.update(Date.now())
    homeUniforms.uAmbientBlend.value = Math.min(1, seconds / 1.2)
    waterMaterial.uniforms.seconds.value = seconds
    const entry = homeUniforms.uRiverEntry.value
    if (camera) flock?.update(entry, camera, openingCorner)
    const landscapeBlend =
      riverReady && camera
        ? THREE.MathUtils.smootherstep(
            camera.position.z,
            entry.z - Math.min(620, (entry.z - HOME_POSITION.z) * 0.6),
            entry.z - Math.min(165, (entry.z - HOME_POSITION.z) * 0.26),
          )
        : 0
    homeUniforms.uLandscapeBlend.value = landscapeBlend
    if (riverReady && camera) river?.update(camera, seconds, landscapeBlend)
    lake.visible = true
    if (options.river && camera && progress < 0) {
      inverseView.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
      viewBounds.min.set(-1, -1, -1)
      viewBounds.max.set(1, 1, 1)
      lake.visible = viewBounds.applyMatrix4(inverseView).intersectsBox(lakeBounds)
    }
    // The photographed interior is a one-sided wall assembly, like the shipped
    // room's wall cutaways. Cull its whole rear, including bevels, when the eye
    // is outside. While crossing the aperture the frame is out of view already;
    // it never fades or swaps materials while viewed from inside the room.
    interior.visible = !camera || camera.position.z <= REAR_WINDOW_Z
    sillBird.visible = interior.visible
    const watching = camera && seconds > 0 && Math.abs(progress) < 0.18 && pointer.lengthSq() > 0
    if (watching) {
      // Convert the damped pointer to millimetres on the bird's perch.
      perchScreen.copy(sillBird.position).project(camera)
      const span =
        (sillBird.position.z - camera.position.z) /
        (camera.projectionMatrix.elements[5] * sillBird.scale.y)
      gaze.set(
        (perchScreen.x - pointer.x) * camera.aspect * span,
        (-perchScreen.y - pointer.y) * span,
      )
    }
    const sillHop =
      sillBird.visible &&
      animateSill(seconds + 0.63, watching ? gaze : undefined, seconds - greetedAt)
    const studyMoving = study?.update(seconds, camera) ?? false
    const stage =
      publish && typeof document !== "undefined"
        ? document.querySelector<HTMLElement>("[data-home-scene]")
        : null
    if (publish && camera) ink?.update(stage, roomSurface, photo, camera, unoccluded)
    if (stage) {
      const forecast = stage.querySelector("[data-home-weather]")
      if (forecast && forecast.textContent !== weather) forecast.textContent = weather
    }
    const swinging = bell.update(seconds, climate.twilight.value.y)
    const hopping =
      (swinging && interior.visible) || studyMoving || (sillHop && inView(sillBird, camera))
    return {
      width,
      height,
      hopping,
      rippling: splashes[0].w > 0 && seconds - splashes[0].z < 2.1,
      weather,
      shade: climate.weather.value.x,
      twilight: climate.twilight.value,
    }
  }
  return {
    textures: loaded,
    async mountStudy(model: THREE.Group) {
      study = await attachStudy(model)
    },
    get route() {
      return route
    },
    get riverEntry() {
      return homeUniforms.uRiverEntry.value
    },
    resize,
    update,
    pick,
    interact,
    async loadRiver(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) {
      if (!options.river || failed || riverReady) return
      const cancelled = () => failed || options.isCancelled?.() === true
      const { buildRiverWorld } = await import("./river-world")
      if (cancelled()) return
      try {
        river = await buildRiverWorld(outside, lake, homeUniforms.uBoughs, cancelled)
        if (cancelled()) return river.dispose()
        river.place(homeUniforms.uRiverEntry.value)
        await river.prepare(renderer, camera)
        if (cancelled()) return river.dispose()
        // Attach the corridor and its shader atomically after staging succeeds.
        riverReady = true
        resize(width, height)
        river.activate()
        invalidate()
      } catch (error) {
        riverReady = false
        river?.dispose()
        river = undefined
        throw error
      }
    },
    get river() {
      return riverReady ? river?.metadata : undefined
    },
    get riverReveal() {
      return homeUniforms.uLandscapeBlend.value
    },
    lowerDetail: () => river?.lowerDetail(),
    dispose,
  }
}
