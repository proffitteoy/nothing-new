import * as THREE from "three"

// Keep the room and wide desktop camera in their original coordinates.
export const DESK_POSITION = new THREE.Vector3(-0.62, 1.9, 2.72)
export const DESK_TARGET = new THREE.Vector3(0.08, 1.06, -0.5)
export const HOME_POSITION = new THREE.Vector3(0, 1.92, 0.5)
export const HOME_TARGET = new THREE.Vector3(0, 1.92, 2.4)
// Join the actual side-wall ends (z=1.85), inside the existing floor footprint.
export const REAR_WINDOW_Z = 1.85
export const HOME_FOV = 47

const roomPoints = [
  HOME_POSITION,
  new THREE.Vector3(0, 1.92, 0.2),
  new THREE.Vector3(0, 1.92, 0),
  new THREE.Vector3(0, 1.9, 0.6),
  new THREE.Vector3(-0.3, 1.9, 1.7),
  DESK_POSITION,
]
const lakePoints = [
  HOME_POSITION,
  new THREE.Vector3(0, 1.8, 2.5),
  new THREE.Vector3(0, 1.85, 3),
  new THREE.Vector3(0.2, 1.4, 5.5),
  new THREE.Vector3(0.4, 1.8, 11),
  new THREE.Vector3(0, 2, 22),
  new THREE.Vector3(-3, 2.2, 48),
  new THREE.Vector3(-18, 2.5, 100),
  new THREE.Vector3(-48, 2.8, 185),
  new THREE.Vector3(-110, 3.5, 310),
  new THREE.Vector3(-157, 5, 440),
  new THREE.Vector3(-194, 7, 570),
  new THREE.Vector3(-185, 8, 700),
  new THREE.Vector3(-145, 10, 840),
  new THREE.Vector3(-82, 11, 1000),
]
const roomCurve = new THREE.CatmullRomCurve3(roomPoints, false, "centripetal")
const lakeCurve = new THREE.CatmullRomCurve3(lakePoints, false, "centripetal")
lakeCurve.arcLengthDivisions = 4096
const matrix = new THREE.Matrix4(),
  up = new THREE.Vector3(0, 1, 0)
const orientation = (position: THREE.Vector3, target: THREE.Vector3) =>
  new THREE.Quaternion().setFromRotationMatrix(matrix.lookAt(position, target, up))
const homeDirection = orientation(HOME_POSITION, HOME_TARGET)
const deskDirection = orientation(DESK_POSITION, DESK_TARGET)
const portraitDirection = orientation(new THREE.Vector3(-0.75, 2.3, 4.8), DESK_TARGET)
const phoneDirection = orientation(
  new THREE.Vector3(-0.75, 2.3, 4.8),
  new THREE.Vector3(0.25, 1.5, -0.5),
)
const riverDirection = new THREE.Vector3(),
  riverTarget = new THREE.Vector3()
const ease = (value: number) => {
  const t = THREE.MathUtils.clamp(value, 0, 1)
  return t * t * t * (t * (t * 6 - 15) + 10)
}

// Back away from the actual rear glazing, turn inside the original room, then
// back through that same opening to the unchanged project camera.
export function directWorldCamera(camera: THREE.PerspectiveCamera, progress: number) {
  const room = progress < 0,
    t = Math.min(1, Math.max(0, Math.abs(progress))),
    phone = camera.aspect < 0.65
  const horizonFov = Math.min(
    HOME_FOV,
    THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(48)) / camera.aspect)),
  )
  const fov = room
    ? THREE.MathUtils.lerp(horizonFov, HOME_FOV, ease(t / 0.2)) +
      (phone ? 15 * THREE.MathUtils.smoothstep(t, 0.8, 1) : 0)
    : horizonFov
  const far = progress === -1 ? 35 : 6500
  if (camera.fov !== fov || camera.far !== far) {
    camera.fov = fov
    camera.far = far
    camera.updateProjectionMatrix()
  }
  const curve = room ? roomCurve : lakeCurve
  if (room) curve.getPoint(t, camera.position)
  else curve.getPointAt(t * t, camera.position)
  if (!room) {
    camera.position.y += 0.006 * Math.max(0, camera.position.z - 2.6)
    curve.getTangentAt(t * t, riverDirection)
    const halfView = Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * camera.aspect)
    const turnLimit = Math.max(0.03, THREE.MathUtils.degToRad(53) - halfView)
    const yaw = THREE.MathUtils.clamp(
      Math.atan2(riverDirection.x, riverDirection.z),
      -turnLimit,
      turnLimit,
    )
    riverTarget
      .copy(camera.position)
      .add(new THREE.Vector3(Math.sin(yaw) * 40, -1.75, Math.cos(yaw) * 40))
    camera.quaternion.slerpQuaternions(
      homeDirection,
      orientation(camera.position, riverTarget),
      THREE.MathUtils.smoothstep(t, 0, 0.08),
    )
    return
  }
  // One turn with continuous angular velocity/acceleration, rather than five
  // independently eased turns which stop at every spline control point.
  camera.quaternion.slerpQuaternions(homeDirection, deskDirection, ease((t - 0.28) / 0.62))
  if (room && camera.aspect < 1) {
    const portrait = THREE.MathUtils.smoothstep(t, 0.8, 1)
    camera.position.x -= 0.13 * portrait
    camera.position.y += 0.4 * portrait
    // Include the side cabinet and left paper area in a phone's narrow frame.
    camera.position.z += 2.08 * portrait
    camera.quaternion.slerp(phone ? phoneDirection : portraitDirection, portrait)
  }
}
