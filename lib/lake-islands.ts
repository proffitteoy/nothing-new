import * as THREE from "three"
import { LAKE_LEVEL } from "./world-camera"
import { weatheredRock } from "./river-shore"
import { lakeMaterial, depositAt, valleySite, woodland, outcropShader } from "./valley"

// Both sides of the inlet use the same depth, gravity-wave phases and
// ruffled surface so activating the river cannot restart the open lake.
export const MAX_SPLASHES = 6
export const lakeWaves = `
        uniform sampler2D shoalDepth;
        uniform float islandScale;
        uniform vec3 uWeather;
        uniform vec4 splashes[${MAX_SPLASHES}];
        // Newest first. Each impact stays in world space, even during a dive.
        float splashWaves(inout vec2 gradient){
          float glint=0.;
          // World-anchored rain rings fade before they become subpixel.
          if(uWeather.y>0. && distance(cameraPosition,waterPoint)<45.){
            vec2 tile=waterPoint.xz*1.7;
            vec2 cell=floor(tile);
            vec2 seed=fract(sin(vec2(dot(cell,vec2(17.,71.)),dot(cell,vec2(61.,31.))))*4137.23);
            vec2 offset=fract(tile)-.5-.45*(seed-.5);
            float r=length(offset);
            float age=fract(seconds*(1.6+1.4*seed.x)+seed.y);
            float ring=exp(-85.*abs(r-.29*age))*(1.-age)*uWeather.y;
            ring*=1.-smoothstep(18.,45.,distance(cameraPosition,waterPoint));
            gradient+=.097*ring*offset/max(r,.01);
            glint=.47*ring;
          }
          for(int i=0;i<${MAX_SPLASHES};i++){
            vec4 drop=splashes[i];
            float age=seconds-drop.z;
            if(drop.w<=0. || age>2.1) break;
            vec2 delta=(waterPoint.xz-drop.xy)/drop.w;
            float r=length(delta), front=r-1.52*age;
            if(front>.14 || front<-.94) continue;
            float packet=smoothstep(-.94,0.,front)*(1.-smoothstep(0.,.14,front));
            packet*=smoothstep(0.,.075,age)*(1.-smoothstep(.12,2.1,age));
            vec2 radial=delta/max(r,.01);
            float phase=front*21.+.24*sin(7.*radial.x+4.*radial.y+age*3.);
            gradient+=.16*packet*sin(phase)*radial;
            float shine=.44+.43*abs(dot(radial,vec2(-.79,.61)));
            glint=max(glint,shine*packet*pow(max(0.,cos(phase)),3.));
          }
          return glint;
        }
        // Small deep-water gravity waves: omega^2=g*k, metres and seconds.
        vec2 slope(vec2 d,float wavelength,float amplitude) {
          float k=6.2831853/wavelength;
          vec2 pos=waterPoint.xz;
          vec2 drift=vec2(sin(.38*pos.x+.19*pos.y+seconds*.4),cos(.43*pos.y-.27*pos.x-seconds*.25));
          // Short ripples refract through several adjacent wind patches.
          // Avoid coherent stripes stretching right across the lake.
          vec2 patchFlow=vec2(sin(2.13*pos.x+1.83*pos.y+.67*seconds+drift.y),
            cos(1.47*pos.x-2.26*pos.y-.74*seconds+drift.x));
          float phase=k*dot(d,pos+.43*drift+.163*patchFlow)-sqrt(9.81*k)*seconds;
          float band=1.-smoothstep(.65,3.,fwidth(phase));
          return d*(amplitude*k*band*cos(phase+2.5*dot(d,drift)));
        }
        vec2 waveSlope(){
          vec2 p=waterPoint.xz;
          float gust=.5+.27*cos(.092*p.x+.15*p.y-seconds*.47)+.23*sin(.42*p.y-.27*p.x+seconds*.64);
          return slope(vec2(.64,.768),5.3,.012)+slope(vec2(.8,.6),1.8,.005)
            +(.57+1.76*gust)*(slope(vec2(-.6,.8),.72,.0018)+slope(vec2(.28,-.96),.31,.00085)
            +slope(vec2(.84,-.543),.4,.00097)+slope(vec2(.384,.923),.18,.00058));
        }
        vec3 lakeLight(vec2 waves){
          vec2 p=waterPoint.xz;
          vec2 uv=p/(islandScale*vec2(1024.,1280.))+vec2(.5,0.);
          float shelf=texture2D(shoalDepth,uv+.002*waves).r;
          // Two-way light attenuation above the submerged shelves.
          float bottom=exp(-.58*islandScale*10.*(1.-shelf));
          float haze=.5+.27*sin(p.x*.061+p.y*.029+1.6*sin(.042*p.y))+.23*cos(.033*p.x-.08*p.y);
          vec3 deep=mix(vec3(.015,.105,.256),vec3(.036,.27,.49),haze);
          vec3 edge=mix(vec3(.04,.35,.38),vec3(.19,.44,.335),bottom);
          float light=dot(waves,vec2(-.62,.78));
          return (mix(deep,edge,bottom)*clamp(.98+3.1*light,.6,1.47)+.48*smoothstep(.062,.094,light))*(1.-.35*uWeather.x);
        }`

