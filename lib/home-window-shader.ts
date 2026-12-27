// Both world surfaces use the same projective coordinates and cloud clock.
export const windowVertex = `precision highp float;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix, homeProjection;
in vec3 position; out vec4 homePhoto; out vec3 wallPoint;
void main(){
  vec4 world=modelMatrix*vec4(position,1.);
  homePhoto=homeProjection*world;
  wallPoint=world.xyz;
  gl_Position=projectionMatrix*viewMatrix*world;
}`

const projection = `
precision highp float;
in vec4 homePhoto;
out vec4 colour;
uniform vec2 uSize;
uniform vec4 uLakeRect;
uniform vec3 uWeather;
uniform vec2 uTwilight;
uniform float uWorldTime;
uniform float uAmbientBlend;
uniform sampler2D uClouds;
vec2 homePixel(){
  vec2 uv=homePhoto.xy/homePhoto.w*.5+.5;
  return vec2(uv.x,1.-uv.y)*uSize;
}
float rise(float a,float b,float x){ float v=clamp((x-a)/(b-a),0.,1.); return v*v*(3.-2.*v); }
float windTravel(float seconds) {
  return seconds + .6*(1.-cos(seconds*6.2831853/24.));
}
vec4 cloudTile(vec2 p) {
  if(p.x<=0. || p.x>=1. || p.y<=0. || p.y>=316./877.) return vec4(0.);
  vec4 value=texture(uClouds,vec2(p.x,1.-p.y/(316./877.)));
  value.a*=.30*rise(0.,.03,p.x)*(1.-rise(.97,1.,p.x));
  return value;
}
vec4 cloudAt(vec2 p,float seconds) {
  // Repeated sprites cross the edges outside the view; no wrap seam sweeps the sky.
  float travel=mod(windTravel(seconds)/uLakeRect.z,2.4);
  vec4 a=cloudTile(p-vec2(travel,0.));
  vec4 b=cloudTile(p-vec2(travel-2.4,0.));
  return a.a>b.a ? a : b;
}`

export const windowFragment = `${projection}
in vec3 wallPoint;
uniform sampler2D uRoom;
uniform sampler2D uRoomLight;
uniform sampler2D uWindowInk;
uniform vec4 uRoomRect;
void main(){
  vec2 r=(homePixel()-uRoomRect.xy)/uRoomRect.zw;
  vec4 interior=texture(uRoom,vec2(r.x,1.-r.y));
  float photoCoverage=rise(.008,.055,r.x)*(1.-rise(.945,.992,r.x))
    *rise(.002,.04,r.y)*(1.-rise(.82,.94,r.y));
  vec3 plaster=mix(vec3(.57,.69,.77),vec3(.74,.83,.91),rise(-.91,1.08,1.-r.y));
  plaster*=1.-.1*rise(.62,1.68,r.x);
  float corner=max(0.,2.16-abs(wallPoint.x));
  plaster*=1.-.19*exp(-corner*12.)-.12*exp(-wallPoint.y*6.);
  interior=mix(vec4(plaster,1.),interior,photoCoverage);
  // The afternoon leaf shadows are baked into the left jamb. At night
  // borrow the unlit grain from the opposite jamb, keeping the ink in place.
  float shade=max(uTwilight.y,uWeather.x);
  if(shade>0. && r.x<.4){
    vec3 grain=texture(uRoom,vec2(1.-r.x,1.-r.y)).rgb;
    interior.rgb=mix(interior.rgb,grain,shade*photoCoverage*(1.-rise(.16,.4,r.x)));
  }
  // Contact shadow where the print rests on the sill.
  vec2 foot=(r-vec2(.18,.756))*vec2(17.,154.);
  interior.rgb*=1.-.28*exp(-dot(foot,foot));
  interior.rgb*=mix(vec3(1.),vec3(.73,.8,.88),uWeather.x);
  // Warm light remains on the frame so the painted links are still legible.
  float edge=min(r.x,1.-r.x);
  float frame=rise(.056,.059,edge)*rise(.036,.04,r.y)*(1.-rise(.812,.816,r.y));
  float wood=rise(.035,.115,interior.r-interior.b)*photoCoverage;
  float sill=rise(.769,.796,r.y)*(1.-rise(.814,.821,r.y))*rise(.038,.042,edge);
  interior.rgb=mix(interior.rgb,interior.rgb*vec3(1.12,.85,.72),uTwilight.x);
  float timber=max(frame,wood*sill);
  vec3 lamp=interior.rgb*vec3(.86,.75,.68);
  lamp=mix(lamp,vec3(.72,.54,.41),.6*rise(.731,.748,r.y));
  vec3 night=mix(interior.rgb*vec3(.26,.36,.52),lamp,timber);
  interior.rgb=mix(interior.rgb,night,uTwilight.y);
  vec4 ink=texture(uWindowInk,vec2(r.x,1.-r.y));
  interior.rgb=mix(interior.rgb,interior.rgb*ink.rgb,ink.a);
  if(interior.a<.5) discard;
  if(uAmbientBlend>0.) {
    vec3 receiver=texture(uRoomLight,vec2(r.x,1.-r.y)).rgb;
    float sunlight=cloudAt(receiver.rg,uWorldTime).a;
    // Authored direct contribution only. The environment base remains lit.
    interior.rgb*=1.-uAmbientBlend*.30*receiver.b*sunlight*(1.-uTwilight.y);
  }
  colour=vec4(interior.rgb,1.);
}`

