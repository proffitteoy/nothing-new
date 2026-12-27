import * as THREE from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"
import type { Reflector } from "three/addons/objects/Reflector.js"
import { LAKE_SCALE } from "./world-camera"
import { buildShore, RIVER_COLUMNS, riverLevel, spreadBank, updateInstances } from "./river-shore"
import { lakeWaves } from "./lake-islands"
import { outdoorLight, type OutdoorLight } from "./cabin-weather"
import { buildIrises } from "./river-irises"
import { woodland, valleySite, canopyShader, stoneShader, rockBelt, depositAt } from "./valley"
import { spectralParameterAt } from "./spectral-field"
import { mallard, paddle, rainbowTrout } from "./cabin-wildlife"
import manifest from "../public/home-river/manifest.json"
import { compileScene, preloadRiverModel } from "./scene-preload"

// Follow the actual triangulated surface, including the two low delta
// lobes. Soil moisture controls the succession from willow to alder to
// aspen. Older dry terraces remain available to the packed fir forest.
export async function streamBanks(
  ground: THREE.BufferGeometry,
  time: { value: number },
  foliage: { value: THREE.Texture | null },
  light: OutdoorLight,
  cast: (x: number, z: number, radius: number, shade: number) => void,
  pause?: () => Promise<void>,
) {
  const grid = ground.getAttribute("position"),
    faces = ground.index!
  const plots = woodland(time, foliage, light)
  const a = new THREE.Vector3(),
    ab = new THREE.Vector3(),
    ac = new THREE.Vector3(),
    normal = new THREE.Vector3()
  for (let i = 0; i < faces.count; i += 3) {
    if (i % 12288 === 0) await pause?.()
    a.fromBufferAttribute(grid, faces.getX(i))
    if (a.z < -108 || a.z > 1186) continue
    ab.fromBufferAttribute(grid, faces.getX(i + 1)).sub(a)
    ac.fromBufferAttribute(grid, faces.getX(i + 2)).sub(a)
    normal.crossVectors(ab, ac)
    // Sample horizontal area, not vertex count: the mesh becomes almost
    // ten times finer near the flowers. Limit very large back-slope faces.
    const area = 0.5 * Math.abs(normal.y)
    const sample = spectralParameterAt(i + 97)
    const rate = a.z < 0 ? 0.36 : a.z < 66 ? 0.175 : a.z < 830 ? 0.13 : a.z < 891 ? 0.055 : 0.075
    if (sample.u >= Math.min(0.62, rate * area)) continue
    const seed = spectralParameterAt(i * 17 + 9)
    const t = Math.sqrt(seed.u)
    const { x, y, z } = a.addScaledVector(ab, t * (1 - seed.v)).addScaledVector(ac, t * seed.v)
    const above = y - riverLevel(z)
    if (above < 0.055 || above > 8 || Math.abs(x) > 295 || (z < 0 && Math.abs(x) < 5)) continue
    const slope = Math.hypot(normal.x, normal.z) / (2 * area)
    const site = valleySite(x, z, above, slope)
    if (!site.plant) continue
    const distance = Math.hypot(x + 76, z - 1007)
    if (distance < 15) continue
    const patch =
      Math.cos(0.27 * x + 0.19 * z) +
      0.71 * Math.sin(0.32 * z - 0.22 * x) +
      0.47 * Math.cos(0.8 * x + 0.46 * z)
    const tree = site.plant === "pine" || site.plant === "aspen"
    const grove = THREE.MathUtils.smoothstep(
      Math.cos(x * 0.096 - z * 0.041) + Math.sin(z * 0.13 + x * 0.052),
      -0.9,
      0.86,
    )
    const population = site.cover * (0.52 + 0.46 * patch) * (tree ? 0.21 + 1.26 * grove : 1)
    const border = THREE.MathUtils.smoothstep(distance, 18, 68)
    const colonise = tree ? 0.06 + 0.21 * border : 0.46 + 0.54 * border
    const roll = spectralParameterAt(i * 43 + 5).v
    if (roll > population * colonise) {
      // Short, spreading shoots occupy gaps on the bank and the outer
      // bars. Use the same sampled triangle as the taller trees.
      if (tree && z > 5 && above < 3 && roll < population * (colonise + 0.32)) {
        const h = 0.55 + 1.6 * sample.v
        plots.plant("willow", x, y, z, h, i)
        cast(x, z, h * 0.89, 0.76)
      }
      continue
    }
    const h =
      (site.plant === "willow"
        ? 1.46
        : site.plant === "alder"
          ? 3.75
          : site.plant === "aspen"
            ? 9.6
            : 12.3) *
      (0.35 + 0.9 * sample.v) *
      (tree ? (0.62 + 0.38 * border) * (0.63 + 0.48 * seed.v) : 1)
    plots.plant(site.plant, x, y, z, h, i)
    cast(x + 0.16 * h, z + 0.065 * h, h * (tree ? 0.44 : 0.95), 0.67)
    if (tree) {
      cast(x, z, 0.22 * h, 0.94)
      if (seed.u < 0.49 && above < 2) {
        // Colonise the shelter of the trunk, still on the sampled face.
        const foot = a.addScaledVector(ab, -0.6 * t * (1 - seed.v))
        if (
          foot.y > riverLevel(foot.z) + 0.055 &&
          Math.hypot(foot.x + 76, foot.z - 1007) > 15 &&
          (foot.z >= 0 || Math.abs(foot.x) > 5)
        )
          plots.plant("alder", foot.x, foot.y, foot.z, 0.7 + 1.63 * sample.v, i + 2)
      }
    }
  }
  return plots.build()
}

