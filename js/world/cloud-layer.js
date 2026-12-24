// Analytic optical depth through a layer with linear density ramps on its INSIDE edges.
// The boundary renderer supplies billows; this keeps sky, terrain and lights consistent
// without extra texture lookups or marching through the scene's every material.
import { ALPS } from '../place.js';
export const CLOUD_FRINGE=32;
export const CLOUD_EXTINCTION=Math.log(20)/120;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function cloudDensityAt(y,base,top,fringe=CLOUD_FRINGE){
 const f=Math.min(fringe,(top-base)/2);
 return f>0?clamp(Math.min(y-base,top-y)/f,0,1):0;
}
export function cloudPathLength(y,dy,distance,base,top,fringe=CLOUD_FRINGE){
 const f=Math.min(fringe,(top-base)/2);if(f<=0||distance<=0)return 0;
 if(dy===0)return cloudDensityAt(y,base,top,f)*distance;
 const times=[base,base+f,top-f,top].map(h=>(h-y)/dy);
 let path=0;
 for(let i=0;i<3;i++){
  const start=clamp(Math.min(times[i],times[i+1]),0,distance),end=clamp(Math.max(times[i],times[i+1]),0,distance);
  const height=dy*(start+end)*.5;
  const density=i===0?clamp((y-base+height)/f,0,1):i===2?clamp((top-y-height)/f,0,1):1;
  path+=(end-start)*density;
 }
 return path;
}
// Mist that lies on a valley's floor (the Alps, in the morning): the thicker the lower, by half every twenty metres. Its
// depth along a ray is a difference of two exponentials; the floor falls with the river, east.
/** The same sum as the shader's: `mist` = [density at the floor (1/m), floor over the origin (m), scale height (m), the floor's fall]. */
export function mistDepth(mist,eyeX,eyeY,dirX,dirY,d){
 const [k,foot,H,fall]=mist;if(k<=0)return 0;
 const down=dirY-fall*dirX,y=eyeY-foot-fall*eyeX,e=h=>Math.exp(-clamp(h/H,-2,40)),e0=e(y);
 return Math.abs(down)<2e-4?k*e0*d:Math.max(0,k*H*(e0-e(y+down*d))/down);
}
const MIST_GLSL=/* glsl */`
 uniform vec4 mist;uniform vec3 mistColor;
 float mistDepth(vec3 dir,float d){
  if(mist.x<=0.)return 0.;
  float down=dir.y-mist.w*dir.x,y=cloudEye.y-mist.y-mist.w*cloudEye.x,e0=exp(-clamp(y/mist.z,-2.,40.));
  if(abs(down)<2e-4)return mist.x*e0*d;
  return max(0.,mist.x*mist.z*(e0-exp(-clamp((y+down*d)/mist.z,-2.,40.)))/down);
 }
 // it lies in banks: thicker over the river and the meadows here, thinner there
 float mistBanks(vec2 p){return .30+1.15*(.5+.5*sin(p.x*.0013+1.9*sin(p.y*.0016+.7))*sin(p.y*.0021+1.4*sin(p.x*.0008)));}
`;
export const CLOUD_LAYER_GLSL=/* glsl */`
 uniform vec4 cloudLayer; // base, top, inner fringe, extinction (zero in clear weather)
 uniform vec3 cloudEye;
 // Clip the ray to each linear band, then integrate its midpoint density.
 // This avoids subtracting nearly equal height primitives for grazing rays.
 vec2 cloudInterval(float a,float b,float distanceM){return clamp(vec2(min(a,b),max(a,b)),0.,distanceM);}
 float cloudPath(vec3 dir,float distanceM){
  if(cloudLayer.w<=0.||distanceM<=0.)return 0.;
  float y=cloudEye.y,base=cloudLayer.x,top=cloudLayer.y,f=cloudLayer.z;
  if((y<=base&&dir.y<=0.)||(y>=top&&dir.y>=0.))return 0.;
  if(dir.y==0.)return clamp(min(y-base,top-y)/f,0.,1.)*distanceM;
  vec4 t=(vec4(base,base+f,top-f,top)-y)/dir.y;
  vec2 lo=cloudInterval(t.x,t.y,distanceM),mid=cloudInterval(t.y,t.z,distanceM),hi=cloudInterval(t.z,t.w,distanceM);
  float loDensity=clamp((y-base+dir.y*(lo.x+lo.y)*.5)/f,0.,1.);
  float hiDensity=clamp((top-y-dir.y*(hi.x+hi.y)*.5)/f,0.,1.);
  return (lo.y-lo.x)*loDensity+(mid.y-mid.x)+(hi.y-hi.x)*hiDensity;
 }
 float cloudOpacity(vec3 dir,float distanceM){return 1.-exp(-cloudLayer.w*cloudPath(dir,distanceM));}
${ALPS ? MIST_GLSL : ''}`;
/** How far lamps are seen through the mist: farther than what they stand on. */
export const MIST_LAMPS=ALPS?'*exp(-.28*mistDepth(normalize(vCloudDir),vDepth))':'';
