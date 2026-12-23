// The woods, scrub and hedgerows under the approach to runway 09, traced from the aerial photographs (m, world
// x and z). The photographs show them, but only as a flat picture: seen from 200 ft that is a green stain.
import { makeRng } from '../physics/atmosphere.js';

const near = (list) => list.map(([x, y]) => [Math.round(-3900 + x * 2.275), Math.round(-1000 + y * 2.283)]);   // read off airport.webp
const far = (list) => list.map(([x, y]) => [Math.round(-6700 + x * 4.93), Math.round(-1000 + y * 4.94)]);       // read off approach.webp

/** [outline, metres between trees, kind] */
export const WOODS = [
  [near([[135, 88], [215, 40], [270, 22], [330, 20], [345, 75], [375, 135], [285, 215], [345, 322], [265, 368], [245, 358], [200, 385], [165, 352], [205, 295], [185, 240], [195, 215], [245, 175], [225, 145], [180, 150], [140, 140]]), 11, 'wood'],
  [near([[740, 330], [840, 290], [912, 330], [925, 375], [890, 405], [840, 460], [780, 520], [700, 550], [662, 552], [655, 535], [690, 510], [772, 450]]), 10.5, 'wood'],
  [near([[930, 395], [985, 395], [1055, 410], [1055, 640], [1000, 600], [900, 560], [870, 480]]), 15, 'scrub'],
  [near([[850, 205], [960, 172], [1030, 100], [1050, 118], [985, 215], [930, 262], [852, 262]]), 13, 'wood'],
  [far([[470, 325], [500, 300], [548, 288], [592, 302], [608, 335], [560, 372], [512, 398], [482, 365]]), 12, 'wood'],
  [far([[218, 285], [288, 245], [286, 276], [240, 310]]), 13, 'wood'],
];
/** Rows of trees along the edges of fields. */
export const HEDGES = [
  near([[285, 215], [410, 415], [480, 535], [605, 715]]), near([[410, 415], [565, 325]]), near([[640, 285], [700, 255]]),
  near([[375, 135], [470, 78], [610, 20]]), near([[610, 20], [660, 160], [700, 255], [772, 445]]), near([[470, 78], [420, 12]]),
  near([[738, 105], [800, 65], [845, 66], [848, 250]]), near([[605, 715], [700, 590], [800, 490], [885, 405]]), near([[370, 620], [480, 540]]), near([[370, 620], [200, 385]]),
  near([[8, 415], [160, 350]]),
];

/**
 * Trees in the gardens of the villages and beside the farms: a house stands among trees, not on a bare field.
 * @param buildings { x, z, w, d } @param share how many of the houses have some
 */
export function gardenTrees(buildings, { aspect, blocked, share = 0.7 }) {
  const rng = makeRng(5521), out = [];
  for (const b of buildings) {
    const n = rng() < share ? 1 + Math.floor(rng() * 2.6) : 0;
    for (let i = 0; i < n; i++) {
      const a = rng() * 6.283, r = Math.hypot(b.w, b.d) / 2 + 12.6 + rng() * 13, x = b.x + Math.cos(a) * r, z = b.z + Math.sin(a) * r, pick = rng(), size = rng(), type = Math.floor(rng() * 4), yaw = rng() * Math.PI;
      if (Math.min(30, roomFor(x, z)) < 7 || (x > 1500 && x < 3400 && Math.abs(z) < 180) || blocked(x, z)) continue;
      const row = pick < 0.34 ? 0 : pick < 0.62 ? 7 : pick < 0.86 ? 8 : 4 + Math.floor(size * 2.99), h = Math.min(roomFor(x, z), 6.5 + size * 9);
      out.push({ x, z, type, row, h, w: Math.min(23.5, h * aspect[row] * (0.95 + rng() * 0.2)), yaw });
    }
  }
  return out;
}

const inside = (p, x, z) => { let hit = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) hit = !hit; return hit; };
/** How tall a tree may be (m): none within 60 m of the approach lights' line, then higher the further off it. */
export const roomFor = (x, z) => { if (x < -2750) return 30; const off = Math.abs(z); return off < 60 ? 0 : 6 + (off - 60) * 0.2; };

/** Ground past the runway's western end where trees may stand (nothing within 300 m of the end, or beside the taxiway). */
export const westClear = (x, z) => x < -1800 || (x < -1560 && Math.abs(z) > 230);

/** Trees as addWoodland places them: { x, z, type, row, h, w, yaw }. @param aspect of each row of the tree atlas @param blocked (x, z): a house or a road */
export function westWoods({ aspect, blocked, sparser = 1 }) {
  const rng = makeRng(90917), out = [];
  const plant = (x, z, kind) => {
    const pick = rng(), size = rng(), type = Math.floor(rng() * 4), yaw = rng() * Math.PI, room = roomFor(x, z);
    if (room <= 0 || blocked(x, z)) return;
    const bush = kind === 'scrub' ? pick < 0.7 : pick < 0.06;
    let row = bush ? 1 + Math.floor(size * 2.99) : pick < 0.4 ? 0 : pick < 0.72 ? 7 : pick < 0.93 ? 8 : 4 + Math.floor(size * 2.99);
    let h = bush ? 2.5 + size * 3 : (kind === 'hedge' ? 7 : 12) + size * 8;
    if (h > room) { h = room * (0.8 + 0.2 * size); if (h < 5) row = 1 + Math.floor(size * 2.99); }
    out.push({ x, z, type, row, h, w: Math.min(23.5, h * aspect[row] * (0.95 + rng() * 0.2)), yaw });
  };
  for (const [outline, step, kind] of WOODS) {
    const s = step * sparser, xs = outline.map((p) => p[0]), zs = outline.map((p) => p[1]);
    for (let x = Math.min(...xs); x < Math.max(...xs); x += s) for (let z = Math.min(...zs); z < Math.max(...zs); z += s) {
      const px = x + (rng() - 0.5) * s * 0.9, pz = z + (rng() - 0.5) * s * 0.9; if (inside(outline, px, pz)) plant(px, pz, kind);
    }
  }
  for (const line of HEDGES) for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], long = Math.hypot(bx - ax, bz - az);
    for (let d = rng() * 9; d < long; d += (7 + rng() * 12) * sparser) plant(ax + (bx - ax) * d / long + (rng() - 0.5) * 4, az + (bz - az) * d / long + (rng() - 0.5) * 4, 'hedge');
  }
  return out;
}
