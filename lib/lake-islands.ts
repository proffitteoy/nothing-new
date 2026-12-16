import * as THREE from "three"
import { LAKE_LEVEL } from "./world-camera"

// Islands and airborne wildlife have their own lighting. Keep one program
// across the studio, open lake and valley, even when the light count changes.
export function lakeMaterial(
  vertexShader: string,
  fragmentShader: string,
  seconds?: { value: number },
) {
  const linear = { value: false }
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    uniforms: seconds ? { linear, seconds } : { linear },
    vertexShader: `precision highp float;
      uniform mat4 modelMatrix, viewMatrix, modelViewMatrix, projectionMatrix;
      in vec3 position;
      ${vertexShader}`,
    fragmentShader: `precision highp float;
      uniform vec3 cameraPosition;
      uniform bool linear;
      out vec4 colour;
      #include <colorspace_pars_fragment>
      ${fragmentShader}
      void main(){
        vec4 rgba=vec4(shade(),1.);
        colour=linear?rgba:sRGBTransferOETF(rgba);
      }`,
  })
  material.onBeforeRender = (renderer) => {
    linear.value = renderer.getRenderTarget() !== null
  }
  return material
}

// Small rocky skerries in front of the photographed range. Build them with
// the cabin so that a slow river download cannot change an open-water view.
export async function lakeIslands() {
  const islands = new THREE.Group()
  islands.name = "lake-islands"
  islands.position.y = LAKE_LEVEL
  let seed = 806
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const color = new THREE.Color()
  const stone = new THREE.IcosahedronGeometry(1, 1)
  const vertices = stone.getAttribute("position")
  const material = lakeMaterial(
    `
      in vec3 color;
      out vec3 tint, rock;
      void main(){
        vec4 point=modelMatrix*vec4(position,1.);
        rock=point.xyz;
        tint=color;
        gl_Position=projectionMatrix*viewMatrix*point;
      }`,
    `
      in vec3 tint, rock;
      float hash(vec2 p){
        vec3 seed=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
        seed+=dot(seed,seed.yzx+33.33);
        return fract((seed.x+seed.y)*seed.z);
      }
      float noiseAt(vec2 p){
        vec2 cell=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(cell),hash(cell+vec2(1.,0.)),f.x),
          mix(hash(cell+vec2(0.,1.)),hash(cell+1.),f.x),f.y);
      }
      vec3 shade(){
        vec3 n=normalize(cross(dFdx(rock),dFdy(rock)));
        float sun=max(0.,dot(n,normalize(vec3(-.76,.81,-.42))));
        float range=length(cameraPosition-rock);
        vec2 p=rock.xz+rock.y*vec2(.59,1.8);
        // A coarse mottled canopy and finer speckling along the shore.
        float grain=noiseAt(p*3.8)+.71*noiseAt(p*14.)+.58*noiseAt(p*42.)-1.14;
        grain*=1.-smoothstep(.14,.95,length(fwidth(p)));
        float patchy=noiseAt(p*.56)+.52*noiseAt(p*1.53)-.76;
        vec3 rgb=tint*(vec3(.38,.59,.74)+vec3(1.24,.98,.51)*sun+.28*grain+.24*patchy);
        rgb*=mix(vec3(.32,.52,.71),vec3(1.),smoothstep(.02,.88,rock.y- ${LAKE_LEVEL.toFixed(2)}));
        float air=.57*(1.-exp(-.0006*range));
        return mix(rgb,vec3(.17,.32,.43),air);
      }`,
  )
  // Centre, radius along and across the bank, relief and stand size, in
  // metres at the reference aspect. Keep the central flight path open.
  for (const [cx, cz, rx, rz, height, count] of [
    [55, 142, 31, 19, 6, 22],
    [-46, 289, 22, 9, 2.5, 7],
    [119, 438, 95, 53, 11, 97],
    [-196, 602, 178, 56, 21, 142],
    [41, 754, 20, 9, 2.1, 5],
    [-69, 939, 36, 26, 8, 29],
    [244, 1042, 193, 78, 23, 171],
  ]) {
    // Yield between headlands so the opening can continue to animate.
    await new Promise((resolve) => setTimeout(resolve, 0))
    const points: number[] = [],
      colors: number[] = [],
      faces: number[] = []
    const vertex = (x: number, y: number, z: number, tint: number, brightness: number) => {
      points.push(x, y, z)
      color.setHex(tint).multiplyScalar(brightness).toArray(colors, colors.length)
    }
    const ground = (u: number, v: number) =>
      height *
      (0.8 -
        u * u -
        v * v +
        0.22 * Math.sin(8 * u + v) * Math.cos(7 * v - u) +
        0.23 * Math.sin(3 * u + 4 * v) +
        0.05 * Math.sin(19 * u + 12 * v))
    const divisions = rx > 70 ? 48 : 32
    for (let i = 0; i <= divisions; i++) {
      for (let j = 0; j <= divisions; j++) {
        const u = (j / divisions - 0.5) * 2.4,
          v = (i / divisions - 0.5) * 2.4
        const y = ground(u, v),
          k = points.length / 3
        vertex(rx * u, y, rz * v, y > height * 0.1 ? 0x64834d : 0x666f68, 0.18 + 0.86 * random())
        if (i && j) faces.push(k - divisions - 2, k - 1, k, k - divisions - 2, k, k - divisions - 1)
      }
    }
    // A fractured granite lip, with a darker wet band and pale top facets.
    for (let i = 0; i < 105; i++) {
      const a = i * 2.4,
        r = 0.71 + random() ** 2 * 0.44
      const x = rx * r * Math.cos(a),
        z = rz * r * Math.sin(a)
      const w = (0.06 + random() ** 3) * Math.min(6, rx * 0.147)
      const tint = i % 3 ? 0x555f62 : 0x7b7e76
      const base = Math.max(-0.24 * w, ground(x / rx, z / rz) - w * 0.18)
      for (let j = 0; j < vertices.count; j++) {
        const u = vertices.getX(j),
          v = vertices.getZ(j),
          t = vertices.getY(j)
        const fracture = 1 + 0.21 * Math.cos(u * 4 + t * 2 + i) * Math.sin(6 * v)
        const y = w * (Math.min(t, 0.7 + 0.21 * u) + 0.23 * v) * 0.78
        faces.push(points.length / 3)
        vertex(
          x + (u * fracture + v * 0.3) * w,
          base + y,
          z + v * w * 0.71,
          tint,
          0.23 + 0.75 * THREE.MathUtils.smoothstep(y, 0.08, 0.58),
        )
      }
    }
    // Each bough is a folded fan with pendent, staggered tips. The shaded
    // centre, broken crown and exposed trunk remain visible in reflection.
    for (let i = 0; i < count; i++) {
      const a = i * 2.4,
        r = Math.sqrt(random()) * 0.74
      const u = r * Math.cos(a),
        v = r * Math.sin(a)
      const x = rx * u,
        z = rz * v,
        y = ground(u, v) - 0.37
      const h = (3.6 + 15 * random() ** 1.4) * (0.86 + Math.min(0.45, height * 0.03))
      const lean = h * (random() - 0.5) * 0.14
      const tint = i % 9 === 2 ? 0x648244 : i % 3 ? 0x1e433e : 0x335f4a
      // Darken the ground beneath each canopy, offset towards its shade.
      const reach = 0.31 * h
      for (let row = 0; row <= divisions; row++) {
        const dz = rz * (row / divisions - 0.5) * 2.4 - z - h * 0.05
        if (Math.abs(dz) > reach) continue
        for (let col = 0; col <= divisions; col++) {
          const dx = rx * (col / divisions - 0.5) * 2.4 - x - h * 0.12
          const occlusion = 1 - 0.65 * Math.max(0, 1 - (dx * dx + dz * dz) / (reach * reach))
          const k = 3 * (row * (divisions + 1) + col)
          for (let c = 0; c < 3; c++) colors[k + c] *= occlusion
        }
      }
      const start = points.length / 3
      for (let j = 0; j < 6; j++) {
        const dx = Math.sin((j * Math.PI) / 3) * 0.012 * h,
          dz = Math.cos((j * Math.PI) / 3) * 0.012 * h
        vertex(x + dx, y - 1, z + dz, 0x675245, 0.65)
        vertex(x + dx * 0.2 + lean, y + 0.95 * h, z + dz * 0.2, 0x685d52, 1)
        const b = start + 2 * j,
          c = start + 2 * ((j + 1) % 6)
        faces.push(b, c, b + 1, b + 1, c, c + 1)
      }
      const branches = 64 + Math.round(h * 2.65)
      for (let j = 0; j < branches; j++) {
        const t = 0.11 + (0.89 * j) / branches
        const phi = 2.4 * j + a
        const length = h * (0.014 + 0.215 * (1 - t) ** 0.72) * (0.55 + 0.67 * random())
        const dx = Math.sin(phi) * length,
          dz = Math.cos(phi) * length
        const bx = x + lean * t,
          by = y + h * t
        const k = points.length / 3,
          light = (0.45 + 0.88 * t) * (0.69 + 0.55 * random())
        vertex(bx, by + 0.036 * h, z, tint, light * 0.57)
        vertex(
          bx + 0.46 * dx + 0.29 * dz,
          by - 0.23 * length,
          z + 0.46 * dz - 0.29 * dx,
          tint,
          light * 0.59,
        )
        vertex(bx + 0.62 * dx, by + 0.02 * h, z + 0.62 * dz, tint, light)
        vertex(
          bx + 0.54 * dx - 0.27 * dz,
          by - 0.3 * length,
          z + 0.54 * dz + 0.27 * dx,
          tint,
          light * 0.74,
        )
        vertex(bx + dx, by - 0.09 * length, z + dz, tint, light * 1.27)
        faces.push(k, k + 1, k + 2, k, k + 3, k + 2, k + 1, k + 2, k + 4, k + 2, k + 3, k + 4)
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3))
    geometry.setIndex(faces)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(cx, 0, cz)
    mesh.rotation.y = cx > 0 ? -0.27 : 0.32
    islands.add(mesh)
  }
  stone.dispose()
  return islands
}
