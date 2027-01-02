import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import sharp from "sharp"
import * as THREE from "three"
import { Reflector } from "three/addons/objects/Reflector.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { buildCabinWorld, clearRearWindow, floorOcclusion } from "./cabin-world"
import { cabinAmbience, cabinMix } from "./cabin-audio"
import {
  cabinDay,
  cabinWeather,
  weatherForDay,
  weatherNames,
  weatherTransitions,
} from "./cabin-weather"
import { directWorldCamera, HOME_POSITION, LAKE_LEVEL } from "./world-camera"
import { homeWindowProjection, LAKE_LOADING_LIMIT } from "./home-scene"
import { flights, konataFigurine, perchMotion, redSquirrel, xuanling } from "./cabin-wildlife"
import { MAX_SPLASHES } from "./lake-islands"
import { cabinTerrace } from "./valley"
import { sampleSpectralFamily, spectralParameterAt } from "./spectral-field"
import { decodeProjectRoom } from "../scripts/project-room-test-utils"

test("the forecast changes at local midnight and favours short showers over long wet spells", () => {
  assert.deepEqual(weatherNames, ["晴", "小雨", "中雨", "大雨", "雪"])
  for (const row of weatherTransitions) {
    assert.equal(row.length, weatherNames.length)
    assert.ok(row.every((value) => value >= 0))
    assert.equal(
      row.reduce((a, b) => a + b, 0),
      100,
    )
  }
  let distribution = [1, 0, 0, 0, 0]
  for (let n = 0; n < 100; n++)
    distribution = distribution.map((_, to) =>
      distribution.reduce((sum, p, from) => sum + (p * weatherTransitions[from][to]) / 100, 0),
    )
  const wet = 1 - distribution[0]
  const starts = distribution[0] * (1 - weatherTransitions[0][0] / 100)
  assert.ok(wet > 0.28 && wet < 0.29)
  assert.ok(starts * 365 > 52 && starts * 365 < 53)
  assert.ok(wet / starts < 2)
  assert.ok(distribution.every((p) => p > 0))
  const midnight = Date.parse("2026-12-10T00:00:00")
  assert.equal(cabinDay(midnight - 1) + 1, cabinDay(midnight))
  assert.equal(cabinDay(midnight + 86_399_999), cabinDay(midnight))
  const clock = { value: 1 }
  const climate = cabinWeather(clock)
  let density = 0
  for (const [i, day] of [0, 6, 8, 41, 65].entries()) {
    const now = new Date(2000, 0, 1 + day, 12).getTime()
    assert.equal(cabinDay(now), day)
    assert.equal(weatherForDay(cabinDay(now)), i)
    climate.update(now)
    clock.value += 7
    assert.equal(climate.update(now + 3000), weatherNames[i])
    assert.equal(climate.precipitation.visible, i !== 0)
    if (i > 0 && i <= 3) {
      assert.ok(climate.weather.value.y > density)
      density = climate.weather.value.y
    }
  }
  // The animation clock can be parked during the midnight change.
  const wetMidnight = new Date(2000, 0, 7).getTime()
  climate.update(wetMidnight - 1)
  assert.equal(climate.weather.value.y, 0)
  climate.update(wetMidnight + 3000)
  assert.equal(climate.weather.value.y, 0.23 / 2)
  climate.update(wetMidnight + 60000)
  assert.equal(climate.weather.value.y, 0.23)
  clock.value = 0
  climate.update(new Date(2000, 0, 66).getTime())
  assert.equal(climate.precipitation.visible, false)
  climate.precipitation.material.dispose()
  climate.precipitation.geometry.dispose()
})

test("light and ambience follow local time, even with motion disabled", () => {
  const climate = cabinWeather({ value: 0 })
  const at = (time: string) => Date.parse("2026-07-01T" + time + ":00")
  const sample = (time: string) => {
    climate.update(at(time))
    return climate.twilight.value.clone()
  }
  assert.deepEqual(sample("12:30").toArray(), [0, 0, 1])
  assert.deepEqual(sample("00:30").toArray(), [0, 1, 1])
  assert.equal(sample("18:00").x, 20 / 27)
  assert.equal(sample("06:00").y, 0.5)
  assert.equal(sample("19:00").y, 0.5)
  assert.ok(sample("09:00").z < sample("12:00").z)
  assert.ok(sample("21:00").z < sample("23:00").z)
  assert.ok(Math.abs(sample("23:59").z - sample("00:00").z) < 0.001)
  assert.equal(cabinAmbience("晴", at("18:59")), "leaves")
  assert.equal(cabinAmbience("晴", at("19:00")), "night")
  assert.equal(cabinAmbience("晴", at("04:59")), "night")
  assert.equal(cabinAmbience("晴", at("05:00")), "leaves")
  assert.equal(cabinAmbience("晴", Date.parse("2026-12-24T20:30:00")), "leaves")
  assert.equal(cabinAmbience("小雨", at("23:00")), "drizzle")
  assert.equal(cabinAmbience("中雨", at("23:00")), "rain")
  assert.equal(cabinAmbience("大雨", at("12:00")), "rain")
  assert.equal(cabinAmbience("雪", at("23:00")), "snow")
  climate.precipitation.material.dispose()
  climate.precipitation.geometry.dispose()
})

test("the desk muffles the outdoors and the river rises without a dip in power", () => {
  const desk = cabinMix(-1)
  assert.equal(desk.distance, 0.54)
  assert.ok(Math.abs(desk.cutoff - 3250) < 1)
  assert.equal(cabinMix(0.48).brook, 0)
  assert.ok(cabinMix(1).outside > 0)
  assert.ok(cabinMix(1).brook > 0.95)
  let last = desk
  for (let step = -99; step <= 100; step++) {
    const mix = cabinMix(step / 100)
    assert.ok(mix.distance >= last.distance && mix.cutoff >= last.cutoff)
    assert.ok(mix.brook >= last.brook && mix.outside <= last.outside)
    assert.ok(Math.abs(mix.outside ** 2 + mix.brook ** 2 - 1) < 1e-12)
    last = mix
  }
})

