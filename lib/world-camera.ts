import * as THREE from "three"
import { homeWindowProjection } from "./home-scene"

// Keep the room and wide desktop camera in their original coordinates.
export const DESK_POSITION = new THREE.Vector3(-0.62, 1.9, 2.72)
export const DESK_TARGET = new THREE.Vector3(0.08, 1.06, -0.5)
// A standing eye, far enough from the wall to give the real opening a low sill.
export const HOME_POSITION = new THREE.Vector3(0, 1.68, -0.08)
export const HOME_TARGET = new THREE.Vector3(0, HOME_POSITION.y, 2.4)
// Join the actual side-wall ends (z=1.85), inside the existing floor footprint.
export const REAR_WINDOW_Z = 1.85
export const HOME_FOV = 47
// Include the corners of the 10 km horizon even when turning across the valley.
export const OUTDOOR_FAR = 14000
// Scale about the home eye, so the original window composition is preserved.
export const LAKE_SCALE = 16
export const LAKE_LEVEL = HOME_POSITION.y * (1 - LAKE_SCALE)

const horizonSlope = Math.tan(THREE.MathUtils.degToRad(48))
function horizonFovFor(aspect: number) {
  return Math.min(HOME_FOV, THREE.MathUtils.radToDeg(2 * Math.atan(horizonSlope / aspect)))
}

export function mountainEntry(width: number, height: number) {
  const aspect = width / height
  const reference = new THREE.PerspectiveCamera(horizonFovFor(aspect), aspect, 0.05, 700)
  reference.position.copy(HOME_POSITION)
  reference.lookAt(HOME_TARGET)
  reference.updateMatrixWorld()
  const lake = homeWindowProjection(width, height).lake
  const bank = (548 + ((545 - 548) * (836 - 802)) / (1118 - 802)) / 877
  const ray = new THREE.Vector3(
    (2 * (lake.x + lake.width * 0.5)) / width - 1,
    1 - (2 * (lake.y + lake.height * bank)) / height,
    0.5,
  )
    .unproject(reference)
    .sub(HOME_POSITION)
  return HOME_POSITION.clone()
    .addScaledVector(ray, -HOME_POSITION.y / ray.y)
    .sub(HOME_POSITION)
    .multiplyScalar(LAKE_SCALE)
    .add(HOME_POSITION)
    .setY(LAKE_LEVEL)
}

const roomPoints = [
  HOME_POSITION,
  // Arc away from the side glazing so both wall returns meet the floor in view.
  new THREE.Vector3(0.21, 1.66, -0.26),
  new THREE.Vector3(0.79, 1.65, -0.31),
  new THREE.Vector3(0.68, 1.73, 0.6),
  new THREE.Vector3(-0.12, 1.86, 1.7),
  DESK_POSITION,
]
const riverPoints = [
  new THREE.Vector3(0, 2, 22),
  new THREE.Vector3(-3, 2.2, 48),
  new THREE.Vector3(-18, 2.5, 100),
  new THREE.Vector3(-48, 2.8, 185),
  new THREE.Vector3(-110, 3.5, 310),
  new THREE.Vector3(-157, 5, 440),
  new THREE.Vector3(-194, 4.5, 570),
  new THREE.Vector3(-185, 5.2, 700),
  new THREE.Vector3(-148, 4.1, 836),
  // Rise clear of the last trees to see the distributaries, then descend
  // to flower height on the quieter channel.
  new THREE.Vector3(-119, 22, 912),
  new THREE.Vector3(-102, 18, 954),
  new THREE.Vector3(-83, 4.1, 989),
  new THREE.Vector3(-76, 2.55, 1000),
]
const roomCurve = new THREE.CatmullRomCurve3(roomPoints, false, "centripetal")
export function lakeRoute(entry: THREE.Vector3) {
  const points = [
    HOME_POSITION,
    // Descend towards the two small islets, skim the channel between
    // the wooded points, then rise just enough to see over the last one.
    new THREE.Vector3(0, LAKE_LEVEL + 21, entry.z * 0.096),
    new THREE.Vector3(0, LAKE_LEVEL + 6, entry.z * 0.246),
    new THREE.Vector3(0, LAKE_LEVEL + 3.3, entry.z * 0.38),
    new THREE.Vector3(0, LAKE_LEVEL + 13, entry.z * 0.542),
    new THREE.Vector3(0, LAKE_LEVEL + 5.5, entry.z * 0.75),
    new THREE.Vector3(entry.x, LAKE_LEVEL + 3.5, entry.z - 40),
    ...riverPoints.map(
      (point) =>
        new THREE.Vector3(
          point.x + entry.x,
          LAKE_LEVEL + point.y + 0.006 * Math.max(0, point.z - 2.6),
          point.z + entry.z,
        ),
    ),
  ]
  const curve = new THREE.CatmullRomCurve3(points, false, "centripetal")
  // Sample each spline knot exactly. Unequal neighbouring segments otherwise
  // create a speed impulse when interpolating the arc-length lookup table.
  curve.arcLengthDivisions = (points.length - 1) * 512
  // The photographed shore can be 350–2100 metres away depending on aspect.
  // Use a shared speed at the join, then brake smoothly into the last bend.
  const shore = (entry.z - HOME_POSITION.z) / curve.getLength()
  const speed = Math.min(1.45, 3.5 * shore, 4 * (1 - shore))
  const distanceAt = (t: number) => {
    const crossing = 0.56
    if (t < crossing) {
      const u = t / crossing
      return u ** 3 * ((4 - 3 * u) * shore + (u - 1) * speed * crossing)
    }
    const u = (t - crossing) / (1 - crossing)
    return (
      shore +
      (1 - shore) * u * u * (3 - 2 * u) +
      (1 - crossing) * u * (1 - u) * (speed * (1 - u) - 0.12 * u)
    )
  }
  return Object.assign(curve, { distanceAt })
}
const lakeCurve = lakeRoute(mountainEntry(1440, 900))
const matrix = new THREE.Matrix4(),
  up = new THREE.Vector3(0, 1, 0)
