// Banks of cloud that hang on the mountainsides in fair weather, more of them and lower in the morning: long and flat, a few
// hundred metres out from the slope, over the woods. The same bodies of cloud as the fair-weather ones in the sky
// (js/world/clouds.js), or, where those are not drawn, the same sprites.
import * as THREE from 'three';
import { alpsHeight } from './heights.js';
import { makeRng } from '../physics/atmosphere.js';

/** Where the slope north (-1) or south (1) of a place has the height y: metres from the middle of the valley, or null. */
export function slopeAt(x, y, side) { for (let d = 1400; d < 9500; d += 50) if (alpsHeight(x, side * d) > y) return d; return null; }

/** The banks, each of a few ragged bodies one beside the other: { x, y, z, w, h, d, turn, thin, bank, morning: only then }. None nearer to the approach than 1.5 km. */
export function layBanks() {
  const rng = makeRng(977), out = []; let bank = 0;
  for (const side of [-1, 1]) for (let x = -7000; x < 17000; x += 2300 + rng() * 1700) {
    const morning = rng() < 0.5, level = (morning ? 300 : 620) + rng() * 360, n = 2 + Math.floor(rng() * 3); bank++;
    for (let k = 0, along = x; k < n; k++) {
      const w = 1000 + rng() * 900, h = 330 + rng() * 260, d = 480 + rng() * 260, y = level + (rng() - 0.5) * 150, back = Math.min(...[-0.35, 0, 0.35].map((q) => slopeAt(along + q * w, y - h * 0.3, side) ?? 1e9));
      if (back < 9000 && back - d * 1.1 > 1500) out.push({ x: along, y, z: side * (back - d * 0.6), w, h, d, turn: (rng() - 0.5) * 0.5, thin: 0.055 + rng() * 0.10, seed: rng() * 100, bank, morning }); along += w * (0.55 + rng() * 0.35);
    }
  }
  return out;
}

export function addBanks(world) {
  const list = layBanks(), bodies = [];
  if (world.cumulus) for (const b of list) { const m = world.cumulus.hang(b); bodies.push(m); }
  else { const maps = [0, 1, 2].map((k) => world.cloudGroup.children[k].material.map); for (const b of list) { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: maps[Math.floor(b.seed) % 3], transparent: true, depthWrite: false, fog: true })); m.scale.set(b.w * 1.15, b.h * 0.8, 1); m.position.set(b.x, b.y, b.z); m.userData.bank = b; world.scene.add(m); bodies.push(m); } }
  const banks = world.alps.banks = { list, bodies, shown: 0, configure(w) {
    const fair = w.scenario.id === 'clear', color = w.tod === 'night' ? 0x1c2230 : w.tod === 'dusk' ? 0xc79a80 : 0xf2f4f7; banks.shown = 0;
    bodies.forEach((m, i) => { const b = world.cumulus ? list[i] : m.userData.bank; m.visible = fair && (w.morning || !b.morning); if (m.visible) banks.shown++; if (m.isSprite) { m.material.color.set(color); m.material.opacity = 0.3 + b.thin * 2.5; } });
  } };
  if (world.scenario) banks.configure(world); return banks;
}
