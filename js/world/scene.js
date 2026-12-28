// The outside world: renderer, sky, lighting, terrain, airport, runway,
// airfield lights, weather (fog, clouds, rain, lightning).
//
// Lighting is physically based: one atmosphere model (sky.js) gives the sky, the haze, the colour
// of the sunlight and the sky's own light; the sky is captured into an environment map (PMREM) that
// lights and is reflected by every surface, outside and in the cockpit. The sun casts shadows: a
// static map over the airport, and a small map around the flight deck that follows the aircraft
// (window-frame shadows sweeping over the panel). On the 'high' quality tier (desktops) the world
// is drawn into a floating-point buffer with 4× MSAA and goes through a bloom pass (the sun, the
// runway lights at night) before tone mapping; compact low uses a display-space edge filter.
import { mergeStill, CabinShadow } from './static-batch.js';
import * as THREE from 'three';
import { DETAIL_AHEAD } from './ground-detail.js';
import { addTaxiGuidance } from './taxi-guidance.js';
import { addDockingDisplay } from './docking-display.js';
import { addTaxiSigns } from './taxi-signs.js';
import {EdgeFilter} from './edge-filter.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RUNWAY, DEG } from '../config.js';
import { TERRAIN } from '../physics/terrain.js';
import {TAXIWAY_CONNECTORS,HANGAR_APRON} from '../airport-layout.js';
import {applyTaxiwayMarkings} from './airport-ground.js';
import { makeRng } from '../physics/atmosphere.js';
import { makeRunwayTexture, makeBlastPadTexture, makeTaxiwayTexture, makeDetailTexture, makeCloudTexture } from './textures.js';
import { AirfieldLights } from './lights.js';
import { LandingLightPool } from './night-lights.js';
import { Atmosphere, GRADE_GLSL, SKY_GLSL, installHaze, sceneColor } from './sky.js';
import { Cumulus } from './clouds.js';
import { Rain } from './rain.js';
import { buildOvercast } from './overcast.js';
import { addAirportDetail } from './airport-detail.js';
import { addRamp } from './ramp.js';
import { SharpScreen } from './sharp-screen.js';
import { flood, floodlit, floodlitAll } from './floodlight.js';
import { cabin } from './airliner-paint.js';
import { buildAirportArchitecture } from './airport-architecture.js';
import { buildLandscape } from './landscape.js';
import { ALPS } from '../place.js';
const { buildAlps, dressForWinter, snow = { value: 0 } } = ALPS ? await import('../alps/land.js') : {};
import { addRunwayShoulders, runwayGeometry, filterRunwayMaterial } from './runway-surfaces.js';
import { loadParkedAircraft } from './scenery-models.js';
import { TrafficView } from './traffic-view.js';
import { CabinEnvironment } from '../cockpit/lighting.js';
import {cloudDensityAt,CLOUD_FRINGE,CLOUD_EXTINCTION} from './cloud-layer.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const SKY_VERT = /* glsl */`
  varying vec3 vWorldDir;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vWorldDir = position;                 // the dome is centred on the eye
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <logdepthbuf_vertex>
  }
