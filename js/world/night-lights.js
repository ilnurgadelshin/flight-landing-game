// The lights of the country at night: windows and porches of the real houses, yard lamps of the farms, street
// lamps where houses stand close, and the towns of the region at their real places, with their glow on the haze.
// One draw call of points, drawn by the airfield lights' own shader, and three soft sprites.
import * as THREE from 'three';
import { TERRAIN } from '../physics/terrain.js';
import { makeRng } from '../physics/atmosphere.js';

/** The scenery's origin (deg), and metres in a degree there: x east, z south. */
const ORIGIN = [-77.615, 40.828], METRES = [84240, 111050];
export const placeOf = (lon, lat) => [(lon - ORIGIN[0]) * METRES[0], -(lat - ORIGIN[1]) * METRES[1]];
/** name, longitude, latitude, lamps, radius (m), how the streets run (deg), glow (0: none) */
export const TOWNS = [
  ['State College', -77.8600, 40.7934, 1700, 3700, 40, 1], ['Bellefonte', -77.7783, 40.9134, 560, 1500, 20, 0.35], ['Boalsburg', -77.7925, 40.7756, 190, 1000, 35, 0],
  ['Pleasant Gap', -77.7467, 40.8681, 170, 950, 50, 0], ['Spring Mills', -77.5672, 40.8534, 70, 500, 60, 0],
  ['Millheim', -77.4769, 40.8912, 100, 600, 65, 0], ['Aaronsburg', -77.4539, 40.8998, 70, 650, 65, 0], ['Rebersburg', -77.4419, 40.9434, 45, 700, 60, 0],
  ['Potters Mills', -77.6250, 40.8003, 30, 420, 55, 0], ['Milroy', -77.5906, 40.7139, 130, 800, 40, 0], ['Reedsville', -77.5955, 40.6642, 110, 700, 40, 0],
  ['Burnham', -77.5686, 40.6387, 210, 900, 40, 0], ['Lewistown', -77.5714, 40.5992, 620, 1700, 25, 0.35], ['Belleville', -77.7250, 40.6051, 130, 900, 45, 0],
  ['Mifflinburg', -77.0478, 40.9176, 300, 1100, 85, 0.1], ['Lock Haven', -77.4469, 41.1370, 620, 1700, 70, 0.3], ['Snow Shoe', -77.9500, 41.0275, 70, 600, 60, 0],
];
const WARM = [1, 0.62, 0.30], SODIUM = [1, 0.50, 0.16], WHITE = [0.86, 0.93, 1], LED = [1, 0.86, 0.68];

/**
 * Every lamp: { x, y, z, color, size, first } — `first` (0..1): those with less are lit first at dusk.
 * @param buildings the real footprints { x, z, w, d, angle } @param ground (x, z) → m @param town its houses and streets (country.js): there the street lamps stand along the streets
 */
