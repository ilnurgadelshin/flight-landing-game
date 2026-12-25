// Actual flight views, including both material tiers and animated control poses.
// REVIEW_ROOT can serve an archived baseline with the same camera and weather.
import {launchBrowser,scaledTimeout} from './browser.mjs';
import {startServer} from './server.mjs';
import {completeScenery} from './scene-ready.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const label=(process.argv[2]||'cockpit-surfaces').replace(/[^a-z0-9_-]/gi,'-');
const angle=process.env.VISUAL_GPU||'swiftshader';
const {server,url}=await startServer(process.env.REVIEW_ROOT||process.cwd());
const browser=await launchBrowser();
const report={date:new Date().toISOString(),results:[]};
try {
 for(const tier of (process.env.REVIEW_TIERS||'high,low').split(',')) {
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(url+'/?quality='+tier+'&drs=0');await page.waitForFunction(()=>window.__sim,null,{timeout:scaledTimeout(120000)});await completeScenery(page);
  for(const view of (process.env.REVIEW_VIEWS||'captain,panel,side,night,storm').split(',')) {
   const result=await page.evaluate(async({tier,view})=>{
    const T=await import('/vendor/three.module.js'),s=window.__sim,w=s.world,c=s.cockpit;
    s.start({startId:'short',scenarioId:view==='storm'?'storm':'clear',night:view==='night',seed:5});s.setTimeScale(0);s.setDrawing(false);
    s.game.state='paused';s.game.sim.aircraft.place({x:3300,y:115,z:0,headingDeg:270,iasKts:147,flapIndex:4,gearDown:true,gammaDeg:-3});
    s.view.setMode('cockpit');s.view.setNdView(false);Object.assign(s.view.look,{
      yaw:view==='side'?.45:view==='liner'?.65:['pedestal','overhead'].includes(view)?-.38:0,
      pitch:view==='pedestal'?-.55:view==='overhead'?.95:view==='liner'?.7:0,down:view==='panel'?.45:0});
    for(let i=0;i<120;i++){s.presentation.frame(1/60,0);s.view.update(1/60);}
    w.setPixelRatio(tier==='high'?1.5:1);
    const eye=w.camera.getWorldPosition(new T.Vector3());await w.groundDetail.settle(eye);w.nearWoodland?.settle(eye);w.groundCover?.settle(eye);
    // A one-pixel readback waits for the queued draw; the page screenshot then
    // stays within its time limit with software rendering.
    s.view.draw();const gl=w.renderer.getContext();gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
    const ray=new T.Raycaster(),probes=[];
    const picks=view==='captain'?[[505,250],[600,490],[480,448],[1090,363],[290,720],[548,795],[905,485],[700,800],[340,570]]:
      ['pedestal','overhead','liner'].includes(view)?[280,560,840,1120].flatMap(x=>[250,450,650].map(y=>[x,y])):[];
    for(const [x,y] of picks) {
     ray.setFromCamera(new T.Vector2(x/720-1,1-y/450),w.camera);
     const hit=ray.intersectObjects(c.root.children,true).find(h=>{for(let n=h.object;n&&n!==c.root;n=n.parent)if(!n.visible)return false;return h.object.material.isMeshStandardMaterial&&!h.object.material.transparent;});
     if(hit)probes.push({screen:[x,y],name:hit.object.name,material:hit.object.material.name,finish:hit.object.material.userData.cockpitFinish,point:c.root.worldToLocal(hit.point).toArray()});
    }
    let finishBytes=0,invalid=0,paddingInside=0,paddingOutside=0,screenFinishes=0,consoleFinish=null,crossingFaces=0;
    c.root.traverse(mesh=>{
     if(!mesh.isMesh)return;
     if(mesh.material.name==='Material.424')consoleFinish=mesh.material.userData.cockpitFinish;
     const attr=mesh.geometry.getAttribute('deckFinish');if(!attr)return;
     finishBytes+=attr.array.byteLength;
     if(mesh.material.isMeshBasicMaterial)screenFinishes++;
     for(let i=0;i<attr.count;i++){
      const values=[attr.getX(i),attr.getY(i),attr.getZ(i)];
      if(values.some(v=>!Number.isFinite(v)||v<0||v>1))invalid++;
      if(mesh.material.userData.cockpitFinish==='padding'){
       if(values[2]>.5)paddingInside++;if(values[2]===0)paddingOutside++;
      }
     }
     // Atlas-slot interpolation must not sweep across unrelated textures, even
     // when just one of a triangle's vertices has a nonzero finish weight.
     const slot=i=>{const u=attr.getX(i),v=attr.getY(i);return u<.5?(v>.5?'panel':v>.25?'padding':u<.25?'rubber':'frame'):u<.75?'pedestal':v>.375?'overhead':'headliner';};
     const index=mesh.geometry.index;
     if(index)for(let i=0;i<index.count;i+=3){const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
      if((slot(a)!==slot(b)||slot(a)!==slot(c))&&Math.max(attr.getZ(a),attr.getZ(b),attr.getZ(c))>0)crossingFaces++;
     }
    });
    // the baked shade: full light on the open panel, less right beside a knob and under the glareshield's lip; the numbers in the model's own windows; the lettering lit at night
    const relief=w.cabinEnvironment.relief,at=(x,y)=>{const d=new Uint8Array(4);w.renderer.readRenderTargetPixels(relief,Math.round((x+1.06)/2.12*2045)+1,384+Math.round((y+.655)/.6625*637)+1,1,1,d);return d[0]/255;};
    const near=[];for(let a=0;a<8;a++)near.push(at(-.216+Math.cos(a*Math.PI/4)*.0145,-.153+Math.sin(a*Math.PI/4)*.0145));
    const shade={open:at(-.29,-.262),knob:Math.min(...near),lip:at(-.29,-.228),windows:c.root.getObjectByName('Live flight instruments').children.find(o=>o.name==='MCP windows').geometry.attributes.position.count/4,seals:!!c.root.getObjectByName('Seals'),screws:c.root.getObjectByName('Frame screws').count,letters:c.lettering.length,glow:c.lettering[0].emissiveIntensity};
    return {shade,finishes:c.authoredModel.userData.surfaceDetail,finishBytes,invalid,paddingInside,paddingOutside,screenFinishes,consoleFinish,crossingFaces,
     eye:c.eyeLocal.toArray(),probes,assets:w.assetErrors};
   },{tier,view});
   assert.deepEqual(result.assets,[]);assert.deepEqual(result.finishes.errors,[]);
   if(!process.env.REVIEW_ROOT){
    assert.equal(result.finishes.wearSize,tier==='high'?2048:1024);
    for(const region of ['pedestal','overhead','headliner'])assert.ok(result.finishes.regions[region]>100,`${region} has fitted finish coordinates`);
    const q=result.shade;assert.ok(q.open>.9&&q.knob<q.open-.15&&q.lip<q.open-.1,`Parts shade the panel about them: ${JSON.stringify(q)}`);
    assert.ok(q.windows===6&&q.seals&&q.screws>60&&q.letters>0,`Six number windows, seals and screws: ${JSON.stringify(q)}`);
    assert.equal(q.glow>0,['night','storm'].includes(view),`Lettering is lit from behind when it is dark, not by day: ${view} ${q.glow}`);
    assert.equal(result.invalid,0,'All part UVs and weights are finite and bounded');
    assert.equal(result.crossingFaces,0,'No active face interpolates across separate atlas slots');
    assert.equal(result.consoleFinish,'trim','Both visible side consoles receive their verified liner finish');
    assert.equal(result.screenFinishes,0,'Live displays never receive a wear finish');
    assert.ok(result.paddingInside>0&&result.paddingOutside>0,'Shared fittings outside the glareshield keep their source finish');
   }
   await page.screenshot({path:`test/output/${label}-${tier}-${view}.png`});report.results.push({tier,view,...result});
  }
  assert.deepEqual(errors,[]);await page.close();
 }
 await fs.writeFile(`test/output/${label}.json`,JSON.stringify(report,null,2)+'\n');
 console.log('Both cockpit material tiers rendered without asset or shader errors.');
} finally {await browser.close();server.close();}
