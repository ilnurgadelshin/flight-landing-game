// The valley's streets at night, each lamp along a real one, and the cars on its long roads (tools/alps/lines.py).
import * as THREE from 'three';
import { alpsHeight } from './heights.js';
import { makeRng } from '../physics/atmosphere.js';
import { addCars } from '../world/cars.js';
import { farLines } from './far.js';

const WARM = [1, 0.66, 0.34], LED = [1, 0.86, 0.68], WHITE = [0.9, 0.95, 1], PACE = { motorway: 29, primary: 20, secondary: 17 }, APART = [70, 60, 42, 42, 46, 50, 70];
export async function addStreets(world) {
  const response = await fetch(new URL('../../assets/alps/streets.json', import.meta.url)); if (!response.ok) throw new Error(`streets.json: HTTP ${response.status}`);
  const data = await response.json(), far = await farLines().catch(() => ({ streets: [], ways: [] })), rng = makeRng(991), lamps = [], low = world.lowDetail;
  for (const s of [...data.streets, ...far.streets]) {
    const kind = s[0], apart = APART[kind] * (low ? 1.35 : 1); let left = rng() * apart;
    for (let i = 1; i + 3 < s.length; i += 2) {
      const [ax, az, bx, bz] = [s[i], s[i + 1], s[i + 2], s[i + 3]], l = Math.hypot(bx - ax, bz - az) || 1; let d = left;
      for (; d < l; d += apart) { const x = ax + (bx - ax) * d / l - (bz - az) / l * 4, z = az + (bz - az) * d / l + (bx - ax) / l * 4, dim = 0.7 + rng() * 0.4, c = kind < 2 ? LED : rng() < 0.62 ? LED : rng() < 0.7 ? WARM : WHITE; lamps.push([x, alpsHeight(x, z) + 7, z, c[0] * dim, c[1] * dim, c[2] * dim, kind < 5 ? 0.95 : 0.7]); }
      left = d - l;
    }
  }
  const n = lamps.length, geometry = new THREE.BufferGeometry(), array = (from, size) => { const a = new Float32Array(n * size); lamps.forEach((l, i) => { for (let k = 0; k < size; k++) a[i * size + k] = l[from + k]; }); return new THREE.BufferAttribute(a, size); };
  geometry.setAttribute('position', array(0, 3)); geometry.setAttribute('color', array(3, 3)); geometry.setAttribute('size', array(6, 1)); geometry.setAttribute('bright', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
  const air = world.lights.material, material = air.clone(); material.uniforms = { ...air.uniforms, uIntensity: { value: 1 } };       // (the airfield lamps' own air: js/world/night-lights.js)
  // A valley of 50 km has thousands of lamps in a strip of a few pixels: from 3 km on each is as much weaker as its light spreads,
  // or they would be one white glare at its end.
  const DIM = 'vDepth = dist;'; if (!material.vertexShader.includes(DIM)) console.warn('Street lamps: the lamp shader has changed');
  material.vertexShader = material.vertexShader.replace(DIM, `${DIM}\n    vBright *= pow(min(1.0, 3000.0 / max(dist, 1.0)), 1.6);`);
  const points = new THREE.Points(geometry, material); points.name = 'Country lights'; points.frustumCulled = false; points.renderOrder = 5; points.visible = false; world.scene.add(points);
  world.nightLights = { points, lamps: n, update(daylight) { points.visible = daylight < 0.6; } };
  // (the city's streets have slower cars, closer together, each street its own pace; in the small ones they pass between those that are parked)
  world.approachRoads = { roads: [...[...data.ways, ...far.ways].map((w, i) => ({ ...w, speed: PACE[w.kind] + (i * 0.618 % 1) * 4 })), ...data.city.map((w, i) => ({ ...w, width: w.kind === 'residential' ? 5.4 : w.width, speed: 9 + (i * 0.618 % 1) * 5, every: low ? 260 : 170 }))] };
  addCars(world);
}
