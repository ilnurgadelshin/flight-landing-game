// Six original density fields fit a 160 × 80 × 240 WebGL2 texture. Every axis
// stays below WebGL2's minimum 256-texel 3D-texture limit; variants have empty borders.
export const CUMULUS_SIZE=80;
export const CUMULUS_VARIANTS=6;
export const CUMULUS_GRID=[2,1,3];
export const CUMULUS_DIMENSIONS=CUMULUS_GRID.map(n=>n*CUMULUS_SIZE);
// Where the volume is empty, in blocks of 8 texels: 0 where the block holds cloud, else how many blocks away the
// nearest cloud is. A ray jumps over what is empty (js/world/clouds.js) and takes the same samples in the cloud.
export const CUMULUS_BLOCK=8,CUMULUS_BLOCKS=CUMULUS_SIZE/CUMULUS_BLOCK;
export function cumulusSpace(data){
  const S=CUMULUS_SIZE,B=CUMULUS_BLOCK,N=CUMULUS_BLOCKS,[gx,gy,gz]=CUMULUS_GRID,W=S*gx,H=S*gy,w=N*gx,h=N*gy,out=new Uint8Array(w*h*N*gz).fill(255);
  // (between two texels the filter reads both: a block's last sample reads the first texels of the next one)
  for(let z=0;z<S*gz;z++)for(let y=0;y<H;y++){let at=(z*H+y)*W;for(let x=0;x<W;x++,at++)if(data[at]){
    const bx=x/B|0,by=y/B|0,bz=z/B|0,ex=x%B===0&&x%S?1:0,ey=y%B===0&&y%S?1:0,ez=z%B===0&&z%S?1:0;
    for(let c=0;c<=ez;c++)for(let b=0;b<=ey;b++)for(let a=0;a<=ex;a++)out[((bz-c)*h+by-b)*w+bx-a]=0;
  }}
  for(let vz=0;vz<gz;vz++)for(let vy=0;vy<gy;vy++)for(let vx=0;vx<gx;vx++){
    const index=(x,y,z)=>((vz*N+z)*h+vy*N+y)*w+vx*N+x;
    for(let d=0;d<N;d++)for(let z=0;z<N;z++)for(let y=0;y<N;y++)for(let x=0;x<N;x++)if(out[index(x,y,z)]===d)
      for(let c=Math.max(0,z-1);c<=Math.min(N-1,z+1);c++)for(let b=Math.max(0,y-1);b<=Math.min(N-1,y+1);b++)for(let a=Math.max(0,x-1);a<=Math.min(N-1,x+1);a++){const i=index(a,b,c);if(out[i]===255)out[i]=d+1;}
  }
  return out;
}
export const CUMULUS_BYTES=CUMULUS_DIMENSIONS.reduce((a,b)=>a*b,1);
