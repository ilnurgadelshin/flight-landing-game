// The lights of the country at night, in Node: at the real houses and towns, on the ground, the same every time.
//   node test/night-lights.test.mjs
import fs from 'node:fs';
import { countryLamps, placeOf, TOWNS } from '../js/world/night-lights.js';
import { TERRAIN } from '../js/physics/terrain.js';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };
const read = (f) => JSON.parse(fs.readFileSync(new URL(`../assets/scenery/${f}.json`, import.meta.url))).buildings;
const buildings = [...read('approach-buildings'), ...read('approach-infill')], ground = (x, z) => TERRAIN.heightAt(x, z), { lamps, near } = countryLamps(buildings, ground);

console.log('\n[L1] The country at night');
check('some thousands of lamps in one draw call', lamps.length > 6000 && lamps.length < 12000, `${lamps.length}, ${near} of them at the ${buildings.length} houses`);
const index = new Map(); for (const b of buildings) { const k = `${Math.round(b.x / 100)}:${Math.round(b.z / 100)}`; (index.get(k) || index.set(k, []).get(k)).push(b); }
const atHouse = (l) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const b of index.get(`${Math.round(l.x / 100) + i}:${Math.round(l.z / 100) + j}`) || []) if (Math.hypot(l.x - b.x, l.z - b.z) < Math.hypot(b.w, b.d) / 2 + 26) return true; return false; };
check('each lamp of the valley belongs to a house that is there', lamps.slice(0, near).every(atHouse));
check('not every house is awake', near / buildings.length > 0.7 && near / buildings.length < 1.6 && buildings.filter((b) => !lamps.slice(0, near).some((l) => Math.hypot(l.x - b.x, l.z - b.z) < Math.hypot(b.w, b.d) / 2 + 3)).length > buildings.length * 0.15);
check('all stand on the ground, no higher than a street lamp', lamps.every((l) => { const h = l.y - ground(l.x, l.z); return h > 1 && h < 9; }));
check('warm and white mixed, none brighter than another could be', lamps.every((l) => l.color.every((c) => c >= 0 && c < 1.2) && l.size < 1.5) && new Set(lamps.map((l) => l.color[2].toFixed(1))).size > 5);
const again = countryLamps(buildings, ground).lamps; check('the same every night', again.length === lamps.length && again[4000].x === lamps[4000].x);
const [x, z] = placeOf(...TOWNS[0].slice(1, 3)), far = Math.hypot(x, z) / 1000; check('State College lies where it is: 21 km to the west', x < -18000 && Math.abs(z) < 6000 && far > 19 && far < 23, `${far.toFixed(1)} km`);
check('no town lies on the airport', TOWNS.every((t) => { const [tx, tz] = placeOf(t[1], t[2]); return Math.hypot(tx, tz) > t[4] + 2500; }));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
