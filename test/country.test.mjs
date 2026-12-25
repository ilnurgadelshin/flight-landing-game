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

console.log('\n[V3] The woods on the ridges');
{ // (js/world/west-hills.js: the same rule for the ground's colour and for the trees)
  const { hillTrees, wooded } = await import('../js/world/west-hills.js'), { TERRAIN } = await import('../js/physics/terrain.js'), h = TERRAIN.heightAt, blocks = await hillTrees(() => true, 0.25, null, { x0: -6800, x1: 13600, z0: -5100, z1: 5100 });
  let n = 0, off = 0, high = 0, open = 0, field = 0, first = 0; for (const b of blocks) for (let i = 0; i < b.n; i++) {
    const x = b.x + b.place[i * 4] * 0.1, y = b.y + b.place[i * 4 + 1] * 0.1, z = b.z + b.place[i * 4 + 2] * 0.1, tall = b.tree[i * 4 + 1] / 5, out = Math.abs(x) - 1500; n++;
    if (Math.abs(y + 0.4 - h(x, z)) > 0.35) off++; if (out > 0 && Math.abs(z) < 250 + out * 0.09 && y + tall > 15 + out * Math.tan(3 * Math.PI / 180) - 30) high++; if (Math.abs(x) < 2300 && Math.abs(z) < 900) field++; if (i < b.n * 0.1) first++;
    if (n % 40 === 0 && wooded(x, z, h(x, z), Math.hypot(h(x + 24, z) - h(x - 24, z), h(x, z + 24) - h(x, z - 24)) / 48) < 0.3) open++;
  }
  check('forest on the hills: standing on the ground where the ground is coloured as a wood, none about the airport', n > 40000 && off === 0 && open === 0 && field === 0, `${n} of a quarter; ${off}, ${open}, ${field}`);
  check('all of them 30 m and more below a glide path of 3 degrees', high === 0, `${high}`);
  check('none on low, level land; clearings on the level tops', wooded(4000, 2000, 5, 0.02) === 0 && wooded(4000, 2000, 20, 0.02) === 0 && wooded(0, 0, 90, 0.3) === 0 && [...Array(400)].some((_, i) => wooded(5000 + i * 90, 3000, 120, 0.02) < 0.05) && [...Array(400)].every((_, i) => wooded(5000 + i * 90, 3000, 120, 0.2) > 0.95));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
