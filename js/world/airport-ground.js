// Maintained turf follows the existing airport pavement. This changes surface
// colour only; the graded terrain, collision surfaces and runway markings stay put.
import {RUNWAY} from '../config.js';
import {HANGAR_APRON,TAXIWAY_CONNECTORS} from '../airport-layout.js';
import {TAXI} from '../taxi-route.js';

const {xMin,xMax,zMin,zMax}=HANGAR_APRON;
// How far from the pavement the grass is mown (m); beyond it is left to grow.
export const MOWN=46;
/** Metres from the nearest pavement, as airportVergeDistance() has it in the ground's shader. */
export function vergeDistance(x,z){
 const box=(px,pz,w,d)=>{const a=Math.abs(px)-w,b=Math.abs(pz)-d;return Math.hypot(Math.max(a,0),Math.max(b,0))+Math.min(Math.max(a,b),0);};
 return Math.min(box(x,z,RUNWAY.length/2+RUNWAY.padLength,RUNWAY.width/2+6),box(x,z-135,RUNWAY.length/2,15),box(x,z-285,700,135),
  box(x-(xMin+xMax)/2,z-(zMin+zMax)/2,(xMax-xMin)/2,(zMax-zMin)/2),...TAXIWAY_CONNECTORS.map(c=>box(x-c,z-86.25,15,63.75)));
}
const nearestConnector=TAXIWAY_CONNECTORS.map(x=>`abs(p.x-(${x}.0))`).reduce((a,b)=>`min(${a},${b})`);

