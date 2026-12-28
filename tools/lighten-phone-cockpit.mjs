// Usage: node tools/lighten-phone-cockpit.mjs [input.glb] [output.glb]     (after prepare-cockpit.mjs; default: the phone's asset in place)
// The phone's flight deck without what a phone cannot show. Its switches and knobs had bevels of a tenth of a millimetre:
// 270,000 of its 428,000 triangles, drawn twice a frame, for edges a third of a pixel wide. From the pilot's eye one pixel
// of a phone is 0.6 mm at the main panel and more above and behind. So every part is simplified until its surface has moved by
// that much where it stands, and no further. Shapes that are seen against the sky (the shell, the window frames) are left as they are.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import path from 'node:path';

const file = process.argv[2] || 'assets/models/737-cockpit-low.glb', output = process.argv[3] || file;
const EYE = [-0.408, 0.03, -0.085], PIXEL = 0.00085, FLOOR = 0.0004;        // (radians a pixel; metres that are allowed anywhere)
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const document = await io.read(file); await document.transform(dequantize());
const triangles = () => document.getRoot().listMeshes().reduce((a, m) => a + m.listPrimitives().reduce((b, p) => b + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0);
const KEEP = /^(Material\.014|Material\.008)$/, before = triangles();

for (const node of document.getRoot().listNodes()) for (const p of node.getMesh()?.listPrimitives() || []) {
  if (KEEP.test(p.getMaterial()?.getName()) || !p.getIndices()) continue;
  const index = new Uint32Array(p.getIndices().getArray()), at = p.getAttribute('POSITION'), n = at.getCount(), m = node.getWorldMatrix(); if (index.length < 1500) continue;
  const local = new Float32Array(n * 3), world = new Float32Array(n * 3), more = new Float32Array(n * 4), normal = p.getAttribute('NORMAL'), shade = p.getAttribute('COLOR_0'), v = [], q = [], c = [];
  for (let i = 0; i < n; i++) { at.getElement(i, v); local.set(v, i * 3); for (let k = 0; k < 3; k++) world[i * 3 + k] = m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k]; normal.getElement(i, q); more.set(q, i * 4); more[i * 4 + 3] = shade ? shade.getElement(i, c)[0] : 1; }
  // the parts that hang together (by place: a seam between two faces does not divide a knob)
  const spot = new Map(), root = new Int32Array(n), find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  for (let i = 0; i < n; i++) { const k = `${Math.round(world[i * 3] * 2e4)},${Math.round(world[i * 3 + 1] * 2e4)},${Math.round(world[i * 3 + 2] * 2e4)}`; root[i] = spot.has(k) ? spot.get(k) : i; if (!spot.has(k)) spot.set(k, i); }
  for (let i = 0; i < index.length; i += 3) { const a = find(index[i]); root[find(index[i + 1])] = a; root[find(index[i + 2])] = a; }
  const parts = new Map(); for (let i = 0; i < index.length; i += 3) { const r = find(index[i]); if (!parts.has(r)) parts.set(r, []); parts.get(r).push(index[i], index[i + 1], index[i + 2]); }
  const out = [];
  for (const list of parts.values()) {
    let near = Infinity; for (const i of list) near = Math.min(near, Math.hypot(world[i * 3] - EYE[0], world[i * 3 + 1] - EYE[1], world[i * 3 + 2] - EYE[2]));
    const error = Math.max(FLOOR, near * PIXEL);
    const [less] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(list), world, 3, more, 4, [0.0006, 0.0006, 0.0006, 0.003], null, 0, error, ['ErrorAbsolute', 'Permissive', 'Prune', 'Sparse']);
    for (const i of less) out.push(i);
  }
  p.getIndices().setArray(new Uint32Array(out));
}
await document.transform(prune({ keepExtras: true, keepAttributes: true }), weld(), prune({ keepExtras: true }), meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 15 }));
await io.write(output, document); console.log(`${path.basename(output)}: ${Math.round(before)} → ${Math.round(triangles())} triangles`);