test("the six spectral modes transport velocity and acceleration with the flight path", () => {
  const dt = 0.0001
  for (const i of [0, 18, 43, 101]) {
    const sample = (t: number) => sampleSpectralFamily(spectralParameterAt(i), t)
    for (const t of [0, 0.81, 23, 121.23]) {
      const a = sample(t - dt),
        b = sample(t),
        c = sample(t + dt)
      assert.ok(Math.abs((c.x - a.x) / (2 * dt) - b.dx) < 1e-6)
      assert.ok(Math.abs((c.y - a.y) / (2 * dt) - b.dy) < 1e-6)
      assert.ok(Math.abs((c.dx - a.dx) / (2 * dt) - b.ddx) < 2e-6)
      assert.ok(Math.abs((c.dy - a.dy) / (2 * dt) - b.ddy) < 2e-6)
    }
  }
})

test("monarchs settle at night and resume the same path in daylight", () => {
  const world = new THREE.Group()
  const clock = { value: 0 }
  const climate = cabinWeather(clock)
  const paths = flights(world, clock, { uWeather: climate.weather, uTwilight: climate.twilight })
  const camera = new THREE.PerspectiveCamera()
  const butterflies = world.getObjectByName("monarch-butterflies") as THREE.InstancedMesh
  for (const hour of [12, 22, 12]) {
    climate.update(new Date(2000, 0, 1, hour).getTime())
    paths.update(new THREE.Vector3(0, LAKE_LEVEL, 1200), camera, new THREE.Vector3(1, 1.2, 2.03))
    assert.equal(butterflies.visible, hour === 12)
  }
  paths.dispose()
  climate.precipitation.material.dispose()
  climate.precipitation.geometry.dispose()
})

test("flight headings follow the path tangent at the window and in the floodplain", () => {
  const world = new THREE.Group()
  const clock = { value: 0 }
  const paths = flights(world, clock)
  const camera = new THREE.PerspectiveCamera()
  const corner = new THREE.Vector3(1, 1.2, 2.03)
  const entry = new THREE.Vector3(0, LAKE_LEVEL, 1200)
  for (const z of [0, entry.z + 1000]) {
    camera.position.z = z
    for (const name of ["lake-gulls", "barn-swallows", "monarch-butterflies"]) {
      const group = world.getObjectByName(name) as THREE.InstancedMesh
      const sample = (t: number) => {
        clock.value = t
        paths.update(entry, camera, corner)
        assert.ok(group.count > 0 && group.count <= group.instanceMatrix.count)
        const pose = new THREE.Matrix4()
        group.getMatrixAt(0, pose)
        return pose
      }
      for (const t of [0.6, 3.91, 5.68, 8.1, 14, 15.8, 25.3, 40.1]) {
        const pose = sample(t)
        const front = new THREE.Vector3().setFromMatrixColumn(pose, 2).normalize()
        const heading = new THREE.Vector3()
          .setFromMatrixPosition(sample(t + 0.01))
          .sub(new THREE.Vector3().setFromMatrixPosition(sample(t - 0.01)))
          .normalize()
        assert.ok(front.dot(heading) > 0.998, name)
        assert.deepEqual(sample(t), pose)
      }
    }
  }
  paths.dispose()
})

test("the gull's lift balances gravity and the measured acceleration across a turn", () => {
  const world = new THREE.Group()
  const clock = { value: 0 }
  const paths = flights(world, clock)
  const flock = world.getObjectByName("lake-gulls") as THREE.InstancedMesh
  const camera = new THREE.PerspectiveCamera()
  const point = (time: number) => {
    clock.value = time
    paths.update(new THREE.Vector3(0, LAKE_LEVEL, 1200), camera, new THREE.Vector3(1, 1.2, 2.03))
    const pose = new THREE.Matrix4()
    flock.getMatrixAt(0, pose)
    return pose
  }
  const delta = 0.05
  for (const t of [0, 2.7, 4.8, 7.2, 9.3, 12.7, 15.3]) {
    const pose = point(t)
    const required = new THREE.Vector3()
      .setFromMatrixPosition(point(t - delta))
      .add(new THREE.Vector3().setFromMatrixPosition(point(t + delta)))
      .addScaledVector(new THREE.Vector3().setFromMatrixPosition(pose), -2)
      .divideScalar(delta ** 2)
    required.y += 9.81
    const right = new THREE.Vector3().setFromMatrixColumn(pose, 0).normalize()
    const up = new THREE.Vector3().setFromMatrixColumn(pose, 1).normalize()
    assert.ok(Math.abs(required.dot(right)) < 0.003, "no unbalanced lateral force")
    assert.ok(required.dot(up) > 0, "lift points up")
  }
  paths.dispose()
})

test("the figurine rests on the shelf as one pickable mesh with paint following the face", () => {
  const figure = konataFigurine()
  const geometry = figure.geometry
  const bounds = new THREE.Box3().setFromObject(figure)
  assert.ok(Math.abs(bounds.min.y - 1.149) < 1e-6)
  assert.ok(bounds.max.y < 1.46, "clear the shelf above the cowlick")
  const positions = geometry.getAttribute("position")
  const colors = geometry.getAttribute("color")
  const ink = new THREE.Color(0x20182f)
  const face = new THREE.Vector3()
  let painted = 0
  for (let i = 0; i < positions.count; i++) {
    face.fromBufferAttribute(positions, i)
    assert.ok(Number.isFinite(face.lengthSq()))
    if (face.y < 175 || Math.abs(colors.getX(i) - ink.r) > 1e-6) continue
    const z = 10 + 44 * Math.sqrt(1 - (face.x / 54) ** 2 - ((face.y - 207) / 49) ** 2)
    assert.ok(face.z > z && face.z < z + 2, "no floating eyes or mouth in profile")
    painted++
  }
  assert.ok(painted > 0)
  assert.ok(geometry.index!.count / 3 < 20000)
})

test("the bird has a low swept crown and the bill projects beyond the brow", () => {
  const bird = xuanling()
  const body = bird.getObjectByName("xuanling-breast") as THREE.Mesh
  const head = bird.getObjectByName("xuanling-head") as THREE.Mesh
  const eyes = bird.getObjectByName("blinking-eyes")!
  body.geometry.computeBoundingBox()
  head.geometry.computeBoundingBox()
  const crown = body.geometry.boundingBox!.max.y
  assert.ok(crown - head.position.y - eyes.position.y < 32)
  assert.ok(
    head.geometry.boundingBox!.max.x + head.position.x > body.geometry.boundingBox!.max.x + 18,
  )
})

