// Authored 737 flight deck, with the simulator's live instruments and controls.
// Coordinates below are measured on the source model, then converted by prepare-cockpit.mjs.
import * as THREE from 'three';
import { displayMaterial, MCP_WINDOWS } from './instruments.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { applyCockpitSurfaces } from './surfaces.js';
import { headlinerData } from './headliner.js';
import { Windshield, windowSeals } from './glazing.js';
import { loadForwardLabels, filterForwardLabels, replaceForwardLetters } from './labels.js';

const point=(x,y,z)=>new THREE.Vector3(-1.7*x,.14+1.7*(y-2.22),-1.7*(z-.9));

// The panels' light lettering is lit from behind at night: its own materials, whose glow the cockpit sets.
function litLettering(model){
  const lit=new Map();
  model.traverse(mesh=>{
    if(!mesh.isMesh||!/Text/.test(mesh.name)||mesh.material.color.r<.5)return;
    if(!lit.has(mesh.material)){const from=mesh.material,m=from.clone();m.onBeforeCompile=from.onBeforeCompile;m.customProgramCacheKey=from.customProgramCacheKey;m.emissive.setRGB(1,.80,.55);m.emissiveIntensity=0;lit.set(from,m);}
    mesh.material=lit.get(mesh.material);
  });
  return [...lit.values()];
}

