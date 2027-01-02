import * as THREE from "three"
import { outdoorLight, type OutdoorLight } from "./cabin-weather"
import { acceleratedRaycast, MeshBVH } from "three-mesh-bvh"
import { LAKE_LEVEL } from "./world-camera"
import { spectralParameterAt } from "./spectral-field"
import { weatheredRock } from "./river-shore"
import { MAX_SPLASHES } from "./water-surface"
import { lakeMaterial, depositAt, valleySite, woodland, stoneShader } from "./valley"

export { MAX_SPLASHES }

// Both sides of the inlet use the same depth, gravity-wave phases and
// ruffled surface so activating the river cannot restart the open lake.
export const lakeWaves = `
        uniform sampler2D shoalDepth;
        uniform sampler2D surfaceMap;
        uniform vec4 surfacePatch;
        uniform float islandScale;
        ${outdoorLight}
        uniform vec4 splashes[${MAX_SPLASHES}];
        uniform float simulatedSplashes[${MAX_SPLASHES}];
        float coverage(vec2 p){
          vec2 d=abs((p-surfacePatch.xy)*surfacePatch.z-.5);
          return surfacePatch.w*(1.-smoothstep(.34,.49,max(d.x,d.y)));
        }
        // Newest first. Each impact stays in world space, even during a dive.
        float splashWaves(inout vec2 gradient,float resolved){
          float glint=0.;
          // World-anchored rain rings fade before they become subpixel.
          if(uWeather.y>0. && distance(cameraPosition,waterPoint)<45.){
            mat2 turn=mat2(.8,.6,-.6,.8);
            vec2 tile=turn*waterPoint.xz*1.7;
            tile.x+=fract(sin(floor(tile.y)*37.1)*137.23);
            vec2 cell=floor(tile);
            vec2 seed=fract(sin(vec2(dot(cell,vec2(17.,71.)),dot(cell,vec2(61.,31.))))*4137.23);
            vec2 offset=(fract(tile)-.5-.56*(seed-.5))*turn;
            float r=length(offset);
            float age=fract(seconds*(1.6+1.4*seed.x)+seed.y);
            float ring=exp(-85.*abs(r-.29*age))*(1.-age)*uWeather.y;
            ring*=1.-smoothstep(18.,45.,distance(cameraPosition,waterPoint));
            gradient+=.097*ring*offset/max(r,.01);
            glint=.32*ring;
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
            // Only hand off a ring if this patch still carries its impulse.
            packet*=1.-simulatedSplashes[i]*min(resolved,coverage(drop.xy));
            vec2 radial=delta/max(r,.01);
            float phase=front*21.+.24*sin(7.*radial.x+4.*radial.y+age*3.);
            gradient+=.16*packet*sin(phase)*radial;
            float shine=.44+.43*abs(dot(radial,vec2(-.79,.61)));
            glint=max(glint,shine*packet*pow(max(0.,cos(phase)),3.));
          }
          return glint;
        }
        // Small deep-water gravity waves: omega^2=g*k, metres and seconds.
        vec2 slope(vec2 pos,vec2 d,float wavelength,float amplitude) {
          float k=6.2831853/wavelength;
          vec2 drift=vec2(sin(.38*pos.x+.19*pos.y+seconds*.4),cos(.43*pos.y-.27*pos.x-seconds*.25));
          // Short ripples refract through several adjacent wind patches.
          // Avoid coherent stripes stretching right across the lake.
          vec2 patchFlow=vec2(sin(2.13*pos.x+1.83*pos.y+.67*seconds+drift.y),
            cos(1.47*pos.x-2.26*pos.y-.74*seconds+drift.x));
          float phase=k*dot(d,pos+.43*drift+.163*patchFlow)-sqrt(9.81*k)*seconds;
          float band=1.-smoothstep(.65,3.,fwidth(phase));
          return d*(amplitude*k*band*cos(phase+2.5*dot(d,drift)));
        }
        vec2 waveSlope(out float resolved,out vec2 gravitySlope){
          vec2 p=waterPoint.xz;
          resolved=coverage(p);
          vec4 surface=texture2D(surfaceMap,(p-surfacePatch.xy)*surfacePatch.z);
          surface=(surface*255.-128.)*resolved/vec4(512.,512.,128.,128.);
          gravitySlope=surface.xy;
          // Bend short crests through the local horizontal current.
          p-=.26*surface.zw;
          float gust=.5+.27*cos(.092*p.x+.15*p.y-seconds*.47)+.23*sin(.42*p.y-.27*p.x+seconds*.64);
          vec2 swell=slope(p,vec2(.36,.933),5.3,.011)+slope(p,vec2(-.27,.963),1.8,.005);
          return (1.-.65*resolved)*swell
            +(.46+1.84*gust)*(slope(p,vec2(-.53,.848),.72,.00164)+slope(p,vec2(.28,-.96),.31,.00085)
            +slope(p,vec2(.84,-.543),.4,.00067)+slope(p,vec2(.14,.990),.18,.00052));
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
          return mix(deep,edge,bottom)*clamp(.98+2.5*light,.65,1.37)*(1.-.35*uWeather.x);
        }
        uniform vec3 sunRay,moonRay;
        uniform float uLandscapeBlend;
        vec2 reflectionOffset(vec3 normal,vec3 view,float range){
          // Project the departure from a flat mirror into the reflected
          // camera's axes. Fade the deflection in the unresolved distance.
          vec3 ray=reflect(-view,normal);
          vec3 delta=mat3(viewMatrix)*(vec3(ray.x,-ray.y,ray.z)+view);
          return -delta.xy*vec2(.14,.235)/(1.+range*.011);
        }
        // The horizontal spread is much smaller than the spread along the
        // sightline. Integrate the short, unresolved ripples into the lobe.
        float glitter(vec3 source,vec3 view,vec2 waves){
          float side=dot(view.xz,vec2(source.z,-source.x));
          float across=side+.34*dot(waves,vec2(source.z,-source.x));
          float height=source.y-view.y+1.65*dot(waves,source.xz);
          float lobe=exp(-290.*across*across-33.*height*height);
          float streak=exp(-1080.*across*across-1250.*height*height);
          return (.064*lobe+.65*streak)*smoothstep(.5,.9,-dot(view.xz,source.xz));
        }
        vec3 waterColour(vec3 water,vec3 reflected,float fresnel,float glint,vec3 view,vec2 waves,vec2 gravitySlope){
          // The mirrored sky and trees already carry the time of day.
          vec3 colour=mix(outsideColour(water),reflected,fresnel);
          // Slivers of sky break across the lit faces of short wavelets.
          float ripple=dot(waves,vec2(-.29,.957));
          float crest=smoothstep(.047,.095,ripple)*(1.-fresnel)*smoothstep(4.,14.,distance(cameraPosition,waterPoint));
          colour+=outsideColour(vec3(.081,.119,.14))*crest*(1.-.75*uWeather.x);
          // A steep advancing face catches sky even against a single-colour
          // reflection. Its opposite flank reveals more of the dark bed.
          float tilt=dot(view.xz,gravitySlope);
          float facet=dot(waves,vec2(.32,-.947));
          float sky=smoothstep(.023,.096,length(gravitySlope))*(.10+.9*exp(-2000.*(facet-.073)*(facet-.073)));
          colour*=1.+clamp(2.6*tilt,-.25,.14)*(1.-fresnel);
          colour+=outsideColour(vec3(.16,.24,.28))*sky*(1.-.68*uWeather.x);
          float clear=(1.-uWeather.x)*(1.-uLandscapeBlend)*uTwilight.z;
          if(clear*uTwilight.x>0.) colour+=vec3(1.27,.64,.235)*clear*uTwilight.x*glitter(sunRay,view,waves);
          if(clear*uTwilight.y>0.) colour+=vec3(.32,.52,.74)*clear*uTwilight.y*glitter(moonRay,view,waves);
          return colour+vec3(.34,.52,.55)*glint*(1.-.64*uTwilight.y);
        }`

