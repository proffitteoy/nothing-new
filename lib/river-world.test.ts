import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import test from "node:test"
import * as THREE from "three"
import { MeshoptDecoder } from "meshoptimizer"
import { buildShore, floodplainHeight, RIVER_COLUMNS, riverLevel, spreadBank } from "./river-shore"
import { buildIrises } from "./river-irises"
import { streamBanks } from "./river-world"
import { depositAt, valleySite } from "./valley"
import { mallard, paddle, rainbowTrout, riverPool } from "./cabin-wildlife"
import { waterSurface } from "./water-surface"

test("surface waves propagate at shallow-water speed, decay and stop at a dry bar", () => {
  const shoal = new THREE.DataTexture(new Uint8Array(4), 2, 2, THREE.RedFormat)
  const eye = new THREE.Vector3(0, 2.5, 0)
  const entry = new THREE.Vector3(0, 0, 80)
  for (const barrier of [false, true]) {
    const river = {
      waterDepth: (x: number) => (barrier && Math.abs(x) < 0.28 ? 0 : 1),
      wakes: [],
      ripples: [],
    }
    // Subtract the identical wind field to isolate the effect of a single tap.
    const calm = waterSurface(shoal),
      hit = waterSurface(shoal)
    const { surfaceMap, surfacePatch } = hit.uniforms
    const { data, width } = surfaceMap.value.image
    const reference = calm.uniforms.surfaceMap.value.image.data
    assert.ok(data && reference)
    let peak = 0
    for (let frame = 1; frame <= 151; frame++) {
      for (const water of [calm, hit]) water.update(frame / 60, eye, entry, 0, river)
      if (frame === 1) hit.impact(-1, 11, 1.95)
      if (![13, 61, 151].includes(frame)) continue
      const patch = surfacePatch.value,
        cell = 1 / (width * patch.z)
      let energy = 0,
        radius = 0,
        across = 0
      for (let i = 0; i < data.length; i += 4) {
        const x = patch.x + (((i / 4) % width) + 0.5) * cell
        const z = patch.y + (Math.floor(i / (4 * width)) + 0.5) * cell
        const power = (data[i] - reference[i]) ** 2 + (data[i + 1] - reference[i + 1]) ** 2
        energy += power
        radius += power * Math.hypot(x + 1, z - 11)
        if (x > 0.28) across += power
      }
      if (frame === 13) peak = energy
      if (frame === 61 && !barrier) {
        assert.ok(Math.abs(radius / energy - Math.sqrt(9.81 * 0.25)) < 0.25)
        assert.ok(across > 0)
      }
      if (barrier) assert.equal(across, 0)
      if (frame === 151) assert.ok(energy < 0.25 * peak)
    }
  }
})

test("a tap next to a narrow dry bar only pushes water on the connected side", () => {
  const shoal = new THREE.DataTexture(new Uint8Array(4), 2, 2, THREE.RedFormat)
  const eye = new THREE.Vector3(0, 2.5, 0)
  const entry = new THREE.Vector3(0, 0, 80)
  const river = { waterDepth: (x: number) => (Math.abs(x) < 0.14 ? 0 : 1), wakes: [], ripples: [] }
  const still = waterSurface(shoal),
    hit = waterSurface(shoal)
  for (const water of [still, hit]) water.update(1 / 60, eye, entry, 0, river)
  hit.impact(-0.21, 10.99, 1.95)
  for (const water of [still, hit]) water.update(2 / 60, eye, entry, 0, river)
  const { data, width } = hit.uniforms.surfaceMap.value.image
  const reference = still.uniforms.surfaceMap.value.image.data
  assert.ok(data && reference)
  assert.ok(
    data.some((v, i) => v !== reference[i]),
    "the tap moves the near bank",
  )
  assert.ok(
    data.every((v, i) => (i / 4) % width < width / 2 || v === reference[i]),
    "far bank stays still",
  )
})

