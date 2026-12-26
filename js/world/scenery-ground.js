import { TERRAIN } from '../physics/terrain.js';
import { ALPS } from '../place.js';

/** Where the land's finer squares end (m): x from, to, z from, to. */
const FINE=[-10000,20000,-15000,5000];
/** The height of a corner of the drawn land. On the edge of the finer squares it lies on the coarse ones' own edge, or between the two were
 *  cracks as deep as the land is bent there. `fine`: is it a corner of a finer square? */
export function landCorner(x,z,low,fine) {
  if(!fine)return TERRAIN.heightAt(x,z);
  const [x0,x1,z0,z1]=FINE,step=low?625:250,between=(a,b,t)=>a+(b-a)*t;
  if((x===x0||x===x1)&&z>=z0&&z<=z1){const from=Math.floor(z/step)*step;if(from!==z)return between(TERRAIN.heightAt(x,from),TERRAIN.heightAt(x,from+step),(z-from)/step);}
  if((z===z0||z===z1)&&x>=x0&&x<=x1){const from=Math.floor(x/step)*step;if(from!==x)return between(TERRAIN.heightAt(from,z),TERRAIN.heightAt(from+step,z),(x-from)/step);}
  return TERRAIN.heightAt(x,z);
}

// Grid cell of the rendered terrain, including the low-tier coarse grid.
export function sceneryGroundCell(x,z,low=false) {
  const tx=Math.floor((x+60000)/10000)*10000-60000;
  const tz=Math.floor((z+55000)/10000)*10000-55000;
  const nearby=tx>=FINE[0]&&tx<FINE[1]&&tz>=FINE[2]&&tz<FINE[3];
  const step=10000/(nearby?(low?64:160):(low?16:40));
  const ix=Math.floor((x-tx)/step),iz=Math.floor((z-tz)/step);
  return {x:tx+ix*step,z:tz+iz*step,step,nearby};
}

export function sceneryGroundHeight(x,z,low=false) {
  if(ALPS)return TERRAIN.heightAt(x,z)-.05;       // (js/alps/heights.js: the drawn triangles themselves)
  // Roads, foundations and shade must meet this triangle, not a smoother query.
  const {x:x0,z:z0,step,nearby}=sceneryGroundCell(x,z,low),u=(x-x0)/step,v=(z-z0)/step;
  const h00=landCorner(x0,z0,low,nearby),h10=landCorner(x0+step,z0,low,nearby),h01=landCorner(x0,z0+step,low,nearby);
  if(u+v<=1)return h00+(h10-h00)*u+(h01-h00)*v-.05;
  const h11=landCorner(x0+step,z0+step,low,nearby);
  return h11+(h01-h11)*(1-u)+(h10-h11)*(1-v)-.05;
}

export function protectedScenery(x,z,margin=0) {
  return (Math.abs(x)<2100+margin&&Math.abs(z-120)<700+margin)||
    (x>1500-margin&&x<3400+margin&&Math.abs(z)<180+margin);
}
