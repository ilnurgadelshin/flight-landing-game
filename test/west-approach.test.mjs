// The approach to runway 09, in Node: its woods and hedgerows keep clear of the aircraft's path and the lights,
// and the compressed ground photographs of a phone are complete.
//   node test/west-approach.test.mjs
import fs from 'node:fs';
import { westWoods, westClear, roomFor, WOODS } from '../js/world/west-woods.js';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };
const aspect = JSON.parse(fs.readFileSync(new URL('../assets/scenery/tree-variety.json', import.meta.url))).species.map((s) => s.aspect);

console.log('\n[W1] Woods under the approach from the west');
const all = westWoods({ aspect, blocked: (x, z) => x > -1500 || !westClear(x, z) }), phone = westWoods({ aspect, blocked: (x, z) => x > -1500 || !westClear(x, z), sparser: 1.12 });
check('thousands of trees, fewer on a phone', all.length > 4000 && all.length < 9000 && phone.length < all.length && phone.length > 3000, `${all.length}, ${phone.length}`);
check('the same every time', JSON.stringify(westWoods({ aspect, blocked: () => false }).slice(0, 50)) === JSON.stringify(westWoods({ aspect, blocked: () => false }).slice(0, 50)));
check('none within 60 m of the approach lights\' line', all.every((t) => t.x < -2750 || Math.abs(t.z) >= 60));
// 3° to a point 305 m past the threshold at x = -1500; within a localizer's half scale of the centreline
const worst = Math.min(...all.filter((t) => Math.abs(t.z) < 60 + (-1500 - t.x) * 0.03).map((t) => (-1500 - t.x + 305) * Math.tan(3 * Math.PI / 180) - t.h));
check('the glide path passes well above every tree near it', worst > 12, `${worst.toFixed(0)} m at the closest`);
check('nothing near the end of the runway or the taxiway', all.every((t) => westClear(t.x, t.z)) && !westClear(-1700, 0) && !westClear(-1700, 135));
check('every tree has a kind that exists and a sensible size', all.every((t) => aspect[t.row] > 0 && t.h > 2 && t.h < 21 && t.w > 0.5 && t.w <= 23.5 && t.h <= roomFor(t.x, t.z) + 0.01));
check('traced outlines are areas, not lines', WOODS.every(([p]) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return Math.abs(a / 2) > 1e4; }));

console.log('\n[W2] A phone\'s ground photographs');
const dir = new URL('../assets/scenery/', import.meta.url), size = (f) => { try { return fs.statSync(new URL(f, dir)).size; } catch (e) { return 0; } };
const { tiles } = JSON.parse(fs.readFileSync(new URL('detail/manifest.json', dir))), of = (runway) => tiles.filter((t) => t.runway === runway).reduce((n, t) => n + size(`detail/${t.id}.ktx2`), 0) / 1e6;
const magic = (f) => fs.readFileSync(new URL(f, dir)).subarray(1, 7).toString() === 'KTX 20';
check('every tile and every wide photograph has its compressed copy', tiles.every((t) => magic(`detail/${t.id}.ktx2`)) && ['region', 'approach', 'airport', 'final-approach'].every((n) => magic(`${n}.ktx2`)));
const wide = ['region', 'approach', 'airport', 'final-approach'].reduce((n, f) => n + size(`${f}.ktx2`), 0) / 1e6;
check('at most 24 MB to download for one approach', of('27') + wide < 24 && of('09') + wide < 24, `27: ${of('27').toFixed(1)}, 09: ${of('09').toFixed(1)}, wide ${wide.toFixed(1)} MB`);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
