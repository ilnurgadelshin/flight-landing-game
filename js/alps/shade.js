// Light and shadow in the city beside the approach, for the ground, the houses and the trees. From above, once, whenever the
// sun has moved: a map of 1.8 m to the pixel that says where the shadows of houses and trees fall and up to what height
// they reach: a wall is in the shade below that line, a roof if the line runs above it. And a coarse picture of how much is
// built about a place: the deeper in a street, the less of the sky is seen. No shadow of hundreds of metres of city has to be
// drawn in a frame, and a phone has them too.
import * as THREE from 'three';
import { alpsHeight } from './heights.js';

/** What the maps cover (m): from the runway's end over the city, 1.8 km to either side. */
export const SHADED = { x: 5200, z: 0, w: 7200, d: 3600 }, PIXELS = [4096, 2048], TALLEST = 64, KERB = 8;
/** The coarse picture of a stretch: cells of 10 m. */
const layOf = (area) => ({ step: 10, nx: area.w / 10, nz: area.d / 10 });
export const LAY = layOf(SHADED);

/** For any material in the city, or in another stretch that has such maps: `cityLight(place, normal)`: how much of the sun reaches it, and how much of the sky. */
const cityGlsl = (area) => `
uniform sampler2D uShade, uLay; uniform float uShades, uLayOn;
vec2 cityLight(vec3 p, vec3 n) {
  vec2 q = (p.xz - vec2(${area.x}., ${area.z}.)) / vec2(${area.w}., ${area.d}.); float edge = max(abs(q.x), abs(q.y)); if (uLayOn < .5 || edge > .499) return vec2(1.);
  vec4 lay = texture2D(uLay, q + .5); float wall = 1. - smoothstep(.25, .6, n.y), y = p.y - lay.r, built = lay.g * 1.5;
  // (asked a little before the wall: in the house itself its own shadow begins)
  vec2 at = q + n.xz * 2.7 * wall / vec2(${area.w}., ${area.d}.); float reaches = texture2D(uShade, vec2(at.x + .5, .5 - at.y)).g * ${TALLEST}. - y, least = mix(2.7, .5, wall);
  vec2 lit = vec2(1. - uShades * smoothstep(least, least + 1.5, reaches), 1. - .48 * clamp((built - y) / (built + 6.), 0., 1.)); return mix(lit, vec2(1.), smoothstep(.485, .499, edge));
}`;
export const CITY_GLSL = cityGlsl(SHADED);
/** Into a material's shader: its own light, by where it stands; `blue`: how much of the sky's blue its shade has. Its vertex shader must have `transformed` in its mesh's frame. */
export function lightCity(sh, uniforms, blue = 0.5, area = SHADED) {
  Object.assign(sh.uniforms, { uShade: uniforms.uShade, uShades: uniforms.uShades, uLay: uniforms.uLay, uLayOn: uniforms.uLayOn });
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCity;').replace('#include <project_vertex>', '#include <project_vertex>\n vCity = (modelMatrix * vec4(transformed, 1.)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vCity; ${cityGlsl(area)}`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n { vec2 lit = cityLight(vCity, (vec4(normal, 0.) * viewMatrix).xyz); reflectedLight.directDiffuse *= lit.x; reflectedLight.directSpecular *= lit.x; // (what the sun does not reach is lit by the blue of the sky)\n float sunny = dot(reflectedLight.directDiffuse, vec3(1.)); sunny /= sunny + dot(reflectedLight.indirectDiffuse, vec3(1.)) + 1e-4; reflectedLight.indirectDiffuse *= lit.y * mix(vec3(1.), vec3(.84, 1.02, 1.30), ${blue.toFixed(2)} * uShades * (1. - smoothstep(0., .5, sunny))); reflectedLight.indirectSpecular *= lit.y; }`);
}

