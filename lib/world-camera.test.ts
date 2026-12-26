import test from "node:test"
import assert from "node:assert/strict"
import * as THREE from "three"
import {
  directWorldCamera,
  HOME_POSITION,
  HOME_TARGET,
  DESK_POSITION,
  DESK_TARGET,
  REAR_WINDOW_Z,
  HOME_FOV,
  LAKE_LEVEL,
  LAKE_SCALE,
  mountainEntry,
  lakeRoute,
} from "./world-camera"
import { dampWorldProgress, homeWindowProjection } from "./home-scene"

test("overscrolling the room keeps the endpoint projection", () => {
  const camera = new THREE.PerspectiveCamera(47, 1.6)
  directWorldCamera(camera, -1)
  const endpoint = camera.projectionMatrix.clone()
  directWorldCamera(camera, -1.01)
  assert.ok(camera.projectionMatrix.equals(endpoint))
})

test("camera endpoints match the home window and original project camera exactly", () => {
  const camera = new THREE.PerspectiveCamera(47, 1.6, 0.05, 700)
  for (const [progress, position, target] of [
    [0, HOME_POSITION, HOME_TARGET],
    [-1, DESK_POSITION, DESK_TARGET],
  ] as const) {
    directWorldCamera(camera, progress)
    const expected = camera.clone()
    expected.position.copy(position)
    expected.lookAt(target)
    assert.ok(camera.position.distanceTo(position) < 1e-10)
    assert.ok(camera.quaternion.angleTo(expected.quaternion) < 1e-7)
    assert.equal(camera.fov, progress === 0 ? HOME_FOV : 47)
  }
  directWorldCamera(camera, 1)
  assert.ok(Math.abs(camera.position.y - LAKE_LEVEL - 8.5344) < 1e-8)
  assert.ok(Math.abs(camera.position.x + 76) < 1e-8)
  assert.ok(Math.abs(camera.position.z - mountainEntry(1440, 900).z - 1000) < 1e-9)
  assert.ok(camera.far > 10000)
})

test("both camera branches are continuous and exactly reversible", () => {
  const camera = new THREE.PerspectiveCamera()
  const outdoorStepLimit = lakeRoute(mountainEntry(1440, 900)).getLength() / 900
  for (const sign of [-1, 1]) {
    let previous: THREE.PerspectiveCamera | null = null
    const poses: { p: number; position: THREE.Vector3; quaternion: THREE.Quaternion }[] = []
    for (let i = 0; i <= 2000; i++) {
      const p = (sign * i) / 2000
      directWorldCamera(camera, p)
      if (previous) {
        assert.ok(
          camera.position.distanceTo(previous.position) < (sign < 0 ? 0.2 : outdoorStepLimit),
        )
        assert.ok(camera.quaternion.angleTo(previous.quaternion) < 0.035)
      }
      poses.push({ p, position: camera.position.clone(), quaternion: camera.quaternion.clone() })
      previous = camera.clone()
    }
    for (const pose of poses.reverse()) {
      directWorldCamera(camera, pose.p)
      assert.ok(camera.position.equals(pose.position))
      assert.ok(camera.quaternion.equals(pose.quaternion))
    }
  }
  directWorldCamera(camera, -1e-9)
  const junction = camera.clone()
  directWorldCamera(camera, 1e-9)
  assert.ok(camera.position.distanceTo(junction.position) < 1e-6)
  assert.ok(camera.quaternion.angleTo(junction.quaternion) < 1e-7)
})

test("the lake route drops between the headlands and climbs over the last islet", () => {
  const camera = new THREE.PerspectiveCamera(47, 1.6)
  const height = (p: number) => {
    directWorldCamera(camera, p)
    return camera.position.y - LAKE_LEVEL
  }
  assert.ok(height(0.16) > 20)
  assert.ok(height(0.34) < 5)
  assert.ok(height(0.4) > 10)
})

test("the last bend overlooks the plain before descending to the irises", () => {
  for (const [w, h] of [
    [1440, 900],
    [2560, 1080],
    [700, 800],
  ]) {
    const entry = mountainEntry(w, h)
    const route = lakeRoute(entry)
    const camera = new THREE.PerspectiveCamera(HOME_FOV, w / h)
    directWorldCamera(camera, 0.915, route)
    const local = camera.position.clone().sub(entry)
    assert.ok(local.y - 0.006 * (local.z - 2.6) > 15)
    assert.ok(camera.getWorldDirection(new THREE.Vector3()).y < -0.13)
    camera.updateMatrixWorld()
    for (const x of [-100, -40]) {
      const point = new THREE.Vector3(x, 6, 1016).add(entry).project(camera)
      assert.ok(Math.abs(point.x) < 1 && Math.abs(point.y) < 1)
    }
  }
})

