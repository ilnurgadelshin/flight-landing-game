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
    if (tall > 6 && n % 40 === 0 && wooded(x, z, h(x, z), Math.hypot(h(x + 24, z) - h(x - 24, z), h(x, z + 24) - h(x, z - 24)) / 48) < 0.3) open++;
  }
  check('forest on the hills: standing on the ground where the ground is coloured as a wood, none about the airport', n > 40000 && off === 0 && open === 0 && field === 0, `${n} of a quarter; ${off}, ${open}, ${field}`);
  check('all of them 30 m and more below a glide path of 3 degrees', high === 0, `${high}`);
  check('none on low, level land; clearings on the level tops', wooded(4000, 2000, 5, 0.02) === 0 && wooded(4000, 2000, 20, 0.02) === 0 && wooded(0, 0, 90, 0.3) === 0 && [...Array(400)].some((_, i) => wooded(5000 + i * 90, 3000, 120, 0.02) < 0.05) && [...Array(400)].every((_, i) => wooded(5000 + i * 90, 3000, 120, 0.2) > 0.95));
}

console.log('\n[V4] Fields, hedges and the woods between them');
{ // (js/world/fields.js; assets/scenery/fields.json is made by tools/prepare-fields.py)
  const { layOut, points, buildFields, cutToLand, coverMap } = await import('../js/world/fields.js'), { hedgesOf, hillTrees } = await import('../js/world/west-hills.js'), { sceneryGroundHeight } = await import('../js/world/scenery-ground.js'), { fields, cover } = read('fields');
  const ring = (r) => Math.abs(points(r).reduce((a, p, i, l) => { const q = l[(i + 1) % l.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2, tri = (a, b, c) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
  let odd = 0, all = 0; for (const f of fields) { const { corners, index } = layOut(f); let a = 0; for (let i = 0; i < index.length; i += 3) a += tri(corners[index[i]], corners[index[i + 1]], corners[index[i + 2]]); all += a; if (f.p && Math.abs(a - ring(f.p[0]) + f.p.slice(1).reduce((s, r) => s + ring(r), 0)) > 0.02 * a + 20) odd++; }
  check('nearly every field is filled by its triangles, once', fields.length > 700 && odd <= fields.length * 0.005, `${fields.length} fields, ${Math.round(all / 1e4)} ha; ${odd} not`);
  let pieces = 0; cutToLand([[10, 10, 0, 0, 0], [190, 20, 180, 10, 9], [60, 170, 50, 160, 4]], 62.5, (p) => { for (let i = 1; i < p.length - 1; i++) pieces += tri(p[0], p[i], p[i + 1]); });
  check('cut along the land\'s triangles nothing is lost or doubled', Math.abs(pieces - tri([10, 10], [190, 20], [60, 170])) < 0.01, pieces.toFixed(1));
  for (const low of [false, true]) {
    const { squares, bales } = await buildFields(fields.filter((_, i) => i % 5 === 0), low); let off = 0, down = 0, n = 0;
    for (const s of squares) for (let i = 0; i < s.index.length; i += 3) { const p = s.index.slice(i, i + 3).map((k) => [s.position[k * 3] + s.x, s.position[k * 3 + 2] + s.z, s.position[k * 3 + 1]]), mid = [0, 1, 2].map((k) => (p[0][k] + p[1][k] + p[2][k]) / 3); n++; if (Math.abs(sceneryGroundHeight(mid[0], mid[1], low) - mid[2]) > 0.03) off++; const up = (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]) - (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]), side = Math.max(...[0, 1, 2].map((k) => Math.hypot(p[k][0] - p[(k + 1) % 3][0], p[k][1] - p[(k + 1) % 3][1]))); if (up < -0.02 * side) down++;       // (corners are joined to 2 cm: slivers thinner than that aside)
      }
    check(`they lie in the land as it is drawn, facing up (${low ? 'low' : 'high'})`, off <= n * 0.001 && down === 0 && bales.length > 100, `${n} triangles; ${off}, ${down}; ${bales.length} bales`);
  }
  // the land's squares are larger west of x = -10000 and south of z = 5000: a field there follows those, and none reaches across
  const { cutToPatches } = await import('../js/world/fields.js'), { sceneryGroundCell } = await import('../js/world/scenery-ground.js');
  let bad = 0, whole = 0; const across = [[-10310, 4700, 0, 0, 0], [-9650, 4760, 0, 0, 0], [-9900, 5390, 0, 0, 0]]; for (const low of [false, true]) cutToPatches(across, low, (p) => {
    const mid = [0, 1].map((k) => p.reduce((q, v) => q + v[k], 0) / p.length), c = sceneryGroundCell(...mid, low); for (let i = 1; i < p.length - 1; i++) whole += tri(p[0], p[i], p[i + 1]); if (p.some((v) => v[0] < c.x - 0.01 || v[0] > c.x + c.step + 0.01 || v[1] < c.z - 0.01 || v[1] > c.z + c.step + 0.01)) bad++; });
  check('and where the land\'s squares change size', bad === 0 && Math.abs(whole - 2 * tri(...across)) < 0.01, `${bad} pieces across`);
  let crack = 0; for (const low of [false, true]) for (let t = -9990; t < 19990; t += 61) for (const [x, z, dx, dz] of [[t, 5000, 0, 1], [t, -15000, 0, 1], [-10000, Math.max(-14990, Math.min(4990, t)), 1, 0]]) { crack = Math.max(crack, Math.abs(sceneryGroundHeight(x + dx * 0.01, z + dz * 0.01, low) - sceneryGroundHeight(x - dx * 0.01, z - dz * 0.01, low))); }
  check('and the land itself has no crack there', crack < 0.05, `${crack.toFixed(3)} m at the most`);
  const outer = fields.filter((f) => { const [x, z] = points(f.p ? f.p[0] : f.s[0])[0]; return x < -4000 || x > 10000 || Math.abs(z) > 4000; });
  check('farmland goes on beyond the fine photographs, on every side', outer.length > 1000 && [(x) => x < -9000, (x) => x > 11000, (x, z) => z < -6000, (x, z) => z > 4500].every((side) => outer.filter((f) => side(...points(f.p ? f.p[0] : f.s[0])[0])).length > 20), `${outer.length} of ${fields.length}`);
  const spots = fields.flatMap((f) => (f.p ? points(f.p[0]) : f.s.flatMap(points))), at = coverMap(cover), hedges = hedgesOf(fields);
  check('no field on the airfield or a road', spots.every(([x, z]) => Math.abs(x) > 1870 || z < -430 || z > 670) && read('approach-roads').roads.every((r) => r.points.every(([x, z]) => at(x, z) !== 2 || !spots.some((p) => Math.hypot(p[0] - x, p[1] - z) < 1.5))));
  check('hedges: many, low, none about the runway or on the last of an approach', hedges.length > 8000 && hedges.every(([x, z, h]) => h <= 13 && !(Math.abs(x) < 2500 && Math.abs(z) < 900) && !(Math.abs(x) < 4200 && Math.abs(z) < 90)), `${hedges.length}`);
  const blocks = await hillTrees(() => true, 1, null, { x0: 1700, x1: 5100, z0: -1700, z1: 1700 }, at, hedges); let trees = 0, inField = 0, high = 0; for (const b of blocks) for (let i = 0; i < b.n; i++) { const x = b.x + b.place[i * 4] * 0.1, y = b.y + b.place[i * 4 + 1] * 0.1, z = b.z + b.place[i * 4 + 2] * 0.1, tall = b.tree[i * 4 + 1] / 5; trees++; if (tall > 9.9 && at(x, z) === 2) inField++; if (Math.abs(z) < 250 + (x - 1500) * 0.09 && y + tall > 15 + (x - 1500) * Math.tan(3 * Math.PI / 180) - 20) high++; }
  check('woods where the photographs have them: not in the fields, 20 m and more below the glide path', trees > 5000 && inField < trees * 0.02 && high === 0, `${trees} on 11 km²; ${inField}, ${high}`);
}

console.log('\n[V6] The town west of the airport, the villages, farms and roads');
{ // (js/world/country.js; assets/scenery/country.json is made by tools/prepare-country.py)
  const { unpack, taken, gardens, buildGround, buildHouses, plainShades, HOUSE, TOWN } = await import('../js/world/country.js'), { sceneryGroundHeight } = await import('../js/world/scenery-ground.js'), { Shade } = await import('../js/alps/shade.js'), { countryLamps, TOWNS } = await import('../js/world/night-lights.js');
  const data = unpack(JSON.parse(fs.readFileSync('assets/scenery/country.json'))), { houses, streets } = data, blocks = taken(data), old = [...read('approach-buildings').buildings], at = (x, z) => sceneryGroundHeight(x, z, false);
  const turn = (r) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
  check('its houses are there, each with its outside outside', houses.length > 8000 && houses.filter((b) => b.kind === HOUSE.BARN).length > 800 && houses.filter((b) => b.kind === HOUSE.SILO).length > 200 && houses.every((b) => b.ring.length > 3 && turn(b.ring) < 0 && b.w > 1.5 && b.d > 1.5 && b.eaves >= 2.4 && b.eaves < 19), `${houses.length}; ${streets.length} streets`);
  check('none stands in one of the older ones', houses.every((b) => b.x < -3560 || b.x > 9960 || Math.abs(b.z) > 3860 || old.every((o) => Math.hypot(o.x - b.x, o.z - b.z) > 6)));
  check('no road crosses the airport or its approach lights', streets.every((q) => q.points.every(([x, z]) => !(Math.abs(x) < 2100 && z > -580 && z < 820) && !(x > 1500 && x < 3400 && Math.abs(z) < 180) && !(x > -2790 && x < -1500 && Math.abs(z) < 150))));
  const mid = (b, m) => { let near = 1e9; for (const s of streets) for (let i = 1; i < s.points.length; i++) { const [a, c] = [s.points[i - 1], s.points[i]], dx = c[0] - a[0], dz = c[1] - a[1], t = Math.max(0, Math.min(1, ((b.x - a[0]) * dx + (b.z - a[1]) * dz) / (dx * dx + dz * dz || 1))); near = Math.min(near, Math.hypot(b.x - a[0] - dx * t, b.z - a[1] - dz * t) - s.width / 2); } return near > m; };
  const onStreet = houses.filter((b) => !mid(b, 0)); check('nor in the middle of a street', onStreet.length < houses.length * 0.01, `${onStreet.length}`);
  const trees = gardens(data, blocks), wrong = trees.filter(([x, z]) => blocks(x, z, 1.5)).length; check('garden trees beside them, none in a house or on a street, the same each time', trees.length > 10000 && wrong === 0 && JSON.stringify(gardens(data, blocks).slice(-3)) === JSON.stringify(trees.slice(-3)), `${trees.length}`);
  // (3 degrees from a runway's end, less 60 m)
  const over = [...houses.map((b) => [b.x, b.z, at(b.x, b.z) + b.eaves + b.rise]), ...trees.map(([x, z, h]) => [x, z, at(x, z) + h])].filter(([x, z, y]) => Math.abs(z) < 300 + (-x - 1500) * 0.1 && y > (-x - 1500) * Math.tan(3 * Math.PI / 180) + 15 - 60); check('all far below the way in to runway 09', over.length === 0, `${over.length}`);
  for (const low of [false, true]) {
    let off = 0, down = 0, all = 0; const kinds = new Set(), squares = await buildGround(data, low); for (const { position, way, index } of squares) { all += index.length;
    for (let i = 0; i < index.length; i += 3) { const p = [0, 1, 2].map((k) => { const n = index[i + k]; return [position[n * 3], position[n * 3 + 2], position[n * 3 + 1]]; }), m = [0, 1, 2].map((k) => (p[0][k] + p[1][k] + p[2][k]) / 3), up = (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]) - (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]), side = Math.max(...[0, 1, 2].map((k) => Math.hypot(p[k][0] - p[(k + 1) % 3][0], p[k][1] - p[(k + 1) % 3][1]))); kinds.add(way[index[i] * 4 + 3]); if (Math.abs(sceneryGroundHeight(m[0], m[1], low) - m[2]) > 0.04) off++; if (up < -0.02 * side) down++; } }
    check(`streets, yards, lawns and water lie in the land as it is drawn (${low ? 'low' : 'high'})`, all > 300000 && off <= all / 3 * 0.001 && down === 0 && kinds.size === 8, `${all / 3} triangles in ${squares.length} squares; ${off}, ${down}`);
    const dark = plainShades(houses.slice(0, 900), { x: 0.5, y: 0.42, z: 0.75 }, low); let sunk = 0; for (let i = 0; i < dark.length; i += 9) if (Math.abs(sceneryGroundHeight((dark[i] + dark[i + 3] + dark[i + 6]) / 3, (dark[i + 2] + dark[i + 5] + dark[i + 8]) / 3, low) - (dark[i + 1] + dark[i + 4] + dark[i + 7]) / 3) > 0.05) sunk++; check('and so do the shades of the farms', dark.length > 9000 && dark.every(Number.isFinite) && sunk <= dark.length / 9 * 0.001, `${dark.length / 9} triangles, ${sunk}`);
  }
  const shade = new Shade([64, 64], TOWN), built = await buildHouses(houses, { low: false, smooth: true, ground: at, night: { value: 0 }, light: { area: TOWN }, shade }), all = built.squares.reduce((a, s) => a + s.ends.length, 0); built.update({ x: 60000, y: 300, z: 0 }); const far = built.squares.filter((s) => s.mesh.visible).length; built.update({ x: -5600, y: 300, z: -600 }); const near = built.squares.reduce((a, s) => a + s.mesh.geometry.drawRange.count, 0) / 3;
  check('every house is built, drawn near by, not from 50 km', all === houses.length && far === 0 && near > 20000 && near < houses.length * 16 && shade.casters > 1200 && shade.casters < houses.length, `${near} triangles`);
  const olds = old.filter((b) => b.x > 1500 && Math.abs(b.z) < 1900), grass = data.lawns.map((p) => { const xs = p[0].map((q) => q[0]), zs = p[0].map((q) => q[1]); return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs), p[0]]; }), inside = (r, x, z) => { let odd = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > z !== r[j][1] > z && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) odd = !odd; return odd; };
  const green = olds.filter((b) => grass.some((g) => b.x > g[0] && b.x < g[1] && b.z > g[2] && b.z < g[3] && inside(g[4], b.x, b.z))).length; check('the older houses on the approach have their gardens too', green > olds.length * 0.7, `${green} of ${olds.length}`);
  check('no garden or driveway on the airport', [...data.lawns.map((p) => p[0]), ...data.drives].every((r) => r.every(([x, z]) => !(Math.abs(x) < 2100 && z > -580 && z < 820))));
  const { creeks, ponds } = data, long = creeks.reduce((a, c) => a + c.points.reduce((q, p, i) => q + (i ? Math.hypot(p[0] - c.points[i - 1][0], p[1] - c.points[i - 1][1]) : 0), 0), 0) / 1000, dry = houses.filter((b) => creeks.some((c) => c.width > 4 && c.points.some(([x, z]) => Math.hypot(x - b.x, z - b.z) < c.width / 2 + 1))).length;
  check('creeks and ponds, none through the airport, hardly a house in them', long > 100 && ponds.length > 8 && creeks.every((c) => c.width > 2 && c.width < 14 && c.points.every(([x, z]) => !(Math.abs(x) < 2100 && z > -580 && z < 820))) && dry < 12, `${long.toFixed(0)} km, ${ponds.length} ponds; ${dry}`);
  check('no tree grows in a lake or the river', blocks(-5706, 5906, 0) && blocks(data.ponds.find((p) => p[0].length > 300)[0][0][0], data.ponds.find((p) => p[0].length > 300)[0][0][1], 1) && trees.every(([x, z]) => !ponds.some((p) => { let odd = false; for (let i = 0, r = p[0], j = r.length - 1; i < r.length; j = i++) if (r[i][1] > z !== r[j][1] > z && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) odd = !odd; return odd; })));
  const ways = streets.filter((q) => q.kind === 0); const carried = carsFor(ways.map((w) => ({ ...w, every: 900, most: 32 }))).length, km = ways.reduce((a, w) => a + measured(w.points).length, 0) / 1000; check('the main roads carry cars, about two a kilometre', km > 80 && km < 110 && carried > km * 1.6 && carried < km * 3, `${carried} on ${km.toFixed(0)} km`);
  const lamps = countryLamps(old, at, data), before = countryLamps(old, at), inTown = (l) => l.lamps.filter((q) => Math.abs(q.x - TOWN.x) < TOWN.w / 2 && Math.abs(q.z - TOWN.z) < TOWN.d / 2).length; check('its lamps burn at the real houses and streets, no invented ones there', inTown(lamps) > 1000 && inTown(before) === 0 && lamps.lamps.length > 9000 && lamps.lamps.length < 24000 && !TOWNS.some((t) => ['Centre Hall', 'Pleasant Gap'].includes(t[0])), `${inTown(lamps)}`);
}