// FAA AIM 2-3-4 gives taxiway centreline widths of 0.15–0.30 m. The old three
// texel stripe was 1.41 m wide on these 30 m slabs (4.69 m on the rotated strips).
// Analytic pixel coverage keeps a 0.30 m stripe sampled without a larger texture.
export function applyTaxiwayMarkings(material){
 const previous=material.onBeforeCompile;
 material.onBeforeCompile=(shader,renderer)=>{
  previous.call(material,shader,renderer);
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 vTaxiwayXZ;')
   .replace('#include <begin_vertex>','#include <begin_vertex>\nvTaxiwayXZ=(modelMatrix*vec4(position,1.)).xz;');
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
   varying vec2 vTaxiwayXZ;
   float taxiwayCoverage(float coordinate,float halfPixel,float lo,float hi){
    return clamp((min(coordinate+halfPixel,hi)-max(coordinate-halfPixel,lo))/(2.*halfPixel),0.,1.);
   }`)
   .replace('#include <map_fragment>',`#include <map_fragment>
    vec2 p=vTaxiwayXZ,pixel=max(abs(dFdx(p))+abs(dFdy(p)),vec2(.0001))*.5;
    float centre=taxiwayCoverage(p.y,pixel.y,134.85,135.15);
    float stem=taxiwayCoverage(${nearestConnector},pixel.x,-.15,.15)*taxiwayCoverage(p.y,pixel.y,22.5,135.);
    // Runway holding position on each connector (FAA AIM 2-3-5, pattern A): two solid lines on
    // the side the aircraft holds, two dashed lines on the runway's side, across the taxiway.
    float holdAt=p.y-${TAXI.holdZ}.0,connector=step(${nearestConnector},15.);
    float solid=max(taxiwayCoverage(holdAt,pixel.y,.6,.9),taxiwayCoverage(holdAt,pixel.y,0.,.3));
    float dashed=max(taxiwayCoverage(holdAt,pixel.y,-.6,-.3),taxiwayCoverage(holdAt,pixel.y,-1.2,-.9))*step(.5,fract(p.x/1.8));
    float hold=max(solid,dashed)*connector;
    diffuseColor.rgb=mix(diffuseColor.rgb,diffuse*vec3(.745404,.527115,.014444),max(max(centre,stem),hold));
   `);
 };
 material.customProgramCacheKey=()=> 'airport-metric-taxiway-markings-v2';
}
export const HANGAR_APRON_GLSL=`
 float hangarApronMask(vec2 p){
  return step(${xMin}.0,p.x)*step(p.x,${xMax}.0)*step(${zMin}.0,p.y)*step(p.y,${zMax}.0);
 }
`;

const PATCH_GLSL=` float airportPatch(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  vec4 h=fract(sin(vec4(dot(i,vec2(127.1,311.7)),dot(i+vec2(1,0),vec2(127.1,311.7)),
    dot(i+vec2(0,1),vec2(127.1,311.7)),dot(i+vec2(1,1),vec2(127.1,311.7))))*43758.5453);
  return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
 }
`;
/** Rough grass, short and tall, green and dry, in three sizes of the scan (`uGrass`) across each other, from the picture's own smaller ones where they
 * are farther off: sharp and still. For the land between the fields (landscape.js) and the pastures among them (fields.js), so that one goes over into
 * the other. `lit`: how light the photograph is there; `lush`: 0 as it grows, more where it is grazed and manured. */
export const ROUGH_GRASS=`
 float grassAt(vec2 at,vec2 dx,vec2 dy){float g=textureGrad(uGrass,at,dx,dy).r;return g*g;}
 vec3 roughGrass(vec2 p,vec2 dx,vec2 dy,float texel,float lit,float lush){
  const mat2 skew=mat2(.6,.8,-.8,.6),turn=mat2(.77,-.64,.64,.77);
  float patches=airportPatch(p*.019+31.),fine=texel<1.?grassAt(p/9.,dx/9.,dy/9.)*7.5:1.,middle=grassAt(skew*p/31.,skew*dx/31.,skew*dy/31.)*7.5,wide=grassAt(turn*p/113.,turn*dx/113.,turn*dy/113.)*7.5;
  float tussock=clamp(.5+.30*(middle-1.)+.55*(wide-1.),0.,1.);
  return mix(vec3(.074,.100,.034),vec3(.182,.162,.070),clamp(patches*.55+tussock*.75-.18-lush,0.,1.))*(.50+lit*5.6)*clamp(.62+.38*fine,.5,1.5)*clamp(.45+.55*wide,.45,1.6);
 }
`;
/** After the lights of open ground: grass, stubble and earth do not shine. The sun's reflection of a dull surface, seen flat towards the sun, laid half as
 * much light again over the land a mile off, all of it white: a beige land round a green one. A third of it stays, in the ground's own colour; more when it is wet,
 * and all when the sun stands on the horizon and the meadows do light up. */
export const DULL_GLSL=`
 #if NUM_DIR_LIGHTS > 0
 { float high_=dot(directionalLights[0].direction,(viewMatrix*vec4(0.,1.,0.,0.)).xyz); reflectedLight.directSpecular*=mix(diffuseColor.rgb*2.4,vec3(1.),max(uWet*.7,1.-smoothstep(.16,.36,high_))); }
 #endif
`;
/** The same for a surface without the airport's ground. */
export const ROUGH_GRASS_GLSL=PATCH_GLSL+ROUGH_GRASS;
export const AIRPORT_GROUND_GLSL=/* glsl */`
 float airportRectDistance(vec2 p,vec2 halfSize){
  vec2 q=abs(p)-halfSize;
  return length(max(q,0.0))+min(max(q.x,q.y),0.0);
 }
 float airportVergeDistance(vec2 p){
  // Include the aggregate runway shoulder, then the taxiway/apron union. Taking
  // the union prevents a brown seam across a paved junction or the apron entrance.
  float d=airportRectDistance(p,vec2(${RUNWAY.length/2+RUNWAY.padLength}.0,${RUNWAY.width/2+6}));
  d=min(d,airportRectDistance(p-vec2(0.,135.),vec2(${RUNWAY.length/2}.0,15.)));
  d=min(d,airportRectDistance(p-vec2(0.,285.),vec2(700.,135.)));
  d=min(d,airportRectDistance(p-vec2(${(xMin+xMax)/2}.0,${(zMin+zMax)/2}.0),vec2(${(xMax-xMin)/2}.0,${(zMax-zMin)/2}.0)));
  float cx=${nearestConnector};
  d=min(d,airportRectDistance(vec2(cx,p.y-86.25),vec2(15.,63.75)));
  return d;
 }
${PATCH_GLSL} // Mown (1) near the pavement, left to grow (0) beyond: an uneven line, as the mower drove.
 const float MOWN=${MOWN}.;
 float airportMown(vec2 p,float d,float pixel){
  float line=d-MOWN-2.6*(airportPatch(p*.021+4.)-.5)-.7*(airportPatch(p*.17)-.5);
  return 1.-smoothstep(-.35-pixel,.35+pixel,line);
 }
 // Two wheel ruts, 'across' metres from their middle, some of them grown over.
 float airportRuts(float across,float along,float w){
  float a=abs(abs(across)-.95);return clamp((.24-a)/max(w,.06)+.5,0.,1.)*min(1.,.48/max(w,.06)+.2)*smoothstep(.12,.45,airportPatch(vec2(along*.045,across*.02+3.)));
 }
 vec3 airportTurf(vec3 turf,vec2 p,float reach){
  float d=airportVergeDistance(p),pixel=max(.25,fwidth(d)),w=max(fwidth(p.y),.02);
  if(reach<=0.)return turf;
  float moisture=airportPatch(p*.007+vec2(13.8,4.1)),mown=airportMown(p,d,min(pixel,4.));
  vec3 maintained=turf*mix(.90,1.10,moisture);
  // To and fro along the runway: the blades lie away from the mower, so a strip is light looking the way it
  // drove and dark against it, and hardly to be told from the next from the side.
  vec2 look=p-cameraPosition.xz;float lean=.30+.70*abs(look.x)/max(length(look),1.),swath=7.5;
  float strip=clamp(sin(3.14159265*(p.y+.5*airportPatch(vec2(p.x*.011,2.)))/swath)*swath/(3.14159265*w),-1.,1.)*(1.-smoothstep(1.8,5.,w));
  maintained*=1.+strip*lean*.20*mown;
  // Damp hollows, clover and dry crowns, some car lengths wide and longer along the runway: what the ground is seen to
  // rush past by. Gone before one is finer than a pixel is long.
  float far=max(length(dFdx(p)),length(dFdy(p))),near_=1.-smoothstep(5.,14.,far);
  if(near_>0.){
    float small=airportPatch(p*vec2(.21,.27)+11.)-.5,where=airportPatch(p*.0093+77.);
    float lush=smoothstep(.50,.92,airportPatch(p*vec2(.052,.085)+31.)+.22*small+.30*(.5-where)),burnt=smoothstep(.56,1.,airportPatch(p*vec2(.041,.073)+57.)+.30*small+.42*(where-.5));
    maintained*=mix(vec3(1.),mix(vec3(1.),vec3(.70,.84,.70),lush)*mix(vec3(1.),vec3(1.34,1.19,1.06),burnt)*(1.+.34*small*(1.-smoothstep(1.5,4.,far))),near_);
  }
  // Beyond it stands long, with dry stalks; where it begins it throws a little shade.
  vec3 tall=maintained*mix(vec3(1.04,.98,.88),vec3(1.62,1.24,.98),airportPatch(p*.026+21.)*.75+.25*airportPatch(p*.11));
  tall*=1.-.38*(1.-smoothstep(.1,1.3,d-MOWN))*(1.-smoothstep(.5,2.5,pixel));
  maintained=mix(tall,maintained,mown);
  // Uneven dry clippings/soil outside the pavement, with a smooth footprint when
  // the thin verge becomes smaller than a screen pixel. No geometric trench.
  float edge=(1.-smoothstep(1.2-pixel,6.5+pixel,d+2.2*(airportPatch(p*.23+8.)-.5)))*smoothstep(-pixel,pixel,d);
  float worn=edge>0.?edge*mix(.22,.92,airportPatch(p*.031+vec2(7.2,30.4))):0.;
  maintained=mix(maintained,mix(maintained*vec3(1.24,1.02,.73),vec3(.150,.122,.078)*(.35+5.2*dot(turf,vec3(.3,.59,.11))),.45),worn);
  // The service track along the far side of the runway, and that beside the approach lights.
  float ruts=airportRuts(p.y+66.,p.x,w)*step(abs(p.x),1540.);
  if(abs(p.x)>1530.)ruts=max(ruts,airportRuts(p.y-15.,p.x,w));
  if(ruts>0.)maintained=mix(maintained,vec3(.148,.132,.096)*(.45+4.4*dot(turf,vec3(.3,.59,.11))),ruts*.72);
  return mix(turf,maintained,reach);
 }
`;
