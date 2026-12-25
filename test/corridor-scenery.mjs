// Matched views and land-cover/planting integration checks on both rendering tiers.
import {launchBrowser,scaledTimeout} from './browser.mjs';
import {startServer} from './server.mjs';
import {completeScenery,loadSceneryData} from './scene-ready.mjs';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const label=(process.argv[2]||'corridor-current').replace(/[^a-z0-9_-]/gi,'-'),baseline=!!process.env.REVIEW_ROOT;
const views=process.env.REVIEW_VIEWS?.split(',')||['wide','canopy','field','final','overcast','extension','opposite','opposite-field','upper-opposite','crop-strips','captain-5500','captain-3400'];
const {server,url}=await startServer(process.env.REVIEW_ROOT||process.cwd());
const angle=process.env.VISUAL_GPU||'swiftshader';   // VISUAL_GPU=metal on macOS hardware
const browser=await launchBrowser({lowResolution:true});
const reports=[];
try{
 for(const tier of ['high','low']){
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(url+'/?quality='+tier);await page.waitForFunction(()=>window.__sim,null,{timeout:scaledTimeout(120000)});await completeScenery(page);
  const stats=await page.evaluate(async()=>{
   const T=await import('/vendor/three.module.js'),s=window.__sim,w=s.world;
   s.setDrawing(false);s.game.state='menu';
   const matrix=new T.Matrix4(),p=new T.Vector3();let trees=0,inside=0,extended=0,opposite=0,upperOpposite=0,upperValley=0,crossing=0,intrusions=0,fieldTrees=0;
   for(const m of w.woodland.children)if(m.material===w.woodlandMaterial)for(let i=0;i<m.count;i++){
    m.getMatrixAt(i,matrix);p.setFromMatrixPosition(matrix);trees++;
    if(p.x>2100&&p.x<4100&&p.z>180&&p.z<1030)inside++;
    if(p.x>=4100&&p.x<6100&&p.z>180&&p.z<1030)extended++;
    if(p.x>2100&&p.x<4100&&p.z>-1000&&p.z< -180)opposite++;
    if(p.x>=4100&&p.x<6100&&p.z>-1000&&p.z< -180)upperOpposite++;
    if(p.x>=6100&&p.x<9000&&p.z>-1000&&p.z<1030)upperValley++;
    if(p.x>=4400&&p.x<5300&&p.z>=-180&&p.z<180)crossing++;
    if(w.approachBuildingExcludes(p.x,p.z)||w.approachRoadExcludes(p.x,p.z))intrusions++;
    const cover=w.approachCorridor?.sample(p.x,p.z);if(cover&&cover[0]+cover[1]>.6)fieldTrees++;
   }
   const mask=w.approachCorridor?.texture.image;
   return {trees:trees-(w.westWoods?.count||0),   // (the western woods come on top of the budget: js/world/west-woods.js)
    inside,extended,opposite,upperOpposite,upperValley,crossing,intrusions,fieldTrees,corridor:w.approachCorridor?.trees,maskSize:mask?[mask.width,mask.height]:null,ready:w.groundUniforms.uCorridorReady?.value,errors:w.assetErrors};
  });
  assert.equal(stats.intrusions,0);assert.deepEqual(stats.errors,[]);
  if(!baseline){assert.equal(stats.ready,1);assert.equal(stats.fieldTrees,0);assert.ok(stats.extended>(tier==='high'?6500:3000));assert.ok(stats.corridor.count>(tier==='high'?20000:9000));assert.ok(stats.opposite>(tier==='high'?3000:1500));assert.ok(stats.upperOpposite>(tier==='high'?3000:1200));assert.equal(stats.trees,stats.corridor.limit);}
  if(!baseline){assert.ok(stats.upperValley>(tier==='high'?17500:2500),'Upper stands receive their bounded allocation');assert.equal(stats.trees,tier==='high'?70000:14000);}
  if(!baseline)assert.ok(stats.crossing>(tier==='high'?650:250),'Central wooded parcels receive planting without thinning established stands');
  // (low uploads only the close map: the hillside tile is high quality only)
  if(!baseline)assert.deepEqual(stats.maskSize,tier==='high'?[3450,1277]:[2048,603],'Low quality bounds the GPU atlas while retaining full CPU placement precision');
  const report={tier,...stats};reports.push(report);console.log(report);
  for(const view of views){
   await page.evaluate(async view=>{
    const T=await import('/vendor/three.module.js'),s=window.__sim,w=s.world;
    s.start({startId:'short',scenarioId:['overcast','opposite-storm'].includes(view)?'storm':'clear',night:view.endsWith('-night'),seed:5});s.setTimeScale(0);s.setDrawing(false);s.game.state='menu';
    const c=new T.PerspectiveCamera(50,1440/900,.1,60000);
    if(view==='opposite'){c.position.set(4040,250,-910);c.lookAt(2810,35,-475);}
    if(view==='upper-opposite'){c.position.set(6030,340,-920);c.lookAt(4420,60,-460);}
    if(view==='crop-strips'){c.position.set(4560,270,-170);c.lookAt(4210,30,-700);}
    if(view==='upper-woodland'||view==='upper-woodland-night'){c.position.set(8950,560,900);c.lookAt(7200,160,250);}
    if(view==='upper-clearing'){c.position.set(8160,440,-950);c.lookAt(7510,180,-410);}
    if(view==='pasture'){c.position.set(3730,120,-210);c.lookAt(3370,40,-720);}
    if(view==='opposite-field'){
     const {sceneryGroundHeight}=await import('/js/world/scenery-ground.js');const y=sceneryGroundHeight(3370,-650,w.groundLowDetail);
     c.position.set(3370,y+4,-650);c.lookAt(3450,y+2,-770);
    }
    if(view==='opposite-storm'){c.position.set(3750,65,-700);c.lookAt(3320,0,-600);}
    if(view==='wide'){c.position.set(3900,240,850);c.lookAt(2650,0,400);}
    if(view==='extension'){c.position.set(5950,240,950);c.lookAt(4250,40,300);}
    if(['canopy','canopy-night'].includes(view)){c.position.set(3190,85,810);c.lookAt(2800,16,675);}
    if(view==='field'){
     const {sceneryGroundHeight}=await import('/js/world/scenery-ground.js');
     const y=sceneryGroundHeight(2350,330,w.groundLowDetail);
     c.position.set(2350,y+3.5,330);c.lookAt(2270,y+1,400);
    }
    if(view==='final'){c.position.set(3800,145,0);c.lookAt(2200,0,320);}
    // Below the 79 m storm ceiling, where ground materials remain visible.
    if(view==='overcast'){c.position.set(3900,60,850);c.lookAt(3500,0,600);}
    c.updateMatrixWorld();w.camera=c;if(w.composer)w.composer.passes[0].camera=c;
    w.drawCockpit=false;
    if(view.startsWith('captain-')){
     w.camera=s.view.cockpit.camera;if(w.composer)w.composer.passes[0].camera=w.camera;
     const x=Number(view.split('-')[1]);s.game.sim.aircraft.place({x,y:15+(x-1500)*Math.tan(Math.PI/60),z:0,headingDeg:270,iasKts:147,flapIndex:4,gearDown:true,gammaDeg:-3});
     s.view.look.yaw=0;s.view.look.pitch=0;s.view.setMode('cockpit');for(let i=0;i<40;i++)s.view.update(1/60);
    }
    document.getElementById('hud').style.visibility='hidden';
    const eye=w.camera.getWorldPosition(new T.Vector3());w.update(0,{...s.state(),alt:eye.y},eye);
    await w.groundDetail.settle(eye);w.nearWoodland?.settle(eye);w.groundCover?.settle(eye);w.render();
    // Static review frames must reach the GPU before Playwright captures the canvas.
    w.renderer.getContext().finish();
   },view);
   await page.screenshot({path:`test/output/${label}-${tier}-${view}.png`});
   if(!baseline&&['field','opposite-field'].includes(view)){
    const delta=await page.evaluate(()=>{
     const w=window.__sim.world,c=document.createElement('canvas');c.width=480;c.height=300;const g=c.getContext('2d',{willReadFrequently:true});
     const grab=()=>{w.render();w.renderer.getContext().finish();g.drawImage(w.renderer.domElement,0,0,c.width,c.height);return g.getImageData(0,0,c.width,c.height).data;};
     // Isolate the terrain material: settled close grass otherwise hides the
     // pixels this assertion is meant to exercise. Review captures retain it.
     const grass=w.groundCover?.mesh,grassVisible=grass?.visible;if(grass)grass.visible=false;
     // (against the bare photograph: without the reviewed cover, the rough land's grass and the fields laid over it)
     const u=w.groundUniforms,weave=u.uWeave.value,fields=w.fields?.group;const after=grab();u.uCorridorInfluence.value=0;u.uWeave.value=0;if(fields)fields.visible=false;const before=grab();u.uCorridorInfluence.value=1;u.uWeave.value=weave;if(fields)fields.visible=true;if(grass)grass.visible=grassVisible;w.render();
     let total=0,n=0;for(let y=130;y<295;y++)for(let x=40;x<440;x++)for(let k=0;k<3;k++){const i=(y*c.width+x)*4+k;total+=Math.abs(after[i]-before[i]);n++;}return total/n;
    });assert.ok(delta>2,`Surface reconstruction must visibly reach the near ground: ${delta}`);(report.groundPixelDelta??={})[view]=delta;
   }
  }
  assert.deepEqual(errors,[]);await page.close();
 }
 if(!baseline){
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/approach-corridor.png',r=>r.fulfill({status:503,body:'Unavailable'}));
  await page.goto(url+'/?quality=low');await page.waitForFunction(()=>window.__sim,null,{timeout:scaledTimeout(120000)});await loadSceneryData(page);
  const fallback=await page.evaluate(()=>{
   const s=window.__sim,w=s.world;s.setDrawing(false);s.drawNow();
   return {ready:w.groundUniforms.uCorridorReady.value,trees:w.woodlandForms.reduce((a,b)=>a+b,0)-(w.westWoods?.count||0),errors:w.assetErrors};
  });
  assert.equal(fallback.ready,0);assert.equal(fallback.trees,14000);assert.equal(fallback.errors.length,1);assert.deepEqual(errors,[]);await page.close();
  console.log('Missing land-cover mask retains photographed ground and original planting');
 }
 const subset=process.env.REVIEW_VIEWS?'-'+views.join('-').replace(/[^a-z0-9_-]/gi,'-'):'';
 await fs.writeFile(`test/output/${label}${subset}.json`,JSON.stringify(reports,null,2)+'\n');
}finally{await browser.close();server.close();}