// Small rocky skerries in front of the photographed range. Build them with
// the cabin so that a slow river download cannot change an open-water view.
export async function lakeIslands(
  time: { value: number },
  atlas: { value: THREE.Texture | null },
  outcrops: { value: THREE.Texture | null },
  depth: THREE.DataTexture,
) {
  const islands = new THREE.Group()
  islands.name = "lake-islands"
  islands.position.y = LAKE_LEVEL
  let seed = 806
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const color = new THREE.Color()
  const ledges = Array.from({ length: 6 }, (_, i) => weatheredRock(3.61 * i, 0.04 + 0.075 * i))
  const point = new THREE.Vector3()
  const transform = new THREE.Matrix4(),
    normalMatrix = new THREE.Matrix3()
  const material = lakeMaterial(
    `
      in vec3 color;
      in vec4 stoneNormal;
      flat out float lithology;
      out vec3 tint, rock, bedding;
      void main(){
        vec4 point=modelMatrix*vec4(position,1.);
        rock=point.xyz;
        tint=color;
        bedding=mat3(modelMatrix)*stoneNormal.xyz;
        lithology=stoneNormal.w;
        gl_Position=projectionMatrix*viewMatrix*point;
      }`,
    `
      in vec3 tint, rock, bedding;
      flat in float lithology;
      ${outcropShader}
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
        bool stone=dot(bedding,bedding)>.0001;
        if(stone)n=normalize(mix(normalize(bedding),n,.38));
        float sun=max(0.,dot(n,normalize(vec3(-.76,.81,-.42))));
        float range=length(cameraPosition-rock);
        vec2 p=rock.xz+rock.y*vec2(.59,1.8);
        // A coarse mottled canopy and finer speckling along the shore.
        float grain=noiseAt(p*3.8)+.71*noiseAt(p*14.)+.58*noiseAt(p*42.)-1.14;
        grain*=1.-smoothstep(.14,.95,length(fwidth(p)));
        float patchy=noiseAt(p*.56)+.52*noiseAt(p*1.53)-.76;
        vec3 rgb=tint*(vec3(.38,.59,.74)+vec3(1.24,.98,.51)*sun+.28*grain+.24*patchy);
        float level=rock.y- ${LAKE_LEVEL.toFixed(2)};
        if(stone){
          // Tilted strata and narrow quartz seams dissolve with distance.
          float seam=dot(rock,vec3(.29,1.,-.18))+.55*patchy+.038*grain;
          float vein=noiseAt(vec2(seam*1.18,p.x*.49))-.5;
          float fade=1.-smoothstep(.05,.28,length(fwidth(p)));
          float fissure=1.-smoothstep(.01,.09,abs(vein+.19*patchy));
          float quartz=1.-smoothstep(.01,.045,abs(vein-.28));
          rgb=rgb*(.88+fade*(.42*grain+.23*patchy-.31*fissure))+
            vec3(.069,.067,.056)*fade*quartz;
          float moss=smoothstep(.56,.89,n.y)*smoothstep(.01,.52,patchy+.49*grain);
          vec3 strata=exposure(rock*.234,n,lithology,moss*smoothstep(.26,.91,level));
          rgb*=.38+strata*(lithology<-.5?6.5:lithology>.5?1.35:2.77);
        }else{
          // Broken slabs on the steep faces, litter and low herbs on the
          // shelves. Fine talus and the lichen line follow the local relief.
          vec3 lichen=mineral(p*.098,vec2(1.,0.));
          vec3 debris=mineral(p*.31,vec2(0.,1.));
          float soil=smoothstep(.54,.97,n.y+.28*patchy)*smoothstep(.11,1.35,level+patchy);
          float understory=noiseAt(p*.153)+.31*patchy;
          vec3 duff=mix(vec3(.118,.079,.038),vec3(.048,.122,.049),smoothstep(.06,.55,understory));
          duff=mix(duff,vec3(.183,.24,.055),smoothstep(.54,1.,understory));
          vec3 scree=mix(lichen,vec3(.87,.79,.63)*debris,.42+.31*patchy);
          vec3 ground=mix(scree,duff*(.4+3.45*lichen),soil);
          rgb=ground*(vec3(.34,.57,.81)+vec3(1.29,1.18,.54)*sun)*(.48+.76*tint.g*3.3+.39*grain);
          rgb+=vec3(.15,.25,.025)*soil*smoothstep(.38,.76,sun+.17*patchy);
        }
        rgb*=mix(vec3(.26,.43,.55),vec3(1.),smoothstep(.04,.62,level+.18*grain));
        float air=.57*(1.-exp(-.0006*range));
        return mix(rgb,vec3(.17,.32,.43),air);
      }`,
  )
  material.uniforms.outcrops = outcrops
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
        0.05 * Math.sin(19 * u + 12 * v) +
        0.052 * Math.cos(27 * u - 19 * v) * Math.sin(15 * u + 30 * v) +
        0.026 * Math.cos(52 * v + 5 * u) * Math.cos(41 * u - 3 * v))
    const divisions = rx > 70 ? 80 : 38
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
    // Find the waterline on each spoke. Exposed ledges follow a common
    // strike, with smaller broken-off blocks in the shallows below each one.
    const rockNormals: number[] = new Array((points.length / 3) * 4).fill(0)
    const rotation = cx > 0 ? -0.27 : 0.32
    const cos = Math.cos(rotation),
      sin = Math.sin(rotation)
    const east = (x: number, z: number) => cx + x * cos + z * sin
    const north = (x: number, z: number) => cz + z * cos - x * sin - 1430
    // Inverse rotation into the same height field as the triangulated
    // shoreline. One texel spans two metres at the reference aspect.
    const { width, height: rows } = depth.image
    const data = depth.image.data as Uint8Array
    const extentX = 1.4 * (rx * cos + rz * Math.abs(sin)),
      extentZ = 1.4 * (rz * cos + rx * Math.abs(sin))
    for (
      let j = Math.max(0, Math.floor((cz - extentZ) / 2));
      j < Math.min(rows, (cz + extentZ) / 2);
      j++
    ) {
      for (
        let k = Math.max(0, Math.floor((cx - extentX + 512) / 2));
        k < Math.min(width, (cx + extentX + 512) / 2);
        k++
      ) {
        const x = 2 * k + 1 - 512 - cx,
          z = 2 * j + 1 - cz
        const u = (x * cos - z * sin) / rx,
          v = (x * sin + z * cos) / rz
        const edge = 1 - THREE.MathUtils.smoothstep(u * u + v * v, 1.4, 1.96)
        const i = j * width + k
        data[i] = Math.max(data[i], 255 * edge * THREE.MathUtils.clamp(1 + ground(u, v) / 10, 0, 1))
      }
    }
    const size = Math.min(5.8, 0.124 * rx)
    const clusters = Math.round(17 + rx * 0.32)
    for (let i = 0; i < clusters; i++) {
      const a = ((i + 0.76 * random()) * Math.PI * 2) / clusters
      const dx = Math.cos(a),
        dz = Math.sin(a)
      let lo = 0,
        hi = 1.19
      for (let j = 0; j < 8; j++) {
        const r = 0.5 * (lo + hi)
        if (ground(dx * r, dz * r) > 0) lo = r
        else hi = r
      }
      const w = size * (0.18 + 1.06 * random() ** 1.6)
      const strike = 0.37 * Math.sin(3 * a + cx) + 0.11 * random()
      const footX = rx * lo * dx,
        footZ = rz * lo * dz
      const site = depositAt(east(footX, footZ), north(footX, footZ), 0)
      const tint =
        site.rock === "marble" ? 0xa59f90 : site.rock === "hornfels" ? 0x566069 : 0x828283
      for (let j = 0; j < 4; j++) {
        const width = w * (j === 0 ? 1.13 : 0.19 + 0.65 * random())
        const depth = width * (0.5 + 0.48 * random())
        const h =
          width *
          (site.rock === "hornfels" ? 0.56 : site.rock === "marble" ? 0.87 : 1) *
          (0.31 + 0.46 * random())
        const off = j === 0 ? 0 : (random() - 0.5) * w * 3
        const slip = j === 0 ? -0.31 * w : w * (random() - 0.29)
        const x = rx * lo * dx + slip * dx - off * dz,
          z = rz * lo * dz + slip * dz + off * dx
        // Intersect the actual two triangles, including on steep banks.
        const col = (x / rx / 2.4 + 0.5) * divisions,
          row = (z / rz / 2.4 + 0.5) * divisions
        const left = Math.floor(col),
          bottom = Math.floor(row)
        const u = col - left,
          v = row - bottom,
          stride = divisions + 1
        const cell = 3 * (bottom * stride + left) + 1
        const bed =
          left < 0 || left >= divisions || bottom < 0 || bottom >= divisions
            ? 0
            : (1 - Math.max(u, v)) * points[cell] +
              Math.min(u, v) * points[cell + 3 * (stride + 1)] +
              Math.abs(u - v) * points[cell + 3 * (u > v ? 1 : stride)]
        if (bed < -0.79 * h || bed > height) continue
        const base = bed - 0.28 * h
        const rock = ledges[(i + 3 * j + Math.floor(3 * random())) % ledges.length]
        const vertices = rock.getAttribute("position"),
          normals = rock.getAttribute("normal")
        const start = points.length / 3
        transform
          .makeRotationY(strike + 0.54 * (random() - 0.5))
          .scale(point.set(width, h, depth))
          .setPosition(x, base, z)
        normalMatrix.getNormalMatrix(transform)
        for (let k = 0; k < vertices.count; k++) {
          point.fromBufferAttribute(vertices, k).applyMatrix4(transform)
          const light = 0.35 + 0.69 * THREE.MathUtils.smoothstep((point.y - base) / h, -0.21, 0.72)
          vertex(point.x, point.y, point.z, tint, light)
          point.fromBufferAttribute(normals, k).applyNormalMatrix(normalMatrix)
          rockNormals.push(
            127 * point.x,
            127 * point.y,
            127 * point.z,
            site.rock === "marble" ? 127 : site.rock === "hornfels" ? -127 : 0,
          )
        }
        for (const k of rock.index!.array) faces.push(start + k)
      }
    }
    // Roots share the triangulated rock bench. Wet margins carry shrubs;
    // pine and aspen colonise sheltered pockets of soil above the splash zone.
    const grove = woodland(time, atlas)
    const used = new Set<number>()
    for (let i = 0; i < 6 * count + 93; i++) {
      const a = 2.4 * i,
        r = Math.sqrt(random()) * 0.98
      const col = Math.round((0.5 + (r * Math.cos(a)) / 2.4) * divisions)
      const row = Math.round((0.5 + (r * Math.sin(a)) / 2.4) * divisions)
      const k = 3 * (row * (divisions + 1) + col)
      if (used.has(k)) continue
      used.add(k)
      const x = points[k],
        y = points[k + 1],
        z = points[k + 2]
      const slope = Math.hypot(
        ground((x + 0.5) / rx, z / rz) - ground((x - 0.5) / rx, z / rz),
        ground(x / rx, (z + 0.5) / rz) - ground(x / rx, (z - 0.5) / rz),
      )
      const site = valleySite(east(x, z), north(x, z), y, slope)
      if (!site.plant || random() > site.cover * 1.28) continue
      const undergrowth = y < 2.2 && slope < 0.55 && random() < 0.72
      const kind = undergrowth ? (y < 0.62 ? "willow" : "alder") : site.plant
      const h =
        (kind === "willow" ? 1.3 : kind === "alder" ? 3.6 : kind === "aspen" ? 9.3 : 14.1) *
        (0.37 + 0.87 * random())
      grove.plant(kind, x, y, z, h, i)
      for (let j = -1; j <= 1; j++)
        for (let l = -1; l <= 1; l++) {
          const p = k + 3 * (l + j * (divisions + 1))
          const shade = j === 0 && l === 0 ? 0.34 : 0.88
          for (let c = 0; c < 3; c++) colors[p + c] *= shade
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute("stoneNormal", new THREE.Int8BufferAttribute(rockNormals, 4, true))
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3))
    geometry.setIndex(faces)
    geometry.computeBoundingBox()
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(cx, 0, cz)
    mesh.rotation.y = rotation
    mesh.add(grove.build(rx))
    islands.add(mesh)
  }
  depth.needsUpdate = true
  for (const rock of ledges) rock.dispose()
  return islands
}
