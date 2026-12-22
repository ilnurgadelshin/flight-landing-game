// What a frame may cost, in Node: whose turn it is among the flight deck's displays, meshes drawn as one, and
// when the cabin's shadow is drawn again. (What it costs in the page: E16 of test/e2e.mjs.)
//   node test/frame-cost.test.mjs
import * as THREE from 'three';
import { mergeStill, largeTriangles, CabinShadow } from '../js/world/static-batch.js';
import fs from 'node:fs';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };

console.log('\n[C1] The displays take turns');
{
  // (the class alone: the flight deck itself needs a page)
  const src = fs.readFileSync(new URL('../js/cockpit/cockpit.js', import.meta.url), 'utf8'), a = src.indexOf('const DISPLAY_HZ'), b = src.indexOf('export class Cockpit');
  const { DisplayTurns, DISPLAY_HZ } = await import('data:text/javascript,' + encodeURIComponent(src.slice(a, b).replace('const DISPLAY_HZ', 'export const DISPLAY_HZ')));
  for (const [kind, fps] of [['computer', 60], ['phone', 60], ['phone', 40], ['computer', 144]]) {
    const hz = DISPLAY_HZ[kind], T = new DisplayTurns(hz), n = {}, gap = {}, last = {}; let first = 0, seen = new Set();
    for (let i = 0; i < fps * 20; i++) { const k = T.next(1 / fps); if (!k) continue; if (seen.size < 5) { seen.add(k); first = i + 1; } n[k] = (n[k] || 0) + 1; if (i > fps) gap[k] = Math.max(gap[k] || 0, (i - (last[k] ?? i)) / fps); last[k] = i; }
    const total = Object.values(n).reduce((x, y) => x + y, 0) / 20;
    check(`${kind} at ${fps} frames a second: each near its rate, one in a frame, all shown within five frames`, Object.keys(hz).every((k) => n[k] / 20 > hz[k] * 0.75 && n[k] / 20 < hz[k] * 1.1 + 0.2 && gap[k] < 2.2 / hz[k]) && first === 5 && total <= fps, Object.entries(n).map(([k, v]) => `${k} ${(v / 20).toFixed(0)}/s`).join(', '));
  }
  const T = new DisplayTurns(DISPLAY_HZ.phone); for (let i = 0; i < 100; i++) T.next(1 / 60); T.now('nd'); check('one that the pilot has just turned comes first', T.next(1 / 60) === 'nd');
  check('without the other power only the standby instruments', new Set(Array.from({ length: 60 }, () => T.next(1 / 30, ['standby']))).size === 2);
  check('copies a second: 59 on a computer, 26 on a phone, from more than 150', Object.values(DISPLAY_HZ.computer).reduce((x, y) => x + y) === 59 && Object.values(DISPLAY_HZ.phone).reduce((x, y) => x + y) === 26);
}

console.log('\n[C2] Meshes drawn as one');
{
  const parent = new THREE.Group(), grey = new THREE.MeshStandardMaterial(), red = new THREE.MeshStandardMaterial(), list = [];
  for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(i % 2 ? new THREE.BoxGeometry(1, 2, 3) : new THREE.CylinderGeometry(1, 1, 2, 8), i < 7 ? grey : red); m.position.set(i * 10, 1, -i); m.rotation.y = i; m.castShadow = true; parent.add(m); list.push(m); }
  const other = new THREE.Mesh(new THREE.BoxGeometry(), grey); parent.add(other);
  const box = () => new THREE.Box3().setFromObject(parent), tris = () => { let n = 0; parent.traverse((o) => { if (o.isMesh) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); return n; };
  parent.updateMatrixWorld(true); const b0 = box(), t0 = tris(), out = mergeStill(parent, list, 'Masts'); parent.updateMatrixWorld(true); const b1 = box();
  check('one mesh for each material, the rest left alone', out.length === 2 && parent.children.length === 3 && parent.children.includes(other) && out.every((m) => m.castShadow && m.name === 'Masts'));
  check('in the same places, with every triangle', b0.min.distanceTo(b1.min) < 1e-4 && b0.max.distanceTo(b1.max) < 1e-4 && tris() === t0, `${t0} triangles`);
  const g = new THREE.PlaneGeometry(4, 1, 4, 1); const p = g.attributes.position; p.setX(4, 1.1); p.setX(9, 1.1); // the last column 0.1 m wide
  const far = largeTriangles(g, 0.2); check('from far away: the large faces only, with only their own corners', far.index.count / 3 === 6 && far.attributes.position.count === 8 && !!far.attributes.uv && !!far.attributes.normal, `${g.index.count / 3} → ${far.index.count / 3} triangles`);
}

console.log('\n[C3] The cabin\'s shadow');
{
  const light = new THREE.DirectionalLight(); light.castShadow = true; light.shadow.map = {}; const S = new CabinShadow(light), root = new THREE.Object3D(), sun = new THREE.Vector3(0.3, 0.5, -0.8).normalize(), eye = new THREE.Vector3(), parts = [0, 0, 0];
  let x = 5000, turn = 0; const point = new THREE.Vector3(0.4, -0.3, -0.9);   // a place on the panel, in the aircraft
  const frame = () => {
    root.position.set(x, 300, 20); root.rotation.set(0.02, turn, 0.01); root.updateMatrixWorld(true); eye.set(-0.5, 0.1, 0).applyMatrix4(root.matrixWorld);
    S.before(root, sun, eye, parts); const drew = light.shadow.needsUpdate;
    if (drew) { light.position.copy(eye).addScaledVector(sun, 12); light.target.position.copy(eye); light.updateMatrixWorld(); light.target.updateMatrixWorld(); light.shadow.updateMatrices(light); light.shadow.needsUpdate = false; }   // (what the renderer does)
    S.after(root); return drew;
  };
  const where = () => point.clone().applyMatrix4(root.matrixWorld).applyMatrix4(light.shadow.matrix);
  check('drawn at first', frame()); const w0 = where(); let drawn = 0, off = 0;
  for (let i = 0; i < 150; i++) { x -= 1.2; if (frame()) drawn++; off = Math.max(off, where().distanceTo(w0)); }
  check('flying straight: not again, and it stays with the aircraft', drawn === 0 && off < 1e-5, `${off.toExponential(1)} of the map after 180 m`);
  drawn = 0; for (let i = 0; i < 60; i++) { turn += 0.03 / 60 * 3; if (frame()) drawn++; } check('in a turn: a few times a second', drawn >= 5 && drawn <= 30, `${drawn} in a second at 5° a second`);
  root.visible = false; S.stale = true; frame(); root.visible = true; check('a map drawn while the flight deck was hidden is not kept', frame());
  frame(); parts[1] = 0.3; frame(); check('a lever moved: again', S.age === 0 || frame()); drawn = 0; for (let i = 0; i < 400; i++) if (frame()) drawn++; check('and every three seconds in any case', drawn === 2);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
