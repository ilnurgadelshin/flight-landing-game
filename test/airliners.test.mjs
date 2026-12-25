// The other airliners' paint (js/world/airliner-paint.js) in Node: every part of the two models is known for what it is, the same
// on both sides, with what is painted on it lying where it should; and an airline of its own for each on the radio.
//   node test/airliners.test.mjs
import fs from 'node:fs';
import * as THREE from 'three';
import { AIRLINES, FRAME, PART, airframe, partOf } from '../js/world/airliner-paint.js';
import { FLEET } from '../js/traffic.js';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };

/** The one mesh of a .glb, placed as js/world/scenery-models.js places it. */
function model(type, length) {
  const d = fs.readFileSync(new URL(`../assets/models/${type}.glb`, import.meta.url)), size = d.readUInt32LE(12), j = JSON.parse(d.subarray(20, 20 + size)), bin = 28 + size, prim = j.meshes[0].primitives[0], node = j.nodes.find((q) => q.mesh !== undefined);
  const read = (i, Kind) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], n = { SCALAR: 1, VEC3: 3 }[a.type], from = bin + (v.byteOffset || 0) + (a.byteOffset || 0), bytes = Kind.BYTES_PER_ELEMENT, step = v.byteStride || n * bytes, out = new Kind(a.count * n); for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = Kind === Float32Array ? d.readFloatLE(from + k * step + c * bytes) : bytes === 2 ? d.readUInt16LE(from + k * step + c * bytes) : d.readUInt32LE(from + k * step + c * bytes); return out; };
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(read(prim.attributes.POSITION, Float32Array), 3)); g.setAttribute('normal', new THREE.BufferAttribute(read(prim.attributes.NORMAL, Float32Array), 3)); g.setIndex(new THREE.BufferAttribute(read(prim.indices, j.accessors[prim.indices].componentType === 5123 ? Uint16Array : Uint32Array), 1));
  const mesh = new THREE.Mesh(g); if (node.rotation) mesh.quaternion.fromArray(node.rotation); if (node.scale) mesh.scale.fromArray(node.scale); const scene = new THREE.Group(), centered = new THREE.Group(); scene.add(mesh); centered.add(scene);
  const s = new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3()); scene.scale.multiplyScalar(length / Math.max(s.x, s.z)); const b = new THREE.Box3().setFromObject(scene), c = b.getCenter(new THREE.Vector3()); scene.position.sub(new THREE.Vector3(c.x, b.min.y, c.z)); scene.position.y += 1.35; if (s.x > s.z) centered.rotation.y = Math.PI / 2; centered.updateMatrixWorld(true); return mesh;
}

console.log('\n[A1] Airlines');
check('each aircraft on the radio wears an airline of its own, and there is the airport\'s', Object.keys(FLEET).every((id) => AIRLINES[id]) && AIRLINES.westhaven && new Set(Object.values(AIRLINES).map((a) => a.second)).size === Object.keys(AIRLINES).length);

for (const [type, length] of [['B737', 39.5], ['A320', 37.6]]) {
  console.log(`\n[A2] ${type}`);
  const g = airframe(type, model(type, length)), p = g.attributes.position, part = g.attributes.part, f = FRAME[type], area = Array(6).fill(0), side = [Array(6).fill(0), Array(6).fill(0)], box = Array.from({ length: 6 }, () => new THREE.Box3()), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); let mixed = 0;
  for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2); const k = part.getX(i); if (part.getX(i + 1) !== k || part.getX(i + 2) !== k) mixed++; for (const v of [a, b, c]) box[k].expandByPoint(v); const x = (a.x + b.x + c.x) / 3, s = b.clone().sub(a).cross(c.clone().sub(a)).length() / 2; area[k] += s; side[x < 0 ? 0 : 1][k] += s; }
  const near = (v, w, by) => Math.abs(v - w) < by;
  check('nose forward, on its wheels, of its real length', near(box[PART.BODY].min.z, -length / 2, 0.1) && near(g.boundingBox?.min.y ?? new THREE.Box3().setFromBufferAttribute(p).min.y, 1.35, 0.05), `${box[PART.BODY].min.z.toFixed(2)} m`);
  check('every triangle is one part, every part is there', mixed === 0 && area.every((v) => v > 2), area.map((v) => v.toFixed(0)).join(' '));
  check('the same on both sides', side[0].every((v, k) => k === PART.FIN || near(v, side[1][k], 0.03 * v + 0.6)), side.map((s) => s.map((v) => v.toFixed(0)).join(' ')).join(' | '));
  check('the body is the tube and no more; the fin and the engines are theirs', box[PART.BODY].max.x < 2.6 && box[PART.BODY].max.y < f.YC + f.R + 1.2 && box[PART.FIN].min.z > 7 && box[PART.FIN].max.x < 0.9 && box[PART.ENGINE].min.y < 1.6 && box[PART.ENGINE].max.x < f.EX[1] + f.ER * 1.3, box.map((q) => `to ${q.max.x.toFixed(1)} ${q.max.y.toFixed(1)}`).join(', '));
  check('windows between the doors, doors on the tube', f.W0 > f.DOORS[0] + 0.7 && f.W1 < f.DOORS[1] - 0.7 && f.DOORS.every((z) => partOf(type, f.R * 0.98, f.YC + f.V0 * 0.5, z) === PART.BODY) && partOf(type, 0, f.YC, -length / 2 + 0.2) === PART.BODY);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
