// The shade between the parts of the flight deck: about every knob, button, bezel and lip. The panels are large flat faces, so no
// light worked out at their corners can have it. It is taken from the model's own shape, once: how far each part stands out,
// seen straight on to the main panel, up to the overhead panel and down to the pedestal; from that how much of the cabin each
// place sees, and where an edge stands proud. One picture for all three, read once a pixel by the panels' materials (surfaces.js).
import * as THREE from 'three';

const W = 2048, H = 1024;
/** Each view: where in the picture (pixels), what of the cabin (metres: two axes across, one towards the viewer from `low` to `high`). */
export const VIEWS = [
  { name: 'front', rect: [0, 384, 2048, 640], across: [-1.06, 1.06], up: [-0.655, 0.0075], low: -1.10, high: -0.80 },          // x, y; towards +z
  { name: 'overhead', rect: [0, 0, 800, 384], across: [-0.92, 0.95], up: [-0.45, 0.45], low: 1.25, high: 0.05 },               // z, x; towards −y
  { name: 'pedestal', rect: [832, 0, 832, 384], across: [-1.02, 0.90], up: [-0.42, 0.42], low: -1.0, high: -0.20 },            // z, x; towards +y
];
const v2 = (a, b) => `vec2(${a.toFixed(5)},${b.toFixed(5)})`;
const place = (v) => { const [x, y, w, h] = v.rect; return `(${v2(x + 1.5, y + 1.5)}+clamp((q-${v2(v.across[0], v.up[0])})/${v2(v.across[1] - v.across[0], v.up[1] - v.up[0])},0.,1.)*${v2(w - 3, h - 3)})/${v2(W, H)}`; };
/** For a material with `vDeckPosition` (cabin metres): vec2(how much of the light reaches it, how proud an edge). */
export const RELIEF_GLSL = `
  uniform sampler2D deckRelief3; uniform float deckReliefOn;
  vec2 deckShade(vec3 p, vec3 n) {
    if(deckReliefOn<.5)return vec2(1.,0.);
    vec3 a=abs(n); vec2 q,at; float out_,slack,on;
    if(p.z<-.80&&p.y<.0){q=p.xy;at=${place(VIEWS[0])};out_=(p.z+1.10)/.30;slack=.02;on=smoothstep(.45,.75,a.z)*smoothstep(-.80,-.84,p.z)*smoothstep(.0,-.03,p.y);}
    else if(p.y>.07&&abs(p.x)<.44&&p.z>-.80){q=p.zx;at=${place(VIEWS[1])};out_=(1.25-p.y)/1.20;slack=.012;on=smoothstep(.35,.65,a.y);}
    else if(p.y<-.25&&abs(p.x)<.40){q=p.zx;at=${place(VIEWS[2])};out_=(p.y+1.0)/.80;slack=.012;on=smoothstep(.45,.75,a.y);}
    else return vec2(1.,0.);
    vec3 t=texture2D(deckRelief3,at).rgb;
    // (what lies under something else, as seen from there, is in its shade)
    float under=smoothstep(slack,slack*2.5,t.b-out_); return vec2(mix(1.,mix(t.r,.5,under),on),t.g*on*(1.-under));
  }`;
export const relief = { map: { value: null }, on: { value: 0 } };

const DEPTH_VERT = `uniform int uView; varying float vOut; void main(){
  #include <begin_vertex>
  #include <project_vertex>
  vec3 p=mvPosition.xyz; vec2 q; vec4 r;
  ${VIEWS.map((v, i) => { const [x, y, w, h] = v.rect; return `${i ? 'else ' : ''}if(uView==${i}){q=${i ? 'p.zx' : 'p.xy'};vOut=(${i ? 'p.y' : 'p.z'}-(${v.low.toFixed(3)}))/(${(v.high - v.low).toFixed(3)});q=(q-${v2(v.across[0], v.up[0])})/${v2(v.across[1] - v.across[0], v.up[1] - v.up[0])};}`; }).join('\n  ')}
  gl_Position=vec4(q*2.-1.,1.-2.*vOut,1.);
}`;
const DEPTH_FRAG = 'varying float vOut; void main(){float d=clamp(vOut,0.,1.)*255.;gl_FragColor=vec4(floor(d)/255.,fract(d),0.,1.);}';
const SHADE_FRAG = `uniform sampler2D uFrom; uniform vec4 uRect; uniform vec2 uSize; uniform float uDeep; varying vec2 vUv;
  float height(vec2 at){vec2 t=texture2D(uFrom,(uRect.xy+clamp(at,vec2(.5),uRect.zw-.5))/vec2(${W}.,${H}.)).rg;return (t.r*255.+t.g)/255.*uDeep;}
  void main(){ vec2 at=vUv*uRect.zw, metre=uRect.zw/uSize; float h=height(at), shade=0., sum=0., proud=0.;
    for(int i=0;i<12;i++){ float a=(float(i)+.5)*.5235988; vec2 d=vec2(cos(a),sin(a)); float up=height(at+d*.0022*metre)-h, down=h-height(at-d*.0022*metre), slope=(abs(up)<abs(down)?up:down)/.0022, most=0., r=.0035;       // (a slanted face shades itself no more than a level one)
      for(int k=0;k<5;k++){ most=max(most,(height(at+d*r*metre)-h-.0006)/r-slope); r*=2.1; }
      // (the light comes from the windows and from above: what stands over a place shades it more than what is beneath it)
      float w=1.+.55*d.UPWARDS; shade+=w*most*most/(1.+most*most); sum+=w; proud+=clamp((down-up-.0014)/.005,0.,1.); }
    gl_FragColor=vec4(1.-.92*shade/sum,clamp(proud/12.*1.6,0.,1.),h/uDeep,1.); }`;