function orientation(position: THREE.Vector3, target: THREE.Vector3, out = new THREE.Quaternion()) {
  return out.setFromRotationMatrix(matrix.lookAt(position, target, up))
}
const homeDirection = orientation(HOME_POSITION, HOME_TARGET)
const deskAngles = new THREE.Euler().setFromQuaternion(
  orientation(DESK_POSITION, DESK_TARGET),
  "YXZ",
)
const portraitDirection = orientation(new THREE.Vector3(-0.75, 2.3, 4.8), DESK_TARGET)
const phoneDirection = orientation(
  new THREE.Vector3(-0.75, 2.3, 4.8),
  new THREE.Vector3(0.25, 1.5, -0.5),
)
const riverOrientation = new THREE.Quaternion()
const riverDirection = new THREE.Vector3(),
  riverTarget = new THREE.Vector3()
const ease = (value: number) => {
  const t = THREE.MathUtils.clamp(value, 0, 1)
  return t * t * t * (t * (t * 6 - 15) + 10)
}

// Back away from the actual rear glazing, turn inside the original room, then
// back through that same opening to the unchanged project camera.
export function directWorldCamera(
  camera: THREE.PerspectiveCamera,
  progress: number,
  outdoorRoute = lakeCurve,
) {
  const room = progress < 0,
    t = Math.min(1, Math.max(0, Math.abs(progress))),
    phone = camera.aspect < 0.65
  const portrait = room && camera.aspect < 1 ? THREE.MathUtils.smoothstep(t, 0.8, 1) : 0
  const horizonFov = horizonFovFor(camera.aspect)
  const fov = room
    ? THREE.MathUtils.lerp(horizonFov, HOME_FOV, ease(t / 0.2)) + (phone ? 15 * portrait : 0)
    : horizonFov
  const far = progress <= -1 ? 35 : OUTDOOR_FAR
  if (camera.fov !== fov || camera.far !== far) {
    camera.fov = fov
    camera.far = far
    camera.updateProjectionMatrix()
  }
  if (!room) {
    const distance = outdoorRoute.distanceAt(t)
    outdoorRoute.getPointAt(distance, camera.position)
    outdoorRoute.getTangentAt(distance, riverDirection)
    const bend = THREE.MathUtils.smoothstep(t, 0.91, 1)
    const halfView = Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * camera.aspect)
    const turnLimit = Math.max(0.03, THREE.MathUtils.degToRad(53) - halfView)
    const yaw = THREE.MathUtils.clamp(
      THREE.MathUtils.lerp(Math.atan2(riverDirection.x, riverDirection.z), 0.22, bend),
      -turnLimit,
      turnLimit,
    )
    const overlook =
      THREE.MathUtils.smoothstep(camera.position.y - LAKE_LEVEL, 9, 28) *
      THREE.MathUtils.smoothstep(t, 0.73, 0.85)
    // Look down over the first skerries, follow the narrow water between
    // them and lift the sightline to the river mouth. No lateral camera jump.
    const lake =
      THREE.MathUtils.smoothstep(t, 0.07, 0.21) * (1 - THREE.MathUtils.smoothstep(t, 0.37, 0.53))
    const bearing = THREE.MathUtils.clamp(
      yaw + lake * 0.165 * Math.sin(t * 27 + 3.78),
      -turnLimit,
      turnLimit,
    )
    const dip = lake * THREE.MathUtils.smoothstep(camera.position.y - LAKE_LEVEL, 4, 19)
    riverTarget
      .set(
        Math.sin(bearing) * 40,
        -1.75 - 1.9 * bend - 6.2 * overlook - 6.45 * dip,
        Math.cos(bearing) * 40,
      )
      .add(camera.position)
    camera.quaternion.slerpQuaternions(
      homeDirection,
      orientation(camera.position, riverTarget, riverOrientation),
      THREE.MathUtils.smoothstep(t, 0, 0.08),
    )
    return
  }
  // Turn past the lit side window. Keep the verticals upright and settle on the desk.
  roomCurve.getPoint(t, camera.position)
  const turn = THREE.MathUtils.smoothstep(t, 0.08, 0.99)
  camera.rotation.set(
    deskAngles.x *
      (0.54 * THREE.MathUtils.smoothstep(t, 0.1, 0.41) +
        0.46 * THREE.MathUtils.smoothstep(t, 0.68, 0.98)),
    THREE.MathUtils.lerp(Math.PI, deskAngles.y, turn),
    0,
    "YXZ",
  )
  if (camera.aspect < 1) {
    camera.position.x -= 0.13 * portrait
    camera.position.y += 0.4 * portrait
    // Include the side cabinet and left paper area in a phone's narrow frame.
    camera.position.z += 2.08 * portrait
    camera.quaternion.slerp(phone ? phoneDirection : portraitDirection, portrait)
  }
}