test("a perched bird lands on both marks, even on a tilted sill at narrow widths", () => {
  const bird = xuanling()
  const pose = perchMotion(bird)
  const feet = bird.getObjectByName("xuanling-feet")!
  const shadow = bird.getObjectByName("perch-shadow")!
  const sample = (t: number) => {
    pose(t)
    const position = feet.getWorldPosition(new THREE.Vector3())
    assert.equal(shadow.position.y, 0.8)
    const ground = bird.localToWorld(shadow.position.clone().setY(0))
    assert.ok(Math.hypot(position.x - ground.x, position.z - ground.z) < 1e-10)
    return position
  }
  for (const scale of [0.001, 0.00065]) {
    bird.scale.setScalar(scale)
    bird.rotation.set(-0.17, 0.22, 0)
    const start = sample(0)
    const end = sample(5)
    assert.ok(Math.abs(end.distanceTo(start) - 96 * scale) < 1e-10)
    assert.deepEqual(sample(3.3), start)
    assert.deepEqual(sample(3.7), end)
    assert.deepEqual(sample(9.8), start)
    assert.deepEqual(sample(13.6), start)
    const marks = new Set<number>()
    for (let i = 3; i < 20; i++) {
      const t = i * 6.8
      const landing = sample(t)
      marks.add(Math.round(landing.distanceTo(start) / scale))
      assert.ok(landing.distanceTo(start) <= 96 * scale)
      assert.ok(sample(t - 0.1).distanceTo(sample(t + 0.1)) < 1e-10)
      assert.deepEqual(sample(t), landing)
    }
    assert.ok(marks.size > 8)
    for (const t of [3.49, 9.51]) {
      const peak = sample(t)
      const above = peak.clone().sub(start.clone().lerp(end, 0.5))
      assert.ok(above.distanceTo(new THREE.Vector3(0, 0.0397305, 0)) < 1e-10)
      const accel = sample(t + 0.01)
        .add(sample(t - 0.01))
        .addScaledVector(peak, -2)
        .divideScalar(0.01 ** 2)
      assert.ok(accel.distanceTo(new THREE.Vector3(0, -9.81, 0)) < 1e-8)
      assert.deepEqual(sample(t), peak)
    }
  }
})

test("the window bird looks up and down, flutters on cue and resumes its original perch", () => {
  const bird = xuanling()
  const pose = perchMotion(bird)
  const head = bird.getObjectByName("xuanling-head")!
  const wing = bird.getObjectByName("wing-left")!
  const hop = bird.getObjectByName("xuanling-hop")!
  pose(1)
  const rest = head.quaternion.clone()
  const start = hop.position.clone()
  const folded = wing.rotation.x
  pose(1, new THREE.Vector2(30, 205))
  assert.ok(head.rotation.z > 0)
  pose(1, new THREE.Vector2(30, 30))
  assert.ok(head.rotation.z < 0)
  pose(1, undefined, 0.12)
  assert.ok(wing.rotation.x < folded - 0.65)
  pose(1, undefined, 0.22)
  assert.ok(Math.abs(hop.position.y * bird.scale.y - (9.81 * 0.22 ** 2) / 8) < 1e-9)
  pose(1, new THREE.Vector2(700, 0), 1.1)
  assert.deepEqual(hop.position, start)
  assert.ok(head.quaternion.equals(rest))
  assert.equal(wing.rotation.x, folded)
})

test("squirrel varies its rests and bounds without sliding or cutting through the window", () => {
  const { animal, update } = redSquirrel()
  const feet = animal.children[0]
  const point = (t: number) => {
    update(t)
    return feet.getWorldPosition(new THREE.Vector3())
  }
  const start = point(0)
  assert.ok(point(5.84).y > start.y + 0.06)
  const ddy = point(5.85).y + point(5.83).y - 2 * point(5.84).y
  assert.ok(Math.abs(ddy / 0.0001 + 9.81) < 1e-8)
  assert.equal(point(6).y, start.y)
  assert.ok(point(6.2).y > start.y + 0.06)
  assert.ok(point(6.8).z < start.z - 0.7)
  assert.notDeepEqual(point(13.6), start)
  const tail = animal.getObjectByName("squirrel-tail") as THREE.Mesh
  const brush = tail.geometry.getAttribute("position")
  const vertex = new THREE.Vector3()
  const marks = new Set<number>(),
    intervals = new Set<number>()
  let last = 0,
    airborne = false
  for (let j = 0; j < 6000; j++) {
    const t = 0.02 * j,
      p = point(t)
    assert.ok(p.z >= -0.550001 && p.z <= 0.230001)
    if (p.y > start.y && !airborne) {
      if (t - last > 1) intervals.add(Math.round(t - last))
      last = t
    }
    if (p.y === start.y && airborne) marks.add(Math.round(100 * p.z))
    airborne = p.y > start.y
    if (j % 5 === 0) {
      tail.updateWorldMatrix(true, false)
      for (let k = 0; k < brush.count; k += 37) {
        vertex.fromBufferAttribute(brush, k).applyMatrix4(tail.matrixWorld)
        assert.ok(vertex.x > -2.295 && vertex.y >= start.y - 0.001, "brush clears glass and sill")
      }
    }
  }
  assert.ok(marks.size > 12 && intervals.size > 4)
  for (let j = 1; j <= 16; j++) {
    const t = j * 7.4
    assert.ok(point(t - 0.1).distanceTo(point(t + 0.1)) < 1e-10)
  }
  assert.deepEqual(point(0), start)
})

test("the two wings have thickness and the perched bird's joints replay on the same clock", () => {
  const world = new THREE.Group()
  const paths = flights(world, { value: 0 })
  for (const name of ["lake-gulls", "barn-swallows"]) {
    const group = world.getObjectByName(name) as THREE.InstancedMesh
    const p = group.geometry.getAttribute("position")
    for (const sign of [-1, 1]) {
      const section = new Map<number, number>()
      let thickness = 0
      for (let i = 0; i < p.count; i++) {
        if (p.getX(i) * sign < 0.16 || p.getX(i) * sign > 0.25) continue
        const chord = Math.round(p.getZ(i) * 1e5)
        const y = p.getY(i)
        thickness = Math.max(thickness, Math.abs((section.get(chord) ?? y) - y))
        section.set(chord, y)
      }
      assert.ok(thickness > 0.02, name)
    }
  }
  paths.dispose()
  const bird = xuanling(),
    pose = perchMotion(bird)
  const joints = ["xuanling-head", "xuanling-tail", "wing-left", "wing-right", "blinking-eyes"]
  const sample = (t: number) => {
    pose(t)
    bird.updateMatrixWorld(true)
    return joints.map((name) => bird.getObjectByName(name)!.matrix.clone())
  }
  const rest = sample(0)
  for (const [i, joint] of sample(1.1).entries()) assert.ok(!joint.equals(rest[i]), joints[i])
  assert.deepEqual(sample(0), rest)
})