/** Look at the deck from the three sides and work its shade out. `hide`: what moves or is glass. */
export function bakeRelief(renderer, scene, root, hide = []) {
  const raw = new THREE.WebGLRenderTarget(W, H, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), done = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
  const depth = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uView: { value: 0 } }, vertexShader: DEPTH_VERT, fragmentShader: DEPTH_FRAG });
  root.updateWorldMatrix(true, true); const camera = new THREE.OrthographicCamera(-9, 9, 9, -9, -9, 9); camera.matrixAutoUpdate = false; camera.matrixWorldAutoUpdate = false; camera.matrixWorld.copy(root.matrixWorld); camera.matrixWorldInverse.copy(root.matrixWorld).invert();
  const was = { target: renderer.getRenderTarget(), auto: renderer.autoClear, override: scene.overrideMaterial, background: scene.background, shadows: renderer.shadowMap.autoUpdate, viewport: renderer.getViewport(new THREE.Vector4()), colour: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), root: root.visible };
  const away = []; root.visible = true; root.traverse((o) => { if ((o.isMesh && (o.material.transparent || o.material.isShaderMaterial)) || o.isPoints || o.isSprite || hide.includes(o)) { away.push([o, o.visible]); o.visible = false; } });
  try {
    renderer.shadowMap.autoUpdate = false; renderer.autoClear = false; renderer.setClearColor(0x000000, 1); scene.overrideMaterial = depth; scene.background = null; renderer.setRenderTarget(raw); renderer.clear();
    VIEWS.forEach((v, i) => { depth.uniforms.uView.value = i; raw.viewport.set(...v.rect); raw.scissor.set(...v.rect); raw.scissorTest = true; renderer.setRenderTarget(raw); renderer.render(scene, camera); });
    scene.overrideMaterial = null; renderer.setRenderTarget(done); renderer.setClearColor(0xff0000, 1); renderer.clear();
    const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null), alone = new THREE.Scene(); alone.add(quad);
    VIEWS.forEach((v, i) => {
      quad.material = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { uFrom: { value: raw.texture }, uRect: { value: new THREE.Vector4(...v.rect) }, uSize: { value: new THREE.Vector2(v.across[1] - v.across[0], v.up[1] - v.up[0]) }, uDeep: { value: Math.abs(v.high - v.low) } }, vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: SHADE_FRAG.replace('d.UPWARDS', i ? '0.' : 'd.y').replace('.55*0.', '0.') });
      done.viewport.set(...v.rect); done.scissor.set(...v.rect); done.scissorTest = true; done.texture.generateMipmaps = i === VIEWS.length - 1; renderer.setRenderTarget(done); renderer.render(alone, flat); quad.material.dispose();
    });
    quad.geometry.dispose(); done.texture.anisotropy = 4; relief.map.value = done.texture; relief.on.value = 1;
  } finally {
    for (const [o, visible] of away) o.visible = visible; root.visible = was.root; scene.overrideMaterial = was.override; scene.background = was.background; renderer.shadowMap.autoUpdate = was.shadows; renderer.setClearColor(was.colour, was.alpha); renderer.autoClear = was.auto; renderer.setRenderTarget(was.target); renderer.setViewport(was.viewport); raw.dispose(); depth.dispose();
  }
  return done;
}
