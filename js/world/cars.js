// Cars on the country roads near the airport: a few on each, at their speed on their own side, their lights on
// from dusk. One draw for each kind of car and one for all the lamps.
import { ALPS } from '../place.js';
import * as THREE from 'three';
import { makeRng } from '../physics/atmosphere.js';
import { Kit, van, pickup } from './ramp.js';
import { sceneryGroundHeight } from './scenery-ground.js';

/** A road under the approach to runway 09 (m, fitted to the photograph): where the country's own (country.js) could not be read. */
export const TRACED = [{ name: 'Road west of the airport', width: 7, points: [[-3906.0, 24.5], [-3822.3, 84.6], [-3743.1, 150.9], [-3702.1, 179.4], [-3610.7, 256.4], [-3474.0, 363.9], [-3429.1, 393.0], [-3347.4, 453.0], [-3194.6, 560.1], [-3104.5, 626.8], [-2997.0, 698.3], [-2849.2, 849.3], [-2676.0, 1021.1], [-2616.3, 1076.1], [-2555.3, 1128.1], [-2373.4, 1289.1], [-2254.1, 1403.2], [-2225.2, 1432.7], [-2143.7, 1527.3], [-2115.3, 1557.4]] }];

/** Is a place on (or within `margin` metres of) one of them? Nothing is planted there. */
export const onTraced = (x, z, margin = 5) => TRACED.some(({ points, width }) => { for (let i = 1; i < points.length; i++) { const [ax, az] = points[i - 1], [bx, bz] = points[i], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); if (Math.hypot(x - ax - t * dx, z - az - t * dz) < width / 2 + margin) return true; } return false; });

export const sedan = (k) => k.box(0xffffff, 0, 0.62, 0, 1.78, 0.5, 4.5).box(0xffffff, 0, 1.12, 0.2, 1.5, 0.5, 2.1).box(0x12181c, 0, 1.12, 0.2, 1.54, 0.36, 1.9).box(0x12181c, 0, 1.12, 0.2, 1.36, 0.38, 2.3).box(0x1b1f22, 0, 0.42, 0, 1.7, 0.2, 4.4).wheels(0.76, [-1.4, 1.35], 0.33, 0.22);
const PAINTS = [0xe8e9e6, 0xb9bec1, 0x55595d, 0x1d2023, 0x7c1f1c, 0x1f3a5c, 0x6d6a5a, 0x2e4a37, 0xd9d6cb];

/** A road as distances: { length, at(s) → [x, z, heading of travel towards the end] } */
export function measured(points) {
  const sum = [0]; for (let i = 1; i < points.length; i++) sum.push(sum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { length: sum[sum.length - 1], at(s) {
    s = Math.max(0, Math.min(sum[sum.length - 1] - 1e-6, s)); let lo = 0, hi = sum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (sum[m] <= s) lo = m; else hi = m; }
    const [ax, az] = points[lo], [bx, bz] = points[hi], t = (s - sum[lo]) / Math.max(1e-6, sum[hi] - sum[lo]); return [ax + (bx - ax) * t, az + (bz - az) * t, Math.atan2(bx - ax, -(bz - az))];
  } };
}

/** The cars of these roads: each { road, dir, start, speed, kind, paint }, spaced so that none runs into the next. */
export function carsFor(roads) {
  const rng = makeRng(3109), cars = [];
  roads.forEach((road, r) => { const { length } = measured(road.points), speed = road.speed ?? 19 + r; for (const dir of [1, -1]) { const n = Math.max(1, Math.min(road.most ?? 7, Math.round(length / (road.every ?? 620)))); for (let i = 0; i < n; i++) { const k = rng(); cars.push({ road: r, dir, start: (i + 0.15 + rng() * 0.6) * length / n, speed, kind: k < 0.72 ? 'sedan' : k < 0.86 ? 'pickup' : 'van', paint: PAINTS[Math.floor(rng() * PAINTS.length)] }); } } });
  return cars;
}
/** Where a car is at a time → [x, z, heading], on the right-hand lane. */
export function carAt(car, road, width, time) {
  const s = ((car.start + time * car.speed) % road.length + road.length) % road.length, [x, z, h] = road.at(car.dir > 0 ? s : road.length - s), heading = car.dir > 0 ? h : h + Math.PI, lane = width / 4;
  return [x + Math.cos(heading) * lane, z + Math.sin(heading) * lane, heading];
}

