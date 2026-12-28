import assert from 'node:assert/strict';
import {qualifiesForHigh,selectGraphicsQuality} from '../js/graphics-quality.js';
assert.equal(qualifiesForHigh(Array(48).fill(16.7)),true);
assert.equal(qualifiesForHigh(Array(48).fill(33.3)),false);
assert.equal(qualifiesForHigh([...Array(40).fill(16.7),...Array(8).fill(50)]),false,'Reject unstable frame pacing');
assert.equal(qualifiesForHigh(Array(12).fill(16.7)),false,'Incomplete measurement stays conservative');
assert.equal(qualifiesForHigh([...Array(47).fill(16.7),NaN]),false);
globalThis.location={search:''};globalThis.window={matchMedia:()=>({matches:false})};
const {ResolutionScaler,FramePacer}=await import('../js/platform.js');
const world=()=>({autoQuality:true,quality:'high',ratio:1,setPixelRatio(r){this.ratio=r;},reduceQuality(){this.quality='low';},lighten(){this.reduceQuality();}});
const w=world(),scaler=new ResolutionScaler(w,{enabled:true,start:1});
for(let i=0;i<500;i++)scaler.frame(60*w.ratio*w.ratio,true);
assert.equal(w.quality,'low','Sustained slow flight reduces effects after resolution reaches its floor');
assert.equal(w.ratio,.7);
const stalled=world(),s=new ResolutionScaler(stalled,{enabled:true,start:1});
s.frame(400,true);s.frame(16.7,true);assert.equal(stalled.quality,'high','An isolated hitch does not change the tier');
for(let i=0;i<8;i++)s.frame(400,true);
assert.equal(stalled.quality,'low','Repeated long frames must not escape the performance guard');
const explicit=world();explicit.autoQuality=false;const fixed=new ResolutionScaler(explicit,{enabled:false,start:1});
for(let i=0;i<500;i++)fixed.frame(33.3,true);
assert.equal(explicit.quality,'high');assert.equal(explicit.ratio,1,'Explicit quality/DRS overrides are respected');

for(const [enabled,frameMs,active,shouldDrop]of [[true,r=>33.3*r*r,true,true],[true,33.3,true,false],[true,400,true,true],[true,16.7,true,false],[true,33.3,false,false],[false,33.3,true,false]]){
 const phone={autoQuality:false,quality:'low',edgeFilter:{enabled:true},setPixelRatio(r){this.ratio=r;},reduceQuality(){this.edgeFilter=null;},lighten(){this.reduceQuality();}};
 const s=new ResolutionScaler(phone,{enabled,start:1.5});
 for(let i=0;i<900;i++)s.frame(typeof frameMs==='number'?frameMs:frameMs(s.ratio),active);
 assert.equal(!phone.edgeFilter,shouldDrop,'Phone edge filtering drops only when the pixels keep the frames slow at the resolution floor, or after stalls');
 if(shouldDrop)assert.equal(phone.ratio,1,'A phone is never drawn with fewer pixels than its layout has');
}

const retina=world(),adaptive=new ResolutionScaler(retina,{enabled:true,start:1,maxRatio:1.5});
for(let i=0;i<4000;i++)adaptive.frame(16.7,true);
assert.equal(retina.ratio,1.5,'Sustained fast Retina frames recover detail above the initial 1×');
for(let i=0;i<80;i++)adaptive.frame(33.3,true);
assert.ok(retina.ratio<1.5,'An expensive resolution increase backs off');
const safeCeiling=adaptive.ceiling;
for(let i=0;i<4000;i++)adaptive.frame(16.7,true);
assert.equal(retina.ratio,safeCeiling);assert.ok(safeCeiling<1.5,'Do not oscillate back to a failed resolution');
for(const [start,maxRatio,enabled] of [[1,1,true],[1.5,undefined,true],[1,1.5,false]]){
  const w=world(),s=new ResolutionScaler(w,{enabled,start,maxRatio});w.ratio=start;
  for(let i=0;i<4000;i++)s.frame(16.7,true);
  assert.equal(w.ratio,start,'Native 1×, existing touch ceiling and disabled scaling remain unchanged');
}

