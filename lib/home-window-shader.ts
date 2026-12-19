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
  // Contact shadow where the print rests on the sill.
  vec2 foot=(r-vec2(.18,.756))*vec2(17.,154.);
  interior.rgb*=1.-.28*exp(-dot(foot,foot));
  interior.rgb*=mix(vec3(1.),vec3(.73,.8,.88),uWeather.x);
  vec4 ink=texture(uWindowInk,vec2(r.x,1.-r.y));
  interior.rgb=mix(interior.rgb,interior.rgb*ink.rgb,ink.a);
  if(interior.a<.5) discard;
  if(uAmbientBlend>0.) {
    vec3 receiver=texture(uRoomLight,vec2(r.x,1.-r.y)).rgb;
    float sunlight=cloudAt(receiver.rg,uWorldTime).a;
    // Authored direct contribution only. The environment base remains lit.
    interior.rgb*=1.-uAmbientBlend*.30*receiver.b*sunlight;
  }
  colour=vec4(interior.rgb,1.);
}`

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
  vec2 panoramaUv=uPanoramaCrop.xy+p*uPanoramaCrop.zw;
  // One fixed panorama from the first frame, rather than a rectangular
  // original image that changes into its extension as scrolling starts.
  vec3 exterior=texture(uPanorama,vec2(panoramaUv.x,1.-panoramaUv.y)).rgb;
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
  if(uLinearOutput>.5) exterior=pow(max(exterior,vec3(0.)),vec3(2.2));
  colour=vec4(exterior,1.);
}`
