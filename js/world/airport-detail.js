// Static airport fittings. Repeated pieces are instanced to keep the cost small.
import * as THREE from 'three';
import { mergeStill } from './static-batch.js';
import { makeRng } from '../physics/atmosphere.js';
import { TAXI_IN_STAND } from '../taxi-in.js';

export function addAirportDetail(scene, lowDetail) {
  const batches = new Map(), rng = makeRng(941);
  const add = (color, x, y, z, w, h, d, yaw = 0, metallic = false) => {
    const key = `${color}:${metallic}`;
    if (!batches.has(key)) batches.set(key, { color, metallic, transforms: [] });
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x,y,z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),yaw),new THREE.Vector3(w,h,d));
    batches.get(key).transforms.push(m);
  };
  const jetBridge=new THREE.Group();jetBridge.name='Stand 4 jet bridge';
  const paints=new Map();
  const moving=(color,x,y,z,w,h,d,yaw=0,metallic=false)=>{
    if(!paints.has(color))paints.set(color,new THREE.MeshStandardMaterial({color,roughness:metallic?.68:.92,metalness:metallic?.22:0}));
    const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),paints.get(color));
    m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;jetBridge.add(m);
  };
  // Jet bridges, yellow stand guidance and ramp service vehicles.
  for (let i=0;i<5;i++) {
    const x=-320+i*160;
    add(0xa6acaa,x-11,4.8,414,4.2,3.2,34,0,true);
    add(0x485b61,x-13.2,5,414,0.12,1.2,31,0,true);
    add(0x747e7c,x-11,2,401,1.6,4,1.6,0,true);
    // Articulated head reaches the aircraft door; the old bridges stopped in mid-air.
    // Stand 4's is a group of its own: it moves for a departure and an arrival (js/world/taxi-guidance.js).
    const head=i===TAXI_IN_STAND.index?moving:add;
    head(0x929d97,x-6.8,4.6,399,8.5,2.8,3.3,0,true);
    head(0x37443e,x-2.4,4.6,399,.55,2.8,3.5);
    for(let dx=-10;dx<-2.5;dx+=1.8)head(0x576961,x+dx,4.9,397.3,1.4,1.1,.1,0,true);
    add(0x737d75,x-11,.4,401,3.4,.8,2.2);
    add(0xc8a24a,x,0.037,331,0.22,0.01,66);
    add(0xc8a24a,x,0.038,357,16,0.01,0.22);
    // the lead-in line goes on to where the nosewheel stops, and its stop bar
    add(0xc8a24a,x,0.037,378.6,0.22,0.01,29.2);
    add(0xc8a24a,x,0.038,393.2,3.2,0.01,0.3);
    add(0xc8a24a,x-40,0.037,348,0.2,0.01,80);
    add(0xc8a24a,x+40,0.037,348,0.2,0.01,80);
    add(0xdddcd1,x+24,1,383,2.4,1.8,5.8);
    add(0x2d424b,x+24,1.75,381.4,2.15,0.8,1.5,0,true);
    for (const dx of [-1.25,1.25]) for (const dz of [-1.8,1.8]) add(0x202523,x+24+dx,0.45,383+dz,0.3,0.8,0.8);
  }
  // Airport service-road dashes, perimeter posts and fine fence rails.
  for (let x=-1735;x<=1735;x+=16) add(0xc9c7b7,x,0.04,620,6,0.01,0.16);
  for (const z of [-270,650]) {
    const count=lowDetail?100:200;
    for (let i=0;i<=count;i++) add(0x737e76,-1900+i*3800/count,1.2,z,0.07,2.4,0.07,0,true);
    for (const y of [0.8,1.5,2.1]) add(0x68746c,0,y,z,3800,0.025,0.025,0,true);
  }
  // Parking beside the terminal gives it a believable land-side footprint.
  add(0x525756,30,0.025,555,500,0.018,85);
  for (let x=-200;x<260;x+=7) for (const z of [535,565]) {
    add(0xb3b1a3,x,0.04,z,0.13,0.01,5.5);
    if (rng()<0.2) continue;
    const colors=[0xc9cbc7,0x6c7c83,0x303938,0x8a4840];
    add(colors[Math.floor(rng()*colors.length)],x+3,0.8,z,1.8,1.5,4.1);
  }
  // one draw for each finish, the colours per instance
  const geometry=new THREE.BoxGeometry(1,1,1), finishes={ glass:[], metal:[], plain:[] };
  for (const batch of batches.values()) {
    const glass=batch.color===0x354f58||batch.color===0x485b61, color=new THREE.Color(batch.color);
    for (const m of batch.transforms) finishes[glass?'glass':batch.metallic?'metal':'plain'].push([m,color]);
  }
  for (const [finish,list] of Object.entries(finishes)) if (list.length) {
    const material=new THREE.MeshStandardMaterial({roughness:{glass:.22,metal:.68,plain:.92}[finish],metalness:{glass:.48,metal:.22,plain:0}[finish]});
    const mesh=new THREE.InstancedMesh(geometry,material,list.length); mesh.name='Airport fittings, '+finish;
    list.forEach(([m,color],i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,color);});
    mesh.castShadow=true; mesh.receiveShadow=true; scene.add(mesh);
  }
  mergeStill(jetBridge,[...jetBridge.children],'Stand 4 jet bridge parts');
  scene.add(jetBridge);
  return { jetBridge };
}

export function addWater(scene) {
  const water = new THREE.MeshStandardMaterial({ color:0x243f40,roughness:0.23,metalness:0.15 });
  const bank = new THREE.MeshStandardMaterial({ color:0x636751,roughness:1 });
  const strip = (width, y, mat) => {
    const vertices=[], indices=[];
    for (let i=0;i<=240;i++) {
      const z=-14000+i*115, x=6500+Math.sin(z/1800)*450+Math.sin(z/570)*95;
      const w=width*(1+0.2*Math.sin(z/1300));
      vertices.push(x-w,y,z,x+w,y,z);
      if(i<240){const a=i*2;indices.push(a,a+2,a+1,a+1,a+2,a+3);}
    }
    const geo=new THREE.BufferGeometry(); geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));geo.setIndex(indices);geo.computeVertexNormals();
    const mesh=new THREE.Mesh(geo,mat);scene.add(mesh);
  };
  strip(58,0.002,bank);strip(48,0.009,water);
  const shape=new THREE.Shape();
  for(let i=0;i<=100;i++){
    const a=i/100*Math.PI*2,r=1100+Math.sin(a*3)*180+Math.cos(a*7)*55;
    const x=Math.cos(a)*r,y=Math.sin(a)*r*0.7;
    if(!i)shape.moveTo(x,y);else shape.lineTo(x,y);
  }
  const lake=new THREE.Mesh(new THREE.ShapeGeometry(shape),water);
  lake.rotation.x=-Math.PI/2;lake.position.set(-8000,0.009,-5500);scene.add(lake);
}