console.log('\n[V5] Leafy trees near the eye');
{ // (js/world/leafy-trees.js, js/alps/forest.js: a tree's picture shrinks away only where a leafy one stands for it)
  const blank = { fillRect() {}, beginPath() {}, ellipse() {}, fill() {}, getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }; globalThis.document ??= { createElement: () => ({ getContext: () => blank }) };
  const THREE = await import('three'), { gather, LOW } = await import('../js/world/leafy-trees.js'), { leafyTrees } = await import('../js/alps/forest.js'), { hillTrees, hedgesOf } = await import('../js/world/west-hills.js'), { coverMap } = await import('../js/world/fields.js'), { TERRAIN } = await import('../js/physics/terrain.js'), { fields, cover } = read('fields');
  const parts = await hillTrees(() => true, 1, null, { x0: 1700, x1: 5100, z0: -1700, z1: 1700 }, coverMap(cover), hedgesOf(fields)), all = gather(parts, [], () => false, TERRAIN.heightAt);
  check('kept to be found: those where a flight comes low, each once', all.count > 20000 && [...all.near.values()].reduce((n, l) => n + l.length, 0) === all.count && all.place.every((v, i) => (i % 4 === 0 ? Math.abs(v) <= LOW.x : i % 4 === 2 ? Math.abs(v) <= LOW.z : true)), `${all.count}`);
  const shown = { value: 0 }, far = { value: 0 }, light = { uShade: {}, uShades: {}, uLay: {}, uLayOn: {} }, near = (most) => leafyTrees(new THREE.Group(), { light, low: true, smooth: true, reach: 260, most, closest: 0, ground: TERRAIN.heightAt, near: all.near, place: all.place, tree: all.tree, kinds: all.kinds, shown, far });
  let gaps = 0, most = 0, least = 1e9, high = null; for (const cap of [1300, 250]) { const { fine, choose } = near(cap); for (let x = 5000; x > 1900; x -= 90) { const eye = new THREE.Vector3(x, 15 + (x - 1500) * 0.0524, 0); choose(eye); const drawn = new Set(); fine.forEach((f) => { const n = f.mesh.geometry.instanceCount; if (f.mesh.visible) for (let k = 0; k < n; k++) drawn.add(`${f.p.array[k * 4]},${f.p.array[k * 4 + 2]}`); most = Math.max(most, n); });
    if (shown.value) { least = Math.min(least, far.value); for (let i = 0; i < all.count; i++) if (Math.hypot(all.place[i * 4] - eye.x, all.place[i * 4 + 2] - eye.z) < far.value * 0.83 && !drawn.has(`${all.place[i * 4]},${all.place[i * 4 + 2]}`)) gaps++; } } choose(new THREE.Vector3(3000, 900, 0)); high = shown.value; }
  check('no gap where the pictures give way, in the densest wood either: then they reach less far', gaps === 0 && most <= 1300 && least < 200 && least > 40, `${gaps}; at most ${most}, down to ${least} m`);
  check('none from high above: the pictures alone', high === 0);
}

