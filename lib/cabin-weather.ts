import * as THREE from "three"

export type OutdoorLight = {
  uWeather: { value: THREE.Vector3 }
  uTwilight: { value: THREE.Vector3 }
}

// Work in linear light, before the reflection pass or the display transfer.
// At night keep the silhouettes and silver edges, but lose most leaf colour.
export const outdoorLight = `
  uniform vec3 uWeather;
  uniform vec3 uTwilight;
  vec3 outsideColour(vec3 paint){
    float value=dot(paint,vec3(.2126,.7152,.0722));
    vec3 dusk=paint*vec3(.97,.54,.48)+value*vec3(.55,.11,.12);
    vec3 night=paint*vec3(.014,.031,.101)+value*vec3(.022,.043,.153);
    float warm=uTwilight.x*(1.-uWeather.x);
    return (paint+(dusk-paint)*warm+(night-paint)*uTwilight.y)*uTwilight.z;
  }`

// Rows are today's weather, columns are tomorrow's, in the same order.
export const weatherNames = ["晴", "小雨", "中雨", "大雨", "雪"] as const
// More separate showers, quicker clearing. In equilibrium 28.42% of days
// have precipitation, with a new wet spell starting on 14.32% of all days.
export const weatherTransitions = [
  [80, 13, 5, 1, 1],
  [60, 20, 15, 4, 1],
  [37, 31, 22, 9, 1],
  [29, 30, 30, 10, 1],
  [60, 12, 5, 1, 22],
]

// A fixed seed and one draw per local calendar day keep the same history
// across tabs, reloads and missed visits, without cookies or a weather API.
export function cabinDay(now: number | Date) {
  const local = typeof now === "number" ? new Date(now) : now
  const midnight = Date.UTC(local.getFullYear(), local.getMonth(), local.getDate())
  return (midnight - Date.UTC(2000, 0, 1)) / 86_400_000
}

export function weatherForDay(day: number) {
  let state = 0
  let seed = 0x4c414b45
  for (let i = 0; i < day; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    let roll = (seed / 2 ** 32) * 100
    const row = weatherTransitions[state]
    state = 0
    while (roll >= row[state]) roll -= row[state++]
  }
  return state
}

// x is warm low sun, y is the night blend, z is the relative irradiance
// of the sun or moon. Keep some diffuse skylight even at the horizon.
export function cabinWeather(seconds: { value: number }) {
  const twilight = { value: new THREE.Vector3(0, 0, 1) }
  // Sky attenuation, rain density, snow density.
  const levels = [
    new THREE.Vector3(),
    new THREE.Vector3(0.43, 0.23, 0),
    new THREE.Vector3(0.73, 0.55, 0),
    new THREE.Vector3(1, 1, 0),
    new THREE.Vector3(0.53, 0, 1),
  ]
  const local = new Date(Date.now())
  let day = cabinDay(local)
  let state = weatherForDay(day)
  let changedAt = -Infinity
  const from = levels[state].clone()
  const weather = { value: from.clone() }
  // A single instanced draw. Wrap a volume in world space around the eye.
  // The window, mullions, wildlife, vegetation and water all occlude the drops.
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
  )
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  geometry.instanceCount = 5600
  const precipitation = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: { seconds, uWeather: weather },
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      vertexShader: `
      uniform float seconds;
      uniform vec3 uWeather;
      varying vec2 st;
      varying float opacity;
      void main(){
        float id=float(gl_InstanceID)+.5;
        vec4 random=fract(sin(id*vec4(12.9898,78.233,41.619,17.37))*43758.5453);
        float snow=uWeather.z;
        float rain=uWeather.y;
        float speed=mix(5.+4.*rain,.78,snow)*(.75+.55*random.w);
        vec3 box=vec3(24.,14.,24.);
        vec3 wind=vec3(.36+.88*rain,-speed,.32);
        vec3 p=random.xyz*box+seconds*wind;
        p.x+=snow*.46*sin(1.7*seconds+id);
        p=mod(p-cameraPosition+.5*box,box)-.5*box+cameraPosition;
        // Keep the volume behind the glazing even with the near wall cut away.
        vec2 lo=min(vec2(-2.34,-1.76),cameraPosition.xz-.2);
        vec2 hi=max(vec2(2.34,2.08),cameraPosition.xz+.2);
        float d=distance(cameraPosition,p);
        if((cameraPosition.z<10. && all(greaterThan(p.xz,lo)) && all(lessThan(p.xz,hi))) ||
          random.w>rain+.60*snow || d>12. || d<.6){
          gl_Position=vec4(2.,2.,2.,1.);
          return;
        }
        vec4 eye=viewMatrix*vec4(p,1.);
        vec2 slant=normalize((viewMatrix*vec4(-wind,0.)).xy);
        float width=mix(.004+.0015*rain,.012+.022*random.w,snow);
        float lengthAlong=mix(.036+.070*rain,width,snow);
        eye.xy+=position.y*slant*lengthAlong+position.x*vec2(slant.y,-slant.x)*width;
        st=position.xy;
        opacity=(1.-smoothstep(8.,12.,d))*smoothstep(.6,1.7,d)*(.38+.36*snow+.18*rain);
        gl_Position=projectionMatrix*eye;
      }`,
      fragmentShader: `
      varying vec2 st;
      varying float opacity;
      void main(){
        float edge=1.-smoothstep(.12,1.,dot(st,st));
        gl_FragColor=vec4(.89,.95,1.,edge*opacity);
      }`,
    }),
  )
  precipitation.name = "outdoor-precipitation"
  precipitation.frustumCulled = false
  precipitation.renderOrder = 10
  return {
    weather,
    twilight,
    precipitation,
    update(now: number) {
      local.setTime(now)
      const hour = local.getHours() + local.getMinutes() / 60 + local.getSeconds() / 3600
      const elevation = Math.min(hour - 5, 20 - hour)
      const sun = THREE.MathUtils.smoothstep(elevation, 0, 2)
      // Midday and midnight are the two peaks of this stylised 24-hour cycle.
      const power = 0.58 + 0.42 * Math.cos(((hour - 12.5) * Math.PI) / 12) ** 2
      twilight.value.set((1 - THREE.MathUtils.smoothstep(elevation, 1, 4)) * sun, 1 - sun, power)
      const today = cabinDay(local)
      if (today !== day) {
        day = today
        state = weatherForDay(today)
        // A sleeping scene may first draw well after local midnight.
        changedAt = local.setHours(0, 0, 0, 0)
        from.copy(weather.value)
      }
      if (seconds.value === 0) changedAt = -Infinity
      const blend = THREE.MathUtils.smoothstep(now - changedAt, 0, 6000)
      weather.value.lerpVectors(from, levels[state], blend)
      precipitation.visible = seconds.value > 0 && weather.value.y + weather.value.z > 0
      return weatherNames[state]
    },
  }
}