`;
const SKY_FRAG = /* glsl */`
  varying vec3 vWorldDir;
  uniform vec3 uSunDisc;        // radiance of the sun's disc (0: hidden)
  uniform float uSunCos;        // cos of the disc's angular radius
  uniform float uStars;
  uniform float uHorizonFog;    // how quickly the haze band over the horizon thins upwards
  uniform vec3 uGround;         // the ground's radiance below the horizon (used in the environment map)
  uniform float uGroundMix;
  ${SKY_GLSL}
  #include <logdepthbuf_pars_fragment>
  float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
  void main() {
    #include <logdepthbuf_fragment>
    vec3 dir = normalize(vWorldDir);
    float h = dir.y;
    vec3 col = skyScatter(dir) + skyNight(h);
    float c = dot(dir, skySunDir);
    col += uSunDisc * smoothstep(uSunCos, mix(uSunCos, 1.0, 0.3), c);
    if (uStars > 0.0 && h > 0.02) {
      // one star in a few cells of the sky. Each is a round point about two pixels across whatever
      // the lens: through the replay's long lens a whole lit cell was a square many pixels wide.
      vec3 q = dir * 520.0, p = floor(q);
      float s = hash(p);
      if (s > 0.9985) {
        float cellsPerPixel = max(length(fwidth(q)), 0.0001);
        float radius = clamp(cellsPerPixel * 1.1, 0.03, 0.5);
        float point = 1.0 - smoothstep(radius * 0.55, radius, length(fract(q) - 0.5));
        col += vec3(point * uStars * smoothstep(0.02, 0.2, h) * (0.3 + 0.7 * hash(p + 1.0)) * 1.4);
      }
    }
    col = mix(col, skyOvercastColor, skyOvercast) + skyFlash;
    // the haze band over the horizon, and below it the ground seen through the haze
    vec3 haze = hazeColor(dir);
    col = mix(col, haze, exp(-max(h, 0.0) * uHorizonFog));
    if (h < 0.0) col = mix(haze, uGround, smoothstep(0.0, -0.25, h) * uGroundMix);
    // Environment captures describe illumination; only the viewed sky gets cloud-path obscuration.
    if(uGroundMix<.5)col=cloudCover(col,dir,60000.);
    ${ALPS ? 'if(uGroundMix<.5&&mist.x>0.)col=mistOver(col,dir,60000.,.85);' : ''}
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Display-space grade for the world's picture (js/world/sky.js), as a pass over its frame.
const GRADE_SHADER = {
  uniforms: { tDiffuse: { value: null }, uGrade: { value: null } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uGrade; varying vec2 vUv; ${GRADE_GLSL} void main() { vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = vec4(gradeWorld(c.rgb, uGrade), 1.); }       // (opaque: smoothed edges of leaves leave less in the picture before it)`,
};

// Sun positions and air for each time of day. Colours are given as they should look on screen.
export const TOD = {
  // day: an afternoon sun 25° up and square to the runway: hills, woods and buildings have a lit and a shaded
  // side on either approach, the terminal's runway-facing side is in the sun, and it shines in through the
  // flight deck's side windows. Behind the shoulder, where it was, it lit everything alike.
  // sky: how much of the sky's light reaches the ground (all of it would fill every shadow). grade: the finished picture's
  // contrast and colour, the most by day (the more in the Alps, whose photographs are paler); in the dark it would swallow what little is seen.
  // exposure: the camera's, for the outside world (a low sun lights the ground less; the eye
  // adapts). cabin: the flight deck's own exposure (it is drawn separately): darker than the
  // world by day so the windows read as the bright part of the picture, and a little darker at night (the panel stays readable).
  // bloom: the glow's strength (high tier); less at night, when the runway's lights would merge.
  day: { sun: [-0.12, 0.42, -0.90], turbidity: 2.0, rayleigh: 2.5, scale: 0.1, sunIrr: 7.0, sunWhite: 0.2, cockpitEnv: 0.7, fill: 1.2, lights: 0.8, stars: 0, sky: 0.8, grade: [0.28, 1.18], exposure: 1.6, cabin: 0.72, bloom: 0.45 },
  dusk: { sun: [-0.85, 0.12, 0.5], turbidity: 4, rayleigh: 2.5, scale: 0.1, sunIrr: 5.0, sunWhite: 0.2, cockpitEnv: 0.3, fill: 0.5, lights: 2.5, stars: 0.3, grade: [0.06, 1.12], exposure: 1.0, cabin: 0.85, bloom: 0.4 },
  // sunset: 6° up in the west, a little right of the runway: ahead on runway 27, behind on 09
  sunset: { sun: [-0.85, 0.125, -0.51], turbidity: 3, rayleigh: 2.3, scale: 0.1, sunIrr: 5.5, sunWhite: 0.26, cockpitEnv: 0.45, fill: 0.7, lights: 1.3, stars: 0, sky: 2.1, grade: [0.06, 1.16], exposure: 1.3, cabin: 0.8, bloom: 0.5 },
  // morning: the sun 12° up behind an approach to runway 27, mist on the valley's floor (the Alps)
  morning: { sun: [0.80, 0.23, 0.52], turbidity: 4.2, rayleigh: 1.9, scale: 0.13, sunIrr: 6.0, sunWhite: 0.42, cockpitEnv: 0.55, fill: 0.9, lights: 1.7, stars: 0, sky: 1.45, grade: [0.24, 1.20], exposure: 1.42, cabin: 0.76, bloom: 0.5 },
  night: { sun: [0.3, -0.4, 0.5], moon: [0.35, 0.55, -0.45], turbidity: 3, rayleigh: 2.5, scale: 0.1, sunIrr: 0, sunWhite: 1, cockpitEnv: 1, fill: 0.02, lights: 3, stars: 1, nightZenith: 0x03060f, nightHorizon: 0x111a2a, grade: [0.05, 1.14], exposure: 1.0, cabin: 0.85, bloom: 0.12 },
};

export class World {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.lowDetail = !!opts.lowDetail;
    // 'high': shadows, floating-point frame with MSAA and bloom. Compact low
    // uses the display framebuffer plus a bounded edge filter, without HDR.
    this.quality = opts.quality || (this.lowDetail ? 'low' : 'high');
    // (a computer with a fine screen: the canvas has the screen's pixels, the four samples are in a frame of its own: sharp-screen.js)
    const fine = opts.sharp && !this.lowDetail;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: opts.antialias ?? (!this.lowDetail && !fine), logarithmicDepthBuffer: opts.logDepth ?? !this.lowDetail, powerPreference: 'high-performance' });
    // the high tier needs floating-point render targets
    if (this.quality === 'high' && !renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) this.quality = 'low';
    const high = this.quality === 'high';
    this.pixelRatio = opts.pixelRatio || (this.lowDetail ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setPixelRatio(this.pixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = high;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = renderer;
    // A phone's chip leaves out what is hidden behind something else, unless the shaders write the depth
    // themselves, as a logarithmic depth buffer makes them: there the depth is a plain one (see renderPlain).
    this.plainDepth = !renderer.capabilities.logarithmicDepthBuffer;
    if (this.plainDepth) {
      // Surfaces laid on others ask for an offset that grows with the slope. At a low angle that is metres, and
      // hid the lights standing on the runway (a logarithmic depth ignores it): only the fixed part is used.
      const gl = renderer.getContext(), offset = gl.polygonOffset.bind(gl); gl.polygonOffset = (factor, units) => offset(0, units);
    }
    this.sharp=fine||opts.sharp&&this.quality==='high'?new SharpScreen(this,window.devicePixelRatio||1,fine):null;   // (the screen's own pixels for the last step)
    this.edgeFilter=this.lowDetail?new EdgeFilter():null;   // (on high too: the flight deck is drawn without MSAA there)
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();

    this.atmo = new Atmosphere();
    installHaze(this.atmo);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.env = { above: null, below: null };

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.08, 60000);
    this.scene.fog = new THREE.FogExp2(0xbfd0e0, 0.00005);   // its colour is not used: see sky.js
    // The flight deck is rendered in a second pass with its own lights, so the sun only reaches
    // it through the windows (its own shadow map) and the world's shadows never fall inside it.
    this.cockpitScene = new THREE.Scene();
    // the sky seen through the windows lights it (environment map); light bounced around the
    // flight deck is a neutral, warm-grey fill
    this.cockpitFill = new THREE.HemisphereLight(0xdde8f0, 0x55514b, 1.1);
    this.cockpitScene.add(this.cockpitFill);
    this.time = 0;
    this.night = false;
    this.rng = makeRng(21);

    this.assetJobs = [];this.sceneryJobs=[];this.assetErrors=[];this.sceneryProgress={done:0,total:0};
    this.buildLighting();
    this.buildSky();
    this.buildTerrain();
    this.townLightEntries = [];
    this.buildAirport();
    this.lights = new AirfieldLights(this.scene, this.townLightEntries, this.atmo);
    this.lightPool = new LandingLightPool(this.scene);
    this.buildWeather();
    this.sceneryJobs.push(()=>loadParkedAircraft(this));
    this.assetsReady = Promise.allSettled(this.assetJobs).then(results => {
      this.assetErrors = results.filter(r => r.status === 'rejected').map(r => String(r.reason));
      if (this.assetErrors.length) console.warn('Some scenery could not load:', this.assetErrors);
    });
    if (high) this.buildPost();

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** A stand without its parked airliner: the flight's own, and those the other aircraft use. */
  standTaken(i) { return i === this.freeStand || !!this.trafficStands?.includes(i); }

  /** The detailed scenery loads behind the menu (see prepareScenery). One shared promise
   * also lets graphics tests explicitly wait for the complete scenery. */
  loadScenery() {
    return this.sceneryReady??=(async()=>{
      await this.assetsReady;
      const progress=this.sceneryProgress;progress.total+=this.sceneryJobs.length;
      const results=await Promise.allSettled(this.sceneryJobs.map(job=>Promise.resolve().then(job).finally(()=>progress.done++)));
      this.assetErrors.push(...results.filter(r=>r.status==='rejected').map(r=>String(r.reason)));
      if(this.sun.castShadow)this.sun.shadow.needsUpdate=true;
      const tod=this.tod;
      for(const m of [...(this.approachBuildings?.materials||[]),...(this.country?[this.country.glow]:[])])m.emissiveIntensity=tod==='night'?.55:tod==='dusk'?.2:0;
      this.approachBuildings?.updateShadows();this.houseLight?.cast();this.woodShade?.cast();this.country?.cast();
    })();
  }

  /** Prepare scenery and, on high, nearby trees behind the menu, then warm current
   * shaders/uploads. Later tile uploads and scenario changes may still stall.
   * Progress: sceneryProgress. */
  prepareScenery(canWarm=()=>true) {
    return this.sceneryPrepared??=(async()=>{
      const progress=this.sceneryProgress;progress.total+=2;   // the near trees and the warm-up
      await this.loadScenery();
      try{await this.loadNearTrees?.();}finally{progress.done++;}
      // Yielding warm-up stops if Start's timeout has already released the flight.
      try{if(canWarm())await this.warmUp(canWarm);}catch(error){this.assetErrors.push(String(error));}finally{progress.done++;}
    })();
  }

  /** Compile every shader now, and draw everything once into a tiny off-screen target so its
   * textures and buffers are uploaded: otherwise each is, with a stall, when it first comes
   * into view. One material at a time, in slices of about 12 ms between which the menu keeps
   * drawing: without parallel shader compilation (or with software rendering) a program can
   * take a good part of a second. */
  async warmUp(keepGoing=()=>true) {
    if(!keepGoing())return;
    const r=this.renderer,camera=this.camera,target=new THREE.WebGLRenderTarget(16,16);
    let slice=performance.now();
    // false once a flight has started (e.g. after Start's time limit): stop, don't take its frames
    const breathe=async()=>{
      if(performance.now()-slice>12){await new Promise(done=>setTimeout(done,0));slice=performance.now();}
      return keepGoing();
    };
    try{
      for(const scene of [this.scene,this.cockpitScene,this.deckSurfaces.scene]){
        const byMaterial=new Map();
        scene.traverse(o=>{
          if(!(o.isMesh||o.isPoints||o.isLine||o.isSprite)||!o.material)return;
          const m=[].concat(o.material)[0];if(!byMaterial.has(m))byMaterial.set(m,[]);byMaterial.get(m).push(o);
        });
        for(const [first] of byMaterial.values()){
          const children=first.children;first.children=[];        // compile(object) would include its children
          try{r.compile(first,camera,scene);}finally{first.children=children;}
          if(!await breathe())return;
        }
        if(r.extensions.has('KHR_parallel_shader_compile'))await r.compileAsync(scene,camera);   // all programs ready
        if(!keepGoing())return;   // Start may have timed out while compilation was pending.
        // Upload: each material's objects alone, nothing culled. Shadow maps are left to the
        // next ordinary frame, and every slice restores what it changed before the menu draws.
        // A shadow map that does not exist yet (no frame drawn) is made first, from the whole
        // scene: the materials that receive it cannot be drawn without it.
        let missing=false;scene.traverse(o=>{if(o.isLight&&o.castShadow&&!o.shadow.map)missing=true;});
        if(missing){
          const previous=r.getRenderTarget();r.setRenderTarget(target);
          try{r.render(scene,camera);}finally{r.setRenderTarget(previous);}
          if(!await breathe())return;
        }
        const drawables=[...byMaterial.values()].flat();
        for(const objects of byMaterial.values()){
          const show=new Set(objects),saved=drawables.map(o=>[o,o.visible,o.frustumCulled]);
          for(const o of drawables){
            // Hidden tree and grass instance pools also need their geometry uploaded behind the menu.
            o.visible=show.has(o)&&(o.visible||(o.isInstancedMesh&&o.count===0)||o.geometry?.isInstancedBufferGeometry);o.frustumCulled=false;
          }
          const previous=r.getRenderTarget(),shadows=r.shadowMap.autoUpdate;
          r.shadowMap.autoUpdate=false;r.setRenderTarget(target);
          try{r.render(scene,camera);}
          finally{
            r.setRenderTarget(previous);r.shadowMap.autoUpdate=shadows;
            for(const [o,visible,culled] of saved){o.visible=visible;o.frustumCulled=culled;}
          }
          if(!await breathe())return;
        }
      }
    }finally{target.dispose();}
  }

  /** Drop expensive effects without restarting a flight or moving its camera. */
  reduceQuality() {
    if(this.quality==='low'){this.edgeFilter?.dispose();this.edgeFilter=null;return;}
    this.quality='low';if(this.sharp?.smooth)this.resize();else if(this.sharp){this.sharp.enabled=false;this.sharp.sort();this.sharp.dispose();this.sharp=null;this.resize();}this.renderer.shadowMap.enabled=false;this.leafyTrees?.drop();if(this.groundUniforms?.uWeaveReach)this.groundUniforms.uWeaveReach.value=0;this.groundCover?.reduceQuality();this.windshield?.reduceQuality();this.precipitation?.reduceQuality();
    for(const light of [this.sun,this.cockpitSun]){
      light.castShadow=false;light.shadow.map?.dispose();light.shadow.map=null;
    }
    this.cockpitSunScale=.12;this.cabinShadow=null;
    if(this.composer){for(const pass of this.composer.passes)pass.dispose?.();this.composer.dispose();this.composer=null;this.bloom=null;}
    if(this.cumulus){
      this.cumulus.dispose();this.cumulus=null;if(this.scenario)this.alps?.banks?.configure(this);
    }
    this.cloudGroup.visible=this.scenario?.id!=='storm';
    this.requestNearTrees=null;
    if(this.nearWoodland){
      this.nearWoodland.group.visible=false;
      for(const {t} of this.nearWoodland.active.values()){t.fade.setX(t.index,0);t.fade.needsUpdate=true;}
      this.nearWoodland=null;
    }
    this.cabinEnvironment?.reset();
  }

  /** Render resolution relative to CSS pixels (the dynamic resolution scaler adjusts it on phones). */
  setPixelRatio(r) {
    this.pixelRatio = r;
    this.renderer.setPixelRatio(r);
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      // the world's floating-point, multisampled frame is capped at about 2560×1440 pixels (on a
      // bigger or denser screen it is scaled up; the flight deck is still drawn at full resolution)
      const pr = Math.min(this.renderer.getPixelRatio(), Math.sqrt(3.7e6 / (w * h)));
      this.composer.setPixelRatio(pr); this.composer.setSize(w, h);
    }
    this.sharp?.resize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ lighting
  buildLighting() {
    // the sun (the moon at night); the sky's light comes from the environment map
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.position.set(-3000, 4000, 2000);
    this.sun.target.position.set(0, 0, 200);
    this.scene.add(this.sun, this.sun.target);
    // Sunlit land lights what stands on it: without this a wall facing away from the sun was nearly black.
    // It comes from below only, so the land itself does not get it.
    this.bounce = new THREE.HemisphereLight(0x000000, new THREE.Color().setRGB(0.38, 0.34, 0.23), 0);
    this.scene.add(this.bounce);
    if (this.quality === 'high') {
      // one static shadow map over the airport (the buildings, hangars and airliners never move)
      this.sun.castShadow = true;
      const s = this.sun.shadow;
      s.mapSize.set(4096, 2048);
      s.bias = -0.0004; s.normalBias = 0.6; s.radius = 2;
      s.autoUpdate = false;
    }
    // the same sun for the flight deck, with a small shadow map that follows the aircraft
    this.cockpitSun = new THREE.DirectionalLight(0xffffff, 3);
    this.cockpitSunTarget = new THREE.Object3D();
    this.cockpitSun.target = this.cockpitSunTarget;
    this.cockpitScene.add(this.cockpitSun, this.cockpitSunTarget);
    if (this.quality === 'high') {
      this.cockpitSun.castShadow = true;
      const s = this.cockpitSun.shadow;
      s.mapSize.set(2048, 2048);
      this.cabinShadow = new CabinShadow(this.cockpitSun);   // drawn again only when it would look different
      Object.assign(s.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, near: 0.5, far: 30 });
      s.camera.updateProjectionMatrix();
      // The source liner is double-sided. Offsetting along its unflipped vertex
      // normal pushed back-facing interior surfaces into shadow and produced a
      // stippled sidewall. Use a small depth bias without that normal offset.
      s.bias = -0.0004; s.normalBias = 0; s.radius = 3;
    } else {
      // without shadows the sun would shine through the roof: only a trace of it inside
      this.cockpitSunScale = 0.12;
    }
  }

  /** Let the flight deck cast and receive the sun's shadow (called once the cockpit is built). */
  setupCockpit(root,eyeLocal,windshield,moving=[]) {
    this.windshield=windshield;this.cockpitRoot=root;
    this.edgeFilter?.protectDisplays(root);
    this.cabinEnvironment=new CabinEnvironment(this,root,eyeLocal,moving);
    if (this.plainDepth) {
      // the parts that hide the most for the fewest triangles: WorldPass
      const scale = new THREE.Vector3();
      root.updateWorldMatrix(true, true);
      root.traverse((o) => {
        const g = o.geometry; if (!o.isMesh || o.isInstancedMesh || o.material.transparent || !g) return;
        if (!g.boundingSphere) g.computeBoundingSphere();
        const size = g.boundingSphere.radius * Math.max(...o.getWorldScale(scale).toArray().map(Math.abs)), triangles = (g.index ? g.index.count : g.attributes.position.count) / 3;
        if (size > 0.25 && triangles < 15000) o.layers.enable(3);
      });
    }
    if (this.quality !== 'high') return;
    root.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      if (m.transparent || m.isMeshBasicMaterial) return;
      o.castShadow = o.userData.castsShadow !== false; o.receiveShadow = true;   // see cockpit/model.js
    });
  }

  buildSky() {
    const geo = new THREE.SphereGeometry(30000, 48, 24);
    const own = () => ({
      uSunDisc: { value: new THREE.Color(0, 0, 0) }, uSunCos: { value: Math.cos(0.35 * DEG) }, uStars: { value: 0 },
      uHorizonFog: { value: 20 }, uGround: { value: new THREE.Color(0.05, 0.06, 0.04) }, uGroundMix: { value: 0 },
    });
    const skyMaterial = (uniforms) => new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false, defines: { WORLD_GRADE: 1 },
      uniforms: Object.assign(uniforms, this.atmo.uniforms),
    });
    this.skyMat = skyMaterial(own());
    this.sky = new THREE.Mesh(geo, this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
    // the environment map is captured from a copy of the dome with the ground below the horizon
    this.envSkyMat = skyMaterial(own());
    this.envSkyMat.uniforms.uGroundMix.value = 1;
    this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), this.envSkyMat));
  }

  // ------------------------------------------------------------------ terrain
  buildTerrain() {
    if (ALPS) buildAlps(this); else buildLandscape(this);
  }

  // ------------------------------------------------------------------ airport
  buildAirport() {
    const L = RUNWAY.length, W = RUNWAY.width, halfL = L / 2;
    const aniso = this.maxAniso;
    const std = (p) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.9, metalness: 0 }, p));
    const add = (m, cast = true) => { m.castShadow = cast; m.receiveShadow = true; this.scene.add(m); return m; };
    // runway surface
    this.runwayTex = makeRunwayTexture(aniso, this.renderer.capabilities.maxTextureSize);
    const asphalt = makeDetailTexture(); asphalt.repeat.set(900, 16); asphalt.anisotropy = aniso;
    const rwMat = std({ map: this.runwayTex, bumpMap: asphalt, bumpScale: 0.018, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    filterRunwayMaterial(rwMat);
    const rw = new THREE.Mesh(runwayGeometry(), rwMat);
    rw.name = 'Runway pavement';
    rw.rotation.x = -Math.PI / 2;
    rw.position.y = 0.02;
    add(rw, false);
    this.runwayMat = rwMat;
    addRunwayShoulders(this);
    const padMat = std({ map: makeBlastPadTexture(aniso), roughness: 1 });
    const padGeometry = new THREE.PlaneGeometry(RUNWAY.padLength, W);
    for (const end of [-1, 1]) {
      const pad = new THREE.Mesh(padGeometry, padMat);
      pad.name = 'Blast pad ' + (end > 0 ? RUNWAY.ident : RUNWAY.reciprocal);
      pad.rotation.x = -Math.PI / 2;
      pad.rotation.z = end > 0 ? 0 : Math.PI;
      pad.position.set(end * (halfL + RUNWAY.padLength / 2), 0.01, 0);
      add(pad, false);
    }
    // parallel taxiway (z 120..150) and connectors, apron
    const twTex = makeTaxiwayTexture(aniso, L, 30, false);
    const tw = new THREE.Mesh(new THREE.PlaneGeometry(L, 30), std({ map: twTex, roughness: 1 }));
    tw.rotation.x = -Math.PI / 2; tw.position.set(0, 0.015, 135); add(tw, false);
    applyTaxiwayMarkings(tw.material);
    const connectorLength=150-W/2,connectorCentre=(150+W/2)/2;
    const conTex = makeTaxiwayTexture(aniso, connectorLength, 30, false);
    const conMat = std({ map: conTex, roughness: 1 });
    applyTaxiwayMarkings(conMat);
    for (const cx of TAXIWAY_CONNECTORS) {
      const c = new THREE.Mesh(new THREE.PlaneGeometry(connectorLength, 30), conMat);
      c.name='Taxiway connector';
      c.rotation.x = -Math.PI / 2; c.rotation.z = Math.PI / 2; c.position.set(cx, 0.012, connectorCentre); add(c, false);
    }
    this.pavementMats = [padMat, tw.material, conMat];
    this.texturedPavement = [tw.material, conMat];
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(1400, 282), std({ color: 0x55565a, roughness: 1 }));      // (to the terminal's wall)
    apron.rotation.x = -Math.PI / 2; apron.position.set(0, 0.014, 291); add(apron, false);
    apron.name='Terminal apron';
    this.pavementMats.push(floodlit(apron.material));
    const ha=HANGAR_APRON;
    const hangarApron=new THREE.Mesh(new THREE.PlaneGeometry(ha.xMax-ha.xMin,ha.zMax-ha.zMin),apron.material);
    hangarApron.name='Hangar forecourt';hangarApron.rotation.x=-Math.PI/2;
    hangarApron.position.set((ha.xMin+ha.xMax)/2,.014,(ha.zMin+ha.zMax)/2);add(hangarApron,false);

    this.airportArchitecture=buildAirportArchitecture(this.scene,this.quality==='low',aniso);dressForWinter?.(this);
    if (this.airportArchitecture.root) floodlitAll(this.airportArchitecture.root);
    // jet bridges + parked aircraft on the apron
    this.parkedAircraft = new THREE.Group();
    this.scene.add(this.parkedAircraft);
    this.traffic = new TrafficView(this);
    // each ILS's localizer antenna array beyond the far end and glideslope mast near the touchdown zone, on the side
    // away from the taxiway
    const antMat = std({ color: 0xdddddd, roughness: 0.6 }), still = [];
    for (const end of [-1, 1]) {
      for (let i = -7; i <= 7; i++) { const a = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3, 2.5), antMat); a.position.set(end * (halfL + 300), 1.5, i * 3.2); still.push(add(a)); }
      const gsMast = new THREE.Mesh(new THREE.BoxGeometry(1, 12, 1), antMat); gsMast.position.set(end * (halfL - 320), 6, -120); still.push(add(gsMast));
    }
    // wind sock
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 8), antMat); pole.position.set(halfL - 500, 4, -90); still.push(add(pole));
    this.sock = new THREE.Mesh(new THREE.ConeGeometry(0.7, 4, 8, 1, true), std({ color: 0xff6a00, side: THREE.DoubleSide }));
    this.sock.position.set(halfL - 500, 8, -90); add(this.sock);
    // approach light towers (the ALS is on frangible masts over the grass) — thin posts
    const postMat = std({ color: 0x999999, roughness: 0.6 });
    for (const end of [-1, 1]) for (let d = 30; d <= 900; d += 30) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.7, 4.4), postMat); p.position.set(end * (halfL + d), 0.35, 0); still.push(add(p)); }
    mergeStill(this.scene, still, 'Airfield masts');
    // perimeter road
    const road = new THREE.Mesh(new THREE.PlaneGeometry(3500, 8), std({ color: 0x555555, roughness: 1 }));
    road.rotation.x = -Math.PI / 2; road.position.set(0, 0.01, 620); add(road, false);
    addAirportDetail(this.scene, this.lowDetail);
    this.jetBridge = addRamp(this).jetBridge;
    addTaxiGuidance(this);
    addDockingDisplay(this);
    addTaxiSigns(this);
    // Perimeter road lighting; villages and woodland follow the photographic region.
    for (let x=-1720;x<=1720;x+=120) this.townLightEntries.push({x,y:8,z:640,color:[1,.75,.42],size:1.2,group:'town'});
  }

  // ------------------------------------------------------------------ weather
  buildWeather() {
    // scattered cumulus (sprites) — placed away from the airport; visible from the approach
    const cloudTex = [5, 11, 23].map(makeCloudTexture);
    this.cloudGroup = new THREE.Group();
    const rng = this.rng;
    for (let i = 0; i < 80; i++) {
      const mat = new THREE.SpriteMaterial({ map: cloudTex[i % 3], transparent: true, opacity: 0.9, depthWrite: false, fog: true });
      const sp = new THREE.Sprite(mat);
      const sc = 500 + rng() * 900;
      sp.scale.set(sc, sc * 0.45, 1);
      sp.position.set((rng() - 0.5) * 40000, 0, (rng() - 0.5) * 40000);
      sp.userData.baseX = sp.position.x; sp.userData.baseZ = sp.position.z;
      this.cloudGroup.add(sp);
    }
    this.scene.add(this.cloudGroup);
    if (this.quality === 'high') {
      this.cumulus = new Cumulus(this.scene, this.atmo);this.assetJobs.push(this.cumulus.ready);
    }
    this.alps?.hangBanks(this);
    this.deckSurfaces=buildOvercast(this);
    this.precipitation=new Rain(this.scene,{lowDetail:this.quality==='low'});
    this.rain=this.precipitation.mesh;this.rainMat=this.precipitation.material;
    // Preserve the established cloud/lightning seed sequence while rain moves
    // to its own RNG (the old pool consumed four numbers per drop at startup).
    for(let i=0,n=(this.lowDetail?900:2600)*4;i<n;i++)rng();
    this.lightningTimer = 4;
    this.lightningFlash = 0;
  }

  // ------------------------------------------------------------------ post-processing (high tier)
  buildPost() {
    const r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(this.plainDepth ? new WorldPass(this) : new RenderPass(this.scene, this.camera));
    // only really bright things glow: the sun, its glint on water and wet tarmac, lights at night
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.45, 0.5, 1.6);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    // a restrained grade on the finished picture of the world (the flight deck and its displays
    // are drawn afterwards and keep their exact colours): a little more contrast and colour
    this.grade = new ShaderPass(GRADE_SHADER); this.grade.uniforms.uGrade.value = this.atmo.uniforms.worldGrade.value;
    this.composer.addPass(this.grade);
    // (on a computer with a fine screen into a texture instead of the screen: renderSmooth)
    if (this.sharp?.smooth) { const g = this.grade, own = g.render.bind(g); g.render = (renderer, write, read, dt, mask) => { g.renderToScreen = false; own(renderer, this.sharp.outside, read, dt, mask); }; }
  }

  // ------------------------------------------------------------------ scenario
  /** @param dusk a clear evening instead of the scenario's own time of day (the storm has its own dusk)
   *  @param more in the Alps: { morning: a low sun in the east, mist on the valley's floor; winter: snow } */
  applyScenario(scenario, night = false, dusk = false, { morning = false, winter = false } = {}) {
    this.lights.useRunway(RUNWAY.dir);
    this.scenario = scenario;
    this.night = night;
    const evening = dusk && !night && scenario.id !== 'storm', tod = night ? 'night' : evening ? 'dusk' : scenario.timeOfDay;
    this.tod = tod; this.evening = evening; this.morning = ALPS && morning && !night && !dusk && tod === 'day'; this.winter = ALPS && winter; snow.value = this.winter ? 1 : 0;
    // (a real valley has the sun where the photograph has it: in the south, and going down at its western end)
    const P = { ...(evening ? TOD.sunset : this.morning ? TOD.morning : TOD[tod]), ...(!ALPS || this.morning ? {} : evening ? { sun: [-0.88, 0.14, 0.34], sky: 2.65 /* (there the houses stand in each other's shadow) */ } : tod === 'day' ? { sun: this.winter ? [-0.36, 0.36, 0.86] : [-0.38, 0.56, 0.72], exposure: 1.32, grade: [0.30, 1.24] } : {}) };
    if (this.winter && tod !== 'night') { P.exposure *= 0.80; P.sunWhite = Math.max(P.sunWhite, 0.45); }                   // (snow gives back most of the light)
    const storm = scenario.id === 'storm';
    this.visibility = scenario.visibility;
    // clear air is clearer than its visibility to a pilot: what is a few miles off has its own colours; in the mountains the more
    this.airRange = scenario.visibility >= 30000 ? (ALPS ? 80000 : 60000) : scenario.visibility >= 15000 ? scenario.visibility * 1.35 : scenario.visibility;
    const g = P.grade || [0.16, 1.16]; this.atmo.uniforms.worldGrade.value.set(...(this.winter ? [g[0] * 0.8, 1 + (g[1] - 1) * 0.6] : g));
    this.cloudBase = scenario.cloudBase * 0.3048;
    this.cloudTop = this.cloudBase + (scenario.cloudThickness || 99999) * 0.3048;
    this.hasDeck = scenario.cloudBase < 5000;

    // ---- the air: hazier with lower visibility
    const sunDir = new THREE.Vector3(...P.sun).normalize();
    const turbidity = P.turbidity + clamp((40000 - scenario.visibility) / 8000, 0, 3);
    const nightZ = sceneColor(P.nightZenith || 0x000000), nightH = sceneColor(P.nightHorizon || 0x000000);
    // the grey of the cloud deck's underside, and of the murk inside cloud or rain
    const ocDisplay = storm ? (tod === 'night' ? 0x0a0b0f : 0x5d6168) : (tod === 'night' ? 0x141821 : (tod === 'dusk' ? 0x6a6068 : 0xa9afb7));
    this.overcastColor = sceneColor(ocDisplay);
    this.atmo.set({ sunDir, turbidity, rayleigh: P.rayleigh, scale: P.scale, nightZenith: nightZ, nightHorizon: nightH, overcast: 0, overcastColor: this.overcastColor, sunE: tod === 'night' ? 0 : undefined });
    // overcast: the whole sky in a storm; under a cloud deck (applied with the altitude in update())
    this.baseOvercast = storm ? 1 : 0;
    this.deckOvercast = this.hasDeck ? 0.85 : 0;

    // ---- sunlight (moonlight at night): through the air, a little whiter than the model says
    const sl = this.atmo.sunlight();
    const sunColor = new THREE.Color(1, 1, 1).lerp(sl.color, 1 - P.sunWhite);
    let sunI = P.sunIrr * sl.strength;
    const lightDir = sunDir.clone();
    if (tod === 'night') { lightDir.set(...P.moon).normalize(); sunColor.set(0x9fb4d8); sunI = 0.5; }
    this.sunColor = sunColor; this.sunI = sunI; this.lightDir = lightDir;
    this.sun.color.copy(sunColor);
    this.cockpitSun.color.copy(sunColor);
    this.placeSunShadow(lightDir);
    this.groundUniforms.uGroundSun.value.set(lightDir.x, lightDir.z).normalize();

    // ---- the sky dome
    const u = this.skyMat.uniforms;
    u.uSunDisc.value.copy(sl.color).multiplyScalar(tod === 'night' ? 0 : 60 * sl.strength);
    u.uStars.value = storm ? 0 : P.stars;
    u.uHorizonFog.value = Math.max(0.8, Math.min(25, scenario.visibility / 1500));
    this.envSkyMat.uniforms.uHorizonFog.value = u.uHorizonFog.value;

    // ---- the environment (sky light and reflections): clear above a deck, overcast below it
    const groundAlbedo = this.winter ? new THREE.Color(0.46, 0.49, 0.54) : new THREE.Color(0.09, 0.12, 0.06);
    const envFor = (overcast) => {
      this.atmo.set({ overcast });
      const sky = this.atmo.skyLight();
      const sunOnGround = Math.max(lightDir.y, 0) * sunI * (1 - 0.9 * overcast) / Math.PI;
      this.envSkyMat.uniforms.uGround.value.copy(groundAlbedo).multiply(new THREE.Color(sunColor).multiplyScalar(sunOnGround).add(sky));
      const rt = this.pmrem.fromScene(this.envScene, 0, 1, 1000, { size: this.quality === 'high' ? 256 : 128 });
      return rt;
    };
    for (const k of ['above', 'below']) if (this.env[k]) { this.env[k].dispose(); this.env[k] = null; }
    if (storm) this.env.below = envFor(1);
    else {
      this.env.above = envFor(0);
      if (this.hasDeck) this.env.below = envFor(this.deckOvercast);
    }
    this.atmo.set({ overcast: this.baseOvercast });
    if (ALPS) {
      // the mist: as bright as what falls on it from the sun and the sky; blown thin by a wind
      const thick = this.morning ? 0.0019 * Math.max(0.15, 1 - scenario.windKts / 24) : 0, sky = this.atmo.skyLight();
      this.atmo.uniforms.mist.value.set(thick, -2, 42, -0.0015); this.atmo.uniforms.mistColor.value.copy(sunColor).multiplyScalar(Math.max(0, lightDir.y) * sunI * 1.5 / Math.PI).add(sky.multiplyScalar(1.35));
    }
    this.envKey = null;
    this.scene.environment = this.cockpitScene.environment = (this.env.above || this.env.below).texture;
    this.cabinEnvironment?.reset();
    this.cabinOutdoorIntensity=P.cockpitEnv;
    this.cockpitScene.environmentRotation.set(0,0,0);
    // a low sun catches every bump of a normal map: pale gravel would shine like water
    if (this.gravel) { const bumps = lightDir.y < 0.2 ? 0.08 : 0.55; this.gravel.normalScale.set(bumps, bumps); this.gravel.color.set(lightDir.y < 0.2 ? 0x8d8880 : 0xc9c4ba); }
    this.skyShare = P.sky || 1; this.scene.environmentIntensity = this.skyShare;      // (by the time the sun is low the eye sees by the sky; under a cloud deck too: update())
    this.cockpitScene.environmentIntensity = P.cockpitEnv;
    this.cockpitFill.intensity = P.fill * 1.25 * (storm ? 0.6 : 1);
    // exposure: under an overcast the ground has a fraction of the light and the eye opens up
    // (eased in update() as the aircraft descends through the deck)
    this.exposureClear = P.exposure; this.exposureOvercast = P.exposure * (tod === 'day' ? 1.25 : 1);
    this.exposure = storm || !this.hasDeck ? this.exposureClear : this.exposure || this.exposureClear;
    this.cabinExposure = P.cabin;
    if (this.bloom) this.bloom.strength = P.bloom;

    // ---- surfaces
    this.groundUniforms.uWet.value = scenario.wet ? 1 : 0;
    // the pavement textures were painted light: under full sunlight and sky light asphalt is dark
    this.runwayMat.color.set(tod === 'night' ? 0x777777 : 0xc4c4c4);
    for (const m of this.texturedPavement) m.color.set(tod === 'night' ? 0x777777 : 0xc4c4c4);
    this.runwayMat.roughness = scenario.wet ? 0.3 : 0.95;
    for (const m of this.pavementMats) m.roughness = scenario.wet ? 0.35 : 1;
    this.lights.material.uniforms.uIntensity.value = P.lights;
    flood.value = tod === 'night' ? 1 : tod === 'dusk' ? 0.3 : 0; cabin.value = tod === 'night' ? 0.8 : tod === 'dusk' ? 0.45 : 0; if (this.edgeFilter) this.edgeFilter.night = tod !== 'day';
    this.daylight = (this.morning ? 0.66 : tod === 'day' ? 1 : tod === 'dusk' ? 0.35 : 0) * (storm ? 0.5 : 1);
    // clouds
    this.deckSurfaces.configure(this.cloudTop-this.cloudBase,lightDir);
    this.overcast.visible = this.hasDeck;
    this.overcast.position.y = this.cloudBase;
    this.overcast.material.opacity = 1;
    this.overcast.material.color.set(storm ? (tod === 'night' ? 0x101216 : 0x55595f) : (tod === 'night' ? 0x1a1e26 : 0x9aa0a8));
    this.overcastTop.visible = this.hasDeck && this.cloudTop < 6000;
    this.overcastTop.position.y = this.cloudTop;
    this.overcastTop.material.color.set(tod === 'night' ? 0x262a33 : (tod === 'dusk' ? 0xd8b090 : 0xffffff));
    const cumulus = scenario.id !== 'storm' && scenario.id !== 'clear';
    this.cloudGroup.visible = cumulus || scenario.id === 'clear';
    this.alps?.banks?.configure(this);
    if (this.cumulus) {
      this.cumulus.configure(scenario, tod === 'night', lightDir, sunColor);
      if (scenario.id === 'clear') this.cloudGroup.visible = false;
    }
    this.cloudGroup.children.forEach((sp) => {
      sp.position.y = (scenario.id === 'clear' ? 1600 : this.cloudBase - 150) + (this.rng() - 0.5) * 200;
      sp.material.opacity = scenario.id === 'clear' ? 0.55 : 0.9;
      // scud under a deck is in its shade: grey; fair-weather cumulus are sunlit
      sp.material.color.set(tod === 'night' ? 0x223 : (tod === 'dusk' ? 0xa08070 : (this.hasDeck ? 0x8e949c : 0xffffff)));
    });
    // rain
    this.rainMat.uniforms.uIntensity.value = scenario.rain;
    this.rainMat.uniforms.uColor.value.set(tod === 'night' ? 0x5a6070 : this.winter ? 0xe4e9f2 : 0xb8c4d8); this.precipitation.setSnow(this.winter);
    this.rain.visible = scenario.rain > 0;
    this.precipitation.reset();
    this.lightningEnabled = !!scenario.lightning;
    // building windows glow at night
    for(const m of [...(this.approachBuildings?.materials||[]),...(this.country?[this.country.glow]:[])])m.emissiveIntensity=tod==='night'?.55:tod==='dusk'?.2:0;
    this.approachBuildings?.updateShadows();this.houseLight?.cast();this.woodShade?.cast();this.country?.cast();
    this.woodlandShadows?.update();
    this.airportArchitecture.setTimeOfDay(tod);
    // Day and night share surface albedo; illumination supplies the time of day.
    this.groundMat.map = this.groundTex;
    // the airport's shadows are drawn once for this sun
    if (this.sun.castShadow) this.sun.shadow.needsUpdate = true;
  }

  /** Aim the sun and fit its static shadow map tightly around the airport. */
  placeSunShadow(dir) {
    const target = new THREE.Vector3(0, 0, 200);
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(dir, 4000);
    this.sun.updateMatrixWorld(); this.sun.target.updateMatrixWorld();
    if (!this.sun.castShadow) return;
    const cam = this.sun.shadow.camera;
    cam.position.copy(this.sun.position); cam.lookAt(target); cam.updateMatrixWorld();
    const inv = cam.matrixWorldInverse;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    const halfL = RUNWAY.length / 2 + 350;
    for (const x of [-halfL, halfL]) for (const y of [0, 70]) for (const z of [-200, 660]) {
      const v = new THREE.Vector3(x, y, z).applyMatrix4(inv);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z);
    }
    Object.assign(cam, { left: x0, right: x1, bottom: y0, top: y1, near: Math.max(1, -z1 - 50), far: -z0 + 50 });
    cam.updateProjectionMatrix();
  }

  /** Where the sharp ground tiles centre: ahead of the eye along the camera's view, not beneath it. */
  detailFocus(eye) {
    const focus = this._detailFocus ??= new THREE.Vector3(), d = this.camera.getWorldDirection(this._detailDir ??= new THREE.Vector3());
    const reach = DETAIL_AHEAD / Math.max(Math.hypot(d.x, d.z), 0.5);   // looking steeply down: nearer the eye
    return focus.set(eye.x + d.x * reach, eye.y, eye.z + d.z * reach);
  }

  // ------------------------------------------------------------------ per frame
  /**
   * @param dt seconds
   * @param state aircraft state (for rain motion and wind sock)
   * @param eye world position of the pilot's eye (cloud visibility and lighting)
   */
  update(dt, state, eye) {
    this.time += dt;
    // (the opening behind the menu leaves the tiles of the first approach where they are: js/opening.js)
    if(!this.opening)this.groundDetail?.update(this.detailFocus(eye));
    this.groundCover?.update(eye); this.hillWoods?.update(eye); this.leafyTrees?.update(eye); this.fields?.update(eye); this.country?.update(eye); this.approachBuildings?.update?.(eye);
    if(this.quality==='high'&&!this.opening)this.requestNearTrees?.(eye);
    this.nearWoodland?.update(dt,eye);
    // Ordinary haze stays separate from cloud extinction along each viewing ray.
    const alt = eye.y,vis = this.visibility;
    const au = this.atmo.uniforms;
    au.cloudEye.value.copy(eye);
    au.cloudLayer.value.set(this.cloudBase,this.cloudTop,Math.min(CLOUD_FRINGE,(this.cloudTop-this.cloudBase)/2),this.hasDeck?CLOUD_EXTINCTION:0);
    let inCloudF = 0, under = this.baseOvercast;
    if (this.hasDeck) {
      inCloudF = cloudDensityAt(alt,this.cloudBase,this.cloudTop);
      this.deckSurfaces.update(eye);
      // how far down through the deck: 0 at its top (clear sky, sunshine), 1 at its base (overcast)
      under = Math.max(under, clamp((this.cloudTop - alt) / Math.max(this.cloudTop - this.cloudBase, 1), 0, 1));
    }
    const density = 1.73 / Math.max(this.airRange || vis, 50);
    this.scene.fog.density = density;
    // The cloud's own colour at the eye: its sunlit tops (the deck surface's unresolved interior,
    // 0.8 of its colour) greying to the overcast base on the way down through it.
    const depth = this.hasDeck ? clamp((this.cloudTop - alt) / Math.max(this.cloudTop - this.cloudBase, 1), 0, 1) : 1;
    au.cloudTint.value.copy(this.overcastTop.material.color).multiplyScalar(0.8).lerp(au.skyOvercastColor.value, depth);
    au.cloudHaze.value = density;
    if (this.cumulus) this.cumulus.update(this.time, density);
    // in fog or heavy rain the sky and the ground merge into the same murk: no horizon line
    const murk = vis < 1500 ? 1 : (vis < 5000 ? (5000 - vis) / 3500 : 0);
    au.skyOvercast.value = Math.max(this.baseOvercast, under * this.deckOvercast, murk);
    // the sun is hidden by the deck: its light and shadows fade on the way down through it
    const sunF = 1 - 0.92 * Math.max(under, inCloudF);
    // Diffuse-sky occlusion and directional response are baked from the branches;
    // sunlight follows the world direction, not the camera-facing plane.
    if(this.woodlandMaterial)this.woodlandMaterial.color.setScalar(.025+this.daylight*(.3+.7*sunF));
    if(this.woodlandLighting){
      const u=this.woodlandLighting.uniforms;
      u.treeSunDirection.value.copy(this.lightDir);u.treeSunColor.value.copy(this.sunColor);
      // The deck's residual 8% fill carries no useful directional detail. Fade
      // continuously to zero there so overcast/night skip the response reads.
      u.treeSunAmount.value=Math.max(0,(this.daylight*sunF-.08)/.92);
    }
    this.sun.intensity = this.sunI * sunF; this.scene.environmentIntensity = this.skyShare + Math.max(0, 1.08 - this.skyShare) * under;
    this.bounce.intensity = this.sun.intensity * Math.max(0, this.lightDir.y);
    const exposure = this.exposureClear + (this.exposureOvercast - this.exposureClear) * under;
    this.exposure += (exposure - this.exposure) * Math.min(1, dt * 0.8);
    this.cockpitSun.intensity = this.sunI * sunF * (this.cockpitSunScale || 0.6);
    if (this.sun.castShadow) { this.sun.shadow.intensity = sunF; this.cockpitSun.shadow.intensity = sunF; }
    const envKey = this.env.above && (!this.env.below || under < 0.5) ? 'above' : 'below';
    if (envKey !== this.envKey) {
      this.envKey = envKey;
      this.scene.environment = this.env[envKey].texture;
      this.cockpitScene.environment = this.env[envKey].texture;
    }
    // lightning lights up the murk
    au.skyFlash.value.setRGB(0, 0, 0);
    if (this.lightningFlash > 0) {
      au.skyFlash.value.setScalar(Math.min(1, this.lightningFlash * 0.7) * 0.8);
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 6);
    }
    if (this.lightningEnabled) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) { this.lightningTimer = 6 + this.rng() * 14; this.lightningFlash = 1; this.onLightning && this.onLightning(); }
    }
    // the sky dome is centred on the camera so it can never be clipped by the far plane
    this.sky.position.copy(eye);
    // the flight deck's sun follows the aircraft
    this.cockpitSunTarget.position.copy(eye);
    this.cockpitSun.position.copy(eye).addScaledVector(this.lightDir, 12);
    this.cockpitSunTarget.updateMatrixWorld();
    this.cabinEnvironment?.update(envKey);
    // clouds drift with the wind
    if (this.cloudGroup.visible) {
      const drift = this.time * 2.0;
      this.cloudGroup.children.forEach((sp, i) => { sp.position.x = sp.userData.baseX + drift * (0.7 + (i % 5) * 0.1); });
    }
    // overcast layer follows the camera horizontally so it never ends
    if (this.overcast.visible) { this.overcast.position.x = eye.x; this.overcast.position.z = eye.z; }
    this.deckDrift.value.set(this.time*.0006,0);
    if (this.overcastTop.visible) {
      this.overcastTop.position.x = eye.x; this.overcastTop.position.z = eye.z;
    }
    this.precipitation.update(dt,state,eye,this.renderer);
    // the wheels of the parked airliners are not seen from further away
    if (this.hangarAircraft) this.hangarAircraft.visible = this.hangarAircraft.position.distanceToSquared(eye) < 1500 * 1500 && eye.z < 300;       // (and only from before its doors)
    this.parkedAircraft.children.forEach((stand) => { const gear = stand.userData.gear; if (gear) gear.visible = stand.position.distanceToSquared(eye) < 1500 * 1500; });
    // wind sock points downwind
    if (this.sock) {
      const wdir = (state.windDirDeg + 180) * DEG;
      this.sock.rotation.set(Math.PI / 2 - 0.25 - Math.min(state.windKts / 25, 1) * 0.9, wdir, 0, 'YXZ');
    }
    // airfield lights
    this.lights.update(dt, eye, density, this.morning ? 0.25 : this.daylight,        // (in mist the airfield's lamps are turned up)
       this.renderer.getPixelRatio());
    this.nightLights?.update(this.daylight, eye);
    this.ramp.update(this.time, eye);
    this.cars?.update(this.time, eye, this.daylight);
    if (this.alps) { this.alps.city?.update(eye); this.alps.forest?.update(eye); this.alps.woods?.update(eye); this.alps.roads?.update(eye); this.alps.rails?.update(this.time, eye); this.groundUniforms.uTime.value = this.time; }
  }

  render() {
    this.cockpitScene.updateMatrixWorld(true);   // the camera hangs in here: keep both passes in sync
    const r = this.renderer;
    r.autoClear = true;
    this.deckSurfaces.render(this.camera);
    if (this.plainDepth) { this.renderPlain(); return; }
    if (this.sharp) { this.renderSmooth(); return; }
    r.toneMappingExposure = this.exposure || 1;
    if (this.composer) this.composer.render();
    else r.render(this.scene, this.camera);
    // the flight deck on top, straight to the screen (its displays keep their exact colours);
    // the head-up view has none (drawCockpit false)
    if (this.drawCockpit === false) {this.edgeFilter?.render(r,this.camera,false);return;}
    this.windshield?.captureOutside(r,this.camera);
    r.autoClear = false;
    r.clearDepth();
    r.toneMappingExposure = this.cabinExposure || 1;
    const shadow = this.cockpitRoot ? this.cabinShadow : null;
    if (shadow) shadow.before(this.cockpitRoot, this.lightDir, this.cockpitSunTarget.position, this.cabinParts || []);
    r.render(this.cockpitScene, this.camera);
    if (shadow) shadow.after(this.cockpitRoot);
    r.autoClear = true;
    if(!this.displayFocused)this.edgeFilter?.render(r,this.camera);
  }

  /** The same on a computer with a fine screen: the picture in a frame of its own, the last step in the screen's own pixels (sharp-screen.js). */
  renderSmooth() {
    const r = this.renderer, cam = this.camera, s = this.sharp, deck = this.drawCockpit !== false; r.toneMappingExposure = this.exposure || 1;
    const inside = (draw) => { r.toneMappingExposure = this.cabinExposure || 1; draw(); };
    if (this.composer) { this.composer.render(); if (deck) s.lay(); }          // (its last pass draws into s.outside: buildPost)
    else { r.setRenderTarget(s.frame); r.render(this.scene, cam); }
    if (deck) {
      this.windshield?.captureOutside(r, cam, this.composer ? s.outside.texture : null);
      r.setRenderTarget(s.frame); r.autoClear = false; r.clearDepth(); const shadow = this.cockpitRoot ? this.cabinShadow : null;
      if (shadow) shadow.before(this.cockpitRoot, this.lightDir, this.cockpitSunTarget.position, this.cabinParts || []);
      inside(() => r.render(this.cockpitScene, cam)); if (shadow) shadow.after(this.cockpitRoot);
    }
    r.setRenderTarget(null); s.finish(cam, deck, inside); r.autoClear = true;
  }

  /**
   * The same picture with a plain depth buffer. It is fine only near its near plane, so for the world that is
   * put as far out as nothing can be closer, by the eye's height. What the flight deck hides, more than half
   * of the picture, is never shaded: it is drawn first, with the front of the depth range to itself, or, where
   * the world has a frame of its own (composer), its largest parts leave their outline there (WorldPass).
   */
  renderPlain() {
    const r = this.renderer, gl = r.getContext(), cam = this.camera, near = cam.near;
    const deck = this.drawCockpit !== false && !!this.cockpitRoot, shadow = deck ? this.cabinShadow : null;
    const plane = (n) => { cam.near = n; cam.updateProjectionMatrix(); };
    const inside = () => { plane(near); r.toneMappingExposure = this.cabinExposure || 1; };
    const outside = () => { plane(this.worldNear()); r.toneMappingExposure = this.exposure || 1; };
    try {
      r.autoClear = false;
      if (this.composer) {
        outside(); this.composer.render();
        if (deck) {
          r.clearDepth(); inside();
          if (shadow) shadow.before(this.cockpitRoot, this.lightDir, this.cockpitSunTarget.position, this.cabinParts || []);
          r.render(this.cockpitScene, cam);
          if (shadow) shadow.after(this.cockpitRoot);
        }
      } else {                                       // (no shadow maps here: they would get this depth range too)
        r.clear();
        if (deck) { this.splitGlass(); inside(); gl.depthRange(0, FRONT); cam.layers.mask = SOLID; r.render(this.cockpitScene, cam); cam.layers.mask = 1; }
        outside(); gl.depthRange(deck ? FRONT : 0, 1); r.render(this.scene, cam);
        if (deck) { inside(); gl.depthRange(0, FRONT); cam.layers.mask = GLASS; r.render(this.cockpitScene, cam); }
      }
    } finally { gl.depthRange(0, 1); r.autoClear = true; cam.layers.mask = 1; plane(near); }
    if (this.sharp?.on && this.edgeFilter) this.sharp.finish(cam, deck, (draw) => { try { inside(); draw(); } finally { plane(near); } });
    else if (!deck) this.edgeFilter?.render(r, cam, false);
    else if (!this.displayFocused) this.edgeFilter?.render(r, cam);
  }

  /** Nothing of the world is nearer to the eye than this (m): the ground is a third of the eye's height away or more. */
  worldNear() {
    const e = this._eyeAt ??= new THREE.Vector3(); this.camera.getWorldPosition(e);
    if (this.precipitation?.mesh?.visible) return 0.4;       // drops and streaks close by; there is no far view then
    return Math.max(0.5, Math.min(60, (e.y - TERRAIN.heightAt(e.x, e.z)) * 0.3));
  }

  /** The flight deck's see-through parts are drawn over the world, the others before it (its lights light both). */
  splitGlass() {
    this.cockpitScene.traverse((o) => {
      if (o.isLight) o.layers.mask = 1 | SOLID | GLASS;
      else if (o.material) o.layers.mask = 1 | ((Array.isArray(o.material) ? o.material[0] : o.material).transparent ? GLASS : SOLID);
    });
  }
}
const FRONT = 0.05, SOLID = 2, GLASS = 4, OUTLINE = 8;   // the flight deck's share of the depth range; layer masks

/** The world into its own frame, but for what the flight deck, drawn over it later, hides (see World.renderPlain). */
class WorldPass extends RenderPass {
  constructor(world) {
    super(world.scene, world.camera); this.world = world;
    // black, and nearer than everything
    this.outline = new THREE.ShaderMaterial({ side: THREE.DoubleSide, toneMapped: false,
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = -gl_Position.w; }',
      fragmentShader: 'void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }' });
  }
  render(renderer, writeBuffer, readBuffer) {
    const { world, camera } = this, deck = world.cockpitScene;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer); renderer.clear();
    if (world.drawCockpit !== false && world.cockpitRoot) {
      const shadows = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
      deck.overrideMaterial = this.outline; camera.layers.mask = OUTLINE;
      try { renderer.render(deck, camera); } finally { deck.overrideMaterial = null; camera.layers.mask = 1; renderer.shadowMap.autoUpdate = shadows; }
    }
    renderer.render(this.scene, camera);
  }
  dispose() { this.outline.dispose(); super.dispose?.(); }
}
