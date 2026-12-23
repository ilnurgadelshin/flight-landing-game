// The apron, in Node: nothing stands in an aircraft's way, the jet bridge fits the door, the vehicles keep to their road.
//   node test/ramp.test.mjs
import * as THREE from 'three';
import { rampParts, roadLoop, Kit, person, catering, fuelTruck, van, tractor, STANDS, ROAD, BRIDGE } from '../js/world/ramp.js';
import * as R from '../js/world/ramp.js';
import { MASTS, MAST_Z } from '../js/world/floodlight.js';
import { TAXI_IN_STAND } from '../js/taxi-in.js';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };
const points = (g) => { const p = g.attributes.position, out = []; for (let i = 0; i < p.count; i++) out.push([p.getX(i), p.getY(i), p.getZ(i)]); return out; };
const { stands, masts, cab } = rampParts();

console.log('\n[A1] Stands');
check('five stands, the player\'s where the game has it', stands.length === 5 && STANDS[TAXI_IN_STAND.index] === TAXI_IN_STAND.x, `${STANDS[TAXI_IN_STAND.index]}, ${TAXI_IN_STAND.x}`);
// 17.9 m half span; nose at z 400, tail at 360; it comes and goes along x
const blocked = stands.flatMap((s) => points(s.clear).filter(([x, , z]) => Math.abs(x - s.x) < 19.5 && z < 391)), nose = stands.flatMap((s) => points(s.clear).filter(([x, y, z]) => Math.abs(x - s.x) < 5 && z < 403));
check('what stays when the aircraft has gone leaves its way free: wings, tail and nose', blocked.length === 0 && nose.length === 0, `${blocked.length}, ${nose.length} points in it`);
const tail = stands.flatMap((s) => [...points(s.clear), ...points(s.near)].filter(([, , z]) => z < 352)); check('nothing out on the taxi lane behind them', tail.length === 0);
const low = stands.every((s) => points(s.near).every(([, y]) => y > -0.02) && points(s.clear).every(([, y]) => y > -0.02)); check('all of it stands on the ground', low, ['tractor', 'beltLoader', 'cart', 'stairs', 'person'].map((n) => { const k = new Kit(); R[n](k); const g = k.build(); g.computeBoundingBox(); return `${n} ${g.boundingBox.min.y.toFixed(2)}`; }).join(', '));
const wing = stands.flatMap((s) => points(s.near).filter(([x, y, z]) => Math.abs(x - s.x) > 3 && Math.abs(x - s.x) < 17 && z > 373 && z < 386 && y > 2.9)); check('nothing under the wings is as high as they are', wing.length === 0, `${wing.length}`);
const c = points(cab).map((p) => p[0]), edge = Math.min(...c); check('the bridge\'s canopy closes on the fuselage, and leaves two metres when it draws back', edge > 1.9 && edge < 2.75, `${edge.toFixed(2)} m from the middle, ${BRIDGE.back} m back`);
check('it is on the left of the aircraft, where one boards', c.every((x) => x > 0) && stands.every((s) => points(s.clear).some(([x, y]) => x - s.x > 10 && y > 6)));
check('masts between the stands, not on them', MASTS.every((x) => STANDS.every((s) => Math.abs(s - x) > 40)) && points(masts).every(([, , z]) => Math.abs(z - MAST_Z) < 1.5));

console.log('\n[A2] The service road');
const round = 4 * ROAD.half + 2 * Math.PI * ROAD.lane; let jump = 0, off = 0;
for (let s = 0; s < round; s += 0.5) { const [x, z, h] = roadLoop(s), [x2, z2] = roadLoop(s + 0.5), d = Math.hypot(x2 - x, z2 - z), t = Math.atan2(x2 - x, -(z2 - z)); jump = Math.max(jump, Math.abs(d - 0.5)); if (Math.abs(Math.sin((t - h) / 2)) > 0.08) off++; }
check('one closed loop, driven nose first', jump < 0.02 && off === 0, `${jump.toFixed(3)}, ${off}`);
check('the lanes stay between the noses and the terminal', ROAD.z - ROAD.lane - 1.3 > 407.8 && ROAD.z + ROAD.lane + 1.3 < 419);
const size = (draw) => { const k = new Kit(); draw(k); const g = k.build(); g.computeBoundingBox(); return g.boundingBox.getSize(new THREE.Vector3()); };
// the tunnel's floor over the road's near lane
const over = stands.flatMap((s) => points(s.clear).filter(([x, y, z]) => x - s.x > 5 && x - s.x < 20 && Math.abs(z - ROAD.z) < 3.4 && y > 1.5).map((p) => p[1])), clearance = Math.min(...over), tallest = Math.max(...[catering, fuelTruck, van, tractor].map((v) => size(v).y));
check('everything that drives passes under the bridges', tallest < clearance, `${tallest.toFixed(2)} m under ${clearance.toFixed(2)} m`);
const man = size(person); check('people are of a person\'s size', man.y > 1.65 && man.y < 1.9 && man.x < 0.9);
const n = stands.reduce((t, s) => t + (s.near.attributes.position.count + s.clear.attributes.position.count) / 3, 0); check('few enough triangles for a phone', n < 120000, `${Math.round(n / 1000)} thousand on all stands`);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