export class Shade {
  /** @param area what it covers (m): its middle, how wide (east) and deep (south) */
  constructor(pixels = PIXELS, area = SHADED) { this.area = area; this.cells = layOf(area); this.pixels = pixels; this.at = []; this.tops = []; this.index = []; this.crowns = []; this.casters = 0; this.built = new Float32Array(this.cells.nx * this.cells.nz); }
  covers(x, z) { const a = this.area; return Math.abs(x - a.x) < a.w / 2 + 60 && Math.abs(z - a.z) < a.d / 2 + 60; }
  /** So much of a height over a square of this half side (m), for the coarse picture. */
  stand(x, z, r, height) {
    const { area, cells: LAY } = this, u = (x - area.x + area.w / 2) / LAY.step, v = (z - area.z + area.d / 2) / LAY.step, h = r / LAY.step, i0 = Math.max(0, Math.floor(u - h)), i1 = Math.min(LAY.nx - 1, Math.floor(u + h)), j0 = Math.max(0, Math.floor(v - h)), j1 = Math.min(LAY.nz - 1, Math.floor(v + h));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.built[j * LAY.nx + i] += height * Math.max(0, Math.min(i + 1, u + h) - Math.max(i, u - h)) * Math.max(0, Math.min(j + 1, v + h) - Math.max(j, v - h));
  }
  /** A tree: the middle of its crown, how wide that is, and the tree's height. */
  tree(x, z, wide, height) { if (this.covers(x, z)) { this.crowns.push(x, z, wide, height); this.stand(x, z, wide * 0.4, height * 0.35); this.casters++; } }
  /** Something that stands on the ground: its outline [[x, z], ...], its height, and the triangles that fill the outline. */
  add(outline, height, fill) {
    if (!this.covers(...outline[0])) return; const n = outline.length, i = this.at.length / 3; this.casters++; let area = 0, mx = 0, mz = 0;
    for (const h of [0, height]) for (const [x, z] of outline) { this.at.push(x, z, h); this.tops.push(height); }
    for (let k = 0; k < n; k++) { const q = (k + 1) % n; this.index.push(i + k, i + q, i + n + k, i + q, i + n + q, i + n + k); area += outline[k][0] * outline[q][1] - outline[q][0] * outline[k][1]; mx += outline[k][0] / n; mz += outline[k][1] / n; }
    for (const t of fill) { this.index.push(i + t[0], i + t[1], i + t[2], i + n + t[0], i + n + t[1], i + n + t[2]); } this.stand(mx, mz, Math.sqrt(Math.abs(area) / 2) / 2, height);
  }
  /** The ground's height, and the mean height of what is built within some 15 m. */
  lay(height = alpsHeight) {
    const { area, cells: { nx, nz, step } } = this, blur = (from, r) => { let a = from; for (const [dx, dz, nn, mm] of [[1, nx, nx, nz], [nx, 1, nz, nx]]) for (let pass = 0; pass < 2; pass++) { const out = new Float32Array(nx * nz); for (let m = 0; m < mm; m++) { let sum = 0; const o = m * dz; for (let k = -r; k < nn; k++) { if (k + r < nn) sum += a[o + (k + r) * dx]; if (k - r - 1 >= 0) sum -= a[o + (k - r - 1) * dx]; if (k >= 0) out[o + k * dx] = sum / (2 * r + 1); } } a = out; } return a; };
    const near = blur(this.built, 1), half = THREE.DataUtils.toHalfFloat, data = new Uint16Array(nx * nz * 4); for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) { data[k * 4] = half(height(area.x - area.w / 2 + (i + 0.5) * step, area.z - area.d / 2 + (j + 0.5) * step)); data[k * 4 + 1] = half(near[k]); data[k * 4 + 3] = half(1); }
    const t = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; this.built = null; return t;
  }
  /** The streets [class, width, x, z, x, z, ...], car parks (outlines) and the grass (outlines, with holes), all in decimetres: into blue and alpha of the map. */
  lie(roads, lawns, parks = []) {
    const seg = [], half = []; for (const r of roads) for (let i = 2; i + 3 < r.length; i += 2) { seg.push(r[i] / 10, r[i + 1] / 10, r[i + 2] / 10, r[i + 3] / 10); half.push(r[1] / 20); }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('seg', new THREE.InstancedBufferAttribute(new Float32Array(seg), 4)); g.setAttribute('wide', new THREE.InstancedBufferAttribute(new Float32Array(half), 1)); g.instanceCount = half.length;
    const both = { depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }, at = `gl_Position = vec4((p - vec2(${SHADED.x}., ${SHADED.z}.)) / vec2(${SHADED.w / 2}., ${SHADED.d / 2}.) * vec2(1., -1.), 0., 1.);`;
    const road = new THREE.ShaderMaterial({ ...both, vertexShader: `attribute vec4 seg; attribute float wide; varying vec2 vAt; varying vec4 vSeg; varying float vWide; void main() { vec2 u = normalize(seg.zw - seg.xy + 1e-5), n = vec2(-u.y, u.x), p = mix(seg.xy, seg.zw, position.x * .5 + .5) + (u * position.x + n * position.y) * (wide + ${KERB}.); vAt = p; vSeg = seg; vWide = wide; ${at} }`,
      fragmentShader: `varying vec2 vAt; varying vec4 vSeg; varying float vWide; void main() { vec2 w = vSeg.zw - vSeg.xy, a = vAt - vSeg.xy; float d = vWide - length(a - w * clamp(dot(a, w) / max(dot(w, w), 1e-4), 0., 1.)); gl_FragColor = vec4(0., 0., clamp((d + ${KERB}.) / ${KERB * 2}., 0., 1.), 0.); }` });
    const v = [], index = []; for (const o of lawns) { const cut = o.indexOf('holes'), pts = (q) => { const p = []; for (let i = 0; i < q.length; i += 2) p.push(new THREE.Vector2(q[i] / 10, q[i + 1] / 10)); return p; }, rim = pts(cut < 0 ? o : o.slice(0, cut)), holes = cut < 0 ? [] : o.slice(cut + 1).map(pts), from = v.length / 3; for (const t of THREE.ShapeUtils.triangulateShape(rim, holes)) index.push(...t.map((k) => k + from)); for (const p of [rim, ...holes].flat()) v.push(p.x, p.y, 0); }
    const f = new THREE.BufferGeometry(); f.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); f.setIndex(index); const grass = new THREE.ShaderMaterial({ ...both, vertexShader: `void main() { vec2 p = position.xy; ${at} }`, fragmentShader: 'void main() { gl_FragColor = vec4(0., 0., 0., 1.); }' });
    // a car park: how far each place is from its outline, read corner by corner from a small picture
    const corners = parks.flat(), rows = Math.ceil(corners.length / 2 / 1024) || 1, spots = new Float32Array(1024 * rows * 2), box = [], span = []; corners.forEach((c, i) => { spots[i] = c / 10; }); let first = 0;
    for (const p of parks) { const x = p.filter((_, i) => i % 2 === 0), z = p.filter((_, i) => i % 2); box.push(Math.min(...x) / 10 - KERB, Math.min(...z) / 10 - KERB, Math.max(...x) / 10 + KERB, Math.max(...z) / 10 + KERB); span.push(first, x.length); first += x.length; }
    const map = new THREE.DataTexture(spots, 1024, rows, THREE.RGFormat, THREE.FloatType); map.needsUpdate = true; const l = new THREE.InstancedBufferGeometry(); l.setAttribute('position', g.attributes.position); l.setIndex(g.index); l.setAttribute('box', new THREE.InstancedBufferAttribute(new Float32Array(box), 4)); l.setAttribute('span', new THREE.InstancedBufferAttribute(new Float32Array(span), 2)); l.instanceCount = parks.length;
    const park = new THREE.ShaderMaterial({ ...both, uniforms: { uCorners: { value: map } }, vertexShader: `attribute vec4 box; attribute vec2 span; varying vec2 vAt; flat varying ivec2 vSpan; void main() { vec2 p = mix(box.xy, box.zw, position.xy * .5 + .5); vAt = p; vSpan = ivec2(span + .5); ${at} }`,
      fragmentShader: `precision highp sampler2D; varying vec2 vAt; flat varying ivec2 vSpan; uniform sampler2D uCorners; vec2 corner(int i) { i += vSpan.x; return texelFetch(uCorners, ivec2(i % 1024, i / 1024), 0).rg; }
      void main() { float d = 1e9, side = -1.; vec2 a = corner(vSpan.y - 1); for (int i = 0; i < vSpan.y; i++) { vec2 b = corner(i), e = a - b, w = vAt - b, r = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-4), 0., 1.); d = min(d, dot(r, r)); if ((b.y > vAt.y) != (a.y > vAt.y) && vAt.x < e.x * (vAt.y - b.y) / e.y + b.x) side = -side; a = b; } gl_FragColor = vec4(0., 0., clamp((side * sqrt(d) + ${KERB}.) / ${KERB * 2}., 0., 1.), 0.); }` });
    this.ground = [new THREE.Mesh(g, road), new THREE.Mesh(l, park), new THREE.Mesh(f, grass)]; this.ground.forEach((m) => { m.frustumCulled = false; });
  }
  finish() {
    const { area } = this, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3)); g.setAttribute('top', new THREE.Float32BufferAttribute(this.tops, 1)); g.setIndex(this.index); this.at = this.tops = this.index = null;
    const flat = { depthTest: false, depthWrite: false, side: THREE.DoubleSide };
    // each a body leaning away from the sun, as far as it is high: red where it is, green how high its shadow reaches there; the higher counts
    this.draw = new THREE.ShaderMaterial({ ...flat, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { uLean: { value: new THREE.Vector2() } }, vertexShader: `attribute float top; varying float vReach; uniform vec2 uLean; void main() { vReach = top - position.z; vec2 p = (position.xy + uLean * position.z - vec2(${area.x}., ${area.z}.)) / vec2(${area.w / 2}., ${area.d / 2}.); gl_Position = vec4(p.x, -p.y, 0., 1.); }`, fragmentShader: `varying float vReach; void main() { gl_FragColor = vec4(1., vReach / ${TALLEST}., 0., 0.); }` });
    this.soft = new THREE.ShaderMaterial({ ...flat, uniforms: { uFrom: { value: null } }, vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: `varying vec2 vAt; uniform sampler2D uFrom;
      void main() { float s = 0.; vec2 p = 1. / vec2(${this.pixels[0]}., ${this.pixels[1]}.); for (int i = -1; i < 2; i++) for (int j = -1; j < 2; j++) s += texture2D(uFrom, vAt + vec2(i, j) * p * .9).r; gl_FragColor = vec4(s / 9., texture2D(uFrom, vAt).gba); }` });
    this.scene = new THREE.Scene(); this.mesh = new THREE.Mesh(g, this.draw); this.mesh.frustumCulled = false; this.scene.add(this.mesh);
    // the trees: each a prism of six sides from a third of its height up, placed by its own four numbers
    const t = new THREE.InstancedBufferGeometry(), at = [], index = []; for (const h of [0.35, 0.86]) for (let k = 0; k < 6; k++) at.push(Math.cos(k * Math.PI / 3), Math.sin(k * Math.PI / 3), h);
    for (let k = 0; k < 6; k++) { const q = (k + 1) % 6; index.push(k, q, k + 6, q, q + 6, k + 6); } for (let k = 1; k < 5; k++) index.push(0, k, k + 1, 6, k + 6, k + 7);
    t.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); t.setIndex(index); t.setAttribute('crown', new THREE.InstancedBufferAttribute(new Float32Array(this.crowns), 4)); t.instanceCount = this.crowns.length / 4; this.crowns = null;
    this.leaves = this.draw.clone(); this.leaves.uniforms = this.draw.uniforms; this.leaves.vertexShader = this.draw.vertexShader.replace('attribute float top;', 'attribute vec4 crown;').replace('vReach = top - position.z', 'vReach = (.86 - position.z) * crown.w').replace('position.xy + uLean * position.z', 'crown.xy + position.xy * crown.z * .5 + uLean * position.z * crown.w');
    const trees = new THREE.Mesh(t, this.leaves); trees.frustumCulled = false; this.mesh.add(trees); if (this.ground) this.mesh.add(...this.ground); this.camera = new THREE.Camera();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.soft); this.quad.frustumCulled = false; return this;
  }
  /** Draw them for a sun in this direction (towards it). */
  render(renderer, sun) {
    const make = (mip) => new THREE.WebGLRenderTarget(...this.pixels, { format: this.ground ? THREE.RGBAFormat : THREE.RGFormat, depthBuffer: false, generateMipmaps: mip, minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, anisotropy: 1 });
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