test("surface steps agree across frame rates, including a fish crossing and a clock reset", () => {
  const shoal = new THREE.DataTexture(new Uint8Array(4), 2, 2, THREE.RedFormat)
  const eye = new THREE.Vector3(0, 2.5, 0)
  const entry = new THREE.Vector3(0, 0, 80)
  const run = (stride: number, fish: boolean) => {
    const water = waterSurface(shoal)
    const { surfaceMap, surfacePatch } = water.uniforms
    const ring = new THREE.Vector3(0, -69, -1)
    const river = { waterDepth: () => 1, wakes: [], ripples: fish ? [ring] : [] }
    for (let frame = stride; frame <= 30; frame += stride) {
      ring.z = frame / 60 - 0.24
      water.update(frame / 60, eye, entry, 0.4, river)
    }
    const version = surfaceMap.value.version
    water.update(0.5, eye, entry, 0.4, river)
    assert.equal(surfaceMap.value.version, version)
    assert.equal(surfacePatch.value.w, 1)
    water.update(0, eye, entry, 0.4, river)
    assert.equal(surfacePatch.value.w, 0)
    return surfaceMap.value.image.data
  }
  const fast = run(1, true)
  assert.deepEqual(run(2, true), fast)
  assert.notDeepEqual(run(1, false), fast)
})

test("a skipped fish crossing is applied once on the first retained step", () => {
  const shoal = new THREE.DataTexture(new Uint8Array(4), 2, 2, THREE.RedFormat)
  const eye = new THREE.Vector3(0, 2.5, 0)
  const entry = new THREE.Vector3(0, 0, 80)
  const run = (crossing: number) => {
    const water = waterSurface(shoal)
    const ring = new THREE.Vector3(0, -69, -1)
    const river = { waterDepth: () => 1, wakes: [], ripples: [ring] }
    for (const frame of [228, 234, 235, 236]) {
      ring.z = (frame - crossing) / 60
      water.update(frame / 60, eye, entry, 0, river)
    }
    return water.uniforms.surfaceMap.value.image.data!
  }
  const quiet = run(300)
  const delayed = run(229)
  assert.ok(
    delayed.some((v, i) => v !== quiet[i]),
    "the crossing survives a 100 ms frame",
  )
  const retained = run(232)
  assert.ok(
    delayed.every((v, i) => v === retained[i]),
    "one impulse on the first retained step",
  )
  const expired = run(10)
  assert.ok(
    expired.every((v, i) => v === quiet[i]),
    "expired crossings stay silent",
  )
})

test("a splash falls back to its world-space ring when its wave grid is lost", () => {
  const shoal = new THREE.DataTexture(new Uint8Array(4), 2, 2, THREE.RedFormat)
  const water = waterSurface(shoal)
  const eye = new THREE.Vector3(0, 2.5, 0)
  const entry = new THREE.Vector3(0, 0, 1430)
  const { splashes, simulatedSplashes } = water.uniforms
  water.update(1, eye, entry, 0)
  water.splash(0, 12, 1, 0.8, 1.95)
  water.splash(0, 23, 1, 1.5, 1.95)
  const active = () => Array.from(simulatedSplashes.value.slice(0, 2))
  assert.deepEqual(active(), [0, 1])
  water.update(1.1, eye.setZ(5), entry, 0)
  assert.deepEqual(active(), [0, 1], "overlapping water remains simulated")
  water.update(1.2, eye.setZ(12), entry, 0)
  water.update(1.3, eye.setZ(0), entry, 0)
  assert.deepEqual(active(), [0, 0], "entering the patch does not recreate the impulse")
  water.splash(0, 14, 1.3, 0.9, 1.95)
  assert.equal(simulatedSplashes.value[0], 1)
  water.update(1.4, eye.setY(4.5), entry, 0)
  assert.equal(simulatedSplashes.value[0], 0)
  assert.deepEqual(splashes.value[0].toArray(), [0, 14, 1.3, 0.9])
})

test("a newly attached river refreshes the bed even under a stationary camera", () => {
  const shoal = new THREE.DataTexture(new Uint8Array(4), 2, 2, THREE.RedFormat)
  const water = waterSurface(shoal)
  const eye = new THREE.Vector3(0, 2.5, 0)
  const entry = new THREE.Vector3(0, 0, 80)
  const river = { waterDepth: (x: number) => (x < 0 ? 0 : 1), wakes: [], ripples: [] }
  water.update(1, eye, entry, 0)
  assert.equal(water.impact(-1, 11, 1), true)
  water.update(2, eye, entry, 0, river)
  assert.equal(water.impact(-1, 11, 1), false)
  assert.equal(water.impact(1, 11, 1), true)
  water.update(3, eye, entry.setX(2), 0, river)
  assert.equal(water.impact(1, 11, 1), false)
})

