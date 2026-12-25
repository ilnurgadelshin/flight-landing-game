// The woods on Westhaven's ridges. The photographs were taken in a dry month without leaves, and are blurred out there: the
// hills were smooth and brown. In truth they are forest from the foot up, with a clearing here and there on the level tops.
// One rule says where (`wooded`), for the ground's colour (landscape.js: an attribute of the land's corners) and for the
// trees: about one for every 17 m, each a picture of a whole one, in the order of a lottery (js/alps/woods.js).
import * as THREE from 'three';
import { TERRAIN } from '../physics/terrain.js';
import { makeRng } from '../physics/atmosphere.js';
import { wildData } from '../alps/wild.js';
import { woodsOf } from '../alps/woods.js';
import { createWorkSlices } from './work-slices.js';

const CELL = 17, SIDE = 3400, AREA = { x0: -11900, x1: 23800, z0: -8500, z1: 8500 }, LESS = { x0: -8500, x1: 18700, z0: -6800, z1: 6800 }, UNIT = 0.1;
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (i, j) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Smooth noise from 0 to 1. */
export function drift(x, z) { const i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v; }

/** How much of a wood stands at a place, 0 to 1: `y` its height, `slope` its fall (metres in a metre). None about the airport. */
export function wooded(x, z, y, slope) {
  if (y < 8) return 0; const field = Math.max(Math.abs(x) - 2300, Math.abs(z) - 900); if (field < 0) return 0;
  const edge = drift(x / 210 + 5, z / 210), high = smooth(34, 64, y + 34 * (edge - 0.5)), steep = smooth(0.06, 0.11, slope + 0.05 * (edge - 0.5)) * smooth(10, 24, y), clearing = smooth(0.66, 0.74, drift(x / 760, z / 760 + 9)) * (1 - smooth(0.06, 0.11, slope));
  return Math.max(high, steep) * (1 - clearing) * smooth(0, 500, field);
}

/** The ground's grass and the roof of a wood in one picture, as a chip reads sixteen at the most. Red: how light the grass is (its root); green: how high a crown is; blue, alpha: which way it faces, to the east and to the south. */
export function groundWeave(image) {
  const n = 512, canvas = document.createElement('canvas'); canvas.width = canvas.height = n; const g = canvas.getContext('2d', { willReadFrequently: true }); g.drawImage(image, 0, 0, n, n);
  const grass = g.getImageData(0, 0, n, n).data, roof = wildData(), m = Math.sqrt(roof.length / 4), out = new Uint8Array(n * n * 4), line = Float32Array.from({ length: 256 }, (_, v) => (v / 255) ** 2.2);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const p = (y * n + x) * 4, q = ((n - 1 - y) * n + x) * 4; out[p] = 255 * Math.sqrt(line[grass[q]] * 0.27 + line[grass[q + 1]] * 0.55 + line[grass[q + 2]] * 0.18);
    const u = x / n * m, v = y / n * m, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, i1 = (i + 1) % m, j1 = (j + 1) % m; for (let k = 0; k < 3; k++) out[p + 1 + k] = (roof[(j * m + i) * 4 + k] * (1 - a) + roof[(j * m + i1) * 4 + k] * a) * (1 - b) + (roof[(j1 * m + i) * 4 + k] * (1 - a) + roof[(j1 * m + i1) * 4 + k] * a) * b;
  }
  canvas.width = canvas.height = 1; const t = new THREE.DataTexture(out, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

/** Every tree by squares, as js/alps/woods.js has them. `free`: may one stand here? */
export async function hillTrees(free, share = 1, pause = null, area = AREA) {
  const blocks = [], h = TERRAIN.heightAt, n = SIDE / CELL;
  for (let z0 = area.z0; z0 < area.z1; z0 += SIDE) for (let x0 = area.x0; x0 < area.x1; x0 += SIDE) {
    const rng = makeRng(7717 + Math.round(x0 / SIDE) * 131 + Math.round(z0 / SIDE) * 17), list = [], cx = x0 + SIDE / 2, cz = z0 + SIDE / 2, y0 = Math.round(h(cx, cz)); let lo = 1e9, hi = -1e9;
    for (let j = 0; j < n; j++) { const rest = j % 25 ? null : pause?.checkpoint(); if (rest) await rest; for (let i = 0; i < n; i++) {
      const pick = rng(), x = x0 + (i + rng()) * CELL, z = z0 + (j + rng()) * CELL, size = rng(), look = rng(); if (pick > share) continue; const y = h(x, z); if (y < 8) continue;
      const slope = Math.hypot(h(x + 24, z) - h(x - 24, z), h(x, z + 24) - h(x, z - 24)) / 48; if (wooded(x, z, y, slope) < 0.35 + 0.4 * look) continue;
      const needles = look < 0.10 + 0.5 * smooth(0.60, 0.78, drift(x / 420 + 31, z / 420)), tall = needles ? 12 + 9 * size : 10.5 + 9 * size, wide = needles ? tall * (0.32 + 0.1 * pick) : tall * (0.66 + 0.24 * look), out = Math.abs(x) - 1500;
      // (well under any way in or out, a tree's height and more)
      if ((out > 0 && Math.abs(z) < 260 + out * 0.09 && y + tall + 25 > 15 + out * 0.035) || !free(x, z)) continue;
      list.push([x - cx, y - 0.4 - y0, z - cz, (needles ? 1 : -1) * (1 + Math.floor(rng() * 6000)), wide * 12, tall * 5, rng() * 256]); lo = Math.min(lo, y); hi = Math.max(hi, y + tall);
    } }
    if (!list.length) continue;
    for (let k = list.length - 1; k > 0; k--) { const q = Math.floor(rng() * (k + 1)); [list[k], list[q]] = [list[q], list[k]]; }
    const place = new Int16Array(list.length * 4), tree = new Uint8Array(list.length * 4); list.forEach((t, k) => { place.set([t[0] / UNIT, t[1] / UNIT, t[2] / UNIT, t[3]], k * 4); tree.set([Math.min(255, t[4]), Math.min(255, t[5]), t[6], k / list.length * 256], k * 4); });
    blocks.push({ x: cx, y: y0, z: cz, lo, hi, n: list.length, place, tree });
  }
  return blocks;
}

/** Plant them (a phone draws none farther than 5.6 km, so it has those about the ways in and out; after the houses, roads and the reviewed cover are known). */
export async function addHillWoods(world) {
  // (not where the reviewed cover has a field; in its woods, which have few trees far from the approach, between those)
  const field = (x, z) => { const c = world.approachCorridor?.sample(x, z); return c ? c[0] + c[1] : 0; };
  const free = (x, z) => field(x, z) < 0.3 && !world.approachBuildingExcludes?.(x, z) && !world.approachRoadExcludes?.(x, z) && !world.approachSiteExcludes?.(x, z);
  world.hillWoods = woodsOf(world, await hillTrees(free, world.lowDetail && world.quality !== 'high' ? 0.6 : 1, createWorkSlices(), world.lowDetail ? LESS : AREA), SIDE, 'Woods on the ridges', [1.24, 1.10, 1.02], 6800); return world.hillWoods;
}
