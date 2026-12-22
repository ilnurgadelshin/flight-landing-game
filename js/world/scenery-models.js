import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeStill } from './static-batch.js';

export async function loadParkedAircraft(world) {
  const loader=new GLTFLoader();
  const models=await Promise.all(['B737','A320'].map(name=>loader.loadAsync(new URL(`../../assets/models/${name}.glb`,import.meta.url).href)));
  models.forEach(({scene},i)=>{
    scene.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(scene),size=bounds.getSize(new THREE.Vector3());
    // These air-traffic models use different source units. Fit the actual airframe length.
    const scale=(i===0?39.5:37.6)/Math.max(size.x,size.z);
    const centered=new THREE.Group();centered.add(scene);scene.scale.multiplyScalar(scale);
    const b=new THREE.Box3().setFromObject(scene),c=b.getCenter(new THREE.Vector3());
    scene.position.sub(new THREE.Vector3(c.x,b.min.y,c.z));scene.position.y+=1.35;
    if(size.x>size.z)centered.rotation.y=Math.PI/2;
    centered.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.material.roughness=.48;o.material.metalness=.12;}});
    models[i]=centered;
  });
  const tyre=new THREE.MeshStandardMaterial({color:0x15191a,roughness:.9});
  const strut=new THREE.MeshStandardMaterial({color:0x929d9f,metalness:.7,roughness:.36});
  // An airliner on its wheels, the nose along -z. The air-traffic models omit the undercarriage:
  // add tyres/struts at real ground contact.
  // (one mesh of struts and one of tyres, shared by all of them)
  const wheels=new THREE.Group();{
    for(const [x,z] of [[-3.5,2],[3.5,2],[0,-13]]){
      const leg=new THREE.Mesh(new THREE.CylinderGeometry(.10,.10,1.4,6),strut);leg.position.set(x,1.1,z);wheels.add(leg);
      for(const dx of [-.22,.22]){const wheel=new THREE.Mesh(new THREE.CylinderGeometry(.44,.44,.28,12),tyre);wheel.rotation.z=Math.PI/2;wheel.position.set(x+dx,.44,z);wheels.add(wheel);}
    }
    mergeStill(wheels,[...wheels.children],'Wheels');
  }
  const build=type=>{
    const plane=new THREE.Group(),gear=wheels.clone(true);gear.name='Undercarriage';plane.add(models[type].clone(true),gear);plane.userData.gear=gear;
    return plane;
  };
  for(let i=0;i<5;i++){
    const stand=build(i%2);stand.name='Parked airliner';
    stand.position.set(-320+i*160,0,380);stand.rotation.y=Math.PI;
    stand.visible=!world.standTaken(i);
    world.parkedAircraft.add(stand);
  }
  world.traffic.use(type=>build(type==='A320'?1:0));   // the ones that move (js/traffic.js)
  if(world.sun.castShadow)world.sun.shadow.needsUpdate=true;
}