test("window trees root in the bank and each spray starts on an opaque stem", async () => {
  const terrace = cabinTerrace(
    { value: 0 },
    { value: null },
    { value: null },
    { value: new THREE.Vector3() },
    { value: new THREE.Vector3(0, 0, 1) },
  )
  const floor = terrace.getObjectByName("cabin-woodland-floor")!
  const { data, info } = await sharp(
    readFileSync(new URL("../public/home-window/boughs.webp", import.meta.url)),
  )
    .extractChannel("alpha")
    .raw()
    .toBuffer({ resolveWithObject: true })
  const matrix = new THREE.Matrix4()
  const root = new THREE.Vector3()
  const down = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0))
  for (const name of ["pine-stand", "aspen-stand"]) {
    const stand = terrace.getObjectByName(name) as THREE.InstancedMesh
    for (let i = 0; i < stand.count; i++) {
      stand.getMatrixAt(i, matrix)
      root.setFromMatrixPosition(matrix)
      down.ray.origin.copy(root).y += 1
      const [hit] = down.intersectObject(floor)
      assert.ok(
        hit && hit.point.distanceTo(root) < 0.01,
        `${name} ${i} must stand on the near slope`,
      )
    }
    const { uv, color } = stand.geometry.attributes
    let shoots = 0
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i)
      // The centre vertex of a spray's first row is fixed to its branch.
      if (u < 0 || color.getY(i) !== 0 || Math.abs((u % 0.5) - 0.25) > 0.05) continue
      const x = Math.floor(u * info.width),
        y = Math.floor((1 - uv.getY(i)) * info.height)
      assert.ok(data[y * info.width + x] > 128, `${name} missing stem at ${x},${y}`)
      shoots++
    }
    assert.ok(shoots > 0, name)
  }
  for (const object of terrace.children) {
    if (object instanceof THREE.InstancedMesh) object.dispose()
    if (object instanceof THREE.Mesh) {
      object.geometry.dispose()
      object.material.dispose()
    }
  }
})

test("the shore windows share a wooded terrace and wildlife follows a reversible clock", async (t) => {
  t.mock.method(Date, "now", () => new Date(2000, 0, 1, 12).getTime())
  const scene = new THREE.Scene()
  const model = new THREE.Group()
  for (const name of ["wall_back", "wall_left"]) {
    const wall = new THREE.Mesh()
    wall.name = name
    model.add(wall)
  }
  const load = THREE.TextureLoader.prototype.loadAsync
  const requests: string[] = []
  THREE.TextureLoader.prototype.loadAsync = async (url) => {
    requests.push(url)
    return new THREE.Texture()
  }
  try {
    const world = await buildCabinWorld(scene)
    const windowBird = scene.getObjectByName("window-xuanling")
    const water = scene.getObjectByName("lake-water")
    assert.ok(windowBird && water)
    assert.equal(scene.getObjectByName("cabin-terrace"), undefined)
    assert.ok(!requests.some((url) => /projects-room|wooded-cove/.test(url)))
    await world.mountStudy(model)
    const dango = scene.getObjectByName("dango-family")!
    const backWall = model.getObjectByName("wall_back")!
    const butterflies = scene.getObjectByName("monarch-butterflies") as THREE.InstancedMesh
    const orbit = new THREE.PerspectiveCamera()
    world.resize(1440, 900)
    for (const visible of [false, true]) {
      backWall.visible = visible
      orbit.position.z = visible ? 3 : -3
      world.update(-1, 0, new THREE.Vector2(), false, orbit)
      assert.equal(butterflies.count, 1)
      const pose = new THREE.Matrix4()
      butterflies.getMatrixAt(0, pose)
      assert.equal(pose.elements[14] < 0, visible, "only the butterfly by the visible window")
      assert.equal(dango.parent!.visible, visible)
      assert.equal(scene.getObjectByName("wall_back-trim")!.visible, visible)
      assert.equal(scene.getObjectByName("desk-xuanling")!.visible, visible)
    }
    assert.equal(scene.getObjectByName("window-xuanling"), windowBird)
    assert.equal(scene.getObjectByName("lake-water"), water)
    assert.equal(requests.filter((url) => url.endsWith("wooded-cove.webp")).length, 1)
    const side = scene.getObjectByName("side-window-view") as THREE.Mesh<
      THREE.PlaneGeometry,
      THREE.ShaderMaterial
    >
    const desk = scene.getObjectByName("desk-window-view") as typeof side
    assert.equal(side.material.fragmentShader, desk.material.fragmentShader)
    assert.equal(side.material.uniforms.panorama, undefined)
    assert.equal(desk.material.uniforms.panorama, undefined)
    assert.equal(side.material.uniforms.seconds, desk.material.uniforms.seconds)
    assert.equal(side.material.uniforms.lakeLevel.value, LAKE_LEVEL)
    const terrace = scene.getObjectByName("cabin-terrace")!
    assert.ok(terrace.getObjectByName("cabin-woodland-floor"))
    for (const name of ["cabin-woodland-floor", "pine-stand", "aspen-stand"]) {
      const layer = terrace.getObjectByName(name) as THREE.Mesh<
        THREE.BufferGeometry,
        THREE.ShaderMaterial
      >
      assert.equal(layer.material.uniforms.uTwilight, desk.material.uniforms.uTwilight, name)
    }
    assert.ok(terrace.getObjectByName("pine-stand"))
    assert.ok(terrace.getObjectByName("aspen-stand"))
    const perch = scene.getObjectByName("window-xuanling")!
    const head = perch.getObjectByName("xuanling-head")!
    const flock = scene.getObjectByName("lake-gulls") as THREE.InstancedMesh
    const outdoor = scene.getObjectByName("lake-islands")!
    const checkLight = (object: THREE.Object3D) => {
      if (!(object instanceof THREE.Mesh)) return
      for (const key of ["uWeather", "uTwilight"])
        assert.equal(object.material.uniforms[key], desk.material.uniforms[key], object.name)
    }
    outdoor.traverse(checkLight)
    checkLight(flock)
    checkLight(scene.getObjectByName("lake-water")!)
    const pointer = new THREE.Vector2()
    for (const [width, height] of [
      [1440, 900],
      [2560, 1080],
      [800, 720],
    ]) {
      world.resize(width, height)
      const camera = new THREE.PerspectiveCamera(47, width / height)
      directWorldCamera(camera, 0, world.route)
      camera.updateMatrixWorld()
      assert.equal(world.update(0, 0, pointer, false, camera).hopping, false)
      assert.equal(terrace.visible, false)
      directWorldCamera(camera, -0.68, world.route)
      world.update(-0.68, 0, pointer, false, camera)
      assert.equal(terrace.visible, true)
      directWorldCamera(camera, 0, world.route)
      camera.updateMatrixWorld()
      const pose = head.quaternion.clone()
      const flight = flock.instanceMatrix.array.slice(0, 16)
      assert.ok(flock.count > 0)
      world.update(0, 2, pointer, false, camera)
      assert.ok(!pose.equals(head.quaternion))
      assert.notDeepEqual(flock.instanceMatrix.array.slice(0, 16), flight)
      assert.equal(world.update(0, 2.86, pointer, false, camera).hopping, true)
      world.update(0, 0, pointer, false, camera)
      assert.ok(pose.equals(head.quaternion))
      assert.deepEqual(flock.instanceMatrix.array.slice(0, 16), flight)
      directWorldCamera(camera, 1, world.route)
      camera.updateMatrixWorld()
      assert.equal(world.update(1, 2.86, pointer, false, camera).hopping, false)
      assert.equal(perch.visible, false)
      assert.ok(flock.count > 0 && flock.count <= flock.instanceMatrix.count)
    }
    world.dispose()
    assert.equal(scene.getObjectByName("home-interior-world"), undefined)
  } finally {
    THREE.TextureLoader.prototype.loadAsync = load
  }
})

