// Pilot-visible hillside coverage, retained fields and distant building detail.
import {launchBrowser,scaledTimeout} from './browser.mjs';
import {startServer} from './server.mjs';
import {completeScenery,loadSceneryData} from './scene-ready.mjs';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import sharp from 'sharp';
async function imageDifference(a,b){
 const [x,y]=await Promise.all([a,b].map(image=>sharp(image).removeAlpha().raw().toBuffer()));
 let sum=0,changed=0;for(let i=0;i<x.length;i+=3){const d=(Math.abs(x[i]-y[i])+Math.abs(x[i+1]-y[i+1])+Math.abs(x[i+2]-y[i+2]))/3;sum+=d;if(d>12)changed++;}
 return {mean:sum/(x.length/3),changedPercent:100*changed/(x.length/3)};
}
const label=process.argv[2]||'hills-current',baseline=!!process.env.REVIEW_ROOT;
const {server,url}=await startServer(process.env.REVIEW_ROOT||process.cwd());
const angle=process.env.VISUAL_GPU||'swiftshader';   // VISUAL_GPU=metal on macOS hardware
const browser=await launchBrowser({lowResolution:true});
const reports=[];
try{
 for(const tier of (process.env.REVIEW_TIERS||'high,low').split(',')){
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.goto(url+'/?quality='+tier);await page.waitForFunction(()=>window.__sim,null,{timeout:scaledTimeout(120000)});await completeScenery(page);
  const stats=await page.evaluate(async()=>{
   const T=await import('/vendor/three.module.js'),s=window.__sim,w=s.world;s.setDrawing(false);s.game.state='menu';
   const matrix=new T.Matrix4(),p=new T.Vector3();let trees=0,hills=0,intrusions=0,clearingTrees=0,airportSide=0;
   const join={close:0,hill:0},edgeTrees=[0,0,0,0];
   for(const mesh of w.woodland.children)if(mesh.material===w.woodlandMaterial)for(let i=0;i<mesh.count;i++){
    mesh.getMatrixAt(i,matrix);p.setFromMatrixPosition(matrix);trees++;
    if(p.x<2100)airportSide++;
    // either side of the join with the close map, where both are wooded
    if(p.x>4200&&p.x<5000){if(p.z>=990&&p.z<1030)join.close++;else if(p.z>=1030&&p.z<1070)join.hill++;}
    if(p.x>4300&&p.x<5000&&p.z>=870&&p.z<1030)edgeTrees[Math.floor((p.z-870)/40)]++;
    if(p.x>2100&&p.x<5300&&p.z>=1030&&p.z<2500){
     hills++;if(w.approachBuildingExcludes(p.x,p.z)||w.approachRoadExcludes(p.x,p.z))intrusions++;
     if(p.x>2350&&p.x<2520&&p.z>1100&&p.z<1310)clearingTrees++;
    }
   }
   // Each group of complete buildings near; from further away one far mesh for each material stands for all of them,
   // made of the near ones' own larger faces, in the same places.
   const lods=[];w.approachBuildings.group.updateMatrixWorld(true);
   const farm=w.approachBuildings.group.getObjectByName('Authored valley farm'),distant=farm.getObjectByName('Distant farms');
   if(!distant||distant.children.length>16)throw Error('The distant farms are one mesh for each material');
   const corner=(m,i)=>{const p=m.geometry.attributes.position;return new T.Vector3().fromBufferAttribute(p,m.geometry.index.getX(i)).applyMatrix4(m.matrixWorld)};
   farm.children.filter(o=>o.isLOD&&/^Complete buildings/.test(o.name)).forEach(o=>{
    const near=o.levels[0].object,distance=o.levels[1].distance;
    for(const mesh of near.children){
     const far=distant.children.find(m=>m.material===mesh.material);if(!far)continue;
     // (the first large face of a near mesh is among the far one's)
     const q=mesh.geometry.index.count;let found=null;
     for(let i=0;i<q&&!found;i+=3){const a=corner(mesh,i),b=corner(mesh,i+1),c=corner(mesh,i+2);if(b.clone().sub(a).cross(c.clone().sub(a)).length()/2>1)found=a;}
     if(!found)continue;const p=far.geometry.attributes.position;let best=1e9;for(let i=0;i<p.count;i++)best=Math.min(best,Math.hypot(p.getX(i)-found.x,p.getY(i)-found.y,p.getZ(i)-found.z));
     if(best>.02)throw Error(`A large face is missing from the distance: ${mesh.name}, ${best.toFixed(2)} m`);
    }
    const c=new T.PerspectiveCamera(),center=o.getWorldPosition(new T.Vector3());
    const check=(d,level)=>{c.position.copy(center).add(new T.Vector3(d,0,0));c.updateMatrixWorld();o.update(c);if(o.getCurrentLevel()!==level)throw Error('Incorrect building detail transition')};
    check(distance*.5,0);check(distance*1.2,1);check(distance*.95,1);check(distance*.5,0);
    lods.push({distance,name:o.name,largeFacesRetained:true,hysteresis:true});
   });
   // Check the CPU planting samples against the actual uploaded image. A shader-
   // only or placement-only fade would leave the terrain and trees disagreeing.
   const corridor=w.approachCorridor,mask=corridor.texture.image,m=corridor.manifest;
   const canvas=document.createElement('canvas');canvas.width=mask.width;canvas.height=mask.height;
   const context=canvas.getContext('2d',{willReadFrequently:true});context.drawImage(mask,0,0);
   // This is an integer row count. Rounding avoids 1014.9999999999999
   // selecting the adjacent row when the sample lies exactly on a cell edge.
   const closeHeight=Math.round(mask.height*w.groundUniforms.uCorridorMainHeight.value);
   const edgeProfile=[870,910,950,990,1004,1016,1028].map(z=>({z,cpu:corridor.sample(4500,z)[2],
    gpu:context.getImageData(Math.floor((4500-m.bounds[0])/m.bounds[2]*mask.width),Math.floor((z-m.bounds[1])/m.bounds[3]*closeHeight),1,1).data[2]/255}));
   canvas.width=canvas.height=0;
   return {trees:trees-(w.westWoods?.count||0),   // (the western woods come on top of the budget: js/world/west-woods.js)
    hills,intrusions,clearingTrees,airportSide,join,edgeTrees,edgeProfile,hillsActive:w.groundUniforms.uHillsReady.value===1,
    lods,farm:w.approachBuildings.farm,errors:w.assetErrors};
  });
  console.log(tier,stats);
  if(!baseline){
   assert.equal(stats.trees,tier==='high'?70000:14000);
   if(tier==='high'){
    // Retain at least 80% of each nominal allocation while density crosses tile edges.
    // The fixed total and per-edge density ratios are checked in woodland-joins.mjs.
    assert.ok(stats.hills>=6400&&stats.hillsActive);
    // no gap or density step where the hillside continues the close map's woods
    assert.ok(stats.join.hill>=.7*stats.join.close,`Hill woods continue the close woods: ${JSON.stringify(stats.join)}`);
    assert.equal(stats.clearingTrees,0);
    assert.ok(stats.edgeProfile.at(-1).cpu>.6&&stats.edgeProfile.at(-1).gpu>.6,'High retains its opaque terrain join');
   }else{
    assert.ok(!stats.hillsActive&&stats.airportSide>=120,'Low keeps the photographed hillside and its background trees');
    assert.ok(stats.edgeProfile.at(-1).cpu<.01&&stats.edgeProfile.at(-1).gpu<.01,'Low terrain fades out before the missing hill tile');
    assert.ok(stats.edgeProfile.find(p=>p.z===950).cpu>.2&&stats.edgeProfile.find(p=>p.z===950).cpu<.7,'The transition spans multiple tree crowns');
    assert.ok(stats.edgeTrees[3]<stats.edgeTrees[1]*.4,'Tree density thins with the terrain near its outer edge');
   }
   assert.ok(stats.edgeProfile.every(p=>Math.abs(p.cpu-p.gpu)<.035),'Uploaded ground mask and planting samples agree');
   assert.equal(stats.intrusions,0);
   assert.ok(stats.lods.length>=5&&stats.farm.farTriangles<stats.farm.triangles*.85,'Distant detail removes meaningful geometry');
  }
  assert.deepEqual(stats.errors,[]);const report={tier,...stats};reports.push(report);
  for(const view of process.env.REVIEW_VIEWS?.split(',')||['captain-7500','captain-6500','captain-5500','captain-4300','captain-3500','hills-wide','hills-edge','hills-overcast','hills-night']){
   await page.evaluate(async view=>{
    const T=await import('/vendor/three.module.js'),{sceneryGroundHeight}=await import('/js/world/scenery-ground.js'),s=window.__sim,w=s.world;
    s.start({startId:'short',scenarioId:view==='hills-overcast'?'crosswind':'clear',night:view==='hills-night',seed:5});s.setDrawing(false);s.setTimeScale(0);s.game.state='menu';
    if(view.startsWith('captain-')){
     const x=Number(view.split('-')[1]);s.game.sim.aircraft.place({x,y:15+(x-1500)*Math.tan(Math.PI/60),z:0,headingDeg:270,iasKts:147,flapIndex:4,gearDown:true,gammaDeg:-3});
     s.view.look.yaw=s.view.look.pitch=0;s.view.setMode('cockpit');for(let i=0;i<40;i++)s.view.update(1/60);
    }else{
     const c=new T.PerspectiveCamera(50,1440/900,.1,60000);
     c.position.set(5200,380,600);c.lookAt(3300,sceneryGroundHeight(3300,1650,w.groundLowDetail)+10,1650);
     if(view==='hills-edge'){c.position.set(3000,sceneryGroundHeight(3000,1400,w.groundLowDetail)+55,1400);c.lookAt(3300,sceneryGroundHeight(3300,1800,w.groundLowDetail)+10,1800)}
     c.updateMatrixWorld();w.camera=c;if(w.composer)w.composer.passes[0].camera=c;w.drawCockpit=false;
    }
    document.getElementById('hud').style.visibility='hidden';w.setPixelRatio(1);
    const eye=w.camera.getWorldPosition(new T.Vector3());w.update(0,{...s.state(),alt:eye.y},eye);await w.groundDetail.settle(eye);w.nearWoodland?.settle(eye);w.groundCover?.settle(eye);w.render();w.renderer.getContext().finish();
   },view);
   await page.screenshot({path:`test/output/${label}-${tier}-${view}.png`});
   if(!baseline&&tier==='high'&&view==='hills-wide'){
    // (the ground itself: the woods on it and their shade hide nearly all of it, js/world/west-hills.js, leafy-trees.js)
    const bare=on=>page.evaluate(on=>{const w=window.__sim.world;for(const o of [w.hillWoods?.group,w.leafyTrees?.group,...(w.woodShade?.sheets||[]).map(q=>q.mesh)])if(o)o.visible=!on;w.render();w.renderer.getContext().finish()},on);
    await bare(true);const enabled=await page.screenshot();
    await page.evaluate(()=>{const w=window.__sim.world;w.groundUniforms.uHillsReady.value=0;w.render();w.renderer.getContext().finish()});
    report.groundContribution=await imageDifference(enabled,await page.screenshot());
    assert.ok(report.groundContribution.mean>.02,'Hillside atlas contributes to rendered ground');
    await page.evaluate(()=>{const w=window.__sim.world;w.groundUniforms.uHillsReady.value=1;w.render()});await bare(false);
   }
  }
  if(!baseline){
   await page.evaluate(async()=>{
    const T=await import('/vendor/three.module.js'),s=window.__sim,w=s.world;
    s.start({startId:'short',scenarioId:'clear',seed:5});s.setDrawing(false);s.game.state='menu';w.setPixelRatio(1);
    const lod=w.approachBuildings.group.getObjectByName('Complete buildings approach-crossing detail levels');
    const center=lod.getWorldPosition(new T.Vector3()),c=new T.PerspectiveCamera(50,1440/900,.1,60000);
    // An elevated view keeps the crossing roofs in sight instead of allowing the
    // foreground ridge to hide the geometry whose transition we are measuring.
    c.position.copy(center).add(new T.Vector3(1,.65,.18).normalize().multiplyScalar(lod.levels[1].distance));c.lookAt(center);c.updateMatrixWorld();
    w.camera=c;if(w.composer)w.composer.passes[0].camera=c;w.drawCockpit=false;
    w.update(0,{...s.state(),alt:c.position.y},c.position);await w.groundDetail.settle(c.position);w.nearWoodland?.settle(c.position);w.groundCover?.settle(c.position);
    w.approachBuildings.group.traverse(o=>{if(o.isLOD){o.autoUpdate=false;o.levels.forEach((l,i)=>l.object.visible=i===0)}});w.render();w.renderer.getContext().finish();
   });
   const near=await page.screenshot({path:`test/output/${label}-${tier}-detail-near.png`});
   await page.evaluate(()=>{const w=window.__sim.world;w.approachBuildings.group.traverse(o=>{if(o.isLOD)o.levels.forEach((l,i)=>l.object.visible=i===1)});w.render();w.renderer.getContext().finish()});
   report.detailTransition=await imageDifference(near,await page.screenshot({path:`test/output/${label}-${tier}-detail-far.png`}));
   assert.ok(report.detailTransition.mean<.5&&report.detailTransition.changedPercent<.3,'Distant trim switch should affect very little of the full image');
   console.log(tier,'Rendered contributions',report.groundContribution,report.detailTransition);
  }
  assert.deepEqual(errors,[]);await page.close();
 }
 if(!baseline){
  const page=await browser.newPage();await page.route('**/approach-corridor.json',async route=>{
   const response=await route.fetch(),data=await response.json();data.hills.width=2048;
   await route.fulfill({response,json:data});
  });
  await page.goto(url+'/?quality=low');await page.waitForFunction(()=>window.__sim,null,{timeout:scaledTimeout(120000)});await loadSceneryData(page);
  const fallback=await page.evaluate(()=>{const w=window.__sim.world;w.render();return {ready:w.groundUniforms.uCorridorReady.value,hills:w.groundUniforms.uHillsReady.value,errors:w.assetErrors}});
  assert.equal(fallback.ready,0);assert.equal(fallback.hills,0);assert.ok(fallback.errors.some(e=>e.includes('Invalid hillside')));reports.push({invalidAtlas:fallback});await page.close();
 }
 await fs.writeFile(`test/output/${label}.json`,JSON.stringify(reports,null,2)+'\n');
}finally{await browser.close();server.close()}