// The authoring scene owns procedural generation. The website loads its packed
// geometry, instances and baked tree atlas into the existing room renderer.
export async function buildRiverWorld(
  outside: THREE.Group,
  water: Reflector,
  foliage: { value: THREE.Texture | null },
  isCancelled = () => false,
) {
  const resources = new Set<{ dispose: () => void }>()
  let closed = false
  let root: THREE.Group | null = null
  const originalMaterial = water.material as THREE.ShaderMaterial
  const { uWeather, uTwilight } = originalMaterial.uniforms
  const light = { uWeather, uTwilight }
  const reflect = water.onBeforeRender
  const originalFrustumCulled = water.frustumCulled
  const originalOrder = water.renderOrder
  let active = false
  let lakeIndexCount = 0
  const own = <T extends { dispose: () => void }>(resource: T): T => {
    if (closed) {
      if (resource instanceof THREE.Texture && resource.source.data instanceof ImageBitmap)
        resource.source.data.close()
      resource.dispose()
    } else resources.add(resource)
    return resource
  }
  function dispose() {
    if (closed) return
    closed = true
    if (active) {
      water.material = originalMaterial
      water.onBeforeRender = reflect
      water.frustumCulled = originalFrustumCulled
      water.renderOrder = originalOrder
      if (lakeIndexCount) water.geometry.setDrawRange(0, lakeIndexCount)
    }
    root?.removeFromParent()
    const bitmaps = new Set<ImageBitmap>()
    for (const resource of resources) {
      if (resource instanceof THREE.Texture && resource.source.data instanceof ImageBitmap)
        bitmaps.add(resource.source.data)
      resource.dispose()
    }
    for (const bitmap of bitmaps) bitmap.close()
    resources.clear()
  }
  const texture = async (name: string) => {
    const image = own(await new THREE.TextureLoader().loadAsync("/home-river/" + name))
    image.wrapS = image.wrapT = THREE.RepeatWrapping
    image.anisotropy = 2
    return image
  }
  const loadWorld = async () => {
    const data = await preloadRiverModel()
    if (isCancelled()) throw Error("River loading cancelled")
    performance.mark("river:decode")
    const gltf = await new GLTFLoader()
      .setMeshoptDecoder(MeshoptDecoder)
      // The authoring GLB includes photographic PBR maps. Only the two
      // cutouts are used here. Skip decoding and uploading the others.
      .register((parser) => ({
        name: "RiverSilhouettes",
        beforeRoot() {
          for (const material of parser.json.materials) {
            delete material.normalTexture
            const pbr = material.pbrMetallicRoughness
            if (!pbr) continue
            delete pbr.metallicRoughnessTexture
            if (material.alphaMode !== "MASK") delete pbr.baseColorTexture
          }
          return null
        },
      }))
      .parseAsync(data, "/home-river/")
    gltf.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      own(object.geometry)
      if (object instanceof THREE.InstancedMesh) own(object)
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        own(material)
        for (const property of Object.values(material))
          if (property instanceof THREE.Texture) own(property)
      }
    })
    return gltf.scene.children[0] as THREE.Group
  }
  try {
    const [asset, rockHeight, soilHeight] = await Promise.all([
      loadWorld(),
      texture(manifest.textures.rockHeight),
      texture(manifest.textures.soilHeight),
    ])
    root = asset
    if (isCancelled()) throw Error("River loading cancelled")
    const template = root.getObjectByName("river-water-template") as THREE.Mesh
    const bed = root.getObjectByName("submerged-rock-bed") as THREE.Mesh
    if (!template || !bed) throw Error("River asset has no water corridor")
    template.updateMatrix()
    template.removeFromParent()
    let lastYield = performance.now()
    async function pause() {
      if (performance.now() - lastYield < 6) return
      // A normal task lets the startup fade timer and input run between
      // chunks. Repeated boosted scheduler.yield continuations can starve it.
      await new Promise((resolve) => setTimeout(resolve, 0))
      if (closed || isCancelled()) throw Error("River loading cancelled")
      lastYield = performance.now()
    }
    performance.mark("river:shore")
    const {
      shore,
      pebbles,
      showStones,
      headlands,
      outcrops,
      contact,
      cast,
      barHeight,
      marsh,
      banks,
    } = await buildShore(template, bed, pause)
    performance.mark("river:terrain")
    own(contact)
    own(shore.geometry)
    own(pebbles)
    own(pebbles.geometry)
    own(pebbles.material as THREE.Material)
    root.add(shore, pebbles)
    const time = { value: 0 }
    const reveal = { value: 0 }
    const reflection = { value: 0 }
    const entry = { value: new THREE.Vector3() }
    const fogColor = { value: new THREE.Color("#75b4ef") }
    const upland: THREE.Vector3[] = []
    const grass: THREE.InstancedMesh[] = []
    const bankPoint = new THREE.Vector3()
    const instance = new THREE.Matrix4()
    function spreadInstance(tree = false) {
      bankPoint.setFromMatrixPosition(instance)
      spreadBank(bankPoint, tree ? barHeight : undefined)
      instance.setPosition(bankPoint)
    }
    const materials = new Map<string, THREE.Material>()
    const lodNodes: THREE.Object3D[] = []
    root.traverse((object) => {
      if (!Array.isArray(object.userData.riverLodDistances)) return
      lodNodes.push(object)
      const tree =
        object.children.length === 1 ||
        !!object.children[1].getObjectByProperty("isInstancedMesh", true)
      object.children.forEach((level, index) => {
        level.traverse((child) => {
          child.userData.riverTreeDetail = tree
            ? object.children.length === 2 && index === 0
              ? 1
              : -1
            : 2
        })
      })
    })
    const meshes: THREE.Mesh[] = []
    root.traverse((object) => {
      if (object instanceof THREE.Mesh) meshes.push(object)
    })
    for (const object of meshes) {
      await pause()
      // Outdoor contact shading is baked into the terrain. Full foliage VSM
      // passes cost more than the visible scene; keep live shadows in the room.
      object.castShadow = false
      object.receiveShadow = false
      const role = String(object.userData.riverMaterial ?? "fog")
      // Apply the same displacement to the packed hills and their roots.
      // The new gravel already follows the widened edges of the reflector.
      if (role === "terrain" && object !== shore) {
        const geometry = object.geometry
        const vertices = geometry.getAttribute("position")
        if (
          !geometry.boundingBox ||
          geometry.boundingBox.max.z > 810 ||
          geometry.boundingBox.min.z < 525
        ) {
          for (let i = 0; i < vertices.count; i++) {
            bankPoint.fromBufferAttribute(vertices, i)
            spreadBank(bankPoint)
            vertices.setXYZ(i, bankPoint.x, bankPoint.y, bankPoint.z)
          }
          geometry.computeVertexNormals()
          if (object.name === "wooded-headland" || object.name === "valley-ridge") {
            const normals = geometry.getAttribute("normal")
            for (let i = 0; i < vertices.count; i++) {
              const { x, y, z } = bankPoint.fromBufferAttribute(vertices, i)
              const rise = y - riverLevel(z)
              if (rise < 1 || !((z < 370 && Math.abs(x) > 110) || (z > 1070 && z < 1570))) continue
              const slope = normals.getY(i)
              // Denser bands in sheltered hollows. Leave the steepest
              // exposures and the upper ridgeline to scree and bare rock.
              const patch =
                0.5 +
                0.22 * Math.sin(x * 0.062 + z * 0.083) +
                0.24 * Math.cos(x * 0.031 - z * 0.092)
              const density =
                THREE.MathUtils.smoothstep(slope, 0.54, 0.91) *
                (1 - THREE.MathUtils.smoothstep(rise, 48, 93)) *
                patch
              if (spectralParameterAt(i * 73 + 81).u < density)
                upland.push(new THREE.Vector3(x, y - 0.52, z))
            }
          }
          geometry.computeBoundingBox()
          geometry.computeBoundingSphere()
        }
      }
      if (role === "grass" && object instanceof THREE.InstancedMesh) {
        for (let i = 0; i < object.count; i++) {
          object.getMatrixAt(i, instance)
          spreadInstance()
          object.setMatrixAt(i, instance)
        }
        object.computeBoundingSphere()
        grass.push(object)
      }
      if ((role === "terrain" || role === "bed") && !object.geometry.getAttribute("_skylight"))
        object.geometry.setAttribute(
          "_skylight",
          new THREE.Float32BufferAttribute(
            new Float32Array(object.geometry.getAttribute("position").count).fill(1),
            1,
          ),
        )
      if (role === "terrain" || role === "bed") {
        const vertices = object.geometry.getAttribute("position")
        const strata = new Float32Array(vertices.count)
        for (let i = 0; i < vertices.count; i++) {
          bankPoint.fromBufferAttribute(vertices, i).applyMatrix4(object.matrix)
          strata[i] = rockBelt(bankPoint.x, bankPoint.z)
        }
        object.geometry.setAttribute("belt", new THREE.BufferAttribute(strata, 1))
      }
      const source = object.material as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial
      const detail = Number(object.userData.riverTreeDetail ?? 0)
      const key = source.uuid + ":" + role + ":" + detail
      if (!materials.has(key)) {
        const tree = Math.abs(detail) === 1
        const stone = detail === 2 || role === "gravel"
        const needles = detail === 1 && source.alphaTest > 0
        const material = own(
          tree
            ? new THREE.MeshBasicMaterial({
                map: source.map,
                side: source.side,
                alphaTest: source.alphaTest,
              })
            : source.clone(),
        )
        material.forceSinglePass = true
        // Fade silhouettes over the horizon without screen-door dithering.
        // Keep depth writes enabled so the water cannot cover the near bank.
        material.transparent = detail !== 0 || role === "terrain" || role === "bed"
        if (!material.transparent) material.blending = THREE.NoBlending
        material.depthWrite = true
        material.fog = false
        material.toneMapped = false
        material.customProgramCacheKey = () => "river:" + role + ":" + detail + ":" + needles
        material.onBeforeCompile = (shader) => {
          shader.uniforms.riverSeconds = time
          shader.uniforms.riverReveal = reveal
          shader.uniforms.riverReflection = reflection
          shader.uniforms.riverEntry = entry
          shader.uniforms.riverFogColor = fogColor
          Object.assign(shader.uniforms, light)
          shader.vertexShader = "varying vec3 vRiverWorld;\n" + shader.vertexShader
          shader.fragmentShader =
            `varying vec3 vRiverWorld;
            ${outdoorLight}
            uniform vec3 riverFogColor;uniform float riverReveal,riverReflection;
            float riverLevel(float z){
              return .006*max(0.,z-2.6)+.046*clamp(z-1080.,0.,160.)+.065*clamp(z-1240.,0.,230.);
            }
            uniform vec3 riverEntry;\n` + shader.fragmentShader
          if (tree) {
            shader.vertexShader = "varying float vCrown;\n" + shader.vertexShader
            shader.fragmentShader = canopyShader + "varying float vCrown;\n" + shader.fragmentShader
          }
          if (detail === -1) {
            shader.vertexShader =
              "attribute float riverDetailed; varying float vRiverDetailed;\n" + shader.vertexShader
            shader.fragmentShader = "varying float vRiverDetailed;\n" + shader.fragmentShader
          }
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <clipping_planes_fragment>",
            `#include <clipping_planes_fragment>
            float riverRange=length(vRiverWorld.xz-cameraPosition.xz);
            float riverCoverage=smoothstep(.005,.74,riverReveal);
            float riverFine=1.-smoothstep(21.,30.,riverRange);
            float riverLod=${detail === 1 ? "riverFine" : detail === -1 ? "mix(1.-riverFine*vRiverDetailed,1.,riverReflection)" : detail === 2 ? "1.-smoothstep(mix(78.,44.,riverReflection),mix(124.,72.,riverReflection),riverRange)" : "1."};
            ${detail === -1 ? "riverLod*=1.-smoothstep(615.,670.,riverRange);" : ""}
            if(riverLod<.002) discard;`,
          )
          const wind =
            role === "grass"
              ? `
            float phase=instanceMatrix[3].x*.31+instanceMatrix[3].z*.19;
            transformed.xz+=vec2(1.,.45)*(sin(riverSeconds*1.3+phase)*.095
              +sin(riverSeconds*.43+phase*.13)*.07)*uv.y*uv.y;`
              : ""
          shader.vertexShader = "uniform float riverSeconds;\n" + shader.vertexShader
          const project =
            detail === -1
              ? `
                vec3 riverOrigin=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
                vec3 riverRight=normalize(vec3(cameraPosition.z-riverOrigin.z,0.,riverOrigin.x-cameraPosition.x));
                float riverWidth=length(mat3(modelMatrix)*instanceMatrix[0].xyz);
                float riverHeight=length(mat3(modelMatrix)*instanceMatrix[1].xyz);
                vRiverWorld=riverOrigin+riverRight*position.x*riverWidth+vec3(0.,position.y*riverHeight,0.);
                vRiverDetailed=riverDetailed;
                vec4 mvPosition=viewMatrix*vec4(vRiverWorld,1.);
                gl_Position=projectionMatrix*mvPosition;
              `
              : `#include <project_vertex>
                vec4 riverPoint=vec4(transformed,1.);
                #ifdef USE_INSTANCING
                  riverPoint=instanceMatrix*riverPoint;
                #endif
                vRiverWorld=(modelMatrix*riverPoint).xyz;`
          shader.vertexShader = shader.vertexShader
            .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + wind)
            .replace(
              "#include <project_vertex>",
              tree
                ? project +
                    `
                vec3 foot=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
                vec2 offset=vRiverWorld.xz-foot.xz;
                float west=dot(offset,vec2(-.92,-.39))/max(.01,length(offset));
                vCrown=.08+.34*position.y+.11*west+.08*sin(dot(foot.xz,vec2(.41,.29)));
              `
                : project,
            )
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <tonemapping_fragment>",
            `
            float riverDistance=length(vRiverWorld-cameraPosition);
            float riverFog=.74*(1.-exp(-max(riverDistance-12.,0.)*.0025));
            vec3 local=vRiverWorld-riverEntry;
            ${
              tree
                ? `
                float sun=.5+.31*sin(local.x*.081+local.z*.049+.9*sin(local.z*.14))
                  +.19*cos(local.z*.38-local.x*.26);
                ${
                  detail === -1 || needles
                    ? `float tuft=smoothstep(${needles ? ".036,.152" : ".004,.042"},diffuseColor.g);
                       gl_FragColor.rgb=canopy(vCrown+.275*sun+.22*tuft,.15+.48*sun);`
                    : `gl_FragColor.rgb=mix(vec3(.023,.038,.074),vec3(.126,.119,.092),
                        smoothstep(.21,.62,vCrown+.19*sun));`
                }
                gl_FragColor.rgb*=mix(vec3(1.),vec3(.49,.62,.77),uWeather.x);`
                : `// Preserve the live directional light without bleaching the painted colours.
                   gl_FragColor.rgb=mix(diffuseColor.rgb,gl_FragColor.rgb,.24);
                   gl_FragColor.rgb*=mix(vec3(1.),vec3(.59,.72,.84),uWeather.x);`
            }
            gl_FragColor.rgb=outsideColour(mix(gl_FragColor.rgb,riverFogColor,riverFog));
            gl_FragColor.a=riverCoverage*riverLod;`,
          )
          if (role === "gravel") {
            shader.vertexShader =
              "attribute vec3 wornPosition,wornNormal; attribute float wear; varying float contactLight;\n" +
              shader.vertexShader
                .replace(
                  "#include <beginnormal_vertex>",
                  `#include <beginnormal_vertex>
                   objectNormal=normalize(mix(normal,wornNormal,wear));`,
                )
                .replace(
                  "#include <begin_vertex>",
                  `#include <begin_vertex>
                   transformed=mix(position,wornPosition,wear);
                   contactLight=.53+.47*smoothstep(-.17,.57,transformed.y);`,
                )
            shader.fragmentShader = "varying float contactLight;\n" + shader.fragmentShader
          }
          if (stone) {
            shader.fragmentShader =
              stoneShader +
              shader.fragmentShader.replace(
                "#include <color_fragment>",
                `#include <color_fragment>
                 vec3 rock=vRiverWorld-riverEntry;
                 vec3 stoneN=inverseTransformDirection(normalize(vNormal),viewMatrix);
                 vec2 p=rock.xz+rock.y*vec2(.59,1.8);
                 float wash=stoneWash(p);
                 vec3 tint=diffuseColor.rgb${role === "gravel" ? "" : "*.23"};
                 diffuseColor.rgb=stonePaint(stoneN,tint,wash,rock.y-riverLevel(rock.z))
                    ${role === "gravel" ? "*contactLight" : ""};`,
              )
            return
          }
          if (role !== "terrain" && role !== "bed") return
          Object.assign(shader.uniforms, {
            riverRockHeight: { value: rockHeight },
            riverSoilHeight: { value: soilHeight },
            riverContact: { value: contact },
          })
          shader.vertexShader =
            `attribute float _skylight, belt; varying float vBelt;
            varying float vRiverSky; varying vec3 vRiverNormal;\n` + shader.vertexShader
          shader.vertexShader = shader.vertexShader.replace(
            "#include <defaultnormal_vertex>",
            `
            #include <defaultnormal_vertex>
            vRiverNormal=inverseTransformDirection(transformedNormal,viewMatrix);
            vRiverSky=_skylight; vBelt=belt;`,
          )
          shader.fragmentShader =
            `
            ${stoneShader}
            varying float vBelt,vRiverSky; varying vec3 vRiverNormal;
            uniform sampler2D riverRockHeight,riverSoilHeight,riverContact;\n` +
            shader.fragmentShader
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <color_fragment>",
            `
            #include <color_fragment>
            vec3 riverN=normalize(vRiverNormal);
            vec3 rel=vRiverWorld-riverEntry;
            float above=rel.y-riverLevel(rel.z);
            // Height maps place patches of vegetation, gravel and snowmelt
            // channels. Keep photographic colour and micro-relief out of the paint.
            vec2 base=rel.xz+rel.y*vec2(.37,.53);
            float patchNoise=texture2D(riverSoilHeight,base*.047,2.).r*2.-1.;
            patchNoise+=.42*stoneWash(base*.71);
            float grassLine=smoothstep(.13,.85,above+patchNoise*.57);
            float cover=smoothstep(.48,.92,riverN.y)*grassLine;
            float highland=smoothstep(1150.,1250.,rel.z);
            float delta=smoothstep(-84.,-60.,rel.z)*(1.-smoothstep(-19.,0.,rel.z));
            cover=max(cover,delta*smoothstep(.02,.17,above));
            float meadow=smoothstep(840.,895.,rel.z)*(1.-highland);
            float pasture=meadow*smoothstep(10.,37.,length(rel.xz-vec2(-74.,1008.)));
            vec2 wash=rel.xz+vec2(4.*sin(rel.z*.065),5.*cos(rel.x*.09));
            float silt=texture2D(riverSoilHeight,wash*vec2(.0062,.0028),1.).r;
            float tuft=texture2D(riverRockHeight,wash*vec2(.017,.0085),1.).r;
            float meadowNoise=.52*silt+.32*tuft+.08*(patchNoise+1.);
            float hummock=smoothstep(.32,.49,meadowNoise);
            cover=max(cover,meadow*smoothstep(.015+.078*pasture,.14+.2*pasture,above+.17*pasture*patchNoise));
            float bloom=(1.-smoothstep(.265,.343,meadowNoise))*smoothstep(.18,.35,above);
            // An apron of broken stone below the narrows and steep gorge.
            float till=smoothstep(798.,828.,rel.z)*(1.-smoothstep(852.,888.,rel.z));
            float radial=abs(rel.x+8.-.375*(rel.z-1200.));
            float cone=smoothstep(1070.,1120.,rel.z)*(1.-smoothstep(.29,.65,radial/max(1.,1240.-rel.z)+.22*patchNoise));
            float bare=max(.32*highland,max(cone,.81*till));
            cover*=1.-bare*smoothstep(.22,.47,.51+.47*patchNoise-.19*hummock);
            float cliff=highland*smoothstep(3.,12.,above);
            float rib=texture2D(riverRockHeight,vec2(rel.x*.015+.006*rel.z,rel.z*.004+rel.y*.006),1.).r;
            float talus=cliff*(1.-smoothstep(.53,.94,riverN.y+.48*(rib-.5)));
            cover*=1.-talus;
            cover=max(cover,cliff*(1.-talus)*smoothstep(.19,.66,rib+.19*patchNoise));
            float band=vBelt+.35*patchNoise+.48*(rib-.5);
            vec3 tint=mix(vec3(.09,.12,.18),vec3(.36,.33,.29),smoothstep(-.65,.96,band));
            vec3 stone=stonePaint(riverN,tint,.75*patchNoise+.49*(rib-.5),above);
            stone*=mix(vec3(1.),vec3(.48,.68,.89)*(.64+.42*hummock),cliff);
            float sun=dot(riverN,normalize(vec3(-1.22,.94,-.52)))+.49*patchNoise+.23*(hummock-.5);
            vec3 turf=mix(turfPaint(sun),vec3(.147,.134,.415),bloom*pasture);
            vec2 shadowUv=(rel.xz*3.+vec2(768.,320.))/vec2(1024.,4096.);
            float shade=texture2D(riverContact,shadowUv).r*(1.-smoothstep(.47,.5,max(abs(shadowUv.x-.5),abs(shadowUv.y-.5))));
            vec3 paint=mix(stone,turf,cover);
            float nearBank=1.-smoothstep(23.,85.,length(vRiverWorld-cameraPosition));
            // Read the steep cuts across their faces. Projecting every
            // mark down onto xz stretches the strata into vertical streaks.
            vec2 bank=vec2(rel.z+.57*rel.x,rel.y+.12*rel.x);
            float slope=smoothstep(.65,.99,riverN.y);
            float brush=mix(stoneWash(bank*vec2(4.9,9.4)),stoneWash(rel.xz*vec2(4.7,3.9)),slope);
            float chips=mix(texture2D(riverRockHeight,bank*vec2(.073,.14)).r,
              texture2D(riverSoilHeight,rel.xz*.096).r,slope)-.39;
            float grain=nearBank*(.85*brush+2.4*chips);
            float moss=smoothstep(.06,.31,grain+.26*patchNoise)*smoothstep(.09,.53,above);
            paint=mix(paint,turfPaint(.71*sun+.38*brush),.58*moss);
            paint*=clamp(.94+grain,.36,1.41);
            float damp=1.-smoothstep(.02,.26,above+.12*brush+.17*chips);
            paint=mix(paint,vec3(.035,.109,.11)*(.81+grain),.63*damp);
            shade=clamp(shade*(1.37-.58*grain),0.,1.);
            diffuseColor.rgb=paint*(.53+.47*vRiverSky)*mix(vec3(1.),vec3(.14,.27,.48),shade);`,
          )
        }
        materials.set(key, material)
      }
      const surface = materials.get(key)!
      // Three uses the shore's independent draw groups only with a material array.
      object.material = object === shore ? [surface] : surface
    }
    const treeCells = lodNodes.filter(
      (object) =>
        object.children.length === 1 ||
        object.children[1].getObjectByProperty("isInstancedMesh", true),
    )
    const rockCells = lodNodes.filter((object) => !treeCells.includes(object))
    const waterMaterial = own(new THREE.ShaderMaterial({ toneMapped: false }))
    // Reflector updates its original uniform objects; both variants share them.
    waterMaterial.uniforms = { ...originalMaterial.uniforms }
    waterMaterial.uniforms.riverEntry = entry
    waterMaterial.uniforms.siltMap = { value: soilHeight }
    const ducks = [mallard(true), mallard(false)]
    const wakes = ducks.map((duck) => {
      // A grazing reflection on the feathers carries the silhouette across
      // the shaded bank. The head and back share one material.
      duck.material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, light)
        shader.fragmentShader =
          "uniform vec2 uTwilight; uniform vec3 uWeather;\n" +
          shader.fragmentShader.replace(
            "#include <opaque_fragment>",
            `float rim=smoothstep(.14,.93,dot(normal,vec3(.47,.83,-.31)));
             outgoingLight+=vec3(.097,.179,.32)*rim*uTwilight.y*(1.-.78*uWeather.x);
             #include <opaque_fragment>`,
          )
      }
      duck.traverse((part) => {
        if (part instanceof THREE.Mesh) {
          own(part.geometry)
          own(part.material)
        }
      })
      root!.add(duck)
      return new THREE.Vector4()
    })
    waterMaterial.uniforms.wakes = { value: wakes }
    const trout = rainbowTrout(time)
    own(trout.fish.geometry)
    own(trout.fish.material)
    root.add(trout.fish)
    waterMaterial.uniforms.ripples = { value: trout.ripples }
    const reflectionHeight = { value: 0 }
    waterMaterial.uniforms.reflectionHeight = reflectionHeight
    waterMaterial.vertexShader = `
      uniform mat4 textureMatrix;uniform float reflectionHeight;
      attribute float riverPart, crossStream;
      varying float vRiverPart, vAcross;
      varying vec4 reflectionUv;varying vec3 waterPoint;
      void main(){
        vRiverPart=riverPart;
        vAcross=crossStream;
        vec3 point=position-vec3(0.,0.,reflectionHeight);
        waterPoint=(modelMatrix*vec4(point,1.)).xyz;
        reflectionUv=textureMatrix*vec4(point,1.);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.);
      }`
    waterMaterial.fragmentShader = `
      uniform sampler2D tDiffuse;
      uniform sampler2D siltMap;
      uniform float seconds;
      uniform vec3 riverEntry;
      uniform vec4 wakes[2];
      uniform vec3 ripples[2];
      varying float vRiverPart, vAcross;
      varying vec4 reflectionUv;varying vec3 waterPoint;
      ${lakeWaves}
      void main(){
        vec3 local=waterPoint-riverEntry;
        float plain=smoothstep(810.,925.,local.z);
        float current=texture2D(siltMap,local.xz*vec2(.034,.02)+vec2(0.,seconds*.009)).r;
        float travel=local.z+seconds*1.35+3.6*current+sin(local.x*.52+local.z*.23);
        float shoal=smoothstep(.3,.99,abs(vAcross)+.07*sin(local.z*.58+vAcross*3.));
        float flow=sin(travel*1.8+2.8*sin(local.x*1.32+travel*.34)+1.2*sin(local.x*3.1+travel*.4));
        float riffle=sin(travel*5.2+3.*sin(local.x*1.86+travel*.69));
        float rapid=smoothstep(.35,.93,sin(local.z*.145+sin(local.x*.62)));
        vec2 gradient=waveSlope();
        float detail=1.-smoothstep(.6,3.,fwidth(travel));
        vec2 rippled=texture2D(siltMap,local.xz*vec2(.09,.23)+vec2(seconds*.014,seconds*.11)).rg;
        gradient+=vRiverPart*(.009+.019*rapid)*detail*vec2(flow+riffle*.42,riffle-.24);
        gradient+=vRiverPart*.135*detail*(rippled-.46);
        gradient=mix(gradient,gradient*.6+.024*(current-.38)*vec2(1.,-.65),plain);
        float glint=splashWaves(gradient);
        // Perturb the live reflection along both arms of each wake.
        float crest=0.;
        if(abs(local.z-1009.)<5.){
          for(int i=0;i<2;i++){
            vec2 offset=local.xz-wakes[i].xy, forward=wakes[i].zw;
            vec2 side=vec2(-forward.y,forward.x);
            float aft=-dot(offset,forward), across=dot(offset,side);
            float edge=abs(across)-.11-.34*aft;
            float trail=smoothstep(-.2,.1,aft)*(1.-smoothstep(.15,1.95,aft));
            float ripple=trail*exp(-abs(edge)*12.)*cos(59.*edge-seconds*3.);
            gradient+=.07*ripple*(sign(across)*side+.34*forward);
            crest+=max(0.,ripple);
            // Two expanding rings, born at the upward and downward crossings.
            float age=ripples[i].z;
            if(age>0. && age<1.65){
              vec2 radial=local.xz-ripples[i].xy;
              float radius=length(radial);
              float front=radius-1.05*age;
              float ring=exp(-8.*abs(front))*(1.-smoothstep(.04,1.65,age));
              gradient+=.18*ring*sin(front*52.)*radial/max(radius,.01);
              crest+=ring*(.7+.6*cos(front*52.));
            }
          }
        }
        vec3 normal=normalize(vec3(-gradient.x,1.,-gradient.y));
        vec3 view=normalize(cameraPosition-waterPoint);
        float fresnel=.02037+.97963*pow(1.-clamp(dot(normal,view),0.,1.),5.);
        vec2 uv=reflectionUv.xy/reflectionUv.w+
          reflectionOffset(gradient,length(cameraPosition-waterPoint));
        vec3 reflected=texture2D(tDiffuse,clamp(uv,vec2(.001),vec2(.999))).rgb;
        vec3 water=mix(lakeLight(gradient),
            mix(vec3(.008,.107,.143),vec3(.057,.241,.208),shoal),vRiverPart);
        float shallows=texture2D(siltMap,local.xz*vec2(.009,.005)).r;
        water=mix(water,mix(vec3(.014,.086,.147),vec3(.035,.215,.213),smoothstep(.18,.64,shallows)),plain);
        vec3 color=waterColour(water,reflected,fresnel,glint,view,gradient);
        float silver=smoothstep(.038,.069,gradient.y-.29*gradient.x)+.52*crest;
        color+=vec3(.055,.104,.17)*silver*plain*uTwilight.y*(1.-.82*uWeather.x);
        color=mix(color,outsideColour(vec3(.18,.38,.42)+.08*current),.65*smoothstep(1070.,1220.,local.z));
        float foam=smoothstep(1.48,1.95,flow+riffle)*rapid*(.045+.11*shoal);
        color+=outsideColour(vRiverPart*detail*(vec3(.71,.9,.96)*(foam+.16*crest)
          +vec3(.004,.008,.007)*(flow+.4*riffle)*rapid*(.33+.56*shoal)*(1.-.94*plain))
          +plain*(current-.378)*vec3(.039,.074,.057));
        float transmission=vRiverPart*(.12+.48*shoal)*(1.-fresnel);
        gl_FragColor=linearToOutputTexel(vec4(max(color,vec3(0.)),1.-transmission));
      }`
    waterMaterial.transparent = true
    waterMaterial.depthWrite = true
    waterMaterial.needsUpdate = true
    performance.mark("river:flowers")
    const { meadow, reeds, rushes, showRushes } = await buildIrises(
      time,
      barHeight,
      marsh,
      banks,
      light,
      pause,
    )
    performance.mark("river:forest")
    const riparian = await streamBanks(shore.geometry, time, foliage, light, cast, pause)
    const stands = (riparian.children as THREE.InstancedMesh[]).map((mesh) => {
      own(mesh)
      own(mesh.geometry)
      own(mesh.material as THREE.Material)
      mesh.frustumCulled = false
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      return { mesh, roots: mesh.instanceMatrix.array.slice() }
    })
    root.add(riparian)
    meadow.traverse((mesh) => {
      if (!(mesh instanceof THREE.InstancedMesh)) return
      own(mesh)
      own(mesh.geometry)
      own(mesh.material as THREE.Material)
    })
    own(rushes.geometry)
    root.add(meadow, own(reeds), own(rushes))
    const closeIrises = meadow.getObjectByName("iris-foreground") as THREE.InstancedMesh
    const fullFlower = closeIrises.geometry
    const distantFlower = (meadow.getObjectByName("iris-drift") as THREE.InstancedMesh).geometry
    const sky = new THREE.Mesh(
      own(new THREE.SphereGeometry(5000, 32, 20)),
      own(
        new THREE.ShaderMaterial({
          uniforms: light,
          vertexShader: `varying vec3 skyPoint;void main(){skyPoint=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
          fragmentShader: `varying vec3 skyPoint;
          ${outdoorLight}
          void main(){
            float h=smoothstep(0.,.65,normalize(skyPoint).y);
            vec3 colour=mix(vec3(.749,.847,.902),vec3(.325,.608,.808),h);
            colour=mix(colour,vec3(.54,.62,.69)-.17*h,uWeather.x);
            gl_FragColor=linearToOutputTexel(vec4(outsideColour(pow(colour,vec3(2.2))),1.));
          }`,
          side: THREE.BackSide,
          depthWrite: false,
          transparent: false,
          toneMapped: false,
        }),
      ),
    )
    sky.name = "river-sky"
    sky.renderOrder = -2
    root.add(sky)
    const hemisphere = new THREE.HemisphereLight("#e1f2ff", "#9d9e7c", 2.12)
    const sun = new THREE.DirectionalLight("#fff1cf", 3.6)
    const daylight = sun.color.clone(),
      moonlight = new THREE.Color("#88baff")
    const sunOffset = new THREE.Vector3(-122, 94, -52)
    sun.position.copy(sunOffset)
    root.add(hemisphere, sun, sun.target)
    root.visible = false
    outside.add(root)
    root.updateMatrixWorld(true)
    // Switch branches and needles as one. A 3D trunk drawn over the baked
    // canopy shows up as a second, bare tree as the camera turns.
    let crownBudget = 8
    const treeBatches = new Map<
      string,
      { sources: THREE.InstancedMesh[]; parts: THREE.InstancedMesh[] }
    >()
    for (const cell of treeCells) {
      const far = cell.children[cell.children.length - 1]
      const mesh = (
        far instanceof THREE.InstancedMesh ? far : far.getObjectByProperty("isInstancedMesh", true)
      ) as THREE.InstancedMesh
      const key = mesh.geometry.uuid
      if (!treeBatches.has(key)) treeBatches.set(key, { sources: [], parts: [] })
      const batch = treeBatches.get(key)!
      batch.sources.push(mesh)
      if (cell.children.length === 2 && batch.parts.length === 0)
        cell.children[0].traverse((object) => {
          if (object instanceof THREE.InstancedMesh) batch.parts.push(object)
        })
      cell.visible = false
    }
    const inverseRoot = root.matrixWorld.clone().invert()
    // Reuse the seven scans across cells. The original cell test submitted
    // every boulder in a 90 m section, even on the bank behind the viewer.
    const scans = new Map<
      THREE.BufferGeometry,
      { material: THREE.Material; matrices: THREE.Matrix4[] }
    >()
    for (const cell of rockCells) {
      await pause()
      const mesh = cell.children[0].getObjectByProperty(
        "isInstancedMesh",
        true,
      ) as THREE.InstancedMesh
      if (!scans.has(mesh.geometry))
        scans.set(mesh.geometry, { material: mesh.material as THREE.Material, matrices: [] })
      const scan = scans.get(mesh.geometry)!
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, instance)
        instance.premultiply(mesh.matrixWorld).premultiply(inverseRoot)
        const size = instance.getMaxScaleOnAxis()
        if (instance.elements[14] > 1150 && size > 1 && outcrops.length)
          instance.setPosition(outcrops.pop()!)
        spreadInstance()
        // Bury the base in the slope, with a penumbra away from the sun.
        instance.elements[13] -= Math.min(0.48, size * 0.092)
        cast(
          instance.elements[12] + size * 0.14,
          instance.elements[14] + size * 0.06,
          size * 0.89,
          0.9,
        )
        scan.matrices.push(instance.clone())
      }
      cell.visible = false
    }
    const rocks = [...scans].map(([geometry, { material, matrices }]) => {
      const mesh = own(new THREE.InstancedMesh(geometry, material, matrices.length))
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.count = 0
      mesh.renderOrder = 1
      mesh.frustumCulled = false
      root!.add(mesh)
      const tints = matrices.map((matrix) => {
        const { x, y, z } = bankPoint.setFromMatrixPosition(matrix)
        const { rock } = depositAt(x, z, y - riverLevel(z))
        return new THREE.Color(
          rock === "hornfels" ? 0x99afba : rock === "marble" ? 0xfff5e1 : 0xd8ccc0,
        ).multiplyScalar(rock === "marble" ? 1.67 : 1.19)
      })
      mesh.setColorAt(0, tints[0])
      mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage)
      return { mesh, matrices, tints }
    })
    const trees = await Promise.all(
      [...treeBatches.values()].map(async (batch, variant) => {
        const ridge = upland.filter((_, i) => i % treeBatches.size === variant)
        const count = batch.sources.reduce((sum, mesh) => sum + mesh.count, ridge.length)
        // The packed atlas has three columns and two views. Fit the first
        // view's tapered silhouette without rescaling the painted branches.
        const u = batch.sources[0].geometry.getAttribute("uv").getX(0)
        const geometry = own(new THREE.BufferGeometry())
        const vertices = [],
          uv = []
        for (const [width, y] of [
          [0.38, -0.025],
          [0.34, 0.48],
          [0.17, 1.03],
        ]) {
          for (const x of [-width, width]) {
            vertices.push(x, y, 0)
            uv.push(u + (x + 0.6) / 3.6, (y + 0.1) / 2.4)
          }
        }
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3))
        geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
        geometry.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4])
        const capeTrees = headlands.filter((_, i) => i % treeBatches.size === variant)
        const detailed = new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(
          THREE.DynamicDrawUsage,
        )
        geometry.setAttribute("riverDetailed", detailed)
        const material = batch.sources[0].material as THREE.MeshBasicMaterial
        material.alphaTest = 0.34
        const far = own(new THREE.InstancedMesh(geometry, material, count))
        const matrices: THREE.Matrix4[] = []
        const positions: THREE.Vector3[] = []
        const bins = new Map<number, number[]>()
        for (const [i, point] of ridge.entries()) {
          const height = 8.2 + 3.7 * Math.sin(i * 9.27) + 2.4 * Math.cos(point.z * 0.17)
          const bin = Math.floor(point.z / 30)
          if (!bins.has(bin)) bins.set(bin, [])
          bins.get(bin)!.push(matrices.length)
          positions.push(point)
          matrices.push(new THREE.Matrix4().makeScale(height, height, height).setPosition(point))
        }
        for (const mesh of batch.sources) {
          await pause()
          for (let i = 0; i < mesh.count; i++) {
            mesh.getMatrixAt(i, instance)
            instance.premultiply(mesh.matrixWorld).premultiply(inverseRoot)
            spreadInstance(true)
            const point = new THREE.Vector3().setFromMatrixPosition(instance)
            if (point.z > 1220 && capeTrees.length) {
              point.copy(capeTrees.pop()!)
              instance.setPosition(point)
            }
            // Vary canopy height at the water's edge and open two sight lines.
            const clearing =
              Math.sin(point.z * 0.052 + point.x * 0.128) +
              Math.cos(point.z * 0.039 - point.x * 0.09)
            const thin = THREE.MathUtils.smoothstep(clearing, 0.35, 1.8)
            if (point.z >= 0 && point.z < 76) {
              point.y += (1 - THREE.MathUtils.smoothstep(point.z, 2, 76)) * 1.25
              instance.setPosition(point)
            }
            const scale =
              1 -
              0.37 * THREE.MathUtils.smoothstep(point.z, 850, 1010) -
              (0.1 + 0.17 * THREE.MathUtils.smoothstep(point.y - riverLevel(point.z), 5, 12)) *
                THREE.MathUtils.smoothstep(point.z, 1130, 1240)
            instance.scale(
              new THREE.Vector3(
                1 - 0.36 * thin,
                0.97 - 0.43 * thin,
                1 - 0.36 * thin,
              ).multiplyScalar(scale),
            )
            const height = instance.getMaxScaleOnAxis()
            cast(point.x + height * 0.12, point.z + height * 0.05, height * 0.49, 0.74)
            cast(point.x, point.z, height * 0.17, 0.94)
            const index = matrices.length
            matrices.push(instance.clone())
            positions.push(point)
            const bin = Math.floor(point.z / 30)
            if (!bins.has(bin)) bins.set(bin, [])
            bins.get(bin)!.push(index)
          }
        }
        const near = batch.parts.map((part) => {
          const mesh = own(new THREE.InstancedMesh(part.geometry, part.material, crownBudget))
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
          mesh.count = 0
          mesh.frustumCulled = false
          mesh.name = "river-near-tree-pool"
          mesh.renderOrder = 1
          root!.add(mesh)
          return mesh
        })
        far.frustumCulled = false
        far.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
        far.count = 0
        far.name = "river-batched-tree-atlas"
        root!.add(far)
        return { far, near, matrices, positions, bins, detailed }
      }),
    )
    // Only the batches are drawable. Avoid recompiling and traversing the
    // thousands of source instances on every frame of the shared scene.
    for (const cell of lodNodes) cell.removeFromParent()
    const localCamera = new THREE.Vector3()
    const lastTrees = new THREE.Vector3(Infinity, Infinity, Infinity)
    const lastTreeLook = new THREE.Quaternion()
    const treeFrustum = new THREE.Frustum()
    const viewProjection = new THREE.Matrix4()
    const treeBounds = new THREE.Sphere()
    root.visible = false
    const grassVisibility = grass.map(() => false)
    const reflectRiver: typeof water.onBeforeRender = (...args) => {
      if (reveal.value === 0 || !root!.visible) return reflect.apply(water, args)
      reflection.value = 1
      bed.visible = false
      // The reflection target cannot resolve fine petal pleats. Keep all
      // the original stems, their pigment, and the same animated wind phase.
      const flower = closeIrises.geometry
      closeIrises.geometry = distantFlower
      for (const batch of trees) for (const mesh of batch.near) mesh.visible = false
      grass.forEach((mesh, index) => {
        grassVisibility[index] = mesh.visible
        mesh.visible = false
      })
      try {
        reflect.apply(water, args)
      } finally {
        reflection.value = 0
        bed.visible = true
        closeIrises.geometry = flower
        for (const batch of trees) for (const mesh of batch.near) mesh.visible = true
        grass.forEach((mesh, index) => {
          mesh.visible = grassVisibility[index]
        })
      }
    }
    return {
      async prepare(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) {
        performance.mark("river:compile")
        // Compile the two outdoor passes without reparenting the live water
        // or compiling the entire cabin under the outdoor lighting.
        const staging = new THREE.Scene()
        staging.children.push(root!, water)
        const compile = async (reflected: boolean) => {
          if (closed || isCancelled()) throw Error("River loading cancelled")
          const previous = renderer.getRenderTarget()
          root!.visible = true
          water.material = waterMaterial
          try {
            renderer.setRenderTarget(reflected ? water.getRenderTarget() : previous)
            // Restore the live scene before waiting for the GPU.
            return compileScene(renderer, staging, camera, () => closed || isCancelled(), pause)
          } finally {
            renderer.setRenderTarget(previous)
            root!.visible = false
            water.material = originalMaterial
          }
        }
        await compile(false)
        // Reflection targets use linear output. Finish each variant before
        // changing material programs for the next one.
        await compile(true)
        performance.mark("river:upload")
        // Program compilation does not upload the compressed forest atlas or
        // terrain maps. Spread first use across frames while the cabin is live.
        for (const resource of resources) {
          if (!(resource instanceof THREE.Texture)) continue
          if (closed || isCancelled() || renderer.getContext().isContextLost())
            throw Error("River loading cancelled")
          renderer.initTexture(resource)
          await pause()
        }
        performance.mark("river:prepared")
      },
      activate() {
        if (closed) return
        active = true
        water.material = originalMaterial
        water.frustumCulled = false
        water.renderOrder = 2
        water.onBeforeRender = reflectRiver
      },
      metadata: {
        trees: Number(root.userData.trees),
        treesLeft: Number(root.userData.treesLeft),
        treesRight: Number(root.userData.treesRight),
        routeLength: Number(root.userData.routeLength),
        densityVertices: Number(root.userData.densityVertices),
        bytes: manifest.files.reduce((sum, file) => sum + file.bytes, 0),
        farTreeBatches: trees.length,
      },
      place(point: THREE.Vector3) {
        entry.value.copy(point)
        root!.scale.setScalar(1 / LAKE_SCALE)
        root!.position.copy(point).sub(outside.position).divideScalar(LAKE_SCALE)
        outside.updateMatrixWorld(true)
        lastTrees.set(Infinity, Infinity, Infinity)
      },
      barHeight,
      resizeWater(geometry: THREE.BufferGeometry) {
        // The lake ends exactly at the channel's first section. Only the
        // upstream vertices slope; no overlapping transparent water planes.
        const original = geometry.getAttribute("position")
        const corridor = template.geometry.getAttribute("position")
        const points = new Float32Array((original.count + corridor.count) * 3)
        const parts = new Float32Array(original.count + corridor.count)
        const across = new Float32Array(parts.length)
        const indices = Array.from(geometry.index!.array)
        lakeIndexCount = indices.length
        points.set(original.array)
        const point = new THREE.Vector3()
        water.position.y = 0
        water.updateMatrixWorld()
        const inverseWater = water.matrixWorld.clone().invert()
        for (let i = 0; i < corridor.count; i++) {
          const offset = original.count + i
          point.fromBufferAttribute(corridor, i).applyMatrix4(template.matrix)
          const lateral = (2 * (i % (RIVER_COLUMNS + 1))) / RIVER_COLUMNS - 1
          // Extend beneath the gravel, so irregular portions never expose a gap.
          point.x += 3 * lateral ** 5
          parts[offset] = THREE.MathUtils.smoothstep(point.z, 2.6, 46)
          across[offset] = lateral
          point.add(entry.value).applyMatrix4(inverseWater)
          points.set(point.toArray(), offset * 3)
        }
        geometry.setAttribute("position", new THREE.BufferAttribute(points, 3))
        geometry.setAttribute("riverPart", new THREE.BufferAttribute(parts, 1))
        geometry.setAttribute("crossStream", new THREE.BufferAttribute(across, 1))
        geometry.setIndex([
          ...indices,
          ...Array.from(template.geometry.index!.array, (index) => index + original.count),
        ])
        geometry.setDrawRange(0, lakeIndexCount)
        geometry.computeBoundingSphere()
      },
      update(camera: THREE.PerspectiveCamera, seconds: number, blend: number) {
        time.value = seconds
        reveal.value = blend
        // Preserve the original lake shader and exact rasterization until the
        // shore transition begins; the appended surfaces belong to that phase.
        water.material = blend === 0 ? originalMaterial : waterMaterial
        water.geometry.setDrawRange(0, blend === 0 ? lakeIndexCount : Infinity)
        root!.visible = blend > 0
        reflectionHeight.value = riverLevel(camera.position.z - entry.value.z) / LAKE_SCALE
        water.position.y = reflectionHeight.value
        water.updateMatrixWorld()
        if (!root!.visible) return
        sun.color.copy(daylight).lerp(moonlight, uTwilight.value.y)
        sun.intensity = 3.6 * (1 - 0.78 * uWeather.value.x) * (1 - 0.58 * uTwilight.value.y)
        hemisphere.intensity = 2.12 * (1 - 0.74 * uTwilight.value.y)
        localCamera.copy(camera.position).sub(entry.value)
        meadow.visible = localCamera.z > 760
        closeIrises.geometry = localCamera.z > 975 ? fullFlower : distantFlower
        reeds.visible = localCamera.z > -225 && localCamera.z < 12
        trout.fish.visible = localCamera.z > 895
        if (trout.fish.visible) trout.update()
        for (const [i, duck] of ducks.entries()) {
          duck.visible = localCamera.z > 895
          if (duck.visible) paddle(duck, wakes[i], seconds, i)
        }
        if (
          localCamera.distanceToSquared(lastTrees) > 2.25 ||
          1 - Math.abs(camera.quaternion.dot(lastTreeLook)) > 0.00005
        ) {
          lastTrees.copy(localCamera)
          lastTreeLook.copy(camera.quaternion)
          camera.updateMatrixWorld()
          treeFrustum.setFromProjectionMatrix(
            viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
          )
          showStones(localCamera)
          showRushes(localCamera.z)
          // The many short willow shoots subtend very little beyond the
          // next bend. Test their individual crowns, including the reflection.
          for (const { mesh, roots } of stands) {
            let count = 0
            for (let i = 0; i < roots.length; i += 16) {
              const h = roots[i + 5]
              treeBounds.center.fromArray(roots, i + 12)
              if (treeBounds.center.distanceToSquared(localCamera) > (95 + 33 * h) ** 2) continue
              treeBounds.center.add(entry.value)
              treeBounds.radius = 2 * h + 4
              if (treeFrustum.intersectsSphere(treeBounds))
                mesh.setMatrixAt(count++, instance.fromArray(roots, i))
            }
            updateInstances(mesh, count)
          }
          for (const { mesh, matrices, tints } of rocks) {
            let visible = 0
            for (let i = 0; i < matrices.length; i++) {
              const matrix = matrices[i]
              treeBounds.center.setFromMatrixPosition(matrix)
              const distance = treeBounds.center.distanceToSquared(localCamera)
              if (distance > 124 * 124) continue
              const size = matrix.getMaxScaleOnAxis()
              if (size * size < distance * 0.000035) continue
              treeBounds.center.add(entry.value)
              treeBounds.radius = size * 1.15 + 2
              if (treeFrustum.intersectsSphere(treeBounds)) {
                mesh.setColorAt(visible, tints[i])
                mesh.setMatrixAt(visible++, matrix)
              }
            }
            updateInstances(mesh, visible)
          }
          for (const batch of trees) {
            const candidates: {
              index: number
              coverage: number
              slot: number
            }[] = []
            const bin = Math.floor(localCamera.z / 30)
            let visible = 0
            for (let b = bin - 2; b <= bin + 23; b++)
              for (const index of batch.bins.get(b) ?? []) {
                const point = batch.positions[index]
                const dx = point.x - localCamera.x
                const dz = point.z - localCamera.z
                const distanceSq = dx * dx + dz * dz
                if (distanceSq > 680 * 680) continue
                const height = batch.matrices[index].getMaxScaleOnAxis()
                treeBounds.center.copy(point).add(entry.value)
                treeBounds.center.y += height * 0.5
                // Include the complete crown and atlas border at view edges.
                treeBounds.radius = height * 0.72 + 2
                if (!treeFrustum.intersectsSphere(treeBounds)) continue
                const slot = visible++
                batch.far.setMatrixAt(slot, batch.matrices[index])
                batch.detailed.setX(slot, 0)
                if (distanceSq < 32 * 32)
                  candidates.push({ index, coverage: (height * height) / distanceSq, slot })
              }
            candidates.sort((a, b) => b.coverage - a.coverage)
            const crowns = candidates.slice(0, crownBudget)
            for (const { slot } of crowns) batch.detailed.setX(slot, 1)
            updateInstances(batch.far, visible, batch.detailed)
            for (const mesh of batch.near) {
              for (const [i, { index }] of crowns.entries())
                mesh.setMatrixAt(i, batch.matrices[index])
              updateInstances(mesh, crowns.length)
            }
          }
        }
      },
      lowerDetail() {
        crownBudget = Math.max(2, Math.floor(crownBudget * 0.65))
        lastTrees.set(Infinity, Infinity, Infinity)
        for (const mesh of grass) mesh.count = Math.max(2000, Math.round(mesh.count * 0.75))
      },
      dispose,
    }
  } catch (error) {
    dispose()
    throw error
  }
}
