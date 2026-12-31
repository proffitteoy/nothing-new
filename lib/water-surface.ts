import * as THREE from "three"
import { RIVER_SHORE_START, riverLevel } from "./river-shore"

const size = 128
const dx = 0.14
const gravity = 9.81
export const MAX_SPLASHES = 6

// Hydrostatic, depth-averaged Navier–Stokes on a staggered grid. The lake's
// deep-water spectrum still supplies wavelengths shorter than a few cells.
// Elevation is at cell centres, u and v on the +x and +z faces respectively.
export function waterSurface(shoal: THREE.DataTexture) {
  const field = () => new Float32Array(size * size)
  const depth = field(),
    eta = field()
  const rowFlux = new Float32Array(size)
  let u = field(),
    v = field(),
    nextU = field(),
    nextV = field()
  const pixels = new Uint8ClampedArray(size * size * 4)
  const texture = new THREE.DataTexture(new Uint8Array(pixels.buffer), size, size)
  texture.magFilter = texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  const patch = new THREE.Vector4(0, 0, 0, 0)
  const splashes = Array.from({ length: MAX_SPLASHES }, () => new THREE.Vector4(0, 0, 0, 0))
  const simulatedSplashes = new Float32Array(MAX_SPLASHES)
  const sponge = field()
  for (let i = 0; i < sponge.length; i++) {
    const x = i % size,
      z = Math.floor(i / size)
    const edge = Math.min(x, z, size - 1 - x, size - 1 - z)
    sponge[i] = 1 - 0.3 * Math.max(0, 1 - edge / 14) ** 2
  }
  let tick = 0,
    scale = 0,
    originX = 0,
    originZ = 0,
    inlet = 0,
    inletX = 0
  let bed: ((x: number, z: number) => number) | undefined

  // Shift by whole cells. A travelling camera must not carry water with it.
  function place(eye: THREE.Vector3, entry: THREE.Vector3, riverDepth: typeof bed) {
    const height = eye.y - entry.y - riverLevel(eye.z - entry.z)
    const unit = 2 ** Math.round(Math.log2(Math.max(1, height / 2.25)))
    const cell = dx * unit
    const left = Math.round(eye.x / cell) - size / 2
    const bottom = Math.round(eye.z / cell) + 18
    const sx = left - originX,
      sz = bottom - originZ
    // Loading the river can change depths in existing cells at the mouth.
    // Keep distant lake waves intact when the new bed is out of range.
    const bedChanged =
      (originZ + size) * cell > inlet + RIVER_SHORE_START &&
      (bed !== riverDepth || inletX !== entry.x)
    const reset =
      bedChanged ||
      scale !== unit ||
      inlet !== entry.z ||
      Math.max(Math.abs(sx), Math.abs(sz)) >= size
    if (!reset && Math.max(Math.abs(sx), Math.abs(sz)) < 4) return
    if (reset) simulatedSplashes.fill(0)
    else {
      // Only retained cells carry a tap. A later return to the same point
      // must not mute the analytic ring after its impulse has left the grid.
      for (let i = 0; i < splashes.length; i++) {
        const x = splashes[i].x / cell - left
        const z = splashes[i].y / cell - bottom
        if (x < 1 || z < 1 || x >= size - 1 || z >= size - 1) simulatedSplashes[i] = 0
      }
      const offset = sx + size * sz
      for (const a of [depth, eta, u, v]) a.copyWithin(Math.max(0, -offset), Math.max(0, offset))
    }
    originX = left
    originZ = bottom
    scale = unit
    inlet = entry.z
    inletX = entry.x
    bed = riverDepth
    pixels.fill(128)
    patch.set(left * cell, bottom * cell, 1 / (size * cell), reset ? 0 : patch.w)
    const islandScale = inlet / 1430
    const { data, width, height: rows } = shoal.image
    for (let j = 0; j < size; j++) {
      const z = (bottom + j + 0.5) * cell
      const row = Math.floor(z / (2 * islandScale))
      for (let k = 0; k < size; k++) {
        const i = j * size + k
        if (!k || !j || k === size - 1 || j === size - 1) {
          depth[i] = eta[i] = u[i] = v[i] = nextU[i] = nextV[i] = 0
          continue
        }
        if (!reset && k + sx > 0 && k + sx < size - 1 && j + sz > 0 && j + sz < size - 1) continue
        eta[i] = u[i] = v[i] = 0
        const x = (left + k + 0.5) * cell
        const col = Math.floor(x / (2 * islandScale)) + width / 2
        let h = Infinity
        if (data && row >= 0 && row < rows && col >= 0 && col < width)
          h = 10 * islandScale * (1 - data[row * width + col] / 255)
        if (riverDepth && z >= inlet + RIVER_SHORE_START)
          h = Math.min(h, riverDepth(x - entry.x, z - inlet))
        // Only the mobile surface layer participates in short waves.
        depth[i] = h <= 0 ? 0 : Math.min(0.25, Math.max(0.09, h / scale))
      }
    }
  }

  // Trace a short impulse to the target cell, crossing one face at a time.
  // A narrow dry bar can lie entirely inside the radius of a single tap.
  function wetPath(x: number, z: number, k: number, j: number) {
    let col = Math.floor(x),
      row = Math.floor(z)
    const vx = k + 0.5 - x,
      vz = j + 0.5 - z
    const sx = vx > 0 ? 1 : -1,
      sz = vz > 0 ? 1 : -1
    while (col !== k || row !== j) {
      const tx = col === k ? Infinity : (col + (sx > 0 ? 1 : 0) - x) / vx
      const tz = row === j ? Infinity : (row + (sz > 0 ? 1 : 0) - z) / vz
      // At an exact corner the impulse must clear both adjacent cells.
      if (Math.abs(tx - tz) < 1e-8) {
        if (!depth[row * size + col + sx] || !depth[(row + sz) * size + col]) return false
        col += sx
        row += sz
      } else if (tx < tz) col += sx
      else row += sz
      if (!depth[row * size + col]) return false
    }
    return true
  }

  // Compact impulses move water outwards or along a stroke without creating
  // volume. Apply the falloff at the face itself, including sub-cell hits.
  function push(x: number, z: number, radius: number, radial: number, vx = 0, vz = 0) {
    // Distributed wind acts on each wet face independently.
    if (
      radial &&
      (x < 1 ||
        z < 1 ||
        x >= size - 1 ||
        z >= size - 1 ||
        !depth[Math.floor(z) * size + Math.floor(x)])
    )
      return false
    const r2 = radius * radius
    let applied = false
    for (let j = Math.max(1, Math.floor(z - radius)); j <= Math.min(size - 2, z + radius); j++) {
      for (let k = Math.max(1, Math.floor(x - radius)); k <= Math.min(size - 2, x + radius); k++) {
        const i = j * size + k,
          a = k + 0.5 - x,
          b = j + 0.5 - z
        const fx = Math.max(0, 1 - ((a + 0.5) ** 2 + b * b) / r2)
        const fz = Math.max(0, 1 - (a * a + (b + 0.5) ** 2) / r2)
        if (!depth[i] || (!fx && !fz) || (radial && !wetPath(x, z, k, j))) continue
        if (fx && depth[i + 1]) {
          u[i] += fx * fx * ((radial * (a + 0.5)) / radius + vx)
          applied = true
        }
        if (fz && depth[i + size]) {
          v[i] += fz * fz * ((radial * (b + 0.5)) / radius + vz)
          applied = true
        }
      }
    }
    return applied
  }
  function impact(x: number, z: number, strength: number) {
    if (!scale) return false
    return push(
      x / (scale * dx) - originX,
      z / (scale * dx) - originZ,
      3.6,
      strength / scale ** 0.25,
    )
  }

  // Split first-order upwinding into centred transport and numerical
  // diffusion. This keeps all neighbour reads at fixed offsets.
  function upwind(speed: number, left: number, center: number, right: number) {
    return 0.5 * (speed * (right - left) - Math.abs(speed) * (right + left - 2 * center))
  }

  // Equivalent to speed times the total depth on the upstream side.
  function flow(speed: number, h: number, left: number, right: number) {
    return speed * (h + 0.5 * (left + right)) + 0.5 * Math.abs(speed) * (left - right)
  }

  function step(dt: number) {
    const ratio = dt / dx
    const viscosity = (0.004 * ratio) / dx
    const drag = 1 - 0.26 * dt
    rowFlux.fill(0)
    for (let j = 1; j < size - 1; j++) {
      const z = (originZ + j + 0.5) * dx * scale - inlet
      const fall = (riverLevel(z + dx * scale) - riverLevel(z)) / scale
      let leftFlux = 0
      for (let k = 1; k < size - 1; k++) {
        const i = j * size + k
        if (!depth[i]) {
          nextU[i] = nextV[i] = leftFlux = rowFlux[k] = 0
          continue
        }
        const r = i + 1,
          t = i + size
        const a = u[i],
          b = v[i]
        // Upwind momentum advection, hydrostatic pressure, eddy viscosity
        // and bed drag. A dry neighbour closes the shared face.
        const vz = 0.25 * (b + v[r] + v[i - size] + v[r - size])
        const vx = 0.25 * (a + u[t] + u[i - 1] + u[t - 1])
        const advU = upwind(a, u[i - 1], a, u[r]) + upwind(vz, u[i - size], a, u[t])
        const advV = upwind(b, v[i - size], b, v[t]) + upwind(vx, v[i - 1], b, v[r])
        const lapU = u[r] + u[i - 1] + u[t] + u[i - size] - 4 * a
        const lapV = v[r] + v[i - 1] + v[t] + v[i - size] - 4 * b
        const speedX = a * drag + viscosity * lapU - ratio * (advU + gravity * (eta[r] - eta[i]))
        const speedZ =
          b * drag + viscosity * lapV - ratio * (advV + gravity * (eta[t] - eta[i] + fall))
        const hx = Math.min(depth[i], depth[r]),
          hz = Math.min(depth[i], depth[t])
        const damping = sponge[i]
        nextU[i] = hx ? damping * Math.max(-1, Math.min(1, speedX)) : 0
        nextV[i] = hz ? damping * Math.max(-1, Math.min(1, speedZ)) : 0
        // Both faces read only this height and the two ahead of it. Consume
        // incoming fluxes now, keeping just one row for the next sweep.
        const fx = Math.fround(flow(nextU[i], hx, eta[i], eta[r]))
        const fz = Math.fround(flow(nextV[i], hz, eta[i], eta[t]))
        const out = fx - leftFlux + fz - rowFlux[k]
        eta[i] = damping * Math.max(-0.08, Math.min(0.08, eta[i] - ratio * out))
        leftFlux = fx
        rowFlux[k] = fz
      }
    }
    ;[u, nextU] = [nextU, u]
    ;[v, nextV] = [nextV, v]
  }

  return {
    uniforms: {
      surfaceMap: { value: texture },
      surfacePatch: { value: patch },
      splashes: { value: splashes },
      simulatedSplashes: { value: simulatedSplashes },
    },
    impact,
    splash(x: number, z: number, seconds: number, radius: number, strength: number) {
      const drop = splashes.pop()!
      splashes.unshift(drop.set(x, z, seconds, radius))
      simulatedSplashes.copyWithin(1, 0)
      simulatedSplashes[0] = impact(x, z, strength) ? 1 : 0
    },
    update(
      seconds: number,
      eye: THREE.Vector3,
      entry: THREE.Vector3,
      rain: number,
      river?: {
        waterDepth: (x: number, z: number) => number
        wakes: THREE.Vector4[]
        ripples: THREE.Vector3[]
      },
    ) {
      const now = Math.floor(seconds * 60 + 1e-7)
      if (!now || now < tick) {
        scale = patch.w = 0
        simulatedSplashes.fill(0)
        tick = now
        return
      }
      if (now === tick) return
      // Discard stale water after a long absence, and cap the catch-up work.
      const previous = tick
      if (now - previous > 2.1 * 60) scale = 0
      const elapsed = Math.min(3, now - previous)
      tick = now
      place(eye, entry, river?.waterDepth)
      // Froude scaling for the coarser window view. The fastest waves and
      // capped current travel less than half a cell in a fixed step.
      const windScale = 1 / Math.sqrt(scale)
      const dt = windScale / 60
      for (let n = elapsed - 1; n >= 0; n--) {
        let seed = Math.imul(now - n, 2654435761)
        const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
        // Local wind stress and rain excite the same free surface as a tap.
        for (let j = 0; j < 5; j++) {
          const wind = (0.04 + random() * 0.12) * (1 + rain) * windScale
          push(
            size * random(),
            size * random(),
            3 + 5 * random(),
            0,
            wind * (random() - 0.3),
            j % 2 ? -wind : wind,
          )
        }
        for (let j = 0; j < rain * 9; j++) push(size * random(), size * random(), 2, 0.22)
        if (river) {
          for (const wake of river.wakes) {
            if (!wake.z && !wake.w) continue
            const x = (entry.x + wake.x) / (dx * scale) - originX,
              z = (entry.z + wake.y) / (dx * scale) - originZ
            push(x, z, 2.8, 0.072, 0.028 * wake.z, 0.028 * wake.w)
          }
          // Fold a missed crossing into the first retained step, once.
          // Ignore old crossings once the visible fish ring has expired.
          for (const ring of river.ripples) {
            if (ring.z < 0 || ring.z >= 1.65) continue
            const crossing = Math.ceil((seconds - ring.z) * 60 - 1e-7)
            if (crossing > previous && Math.max(crossing, now - elapsed + 1) === now - n)
              impact(entry.x + ring.x, entry.z + ring.y, 1.45)
          }
        }
        step(dt)
      }
      // A single linearly filtered RGBA8 sample gives the surface normal
      // and current in both materials, with no extra render pass.
      for (let i = size + 1; i < eta.length - size - 1; i++) {
        if (!depth[i]) continue
        const l = depth[i - 1] ? eta[i - 1] : eta[i],
          r = depth[i + 1] ? eta[i + 1] : eta[i]
        const b = depth[i - size] ? eta[i - size] : eta[i],
          t = depth[i + size] ? eta[i + size] : eta[i]
        pixels[4 * i] = 128 + ((r - l) * 256) / dx
        pixels[4 * i + 1] = 128 + ((t - b) * 256) / dx
        pixels[4 * i + 2] = 128 + (u[i] + u[i - 1]) * 64
        pixels[4 * i + 3] = 128 + (v[i] + v[i - size]) * 64
      }
      patch.w = Math.min(1, patch.w + elapsed / 16)
      texture.needsUpdate = true
    },
  }
}
