import * as THREE from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"
import type { Reflector } from "three/addons/objects/Reflector.js"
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
    const fogColor = { value: new THREE.Color("#b9cdd8") }
    const grass: THREE.InstancedMesh[] = []
    const materials = new Map<string, THREE.Material>()
    const lodNodes: THREE.Object3D[] = []
    root.traverse((object) => {
      if (Array.isArray(object.userData.riverLodDistances)) lodNodes.push(object)
      if (!(object instanceof THREE.Mesh)) return
      object.castShadow = object.userData.riverShadow === true
      object.receiveShadow = object.userData.riverReceiveShadow === true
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
      const key = source.uuid + ":" + role
      if (!materials.has(key)) {
        const material = own(source.clone())
        material.forceSinglePass = true
        ;(material as THREE.MeshBasicMaterial).fog = false
        if (material instanceof THREE.MeshBasicMaterial) material.toneMapped = false
        material.customProgramCacheKey = () => "river-v1:" + role
        material.onBeforeCompile = (shader) => {
          shader.uniforms.riverSeconds = time
          shader.uniforms.riverReveal = reveal
          shader.uniforms.riverFogColor = fogColor
          shader.vertexShader = "varying vec3 vRiverWorld;\n" + shader.vertexShader
          shader.fragmentShader =
            `varying vec3 vRiverWorld;
            uniform vec3 riverFogColor;uniform float riverReveal;\n` + shader.fragmentShader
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
              `#include <project_vertex>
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
            float riverHeight=max(0.,(vRiverWorld.y+cameraPosition.y)*.5-4.);
            float riverFog=1.-exp(-riverDistance*.0014*exp(-riverHeight*.025));
            gl_FragColor.rgb=mix(gl_FragColor.rgb,riverFogColor,riverFog);
            gl_FragColor.a*=riverReveal;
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
            float riverSoilCover=${role === "bed" ? "0.0" : "smoothstep(.63,.87,riverN.y)*smoothstep(-.22,.45,riverNoise(vRiverWorld*.035))"};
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
    for (const object of lodNodes) {
      const distances = object.userData.riverLodDistances as number[]
      const lod = new THREE.LOD()
      lod.name = object.name
      lod.position.copy(object.position)
      lod.quaternion.copy(object.quaternion)
      lod.scale.copy(object.scale)
      lod.userData = object.userData
      const parent = object.parent!
      for (const [index, child] of [...object.children].entries())
        lod.addLevel(child, distances[index], 0)
      parent.add(lod)
      parent.remove(object)
    }
    const template = root.getObjectByName("river-water-template") as THREE.Mesh
    if (!template) throw Error("River asset has no water corridor")
    water.frustumCulled = false
    template.removeFromParent()
    const waterMaterial = water.material as THREE.ShaderMaterial
    waterMaterial.uniforms.riverReveal = reveal
    waterMaterial.vertexShader = `
      uniform mat4 textureMatrix;uniform float riverReveal;
      attribute vec3 riverWaterPosition;
      varying vec4 reflectionUv;varying vec3 waterPoint;
      void main(){
        vec3 point=mix(position,riverWaterPosition,riverReveal);
        waterPoint=(modelMatrix*vec4(point,1.)).xyz;
        reflectionUv=textureMatrix*vec4(point,1.);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.);
      }`
    waterMaterial.fragmentShader = `
      uniform sampler2D tDiffuse;uniform float seconds;uniform float riverReveal;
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
        vec3 flow=vec3(waterPoint.x*.5,waterPoint.z*.175+seconds*.3,seconds*.025);
        vec2 gravity=slope(vec2(.8,.6),1.8,.006)+slope(vec2(-.6,.8),.72,.002)+slope(vec2(.28,-.96),.31,.0007);
        vec2 gradient=gravity+vec2(noise3(flow)*.055,noise3(flow+vec3(9.7,1.3,5.6))*.04);
        vec3 normal=normalize(vec3(-gradient.x,1.,-gradient.y-.006*riverReveal));
        vec3 view=normalize(cameraPosition-waterPoint);
        float fresnel=.02037+.97963*pow(1.-max(0.,dot(normal,view)),5.);
        vec2 uv=reflectionUv.xy/reflectionUv.w+gradient*.055/(1.+length(cameraPosition-waterPoint)*.035);
        vec3 reflected=texture2D(tDiffuse,clamp(uv,vec2(.001),vec2(.999))).rgb;
        float riffle=0.;
        riffle=max(riffle,1.-smoothstep(0.,6.,abs(waterPoint.z-72.)));
        riffle=max(riffle,1.-smoothstep(0.,6.,abs(waterPoint.z-184.)));
        riffle=max(riffle,1.-smoothstep(0.,6.,abs(waterPoint.z-426.)));
        riffle=max(riffle,1.-smoothstep(0.,6.,abs(waterPoint.z-612.)));
        riffle=max(riffle,1.-smoothstep(0.,6.,abs(waterPoint.z-895.)));
        float foam=smoothstep(.15,.55,noise3(flow*2.4))*riffle*.3;
        vec3 river=mix(vec3(.0103,.0823,.0999),reflected,fresnel*.6);
        vec3 riverColour=linearToOutputTexel(vec4(mix(river,vec3(.638,.768,.730),foam),1.)).rgb;
        vec3 lakeNormal=normalize(vec3(-gravity.x,1.,-gravity.y));
        float lakeFresnel=.02037+.97963*pow(1.-clamp(dot(lakeNormal,view),0.,1.),5.);
        vec2 lakeUv=reflectionUv.xy/reflectionUv.w+gravity*.018/(1.+length(cameraPosition-waterPoint)*.035);
        vec3 lakeReflected=texture2D(tDiffuse,clamp(lakeUv,vec2(.001),vec2(.999))).rgb;
        vec3 lakeColour=pow(max(mix(vec3(.018,.095,.135),pow(max(lakeReflected,vec3(0.)),vec3(2.2)),lakeFresnel),vec3(0.)),vec3(1./2.2));
        gl_FragColor=vec4(mix(lakeColour,riverColour,riverReveal),mix(1.,.45+.55*fresnel,riverReveal));
      }`
    waterMaterial.transparent = true
    waterMaterial.depthWrite = false
    waterMaterial.needsUpdate = true
    const sky = new THREE.Mesh(
      own(new THREE.SphereGeometry(5000, 32, 20)),
      own(
        new THREE.ShaderMaterial({
          uniforms: { riverReveal: reveal },
          vertexShader: `varying vec3 skyPoint;void main(){skyPoint=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
          fragmentShader: `varying vec3 skyPoint;void main(){float h=smoothstep(0.,.65,normalize(skyPoint).y);gl_FragColor=vec4(mix(vec3(.749,.847,.902),vec3(.325,.608,.808),h),1.);}`,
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
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    Object.assign(sun.shadow.camera, {
      left: -90,
      right: 90,
      top: 90,
      bottom: -90,
      near: 1,
      far: 360,
    })
    sun.shadow.camera.updateProjectionMatrix()
    sun.shadow.normalBias = 0.12
    sun.shadow.bias = -0.0001
    own(sun.shadow)
    root.add(hemisphere, sun, sun.target)
    outside.add(root)
    root.visible = false
    return {
      metadata: {
        trees: Number(root.userData.trees),
        treesLeft: Number(root.userData.treesLeft),
        treesRight: Number(root.userData.treesRight),
        routeLength: Number(root.userData.routeLength),
        densityVertices: Number(root.userData.densityVertices),
        bytes: manifest.files.reduce((sum, file) => sum + file.bytes, 0),
      },
      resizeWater(geometry: THREE.BufferGeometry, columns: number, rows: number) {
        const points = new Float32Array((columns + 1) * (rows + 1) * 3)
        for (let row = 0; row <= rows; row++)
          for (let column = 0; column <= columns; column++) {
            const offset = (row * (columns + 1) + column) * 3
            points[offset] = 9000 - (column / columns) * 18000
            points[offset + 1] = -(2.6 + 5000 * (1 - row / rows) ** 1.3) * Math.sqrt(1 + 0.006 ** 2)
          }
        geometry.setAttribute("riverWaterPosition", new THREE.Float32BufferAttribute(points, 3))
      },
      update(camera: THREE.PerspectiveCamera, seconds: number, blend: number) {
        time.value = seconds
        reveal.value = blend
        root!.visible = blend > 0
        for (const material of materials.values()) {
          material.transparent = blend < 1
          material.depthWrite = blend === 1
        }
        waterMaterial.transparent = blend > 0
        waterMaterial.depthWrite = blend === 0
        water.rotation.x = -Math.PI / 2 - Math.atan(0.006 * blend)
        water.position.y = -0.006 * 2.6 * blend
        sun.target.position.set(
          Math.round(camera.position.x / 8) * 8,
          0,
          Math.round(camera.position.z / 8) * 8,
        )
        sun.position.copy(sun.target.position).add(sunOffset)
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
