// Corrects misread words in the flight deck model's lettering (CVD for CMD, NIV for INTV, BARD for BARO …), with
// letters of its own: each is a copy of the same letter elsewhere on the panel, in the size, weight and plane of the word it
// goes into. Afterwards the phone's lettering is baked from it again:
//   node tools/correct-cockpit-lettering.mjs [source.glb] [output.glb] && node tools/prepare-cockpit-labels.mjs
// Running it on a model already corrected changes nothing.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import * as THREE from 'three';

const [input = 'assets/models/737-cockpit.glb', output = input] = process.argv.slice(2);
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);

if (doc.getRoot().getAsset().extras?.lettering === 'corrected') { console.log('Already corrected.'); process.exit(0); }
// Places are those of a front view 1900 wide, 1.6 units of the model across: its left edge at x = -0.85, its top at y = 0.
const U = 1.6 / 1900, u = (x) => (x + 0.85) / U, v = (y) => -y / U;
const all = [], mats = [];
for (const node of doc.getRoot().listNodes()) {
  if (!/^Text/.test(node.getName()) || node.getParentNode()) continue;
  for (const prim of node.getMesh()?.listPrimitives() || []) {
    const p = prim.getAttribute('POSITION'), index = prim.getIndices(), n = p.getCount(), m = new THREE.Matrix4().fromArray(node.getWorldMatrix()), v = new THREE.Vector3(), pos = new Float64Array(n * 3), parent = Int32Array.from({ length: n }, (_, i) => i), same = new Map();
    const root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; }, join = (a, b) => { parent[root(a)] = root(b); };
    for (let i = 0; i < n; i++) { v.fromArray(p.getElement(i, [])).applyMatrix4(m); v.toArray(pos, i * 3); const key = v.toArray().map((q) => Math.round(q * 20000)).join(); if (same.has(key)) join(i, same.get(key)); else same.set(key, i); }
    const idx = Array.from({ length: index.getCount() }, (_, i) => index.getScalar(i)); for (let i = 0; i < idx.length; i += 3) { join(idx[i], idx[i + 1]); join(idx[i], idx[i + 2]); }
    const parts = new Map(), mesh = { node, prim, pos, idx, inverse: m.clone().invert(), gone: new Set(), added: [] }; mats.push(mesh);
    for (let i = 0; i < n; i++) { const r = root(i); if (!parts.has(r)) parts.set(r, { mesh, min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9], points: [], faces: [] }); const c = parts.get(r); c.points.push(i); for (let k = 0; k < 3; k++) { c.min[k] = Math.min(c.min[k], pos[i * 3 + k]); c.max[k] = Math.max(c.max[k], pos[i * 3 + k]); } }
    for (let i = 0; i < idx.length; i += 3) parts.get(root(idx[i])).faces.push(i);
    for (const c of parts.values()) if (c.min[2] > -1.01 && c.max[2] < -0.85 && c.max[2] - c.min[2] < 0.0016 && c.max[0] - c.min[0] < 0.03 && c.max[1] - c.min[1] < 0.03 && c.max[1] - c.min[1] > 0.0008) all.push(c);
  }
}