export const sunCenter = [0.375, 0.28] as const
export const moonCenter = [0.628, 0.302] as const

export const panoramaFragment = `${projection}
uniform sampler2D uSkyRegion;
float skyCoverage(vec2 p) {
  if(any(lessThan(p,vec2(0.))) || any(greaterThan(p,vec2(1.)))) return 0.;
  return texture(uSkyRegion,vec2(p.x,1.-p.y)).r;
}
uniform sampler2D uPanorama;
uniform vec4 uPanoramaCrop;
uniform float uLinearOutput;
uniform float uLandscapeBlend;
void main(){
  vec2 p=(homePixel()-uLakeRect.xy)/uLakeRect.zw;
  // The painted bank is below the optical horizon, especially in a wide
  // window. Match the reflected foothills to it without moving the sky.
  if(uLinearOutput>.5){
    float horizon=(.5*uSize.y-uLakeRect.y)/uLakeRect.w;
    float gap=clamp(2.*(.62-horizon),0.,.23);
    p.y+=gap*rise(.31,.625-gap,p.y)*(1.-uLandscapeBlend);
  }
  vec2 panoramaUv=uPanoramaCrop.xy+p*uPanoramaCrop.zw;
  // One fixed panorama from the first frame, rather than a rectangular
  // original image that changes into its extension as scrolling starts.
  vec3 exterior=texture(uPanorama,vec2(panoramaUv.x,1.-panoramaUv.y)).rgb;
  // Fold the yellow foliage at the painted waterline into the distant grove.
  float grove=rise(.53,.617,p.y)*(1.-rise(.635,.7,p.y))*rise(.04,.32,exterior.g-exterior.b);
  exterior=mix(exterior,vec3(.156,.36,.371),.74*grove);
  float coverage=skyCoverage(p)*uAmbientBlend
    *rise(0.,.12,p.x)*(1.-rise(.88,1.,p.x))
    *rise(0.,.08,p.y)*(1.-rise(.85,1.,p.y));
  if(coverage>0.) {
    vec4 cloud=cloudAt(p,uWorldTime);
    exterior=mix(exterior,cloud.rgb,cloud.a*coverage*(1.+uWeather.x));
  }
  // The painting already contains the sunlight. Add haze only on the
  // approach to the valley, where the mountains recede behind the trees.
  float mist=rise(.26,.64,p.y);
  exterior=mix(exterior,vec3(.74,.856,.885),uLandscapeBlend*(.16+.4*mist));
  // The extreme west of the lake panorama contains a foreground tree.
  // Beyond the lake let the sky and atmospheric haze obscure this edge.
  float west=uLandscapeBlend*(1.-rise(.283,.311,panoramaUv.x));
  float ridge=.438+.68*(panoramaUv.x-.28)+.002*cos(410.*panoramaUv.x)
    +.0008*sin(1450.*panoramaUv.x);
  vec3 air=mix(vec3(.36,.63,.94),vec3(.77,.87,.95),rise(.15,.47,panoramaUv.y));
  vec3 hillside=mix(exterior,vec3(.51,.65,.73),.54);
  vec3 flank=mix(air,hillside,rise(ridge-.002,ridge+.004,panoramaUv.y));
  exterior=mix(exterior,flank,west);
  float brightness=dot(exterior,vec3(.25,.64,.11));
  vec3 haze=mix(vec3(.28,.39,.48),vec3(.66,.73,.78),brightness);
  exterior=mix(exterior,mix(haze,exterior*.62,.3),uWeather.x);
  // Use the same panorama coordinates for the view and its planar reflection.
  if (uTwilight.x+uTwilight.y>0.) {
    float sky=skyCoverage(p);
    float clearSky=sky*(1.-uWeather.x)*rise(0.,.06,min(p.x,1.-p.x));
    vec2 ratio=vec2(uLakeRect.z/uLakeRect.w,1.);
    vec2 sun=(p-vec2(${sunCenter}))*ratio;
    float glare=exp(-7.*length(sun))*(1.-uWeather.x);
    float horizon=rise(.01,.42,p.y);
    vec3 sunset=exterior*vec3(1.,.73,.67)+vec3(.33,.08,.025)*(.25+horizon);
    sunset+=glare*vec3(.83,.52,.24)+vec3(1.,.73,.42)*clearSky*(1.-rise(.035,.037,length(sun)));
    sunset=min(sunset,vec3(1.18,1.12,1.08));
    exterior=mix(exterior,sunset,uTwilight.x*(1.-.69*uWeather.x));
    // Snow catches the last light. Keep the valley floor and wooded shore cool.
    float snow=rise(.52,.98,brightness)*rise(.18,.36,p.y)*(1.-rise(.44,.6,p.y));
    vec3 blue=vec3(.023,.045,.113)+brightness*vec3(.095,.18,.305)
      +snow*vec3(.16,.18,.17)+exterior*vec3(.041,.052,.096);
    blue+=vec3(.085,.194,.231)*rise(.01,.5,p.y)*(1.-rise(.27,.55,p.y));
    vec2 moon=(p-vec2(${moonCenter}))*ratio;
    float radius=length(moon);
    float lunar=1.-rise(.038,.04,radius);
    float shadow=1.-rise(.036,.038,length(moon+vec2(.016,.008)));
    float rim=lunar*(1.-.93*shadow);
    vec2 cell=p*ratio*42.;
    float seed=fract(sin(dot(floor(cell),vec2(78.233,41.37)))*14377.31);
    vec2 pt=.15+.7*fract(seed*vec2(91.17,33.34));
    float star=rise(.82,.995,seed)*(1.-rise(.005,.093,length(fract(cell)-pt)));
    blue+=(1.-uWeather.x)*(.22*exp(-7.*radius)+.19*exp(-24.*abs(radius-.037)))*vec3(.67,.84,1.);
    blue+=clearSky*(rim+star*.66*(1.-lunar))*(1.-.57*uLinearOutput)*vec3(.99,.96,.83);
    exterior=mix(exterior,blue,uTwilight.y);
  }
  if(uLinearOutput>.5) exterior=pow(max(exterior,vec3(0.)),vec3(2.2));
  colour=vec4(exterior,1.);
}`
