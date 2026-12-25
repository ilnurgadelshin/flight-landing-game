import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeStill } from './static-batch.js';
import { floodlit } from './floodlight.js';
import { airframe, airlinerPaint } from './airliner-paint.js';

export async function loadParkedAircraft(world) {
  const loader=new GLTFLoader();
  const TYPES=['B737','A320'],paints=new Map(),models=await Promise.all(TYPES.map(name=>loader.loadAsync(new URL(`../../assets/models/${name}.glb`,import.meta.url).href)));
  models.forEach(({scene},i)=>{
    scene.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(scene),size=bounds.getSize(new THREE.Vector3());
    // These air-traffic models use different source units. Fit the actual airframe length.
    const scale=(i===0?39.5:37.6)/Math.max(size.x,size.z);
    const centered=new THREE.Group();centered.add(scene);scene.scale.multiplyScalar(scale);
    const b=new THREE.Box3().setFromObject(scene),c=b.getCenter(new THREE.Vector3());
    scene.position.sub(new THREE.Vector3(c.x,b.min.y,c.z));scene.position.y+=1.35;
    if(size.x>size.z)centered.rotation.y=Math.PI/2;
    centered.updateMatrixWorld(true);let mesh=null;centered.traverse(o=>{mesh??=o.isMesh?o:null;});
    models[i]=airframe(TYPES[i],mesh);mesh.geometry.dispose();mesh.material.map?.dispose();mesh.material.dispose();
  });
  const tyre=new THREE.MeshStandardMaterial({color:0x15191a,roughness:.9});
  const strut=new THREE.MeshStandardMaterial({color:0xb4babb,metalness:.35,roughness:.5});
  const bright=new THREE.MeshStandardMaterial({color:0xd5dadb,metalness:.75,roughness:.28}),skin=new THREE.MeshStandardMaterial({color:0xdfe3e4,roughness:.5});
  for(const m of [tyre,strut,bright,skin])floodlit(m);
  // An airliner on its wheels, the nose along -z. The air-traffic models omit the undercarriage:
  // add tyres/struts at real ground contact.
  // (one mesh of struts and one of tyres, shared by all of them)
  const wheels=new THREE.Group();{
    const part=(g,m,x,y,z,rx=0,rz=0)=>{const o=new THREE.Mesh(g,m);o.position.set(x,y,z);o.rotation.set(rx,0,rz);wheels.add(o);};
    for(const [x,z,r] of [[-2.86,2,.54],[2.86,2,.54],[0,-13,.36]]){
      const main=x!==0,side=Math.sign(x);
      // the leg: its cylinder, the bright piston in it, the scissor links behind, a brace, and the axle
      part(new THREE.CylinderGeometry(main?.17:.12,main?.17:.12,1.2,10),strut,x,1.75,z);part(new THREE.CylinderGeometry(main?.10:.075,main?.10:.075,1.1,10),bright,x,.95,z);
      part(new THREE.BoxGeometry(.09,.55,.07),strut,x,.98,z+.2,.55);part(new THREE.BoxGeometry(.09,.5,.07),strut,x,.72,z+.2,-.55);
      if(main)part(new THREE.CylinderGeometry(.06,.06,1.7,8),strut,x-side*.62,1.75,z,0,side*-.85);else part(new THREE.CylinderGeometry(.05,.05,1.5,8),strut,0,1.6,z+.55,-.8);
      part(new THREE.CylinderGeometry(.07,.07,main?1.1:.7,8),strut,x,r,z,0,Math.PI/2);
      for(const s of [-1,1]){const at=x+s*(main?.43:.2);part(new THREE.CylinderGeometry(r,r,main?.38:.2,20),tyre,at,r,z,0,Math.PI/2);part(new THREE.CylinderGeometry(r*.52,r*.52,main?.40:.22,14),bright,at,r,z,0,Math.PI/2);part(new THREE.CylinderGeometry(r*.2,r*.2,main?.44:.26,8),tyre,at,r,z,0,Math.PI/2);}
      // doors: one on the outside of each main leg, a pair before the nose gear
      if(main)part(new THREE.BoxGeometry(.05,1.15,.95),skin,x+side*.36,1.72,z,0,side*.06);else for(const s of [-1,1])part(new THREE.BoxGeometry(.04,.72,1.5),skin,s*.42,1.62,z-.75,0,s*.12);
    }
    mergeStill(wheels,[...wheels.children],'Wheels');
  }
  const build=airline=>{
    const type=airline==='falcon'||airline==='heron'?1:0;
    if(!paints.has(airline))paints.set(airline,airlinerPaint(TYPES[type],airline));
    const plane=new THREE.Group(),gear=wheels.clone(true),hull=new THREE.Mesh(models[type],paints.get(airline));hull.name='Airframe';hull.castShadow=hull.receiveShadow=true;
    gear.name='Undercarriage';plane.add(hull,gear);plane.userData.gear=gear;
    return plane;
  };
  for(let i=0;i<5;i++){
    const stand=build(['westhaven','falcon','osprey','heron','merlin'][i]);stand.name='Parked airliner';
    stand.position.set(-320+i*160,0,380);stand.rotation.y=Math.PI;
    stand.visible=!world.standTaken(i);
    world.parkedAircraft.add(stand);
  }
  // one in the open hangar, its nose to the doors
  const repaired=build('westhaven');repaired.name='Airliner in the hangar';repaired.position.set(810,.1,296);world.scene.add(repaired);world.hangarAircraft=repaired;
  world.traffic.use((type,id)=>build(id));   // the ones that move (js/traffic.js)
  if(world.sun.castShadow)world.sun.shadow.needsUpdate=true;
}