/** The mark whose box holds a place. */
const find = (x, y) => { const hit = all.filter((c) => !c.gone && u(c.min[0]) <= x && u(c.max[0]) >= x && v(c.max[1]) <= y && v(c.min[1]) >= y).sort((a, b) => (a.max[0] - a.min[0]) - (b.max[0] - b.min[0]))[0]; if (!hit) throw new Error(`No letter at ${x}, ${y}`); return hit; };
/** The plane the marks about a place lie in: z = a x + b y + c. */
function plane(c) {
  const small = (q) => Math.max(q.max[0] - q.min[0], q.max[1] - q.min[1]) < 8 * U, near = all.filter((q) => q.mesh === c.mesh && small(q) && Math.hypot((q.min[0] + q.max[0] - c.min[0] - c.max[0]) / 2, (q.min[1] + q.max[1] - c.min[1] - c.max[1]) / 2) < 14 * U && Math.abs(q.max[2] - c.max[2]) < 0.0003), m = new THREE.Matrix3().set(0, 0, 0, 0, 0, 0, 0, 0, 0), e = m.elements, r = new THREE.Vector3(), x0 = c.min[0], y0 = c.min[1];
  for (const q of near) for (const i of q.points) { const p = [q.mesh.pos[i * 3] - x0, q.mesh.pos[i * 3 + 1] - y0, 1], z = q.mesh.pos[i * 3 + 2]; for (let a = 0; a < 3; a++) { for (let b = 0; b < 3; b++) e[a * 3 + b] += p[a] * p[b]; r.setComponent(a, r.getComponent(a) + p[a] * z); } }
  r.applyMatrix3(m.invert()); return (x, y) => r.x * (x - x0) + r.y * (y - y0) + r.z;
}
const remove = (c) => { c.gone = true; for (const f of c.faces) c.mesh.gone.add(f); };
/** A copy of a letter into a box: its left edge, top and height in the view, on the plane of `like`, in the mesh of that. */
function put(letter, like, left, top, tall, squeeze = 1) {
  const s = tall * U / (letter.max[1] - letter.min[1]), on = plane(letter), to = plane(like), x0 = left * U - 0.85, y0 = -(top + tall) * U;
  like.mesh.added.push({ letter, at: (i) => { const p = letter.mesh.pos, x = p[i * 3], y = p[i * 3 + 1], nx = x0 + (x - letter.min[0]) * s * squeeze, ny = y0 + (y - letter.min[1]) * s; return [nx, ny, to(nx, ny) + (p[i * 3 + 2] - on(x, y)) * s]; } });
}
const wide = (letter, tall, squeeze = 1) => (letter.max[0] - letter.min[0]) / (letter.max[1] - letter.min[1]) * tall * squeeze, left = (c) => u(c.min[0]), right = (c) => u(c.max[0]), top = (c) => v(c.max[1]), tall = (c) => v(c.min[1]) - v(c.max[1]);
const move = (c, by) => { const keep = { ...c }; put(keep, c, left(c) + by, top(c), tall(c)); remove(c); };
/** One letter for another in its place; the letters before and after it (by their places) make room. */
function swap(x, y, letter, { before = [], after = [], squeeze = 1 } = {}) {
  const c = find(x, y), w = wide(letter, tall(c), squeeze), more = w - (right(c) - left(c)), back = after.length && !before.length ? 0 : before.length && !after.length ? more : more / 2, others = [before.map((q) => find(...q)), after.map((q) => find(...q))];
  put(letter, c, left(c) - back, top(c), tall(c), squeeze); others[0].forEach((q) => move(q, -back)); others[1].forEach((q) => move(q, more - back)); remove(c);
}
// letters to copy, by where they stand: of the raised lettering, and of the flat
const M = find(662.4, 148.7), W = find(806.8, 281), O = find(605.4, 153), T = find(665.6, 148.7), H = find(703.6, 154), D = find(621, 153), A = find(801.5, 281), TWO = find(656, 187), G = find(1128, 461.8), FLAT_D = find(1128, 440.5), FLAT_A = find(1128, 490.4);
const SIDE = 680.1;                                // the first officer's panels, from the captain's

swap(960, 138, G);                                                                                                  // HEADINC
for (const x of [1148.6, 1180.6]) { swap(x, 149, M); swap(x, 179, W, { before: [[x - 3.8, 179]], after: [[x + 3.1, 179]], squeeze: 0.86 }); }       // CVD, CVS
for (const [x, y] of [[911.6, 183.8], [1071.6, 182.8]]) {                                                              // SPD NIV, ALT NIV
  const [n, i, w] = [2.2, 5.95, 8.9].map((q) => find(x + q, y + 2.8)), high = tall(n); let edge = x; [n, i, w].forEach(remove);
  for (const q of [i, n, T, w]) { put(q, n, edge, y, high); edge += wide(q, high) + 0.7; }
}
swap(911, 205, H);                                                                                                  // LVL CNG
for (const e of [0, SIDE]) {                                                                                        // both EFIS panels
  swap(621 + e, 153, O); swap(705.2 + e, 147.5, O); swap(616.2 + e, 188.5, find(619.1 + e, 188.5)); swap(702.8 + e, 171.4, FLAT_D);         // RADIO BARD, BARD, AFP, STO
  for (const [x, others] of [[594.2, [599.4, 603]], [628.7, [633.5, 636.3]]]) {                                         // VXR, VPT: a W is wide, and the keys are small
    const own = find(x + e + 1.6, 225), rest = others.map((q) => find(q + e, 225)), high = 3.9, line = [W, ...rest], size = [0.78, 1, 1], total = line.reduce((n, q, k) => n + wide(q, high, size[k]) + 0.3, -0.3); let edge = (left(own) + right(rest[1]) - total) / 2;
    line.forEach((q, k) => { put(q, own, edge, top(own) + 0.25, high, size[k]); edge += wide(q, high, size[k]) + 0.3; }); [own, ...rest].forEach(remove);
  }
  swap(715.5 + e, 190.5, TWO); swap(714.65 + e, 214.5, TWO);                                                         // the right-hand switch is the second receiver's
}
swap(967.5, 332.5, W, { after: [[971, 331]], squeeze: 0.86 });                                                       // VT
swap(1009.8, 306, D); swap(651.4, 383.5, D);                                                                           // OISARM, ARMEO
{ const d = find(814.3, 281), w = wide(A, tall(d)) + 0.6; [[819, 281], [823.3, 281], [826.5, 281], [830, 281]].forEach((q) => move(find(...q), w)); put(A, d, right(d) + 0.45, top(d), tall(d)); }      // DMPER
{ // L NDING GEAR, down the lever's slot: all in one size and step
  const col = [[1128, 425], [1128, 433], [1128, 440.5], [1128.65, 447], [1128, 454.7], [1128, 461.8], [1128, 476], [1127.5, 483], [1128, 490.4], [1128, 497.5]].map((q) => ({ ...find(...q), was: find(...q) })), word = [col[0], FLAT_A, ...col.slice(1, 6), null, ...col.slice(6)], h = 4.8, step = (500 - h - 422.4) / (word.length - 1);
  col.forEach((q) => remove(q.was)); word.forEach((q, k) => { if (q) put(q, col[1], 1128.5 - wide(q, h) / 2, 422.4 + k * step, h); });
}
{ const g = find(1155.1, 579), extra = find(1151.6, 579); move(g, left(extra) - left(g)); remove(extra); }              // OPERATINNG

