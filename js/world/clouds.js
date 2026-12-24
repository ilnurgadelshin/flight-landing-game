// Bounded, ray-marched cumulus volumes for the desktop tier. The low tier keeps
// the sprite clouds. Density is sampled in 3D, so these hold their shape as the
// aircraft moves past or above them; the dark bases come from self-shadowing.
import * as THREE from 'three';
import { makeRng } from '../physics/atmosphere.js';
import { SKY_GLSL } from './sky.js';
import {CUMULUS_SIZE,CUMULUS_VARIANTS,CUMULUS_GRID,CUMULUS_DIMENSIONS,CUMULUS_BYTES,CUMULUS_BLOCK,CUMULUS_BLOCKS,cumulusSpace} from './cumulus-layout.js';

const vertexShader = /* glsl */`
  varying vec3 vLocal;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vLocal = position;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <logdepthbuf_vertex>
  }
`;
const fragmentShader = /* glsl */`
  varying vec3 vLocal;
  uniform vec3 uEye;
  uniform vec3 uScale;
  uniform mat3 uRotation;
  uniform vec3 uSun;
  uniform vec3 uLit;
  uniform vec3 uShade;
  uniform float uSeed;
  uniform float uFog;
  uniform float uThin;       // 1: a cumulus; less: a veil one sees through
  uniform highp sampler3D uDensity;
  uniform highp sampler3D uSpace;
  uniform float uVariant;
  ${SKY_GLSL}
  #include <logdepthbuf_pars_fragment>
  float hash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.17, 0.31, 0.47)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise3(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
  }
  float density(vec3 p) {
    #ifdef CACHED_DENSITY
      if(any(lessThan(p,vec3(-.5)))||any(greaterThan(p,vec3(.5))))return 0.0;
      vec3 uv=((p+.5)*${CUMULUS_SIZE-1}.0+.5)/${CUMULUS_SIZE}.0;
      uv=(uv+vec3(mod(uVariant,2.0),0.0,floor(uVariant/2.0)))/vec3(${CUMULUS_GRID.map(n=>n+'.0').join(',')});
      return texture(uDensity,uv).r*5.0;
    #else
    if (p.y < -0.32) return 0.0;
    p.xz += vec2(noise3(p*4.0+uSeed),noise3(p*4.0-uSeed))*.09-.045;
    float shape = max(1.0-length((p-vec3(-0.13,-0.06,0.0))*vec3(3.1,3.0,3.3)),
                  max(1.0-length((p-vec3(0.16,-0.01,0.03))*vec3(3.9,3.0,3.6)),
                      1.0-length((p-vec3(-0.04,0.14,-0.04))*vec3(4.4,3.5,4.0))));
    shape=max(shape,1.0-length((p-vec3(.18,.19,-.02))*vec3(5.8,5.2,5.8)));
    // the erosion only takes density away, so outside the three lobes there is nothing to add up
    if (shape <= 0.035) return 0.0;
    vec3 n = p * 10.0 + uSeed;
    float erosion = noise3(n)*0.17 + noise3(n*2.07)*0.095 + noise3(n*4.11)*0.045;
    return max(0.0, shape - erosion) * smoothstep(-0.32,-0.22,p.y) * 5.0;
    #endif
  }
  void main() {
    #include <logdepthbuf_fragment>
    vec3 rd = normalize(vLocal-uEye);
    vec3 inv = 1.0 / (rd + vec3(0.000001));
    // The baked variants share tight, empty-bordered bounds.
    vec3 a = (vec3(-0.49,-0.32,-0.49)-uEye)*inv, b = (vec3(0.49,0.49,0.49)-uEye)*inv;
    vec3 lo = min(a,b), hi = max(a,b);
    float enter = max(max(lo.x,lo.y),lo.z), leave = min(min(hi.x,hi.y),hi.z);
    enter = max(enter,0.0);
    if (leave <= enter) discard;
    // Fixed midpoints avoid screen-locked speckling as the cloud moves. Keep
    // the bounded 36-step integration without a temporal history buffer.
    float stepSize = (leave-enter)/36.0;
    float trans = 1.0; vec3 light = vec3(0.0);
    vec3 sunRay=normalize(uSun/uScale);
    float forward=pow(max(0.0,dot(normalize(rd*uScale),uSun)),6.0);
    float checked = -1.0; bool dense = false;
    for (int i=0;i<36;i++) {
      vec3 p = uEye + rd*(enter + (float(i)+.5)*stepSize);
      #ifdef CACHED_DENSITY
        // Out of the cloud, look how far the emptiness reaches and go on at the first sample past it.
        if (!dense && float(i) > checked) {
          vec3 block = clamp(floor((p+.5)*${(CUMULUS_SIZE-1)/CUMULUS_BLOCK}),0.0,${CUMULUS_BLOCKS-1}.0);
          float away = floor(texelFetch(uSpace,ivec3(block+vec3(mod(uVariant,2.0),0.0,floor(uVariant/2.0))*${CUMULUS_BLOCKS}.0),0).r*255.0+.5), room = max(away-1.0,0.0);
          vec3 out3 = ((block+mix(vec3(-room),vec3(1.0+room),step(0.0,rd)))*${CUMULUS_BLOCK/(CUMULUS_SIZE-1)}-.5-uEye)*inv;
          checked = ceil((min(min(out3.x,out3.y),out3.z)-enter)/stepSize-.5)-1.0;
          if (away > 0.0) { i = max(i,int(checked)); continue; }
        }
      #endif
      float d = density(p);
      dense = d > 0.005;
      if (d > 0.005) {
        // Transform the sun into the non-uniformly scaled volume's frame.
        // A closer first tap picks up shade between the smaller billows. Keep
        // the existing three shadow samples and a soft scattered-light floor.
        float shadow = density(p+sunRay*.035)*.28 + density(p+sunRay*.10)*.42 + density(p+sunRay*.22)*.30;
        float sun = exp(-shadow*3.8);
        float alpha = 1.0-exp(-d*stepSize*30.0*uThin);       // (softer edges: a thin rim is seen through)
        vec3 col = mix(uShade, uLit*(.95+.25*forward), sun);
        col *= mix(.60,1.0,smoothstep(-.30,.16,p.y));       // the flat base in its own shade
        light += trans*alpha*col; trans *= 1.0-alpha;
        if (trans < 0.025) break;
      }
    }
    float alpha = 1.0-trans;
    if (alpha < 0.01) discard;
    vec3 worldRay = normalize(uRotation*(rd*uScale));
    float distanceM = length((rd*enter)*uScale);
    float fog = 1.0-exp(-uFog*uFog*distanceM*distanceM);
    vec3 color=mix(light/alpha,hazeColor(worldRay),fog);
    gl_FragColor = vec4(cloudCover(color,worldRay,distanceM),alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class Cumulus {
  constructor(scene, atmosphere) {
    this.group = new THREE.Group(); scene.add(this.group);
    this.material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, defines: { WORLD_GRADE: 1 }, side: THREE.BackSide, transparent: true, depthWrite: false,
      uniforms: { ...atmosphere.uniforms, uEye: { value: new THREE.Vector3() }, uScale: { value: new THREE.Vector3() },
        uRotation: {value:new THREE.Matrix3()},
        uSun: { value: new THREE.Vector3() }, uLit: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uSeed: { value: 0 }, uFog: { value: 0 },uThin:{value:1},uDensity:{value:null},uSpace:{value:null},uVariant:{value:0} },
    });
    this.ready=this.loadDensity();
    const rng = makeRng(481), geo = new THREE.BoxGeometry(1,1,1);
    for (let i=0;i<26;i++) {
      const mesh = new THREE.Mesh(geo, this.material);
      const width = 1400 + rng()*1900;
      mesh.scale.set(width, 1250+rng()*1050, width*(0.65+rng()*0.4));
      mesh.position.set(-15000+rng()*65000, 2000+rng()*350, (rng()-0.5)*35000);
      mesh.userData.x = mesh.position.x; mesh.userData.seed = rng()*100;
      mesh.userData.height = rng()*200;
      mesh.rotation.y=rng()*Math.PI*2;
      mesh.userData.rotation=new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationY(mesh.rotation.y));
      // A few nearby fair-weather towers give the final approach a readable depth scale.
      if (i < 6) {
        mesh.position.set([-5000,-13000,3000,-8000,16000,25000][i], 2000, [-5500,3000,4500,9000,-4000,7000][i]);
        mesh.scale.set(3800+i*170, 2200+(i%3)*330, 3000);
        mesh.userData.x = mesh.position.x;
      }
      mesh.onBeforeRender = (renderer, world, camera) => {
        const u = this.material.uniforms;
        camera.getWorldPosition(u.uEye.value); mesh.worldToLocal(u.uEye.value);
        u.uScale.value.copy(mesh.scale); u.uSeed.value = mesh.userData.seed;
        u.uVariant.value=i%CUMULUS_VARIANTS;u.uThin.value=1;
        u.uRotation.value.copy(mesh.userData.rotation);
        u.uSun.value.copy(this.sunDirection).applyAxisAngle(new THREE.Vector3(0,1,0),-mesh.rotation.y);
        this.material.uniformsNeedUpdate = true;
      };
      this.group.add(mesh);
    }
  }
  /** One more, where it is told to be, and it stays there: long, flat, its thicker side to the mountain (js/alps/banks.js). */
  hang({ x, y, z, w, h, d, seed, turn = 0, thin = 1 }) {
    const mesh = new THREE.Mesh(this.group.children[0].geometry, this.material); mesh.scale.set(w, h, d); mesh.position.set(x, y, z);
    mesh.userData = { x, seed, still: true, height: 0, rotation: new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationY(turn)) }; mesh.rotation.y = turn; const variant = Math.floor(seed) % CUMULUS_VARIANTS;
    mesh.onBeforeRender = (renderer, world, camera) => { const u = this.material.uniforms; camera.getWorldPosition(u.uEye.value); mesh.worldToLocal(u.uEye.value); u.uScale.value.copy(mesh.scale); u.uSeed.value = seed; u.uVariant.value = variant; u.uRotation.value.copy(mesh.userData.rotation); u.uThin.value = thin; u.uSun.value.copy(this.sunDirection).applyAxisAngle(mesh.up, -turn); this.material.uniformsNeedUpdate = true; };
    this.group.add(mesh); return mesh;
  }
  async loadDensity(){
    try{
      const response=await fetch(new URL('../../assets/weather/cumulus-density.bin.gz',import.meta.url));
      if(!response.ok)throw new Error(`Cloud volume: HTTP ${response.status}`);
      let data=new Uint8Array(await response.arrayBuffer());
      // Explicit gzip keeps the static-host transfer small. Also accept a body
      // already decoded by a host supplying Content-Encoding: gzip.
      if(data[0]===0x1f&&data[1]===0x8b){
        const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
        data=new Uint8Array(await new Response(stream).arrayBuffer());
      }
      if(data.length!==CUMULUS_BYTES)throw new Error('Invalid cloud density dimensions');
      if(this.disposed)return;
      const texture=new THREE.Data3DTexture(data,...CUMULUS_DIMENSIONS);
      texture.format=THREE.RedFormat;texture.type=THREE.UnsignedByteType;
      texture.minFilter=texture.magFilter=THREE.LinearFilter;texture.unpackAlignment=1;texture.needsUpdate=true;
      const space=new THREE.Data3DTexture(cumulusSpace(data),...CUMULUS_GRID.map(n=>n*CUMULUS_BLOCKS));
      space.format=THREE.RedFormat;space.type=THREE.UnsignedByteType;space.minFilter=space.magFilter=THREE.NearestFilter;space.unpackAlignment=1;space.needsUpdate=true;
      this.material.uniforms.uDensity.value=texture;this.material.uniforms.uSpace.value=space;
      this.material.defines.CACHED_DENSITY=1;this.material.needsUpdate=true;
    }catch(error){this.loadError=String(error);} // Analytic cloud shader remains a usable fallback.
  }
  dispose(){
    this.disposed=true;this.group.removeFromParent();
    this.group.children[0]?.geometry.dispose();
    this.material.uniforms.uDensity.value?.dispose();this.material.uniforms.uSpace.value?.dispose();this.material.dispose();
  }
  configure(scenario, night, lightDir, color) {
    this.group.visible = scenario.id === 'clear';
    const u = this.material.uniforms;
    this.sunDirection=lightDir.clone().normalize();
    u.uLit.value.copy(color).multiplyScalar(night ? 0.11 : 2.1);
    u.uShade.value.set(night ? 0x151e30 : 0xa5acb2);
    for (const m of this.group.children) if (!m.userData.still) m.position.y = 2000 + m.userData.height;
  }
  update(time, fog) {
    this.material.uniforms.uFog.value = fog;
    if (this.group.visible) for (const m of this.group.children) if (!m.userData.still) m.position.x = m.userData.x + time*2;
  }
}