test("the window birds share plumage and keep their perches as the view changes", async () => {
  const scene = new THREE.Scene()
  const model = new THREE.Group()
  const wall = new THREE.Mesh()
  wall.name = "wall_back"
  model.add(wall)
  const load = THREE.TextureLoader.prototype.loadAsync
  THREE.TextureLoader.prototype.loadAsync = async () => new THREE.Texture()
  try {
    const world = await buildCabinWorld(scene)
    await world.mountStudy(model)
    const sill = scene.getObjectByName("window-xuanling")!
    const desk = scene.getObjectByName("desk-xuanling")!
    const head = sill.getObjectByName("xuanling-head")!
    const tail = sill.getObjectByName("xuanling-tail") as THREE.Mesh
    const deskTail = desk.getObjectByName("xuanling-tail") as THREE.Mesh
    assert.equal(tail.geometry, deskTail.geometry)
    // Each bird owns the uniform that turns its neck on its own clock.
    assert.ok(
      tail.material instanceof THREE.Material && deskTail.material instanceof THREE.Material,
    )
    assert.notEqual(tail.material, deskTail.material)
    assert.equal(tail.material.customProgramCacheKey(), deskTail.material.customProgramCacheKey())
    const pointer = new THREE.Vector2()
    for (const [width, height] of [
      [1440, 900],
      [2560, 1080],
      [800, 720],
      [640, 920],
      [390, 844],
    ]) {
      world.resize(width, height)
      const camera = new THREE.PerspectiveCamera(47, width / height)
      directWorldCamera(camera, 0, world.route)
      camera.updateMatrixWorld()
      const { opening } = homeWindowProjection(width, height)
      const print = scene.getObjectByName("window-studio-print")!
      const centre = print.position.clone().project(camera)
      const left = opening.x + opening.width * 0.075
      const bottom = opening.y + opening.height * 1.024
      assert.ok(Math.abs(((1 + centre.x) * width) / 2 - left) < 1)
      assert.ok(Math.abs(((1 - centre.y) * height) / 2 + opening.width * 0.06 - bottom) < 1)
      const foot = sill.position.clone().project(camera)
      const offset = ((1 - foot.y) * height) / 2 - opening.y - opening.height
      assert.ok(offset >= 0 && offset < 12, "feet sit on the lip, above music controls")
      world.update(0, 0, pointer, false, camera)
      const pose = head.quaternion.clone()
      const rest = tail.quaternion.clone()
      for (const seconds of [0, 0.71, 2.86, 3.12, 8.88]) {
        world.update(0, seconds, pointer, false, camera)
        assert.ok(sill.visible && desk.visible)
        tail.updateWorldMatrix(true, false)
        const point = new THREE.Vector3()
        const vertices = tail.geometry.getAttribute("position")
        for (let i = 0; i < vertices.count; i++) {
          point.fromBufferAttribute(vertices, i).applyMatrix4(tail.matrixWorld).project(camera)
          assert.ok(((1 + point.x) * width) / 2 < opening.x + opening.width - 3, "tail clears jamb")
          assert.ok(((1 - point.y) * height) / 2 < opening.y + opening.height, "tail clears sill")
        }
      }
      assert.ok(!pose.equals(head.quaternion) && !rest.equals(tail.quaternion))
      world.update(0, 0, pointer, false, camera)
      assert.ok(pose.equals(head.quaternion) && rest.equals(tail.quaternion))
      directWorldCamera(camera, 1, world.route)
      world.update(1, 0, pointer, false, camera)
      assert.equal(sill.visible, false)
    }
    wall.visible = false
    world.update(0, 0, pointer, false)
    assert.equal(desk.visible, false)
    world.dispose()
    assert.equal(scene.getObjectByName("home-interior-world"), undefined)
  } finally {
    THREE.TextureLoader.prototype.loadAsync = load
  }
})