export function countryLamps(buildings, ground, town = null) {
  const rng = makeRng(4471), lamps = [], cells = new Map(), key = (x, z) => `${Math.floor(x / 90)}:${Math.floor(z / 90)}`;
  const lamp = (x, z, up, color, size) => { const dim = 0.7 + rng() * 0.45; lamps.push({ x, y: ground(x, z) + up, z, color: color.map((c) => c * dim), size, first: rng() }); };
  for (const b of buildings) { const k = key(b.x, b.z); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(b); }
  for (const b of town ? [...buildings, ...town.houses.filter((h) => h.w * h.d > 60)] : buildings) {
    const area = b.w * b.d, turn = b.angle + (rng() < 0.5 ? 0 : Math.PI / 2) + (rng() < 0.5 ? Math.PI : 0), out = (Math.abs(Math.cos(turn - b.angle)) > 0.5 ? b.w : b.d) / 2 + 0.5;
    const side = (rng() - 0.5) * 0.6 * Math.min(b.w, b.d), at = (o, s) => [b.x + Math.cos(turn) * o - Math.sin(turn) * s, b.z + Math.sin(turn) * o + Math.cos(turn) * s];
    if (area < 420) {
      if (rng() < 0.62) lamp(...at(out, side), 1.7, WARM, 0.42 + rng() * 0.25);
      if (rng() < 0.22) lamp(...at(-out, -side), rng() < 0.4 ? 4.2 : 1.7, rng() < 0.2 ? WHITE : WARM, 0.4 + rng() * 0.2);
      if (rng() < 0.14) lamp(...at(out + 1.5, -side), 2.3, LED, 0.62);
    } else {                                             // barns, workshops, halls: a lamp on the gable, now and then a lit yard
      if (rng() < 0.55) lamp(...at(out, side), 5.5, rng() < 0.6 ? SODIUM : WHITE, 0.85 + rng() * 0.4);
      if (area > 1200 && rng() < 0.6) for (let i = 0; i < 3; i++) lamp(...at(out + 4, (i - 1) * Math.max(b.w, b.d) * 0.3), 7, LED, 0.8);
    }
  }
  // street lamps where houses stand close together: a little way off a house, not at each one
  for (const list of cells.values()) if (list.length >= 4) for (let i = 0; i < list.length; i += 3) { const b = list[i], a = rng() * 6.28, r = Math.max(b.w, b.d) / 2 + 9; lamp(b.x + Math.cos(a) * r, b.z + Math.sin(a) * r, 7.5, rng() < 0.6 ? SODIUM : LED, 0.95); }
  if (town) for (const s of town.streets) if (s.town || s.kind === 0) {
    const apart = s.town ? (s.kind === 0 ? 38 : 62) : 400; let left = apart * rng(), side = 1;
    for (let i = 1; i < s.points.length; i++) { const [ax, az] = s.points[i - 1], [bx, bz] = s.points[i], l = Math.hypot(bx - ax, bz - az), o = s.width / 2 + 0.9; for (; left < l; left += apart * (0.85 + 0.3 * rng())) { side = -side; lamp(ax + ((bx - ax) * left - (bz - az) * o * side) / l, az + ((bz - az) * left + (bx - ax) * o * side) / l, 7.8, s.kind === 0 ? LED : rng() < 0.55 ? SODIUM : LED, s.kind === 0 ? 1 : 0.85); } left -= l; }
  }
  const near = lamps.length;
  for (const [, lon, lat, count, radius, streets] of TOWNS) {
    const [cx, cz] = placeOf(lon, lat), a = streets * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), block = 95;
    for (let i = 0; i < count; i++) {
      // along the streets of a grid that thins out towards the edge; a main street through it, denser and whiter
      const main = rng() < 0.2, r = radius * rng() ** 0.75, t = rng() * 6.283; let u = Math.cos(t) * r, v = Math.sin(t) * r * 0.7;
      if (main) { v = (rng() - 0.5) * 26; u = (rng() - 0.5) * 2.3 * radius; } else if (rng() < 0.5) v = Math.round(v / block) * block + (rng() - 0.5) * 8; else u = Math.round(u / block) * block + (rng() - 0.5) * 8;
      const x = cx + u * c - v * s, z = cz + u * s + v * c, k = rng();
      lamp(x, z, 8, main ? (k < 0.5 ? LED : WHITE) : k < 0.5 ? SODIUM : k < 0.82 ? LED : WARM, main ? 1.05 : 0.6 + rng() * 0.45);
    }
  }
  return { lamps, near };
}