console.log('\n[V10] The older houses');
{
  const { unpack, HOUSE } = await import('../js/world/country.js'), { older } = unpack(read('country')), listed = [...read('approach-buildings').buildings, ...read('approach-infill').buildings], parts = listed.map(() => []); for (const h of older) parts[h.of].push(h);
  check('every one of their footprints is raised, some with wings', parts.every((p) => p.length) && parts.filter((p) => p.length > 1).length > 300, `${listed.length} as ${older.length}`);
  const area = (r) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2, off = listed.filter((b, i) => { const [m] = parts[i], own = area(b.outline), all = parts[i].reduce((a, h) => a + area(h.ring), 0); return Math.hypot(m.x - b.x, m.z - b.z) > Math.hypot(b.w, b.d) / 2 + 1 || all < own * 0.75 || all > own * 1.6 + 12; }).length;
  check('each where its footprint is, and as large', off <= listed.length * 0.01, `${off} are not`);
  const pitched = older.filter((h) => h.rise > 0.5).length, kinds = new Set(older.map((h) => h.kind)); check('with roofs and heights of houses, barns and sheds', pitched > older.length * 0.9 && older.every((h) => h.eaves >= 2.4 && h.eaves < 9 && h.rise < 7) && [HOUSE.HOUSE, HOUSE.BARN, HOUSE.SHED].every((k) => kinds.has(k)), `${pitched} pitched`);
}