export async function loadFlightDeck(cockpit) {
  let model;
  try {
    ({scene:model}=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
      .loadAsync(new URL(`../../assets/models/737-cockpit${cockpit.lowDetail?'-low':''}.glb`,import.meta.url).href));
  } catch(error) {
    cockpit.modelError=String(error);
    console.warn('Authored cockpit unavailable; using the fallback flight deck.',error);
    return;
  }
  const c=cockpit, root=c.root;
  // Add the fitted roof before assigning finishes so its grain and seams share
  // the same source-space coordinates and load/fallback path as the cabin liner.
  const {positions:roofPositions,indices:roofIndices}=headlinerData();
  const roofGeometry=new THREE.BufferGeometry();roofGeometry.setAttribute('position',new THREE.Float32BufferAttribute(roofPositions,3));roofGeometry.setIndex(roofIndices);roofGeometry.computeVertexNormals();
  const roofMaterial=new THREE.MeshStandardMaterial({color:0x626763,roughness:.96,side:THREE.DoubleSide});roofMaterial.name='FlightDeckHeadliner';
  const roof=new THREE.Mesh(roofGeometry,roofMaterial);roof.name='Flight deck headliner';model.add(roof);
  const labels=c.lowDetail||c.atlas?await loadForwardLabels(model,new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)):null;
  if(labels&&!c.lowDetail)replaceForwardLetters(model,labels);
  await applyCockpitSurfaces(model,{lowDetail:c.lowDetail,grain:c.fine});
  filterForwardLabels(labels);
  c.lettering=litLettering(model);
  // Keep the procedural deck only as a load-failure fallback. It is replaced as one unit,
  // rather than leaving another shell, another panel or overlapping seats underneath.
  const keep=new Set([c.camRig,c.dome,c.flood]);
  for(const child of root.children)if(!keep.has(child))child.visible=false;
  model.name='Authored Boeing 737-800 flight deck';
  // The flight deck's shadow map is redrawn every frame. Modeled lettering lies flush on the
  // panels and parts under 3 cm cast shadows below one shadow texel, yet they are half of
  // the deck's triangles: they receive shadows but do not cast them.
  model.updateMatrixWorld(true);
  const scale=new THREE.Vector3();
  model.traverse(o=>{
    if(!o.isMesh)return;
    o.material.side=THREE.DoubleSide;
    if(!o.geometry.boundingSphere)o.geometry.computeBoundingSphere();
    o.getWorldScale(scale);
    const radius=o.geometry.boundingSphere.radius*Math.max(scale.x,scale.y,scale.z);
    o.userData.castsShadow=!/^Text/.test(o.name)&&radius>=.03;
    o.castShadow=o.userData.castsShadow;o.receiveShadow=true;
  });
  root.add(model);c.authoredModel=model;
  // Fit the eye to the original cabin, measured in source coordinates. The old
  // eye was above the useful glazing, which led to stretching the entire shell.
  c.eyeLocal.copy(point(.24,2.155,.95));
  const live=new THREE.Group();live.name='Live flight instruments';root.add(live);
  const screen=(tex,x,y,z,size=.102)=>{
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(size*1.7,size*1.7),displayMaterial(tex));
    mesh.position.copy(point(x,y,z));live.add(mesh);return mesh;
  };
  const pfd=c.pfdScreen=screen(c.pfd.tex,.3223,1.8788,1.4555);
  c.ndScreen=screen(c.nd.tex,.19825,1.8782,1.4555);
  screen(c.upper.tex,.0063,1.8783,1.4555);
  screen(c.nd.tex,-.1549,1.8782,1.4555);
  screen(c.pfd.tex,-.2800,1.8782,1.4555);
  const lower=screen(c.lower.tex,.008,1.792,1.404,.096);lower.rotation.x=-Math.atan(1/.484);
  screen(c.standby.tex[0],.103,1.9047,1.453,.0385);
  screen(c.standby.tex[1],.103,1.854,1.453,.039);
  // Selected MCP values occupy the real model's display windows. Crop the live texture
  // instead of painting a second control panel over the authored switches and lettering.
  // (measured on the model from in front, in cabin metres: under COURSE, IAS/MACH, HEADING, ALTITUDE, VERT SPEED, COURSE)
  const numbers=new THREE.MeshBasicMaterial({map:c.mcpTex.userData.windows,toneMapped:false});
  const windows=new THREE.Mesh(mergeGeometries(MCP_WINDOWS.map(([,left,right],k)=>{
    const geo=new THREE.PlaneGeometry(right-left,.0150).translate((left+right)/2,-.1273,-.8972),uv=geo.attributes.uv;
    for(let i=0;i<uv.count;i++)uv.setXY(i,(k*170+uv.getX(i)*170)/1024,uv.getY(i));
    return geo;
  })),numbers);windows.name='MCP windows';windows.userData.panes=MCP_WINDOWS.length;live.add(windows);
  // Animate the authored quadrant itself, including the separate reverse handles.
  const bindControl=name=>{
    let source;model.traverse(o=>{if(o.userData.flightControl===name)source=o;});
    if(!source)throw new Error(`Missing ${name} in cockpit asset.`);
    const motion=new THREE.Group();motion.name=name;
    motion.position.fromArray(source.userData.controlOrigin);root.add(motion);
    source.position.sub(motion.position);source.removeFromParent();motion.add(source);return motion;
  };
  c.throttles=['left','right'].map(side=>{
    const piv=bindControl('throttle-'+side),rev=bindControl('reverse-'+side);
    rev.position.sub(piv.position);piv.add(rev);return {piv,rev};
  });
  c.sbLever=bindControl('speedbrake');c.flapLever=bindControl('flaps');
  c.flapLever.userData.rotaryGate=true;
  c.trimWheels=['left','right'].map(side=>bindControl('trim-'+side));
  c.gearLever.parent.remove(c.gearLever);live.add(c.gearLever);
  c.gearLever.position.copy(point(-.081,1.844,1.435));c.gearLever.scale.setScalar(.7);c.gearLever.visible=true;
  c.gearLights.forEach((l,i)=>{live.add(l);l.position.copy(point(-.078+(i===1?.012:i===2?-.012:0),1.93-(i===0?0:.016),1.435));});
  live.add(c.flapGauge);c.flapGauge.position.copy(point(-.088,1.99,1.435));c.flapGauge.scale.setScalar(.65);c.flapGauge.visible=true;
  c.wipers.forEach(w=>{w.visible=false;});
  c.windshield=new Windshield(root,{lowDetail:c.lowDetail});
  live.add(windowSeals(model,c.eyeLocal));
  // Separate the modeled columns and wheels for pitch and roll, with pilot-eye clearance.
  const yokeDrop=.16;
  c.yokes=[];
  for(const name of ['captain-yoke','officer-yoke']){
    let source,column;
    const captain=name==='captain-yoke';
    model.traverse(o=>{
      if(o.userData.controlPivot && (o.userData.controlPivot[0]<0)===captain)source=o;
      if(o.userData.columnPivot && (o.userData.columnPivot[0]<0)===captain)column=o;
    });
    if(!source||!column)throw new Error(`Missing ${name} assembly in cockpit asset.`);
    const pivot=new THREE.Vector3().fromArray(source.userData.controlPivot);
    const col=new THREE.Group(),hub=new THREE.Group();root.add(col);col.add(hub);
    // Pitch turns the column at its floor attachment; roll turns only the wheel.
    // Shorten the post with the lowered wheel so neither blocks the flight display.
    const base=new THREE.Vector3().fromArray(column.userData.columnPivot);
    col.position.copy(base);hub.position.copy(pivot).sub(base);hub.position.y-=yokeDrop;
    source.position.sub(pivot);source.removeFromParent();hub.add(source);
    const post=new THREE.Group();post.scale.y=(.758-yokeDrop)/.758;col.add(post);
    column.position.sub(base);column.removeFromParent();post.add(column);
    c.yokes.push({col,hub});
  }
  // EFIS range/mode detents remain readable and move with their selected settings.
  for(const knobs of Object.values(c.efisKnobs))for(const knob of knobs){root.add(knob);knob.visible=true;}
  for(const [i,side] of [1,-1].entries()){
    c.efisKnobs.mode[i].position.copy(point(side*.20,2.042,1.43));
    c.efisKnobs.range[i].position.copy(point(side*.24,2.042,1.43));
  }
  const anchor=(name,x,y,z)=>c.anchors[name]=point(x,y,z);
  c.anchors.pfd=pfd.position.clone();c.anchors.nd=c.ndScreen.position.clone();
  anchor('upper',.0063,1.8783,1.4555);c.anchors.lower=lower.position.clone();
  anchor('airspeed',.362,1.8788,1.4555);anchor('altimeter',.282,1.8788,1.4555);anchor('attitude',.322,1.89,1.4555);
  anchor('gear',-.081,1.844,1.42);anchor('flapGauge',-.088,1.99,1.435);
  anchor('mcp',.02,2.06,1.43);anchor('windshield',.30,2.17,1.41);
  anchor('yoke',.30,1.98-yokeDrop/1.7,1.25);anchor('rudder',.30,1.50,1.37);
  anchor('throttle',.012,1.85,1.19);anchor('speedbrake',.071,1.84,1.32);
  anchor('flapLever',-.050,1.85,1.31);anchor('trim',.08,1.744,1.244);
  c.modelLoaded=true;
}