test("drainage, sediment transport and bedrock vary through the basin", () => {
  assert.equal(valleySite(14, -43, -0.1, 0).plant, null)
  assert.equal(valleySite(14, -43, 0.21, 0.93).plant, null)
  assert.equal(valleySite(14, -43, 0.14, 0.08).plant, "willow")
  assert.equal(valleySite(14, -43, 0.61, 0.08).plant, "alder")
  assert.equal(valleySite(-95, 981, 0.68, 0.07).plant, "aspen")
  assert.equal(valleySite(45, 448, 2, 0.46).plant, "pine")
  assert.ok(valleySite(14, -43, 0.21, 0.04).cover > valleySite(14, 1240, 0.21, 0.04).cover)
  assert.ok(depositAt(0, -40, 0.1).wear > depositAt(0, 1240, 0.1).wear)
  assert.ok(depositAt(0, 100, 0.1).wear > depositAt(0, 100, 1.1).wear)
  const units = new Set(Array.from({ length: 160 }, (_, i) => depositAt(23, 10 * i - 140, 0).rock))
  assert.deepEqual(units, new Set(["granite", "hornfels", "marble"]))
})

test("the moraine constricts the lower end of the braided outwash plain", () => {
  const forest = new THREE.Vector3(-165, 23, 790)
  const original = forest.clone()
  spreadBank(forest)
  assert.ok(original.equals(forest))
  assert.ok(floodplainHeight(-143, 841) < 0)
  for (const side of [-1, 1]) {
    assert.ok(floodplainHeight(-143 + side * 22, 841) > 2)
    const slope = new THREE.Vector3(-83 + side * 22, riverLevel(1000) + 20, 1000)
    spreadBank(slope)
    assert.ok((slope.x + 83) * side > 120)
    assert.ok(slope.y - riverLevel(1000) < 3)
  }
  for (const [z, expected] of [
    [906, 1],
    [1016, 4],
    [1045, 3],
  ]) {
    let channels = 0,
      wet = false
    for (let x = -180; x < 5; x += 0.25) {
      const h = floodplainHeight(x, z)
      assert.ok(h < 0.8, "low relief across the floodplain")
      if (h < 0 && !wet) channels++
      wet = h < 0
    }
    assert.equal(channels, expected)
  }
})

test("the meltwater channel feeds a widening fan before reaching the flatter plain", () => {
  const span = (z: number) => {
    const water = []
    for (let x = -120; x < 70; x += 0.25) if (floodplainHeight(x, z) < 0) water.push(x)
    return water[water.length - 1] - water[0]
  }
  assert.ok(span(1240) < 12)
  assert.ok(span(1190) > 32 && span(1190) < 52)
  assert.ok(span(1110) > 95)
  const climb = (z: number) => riverLevel(z + 50) - riverLevel(z)
  assert.ok(climb(1250) > climb(1140) && climb(1140) > climb(1000))
})

