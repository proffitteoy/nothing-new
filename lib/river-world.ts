import * as THREE from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"
import type { Reflector } from "three/addons/objects/Reflector.js"
import { LAKE_SCALE } from "./world-camera"
import { buildShore, RIVER_COLUMNS, riverLevel, spreadBank } from "./river-shore"
import { buildIrises } from "./river-irises"
import { mallard, paddle, rainbowTrout } from "./cabin-wildlife"
import manifest from "../public/home-river/manifest.json"
import { compileScene, preloadRiverModel } from "../app/projects/room-preload"

// The authoring scene owns procedural generation. The website loads its packed
// geometry, instances and baked tree atlas into the existing room renderer.
export async function buildRiverWorld(
  outside: THREE.Group,
  water: Reflector,
  isCancelled = () => false,
) {
  const resources = new Set<{ dispose: () => void }>()
  let closed = false
  let root: THREE.Group | null = null
  const originalMaterial = water.material as THREE.ShaderMaterial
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
  const texture = async (name: string, srgb = false) => {
    const image = own(await new THREE.TextureLoader().loadAsync("/home-river/" + name))
    image.wrapS = image.wrapT = THREE.RepeatWrapping
    image.anisotropy = 2
    if (srgb) image.colorSpace = THREE.SRGBColorSpace
    return image
  }
  const loadWorld = async () => {
    const data = await preloadRiverModel()
    if (isCancelled()) throw Error("River loading cancelled")
    performance.mark("river:decode")
    const gltf = await new GLTFLoader()
      .setMeshoptDecoder(MeshoptDecoder)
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
    const [asset, rock, soil, rockHeight, soilHeight] = await Promise.all([
      loadWorld(),
      texture(manifest.textures.rockColor, true),
      texture(manifest.textures.soilColor, true),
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
    const fogColor = { value: new THREE.Color("#90b6c8") }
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
            const { x, y, z } = bankPoint
            if (
              (object.name === "wooded-headland" || object.name === "valley-ridge") &&
              ((z < 370 && Math.abs(x) > 110) || (z > 1110 && z < 1500)) &&
              y > riverLevel(z) + 1 &&
              Math.sin(x * 0.062 + z * 0.083) + Math.cos(x * 0.031 - z * 0.092) > 0.1 &&
              Math.sin(983.1 * i) > 0.57
            ) {
              upland.push(new THREE.Vector3(x, y - 0.72, z))
            }
          }
          geometry.computeVertexNormals()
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
      const source = object.material as THREE.Material
      const detail = Number(object.userData.riverTreeDetail ?? 0)
      const key = source.uuid + ":" + role + ":" + detail
      if (!materials.has(key)) {
        const material = own(source.clone())
        material.forceSinglePass = true
        // Fade silhouettes over the horizon without screen-door dithering.
        // Keep depth writes enabled so the water cannot cover the near bank.
        material.transparent = detail !== 0 || role === "terrain" || role === "bed"
        if (!material.transparent) material.blending = THREE.NoBlending
        material.depthWrite = true
        ;(material as THREE.MeshBasicMaterial).fog = false
        if (material instanceof THREE.MeshBasicMaterial) material.toneMapped = false
        const needles = detail === 1 && source.alphaTest > 0
        material.customProgramCacheKey = () => "river-v4:" + role + ":" + detail + ":" + needles
        material.onBeforeCompile = (shader) => {
          shader.uniforms.riverSeconds = time
          shader.uniforms.riverReveal = reveal
          shader.uniforms.riverReflection = reflection
          shader.uniforms.riverEntry = entry
          shader.uniforms.riverFogColor = fogColor
          shader.vertexShader = "varying vec3 vRiverWorld;\n" + shader.vertexShader
          shader.fragmentShader =
            `varying vec3 vRiverWorld;
            uniform vec3 riverFogColor;uniform float riverReveal,riverReflection;
            float riverLevel(float z){
              return .006*max(0.,z-2.6)+.046*clamp(z-1080.,0.,160.)+.065*clamp(z-1240.,0.,230.);
            }
            uniform vec3 riverEntry;\n` + shader.fragmentShader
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
            float riverLod=${detail === 1 ? (needles ? "riverFine" : "1.-smoothstep(42.,60.,riverRange)") : detail === -1 ? "mix(1.-riverFine*vRiverDetailed,1.,riverReflection)" : detail === 2 ? "1.-smoothstep(mix(78.,44.,riverReflection),mix(124.,72.,riverReflection),riverRange)" : "1."};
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
          shader.vertexShader = shader.vertexShader
            .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + wind)
            .replace(
              "#include <project_vertex>",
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
                vRiverWorld=(modelMatrix*riverPoint).xyz;`,
            )
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <tonemapping_fragment>",
            `
            float riverDistance=length(vRiverWorld-cameraPosition);
            vec3 local=vRiverWorld-riverEntry;
            float riverHeight=local.y-riverLevel(local.z);
            float riverFog=.71*(1.-exp(-max(riverDistance-21.,0.)*.00165));
            float sunBreak=.5+.27*sin(local.x*.081+local.z*.049+.9*sin(local.z*.14))
              +.16*cos(local.z*.38-local.x*.26)+.07*sin(local.x*.72+local.y*.71);
            ${
              detail === -1 || detail === 1
                ? `
              // Baked and live crowns share the same pale skylight and sun gaps.
              float canopy=smoothstep(.25,12.,riverHeight);
              vec3 fir=gl_FragColor.rgb;
              float light=dot(fir,vec3(.22,.69,.09));
              float tips=smoothstep(.014,.18,light);
              vec3 shaded=mix(fir,light*vec3(.51,1.28,1.04),.67)*vec3(.95,1.36,1.36);
              vec3 sunlit=light*vec3(2.38,3.18,1.17)+vec3(.014,.031,.008);
              float beam=smoothstep(.37,.91,sunBreak+.18*tips);
              gl_FragColor.rgb=mix(shaded,sunlit,beam*(.12+.75*canopy))*(.53+.6*canopy)
                +vec3(.004,.016,.023);
            `
                : detail === 2
                  ? `
              gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(dot(gl_FragColor.rgb,vec3(.22,.69,.09))),.48);
              gl_FragColor.rgb*=mix(vec3(.36,.47,.48),vec3(.83,.91,.96),smoothstep(.02,.76,riverHeight));
            `
                  : ""
            }
            gl_FragColor.rgb=mix(gl_FragColor.rgb,riverFogColor,riverFog);
            gl_FragColor.a=riverCoverage*riverLod;
            #include <tonemapping_fragment>`,
          )
          if (role === "gravel") {
            shader.uniforms.stoneSurface = { value: soil }
            shader.fragmentShader =
              "uniform sampler2D stoneSurface;\n" +
              shader.fragmentShader.replace(
                "#include <color_fragment>",
                `#include <color_fragment>
              vec3 localStone=vRiverWorld-riverEntry;
              vec2 stoneUv=localStone.xz*.81+localStone.y*vec2(.43,.56);
              float fleck=texture2D(stoneSurface,stoneUv).g;
              float wet=smoothstep(.01,.45,localStone.y-riverLevel(localStone.z));
              diffuseColor.rgb*=(.25+fleck*2.75)*mix(vec3(.37,.49,.57),vec3(.83,.88,.95),wet);`,
              )
            return
          }
          if (role !== "terrain" && role !== "bed") return
          Object.assign(shader.uniforms, {
            riverRock: { value: rock },
            riverSoil: { value: soil },
            riverRockHeight: { value: rockHeight },
            riverSoilHeight: { value: soilHeight },
            riverContact: { value: contact },
          })
          shader.vertexShader =
            `attribute float _skylight;
            varying float vRiverSky; varying vec3 vRiverNormal;\n` + shader.vertexShader
          shader.vertexShader = shader.vertexShader.replace(
            "#include <defaultnormal_vertex>",
            `
            #include <defaultnormal_vertex>
            vRiverNormal=inverseTransformDirection(transformedNormal,viewMatrix);
            vRiverSky=_skylight;`,
          )
          shader.fragmentShader =
            `
            varying float vRiverSky; varying vec3 vRiverNormal;
            uniform sampler2D riverRock,riverSoil,riverRockHeight,riverSoilHeight,riverContact;\n` +
            shader.fragmentShader
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <color_fragment>",
            `
            #include <color_fragment>
            vec3 riverN=normalize(vRiverNormal);
            vec3 rel=vRiverWorld-riverEntry;
            float above=rel.y-riverLevel(rel.z);
            // Anchor both maps in world space. Changing UV scale with
            // elevation stretches a stripe across every distant riverbank.
            vec2 base=rel.xz+rel.y*vec2(.37,.53);
            vec2 gravelUv=base*.47, soilUv=base*.235;
            float patchNoise=texture2D(riverSoilHeight,base*.047).r*2.-1.;
            float grassLine=smoothstep(.13,.85,above+patchNoise*.57);
            float cover=smoothstep(.48,.92,riverN.y)*grassLine;
            vec3 moss=texture2D(riverRock,gravelUv).rgb;
            vec3 soil=texture2D(riverSoil,soilUv).rgb;
            float grit=dot(moss*.45+soil*.55,vec3(.22,.69,.09));
            vec3 dryStone=vec3(.71,.77,.83)*grit;
            vec3 floorColor=mix(moss*vec3(.34,.61,.55),soil*vec3(.32,.76,.52),.48);
            float highland=smoothstep(1150.,1250.,rel.z);
            float delta=smoothstep(-84.,-60.,rel.z)*(1.-smoothstep(-19.,0.,rel.z));
            cover=max(cover,delta*smoothstep(.02,.17,above));
            floorColor+=delta*vec3(.035,.066,.012);
            float meadow=smoothstep(840.,895.,rel.z)*(1.-highland);
            float pasture=meadow*smoothstep(10.,37.,length(rel.xz-vec2(-74.,1008.)));
            // Sample the soil at two landscape scales to break up the grazed
            // terraces, fine silt and patches of flowering wet meadow.
            vec2 wash=rel.xz+vec2(4.*sin(rel.z*.065),5.*cos(rel.x*.09));
            float silt=texture2D(riverSoilHeight,wash*vec2(.0062,.0028)).r;
            float tuft=texture2D(riverRockHeight,wash*vec2(.017,.0085)).r;
            float meadowNoise=.52*silt+.32*tuft+.08*(patchNoise+1.);
            float hummock=smoothstep(.32,.49,meadowNoise);
            cover=max(cover,meadow*smoothstep(.015+.078*pasture,.14+.2*pasture,above+.17*pasture*patchNoise));
            floorColor+=meadow*vec3(.012,.026,.008)*(.62+.38*patchNoise);
            vec3 herbs=mix(vec3(.025,.094,.073),vec3(.115,.239,.124),hummock);
            float bloom=(1.-smoothstep(.265,.343,meadowNoise))*smoothstep(.18,.35,above);
            herbs=mix(herbs,vec3(.174,.152,.365),bloom);
            floorColor=mix(floorColor,herbs*(.62+1.65*grit+.46*patchNoise),pasture);
            dryStone=mix(dryStone,vec3(.29,.305,.25)*(.65+grit+.34*patchNoise),pasture);
            // Coarse, poorly sorted till at the narrows. At the opposite
            // end the pale apron spreads from the mouth of the rock gorge.
            float till=smoothstep(798.,828.,rel.z)*(1.-smoothstep(852.,888.,rel.z));
            float radial=abs(rel.x+8.-.375*(rel.z-1200.));
            float cone=smoothstep(1070.,1120.,rel.z)*(1.-smoothstep(.29,.65,radial/max(1.,1240.-rel.z)+.22*patchNoise));
            float bare=max(.62*highland,max(cone,.81*till));
            cover*=1.-bare*smoothstep(.22,.47,.51+.47*patchNoise-.19*hummock);
            dryStone=mix(dryStone,vec3(.8,.83,.85)*(.025+1.33*grit),max(highland,till));
            floorColor=mix(floorColor,vec3(.046,.097,.071)*(.63+1.5*grit+.8*silt),highland);
            float cliff=highland*smoothstep(3.,12.,above);
            dryStone*=mix(1.,.18+.65*silt+.51*tuft,cliff);
            cover*=1.-cliff*smoothstep(.26,.4,meadowNoise);
            dryStone=mix(dryStone,vec3(.48,.417,.333)*(.71+grit+.43*patchNoise),cone*(1.-highland));
            float dry=smoothstep(.02,.55,above+.23*patchNoise);
            dry=mix(dry,smoothstep(-.09,.11,above+.045*patchNoise),pasture);
            float shafts=mix(.86+.33*sin(rel.x*.31+rel.z*.18+3.*patchNoise),.54+.87*silt,pasture+highland);
            vec2 shadowUv=(rel.xz*3.+vec2(768.,320.))/vec2(1024.,4096.);
            float shade=texture2D(riverContact,shadowUv).r*(1.-smoothstep(.47,.5,max(abs(shadowUv.x-.5),abs(shadowUv.y-.5))));
            diffuseColor.rgb*=mix(dryStone,floorColor,cover)*mix(vec3(.24,.45,.49),vec3(1.),dry)*shafts;
            diffuseColor.rgb*=1.-shade*vec3(1.,.94,.82);
            float riverRelief=mix(texture2D(riverRockHeight,gravelUv).r,
              texture2D(riverSoilHeight,soilUv).r,cover);`,
          )
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <normal_fragment_maps>",
            `
            #include <normal_fragment_maps>
            vec3 riverDx=dFdx(vRiverWorld),riverDy=dFdy(vRiverWorld);
            vec3 riverR1=cross(riverDy,riverN),riverR2=cross(riverN,riverDx);
            float riverDet=dot(riverDx,riverR1);
            vec3 riverBump=normalize(abs(riverDet)*riverN-sign(riverDet)*.068*
              (dFdx(riverRelief)*riverR1+dFdy(riverRelief)*riverR2));
            normal=normalize(mat3(viewMatrix)*riverBump);`,
          )
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <aomap_fragment>",
            `
            #include <aomap_fragment>
            reflectedLight.indirectDiffuse*=vRiverSky;`,
          )
        }
        materials.set(key, material)
      }
      object.material = materials.get(key)!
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
      vec2 slope(vec2 d,float wavelength,float amplitude){
        float k=6.2831853/wavelength;
        vec2 pos=waterPoint.xz;
        vec2 drift=vec2(sin(.38*pos.x+.19*pos.y+seconds*.4),cos(.43*pos.y-.27*pos.x-seconds*.25));
        float phase=k*dot(d,pos+.43*drift)-sqrt(9.81*k)*seconds;
        float band=1.-smoothstep(.65,3.,fwidth(phase));
        return d*(amplitude*k*band*cos(phase+2.5*dot(d,drift)));
      }
      void main(){
        vec3 local=waterPoint-riverEntry;
        float plain=smoothstep(810.,925.,local.z);
        float current=texture2D(siltMap,local.xz*vec2(.034,.02)+vec2(0.,seconds*.009)).r;
        float travel=local.z+seconds*1.35+3.6*current+sin(local.x*.52+local.z*.23);
        float shoal=smoothstep(.3,.99,abs(vAcross)+.07*sin(local.z*.58+vAcross*3.));
        float flow=sin(travel*1.8+2.8*sin(local.x*1.32+travel*.34)+1.2*sin(local.x*3.1+travel*.4));
        float riffle=sin(travel*5.2+3.*sin(local.x*1.86+travel*.69));
        float rapid=smoothstep(.35,.93,sin(local.z*.145+sin(local.x*.62)));
        vec2 gradient=slope(vec2(.64,.768),5.3,.009)+slope(vec2(.8,.6),1.8,.004)
          +slope(vec2(-.6,.8),.72,.0016)+slope(vec2(.28,-.96),.31,.0006);
        float detail=1.-smoothstep(.6,3.,fwidth(travel));
        vec2 rippled=texture2D(siltMap,local.xz*vec2(.09,.23)+vec2(seconds*.014,seconds*.11)).rg;
        gradient+=vRiverPart*(.009+.019*rapid)*detail*vec2(flow+riffle*.42,riffle-.24);
        gradient+=vRiverPart*.135*detail*(rippled-.46);
        gradient=mix(gradient,gradient*.6+.024*(current-.38)*vec2(1.,-.65),plain);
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
          gradient*mix(.085,.121,vRiverPart)/(1.+length(cameraPosition-waterPoint)*.01);
        vec3 reflected=texture2D(tDiffuse,clamp(uv,vec2(.001),vec2(.999))).rgb;
        vec3 water=mix(mix(vec3(.021,.109,.159),vec3(.042,.213,.219),
            .5+.5*sin(waterPoint.x*.061+waterPoint.z*.029+1.6*sin(.042*waterPoint.z))),
            mix(vec3(.008,.107,.143),vec3(.057,.241,.208),shoal),vRiverPart);
        float shallows=texture2D(siltMap,local.xz*vec2(.009,.005)).r;
        water=mix(water,mix(vec3(.014,.086,.147),vec3(.035,.215,.213),smoothstep(.18,.64,shallows)),plain);
        vec3 color=mix(water,reflected,fresnel);
        color=mix(color,vec3(.18,.38,.42)+.08*current,.65*smoothstep(1070.,1220.,local.z));
        float foam=smoothstep(1.48,1.95,flow+riffle)*rapid*(.045+.11*shoal);
        color+=vRiverPart*detail*(vec3(.71,.9,.96)*(foam+.16*crest)
          +vec3(.004,.008,.007)*(flow+.4*riffle)*rapid*(.33+.56*shoal)*(1.-.94*plain));
        color+=plain*(current-.378)*vec3(.039,.074,.057);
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
      pause,
    )
    performance.mark("river:forest")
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
          uniforms: {},
          vertexShader: `varying vec3 skyPoint;void main(){skyPoint=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
          fragmentShader: `varying vec3 skyPoint;void main(){float h=smoothstep(0.,.65,normalize(skyPoint).y);vec3 colour=mix(vec3(.749,.847,.902),vec3(.325,.608,.808),h);gl_FragColor=vec4(colour,1.);}`,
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
    const sunOffset = new THREE.Vector3(-122, 94, -52)
    sun.position.copy(sunOffset)
    root.add(hemisphere, sun, sun.target)
    root.visible = false
    outside.add(root)
    root.updateMatrixWorld(true)
    // Middle distance uses real trunks and roots with a baked crown. Only
    // the largest projected crowns earn a full mesh. The rest use the atlas.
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
      return { mesh, matrices }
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
        material.alphaTest = 0.42
        const far = own(new THREE.InstancedMesh(geometry, material, count))
        const matrices: THREE.Matrix4[] = []
        const positions: THREE.Vector3[] = []
        const bins = new Map<number, number[]>()
        for (const [i, point] of ridge.entries()) {
          const height = 6.5 + 3.1 * Math.sin(i * 9.27) + 2.3 * Math.cos(point.z * 0.17)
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
            cast(point.x + height * 0.12, point.z + height * 0.05, height * 0.36, 0.63)
            const index = matrices.length
            matrices.push(instance.clone())
            positions.push(point)
            const bin = Math.floor(point.z / 30)
            if (!bins.has(bin)) bins.set(bin, [])
            bins.get(bin)!.push(index)
          }
        }
        const near = batch.parts.map((part) => {
          const mesh = own(new THREE.InstancedMesh(part.geometry, part.material, 30))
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
          for (const { mesh, matrices } of rocks) {
            let visible = 0
            for (const matrix of matrices) {
              treeBounds.center.setFromMatrixPosition(matrix)
              const distance = treeBounds.center.distanceToSquared(localCamera)
              const size = matrix.getMaxScaleOnAxis()
              if (distance > 124 * 124 || size * size < distance * 0.000035) continue
              treeBounds.center.add(entry.value)
              treeBounds.radius = size * 1.15 + 2
              if (treeFrustum.intersectsSphere(treeBounds)) mesh.setMatrixAt(visible++, matrix)
            }
            mesh.count = visible
            mesh.instanceMatrix.needsUpdate = true
          }
          for (const batch of trees) {
            const candidates: {
              index: number
              distance: number
              coverage: number
              slot: number
            }[] = []
            const bin = Math.floor(localCamera.z / 30)
            let visible = 0
            for (let b = bin - 2; b <= bin + 23; b++)
              for (const index of batch.bins.get(b) ?? []) {
                const point = batch.positions[index]
                const distance = Math.hypot(point.x - localCamera.x, point.z - localCamera.z)
                if (distance > 680) continue
                const height = batch.matrices[index].getMaxScaleOnAxis()
                treeBounds.center.copy(point).add(entry.value)
                treeBounds.center.y += height * 0.5
                // Include the complete crown and atlas border at view edges.
                treeBounds.radius = height * 0.72 + 2
                if (!treeFrustum.intersectsSphere(treeBounds)) continue
                const slot = visible++
                batch.far.setMatrixAt(slot, batch.matrices[index])
                batch.detailed.setX(slot, 0)
                if (distance < 62)
                  candidates.push({ index, distance, coverage: height / distance, slot })
              }
            batch.far.count = visible
            batch.far.instanceMatrix.needsUpdate = true
            candidates.sort((a, b) => b.coverage - a.coverage)
            const trunks = candidates.slice(0, 30)
            const crowns = trunks.filter((tree) => tree.distance < 32).slice(0, crownBudget)
            for (const { slot } of crowns) batch.detailed.setX(slot, 1)
            batch.detailed.needsUpdate = true
            for (const mesh of batch.near) {
              const selected = (mesh.material as THREE.Material).alphaTest > 0 ? crowns : trunks
              for (const [i, { index }] of selected.entries())
                mesh.setMatrixAt(i, batch.matrices[index])
              mesh.count = selected.length
              mesh.instanceMatrix.needsUpdate = true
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
