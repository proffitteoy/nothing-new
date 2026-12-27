import * as THREE from "three"
import { outdoorLight, type OutdoorLight } from "./cabin-weather"
import { type floodplainHeight, riverLevel, updateInstances } from "./river-shore"

// A fan of sword leaves, three upright standards and three drooping falls.
// Each row is [distance from stem, height, half-width, ridge, edge colour,
// centre colour]. The pale throat and yellow signal follow the bent petal.
function plant(flowers: boolean, near: boolean) {
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = []
  const paint = new THREE.Color()
  function blade(angle: number, rows: number[][]) {
    const c = Math.cos(angle),
      s = Math.sin(angle)
    const petals = near && rows.length > 3 && rows[0][1] > 0.6
    const ridges = petals ? [-1, -0.65, -0.34, -0.18, 0, 0.18, 0.34, 0.65, 1] : [-1, 0, 1]
    for (const [row, [r, y, w, fold, rim, centre]] of rows.entries()) {
      for (const side of ridges) {
        const i = positions.length / 3
        const edge = Math.abs(side)
        const pleat = petals
          ? Math.sin(15 * side + row * 0.73 + angle) * w * (0.12 + 0.2 * edge)
          : 0
        const radius = r + (petals ? 0.32 * w * edge * edge + pleat * 0.6 : 0)
        positions.push(
          c * radius - s * w * side,
          y + fold * (1 - edge * edge) + pleat,
          s * radius + c * w * side,
        )
        let tint = side ? rim : centre
        if (petals && side && edge < 1) {
          if (centre > 0) tint = edge < 0.3 ? 0xffecb4 : edge < 0.4 ? 0xdad4ff : -0.67
          else tint = (rim * edge + centre * (1 - edge)) * (edge === 0.34 ? 0.56 : 1.1)
        }
        // Negative values give the intensity of the individual iris pigment.
        if (tint < 0) colors.push(tint, 0, 0)
        else paint.setHex(tint).toArray(colors, i * 3)
        const j = i - ridges.length
        if (row && side !== -1) indices.push(j - 1, j, i, j - 1, i, i - 1)
      }
    }
  }
  for (let i = 0; i < (flowers ? 6 : 8); i++) {
    const h = (flowers ? 0.66 : 0.41) * (0.76 + 0.23 * Math.sin(i * 3.8))
    const r = 0.088 + 0.094 * (1 + Math.cos(i * 4.2))
    const a = i * 2.4
    if (!near) {
      const k = positions.length / 3
      positions.push(
        -0.017,
        -0.06,
        0.012,
        0.017,
        -0.06,
        -0.012,
        r * Math.cos(a),
        h,
        r * Math.sin(a),
      )
      for (const color of [0x0f251c, 0x253827, i % 3 ? 0x67834a : 0x9ca54a])
        colors.push(...paint.setHex(color).toArray())
      indices.push(k, k + 1, k + 2)
    } else
      blade(a, [
        [0, -0.055, 0.016, 0, 0x102624, 0x163c38],
        [0.09 * r, 0.43 * h, 0.019, 0.007, 0x215345, 0x54785a],
        [0.44 * r, 0.81 * h, 0.013, 0.006, 0x407e59, 0x8aaa62],
        [r, h, 0, 0, 0x90b36a, 0xc5cd83],
      ])
  }
  if (flowers) {
    if (near) {
      // The first bud opens from a paired green bract on a lateral stalk.
      for (const side of [-1, 1])
        blade(2.89, [
          [0, 0.31, 0.006, 0, 0x315d3a, 0x789e55],
          [0.096, 0.52, 0.005, 0, 0x467858, 0xa6bf7f],
          [0.114, 0.552, 0.014, 0.01 * side, 0x497353, 0x91b05b],
          [0.124, 0.586, 0.013, 0.008 * side, 0x919d72, -0.77],
          [0.133, 0.633, 0.002, 0, -1.14, -1.6],
        ])
    }
    for (const a of [0, Math.PI / 2])
      blade(a, [
        [0, 0, 0.008, 0, 0x314925, 0x4c6b31],
        [0, 0.665, 0.005, 0, 0x749344, 0x93a960],
      ])
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3
      blade(
        a,
        near
          ? [
              [0, 0.65, 0.009, 0.002, -0.42, -0.62],
              [0.044, 0.698, 0.028, 0.016, -0.8, -1.35],
              [0.048, 0.754, 0.04, 0.013, -1.08, -1.54],
              [0.035, 0.779, 0.029, 0.006, -1.75, -1.98],
              [0.022, 0.791, 0.009, 0, -1.92, -1.4],
            ]
          : [
              [0, 0.65, 0.02, 0, -0.5, -1.1],
              [0.057, 0.74, 0.05, 0, -1.1, -1.7],
              [0.023, 0.81, 0.008, 0, -1.7, -2],
            ],
      )
      blade(
        a + Math.PI / 3,
        near
          ? [
              [0, 0.653, 0.009, 0.004, 0xe7e0c9, 0xffca38],
              [0.037, 0.679, 0.018, 0.006, 0xfff3cf, 0xffce2e],
              [0.066, 0.67, 0.035, 0.005, -1.3, 0xffdf66],
              [0.096, 0.651, 0.048, -0.008, -1.09, -1.68],
              [0.112, 0.617, 0.05, -0.01, -1.09, -0.76],
              [0.117, 0.596, 0.033, -0.004, -1.37, -1.18],
              [0.111, 0.592, 0.009, -0.003, -1.75, -1.4],
            ]
          : [
              [0, 0.66, 0.018, 0, -0.72, 0xffdb7b],
              [0.08, 0.674, 0.052, 0, -1.4, -1.6],
              [0.115, 0.593, 0.018, 0, -0.78, -0.67],
            ],
      )
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

export async function buildIrises(
  seconds: { value: number },
  barHeight: typeof floodplainHeight,
  marsh: THREE.Vector3[],
  banks: THREE.Vector3[],
  light: OutdoorLight,
  pause?: () => Promise<void>,
) {
  const meadow = new THREE.Group()
  meadow.name = "iris-floodplain"
  const material = new THREE.ShaderMaterial({
    uniforms: { seconds, ...light },
    side: THREE.DoubleSide,
    vertexColors: true,
    vertexShader: `
      uniform float seconds;
      varying vec3 tint;
      varying float moonEdge;
      void main() {
        vec3 root=instanceMatrix[3].xyz;
        vec3 p=(instanceMatrix*vec4(position,1.)).xyz;
        // Travelling gusts, anchored at the roots. A reflected stem bends
        // exactly as it does above water, independent of camera direction.
        float phase=dot(root.xz,vec2(.63,.41));
        float sway=.074*sin(phase-seconds*1.6)+.033*sin(phase*2.7+seconds*2.3);
        p.xz+=vec2(sway,.44*sway)*position.y*position.y;
        vec4 eye=modelViewMatrix*vec4(p,1.);
        vec3 base=color.r<0.?instanceColor*(-color.r):color;
        vec3 n=mat3(instanceMatrix)*normal;
        float rim=abs(dot(n,normalize(vec3(-.39,.36,.85))))/max(.001,length(n));
        moonEdge=smoothstep(.55,.94,rim)*smoothstep(.53,.76,position.y)
          *(1.-.75*smoothstep(-84.,-70.,root.x))*(1.-smoothstep(14.,49.,-eye.z));
        float diffuse=abs(dot(n,normalize(vec3(-1.22,.94,-.52))))/max(.001,length(n));
        float sun=.92+.18*sin(.72*root.x+.24*root.z)+.14*sin(phase*3.7);
        vec3 light=vec3(.52,.64,.81)+vec3(.85,.73,.54)*diffuse;
        float shade=mix(.19,1.,smoothstep(.01,.53,position.y));
        float haze=.23*smoothstep(7.,56.,-eye.z)+.31*smoothstep(60.,135.,-eye.z);
        if(color.r>=0. && root.z<840.){
          float dry=smoothstep(.18,.65,root.y-.006*max(0.,root.z-2.6));
          float ripeness=.5+.5*sin(phase*1.7+3.1*root.x);
          base*=mix(vec3(.65,.88,.75),vec3(1.46,1.03,.63),dry*(.55+.45*ripeness));
        }
        vec3 lit=base*light*sun*shade;
        // Roll off the sunlit ridges while retaining the folded petal veins.
        vec3 bright=max(lit-.55,0.);
        lit=lit-bright+bright/(1.+2.08*bright);
        tint=mix(lit,vec3(.087,.176,.211),haze);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: `
      ${outdoorLight}
      varying vec3 tint;
      varying float moonEdge;
      void main(){
        gl_FragColor=vec4(outsideColour(tint)*(1.-.36*uWeather.x),1.);
        gl_FragColor.rgb+=vec3(.092,.135,.29)*moonEdge*uTwilight.y*(1.-.78*uWeather.x);
        #include <colorspace_fragment>
      }`,
  })
  let seed = 4639
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const stem = new THREE.Object3D(),
    pigment = new THREE.Color()
  // The camera comes to rest just above this pool. Use the curved riverbank
  // blades here as well, keeping single triangles for the distant flats.
  const blades = plant(false, true)
  const pool = new THREE.InstancedMesh(blades, material, 4096)
  pool.name = "pool-sedge"
  pool.count = 0
  meadow.add(pool)
  for (const [flowers, near] of [
    [true, true],
    [true, false],
    [false, false],
  ]) {
    const plot = new THREE.InstancedMesh(
      plant(flowers, near),
      material,
      near ? 1100 : flowers ? 5500 : 22000,
    )
    plot.name = flowers ? (near ? "iris-foreground" : "iris-drift") : "river-sedge"
    plot.count = 0
    // Thin out across the more exposed outer bars, with small stands in
    // damp hollows beyond the dense patch around the sheltered channel.
    const patches = near
      ? [[1, 10, 10, 0.24]]
      : [
          [-32, 66, 34, flowers ? 0.43 : 0.245],
          [-103, 104, 80, flowers ? 1.25 : 1.06],
        ]
    for (const [outer, [start, end, extent, gap]] of patches.entries()) {
      for (let row = start; row < end; row += gap) {
        await pause?.()
        for (let col = -extent; col < extent; col += gap) {
          const s = row + gap * random(),
            x = -76 + 0.3 * s + col + gap * random(),
            z = 1000 + s
          const close = Math.hypot(x + 76, s) < 10 && s > 1
          if (flowers && close !== near) continue
          const patch =
            Math.sin(0.77 * x + 0.3 * s) +
            Math.cos(0.43 * x - 0.68 * s) +
            0.63 * Math.sin(1.97 * x + s)
          const radius = Math.hypot(col + 3 * Math.sin(0.27 * s), 0.61 * (s - 10))
          const drift = THREE.MathUtils.smoothstep(radius - patch * 2, 10, 28)
          const density = outer
            ? (flowers ? -0.055 : 0.51) + 0.27 * (patch + Math.sin(s * 0.19 - x * 0.12))
            : flowers
              ? 0.53 + 0.35 * patch
              : close
                ? 1
                : 0.43
          if (random() > density * (outer ? drift : 1 - drift)) continue
          const h = barHeight(x, z)
          if (outer && (h > (flowers ? 0.54 : 0.65) || h < 0.19)) continue
          if (h < (flowers ? 0.025 + 0.16 * drift : -0.095 + drift * 0.17)) continue
          const scale = flowers ? 0.76 + 0.58 * random() : 0.48 + 0.93 * random()
          const stand = !flowers && Math.hypot(x + 74, z - 1007) < 7.5 ? pool : plot
          if (stand.count === stand.instanceMatrix.count) break
          stem.position.set(x, riverLevel(z) + h - 0.035, z)
          stem.rotation.set(0, 6.28 * random(), (random() - 0.5) * 0.38, "YXZ")
          stem.scale.setScalar(scale * (outer ? (flowers ? 1.19 : 1.86) : 1))
          stem.updateMatrix()
          stand.setMatrixAt(stand.count, stem.matrix)
          const shade =
            Math.sin(0.74 * x - 0.4 * s) + 0.74 * Math.sin(1.76 * s + x) + 0.65 * random()
          pigment.setHex(
            shade > 1.99 ? 0xf4f2ff : shade > 1.09 ? 0xb6a6f3 : shade > -0.14 ? 0x6654c7 : 0x36499d,
          )
          stand.setColorAt(stand.count++, pigment)
        }
      }
    }
    meadow.add(plot)
  }
  // Stems were planted in upstream order. Complementary prefixes of two
  // static buffers open the detailed petals a row at a time in either direction.
  const close = meadow.getObjectByName("iris-foreground") as THREE.InstancedMesh
  const drift = meadow.getObjectByName("iris-drift") as THREE.InstancedMesh
  const total = close.count
  const simple = new THREE.InstancedMesh(drift.geometry, material, total)
  simple.name = "iris-foreground-distant"
  for (let i = 0; i < total; i++) {
    close.getMatrixAt(i, stem.matrix)
    close.getColorAt(i, pigment)
    simple.setMatrixAt(total - 1 - i, stem.matrix)
    simple.setColorAt(total - 1 - i, pigment)
  }
  // Bounds must include every stem even when the first draw has count zero.
  close.computeBoundingSphere()
  simple.computeBoundingSphere()
  simple.count = 0
  meadow.add(simple)
  function showIrises(z: number, reflected = false) {
    close.count = reflected ? 0 : Math.round(total * THREE.MathUtils.smoothstep(z, 958, 991))
    simple.count = total - close.count
  }
  // Reuse the sedge geometry for taller, denser stands at the lake mouth.
  const sedge = meadow.getObjectByName("river-sedge") as THREE.InstancedMesh
  const reeds = new THREE.InstancedMesh(sedge.geometry, material, marsh.length)
  reeds.name = "river-mouth-reeds"
  for (const [i, root] of marsh.entries()) {
    stem.position.copy(root)
    stem.position.x += (random() - 0.5) * 0.25
    stem.position.y -= 0.075
    stem.position.z += (random() - 0.5) * 0.25
    stem.rotation.set(0, 6.28 * random(), (random() - 0.5) * 0.17)
    stem.scale.set(1.75, 1.36 + 1.43 * random() + 0.36 * Math.sin(root.z * 0.76), 1.75)
    stem.updateMatrix()
    reeds.setMatrixAt(i, stem.matrix)
    reeds.setColorAt(i, pigment.setHex(0x92a842))
  }
  // Draw a short stretch of bank around the camera, sharing one set of
  // folded blades across all clumps. Roots are on the triangulated shore.
  const rushes = new THREE.InstancedMesh(blades, material, banks.length)
  rushes.name = "bank-rushes"
  rushes.frustumCulled = false
  rushes.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  rushes.count = 0
  rushes.setColorAt(0, pigment)
  function showRushes(z: number) {
    let count = 0
    for (const root of banks) {
      if (root.z < z - 3 || root.z > z + 88) continue
      stem.position.copy(root)
      stem.position.y -= 0.045
      stem.rotation.set(0, root.x * 5.6 + root.z * 13.6, 0.24 * Math.cos(root.x * 5))
      const dry = THREE.MathUtils.smoothstep(root.y - riverLevel(root.z), 0.18, 0.86)
      const size =
        (1.31 + 0.53 * Math.sin(root.x * 26) + 0.39 * Math.sin(0.78 * root.z)) *
        (1 - THREE.MathUtils.smoothstep(root.z - z, 60, 88))
      stem.scale.set(1 + 0.49 * dry, 1 - 0.47 * dry, 1 + 0.49 * dry).multiplyScalar(size)
      stem.updateMatrix()
      rushes.setMatrixAt(count++, stem.matrix)
    }
    updateInstances(rushes, count)
  }
  return { meadow, reeds, rushes, showRushes, showIrises }
}