test("iris roots meet the triangulated bars and leave two open channels at the fork", async () => {
  const geometry = new THREE.PlaneGeometry(40, 1150, RIVER_COLUMNS, 290)
  geometry.translate(-83, -577.6, 0)
  const template = new THREE.Mesh(geometry)
  template.rotation.x = -Math.PI / 2 - Math.atan(0.006)
  template.updateMatrix()
  const bed = new THREE.Mesh(geometry.clone())
  const { shore, barHeight, waterDepth, marsh, banks } = await buildShore(template, bed)
  assert.ok(waterDepth(-83, 70) > 0 && waterDepth(-60, 70) < 0)
  assert.ok(waterDepth(-75, 1010) > 0 && waterDepth(-75, 1010) === -barHeight(-75, 1010))
  const water = geometry.getAttribute("position")
  const row = 252 * (RIVER_COLUMNS + 1)
  assert.ok(water.getX(row + RIVER_COLUMNS) - water.getX(row) > 250)
  assert.equal(water.getX(row), bed.geometry.getAttribute("position").getX(row))
  const vertices = shore.geometry.getAttribute("position")
  const index = shore.geometry.index!
  // Both triangles of the last dry-bar cells, including the coarse grid.
  const centre = new THREE.Vector3(),
    vertex = new THREE.Vector3()
  for (let i = index.count - 6000; i < index.count; i += 3) {
    centre.set(0, 0, 0)
    for (let k = 0; k < 3; k++) centre.add(vertex.fromBufferAttribute(vertices, index.getX(i + k)))
    centre.divideScalar(3)
    assert.ok(Math.abs(centre.y - riverLevel(centre.z) - barHeight(centre.x, centre.z)) < 1e-5)
  }
  const light = {
    uWeather: { value: new THREE.Vector3() },
    uTwilight: { value: new THREE.Vector3(0, 0, 1) },
  }
  const { meadow, reeds, rushes, showRushes, showIrises } = await buildIrises(
    { value: 0 },
    barHeight,
    marsh,
    banks,
    light,
  )
  assert.equal(reeds.material.uniforms.uTwilight, light.uTwilight)
  assert.equal(rushes.material.uniforms.uWeather, light.uWeather)
  showRushes(120)
  assert.ok(rushes.count > 0 && rushes.count < rushes.instanceMatrix.count)
  showRushes(856)
  assert.ok(rushes.count > 0, "rushes break up the edge of the upper bars")
  for (const p of banks) {
    if (p.z < 833) continue
    assert.ok(Math.abs(p.y - riverLevel(p.z) - barHeight(p.x, p.z)) < 0.001)
  }
  showRushes(945)
  assert.equal(rushes.count, 0)
  assert.ok(marsh.some((p) => p.x < -10) && marsh.some((p) => p.x > 10))
  assert.ok(
    marsh.every((p) => p.z < 0 && Math.abs(p.x) > 4),
    "open path through the delta",
  )
  assert.ok(reeds.count === marsh.length && reeds.count <= reeds.instanceMatrix.count)
  const pose = new THREE.Matrix4(),
    foot = new THREE.Vector3()
  const riparian = await streamBanks(shore.geometry, { value: 0 }, { value: null }, light, () => {})
  const kinds = new Set<string>()
  let delta = 0,
    plain = 0
  for (const stand of riparian.children as THREE.InstancedMesh[]) {
    const uniforms = (stand.material as THREE.ShaderMaterial).uniforms
    assert.equal(uniforms.uWeather, light.uWeather)
    assert.equal(uniforms.uTwilight, light.uTwilight)
    kinds.add(stand.name)
    for (let i = 0; i < stand.count; i++) {
      stand.getMatrixAt(i, pose)
      const { x, y, z } = foot.setFromMatrixPosition(pose)
      const h = y - riverLevel(z)
      assert.ok(h >= 0.055 - 1e-5 && Math.hypot(x + 76, z - 1007) > 14.99)
      if (z < 0) {
        assert.ok(Math.abs(x) > 4.99)
        if (stand.name === "willow-stand" || stand.name === "alder-stand") delta++
      }
      if (z > 900 && z < 1070 && Math.abs(x + 83) < 70) {
        assert.ok(
          Math.abs(h - barHeight(x, z)) < 0.001,
          "root meets the actual floodplain triangle",
        )
        plain++
      }
    }
  }
  assert.deepEqual(kinds, new Set(["willow-stand", "alder-stand", "aspen-stand", "pine-stand"]))
  assert.ok(delta > 40 && plain > 60, "wet shrubs at the inlet and groves on the dry bars")
  for (const name of ["iris-foreground", "iris-drift", "river-sedge", "pool-sedge"]) {
    const mesh = meadow.getObjectByName(name) as THREE.InstancedMesh
    assert.ok(mesh.count > 0 && mesh.count <= mesh.instanceMatrix.count)
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, pose)
      foot.setFromMatrixPosition(pose)
      const h = barHeight(foot.x, foot.z)
      assert.ok(h > (name.endsWith("-sedge") ? -0.1 : 0))
      assert.ok(Math.abs(foot.y - riverLevel(foot.z) - h + 0.035) < 0.001)
    }
  }
  const close = meadow.getObjectByName("iris-foreground") as THREE.InstancedMesh
  const simple = meadow.getObjectByName("iris-foreground-distant") as THREE.InstancedMesh
  const total = close.count
  const reflected = new THREE.Matrix4()
  const a = new THREE.Color(),
    b = new THREE.Color()
  for (let i = 0; i < total; i++) {
    close.getMatrixAt(i, pose)
    simple.getMatrixAt(total - 1 - i, reflected)
    close.getColorAt(i, a)
    simple.getColorAt(total - 1 - i, b)
    assert.ok(pose.equals(reflected) && a.equals(b))
  }
  for (const z of [958, 974.5, 991, 974.5, 958]) {
    showIrises(z, true)
    assert.deepEqual([close.count, simple.count], [0, total])
    showIrises(z)
    assert.equal(close.count, z === 958 ? 0 : z === 991 ? total : Math.round(total / 2))
    assert.equal(close.count + simple.count, total)
  }
  let channels = 0,
    wet = false
  for (let x = -87; x < -64; x += 0.1) {
    const below = barHeight(x, 1016) < 0
    if (below && !wet) channels++
    wet = below
  }
  assert.equal(channels, 2)
})