test("window picking follows the moving bird and excludes the frame, sky and islands", async () => {
  const scene = new THREE.Scene()
  const load = THREE.TextureLoader.prototype.loadAsync
  THREE.TextureLoader.prototype.loadAsync = async () => new THREE.Texture()
  try {
    const sounds: string[] = []
    const world = await buildCabinWorld(scene, undefined, {
      onInteract: (target) => sounds.push(target),
    })
    const lake = scene.getObjectByName("lake-water") as Reflector
    const splashes = (lake.material as THREE.ShaderMaterial).uniforms.splashes
      .value as THREE.Vector4[]
    const head = scene.getObjectByName("window-xuanling")!.getObjectByName("xuanling-head")!
    const islands = scene.getObjectByName("lake-islands")!.children as THREE.Mesh[]
    const island = islands[0]
    assert.ok(islands.every((mesh) => !mesh.geometry.boundsTree))
    for (const [width, height] of [
      [1440, 900],
      [2560, 1080],
      [800, 720],
    ]) {
      world.resize(width, height)
      const camera = new THREE.PerspectiveCamera(47, width / height)
      directWorldCamera(camera, 0, world.route)
      camera.updateMatrixWorld()
      const sample = (seconds: number) => {
        const pose = world.update(0, seconds, new THREE.Vector2(), false, camera)
        scene.updateMatrixWorld()
        return pose
      }
      const pick = (object: THREE.Object3D) => {
        const point = object.getWorldPosition(new THREE.Vector3()).project(camera)
        return world.pick(camera, new THREE.Vector2(point.x, point.y))
      }
      sample(1)
      assert.equal(pick(head), "bird")
      assert.equal(pick(scene.getObjectByName("chime-glass")!), "chime")
      assert.equal(pick(scene.getObjectByName("chime-paper")!), "chime")
      assert.equal(world.pick(camera, new THREE.Vector2(0, 0.4)), null)
      assert.equal(world.pick(camera, new THREE.Vector2(0, -0.8)), null)
      assert.equal(pick(island), null)
      const tree = island.geometry.boundsTree
      assert.ok(tree, "build the index when the ray reaches the island")
      assert.equal(pick(island), null)
      assert.equal(island.geometry.boundsTree, tree)
      assert.ok(islands.some((mesh) => !mesh.geometry.boundsTree))
      const hit = world.pick(camera)
      assert.ok(hit && typeof hit !== "string" && hit.object === lake)
      for (let i = 0; i < 12; i++) world.interact(hit)
      assert.equal(splashes.length, MAX_SPLASHES)
      assert.deepEqual(splashes[0].toArray().slice(0, 3), [hit.point.x, hit.point.z, 1])
      sounds.length = 0
      world.interact(hit)
      world.interact(hit, true)
      world.interact("bird")
      assert.ok(sample(1.22).rippling)
      assert.equal(pick(head), "bird")
      world.interact("bird")
      assert.deepEqual(sounds, ["water", "bird"])
      assert.ok(!sample(4).rippling)
      assert.equal(pick(head), "bird")
      world.interact("bird")
      assert.deepEqual(sounds, ["water", "bird", "bird"])
      sample(0)
      assert.ok(splashes.every((drop) => drop.w === 0))
    }
    world.dispose()
    assert.equal(scene.getObjectByName("home-interior-world"), undefined)
  } finally {
    THREE.TextureLoader.prototype.loadAsync = load
  }
})

test("the horizon stays behind the banks across viewport changes and has no bent shoreline", async () => {
  const scene = new THREE.Scene()
  const load = THREE.TextureLoader.prototype.loadAsync
  THREE.TextureLoader.prototype.loadAsync = async () => new THREE.Texture()
  try {
    const world = await buildCabinWorld(scene)
    const mountain = scene.getObjectByName("distant-mountains") as THREE.Mesh
    const lake = scene.getObjectByName("lake-water") as Reflector
    const islands = scene.getObjectByName("lake-islands")!
    const bathymetry = (lake.material as THREE.ShaderMaterial).uniforms.shoalDepth
      .value as THREE.DataTexture
    const { width, height } = bathymetry.image
    const seabed = bathymetry.image.data as Uint8Array
    for (let row = 0; row < height; row++) assert.ok(seabed[row * width + width / 2] < 180)
    const point = new THREE.Vector3()
    for (const mesh of islands.children as THREE.Mesh[]) {
      const col = Math.floor((mesh.position.x + 512) / 2)
      const row = Math.floor(mesh.position.z / 2)
      assert.equal(seabed[row * width + col], 255, "the island crown meets the shoal")
      mesh.updateMatrix()
      const vertices = mesh.geometry.getAttribute("position")
      const faces = mesh.geometry.index!
      for (let i = 0; i < faces.count; i += 3)
        assert.ok(
          vertices.getY(faces.getX(i)) >= 0 ||
            vertices.getY(faces.getX(i + 1)) >= 0 ||
            vertices.getY(faces.getX(i + 2)) >= 0,
          "fully submerged island faces need no draw or pointer test",
        )
      let nearest = Infinity
      for (let i = 0; i < vertices.count; i++) {
        point.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrix)
        if (point.y >= 0) nearest = Math.min(nearest, point.x * Math.sign(mesh.position.x))
      }
      assert.ok(
        nearest > 8 && Number.isFinite(nearest),
        "leave the flight path clear of exposed rocks",
      )
    }
    const camera = new THREE.PerspectiveCamera()
    for (const [w, h] of [
      [1430, 900],
      [1910, 1080],
      [2560, 1080],
      [700, 800],
    ]) {
      world.resize(w, h)
      scene.updateMatrixWorld(true)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      const horizon = new THREE.Box3().setFromObject(mountain)
      const water = new THREE.Box3().setFromObject(lake)
      assert.ok(horizon.min.z > world.riverEntry.z + 1803)
      assert.ok(horizon.max.z - horizon.min.z < 0.001)
      assert.ok(Math.abs(water.max.y - LAKE_LEVEL) < 0.0001)
      assert.ok(Math.abs(water.max.z - world.riverEntry.z - 2.6) < 0.001)
      for (const progress of [0, -1, 0]) {
        directWorldCamera(camera, progress, world.route)
        camera.updateMatrixWorld()
        world.update(progress, 0, new THREE.Vector2(), false, camera)
        assert.equal(lake.visible, progress === 0, "skip the reflection only facing the desk")
      }
      directWorldCamera(camera, LAKE_LOADING_LIMIT, world.route)
      assert.ok(
        camera.position.z <
          world.riverEntry.z - Math.min(620, 0.6 * (world.riverEntry.z - HOME_POSITION.z)),
      )
      // At a bend the screen edge can be much farther from the camera
      // than the centre of the backdrop, especially at 16:9.
      for (let i = 0; i <= 100; i++) {
        directWorldCamera(camera, i / 100, world.route)
        camera.updateMatrixWorld()
        for (const x of [-1, 1])
          for (const y of [-1, 1]) {
            const ray = new THREE.Vector3(x, y, 0.5).unproject(camera).sub(camera.position)
            assert.ok(ray.z > 0, "the river and its planar reflection only see upstream rows")
            const hit = ray
              .multiplyScalar((horizon.min.z - camera.position.z) / ray.z)
              .add(camera.position)
            assert.ok(hit.x >= horizon.min.x && hit.x <= horizon.max.x)
            assert.ok(hit.y >= horizon.min.y && hit.y <= horizon.max.y)
            assert.ok(-hit.applyMatrix4(camera.matrixWorldInverse).z < camera.far)
          }
      }
    }
    world.dispose()
    assert.equal(scene.getObjectByName("home-interior-world"), undefined)
  } finally {
    THREE.TextureLoader.prototype.loadAsync = load
  }
})