export function addCars(world) {
  const roads = [...(world.approachRoads?.roads || []), ...(world.country?.ways || (ALPS ? [] : TRACED))], ways = roads.map((r) => measured(r.points)), cars = carsFor(roads), paint = world.rampMaterial, group = new THREE.Group(); group.name = 'Cars'; world.scene.add(group);
  const kinds = { sedan, pickup, van: (k) => van(k, 0xffffff) }, meshes = {}, slot = {};
  for (const kind in kinds) { const list = cars.filter((c) => c.kind === kind); if (!list.length) continue; const k = new Kit(); kinds[kind](k); const m = meshes[kind] = new THREE.InstancedMesh(k.build(), paint, list.length); m.name = `Cars ${kind}`; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); list.forEach((c, i) => { c.slot = i; m.setColorAt(i, new THREE.Color(kind === 'pickup' ? 0xffffff : c.paint)); }); group.add(m); }
  // two white lamps ahead and two red behind for each: they are seen from miles away
  const n = cars.length * 4, geometry = new THREE.BufferGeometry(), at = new Float32Array(n * 3), color = new Float32Array(n * 3), size = new Float32Array(n), bright = new Float32Array(n);
  geometry.setAttribute('position', new THREE.BufferAttribute(at, 3).setUsage(THREE.DynamicDrawUsage)); geometry.setAttribute('color', new THREE.BufferAttribute(color, 3)); geometry.setAttribute('size', new THREE.BufferAttribute(size, 1)); geometry.setAttribute('bright', new THREE.BufferAttribute(bright, 1).setUsage(THREE.DynamicDrawUsage));
  cars.forEach((c, i) => { for (let j = 0; j < 4; j++) { const q = i * 4 + j; color.set(j < 2 ? [1, 0.93, 0.8] : [1, 0.06, 0.03], q * 3); size[q] = j < 2 ? 0.9 : 0.5; } });
  const lamps = new THREE.Points(geometry, world.nightLights?.points.material || world.lights.material); lamps.name = 'Car lamps'; lamps.frustumCulled = false; lamps.renderOrder = 5; group.add(lamps);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  // (in a valley of 50 km: the roads that are too far to see a car on stand still)
  const REACH = 14000, bounds = ALPS ? roads.map(({ points }) => { const x = points.map((p) => p[0]), z = points.map((p) => p[1]); return [Math.min(...x), Math.max(...x), Math.min(...z), Math.max(...z)]; }) : null, away = (b, eye) => Math.max(b[0] - eye.x, eye.x - b[1], b[2] - eye.z, eye.z - b[3]) > REACH;
  // (and of a city's 950 cars only those about the eye are drawn: farther off a car is less than a pixel or two)
  const SHOWN = 1800, tint = new THREE.Color(), used = {};
  let seen = true, idle = 0, first = true;
  const api = { group, cars, ways, roads, meshes, lamps, update(time, eye, daylight) {
    const on = daylight < 0.6; lamps.visible = on; let near = false;
    if (!on && !seen && ++idle % 20) return;       // (by day with none of them near: only look again a few times a second)
    const still = first ? null : bounds?.map((b) => away(b, eye)); first = false;
    for (const k in meshes) used[k] = 0;
    cars.forEach((c, i) => {
      if (still?.[c.road]) return;
      const [x, z, h] = carAt(c, ways[c.road], roads[c.road].width, time), about = !ALPS || (Math.abs(x - eye.x) < SHOWN && Math.abs(z - eye.z) < SHOWN); if (!about && !on) return;
      const y = (world.alps?.deckAt?.(x, z) ?? sceneryGroundHeight(x, z, world.groundLowDetail)) + 0.14;
      if (about && ALPS) { c.slot = used[c.kind]++; meshes[c.kind].setColorAt(c.slot, tint.set(c.kind === 'pickup' ? 0xffffff : c.paint)); }
      if (about && meshes[c.kind]) meshes[c.kind].setMatrixAt(c.slot, m4.compose(p.set(x, y, z), q.setFromAxisAngle(up, -h), one));
      if (Math.abs(x - eye.x) < 2500 && Math.abs(z - eye.z) < 2500) near = true;
      if (on) { const fx = Math.sin(h), fz = -Math.cos(h), rx = -fz, rz = fx, facing = ((eye.x - x) * fx + (eye.z - z) * fz) / Math.max(1, Math.hypot(eye.x - x, eye.z - z));
        for (let j = 0; j < 4; j++) { const f = j < 2 ? 2.3 : -2.3, s = j % 2 ? 0.62 : -0.62, o = (i * 4 + j) * 3; at[o] = x + fx * f + rx * s; at[o + 1] = y + 0.7; at[o + 2] = z + fz * f + rz * s; bright[i * 4 + j] = j < 2 ? Math.max(0.05, facing) : Math.max(0, -facing) * 0.9; } }
    });
    seen = near;
    for (const k in meshes) { meshes[k].visible = near; if (near) meshes[k].instanceMatrix.needsUpdate = true; if (ALPS) { meshes[k].count = used[k]; meshes[k].instanceColor.needsUpdate = near; } }
    if (on) { geometry.attributes.position.needsUpdate = true; geometry.attributes.bright.needsUpdate = true; }
  } };
  world.cars = api; return api;
}