test("pool wildlife follows the light and precipitation without leaving wakes behind", () => {
  const uTwilight = { value: new THREE.Vector3(0, 0, 1) }
  const uWeather = { value: new THREE.Vector3() }
  const pool = riverPool({ value: 4.1 }, { uTwilight, uWeather })
  const visible = (name: string) => pool.animals.filter((a) => a.name === name && a.visible)
  pool.update(1000)
  assert.ok(pool.ducks.every((duck) => duck.visible))
  assert.equal(visible("rainbow-trout").length, 1)
  assert.ok(pool.ripples[0].z > 0)
  assert.equal(visible("bank-fireflies").length, 0)
  uTwilight.value.y = 1
  pool.update(1000)
  assert.equal(visible("bank-fireflies").length, 1)
  assert.ok(pool.ducks.every((duck) => !duck.visible))
  assert.ok(pool.wakes.every((wake) => wake.lengthSq() === 0))
  assert.ok(pool.ripples.every((ring) => ring.z < 0))
  uWeather.value.set(0.73, 0.55, 0)
  pool.update(1000)
  assert.equal(visible("bank-fireflies").length, 0)
  assert.equal(visible("pond-frog").length, 2)
  for (const frog of visible("pond-frog")) {
    const { x, y, z } = frog.position
    assert.ok(floodplainHeight(x, z) < -0.1)
    assert.ok(Math.abs(y - riverLevel(z)) < 0.01)
  }
  uWeather.value.set(0.53, 0, 1)
  pool.update(1000)
  assert.deepEqual(
    pool.animals.filter((a) => a.visible),
    pool.ducks,
  )
  pool.update(600)
  assert.ok(pool.animals.every((a) => !a.visible))
})

test("the pool contains both orbits, with tangent wakes and ripples at water crossings", () => {
  const clock = { value: 0 }
  const trout = rainbowTrout(clock)
  const duck = mallard(true),
    wake = new THREE.Vector4()
  const neck = duck.getObjectByName("mallard-neck")!
  paddle(duck, wake, 0, 0)
  const raised = neck.quaternion.clone()
  paddle(duck, wake, (Math.PI / 2 - 0.57) / 0.83, 0)
  assert.ok(neck.rotation.z < -0.9)
  paddle(duck, wake, 0, 0)
  assert.ok(raised.equals(neck.quaternion))
  for (let i = 0; i < 600; i++) {
    const t = i / 10
    clock.value = t
    trout.update()
    const { x, y, z } = trout.fish.position
    assert.ok(y > riverLevel(z) + floodplainHeight(x, z))
    paddle(duck, wake, t - 0.001, 0)
    const previous = duck.position.clone()
    paddle(duck, wake, t + 0.001, 0)
    const delta = duck.position.clone().sub(previous)
    paddle(duck, wake, t, 0)
    assert.ok(floodplainHeight(wake.x, wake.y) < -0.1)
    assert.ok((delta.x * wake.z + delta.z * wake.w) / Math.hypot(delta.x, delta.z) > 0.9999)
    const bill = new THREE.Vector3(1, 0, 0).applyQuaternion(duck.quaternion)
    assert.ok(Math.abs(bill.x * wake.w - bill.z * wake.z) < 1e-9)
    const a = delta
      .addScaledVector(previous, 2)
      .addScaledVector(duck.position, -2)
      .divideScalar(0.001 ** 2)
    const lean = duck.rotation.x - 0.037 * Math.cos((3.8 * t + 0.4 * Math.sin(0.76 * t)) * 0.5)
    assert.ok(Math.abs(wake.z * a.z - wake.w * a.x - 9.81 * Math.tan(lean)) < 1e-6)
  }
  const sample = (t: number) => {
    clock.value = t
    trout.update()
    return trout.fish.position.clone()
  }
  const peak = sample(4.1)
  const heights = new Set<number>(),
    spacing = new Set<number>()
  let previousPeak = 4.1
  for (let i = 1; i <= 24; i++) {
    const boundary = 9.3 * i
    assert.ok(sample(boundary - 0.0001).distanceTo(sample(boundary + 0.0001)) < 0.0002)
    const t = boundary + 4.65
    sample(t)
    const apex = t - (trout.ripples[0].z + trout.ripples[1].z) / 2
    const high = sample(apex)
    heights.add(Math.round((high.y - riverLevel(high.z)) * 100))
    spacing.add(Math.round(apex - previousPeak))
    previousPeak = apex
    const ddy = sample(apex - 0.05).y + sample(apex + 0.05).y - 2 * high.y
    assert.ok(Math.abs(ddy / 0.05 ** 2 + 9.81) < 1e-6)
    for (const j of [0, 1]) {
      sample(apex)
      const ring = trout.ripples[j]
      const hit = sample(apex - ring.z)
      assert.ok(Math.abs(hit.y - riverLevel(hit.z)) < 1e-7)
      assert.ok(Math.hypot(hit.x - ring.x, hit.z - ring.y, ring.z) < 1e-7)
    }
  }
  assert.ok(heights.size > 10 && spacing.size > 4)
  assert.deepEqual(sample(4.1), peak)
  for (const t of [0, 3.31, 3.54, 3.78, 3.99, 4.28, 4.42, 4.73, 4.89, 8.75]) {
    const tangent = sample(t + 0.0001)
      .sub(sample(t - 0.0001))
      .normalize()
    sample(t)
    const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(trout.fish.quaternion)
    assert.ok(
      forward.dot(tangent) > 0.99999,
      "fish follows the tangent above and below the surface",
    )
  }
  const acceleration = sample(4).y + sample(4.2).y - 2 * peak.y
  assert.ok(Math.abs(acceleration / 0.01 + 9.81) < 1e-6)
  for (const [i, sign] of [-1, 1].entries()) {
    const hit = sample(4.1 + sign * Math.sqrt((2 * (peak.y - riverLevel(peak.z))) / 9.81))
    const ripple = trout.ripples[i]
    assert.ok(Math.abs(hit.y - riverLevel(hit.z)) < 1e-6)
    assert.ok(Math.hypot(hit.x - ripple.x, hit.z - ripple.y, ripple.z) < 1e-6)
  }
})