test("floor shading follows the feet and leaves the oak texture coordinates intact", () => {
  const room = new THREE.Group()
  const floor = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.04, 4.5))
  const wood = floor.geometry.getAttribute("uv").clone()
  floor.geometry.setAttribute("uv1", wood.clone())
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.04, 0.035))
  foot.position.set(1.125, 0.04, 1.125)
  room.add(floor, foot)
  room.updateMatrixWorld()
  const ao = floorOcclusion(floor)
  assert.ok(ao.image.data)
  const footShade = ao.image.data[192 * 256 + 192]
  const openFloor = ao.image.data[192 * 256 + 160]
  const deskShade = ao.image.data[91 * 256 + 115]
  assert.ok(footShade > 60 && footShade < deskShade)
  assert.ok(deskShade < openFloor && openFloor > 245)
  assert.deepEqual(floor.geometry.getAttribute("uv1").array, wood.array)
  ao.dispose()
})

test("home and projects share one physical room and one set of workstation objects", async () => {
  const bytes = readFileSync(new URL("../public/projects-room/study.glb", import.meta.url))
  const decoded = await decodeProjectRoom(bytes)
  const asset = decoded.asset as {
    nodes: { name: string; mesh?: number; translation?: number[]; rotation?: number[] }[]
    meshes: { primitives: { attributes: { POSITION: number }; indices: number }[] }[]
    accessors: { bufferView: number; byteOffset?: number; count: number; componentType: number }[]
    bufferViews: { byteOffset?: number; byteStride?: number }[]
  }
  const binary = decoded.binary
  const attribute = (id: number, size: number) => {
    const accessor = asset.accessors[id],
      view = asset.bufferViews[accessor.bufferView]
    const result = new Float32Array(accessor.count * size)
    const width = accessor.componentType === 5123 ? 2 : 4
    for (let i = 0; i < accessor.count; i++)
      for (let axis = 0; axis < size; axis++) {
        const offset =
          (view.byteOffset ?? 0) +
          (accessor.byteOffset ?? 0) +
          i * (view.byteStride ?? size * width) +
          axis * width
        result[i * size + axis] =
          accessor.componentType === 5126
            ? binary.readFloatLE(offset)
            : accessor.componentType === 5123
              ? binary.readUInt16LE(offset)
              : binary.readUInt32LE(offset)
      }
    return result
  }
  const model = new THREE.Group()
  for (const node of asset.nodes) {
    if (node.mesh === undefined) continue
    const geometry = mergeGeometries(
      asset.meshes[node.mesh].primitives.map((primitive) => {
        const part = new THREE.BufferGeometry()
        part.setAttribute(
          "position",
          new THREE.BufferAttribute(attribute(primitive.attributes.POSITION, 3), 3),
        )
        part.setIndex(Array.from(attribute(primitive.indices, 1)))
        return part
      }),
    )!
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
    mesh.name = node.name
    if (node.translation) mesh.position.fromArray(node.translation)
    if (node.rotation) mesh.quaternion.fromArray(node.rotation)
    model.add(mesh)
  }
  model.updateMatrixWorld(true)
  const wall = model.getObjectByName("wall_back")!
  const ray = new THREE.Raycaster()
  const originalIndex = (wall as THREE.Mesh).geometry.index!.count

  const scene = new THREE.Scene()
  scene.add(model)
  const room = model.getObjectByName("room") as THREE.Mesh
  const down = new THREE.Vector3(0, -1, 0)
  const propHeight = (x: number, z: number) =>
    new THREE.Raycaster(new THREE.Vector3(x, 2, z), down).intersectObject(room)[0].point.y
  assert.ok(propHeight(0.93, 1.52) > 0.4)
  assert.ok(propHeight(1.56, 1.65) > 1.4)
  clearRearWindow(model)
  assert.ok(propHeight(0.93, 1.52) < 0.01, "chair removed from window opening")
  assert.ok(propHeight(1.56, 1.65) < 0.01, "standing lamp removed from window opening")
  assert.ok(propHeight(-0.22, -0.5) > 0.7, "desk stays intact")
  const originalObjects = [...model.children]
  const load = THREE.TextureLoader.prototype.loadAsync
  THREE.TextureLoader.prototype.loadAsync = async () => new THREE.Texture()
  let world: Awaited<ReturnType<typeof buildCabinWorld>>
  try {
    world = await buildCabinWorld(scene)
    await world.mountStudy(model)
  } finally {
    THREE.TextureLoader.prototype.loadAsync = load
  }
  assert.equal(
    (wall as THREE.Mesh).geometry.index!.count,
    originalIndex,
    "do not cut or rebuild the project model",
  )
  assert.ok(scene.getObjectByName("rear-floor-window"))
  const collection = scene.getObjectByName("anime-collection")!
  const titles: string[] = []
  collection.traverse((item) => {
    if (item.userData.title) titles.push(item.userData.title)
  })
  assert.deepEqual(
    titles.sort(),
    [
      "葬送的芙莉莲",
      "86 · 蕾娜与辛",
      "莉兹与青鸟 · 霙与希美",
      "终将成为你 · 侑与灯子",
      "幸运星 · 泉此方",
      "CLANNAD · 团子大家族",
    ].sort(),
  )
  for (const kind of ["wall-scroll", "shikishi"]) {
    const pair = collection.getObjectsByProperty("name", kind) as THREE.Mesh<
      THREE.PlaneGeometry,
      THREE.MeshBasicMaterial
    >[]
    assert.equal(pair.length, 2)
    assert.ok(pair[0].material.map)
    assert.equal(pair[0].material.map, pair[1].material.map)
    for (const [half, print] of pair.entries()) {
      const uv = print.geometry.getAttribute("uv")
      for (let i = 0; i < uv.count; i++) {
        assert.equal(Math.floor(uv.getX(i) * 2), half, "each print uses its own half of the sheet")
      }
    }
  }
  assert.equal(scene.getObjectByName("home-desk-interior"), undefined)
  for (const original of originalObjects) {
    const matching: THREE.Object3D[] = []
    scene.traverse((object) => {
      if (object.name === original.name) matching.push(object)
    })
    assert.deepEqual(matching, [original], `only the original ${original.name}, no mirrored copy`)
  }
  for (const progress of [-0.1, -0.5, -0.8, -1]) {
    world.update(progress, 0, new THREE.Vector2(), false)
    assert.ok(model.visible, "the same room stays present throughout the turn")
    assert.equal(scene.getObjectByName("home-compositor"), undefined)
  }
  assert.equal(scene.getObjectByName("cabin-pitched-roof"), undefined)
  assert.ok(
    model.matrix.equals(new THREE.Matrix4()),
    "the project model stays in its original coordinates",
  )
  for (const name of [
    "interior-floor-extension",
    "interior-left-return",
    "interior-right-return",
    "interior-ceiling",
  ])
    assert.equal(scene.getObjectByName(name), undefined, "no hall or added room")
  scene.updateMatrixWorld(true)
  assert.equal(scene.getObjectByName("near-ground"), undefined, "no new foreground block")
  const lake = scene.getObjectByName("lake-water") as THREE.Mesh
  const mountains = scene.getObjectByName("distant-mountains") as THREE.Mesh
  assert.ok(lake instanceof THREE.Mesh)
  assert.ok(lake instanceof Reflector, "water reflects the scene from a mirrored camera")
  const water = lake.material as THREE.ShaderMaterial
  const exterior = mountains.material as THREE.RawShaderMaterial
  assert.equal(water.uniforms.tDiffuse.value, lake.getRenderTarget().texture)
  assert.equal(water.uniforms.uLake, undefined, "no photographed reflection on the water")
  assert.equal(water.transparent, false)
  assert.equal(exterior.transparent, false)
  assert.equal(exterior.uniforms.uRoom, undefined, "the landscape never samples the window")
  assert.ok(exterior.uniforms.uPanorama.value instanceof THREE.Texture)
  world.resize(1440, 900)
  scene.updateMatrixWorld(true)
  const waterVertices = lake.geometry.getAttribute("position")
  for (let i = 0; i < waterVertices.count; i++)
    assert.ok(
      Math.abs(
        new THREE.Vector3().fromBufferAttribute(waterVertices, i).applyMatrix4(lake.matrixWorld).y -
          LAKE_LEVEL,
      ) < 1e-5,
      "water is a horizontal world plane",
    )
  const horizon = mountains.geometry
  world.resize(1280, 720)
  assert.equal(mountains.geometry, horizon, "resizing the lake keeps the distant backdrop fixed")
  world.resize(1440, 900)
  const camera = new THREE.PerspectiveCamera()
  assert.equal(
    scene.getObjectByName("original-home-window"),
    undefined,
    "no landscape photograph at the glazing",
  )
  const architecture = scene.getObjectByName("home-window-architecture") as THREE.Mesh
  const architectureMaterial = architecture.material as THREE.RawShaderMaterial
  architecture.geometry.computeBoundingBox()
  assert.ok(
    architecture.geometry.boundingBox!.max.z - architecture.geometry.boundingBox!.min.z > 0.25,
    "window frame and sill have physical depth",
  )
  assert.ok(architectureMaterial.uniforms.uRoom.value instanceof THREE.Texture)
  assert.equal(architectureMaterial.uniforms.uPanorama, undefined)
  for (const uniform of ["homeProjection", "uClouds", "uWorldTime", "uWeather", "uTwilight"])
    assert.equal(architectureMaterial.uniforms[uniform], exterior.uniforms[uniform], uniform)
  assert.equal(architectureMaterial.depthTest, true)
  assert.equal(architectureMaterial.depthWrite, true)
  assert.equal(architectureMaterial.transparent, false)
  assert.equal(architecture.geometry.boundingBox!.min.y, 0, "wall joins the existing floor")
  const geometry = architecture.geometry
  for (const p of [
    0, -0.000001, -0.01, -0.03, -0.1, -0.2, -0.24, -0.4, 0.000001, 0.01, 0.03, 0.1, 0.5, 1, 0,
  ]) {
    world.update(p, 0, new THREE.Vector2(), false)
    assert.equal(scene.getObjectByName("home-compositor"), undefined)
    assert.ok(architecture.visible && architecture.parent!.visible)
    assert.ok(lake.visible && lake.parent!.visible)
    assert.equal(architecture.geometry, geometry, "scroll never swaps the architecture")
    assert.equal(architectureMaterial.opacity, 1, "frame does not fade away")
  }
  world.update(-1, 0, new THREE.Vector2(), false)
  const previous = HOME_POSITION.clone()
  const solids: THREE.Mesh[] = []
  scene.traverseVisible((object) => {
    if (object instanceof THREE.Mesh) solids.push(object)
  })
  for (let i = 1; i <= 10000; i++) {
    directWorldCamera(camera, -i / 10000)
    const direction = camera.position.clone().sub(previous)
    ray.set(previous, direction.clone().normalize())
    ray.far = direction.length() + 0.04
    const hit = ray.intersectObjects(solids, false)[0]
    assert.equal(
      hit?.object.name,
      undefined,
      `camera clips ${hit?.object.name} at progress ${-i / 10000}`,
    )
    previous.copy(camera.position)
  }
  world.dispose()
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    if (object instanceof Reflector) object.getRenderTarget().dispose()
    object.geometry.dispose()
    for (const material of Array.isArray(object.material) ? object.material : [object.material])
      material.dispose()
  })
})