// Desktop auto mode holds a steady 60 fps. A modelled fill-bound GPU: the frame cost grows with
// the pixel count, and the browser delivers frames no faster than the 60 Hz display.
const paced=(highMs,lowMs,start=1)=>{
  const w=world();w.ratio=start;
  const s=new ResolutionScaler(w,{enabled:true,start,maxRatio:1.5,targetMs:1000/60});
  const interval=()=>Math.max(1000/60,(w.quality==='high'?highMs:lowMs)*w.ratio*w.ratio);
  const run=n=>{const seen=[];for(let i=0;i<n;i++){const t=interval();seen.push(t);s.frame(t,true);}return seen;};
  return {w,s,run};
};
{ // 15 ms at 1×: 1.1× would cost 18 ms (55 fps, about five dropped frames a second)
  const {w,s,run}=paced(15,8);run(9000);const last=run(1200);
  assert.ok(last.every(t=>t<=1000/60+1e-9),'Settles where every frame makes 60 fps');
  assert.ok(w.ratio>=1&&w.ratio<1.1&&w.quality==='high','Keeps the effects and the sharpest scale that holds 60 fps');
  assert.ok(s.ceiling<1.1,'A step up that dropped frames is not tried again');
}
{ // the old thresholds accepted this: 18.2 ms frames sat between "slow" (25 ms) and "fast" (18 ms)
  const old=world(),s=new ResolutionScaler(old,{enabled:true,start:1.1,maxRatio:1.5});old.ratio=1.1;
  for(let i=0;i<9000;i++)s.frame(15*old.ratio*old.ratio,true);
  assert.equal(old.ratio,1.1,'Phone thresholds accept 55 fps; the desktop target does not');
}
{ // 20 ms at 1× on high: the effects go before the resolution drops below 1×
  const {w,s,run}=paced(20,9);run(400);
  assert.equal(w.ratio,1,'Not below 1× while the high-tier effects are still on');
  run(400);assert.equal(w.quality,'low','Missing 60 fps at 1× drops shadows, bloom and 3D clouds');
  run(9000);const last=run(1200);
  assert.ok(w.ratio>1&&last.every(t=>t<=1000/60+1e-9),'The cheaper scene climbs back above 1× at a steady 60 fps');
}
{ // a slow computer on the low tier may still go below 1×
  const {w,run}=paced(60,40);run(9000);
  assert.equal(w.quality,'low');assert.ok(Math.abs(w.ratio-.7)<1e-9,'The low tier keeps the 0.7× floor');
}

// Deterministic visibility/RAF fixture: background time must never be used to
// classify the GPU, including when a visible sample is interrupted halfway.
const saved={document:globalThis.document,requestAnimationFrame:globalThis.requestAnimationFrame,cancelAnimationFrame:globalThis.cancelAnimationFrame};
try{
  for(const initiallyHidden of [true,false]){
    const events=new EventTarget(),queue=new Map();let id=0,now=0,draws=0;
    globalThis.document=events;events.hidden=initiallyHidden;
    globalThis.requestAnimationFrame=cb=>{queue.set(++id,cb);return id;};
    globalThis.cancelAnimationFrame=id=>queue.delete(id);
    const visible=hidden=>{events.hidden=hidden;events.dispatchEvent(new Event('visibilitychange'));};
    const step=ms=>{now+=ms;const callbacks=[...queue.values()];queue.clear();callbacks.forEach(cb=>cb(now));};
    const w=world();w.pixelRatio=1;
    const pending=selectGraphicsQuality(w,{update(){},draw(){draws++;}});
    if(initiallyHidden){
      assert.equal(draws,0);assert.equal(queue.size,0);assert.equal(w.qualityMeasurement,undefined);
    }else{
      for(let i=0;i<20;i++)step(50);
      visible(true);await Promise.resolve();
      assert.equal(w.qualityMeasurement,undefined,'Interrupted slow frames cannot select low');
      assert.equal(queue.size,0);
    }
    now+=60000;visible(false);await Promise.resolve();
    for(let i=0;i<56;i++)step(16.7);
    await pending;
    assert.equal(w.quality,'high');assert.equal(w.qualityMeasurement.selected,'high');
    assert.equal(w.qualityMeasurement.intervals.length,48);
    assert.ok(w.qualityMeasurement.intervals.every(t=>Math.abs(t-16.7)<1e-6),'Only fresh foreground frames count');
    assert.equal(queue.size,0,'Finished calibration cancels its RAF');
  }
}finally{Object.assign(globalThis,saved);}
console.log('Automatic graphics: frame budgets, Retina recovery, backoff and background calibration passed');