test("gravel fans meet the sloping water, expose dry ground and sit above a submerged bed", async () => {
  const geometry = new THREE.PlaneGeometry(32, 1150, RIVER_COLUMNS, 290)
  geometry.translate(0, -577.6, 0)
  const template = new THREE.Mesh(geometry)
  template.rotation.x = -Math.PI / 2 - Math.atan(0.006)
  template.updateMatrix()
  const bed = new THREE.Mesh(geometry.clone())
  const { shore, pebbles, showStones, headlands, contact, waterDepth } = await buildShore(
    template,
    bed,
  )
  // Sample the two sides of the delta's triangle diagonal at the waterline.
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0))
  for (const x of [12.72, 12.81, 29.47]) {
    ray.ray.origin.set(x, 5, -46.59)
    const { point } = ray.intersectObject(shore, false)[0]
    assert.ok(Math.abs(waterDepth(x, point.z) + point.y) < 1e-5, "depth follows the triangle")
  }
  const fractured = pebbles.geometry.getAttribute("position")
  const worn = pebbles.geometry.getAttribute("wornPosition")
  assert.equal(fractured.count, worn.count)
  assert.notDeepEqual(fractured.array, worn.array)
  for (const key of ["normal", "wornNormal"]) {
    const normals = pebbles.geometry.getAttribute(key)
    for (let i = 0; i < normals.count; i++) {
      const n = new THREE.Vector3().fromBufferAttribute(normals, i)
      assert.ok(Math.abs(n.length() - 1) < 1e-6)
      assert.ok(n.dot(new THREE.Vector3().fromBufferAttribute(fractured, i)) > 0)
    }
  }
  assert.ok(contact.image.data)
  assert.ok(contact.image.data.some((value) => value > 100))
  assert.equal(contact.image.data[320 * 1024 + 768], 0)
  assert.ok(headlands.some((p) => p.x < 0) && headlands.some((p) => p.x > 0))
  const eye = new THREE.Vector3(0, 3, 990)
  const drawn = () => shore.geometry.groups.reduce((sum, group) => sum + group.count, 0)
  showStones(new THREE.Vector3(0, 3, 120))
  const lowerBank = drawn()
  assert.equal(shore.geometry.groups.length, 2)
  showStones(new THREE.Vector3(0, 3, -40))
  assert.equal(shore.geometry.groups.length, 3, "the delta returns when travelling back")
  assert.ok(drawn() > lowerBank && drawn() < shore.geometry.index!.count)
  showStones(eye)
  assert.equal(shore.geometry.groups.length, 3, "both banks and the upper plain")
  const index = shore.geometry.index!
  assert.ok(drawn() < index.count / 2)
  assert.ok(pebbles.count > 0 && pebbles.count < pebbles.instanceMatrix.count)
  for (const attr of [
    pebbles.instanceMatrix,
    pebbles.instanceColor!,
    pebbles.geometry.getAttribute("wear") as THREE.InstancedBufferAttribute,
  ])
    assert.deepEqual(attr.updateRanges, [{ start: 0, count: pebbles.count * attr.itemSize }])
  const p = shore.geometry.getAttribute("position")
  // At the upper pool all omitted triangles must lie strictly behind the
  // camera, including the margin needed before the next visibility update.
  let cursor = 0
  for (const { start, count } of shore.geometry.groups) {
    assert.ok(start >= cursor && count > 0 && count % 3 === 0)
    while (cursor < start) assert.ok(p.getZ(index.getX(cursor++)) < eye.z - 1.5)
    cursor = start + count
  }
  assert.equal(cursor, index.count)
  let edge = 0,
    wet = 0,
    dry = 0
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i)
    if (z < -80) continue
    const above = p.getY(i) - riverLevel(z)
    if (Math.abs(above) < 0.025) edge++
    if (above < -0.2) wet++
    if (above > 0.25) dry++
  }
  assert.ok(edge > 300 && dry > 1000 && wet > 1000)
  const gravel = new THREE.Matrix4()
  let exposed = 0
  for (let i = 0; i < pebbles.count; i++) {
    pebbles.getMatrixAt(i, gravel)
    const point = new THREE.Vector3().setFromMatrixPosition(gravel)
    assert.ok(point.distanceTo(eye) <= 110 && point.z >= eye.z - 4)
    const { y, z } = point
    if (y > riverLevel(z)) exposed++
  }
  assert.ok(exposed > pebbles.count * 0.4)
  showStones(new THREE.Vector3(0, 10, -600))
  assert.equal(pebbles.count, 0)
  assert.ok(drawn() > lowerBank)
  const bottom = bed.geometry.getAttribute("position")
  const surface = geometry.getAttribute("position")
  let deepest = 0
  for (let i = 0; i < bottom.count; i++) {
    const depth = surface.getZ(i) - bottom.getZ(i)
    assert.ok(depth > 0)
    deepest = Math.max(deepest, depth)
  }
  assert.ok(deepest > 1.4)
})