// Small rocky skerries below the painted range. Build them with
// the cabin so that a slow river download cannot change an open-water view.
export async function lakeIslands(
  time: { value: number },
  atlas: { value: THREE.Texture | null },
  light: OutdoorLight,
  depth: THREE.DataTexture,
  cancelled: () => boolean,
) {
  const islands = new THREE.Group()
  islands.name = "lake-islands"
  islands.position.y = LAKE_LEVEL
  let seed = 806
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const grass = new THREE.Color(0x64834d)
  const earth = new THREE.Color(0x666f68)
  const marble = new THREE.Color(0xa59f90)
  const hornfels = new THREE.Color(0x566069)
  const stone = new THREE.Color(0x828283)
  const bounds = new THREE.Box3()
  const entry = new THREE.Vector3()
  const ledges = Array.from({ length: 6 }, (_, i) => weatheredRock(3.61 * i, 0.04 + 0.075 * i))
  const point = new THREE.Vector3()
  const transform = new THREE.Matrix4(),
    normalMatrix = new THREE.Matrix3()
  const material = lakeMaterial(
    `
      in vec3 color;
      in vec3 stoneNormal, normal;
      out vec3 tint, rock, bedding, slopeNormal;
      void main(){
        vec4 point=modelMatrix*vec4(position,1.);
        rock=point.xyz;
        tint=color;
        bedding=mat3(modelMatrix)*stoneNormal;
        slopeNormal=mat3(modelMatrix)*normal;
        gl_Position=projectionMatrix*viewMatrix*point;
      }`,
    `
      in vec3 tint, rock, bedding, slopeNormal;
      ${stoneShader}
      vec3 shade(){
        vec3 n=normalize(cross(dFdx(rock),dFdy(rock)));
        vec2 p=rock.xz+rock.y*vec2(.59,1.8);
        float wash=stoneWash(p);
        float grain=stoneWash(p*vec2(3.1,5.6));
        float detail=1.-smoothstep(38.,165.,length(cameraPosition-rock));
        wash+=.42*grain*detail;
        float level=rock.y- ${LAKE_LEVEL.toFixed(2)};
        vec3 rgb;
        if(dot(bedding,bedding)>.0001){
          n=normalize(mix(normalize(bedding),n,.37));
          float seam=smoothstep(.1,.29,abs(wash+.18*grain));
          rgb=stonePaint(n,tint,wash,level)*(.69+.43*grain*detail+.18*seam);
        }else{
          n=normalize(mix(normalize(slopeNormal),n,.18));
          float soil=smoothstep(.48,.88,n.y+.24*wash)*smoothstep(.15,1.12,level+.31*wash);
          float light=dot(n,normalize(vec3(-1.22,.94,-.52)))+.65*wash+.19*washAt(p*.13);
          vec3 turf=turfPaint(light)*(.6+.38*washAt(p*1.7)+.48*grain*detail);
          rgb=mix(stonePaint(n,tint,wash,level),turf,soil)*(.33+3.36*tint.g);
        }
        rgb*=mix(vec3(1.),vec3(.49,.62,.77),uWeather.x);
        float haze=.58*(1.-exp(-.0012*length(cameraPosition-rock)));
        return mix(rgb,vec3(.129,.335,.594),haze);
      }`,
  )
  Object.assign(material.uniforms, light)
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
    // Continue the western shore behind the first skerry so the reflected
    // canopy meets a broken tree line as the eye descends to lake level.
    [222, 326, 108, 46, 23, 123],
  ]) {
    // Yield between headlands so the opening can continue to animate.
    await new Promise((resolve) => setTimeout(resolve, 0))
    if (cancelled()) break
    const points: number[] = [],
      colors: number[] = [],
      faces: number[] = []
    const vertex = (x: number, y: number, z: number, tint: THREE.Color, brightness: number) => {
      points.push(x, y, z)
      colors.push(tint.r * brightness, tint.g * brightness, tint.b * brightness)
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
        vertex(rx * u, y, rz * v, y > height * 0.1 ? grass : earth, 0.18 + 0.86 * random())
        if (i && j) faces.push(k - divisions - 2, k - 1, k, k - divisions - 2, k, k - divisions - 1)
      }
    }
    // Find the waterline on each spoke. Exposed ledges follow a common
    // strike, with smaller broken-off blocks in the shallows below each one.
    const rockNormals: number[] = new Array(points.length).fill(0)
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
      const tint = site.rock === "marble" ? marble : site.rock === "hornfels" ? hornfels : stone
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
          rockNormals.push(127 * point.x, 127 * point.y, 127 * point.z)
        }
        for (const k of rock.index!.array) faces.push(start + k)
      }
    }
    // Roots share the triangulated rock bench. Wet margins carry shrubs;
    // pine and aspen colonise sheltered pockets of soil above the splash zone.
    const grove = woodland(time, atlas, light)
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
      // Bake the contact shadow into the ground vertices, in metres so it
      // scales with the crown rather than with the island's tessellation.
      const stepX = (2.4 * rx) / divisions,
        stepZ = (2.4 * rz) / divisions
      const spanX = Math.ceil((0.78 * h) / stepX),
        spanZ = Math.ceil((0.53 * h) / stepZ)
      for (let j = Math.max(-row, -spanZ); j <= Math.min(divisions - row, spanZ); j++)
        for (let l = Math.max(-col, -spanX); l <= Math.min(divisions - col, spanX); l++) {
          const p = k + 3 * (l + j * (divisions + 1))
          const dx = (l * stepX) / h,
            dz = (j * stepZ) / h
          const shade = 1 - 0.79 * Math.exp(-9 * (dx - 0.17) ** 2 - 16 * (dz - 0.075) ** 2)
          for (let c = 0; c < 3; c++) colors[p + c] *= shade
        }
    }
    // Patches of low brush under the closest groves. Root them on the
    // bench vertices without changing the seed used for the next island.
    if (rx < 40) {
      for (let k = 0; k < 3 * (divisions + 1) ** 2; k += 3) {
        const x = points[k],
          y = points[k + 1],
          z = points[k + 2]
        if (y < 0.53 || y > 4.6 || used.has(k)) continue
        const patch = Math.cos(x * 0.68 + z * 0.43) + Math.sin(z * 0.86 - x * 0.21)
        const { u, v } = spectralParameterAt(k + cz)
        if (u > 0.11 + 0.18 * patch) continue
        grove.plant("willow", x, y, z, 0.51 + 1.51 * v, k + cx)
        for (let c = 0; c < 3; c++) colors[k + c] *= 0.42
      }
    }
    // The lake is opaque and the reflection clips below its plane. Keep
    // every crossing triangle, but never submit fully submerged faces.
    let kept = 0
    for (let i = 0; i < faces.length; i += 3) {
      const a = faces[i],
        b = faces[i + 1],
        c = faces[i + 2]
      if (points[3 * a + 1] < 0 && points[3 * b + 1] < 0 && points[3 * c + 1] < 0) continue
      faces[kept++] = a
      faces[kept++] = b
      faces[kept++] = c
    }
    faces.length = kept
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute("stoneNormal", new THREE.Int8BufferAttribute(rockNormals, 3, true))
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3))
    geometry.setIndex(faces)
    geometry.computeVertexNormals()
    geometry.computeBoundingBox()
    const mesh = new THREE.Mesh(geometry, material)
    // Only build a picking index when a ray can reach this island before
    // the water. The world bounds change with the viewport's lake scale.
    mesh.raycast = (caster, hits) => {
      bounds.copy(geometry.boundingBox!).applyMatrix4(mesh.matrixWorld)
      if (!bounds.containsPoint(caster.ray.origin)) {
        if (
          !caster.ray.intersectBox(bounds, entry) ||
          entry.distanceTo(caster.ray.origin) > caster.far
        )
          return
      }
      geometry.boundsTree = new MeshBVH(geometry, { indirect: true, maxLeafSize: 24 })
      mesh.raycast = acceleratedRaycast
      mesh.raycast(caster, hits)
    }
    mesh.position.set(cx, 0, cz)
    mesh.rotation.y = rotation
    mesh.add(grove.build(rx))
    islands.add(mesh)
  }
  depth.needsUpdate = true
  for (const rock of ledges) rock.dispose()
  return islands
}
