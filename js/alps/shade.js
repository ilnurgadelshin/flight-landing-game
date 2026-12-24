// The shadows that houses and trees throw on the ground of the city beside the approach, drawn once from above into a map
// of 1.8 m to the pixel, whenever the sun has moved. The ground's own material reads it (land.js): no shadow of
// hundreds of metres of city has to be drawn in a frame, and a phone has them too.
import * as THREE from 'three';

/** What the map covers (m): from the runway's end over the city, 1.8 km to either side. */
export const SHADED = { x: 5200, z: 0, w: 7200, d: 3600 }, PIXELS = [4096, 2048];
const inside = (x, z) => Math.abs(x - SHADED.x) < SHADED.w / 2 + 60 && Math.abs(z - SHADED.z) < SHADED.d / 2 + 60;

export class Shade {
  constructor() { this.at = []; this.index = []; this.crowns = []; this.casters = 0; }
  /** A tree: the middle of its crown, how wide that is, and the tree's height. */
  tree(x, z, wide, height) { if (inside(x, z)) { this.crowns.push(x, z, wide, height); this.casters++; } }
  /** Something that stands on the ground: its outline [[x, z], ...], its height, and the triangles that fill the outline. */
  add(outline, height, fill) {
    if (!inside(...outline[0])) return; const n = outline.length, i = this.at.length / 3; this.casters++;
    for (const h of [0, height]) for (const [x, z] of outline) this.at.push(x, z, h);
    for (let k = 0; k < n; k++) { const q = (k + 1) % n; this.index.push(i + k, i + q, i + n + k, i + q, i + n + q, i + n + k); }
    for (const t of fill) { this.index.push(i + t[0], i + t[1], i + t[2], i + n + t[0], i + n + t[1], i + n + t[2]); }
  }
  finish() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3)); g.setIndex(this.index); this.at = this.index = null;
    const flat = { depthTest: false, depthWrite: false, side: THREE.DoubleSide };
    this.draw = new THREE.ShaderMaterial({ ...flat, uniforms: { uLean: { value: new THREE.Vector2() } }, vertexShader: `uniform vec2 uLean; void main() { vec2 p = (position.xy + uLean * position.z - vec2(${SHADED.x}., ${SHADED.z}.)) / vec2(${SHADED.w / 2}., ${SHADED.d / 2}.); gl_Position = vec4(p.x, -p.y, 0., 1.); }`, fragmentShader: 'void main() { gl_FragColor = vec4(1.); }' });
    this.soft = new THREE.ShaderMaterial({ ...flat, uniforms: { uFrom: { value: null } }, vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: `varying vec2 vAt; uniform sampler2D uFrom;
      void main() { float s = 0.; vec2 p = 1. / vec2(${PIXELS[0]}., ${PIXELS[1]}.); for (int i = -1; i < 2; i++) for (int j = -1; j < 2; j++) s += texture2D(uFrom, vAt + vec2(i, j) * p * .9).r; gl_FragColor = vec4(s / 9.); }` });
    this.scene = new THREE.Scene(); this.mesh = new THREE.Mesh(g, this.draw); this.mesh.frustumCulled = false; this.scene.add(this.mesh);
    // the trees: each a prism of six sides from a third of its height up, placed by its own four numbers
    const t = new THREE.InstancedBufferGeometry(), at = [], index = []; for (const h of [0.35, 0.86]) for (let k = 0; k < 6; k++) at.push(Math.cos(k * Math.PI / 3), Math.sin(k * Math.PI / 3), h);
    for (let k = 0; k < 6; k++) { const q = (k + 1) % 6; index.push(k, q, k + 6, q, q + 6, k + 6); } for (let k = 1; k < 5; k++) index.push(0, k, k + 1, 6, k + 6, k + 7);
    t.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); t.setIndex(index); t.setAttribute('crown', new THREE.InstancedBufferAttribute(new Float32Array(this.crowns), 4)); t.instanceCount = this.crowns.length / 4; this.crowns = null;
    this.leaves = this.draw.clone(); this.leaves.uniforms = this.draw.uniforms; this.leaves.vertexShader = this.draw.vertexShader.replace('uniform vec2', 'attribute vec4 crown; uniform vec2').replace('position.xy + uLean * position.z', 'crown.xy + position.xy * crown.z * .5 + uLean * position.z * crown.w');
    const trees = new THREE.Mesh(t, this.leaves); trees.frustumCulled = false; this.mesh.add(trees); this.camera = new THREE.Camera();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.soft); this.quad.frustumCulled = false; return this;
  }
  /** Draw them for a sun in this direction (towards it). */
  render(renderer, sun) {
    const make = (mip) => new THREE.WebGLRenderTarget(...PIXELS, { format: THREE.RedFormat, depthBuffer: false, generateMipmaps: mip, minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, anisotropy: mip ? 4 : 1 });
    const raw = make(false), was = renderer.getRenderTarget(), auto = renderer.autoClear, tone = renderer.toneMapping, colour = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), shadows = renderer.shadowMap.autoUpdate; this.map ??= make(true);
    renderer.autoClear = true; renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.autoUpdate = false; renderer.setClearColor(0, 0);
    const steep = Math.max(0.2, sun.y); this.draw.uniforms.uLean.value.set(-sun.x / steep, -sun.z / steep);
    try {
      renderer.setRenderTarget(raw); this.mesh.visible = true; renderer.render(this.scene, this.camera);
      this.scene.remove(this.mesh); this.scene.add(this.quad); this.soft.uniforms.uFrom.value = raw.texture; renderer.setRenderTarget(this.map); renderer.render(this.scene, this.camera); this.scene.remove(this.quad); this.scene.add(this.mesh);
    } finally { renderer.setRenderTarget(was); renderer.autoClear = auto; renderer.toneMapping = tone; renderer.setClearColor(colour, alpha); renderer.shadowMap.autoUpdate = shadows; raw.dispose(); }
    return this.map.texture;
  }
}