const assetRoot = new URL("../public/home-river/", import.meta.url)
const manifest = JSON.parse(readFileSync(new URL("manifest.json", assetRoot), "utf8")) as {
  world: string
  files: { file: string; bytes: number; sha256: string }[]
}

test("published river is self-contained, content-addressed and within the static asset budget", () => {
  let total = 0
  for (const file of manifest.files) {
    const data = readFileSync(new URL(file.file, assetRoot))
    assert.equal(data.length, file.bytes)
    assert.equal(createHash("sha256").update(data).digest("hex"), file.sha256)
    assert.ok(file.file.includes(file.sha256.slice(0, 12)))
    assert.ok(data.length < 25 * 1024 * 1024)
    assert.ok(!/atlas\.bin|source|8k/.test(file.file))
    total += data.length
  }
  assert.ok(total < 12 * 1024 * 1024)
  const notice = readFileSync(new URL("NOTICE.txt", assetRoot), "utf8")
  assert.ok(notice.includes("Maksymilian Dendura") && notice.includes("CC0"))
  assert.ok(notice.includes("CC BY-SA 3.0"))
})

test("packed tree instances decode correctly and retain real placements on both riverbanks", async () => {
  await MeshoptDecoder.ready
  const data = readFileSync(new URL(manifest.world, assetRoot))
  const length = data.readUInt32LE(12)
  const binary = data.subarray(28 + length)
  const asset = JSON.parse(data.subarray(20, 20 + length).toString("utf8")) as {
    nodes: {
      mesh?: number
      children?: number[]
      matrix?: number[]
      translation?: number[]
      rotation?: number[]
      scale?: number[]
      extensions?: { EXT_mesh_gpu_instancing?: { attributes: { TRANSLATION: number } } }
    }[]
    meshes: { primitives: { material: number }[] }[]
    materials: {
      alphaMode?: string
      extensions?: { KHR_materials_unlit?: object }
      pbrMetallicRoughness?: { baseColorTexture?: { index: number } }
    }[]
    textures: { sampler: number; extensions: { EXT_texture_webp: { source: number } } }[]
    samplers: object[]
    images: { mimeType: string; bufferView: number }[]
    accessors: {
      bufferView: number
      byteOffset?: number
      count: number
      componentType: number
      type: string
    }[]
    bufferViews: {
      byteOffset?: number
      byteLength: number
      byteStride?: number
      extensions?: {
        EXT_meshopt_compression?: {
          byteOffset: number
          byteLength: number
          byteStride: number
          count: number
          mode: "ATTRIBUTES" | "TRIANGLES" | "INDICES"
        }
      }
    }[]
    scenes: { nodes: number[] }[]
  }
  assert.equal(asset.images.length, 2)
  assert.equal(asset.textures.length, 2)
  const cutouts = new Set<number>()
  for (const material of asset.materials) {
    assert.ok(!("normalTexture" in material))
    const pbr = material.pbrMetallicRoughness
    if (!pbr) continue
    assert.ok(!("metallicRoughnessTexture" in pbr))
    if (!pbr.baseColorTexture) continue
    assert.equal(material.alphaMode, "MASK")
    const texture = asset.textures[pbr.baseColorTexture.index]
    assert.ok(asset.samplers[texture.sampler])
    const image = asset.images[texture.extensions.EXT_texture_webp.source]
    assert.equal(image.mimeType, "image/webp")
    const view = asset.bufferViews[image.bufferView]
    const offset = view.byteOffset ?? 0
    assert.ok(offset + view.byteLength <= binary.length)
    assert.equal(binary.toString("ascii", offset + 8, offset + 12), "WEBP")
    cutouts.add(image.bufferView)
  }
  assert.equal(cutouts.size, 2)
  const decoded = new Map<number, Uint8Array>()
  function buffer(index: number) {
    if (decoded.has(index)) return decoded.get(index)!
    const view = asset.bufferViews[index],
      compressed = view.extensions?.EXT_meshopt_compression
    const bytes = new Uint8Array(view.byteLength)
    if (compressed) {
      assert.ok(compressed.byteOffset + compressed.byteLength <= binary.length)
      MeshoptDecoder.decodeGltfBuffer(
        bytes,
        compressed.count,
        compressed.byteStride,
        binary.subarray(compressed.byteOffset, compressed.byteOffset + compressed.byteLength),
        compressed.mode,
      )
    } else
      bytes.set(binary.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength))
    decoded.set(index, bytes)
    return bytes
  }
  const farMaterial = asset.materials.findIndex(
    (material) =>
      material.extensions?.KHR_materials_unlit && material.pbrMetallicRoughness?.baseColorTexture,
  )
  assert.ok(farMaterial >= 0)
  let trees = 0,
    nearLeft = 0,
    nearRight = 0
  function visit(index: number, parent: THREE.Matrix4) {
    const node = asset.nodes[index]
    const matrix = node.matrix
      ? new THREE.Matrix4().fromArray(node.matrix)
      : new THREE.Matrix4().compose(
          new THREE.Vector3().fromArray(node.translation || [0, 0, 0]),
          new THREE.Quaternion().fromArray(node.rotation || [0, 0, 0, 1]),
          new THREE.Vector3().fromArray(node.scale || [1, 1, 1]),
        )
    matrix.premultiply(parent)
    const instances = node.extensions?.EXT_mesh_gpu_instancing
    if (
      instances &&
      node.mesh !== undefined &&
      asset.meshes[node.mesh].primitives.some((p) => p.material === farMaterial)
    ) {
      const accessor = asset.accessors[instances.attributes.TRANSLATION]
      assert.equal(accessor.componentType, 5126)
      assert.equal(accessor.type, "VEC3")
      const bytes = buffer(accessor.bufferView)
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      const stride = asset.bufferViews[accessor.bufferView].byteStride || 12
      trees += accessor.count
      for (let i = 0; i < accessor.count; i++) {
        const offset = (accessor.byteOffset || 0) + i * stride
        const point = new THREE.Vector3(
          view.getFloat32(offset, true),
          view.getFloat32(offset + 4, true),
          view.getFloat32(offset + 8, true),
        ).applyMatrix4(matrix)
        assert.ok(point.toArray().every(Number.isFinite))
        assert.ok(point.z >= 12 && point.z <= 1453)
        if (point.z < 50 && point.x < -5) nearLeft++
        if (point.z < 50 && point.x > 5) nearRight++
      }
    }
    for (const child of node.children || []) visit(child, matrix)
  }
  for (const index of asset.scenes[0].nodes) visit(index, new THREE.Matrix4())
  assert.equal(trees, 12480)
  assert.ok(nearLeft > 40 && nearRight > 40)
})