console.log('\n[V11] The beds of the creeks');
{
  const { BED_GLSL, BED, mouths, unpack } = await import('../js/world/country.js');
  // (the shader's own function, as JavaScript, against a line of sight followed down step by step)
  const bed = new Function('across', 'half_', 'slope', 'deep', 'run', 'const { abs, min, max } = Math, clamp = (v, a, b) => min(b, max(a, v)), vec3 = (...v) => v;' + BED_GLSL.replace(/vec3 bed\([^)]*\) \{/, '').replace(/\bfloat /g, 'let ').replace(/\}\s*$/, ''));
  const depth = (x, half, slope, deep) => deep * Math.max(0, Math.min(1, (half + slope - Math.abs(x)) / slope)), traced = (x, half, slope, deep, run) => { const n = 6000; for (let i = 1; i <= n; i++) { const y = deep * i / n, at = x + run * y; if (depth(at, half, slope, deep) <= y) return [at, y / deep]; } return [x + run * deep, 1]; };
  let worst = 0, most = 0, water = 0, banks = 0; for (const half of [1.2, 2.5, 6.5]) for (const run of [-12, -3, -1.2, -0.4, 0, 0.3, 0.9, 2, 7, 30]) for (let x = -half - BED.SLOPE + 0.02; x < half + BED.SLOPE; x += 0.11) { const deep = Math.min(BED.DEEP[2], BED.DEEP[0] + BED.DEEP[1] * half), [at, low, bank] = bed(x, half, BED.SLOPE, deep, run), [t, d] = traced(x, half, BED.SLOPE, deep, run); worst = Math.max(worst, Math.abs(at - t) / (1 + Math.abs(run) * 0.02)); most = Math.max(most, Math.abs(low - d)); if (bank) banks++; else water++; }
  check('every pixel shows what its line of sight meets', worst < 0.05 && most < 0.02 && water > 200 && banks > 200, `to ${(worst * 100).toFixed(1)} cm, ${water} on water, ${banks} on a bank`);
  const { creeks } = unpack(read('country')), drawn = mouths(creeks), ends = drawn.flatMap((c) => c.mouth).filter(Boolean).length, length = (list) => list.reduce((a, c) => a + c.points.slice(1).reduce((b, p, i) => b + Math.hypot(p[0] - c.points[i][0], p[1] - c.points[i][1]), 0), 0);
  check('a creek ends at the edge of the one it flows into', ends > 10 && drawn.every((c) => c.points.length > 1) && length(creeks) - length(drawn) < ends * 12, `${ends} mouths, ${(length(creeks) - length(drawn)).toFixed(0)} m shorter`);
}