// Fewer pixels help only where pixels take the time. An iPhone's reports: 28 ms of each frame in the game's own
// work, later 25 ms in what the browser does after it, and both times a resolution taken down for nothing.
const phoneRun=(cost,frames=6000)=>{   // cost(ratio, frame): ms
  const w={autoQuality:false,quality:'low',edgeFilter:{enabled:true},ratio:1.5,lowest:1.5,setPixelRatio(r){this.ratio=r;this.lowest=Math.min(this.lowest,r);},reduceQuality(){this.edgeFilter=null;},lighten(){this.reduceQuality();}};
  const s=new ResolutionScaler(w,{enabled:true,start:1.5,maxRatio:2});let low=0,sum=0;
  for(let i=0;i<frames;i++){const ms=Math.max(1000/60,cost(w.ratio,i));s.frame(ms,true);if(i>1000){sum+=w.ratio;if(w.ratio<1.45)low++;}}
  return {w,s,low:low/(frames-1000),mean:sum/(frames-1000)};
};
const noise=i=>1+.04*Math.sin(i*.0131)+.03*Math.sin(i*.41);   // the view changes, frames differ
{ const {w,low}=phoneRun((r,i)=>25.6*noise(i),20000);assert.ok(w.ratio>1.85&&low<.05&&w.edgeFilter,`Slow for something else: as sharp as it gets, but for a short try now and then (${w.ratio}, ${low.toFixed(3)})`); }
{ const {w,low}=phoneRun((r,i)=>28*noise(i)+1.5*r*r);assert.ok(w.ratio>=1.7&&low<.1,`Mostly something else: sharper too (${w.ratio})`); }
{ const {w}=phoneRun((r,i)=>Math.max(6,16*r*r)*noise(i));assert.ok(w.ratio<1.3&&w.ratio>=1,'Slow for its pixels: the resolution goes down'); }
{ const {w}=phoneRun(r=>5+16*r*r);assert.ok(w.ratio<1.3,'Mostly its pixels: down as well'); }
{ const wait=r=>1000/60*Math.ceil(15*r*r/(1000/60)),{w}=phoneRun(wait);assert.ok(w.ratio<=1.06&&wait(w.ratio)<17,'Its pixels, on a display that hides the first step (every frame waits for a refresh)'); }
{ const {w}=phoneRun(r=>3*r*r);assert.equal(w.ratio,2,'Time to spare: a sharper picture than it started with'); }
{ const {w}=phoneRun((r,i)=>i<3000?26:20*r*r);assert.ok(w.ratio<1.35,'First something else, then the pixels (a storm): it looks again'); }

// Safari shows 30 frames a second while the phone saves power (an iPhone's report: 30 fps, and the resolution went
// up and down for nothing). The game knows it from the menu, or by frames drawn far too soon for that rate.
const saving=(whole,limit,frames=6000)=>{
  const w={autoQuality:true,quality:'high',edgeFilter:{enabled:true},ratio:1.5,lowest:1.5,setPixelRatio(r){this.ratio=r;this.lowest=Math.min(this.lowest,r);},reduceQuality(){this.quality='low';},lighten(){this.reduceQuality();}};
  const s=new ResolutionScaler(w,{enabled:true,start:1.5,maxRatio:2.5});
  for(let i=0;i<frames;i++){const ms=whole(w.ratio);s.frame(Math.max(1000/30,ms)*noise(i),true,ms*noise(i+50),limit);}return w;
};
{ const w=saving(r=>4+3*r*r,33.3);assert.ok(w.ratio===2.5&&w.lowest===1.5&&w.quality==='high',`Time to spare at 30: as sharp as it gets, never less (${w.ratio}, ${w.lowest})`); }
{ const w=saving(r=>4+3*r*r,0);assert.ok(w.ratio===2.5&&w.lowest===1.5&&w.quality==='high','Known by its quick frames alone'); }
{ const w=saving(r=>5+8*r*r,33.3),ms=5+8*w.ratio**2;assert.ok(w.ratio>=1.5&&ms<30&&w.quality==='high',`As sharp as 30 frames allow (${w.ratio.toFixed(2)}: ${ms.toFixed(0)} ms)`); }
{ const w=saving(r=>5+20*r*r,33.3),ms=5+20*w.ratio**2;assert.ok(w.ratio<1.3&&ms<34,`Too many pixels for 30 as well: fewer (${w.ratio.toFixed(2)})`); }
{ // 60 Hz, a frame that misses a refresh waits for the next: 22 ms is no saving phone, and fewer pixels make 60
  const w={autoQuality:true,quality:'high',ratio:1.5,setPixelRatio(r){this.ratio=r;},reduceQuality(){this.quality='low';},lighten(){this.reduceQuality();}},s=new ResolutionScaler(w,{enabled:true,start:1.5,maxRatio:2.5}),whole=r=>4+8*r*r;
  for(let i=0;i<6000;i++){const ms=whole(w.ratio);s.frame(1000/60*Math.ceil(ms/(1000/60)),true,ms,16.7);}
  assert.ok(whole(w.ratio)<1000/60&&w.ratio>=1,`It settles where it makes every refresh (${w.ratio.toFixed(2)})`); }
{ const p=new FramePacer();for(let i=0;i<60;i++)p.idle(33.3+(i%3)*.2);assert.ok(p.limit>33&&p.limit<34);for(let i=0;i<60;i++)p.idle(16.7);assert.ok(p.limit<17,'The power saving switched off'); }
console.log('Phones: what pixels cost, and a browser that keeps to 30 frames a second, passed');
