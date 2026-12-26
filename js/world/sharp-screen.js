// The last step to a fine screen (a phone's, a Mac's), in the screen's own pixels. The 3D picture is drawn with fewer (about half as many each way):
// every pixel of it is dear. The browser used to stretch that over the screen, and the small lettering of the flight deck,
// five pixels high, could not be read. Now the canvas has the screen's full resolution. The picture is drawn in a corner of
// it as before; its edges are smoothed (edge-filter.js) and it is enlarged from there with a filter that keeps it crisp.
// Then what is text, the panels' lettering, the number windows and the displays, is drawn once more over it, sharp:
// behind the knobs and levers that hide it, whose depth is laid down first without any colour.
// On a computer (`smooth`) the picture has four samples to a pixel. A canvas with those would need them for every pixel of the
// screen: there it is drawn into a frame of its own that has them (`frame`), and before the flight deck the world into one
// without (`outside`), which the rain on the windows bends (js/cockpit/glazing.js).
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const TEXT = 4, FRONT = 5, MOST = 4e6, MOST_SMOOTH = 6.6e6;           // layers of the flight deck's scene; pixels of a canvas at the most: a phone's, a computer's

/** What of the flight deck is to be read. */
export const isText = (o) => o.isMesh && (/^TextAtlas|MCP windows/.test(o.name) || !!o.userData.lettering || !!o.material?.map?.isCanvasTexture);