test("equal scroll steps do not lurch when the outdoor camera crosses a curve control point", () => {
  const camera = new THREE.PerspectiveCamera(47, 1.6)
  const previousPosition = HOME_POSITION.clone()
  let previousDistance = 0
  for (let i = 1; i <= 2000; i++) {
    directWorldCamera(camera, i / 2000)
    const distance = camera.position.distanceTo(previousPosition)
    if (i > 40) {
      assert.ok(distance / previousDistance < 1.1, `sudden acceleration at ${i / 2000}`)
      assert.ok(previousDistance / distance < 1.1, `sudden deceleration at ${i / 2000}`)
    }
    previousPosition.copy(camera.position)
    previousDistance = distance
  }
})

test("wide scenic views stay inside the photographic horizon and return to the project FOV", () => {
  const camera = new THREE.PerspectiveCamera(47, 3440 / 1440)
  for (let i = 0; i <= 1000; i++) {
    directWorldCamera(camera, i / 1000)
    const forward = camera.getWorldDirection(new THREE.Vector3())
    const halfView = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect)
    assert.ok(
      Math.abs(Math.atan2(forward.x, forward.z)) + halfView < THREE.MathUtils.degToRad(53.1),
    )
    assert.ok(camera.position.y >= LAKE_LEVEL + 1.3)
  }
  directWorldCamera(camera, 0)
  const homeFov = camera.fov
  directWorldCamera(camera, -1e-9)
  assert.ok(Math.abs(camera.fov - homeFov) < 1e-8)
  directWorldCamera(camera, -1)
  assert.equal(camera.fov, HOME_FOV)
  assert.equal(camera.far, 35)
})

test("backtrack leaves the rear window and turns towards the same room's desk", () => {
  const camera = new THREE.PerspectiveCamera()
  const windowDirection = HOME_TARGET.clone().sub(HOME_POSITION).normalize()
  directWorldCamera(camera, -0.2)
  assert.ok(camera.position.z < HOME_POSITION.z, "first move is backwards from the glazing")
  for (let i = 0; i <= 10000; i++) {
    const t = i / 10000
    directWorldCamera(camera, -t)
    assert.ok(camera.position.y >= 1.57 && camera.position.y <= 1.93, "no rise or roof view")
    assert.ok(Math.abs(camera.position.x) < 2.0, "no exterior orbit")
    assert.ok(camera.position.z > -1.6 && camera.position.z <= DESK_POSITION.z + 1e-8)
    if (t <= 0.23)
      assert.ok(
        camera.getWorldDirection(new THREE.Vector3()).z > 0.95,
        "keep looking at the rear window until the turn",
      )
    if (t === 0.5)
      assert.ok(
        camera.getWorldDirection(new THREE.Vector3()).x < -0.95,
        "turn through the side window",
      )
    assert.ok(
      Math.abs(new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion).y) < 1e-6,
      "level horizon",
    )
  }
  assert.ok(camera.getWorldDirection(new THREE.Vector3()).dot(windowDirection) < -0.9)
  assert.ok(
    camera.position.z > REAR_WINDOW_Z,
    "original project camera is just outside the rear opening",
  )
  assert.ok(camera.position.distanceTo(new THREE.Vector3(-0.62, 1.9, 2.72)) < 1e-10)
})

test("the room turn keeps moving smoothly through the old rotation segment boundaries", () => {
  const camera = new THREE.PerspectiveCamera()
  const step = 0.0001
  for (const t of [0.4, 0.6, 0.8]) {
    directWorldCamera(camera, -t + step)
    const before = camera.quaternion.clone()
    directWorldCamera(camera, -t)
    const at = camera.quaternion.clone()
    directWorldCamera(camera, -t - step)
    const leftSpeed = before.angleTo(at) / step
    const rightSpeed = at.angleTo(camera.quaternion) / step
    assert.ok(leftSpeed > 1 && rightSpeed > 1, `turn must not stop at ${t}`)
    assert.ok(Math.abs(leftSpeed - rightSpeed) < 0.02, `continuous angular velocity at ${t}`)
  }
})

