// The leafy side of the trees near the eye (forest.js): clumps of leaves about a dark core, each turned to the eye, so that a
// crown is ragged against the sky from the side and from above. Farther off, where a pilot looks past the nose, a tree is one
// picture of the whole of it. All drawn here, no download: sixteen squares of 128 pixels: four clumps of leaves; two boughs of
// a spruce; two of bare twigs, for the winter; four whole crowns with their stems, two spruces, two bare trees.
import * as THREE from 'three';
import { makeRng } from '../physics/atmosphere.js';

const TILE = 128, ACROSS = 4, DOWN = 4;
export const CLUMP = { LEAVES: 0, BOUGH: 4, TWIGS: 6, TREE: 8, SPRUCE: 12, BARE: 14 };

function drawn(paint) { const c = document.createElement('canvas'); c.width = TILE * ACROSS; c.height = TILE * DOWN; const g = c.getContext('2d', { willReadFrequently: true }); paint(g); return g.getImageData(0, 0, c.width, c.height).data; }
/** Red: how light; alpha: where there is a leaf. */
/** In a material's shader: what of a picture is not drawn. `within`: above nought inside its outline. `smooth`: where a pixel has four samples (the high setting) the outline covers as many of them as it should (the material: alphaToCoverage), or it would be the one hard edge in the picture. */
export const cut = (within, smooth) => (smooth ? `float in_ = ${within}; diffuseColor.a = clamp(in_ / max(fwidth(in_), 1e-4) + .5, 0., 1.); if (diffuseColor.a < .12) discard;` : `if (${within} < 0.) discard;`);
/** After the lights of a crown: they also shine through it. Against the sun a tree is not black with a pale sheen on top, its leaves glow, the most where the crown is thin. `thin`: 0 in the middle of it to 1 at its edge. */
export const through = (thin) => `
  #if NUM_DIR_LIGHTS > 0
  { float behind = max(0., .30 - dot(normal, directionalLights[0].direction)) / 1.30; reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.18, 1.10, .50) * directionalLights[0].color * RECIPROCAL_PI * behind * (.34 + .50 * ${thin}); }
  #endif
  reflectedLight.directSpecular *= .12; reflectedLight.indirectSpecular *= .62;`;