console.log('\n[V9] The colour of a field');
{
  const { lookOf, KIND } = await import('../js/world/fields.js'), { fields } = read('fields'), linear = (v) => (v / 255) ** 2.2, light = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, of = (k) => fields.filter((f) => f.k === k).map((f) => [f.c.map(linear), lookOf(k, f.c.map(linear), 1)]);
  check('a pasture has the photograph\'s own, as the rough grass round it', of(KIND.PASTURE).length > 300 && of(KIND.PASTURE).every(([photo, c]) => c.every((v, i) => v === photo[i])));
  const grain = of(KIND.GRAIN).map(([, c]) => c); check('young grain is green, and nowhere darker than the meadows', grain.length > 400 && grain.every((c) => light(c) > 0.111 && c[1] > c[0] && c[1] > c[2] * 1.5), `from ${Math.min(...grain.map(light)).toFixed(3)}`);
}

console.log('\n[V7] Each road once');
{
  const { unpack } = await import('../js/world/country.js'), { streets } = unpack(read('country')), hand = [...read('approach-roads').roads.map((r) => ({ points: r.points, width: 6.2 })), ...[read('valley-site'), ...read('approach-sites').sites].flatMap((q) => q.streets)];
  const G = 40, grid = new Map(), all = [...hand.map((r) => ({ ...r, hand: true })), ...streets]; all.forEach((r, k) => { for (let i = 1; i < r.points.length; i++) { const [a, b] = [r.points[i - 1], r.points[i]]; for (let x = Math.floor((Math.min(a[0], b[0]) - 8) / G); x <= (Math.max(a[0], b[0]) + 8) / G; x++) for (let z = Math.floor((Math.min(a[1], b[1]) - 8) / G); z <= (Math.max(a[1], b[1]) + 8) / G; z++) { const key = x * 8192 + z; if (!grid.has(key)) grid.set(key, []); grid.get(key).push([a, b, k]); } } });
  let twice = 0, far = 0; streets.forEach((s, n) => { let run = 0; const me = n + hand.length; for (let i = 1; i < s.points.length; i++) { const [a, b] = [s.points[i - 1], s.points[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; for (let d = 0; d < l; d += 5) { const x = a[0] + u[0] * d, z = a[1] + u[1] * d; far++;
    const on = (grid.get(Math.floor(x / G) * 8192 + Math.floor(z / G)) || []).some(([p, q, k]) => { if (k === me) return false; const dx = q[0] - p[0], dz = q[1] - p[1], m = Math.hypot(dx, dz) || 1, t = ((x - p[0]) * dx + (z - p[1]) * dz) / (m * m); return t >= 0 && t <= 1 && Math.abs(u[0] * dx + u[1] * dz) / m > 0.95 && Math.hypot(x - p[0] - dx * t, z - p[1] - dz * t) < (all[k].hand ? 5 : 2.5); }); run = on ? run + 1 : 0; if (run > 5) twice++; } } });
  check('no street runs along on another, or on a road laid by hand', twice <= 12 && far > 100000, `${twice} of ${far} steps of 5 m`);
}

console.log('\n[V8] Bridges');
{
  const { unpack, buildBridge } = await import('../js/world/country.js'), { streets, creeks, drives, bridges } = unpack(read('country')), valley = read('approach-roads').roads.map((r) => ({ points: r.points, width: 6.2 }));
  const off = (w, x, z) => { let best = 1e9; for (let i = 1; i < w.points.length; i++) { const [a, b] = [w.points[i - 1], w.points[i]]; if (x < Math.min(a[0], b[0]) - 60 || x > Math.max(a[0], b[0]) + 60 || z < Math.min(a[1], b[1]) - 60 || z > Math.max(a[1], b[1]) + 60) continue; const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)); } return best; };
  const inside = (r, x, z) => { let odd = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > z !== r[j][1] > z && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) odd = !odd; return odd; };
  let dry = 0, onRoad = 0, onDrive = 0, rails = 0; for (const b of bridges) for (const r of b.rails) { rails++; let wet = false;
    for (let t = -0.5; t <= 0.501; t += 0.05) { const x = r.x + b.u[0] * r.long * t, z = r.z + b.u[1] * r.long * t; if (creeks.some((c) => off(c, x, z) < c.width / 2 + 1.6)) wet = true; if ([...streets, ...valley].some((s) => off(s, x, z) < s.width / 2)) onRoad++; if (drives.some((d) => Math.abs(d[0][0] - x) < 80 && Math.abs(d[0][1] - z) < 80 && inside(d, x, z))) onDrive++; } if (!wet) dry++; }
  check('a bridge where a road crosses a creek, on both sides of most', bridges.length > 180 && bridges.length < 320 && rails > bridges.length * 1.8, `${bridges.length}, ${rails} railings`);
  check('each railing over the water, none on a road or a driveway', dry === 0 && onRoad === 0 && onDrive === 0, `${dry}, ${onRoad}, ${onDrive}`);
  let bare = 0; for (const s of [...streets, ...valley]) for (const c of creeks) for (let i = 1; i < s.points.length; i++) for (let j = 1; j < c.points.length; j++) { const [a, b, p, q] = [s.points[i - 1], s.points[i], c.points[j - 1], c.points[j]]; if (Math.max(a[0], b[0]) < Math.min(p[0], q[0]) || Math.max(p[0], q[0]) < Math.min(a[0], b[0]) || Math.max(a[1], b[1]) < Math.min(p[1], q[1]) || Math.max(p[1], q[1]) < Math.min(a[1], b[1])) continue; const r = [b[0] - a[0], b[1] - a[1]], v = [q[0] - p[0], q[1] - p[1]], k = r[0] * v[1] - r[1] * v[0], t = ((p[0] - a[0]) * v[1] - (p[1] - a[1]) * v[0]) / k, u = ((p[0] - a[0]) * r[1] - (p[1] - a[1]) * r[0]) / k; if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && Math.abs(k) / Math.hypot(...r) / Math.hypot(...v) > 0.4 && !bridges.some((o) => Math.hypot(o.x - a[0] - r[0] * t, o.z - a[1] - r[1] * t) < 13)) bare++; }
  check('hardly a crossing without one', bare <= 14, `${bare}`);
  const boxes = []; for (const b of bridges) buildBridge(b, { add: (...a) => boxes.push(a) }, (x, z) => 100 + x * 0.03); check('built of few parts, their foot in the ground on a slope', boxes.length < 2600 && boxes.every((b) => b.slice(1, 8).every(Number.isFinite) && b[4] > 0 && b[5] > 0 && b[6] > 0) && bridges.every((b) => b.rails.length), `${boxes.length} parts`);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