/** Build them; `update(daylight, eye)` once a frame. */
export function addNightLights(world) {
  const { lamps, near } = countryLamps(world.approachBuildings?.footprints || [], (x, z) => TERRAIN.heightAt(x, z), world.country), n = lamps.length;
  const array = (size, f) => { const a = new Float32Array(n * size); lamps.forEach((l, i) => { const v = f(l); for (let k = 0; k < size; k++) a[i * size + k] = size > 1 ? v[k] : v; }); return new THREE.BufferAttribute(a, size); };
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', array(3, (l) => [l.x, l.y, l.z])); geometry.setAttribute('color', array(3, (l) => l.color)); geometry.setAttribute('size', array(1, (l) => l.size)); geometry.setAttribute('bright', array(1, () => 1));
  // sorted by when they come on: at dusk only the first of them are drawn
  const order = lamps.map((_, i) => i).sort((a, b) => lamps[a].first - lamps[b].first); geometry.setIndex(order);
  const air = world.lights.material, material = air.clone();
  // (its own strength, the same air: haze, cloud and the pixel ratio are the airfield lights')
  material.uniforms = { ...air.uniforms, uIntensity: { value: 1.0 } };
  const points = new THREE.Points(geometry, material); points.name = 'Country lights'; points.frustumCulled = false; points.renderOrder = 5; points.visible = false; world.scene.add(points);

  // the glow of the larger towns on the haze above them
  const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d'); g.scale(1, 0.5);
  const f = g.createRadialGradient(64, 128, 0, 64, 128, 64); f.addColorStop(0, 'rgba(255,255,255,1)'); f.addColorStop(0.35, 'rgba(255,255,255,.42)'); f.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = f; g.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(c), glow = new THREE.Group(); glow.name = 'Town glow'; glow.visible = false; world.scene.add(glow);
  for (const [name, lon, lat, , radius, , strength] of TOWNS) if (strength) {
    const [x, z] = placeOf(lon, lat), s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: new THREE.Color(1, 0.58, 0.28), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0 }));
    s.name = name; s.center.set(0.5, 0); s.position.set(x, TERRAIN.heightAt(x, z) - 40, z); s.scale.set(radius * 7, radius * 1.15, 1); s.userData.strength = strength; s.renderOrder = -1; glow.add(s);
  }
  const night = { points, glow, count: n, near, lit: 0 };
  night.update = (daylight, eye) => {
    // dusk: some two thirds; night: all but those who sleep
    const share = daylight >= 0.6 ? 0 : daylight > 0.1 ? 0.62 : 0.94, below = !world.hasDeck || eye.y < world.cloudBase;
    points.visible = share > 0; night.lit = Math.round(n * share); geometry.setDrawRange(0, night.lit);
    glow.visible = share > 0 && below && (world.visibility || 0) > 8000;
    if (glow.visible) for (const s of glow.children) s.material.opacity = s.userData.strength * (daylight > 0.1 ? 0.05 : 0.10) * Math.min(1, s.position.distanceTo(eye) / 5000);
  };
  world.nightLights = night; return night;
}

/**
 * The aircraft's landing lights on the ground ahead. What is there is made brighter, not painted over: the
 * runway's stones and paint stand out of the dark. (Only in the frame with more than eight bits: World.composer.)
 */
export class LandingLightPool {
  constructor(scene) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 128, 256); g.globalCompositeOperation = 'lighter';
    for (const [x, y, rx, ry, a] of [[52, 150, 34, 98, 0.55], [76, 150, 34, 98, 0.55], [64, 186, 26, 62, 0.5]]) { g.save(); g.translate(x, y); g.scale(rx, ry); const f = g.createRadialGradient(0, 0.25, 0, 0, 0, 1); f.addColorStop(0, `rgba(255,255,255,${a})`); f.addColorStop(0.45, `rgba(255,255,255,${a * 0.42})`); f.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = f; g.fillRect(-1, -1, 2, 2); g.restore(); }
    this.material = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.material); this.mesh.name = 'Landing light pool'; this.mesh.renderOrder = 4; this.mesh.visible = false; scene.add(this.mesh);
  }
  /** @param at { x, z, height, heading } of the aircraft @param power 0..1, 0: off */
  update(at, power) {
    const m = this.mesh; m.visible = !!at && power > 0.02 && at.height < 130; if (!m.visible) return;
    const reach = 74 + at.height * 7.5, long = 150 + at.height * 9, wide = 62 + at.height * 3.6, x = at.x + Math.sin(at.heading) * (reach + 14), z = at.z - Math.cos(at.heading) * (reach + 14);
    m.position.set(x, TERRAIN.heightAt(x, z) + 0.09, z); m.rotation.y = -at.heading; m.scale.set(wide, 1, long);
    this.material.color.setScalar(power * 52 / (1 + (at.height / 22) ** 2)); this.material.color.b *= 0.9;
  }
}