for (const m of mats) {
  if (!m.gone.size && !m.added.length) continue;
  const { prim, idx } = m, keep = []; for (let i = 0; i < idx.length; i += 3) if (!m.gone.has(i)) keep.push(idx[i], idx[i + 1], idx[i + 2]);
  const before = prim.getAttribute('POSITION').getCount(), more = m.added.reduce((n, a) => n + a.letter.points.length, 0);
  for (const name of prim.listSemantics()) { const acc = prim.getAttribute(name), old = acc.getArray(), grown = new old.constructor(old.length + more * acc.getElementSize()); grown.set(old); acc.setArray(grown); }
  let next = before; const p = new THREE.Vector3();
  for (const { letter, at } of m.added) {
    const from = letter.mesh.prim, number = new Map(letter.points.map((i) => [i, next++]));
    for (const [i, k] of number) for (const name of prim.listSemantics()) { const acc = prim.getAttribute(name), own = from.getAttribute(name); if (name === 'POSITION') acc.setElement(k, p.fromArray(at(i)).applyMatrix4(m.inverse).toArray()); else if (own) acc.setElement(k, own.getElement(i, [])); }
    for (const f of letter.faces) for (let k = 0; k < 3; k++) keep.push(number.get(letter.mesh.idx[f + k]));
  }
  prim.getIndices().setArray(new Uint32Array(keep)); console.log(m.node.getName(), 'letters put', m.added.length, 'marks taken', new Set([...m.gone]).size, 'triangles');
}
doc.getRoot().getAsset().extras = { ...doc.getRoot().getAsset().extras, lettering: 'corrected' };
await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 16 }));      // (packed as it was)
await io.write(output, doc); console.log(output);

// The phone's compact model has no lettering of its own, it is laid over it as a picture (prepare-cockpit-labels.mjs), but for
// some that was joined to another part: that was printed twice, once blurred. It is taken out.
if (input === output) {
  const file = 'assets/models/737-cockpit-low.glb', low = await io.read(file), boxes = all.filter((c) => Math.max(c.max[0] - c.min[0], c.max[1] - c.min[1]) < 9 * U).map((c) => [left(c), right(c), top(c), v(c.min[1]), c.min[2], c.max[2]]), q = [0, 1, 2].map(() => new THREE.Vector3()); let taken = 0;
  for (const node of low.getRoot().listNodes()) for (const prim of node.getMesh()?.listPrimitives() || []) {
    if (prim.getMaterial()?.getName() !== 'Material.048') continue; const p = prim.getAttribute('POSITION'), index = prim.getIndices(), m = new THREE.Matrix4().fromArray(node.getWorldMatrix()), keep = [];
    for (let i = 0; i < index.getCount(); i += 3) {
      const at = [0, 1, 2].map((k) => index.getScalar(i + k)); at.forEach((n, k) => q[k].fromArray(p.getElement(n, [])).applyMatrix4(m)); const x = q.map((w) => u(w.x)), y = q.map((w) => v(w.y)), box = [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)];
      if (boxes.some((b) => q.every((w) => w.z > b[4] - 0.0004 && w.z < b[5] + 0.0004) && box[0] > b[0] - 0.12 && box[1] < b[1] + 0.12 && box[2] > b[2] - 0.12 && box[3] < b[3] + 0.12)) taken++; else keep.push(...at);
    }
    if (keep.length < index.getCount()) prim.getIndices().setArray(new Uint32Array(keep));
  }
  await low.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 15 })); await io.write(file, low); console.log(file, taken, 'triangles taken');
}