export class SharpScreen {
  /** @param world js/world/scene.js World @param ratio the screen's pixels for one of the page @param smooth a computer's: see above */
  constructor(world, ratio, smooth = false) {
    this.world = world; this.ratio = ratio; this.smooth = smooth; this.enabled = true; this.text = []; this.root = null; this.size = new THREE.Vector2(); this.draws = 0;
    this.material = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false, uniforms: { uFrom: { value: null }, uSize: { value: new THREE.Vector2(1, 1) } },
      vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      // Catmull-Rom in five reads of the smoothing kind, kept between the four pixels about it: crisp, and no bright or dark rims
      fragmentShader: `varying vec2 vAt; uniform sampler2D uFrom; uniform vec2 uSize;
        void main() {
          vec2 p = vAt * uSize, c = floor(p - .5) + .5, f = p - c, one = 1. / uSize;
          vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w12 = w1 + w2;
          vec2 a = (c - 1.) * one, b = (c + w2 / w12) * one, d = (c + 2.) * one;
          vec4 s = vec4(texture2D(uFrom, b).rgb, 1.) * w12.x * w12.y;
          s += vec4(texture2D(uFrom, vec2(b.x, a.y)).rgb, 1.) * w12.x * w0.y + vec4(texture2D(uFrom, vec2(a.x, b.y)).rgb, 1.) * w0.x * w12.y;
          s += vec4(texture2D(uFrom, vec2(d.x, b.y)).rgb, 1.) * w3.x * w12.y + vec4(texture2D(uFrom, vec2(b.x, d.y)).rgb, 1.) * w12.x * w3.y;
          ivec2 i = ivec2(c - .5), top = ivec2(uSize) - 1; ivec2 j = min(i + 1, top); i = max(i, ivec2(0));
          vec3 q = texelFetch(uFrom, i, 0).rgb, r = texelFetch(uFrom, ivec2(j.x, i.y), 0).rgb, t = texelFetch(uFrom, ivec2(i.x, j.y), 0).rgb, u = texelFetch(uFrom, j, 0).rgb;
          vec3 lo = min(min(q, r), min(t, u)), hi = max(max(q, r), max(t, u)), more = (hi - lo) * .06;
          gl_FragColor = vec4(clamp(s.rgb / s.a, lo - more, hi + more), 1.);
        }` });
    this.quad = new FullScreenQuad(this.material);
    this.depth = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 6 });
    // (a logarithmic depth, which a computer has, knows no offset: half a millimetre at an arm's length)
    this.depth.onBeforeCompile = (sh, r) => { THREE.Material.prototype.onBeforeCompile.call(this.depth, sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <logdepthbuf_fragment>', '#include <logdepthbuf_fragment>\n#ifdef USE_LOGARITHMIC_DEPTH_BUFFER\n gl_FragDepth += 2.2e-5;\n#endif'); };
    if (smooth) this.copy = new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false, uniforms: { uFrom: { value: null } }, vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'varying vec2 vAt; uniform sampler2D uFrom; void main() { gl_FragColor = vec4(texture2D(uFrom, vAt).rgb, 1.); }' }));
  }

  /** Is there anything to gain, and is it wanted? */
  get on() { return this.enabled && this.world.quality === 'high' && this.scale() > this.world.pixelRatio * 1.12; }
  scale() { return Math.min(this.ratio, window.devicePixelRatio || 1, Math.sqrt((this.smooth ? MOST_SMOOTH : MOST) / (window.innerWidth * window.innerHeight))); }

  /** A computer's: the frame that stands for the screen until the last step, with four samples and the screen's own colours (three.js gives those to nothing but the screen and a headset's frames). */
  get frame() { return this.sized('_frame', () => { const t = new THREE.WebGLRenderTarget(1, 1, { samples: 4, colorSpace: THREE.SRGBColorSpace }); t.isXRRenderTarget = true; t.texture.internalFormat = 'RGBA8'; t.texture.name = 'Picture before the screen'; return t; }); }
  /** The world alone, finished, before the flight deck is drawn over it. */
  get outside() { return this.sized('_outside', () => { const t = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }); t.texture.name = 'World before the flight deck'; return t; }); }
  sized(key, make) { const size = this.world.renderer.getDrawingBufferSize(this.size), t = this[key] ??= make(); if (t.width !== size.x || t.height !== size.y) t.setSize(size.x, size.y); return t; }
  /** The world's picture as the ground the flight deck is drawn on. */
  lay() { const r = this.world.renderer, auto = r.autoClear; r.setRenderTarget(this.frame); r.autoClear = false; r.clear(); this.copy.material.uniforms.uFrom.value = this.outside.texture; this.copy.render(r); r.autoClear = auto; }

  /** After the renderer was sized for the 3D picture: the canvas itself in the screen's pixels. (The renderer goes on in its lower left corner.) */
  resize(w, h) {
    if (this.on) { const c = this.world.renderer.domElement, k = this.scale(); c.width = Math.round(w * k); c.height = Math.round(h * k); }
    this.sort();
  }
  off() { this.enabled = false; this.world.resize(); }

  /** Takes the flight deck's scene apart: what is read, and what can stand before it. (Again when parts were added.) */
  sort() {
    const scene = this.world.cockpitScene, on = this.on; if (!scene) return; this.text = [];
    scene.traverse((o) => {
      if (o.isLight) { o.layers.enable(TEXT); return; } if (!o.isMesh || !o.material) return;
      const m = [].concat(o.material)[0];
      if (isText(o)) { this.text.push(o); o.layers.enable(TEXT); o.layers.disable(FRONT); if (m.transparent) (on ? o.layers.disable(0) : o.layers.enable(0)); }      // (see-through lettering once only: twice it would have a blurred rim)
      else if (!m.transparent) o.layers.enable(FRONT);           // (in the full model the knobs' white caps belong to its lettering)
    });
  }

  /** The finished picture to the screen. @param deck is the flight deck in it @param inside(draw) runs `draw` with the flight deck's view and exposure */
  finish(camera, deck, inside) {
    if (deck && this.root !== this.world.cockpitRoot && this.world.cockpitRoot?.parent) { this.root = this.world.cockpitRoot; this.sort(); }      // (it joins its scene after it was set up)
    const { world } = this, r = world.renderer, c = r.domElement, size = r.getDrawingBufferSize(this.size), info = r.info, u = this.material.uniforms; let draws = 0; const count = (work) => { const before = info.autoReset ? 0 : info.render.calls; work(); draws += info.render.calls - before; };
    if (this.smooth) u.uFrom.value = (deck || !world.composer ? this.frame : this.outside).texture; else {
    if (!this.from || this.from.width !== size.x || this.from.height !== size.y) { this.from?.dispose(); this.from = new THREE.WebGLRenderTarget(size.x, size.y, { depthBuffer: false }); this.from.texture.name = 'Picture before the screen'; }
    world.edgeFilter.render(r, camera, false, this.from); u.uFrom.value = this.from.texture;
    }
    const auto = r.autoClear, was = this.kept ??= new THREE.Vector4(), p = r.getPixelRatio();
    u.uSize.value.copy(size); r.getViewport(was);
    try {
      r.autoClear = false; r.setRenderTarget(null); r.setViewport(0, 0, (c.width + 0.25) / p, (c.height + 0.25) / p); this.quad.render(r);
      if (deck && this.on && this.text.length) inside(() => {
        const scene = world.cockpitScene, mask = camera.layers.mask, shadows = r.shadowMap.autoUpdate, background = scene.background; r.shadowMap.autoUpdate = false;
        try {
          r.clearDepth(); scene.background = null;
          scene.overrideMaterial = this.depth; camera.layers.set(FRONT); count(() => r.render(scene, camera));
          scene.overrideMaterial = null; camera.layers.set(TEXT); count(() => r.render(scene, camera));
        } finally { scene.overrideMaterial = null; scene.background = background; camera.layers.mask = mask; r.shadowMap.autoUpdate = shadows; }
      });
    } finally { r.setViewport(was); r.autoClear = auto; this.draws = draws; }
  }
  dispose() { this.from?.dispose(); this._frame?.dispose(); this._outside?.dispose(); this.copy?.material.dispose(); this.copy?.dispose(); this.from = null; this.material.dispose(); this.depth.dispose(); this.quad.dispose(); }
}