test("a fast scroll frames both corners from the skirting to the window tops", () => {
  for (const aspect of [21 / 9, 16 / 10, 4 / 3, 0.875]) {
    const camera = new THREE.PerspectiveCamera(HOME_FOV, aspect)
    for (const [progress, z] of [
      [-0.38, REAR_WINDOW_Z],
      [-0.66, -1.59],
    ]) {
      directWorldCamera(camera, progress)
      camera.updateMatrixWorld()
      for (const y of [0, 2.56]) {
        const p = new THREE.Vector3(-2.16, y, z).project(camera)
        assert.ok(Math.abs(p.x) < 0.25 && Math.abs(p.y) < 1 && p.z < 1)
      }
    }
  }
  for (const [start, end] of [
    [0, -1],
    [-1, 0],
  ]) {
    let progress = start
    const frames = [0, 0]
    for (let i = 0; i < 180 && progress !== end; i++) {
      progress = dampWorldProgress(progress, end, 1 / 60)
      if (Math.abs(progress + 0.38) < 0.07) frames[0]++
      if (Math.abs(progress + 0.66) < 0.07) frames[1]++
    }
    assert.equal(progress, end)
    assert.ok(
      frames.every((n) => n >= 10),
      "do not skip the turn on a large wheel delta",
    )
  }
})

test("project endpoint preserves the original model-space desktop composition", () => {
  for (const aspect of [1.6, 0.875]) {
    const original = new THREE.PerspectiveCamera(47, aspect, 0.05, 35)
    original.position.set(
      aspect < 1 ? -0.75 : -0.62,
      aspect < 1 ? 2.3 : 1.9,
      aspect < 1 ? 4.8 : 2.72,
    )
    original.lookAt(0.08, 1.06, -0.5)
    original.updateMatrixWorld()
    const actual = original.clone()
    directWorldCamera(actual, -1)
    actual.updateMatrixWorld()
    for (const point of [
      new THREE.Vector3(0, 0.74, -0.5),
      new THREE.Vector3(-1, 1, -1),
      new THREE.Vector3(1, 1.5, -0.3),
    ]) {
      const expected = point.clone().project(original)
      const projected = point.clone().project(actual)
      assert.ok(expected.distanceTo(projected) < 1e-10)
    }
  }
})

test("damping is refresh-rate independent and reverses smoothly mid-flight", () => {
  const samples = [60, 90, 120, 144].map((hz) => {
    let current = 0
    for (let i = 0; i < hz / 2; i++) current = dampWorldProgress(current, 1, 1 / hz)
    return current
  })
  for (const value of samples) assert.ok(Math.abs(value - samples[0]) < 1e-12)
  const next = dampWorldProgress(0.4, -1, 1 / 60)
  assert.ok(next < 0.4 && next > -1)
  assert.equal(dampWorldProgress(0.4, -1, 0), 0.4)
})

test("the outdoor route reaches the photographed shoreline before following the river at every layout", () => {
  for (const [width, height] of [
    [1430, 900],
    [3099, 1707],
    [2560, 1080],
    [1024, 768],
  ]) {
    const entry = mountainEntry(width, height)
    const sourceEye = HOME_POSITION.clone().add(
      entry.clone().sub(HOME_POSITION).divideScalar(LAKE_SCALE),
    )
    assert.ok(Math.abs(sourceEye.y) < 1e-10)
    const route = lakeRoute(entry)
    const camera = new THREE.PerspectiveCamera(HOME_FOV, width / height)
    directWorldCamera(camera, 0, route)
    camera.updateMatrixWorld()
    const projected = sourceEye.clone().project(camera)
    const lake = homeWindowProjection(width, height).lake
    assert.ok(Math.abs(projected.x - ((2 * (lake.x + 0.5 * lake.width)) / width - 1)) < 1e-9)
    assert.ok(
      Math.abs(
        projected.y - (1 - (2 * (lake.y + (547.6772151898734 / 877) * lake.height)) / height),
      ) < 1e-9,
    )
    assert.equal(entry.y, LAKE_LEVEL)
    assert.ok(entry.z > 300)
    let reached = false
    for (let i = 0; i <= 2000; i++) {
      directWorldCamera(camera, i / 2000, route)
      const local = camera.position.clone().sub(entry)
      if (local.z < -160) {
        assert.ok(
          Math.abs(camera.position.x) < 1e-8,
          "cross the original lake towards its actual far shore",
        )
        assert.ok(camera.position.y > LAKE_LEVEL + 2)
      }
      if (local.z >= 0) reached = true
      // The lake segment is horizontal and the river rises .006 m per metre.
      assert.ok(local.y - 0.006 * Math.max(0, local.z - 2.6) > 1.3)
    }
    assert.ok(reached)
    assert.ok(Math.abs(camera.position.z - entry.z - 1000) < 1e-9)
  }
})