let kept = null;
/** (drawn once, for the valley's trees and the mountainsides') */
export const leafTexture = () => (kept ??= drawLeaves());
function drawLeaves() {
  const strokes = [], rng = makeRng(9041);
  for (let k = 0; k < CLUMP.TREE; k++) {
    const ox = (k % ACROSS) * TILE, oy = Math.floor(k / ACROSS) * TILE, put = (x, y, a, long, wide, light) => { const r = Math.hypot(x - 64, y - 64); if (r + long < 63) strokes.push([ox + x, oy + y, a, long, wide, Math.max(0, Math.min(255, light))]); };
    if (k < CLUMP.BOUGH) {
      // sprays of leaves, those behind first and darker; each spray lit from above
      const sprays = Array.from({ length: 15 }, (_, i) => { const a = i * 2.399 + k, r = 41 * Math.sqrt((i + 0.3) / 15); return [64 + Math.cos(a) * r, 64 + Math.sin(a) * r * 0.94, rng()]; }).sort((p, q) => p[2] - q[2]);
      for (const [x, y, near] of sprays) for (let i = 0; i < 30; i++) { const a = rng() * 6.283, r = 15 * Math.sqrt(rng()), dx = Math.cos(a) * r, dy = Math.sin(a) * r; put(x + dx, y + dy, a + (rng() - 0.5) * 1.6, 3.6 + 3.2 * rng(), 2.0 + 1.5 * rng(), 58 + 78 * near - dy * 3.4 + (rng() - 0.5) * 46); }
    } else if (k < CLUMP.TWIGS) {
      // a bough seen from its tip: twigs hanging to both sides of it, shorter towards the top
      for (let row = 0; row < 9; row++) { const y = 20 + row * 10.5, half = 12 + row * 4.6; for (let i = 0; i < 30; i++) { const t = rng() * 2 - 1, x = 64 + t * half + (rng() - 0.5) * 4; put(x, y + Math.abs(t) * 11 + rng() * 5, 1.5708 - t * 0.75 + (rng() - 0.5) * 0.4, 6 + 5 * rng(), 1.3 + rng(), 66 + 74 * rng() * (1 - Math.abs(t) * 0.35) + (i % 3 ? 0 : 36) - row * 1.5); } }
    } else if (k < CLUMP.TREE) {
      const grow = (x, y, a, long, wide, deep) => { const n = Math.ceil(long / 3); for (let i = 0; i < n; i++) { x += Math.cos(a) * 3; y += Math.sin(a) * 3; a += (rng() - 0.5) * 0.26; put(x, y, a, 2.4, wide, 96 + rng() * 60); if (deep && rng() < 0.42) grow(x, y, a + (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 0.5), long * 0.58, Math.max(0.55, wide * 0.68), deep - 1); } };
      for (let i = 0; i < 7; i++) grow(64 + (rng() - 0.5) * 22, 64 + (rng() - 0.5) * 22, i * 0.8976 + k, 46, 1.5, 3);
    }
  }
  // the whole trees, in their squares from edge to edge: the foot of the stem at the lower one
  for (let k = CLUMP.TREE; k < ACROSS * DOWN; k++) {
    const ox = (k % ACROSS) * TILE, oy = Math.floor(k / ACROSS) * TILE, put = (x, y, a, long, wide, light) => { if (x > long && x < 127 - long && y > long && y < 128 - long * 0.5) strokes.push([ox + x, oy + y, a, long, wide, Math.max(0, Math.min(255, light))]); };
    if (k < CLUMP.SPRUCE) {
      for (let y = 88; y < 127; y += 1.5) put(64 + Math.sin(y * 0.09 + k) * 1.5, y, 1.57, 2, 2.6 - (127 - y) * 0.02, 34);
      // masses of leaves about an egg, each with its own light side above and its shade below; the lowest and hindmost first
      const n = 17 + (k % 4) * 3, tall = [0.92, 1.0, 0.86, 0.96][k % 4], masses = Array.from({ length: n }, (_, i) => { const a = i * 2.399 + k * 1.3, r = Math.sqrt((i + 0.4) / n); return [64 + Math.cos(a) * r * 41, 52 + Math.sin(a) * r * 38 * tall, 13 + 7 * rng(), rng()]; }).sort((p, q) => q[1] - p[1] + (p[3] - q[3]) * 30);
      for (const [x, y, r, own] of masses) for (let i = 0; i < 105; i++) { const a = rng() * 6.283, d = r * Math.sqrt(rng()), dx = Math.cos(a) * d, dy = Math.sin(a) * d * 0.86; put(x + dx, y + dy, rng() * 3.14, 1.7 + 1.3 * rng(), 1.1 + 0.7 * rng(), 92 + 62 * own - dy * 5.6 - (y - 50) * 1.0 + (rng() - 0.5) * 44); }
    } else if (k < CLUMP.BARE) {
      for (let y = 6; y < 127; y += 1.5) put(64, y, 1.57, 1.6, 0.9 + y * 0.012, 36);
      for (let row = 0; row < 21; row++) { const t = row / 20, y = 4 + t * 108, half = 3 + 55 * t ** 0.86; for (let i = 0; i < 16 + 60 * t; i++) { const s = rng() * 2 - 1, x = 64 + s * half * (0.86 + 0.24 * Math.sin(row * 2.1 + (s > 0 ? k : 2))); put(x, y + Math.abs(s) * 7 + rng() * 4, 1.5708 - s * 0.85 + (rng() - 0.5) * 0.4, 2.6 + 2.4 * rng(), 0.9 + 0.5 * rng(), 78 + 78 * rng() * (1 - Math.abs(s) * 0.4) - (row % 2) * 18 - t * 10); } }
    } else {
      // (its twigs end in a round crown, not at the edge of the square)
      const inside = (x, y) => ((x - 64) / 58) ** 2 + ((y - 56) / 52) ** 2 < 0.88 + 0.09 * Math.sin(Math.atan2(y - 56, x - 64) * 7 + k), grow = (x, y, a, long, wide, deep) => { const steps = Math.ceil(long / 2.4); for (let i = 0; i < steps; i++) { x += Math.cos(a) * 2.4; y += Math.sin(a) * 2.4; a += (rng() - 0.5) * 0.22; if (y < 86 && !inside(x, y)) return; put(x, y, a, 1.9, wide, 92 + rng() * 60); if (deep && i > 2 && rng() < 0.36) grow(x, y, a + (rng() < 0.5 ? -1 : 1) * (0.4 + rng() * 0.5), long * 0.56, Math.max(0.5, wide * 0.62), deep - 1); } };
      for (let y = 78; y < 127; y += 1.5) put(64, y, 1.57, 1.8, 2.2, 70); for (let i = 0; i < 9; i++) grow(64, 92 - Math.abs(i - 4) * -2.2 - i, -1.5708 + (i - 4) * 0.31 + (rng() - 0.5) * 0.12, 84 - Math.abs(i - 4) * 6, 1.4, 3);
    }
  }
  const leaf = (g, [x, y, a, long, wide]) => { g.beginPath(); g.ellipse(x, y, long, wide, a, 0, 6.2832); g.fill(); };
  const light = drawn((g) => { g.fillStyle = 'rgb(84,84,84)'; g.fillRect(0, 0, TILE * ACROSS, TILE * DOWN); for (const s of strokes) { const l = Math.round(s[5]); g.fillStyle = `rgb(${l},${l},${l})`; leaf(g, s); } }), there = drawn((g) => { g.fillStyle = '#fff'; for (const s of strokes) leaf(g, s); });
  const data = new Uint8Array(light.length); for (let i = 0; i < data.length; i += 4) { data[i] = data[i + 1] = data[i + 2] = light[i]; data[i + 3] = there[i + 3]; }
  const t = new THREE.DataTexture(data, TILE * ACROSS, TILE * DOWN); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

/** The clumps of a crown one metre high and wide: `position`: a corner, `card`: the clump's middle and size, `look`: its picture, turn, light and chance. */
function clumps(list) {
  const corner = [], card = [], look = [], index = []; for (const [x, y, z, size, tile, turn, light, chance] of list) { const v = corner.length / 3; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { corner.push(a, b, 0); card.push(x, y, z, size); look.push(tile, turn, light, chance); } index.push(v, v + 1, v + 2, v, v + 2, v + 3); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(corner, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(corner.length), 3));      // (its own is made in the shader; without one three.js would shade it flat)
  g.setAttribute('card', new THREE.Float32BufferAttribute(card, 4)); g.setAttribute('look', new THREE.Float32BufferAttribute(look, 4)); g.setIndex(index); return g;
}
/** A broad crown: an egg of clumps, thick end up, those low and inside darker. */
export function broadClumps(n) {
  const rng = makeRng(611), list = []; for (let k = 0; k < n; k++) {
    const up = 1 - (k + 0.5) / n * 1.62, a = k * 2.39996, flat = Math.sqrt(Math.max(0, 1 - up * up)), out = 0.78 + 0.28 * rng(), y = 0.60 + up * 0.33 * out, r = 0.40 * flat * out * (y < 0.45 ? 0.86 : 1);
    list.push([Math.cos(a) * r, y, Math.sin(a) * r, 0.19 + 0.075 * rng(), k % 4, (rng() - 0.5) * 1.5, 0.56 + 0.56 * Math.max(0, (y - 0.25) / 0.7) + (rng() - 0.5) * 0.36, rng()]);
  } return clumps(list);
}
/** A spruce: boughs in rounds, wide below, one over the other. */
export function spruceClumps(rounds) {
  const rng = makeRng(223), list = []; for (let t = 0; t < rounds; t++) { const y = 0.10 + 0.84 * (t / rounds) ** 0.94, r = 0.42 * (1 - y) ** 0.86, n = Math.max(1, Math.round(5.5 * (1 - y * 0.85))); for (let k = 0; k < n; k++) { const a = (k + t * 0.38) / n * 6.2832 + rng() * 0.3; list.push([Math.cos(a) * r, y, Math.sin(a) * r, 0.10 + 0.15 * (1 - y), 4 + (k + t) % 2, (rng() - 0.5) * 0.35, 0.62 + 0.42 * y + (rng() - 0.5) * 0.24, rng()]); } }
  list.push([0, 0.94, 0, 0.085, 4, 0, 1.1, 0.5]); return clumps(list);
}
/** One square for the whole of a tree. */
export const wholeTree = () => clumps([[0, 0.5, 0, 0.5, 0, 0, 0.95, 0.5]]);
