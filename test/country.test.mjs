// The country in Node: cars keep to their lane and apart, gardens have trees and houses keep clear of them.
//   node test/country.test.mjs
import fs from 'node:fs';
import { measured, carsFor, carAt, onTraced, TRACED, sedan } from '../js/world/cars.js';
import { gardenTrees, roomFor } from '../js/world/west-woods.js';
import { Kit } from '../js/world/ramp.js';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };
const read = (f) => JSON.parse(fs.readFileSync(new URL(`../assets/scenery/${f}.json`, import.meta.url)));
const roads = [...read('approach-roads').roads, ...TRACED], ways = roads.map((r) => measured(r.points)), cars = carsFor(roads);

console.log('\n[V1] Cars');
check('some on every road, in both directions, not a column', cars.length >= 16 && cars.length <= 60 && roads.every((_, r) => [1, -1].every((d) => cars.some((c) => c.road === r && c.dir === d))), `${cars.length} on ${roads.length} roads`);
let side = 0, apart = 1e9;
const away = (p, x, z) => { let best = 1e9, sign = 0; for (let i = 1; i < p.length; i++) { const [ax, az] = p[i - 1], [bx, bz] = p[i], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(x - ax - t * dx, z - az - t * dz); if (d < best) { best = d; sign = Math.sign(dx * (z - az) - dz * (x - ax)); } } return best * sign; };
for (let time = 0; time < 400; time += 13.7) {
  const at = cars.map((c) => carAt(c, ways[c.road], roads[c.road].width, time));
  cars.forEach((c, i) => { const s = ((c.start + time * c.speed) % ways[c.road].length), d = away(roads[c.road].points, at[i][0], at[i][1]) * c.dir; if (s > 12 && s < ways[c.road].length - 12 && !(d > 0.6 && d < 2.6)) side++; for (let j = 0; j < i; j++) if (cars[j].road === c.road && cars[j].dir === c.dir) apart = Math.min(apart, Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1])); });
}
check('each on the right-hand side of its road', side === 0, `${side} times not`);
check('none runs into another', apart > 25, `${apart.toFixed(0)} m at the closest`);
const k = new Kit(); sedan(k); const g = k.build(); g.computeBoundingBox(); const b = g.boundingBox; check('a car is as large as a car', b.max.z - b.min.z > 4 && b.max.z - b.min.z < 5 && b.max.y < 1.6 && b.min.y > -0.02);

check('nothing is planted on the traced road', onTraced(...TRACED[0].points[5]) && !onTraced(TRACED[0].points[5][0] + 40, TRACED[0].points[5][1] + 40));

console.log('\n[V2] Gardens');
const houses = [...read('approach-buildings').buildings, ...read('approach-infill').buildings], aspect = read('tree-variety').species.map((s) => s.aspect), near = (x, z) => houses.some((h) => Math.abs(x - h.x) < 60 && Math.abs(z - h.z) < 60 && Math.hypot(x - h.x, z - h.z) < Math.hypot(h.w, h.d) / 2 + 12);
const trees = gardenTrees(houses, { aspect, blocked: near }), phone = gardenTrees(houses, { aspect, blocked: near, share: 0.45 });
check('trees for most houses, fewer on a phone', trees.length > 1200 && trees.length < 4500 && phone.length < trees.length * 0.75, `${trees.length}, ${phone.length}`);
check('none in a wall, none in an approach\'s way', trees.every((t) => t.h <= roomFor(t.x, t.z) + 0.01 && !(t.x > 1500 && t.x < 3400 && Math.abs(t.z) < 180)));
check('of a garden tree\'s size', trees.every((t) => t.h > 5.5 && t.h < 16 && t.w < 23.6));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
