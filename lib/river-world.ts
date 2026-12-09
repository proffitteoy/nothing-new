import * as THREE from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"
import type { Reflector } from "three/addons/objects/Reflector.js"
import { LAKE_SCALE } from "./world-camera"
import manifest from "../public/home-river/manifest.json"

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
    image.anisotropy = 8
    if (srgb) image.colorSpace = THREE.SRGBColorSpace
    return image
  }
  const loadWorld = async () => {
    const gltf = await new GLTFLoader()
      .setMeshoptDecoder(MeshoptDecoder)
      .loadAsync("/home-river/" + manifest.world)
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
    const time = { value: 0 }
    const reveal = { value: 0 }
    const reflection = { value: 0 }
    const entry = { value: new THREE.Vector3() }
    const fogColor = { value: new THREE.Color("#b9cdd8") }
    const grass: THREE.InstancedMesh[] = []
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
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      // Outdoor contact shading is baked into the terrain. Full foliage VSM
      // passes cost more than the visible scene; keep live shadows in the room.
      object.castShadow = false
      object.receiveShadow = false
      const role = String(object.userData.riverMaterial ?? "fog")
      if (role === "grass" && object instanceof THREE.InstancedMesh) grass.push(object)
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
        // Terrain, rocks and grass use coverage discard and finish with alpha
        // one. Keep them in the opaque queue so nearer surfaces reject hidden
        // fragments before the expensive terrain shader runs. Only tree fades
        // need blending while the landscape is being revealed.
        material.transparent = Math.abs(detail) === 1
        material.depthWrite = true
        ;(material as THREE.MeshBasicMaterial).fog = false
        if (material instanceof THREE.MeshBasicMaterial) material.toneMapped = false
        material.customProgramCacheKey = () => "river-v3:" + role + ":" + detail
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
            float riverCoverage=${role === "bed" ? "1." : role === "terrain" ? "smoothstep(0.,.3,riverReveal)" : "riverReveal"};
            float riverFine=1.-smoothstep(52.,70.,riverRange);
            float riverLod=${detail === 1 ? "riverFine" : detail === -1 ? "mix(1.-riverFine*vRiverDetailed,1.,riverReflection)" : detail === 2 ? "1.-smoothstep(mix(90.,60.,riverReflection),mix(160.,100.,riverReflection),riverRange)" : "1."};
            if(riverCoverage*riverLod<.002) discard;`,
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
            float riverHeight=max(0.,(vRiverWorld.y+cameraPosition.y)*.5-riverEntry.y-4.);
            float riverFog=1.-exp(-riverDistance*.0006*exp(-riverHeight*.025));
            gl_FragColor.rgb=mix(gl_FragColor.rgb,riverFogColor,riverFog);
            // alphaTest already cut out empty leaf pixels. Normalize the kept
            // pixels so the atlas never behaves like translucent glass.
            ${
              role != "bed"
                ? `
              float threshold=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
              if(threshold>${Math.abs(detail) === 1 ? "riverLod" : "riverCoverage*riverLod"}) discard;
              gl_FragColor.a=${Math.abs(detail) === 1 ? "riverCoverage" : "1."};
            `
                : "gl_FragColor.a=riverCoverage*riverLod;"
            }
            #include <tonemapping_fragment>`,
          )
          if (role !== "terrain" && role !== "bed") return
          Object.assign(shader.uniforms, {
            riverRock: { value: rock },
            riverSoil: { value: soil },
            riverRockHeight: { value: rockHeight },
            riverSoilHeight: { value: soilHeight },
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
            uniform sampler2D riverRock,riverSoil,riverRockHeight,riverSoilHeight;
            float riverHash(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
            float riverNoise(vec3 p){
              vec3 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);
              return mix(mix(mix(riverHash(i),riverHash(i+vec3(1,0,0)),u.x),mix(riverHash(i+vec3(0,1,0)),riverHash(i+vec3(1,1,0)),u.x),u.y),
                mix(mix(riverHash(i+vec3(0,0,1)),riverHash(i+vec3(1,0,1)),u.x),mix(riverHash(i+vec3(0,1,1)),riverHash(i+vec3(1,1,1)),u.x),u.y),u.z)*2.-1.;
            }
            vec4 riverPlanar(sampler2D image,vec3 p,vec3 n,float scale){
              vec3 w=abs(n);w/=max(dot(w,vec3(1.)),.001);
              return texture2D(image,p.yz*scale)*w.x+texture2D(image,p.zx*scale)*w.y+texture2D(image,p.xy*scale)*w.z;
            }\n` + shader.fragmentShader
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <color_fragment>",
            `
            #include <color_fragment>
            vec3 riverN=normalize(vRiverNormal);
            float riverScale=${role === "bed" ? "0.8" : "0.22"};
            float riverSoilCover=${role === "bed" ? "0.0" : "smoothstep(.86,.98,riverN.y)*smoothstep(-.22,.45,riverNoise(vRiverWorld*.035))"};
            vec3 riverAlbedo=mix(riverPlanar(riverRock,vRiverWorld,riverN,riverScale).rgb*${role === "bed" ? "vec3(.178,.266,.231)" : "vec3(.48,.56,.57)"},
              riverPlanar(riverSoil,vRiverWorld,riverN,.3).rgb*vec3(.18,.23,.18),riverSoilCover);
            float riverLayer=.92+.08*sin(vRiverWorld.y*.7+riverNoise(vRiverWorld*.05)*4.);
            diffuseColor.rgb*=riverAlbedo*riverLayer;
            float riverRelief=mix(riverPlanar(riverRockHeight,vRiverWorld,riverN,riverScale).r,
              riverPlanar(riverSoilHeight,vRiverWorld,riverN,.3).r,riverSoilCover);`,
          )
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <normal_fragment_maps>",
            `
            #include <normal_fragment_maps>
            vec3 riverDx=dFdx(vRiverWorld),riverDy=dFdy(vRiverWorld);
            vec3 riverR1=cross(riverDy,riverN),riverR2=cross(riverN,riverDx);
            float riverDet=dot(riverDx,riverR1);
            vec3 riverBump=normalize(abs(riverDet)*riverN-sign(riverDet)*.2*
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
    })
    const treeCells = lodNodes.filter(
      (object) =>
        object.children.length === 1 ||
        object.children[1].getObjectByProperty("isInstancedMesh", true),
    )
    const rockCells = lodNodes.filter((object) => !treeCells.includes(object))
    const cellPosition = new THREE.Vector3()
    const template = root.getObjectByName("river-water-template") as THREE.Mesh
    if (!template) throw Error("River asset has no water corridor")
    template.updateMatrix()
    template.removeFromParent()
    const waterMaterial = own(originalMaterial.clone())
    // Reflector updates its original uniform objects; both variants share them.
    waterMaterial.uniforms = { ...originalMaterial.uniforms }
    waterMaterial.uniforms.riverReveal = reveal
    waterMaterial.uniforms.riverEntry = entry
    const reflectionHeight = { value: 0 }
    waterMaterial.uniforms.reflectionHeight = reflectionHeight
    waterMaterial.vertexShader = `
      uniform mat4 textureMatrix;uniform float reflectionHeight;
      attribute float riverPart;
      varying float vRiverPart;
      varying vec4 reflectionUv;varying vec3 waterPoint;
      void main(){
        vRiverPart=riverPart;
        vec3 point=position-vec3(0.,0.,reflectionHeight);
        waterPoint=(modelMatrix*vec4(point,1.)).xyz;
        reflectionUv=textureMatrix*vec4(point,1.);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.);
      }`
    waterMaterial.fragmentShader = `
      uniform sampler2D tDiffuse;uniform float seconds;uniform float riverReveal;uniform vec3 riverEntry;
      varying float vRiverPart;
      varying vec4 reflectionUv;varying vec3 waterPoint;
      float hash3(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
      float noise3(vec3 p){
        vec3 i=floor(p),f=fract(p);vec3 u=f*f*(3.-2.*f);
        return mix(mix(mix(hash3(i),hash3(i+vec3(1,0,0)),u.x),mix(hash3(i+vec3(0,1,0)),hash3(i+vec3(1,1,0)),u.x),u.y),
          mix(mix(hash3(i+vec3(0,0,1)),hash3(i+vec3(1,0,1)),u.x),mix(hash3(i+vec3(0,1,1)),hash3(i+vec3(1,1,1)),u.x),u.y),u.z)*2.-1.;
      }
      vec2 slope(vec2 d,float wavelength,float amplitude){
        float k=6.2831853/wavelength;
        return d*(amplitude*k*cos(k*dot(d,waterPoint.xz)-sqrt(9.81*k)*seconds));
      }
      void main(){
        if(vRiverPart>.5 && riverReveal<.002) discard;
        vec3 localPoint=waterPoint-riverEntry;
        vec3 flow=vec3(localPoint.x*.5,localPoint.z*.175+seconds*.3,seconds*.025);
        vec2 gravity=slope(vec2(.8,.6),1.8,.006)+slope(vec2(-.6,.8),.72,.002)+slope(vec2(.28,-.96),.31,.0007);
        vec2 gradient=gravity+vec2(noise3(flow)*.055,noise3(flow+vec3(9.7,1.3,5.6))*.04);
        vec3 normal=normalize(vec3(-gradient.x,1.,-gradient.y-.006*vRiverPart));
        vec3 view=normalize(cameraPosition-waterPoint);
        float fresnel=.02037+.97963*pow(1.-max(0.,dot(normal,view)),5.);
        vec2 uv=reflectionUv.xy/reflectionUv.w+gradient*.055/(1.+length(cameraPosition-waterPoint)*.035);
        vec3 reflected=texture2D(tDiffuse,clamp(uv,vec2(.001),vec2(.999))).rgb;
        float riffle=0.;
        riffle=max(riffle,1.-smoothstep(0.,6.,abs(localPoint.z-72.)));
        riffle=max(riffle,1.-smoothstep(0.,6.,abs(localPoint.z-184.)));
        riffle=max(riffle,1.-smoothstep(0.,6.,abs(localPoint.z-426.)));
        riffle=max(riffle,1.-smoothstep(0.,6.,abs(localPoint.z-612.)));
        riffle=max(riffle,1.-smoothstep(0.,6.,abs(localPoint.z-895.)));
        float foam=smoothstep(.15,.55,noise3(flow*5.))*riffle*.06;
        vec3 river=mix(vec3(.0103,.0823,.0999),reflected,fresnel*.6);
        vec3 riverColour=linearToOutputTexel(vec4(mix(river,vec3(.638,.768,.730),foam),1.)).rgb;
        vec3 lakeNormal=normalize(vec3(-gravity.x,1.,-gravity.y));
        float lakeFresnel=.02037+.97963*pow(1.-clamp(dot(lakeNormal,view),0.,1.),5.);
        vec2 lakeUv=reflectionUv.xy/reflectionUv.w+gravity*.018/(1.+length(cameraPosition-waterPoint)*.035);
        vec3 lakeReflected=texture2D(tDiffuse,clamp(lakeUv,vec2(.001),vec2(.999))).rgb;
        vec3 lakeColour=pow(max(mix(vec3(.018,.095,.135),pow(max(lakeReflected,vec3(0.)),vec3(2.2)),lakeFresnel),vec3(0.)),vec3(1./2.2));
        gl_FragColor=vec4(mix(lakeColour,riverColour,vRiverPart),mix(1.,.55+.45*fresnel,vRiverPart));
      }`
    waterMaterial.transparent = true
    waterMaterial.depthWrite = true
    waterMaterial.needsUpdate = true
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
    const hemisphere = new THREE.HemisphereLight("#dbeafa", "#5b6152", 1.65)
    const sun = new THREE.DirectionalLight("#fff5e2", 3.2)
    const sunOffset = new THREE.Vector3(-90, 140, -70)
    sun.position.copy(sunOffset)
    root.add(hemisphere, sun, sun.target)
    root.visible = false
    outside.add(root)
    root.updateMatrixWorld(true)
    // All trees, including outer-bank trees, share the same close-range models.
    // Pool only nearby instances; retain three inexpensive atlases at distance.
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
    const instance = new THREE.Matrix4()
    const trees = [...treeBatches.values()].map((batch) => {
      const count = batch.sources.reduce((sum, mesh) => sum + mesh.count, 0)
      const geometry = own(batch.sources[0].geometry.clone())
      geometry.setDrawRange(0, 6)
      const detailed = new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(
        THREE.DynamicDrawUsage,
      )
      geometry.setAttribute("riverDetailed", detailed)
      const material = batch.sources[0].material as THREE.MeshBasicMaterial
      material.alphaTest = 0.5
      const far = own(new THREE.InstancedMesh(geometry, material, count))
      const matrices: THREE.Matrix4[] = []
      const positions: THREE.Vector3[] = []
      const bins = new Map<number, number[]>()
      for (const mesh of batch.sources)
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, instance)
          instance.premultiply(mesh.matrixWorld).premultiply(inverseRoot)
          const index = matrices.length
          far.setMatrixAt(index, instance)
          matrices.push(instance.clone())
          const point = new THREE.Vector3().setFromMatrixPosition(instance)
          positions.push(point)
          const bin = Math.floor(point.z / 30)
          if (!bins.has(bin)) bins.set(bin, [])
          bins.get(bin)!.push(index)
        }
      const near = batch.parts.map((part) => {
        const mesh = own(new THREE.InstancedMesh(part.geometry, part.material, 128))
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
        mesh.count = 0
        mesh.frustumCulled = false
        mesh.name = "river-near-tree-pool"
        root!.add(mesh)
        return mesh
      })
      far.computeBoundingSphere()
      far.name = "river-batched-tree-atlas"
      root!.add(far)
      return { far, near, matrices, positions, bins, detailed }
    })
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
      for (const batch of trees) for (const mesh of batch.near) mesh.visible = false
      grass.forEach((mesh, index) => {
        grassVisibility[index] = mesh.visible
        mesh.visible = false
      })
      try {
        reflect.apply(water, args)
      } finally {
        reflection.value = 0
        for (const batch of trees) for (const mesh of batch.near) mesh.visible = true
        grass.forEach((mesh, index) => {
          mesh.visible = grassVisibility[index]
        })
      }
    }
    return {
      async prepare(
        renderer: THREE.WebGLRenderer,
        camera: THREE.PerspectiveCamera,
        scene: THREE.Scene,
      ) {
        // Only expose staging state during synchronous compile calls. Restore
        // it before yielding so the live cabin can keep drawing and reflecting.
        const previous = renderer.getRenderTarget()
        const environment = scene.environment
        const roomLights = scene.children.filter((object) => object instanceof THREE.Light)
        const roomVisibility = roomLights.map((light) => light.visible)
        const compile = async (outdoor: boolean, reflected = false) => {
          if (closed || isCancelled()) throw Error("River loading cancelled")
          root!.visible = outdoor
          scene.environment = outdoor ? null : environment
          roomLights.forEach((light, index) => {
            light.visible = outdoor ? false : roomVisibility[index]
          })
          water.material = waterMaterial
          let programs: WebGLProgram[]
          try {
            renderer.setRenderTarget(reflected ? water.getRenderTarget() : previous)
            // Snapshot programs: compileAsync polls each material's mutable
            // currentProgram, which live indoor draws can change while waiting.
            programs = Array.from(
              renderer.compile(scene, camera),
              (material) =>
                (renderer.properties.get(material) as { currentProgram: { program: WebGLProgram } })
                  .currentProgram.program,
            )
          } finally {
            renderer.setRenderTarget(previous)
            scene.environment = environment
            roomLights.forEach((light, index) => {
              light.visible = roomVisibility[index]
            })
            root!.visible = false
            water.material = originalMaterial
          }
          const gl = renderer.getContext()
          const parallel = gl.getExtension("KHR_parallel_shader_compile")
          while (true) {
            // Check cancellation before touching programs disposed by navigation.
            if (closed || isCancelled() || gl.isContextLost())
              throw Error("River loading cancelled")
            if (
              !parallel ||
              programs.every((program) =>
                gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR),
              )
            )
              return
            await new Promise((resolve) => setTimeout(resolve, 10))
          }
        }
        await compile(true)
        // Reflection targets use linear output. Finish each variant before
        // changing material programs for the next one.
        await compile(true, true)
        await compile(false)
      },
      activate() {
        if (closed) return
        active = true
        water.material = originalMaterial
        water.frustumCulled = false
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
      resizeWater(geometry: THREE.BufferGeometry, columns: number) {
        // Append the corridor and a flat mouth overlap to the fixed lake. The
        // slope belongs to corridor vertices, never to the whole reflector.
        const original = geometry.getAttribute("position")
        const corridor = template.geometry.getAttribute("position")
        const corridorStart = original.count + columns + 1
        const points = new Float32Array((corridorStart + corridor.count) * 3)
        const parts = new Float32Array(corridorStart + corridor.count)
        const indices = Array.from(geometry.index!.array)
        lakeIndexCount = indices.length
        points.set(original.array)
        const point = new THREE.Vector3()
        // A short horizontal overlap fills the submerged bank's mouth. Keep
        // the original lake vertices intact and hide this apron at the home eye.
        for (let i = 0; i <= columns; i++) {
          point.fromBufferAttribute(original, i)
          point.y -= 20 / LAKE_SCALE
          points.set(point.toArray(), (original.count + i) * 3)
          if (i < columns) {
            const a = original.count + i
            indices.push(a, i, a + 1, a + 1, i, i + 1)
          }
        }
        water.position.y = 0
        water.updateMatrixWorld()
        const inverseWater = water.matrixWorld.clone().invert()
        for (let i = 0; i < corridor.count; i++) {
          point
            .fromBufferAttribute(corridor, i)
            .applyMatrix4(template.matrix)
            .add(entry.value)
            .applyMatrix4(inverseWater)
          points.set(point.toArray(), (corridorStart + i) * 3)
          parts[corridorStart + i] = 1
        }
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
        geometry.setAttribute("riverPart", new THREE.Float32BufferAttribute(parts, 1))
        geometry.setIndex([
          ...indices,
          ...Array.from(template.geometry.index!.array, (index) => index + corridorStart),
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
        reflectionHeight.value =
          (0.006 * Math.max(0, camera.position.z - entry.value.z - 2.6)) / LAKE_SCALE
        water.position.y = reflectionHeight.value
        water.updateMatrixWorld()
        if (!root!.visible) return
        localCamera.copy(camera.position).sub(entry.value)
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
          for (const batch of trees) {
            const candidates: { index: number; distance: number }[] = []
            const bin = Math.floor(localCamera.z / 30)
            for (let b = bin - 3; b <= bin + 3; b++)
              for (const index of batch.bins.get(b) ?? []) {
                const point = batch.positions[index]
                const distance = Math.hypot(point.x - localCamera.x, point.z - localCamera.z)
                if (distance >= 74) continue
                const height = batch.matrices[index].getMaxScaleOnAxis()
                treeBounds.center.copy(point).add(entry.value)
                treeBounds.center.y += height * 0.5
                // Include the complete crown and atlas border at view edges.
                treeBounds.radius = height * 0.9
                if (treeFrustum.intersectsSphere(treeBounds)) candidates.push({ index, distance })
              }
            candidates.sort((a, b) => a.distance - b.distance)
            const selected = candidates.slice(0, 128)
            batch.detailed.array.fill(0)
            for (const [i, { index }] of selected.entries()) {
              batch.detailed.setX(index, 1)
              for (const mesh of batch.near) mesh.setMatrixAt(i, batch.matrices[index])
            }
            batch.detailed.needsUpdate = true
            for (const mesh of batch.near) {
              mesh.count = selected.length
              mesh.instanceMatrix.needsUpdate = true
            }
          }
        }
        for (const cell of rockCells) {
          cellPosition.setFromMatrixPosition(cell.matrixWorld)
          cell.children[0].visible =
            Math.hypot(cellPosition.x - camera.position.x, cellPosition.z - camera.position.z) < 220
          cell.children[1].visible = false
        }
      },
      lowerDetail() {
        for (const mesh of grass) mesh.count = Math.max(2000, Math.round(mesh.count * 0.75))
      },
      dispose,
    }
  } catch (error) {
    dispose()
    throw error
  }
}
