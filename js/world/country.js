// Westhaven's country: the town beside the way to and from runway 09, the villages and farms, their real houses, barns, streets, driveways,
// yards and lawns, the creeks and ponds, over 28 by 16 km (assets/scenery/country.json, made by tools/prepare-country.py). The houses are raised and drawn as Innsbruck's (js/alps/city.js, houses.js):
// their walls and roofs have measures of their own, windows, boards and shingles are worked out in the material. What lies on
// the ground is cut along the land's own triangles like the fields (fields.js), each kind a little before the last in depth.
// In the town houses and trees cast their shade into one map, drawn from above for each sun (js/alps/shade.js); elsewhere a house has a plain one.
import * as THREE from 'three';
import { Lot, filled, raise } from '../alps/city.js';
import { STYLE, houseMaterial } from '../alps/houses.js';
import { Shade } from '../alps/shade.js';
import { TRIM, Trims } from '../alps/trims.js';
import { makeRng } from '../physics/atmosphere.js';
import { DULL_GLSL } from './airport-ground.js';
import { cutToPatches } from './fields.js';
import { sceneryGroundCell, sceneryGroundHeight } from './scenery-ground.js';
import { createWorkSlices } from './work-slices.js';

/** The stretch whose houses and trees shade each other (m): its middle, how wide and how deep. */
export const TOWN = { x: -5350, z: -1200, w: 3700, d: 3600 };
export const HOUSE = { HOUSE: 0, SHED: 1, SHOP: 2, HALL: 3, SPIRE: 4, HOME: 5, BARN: 6, SILO: 7 };
const GROUND = { LAWN: 0, YARD: 1, DRIVE: 2, PAVEMENT: 3, STREET: 4, MAIN: 5, BANK: 6, WATER: 7 }, SHORE = 2.2, SIDE = 5000, UNIT = 0.08, STREETS_TO = 6500, BED_FAR = [260, 1100];       // (positions are whole numbers of 8 cm; streets are drawn this far)

const steps = (list, from = 0) => { const out = []; let x = 0, z = 0; for (let i = from; i < list.length; i += 2) out.push([(x += list[i]) / 10, (z += list[i + 1]) / 10]); return out; };
let asked = null;
/** The file (read once), in metres: { houses: [{ kind, x, z, eaves, rise, roof, ring, w, d, angle }], streets: [{ kind, town, width, points }], drives, yards, lawns, creeks: [{ width, points }], ponds } */
export const readCountry = () => (asked ??= fetch(new URL('../../assets/scenery/country.json', import.meta.url)).then((r) => { if (!r.ok) throw new Error(`Country: HTTP ${r.status}`); return r.json(); }).then(unpack));
export function unpack(data) {
  const house = ([kind, x, z, eaves, rise, colour, ...c]) => {
    const ring = [], r = (colour >> 10) * 8 + 4, g = (colour >> 5 & 31) * 8 + 4, b = (colour & 31) * 8 + 4;
    if (c.length === 3) { const a = c[2] * Math.PI / 900, ux = Math.cos(a) * c[0] / 20, uz = Math.sin(a) * c[0] / 20, vx = Math.sin(a) * c[1] / 20, vz = -Math.cos(a) * c[1] / 20; for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) ring.push([x / 10 + ux * s + vx * t, z / 10 + uz * s + vz * t]); }
    else for (let i = 0; i < c.length; i += 2) ring.push([(x + c[i]) / 10, (z + c[i + 1]) / 10]);
    const dx = ring[1][0] - ring[0][0], dz = ring[1][1] - ring[0][1], l = Math.hypot(dx, dz) || 1, u = ring.map(([px, pz]) => ((px - ring[0][0]) * dx + (pz - ring[0][1]) * dz) / l), v = ring.map(([px, pz]) => ((pz - ring[0][1]) * dx - (px - ring[0][0]) * dz) / l), w = Math.max(...u) - Math.min(...u), d = Math.max(...v) - Math.min(...v), mu = (Math.max(...u) + Math.min(...u)) / 2, mv = (Math.max(...v) + Math.min(...v)) / 2;
    return { kind, x: ring[0][0] + (dx * mu - dz * mv) / l, z: ring[0][1] + (dz * mu + dx * mv) / l, w, d, angle: Math.atan2(dz, dx), eaves: eaves / 10, rise: rise / 10, roof: [r, g, b], ring };
  };
  return { houses: data.houses.map(house), older: (data.older || []).map(([of, ...row]) => ({ of, ...house(row) })), streets: data.streets.map((s) => ({ kind: s[0], town: !!s[1], width: s[2] / 10, points: steps(s, 3) })), drives: data.drives.map((d) => steps(d)), yards: data.yards.map((p) => p.map((r) => steps(r))), lawns: data.lawns.map((p) => p.map((r) => steps(r))), creeks: (data.creeks || []).map((c) => ({ width: c[0] / 10, points: steps(c, 1) })), ponds: (data.ponds || []).map((p) => p.map((r) => steps(r))), bridges: (data.bridges || []).map(bridge) };
}
/** One bridge: where its road crosses the water, the way that runs (`u`), and its railings: { x, z: the middle, long, out: metres from the middle of the road, side: 1 on its right }. */
function bridge([kind, town, x, z, turn, half, ...s]) {
  const a = turn * Math.PI / 900, u = [Math.cos(a), Math.sin(a)], rails = [];
  for (const side of [-1, 1]) { const [out, at, long] = s.slice(side < 0 ? 0 : 3).map((v) => v / 10); if (long) rails.push({ side, out, at, long, x: x / 10 - u[1] * side * out + u[0] * at, z: z / 10 + u[0] * side * out + u[1] * at }); }
  return { kind, town: !!town, x: x / 10, z: z / 10, u, half: half / 10, rails };
}

/** Is there a house, a street or water within `margin` metres of a place? → (x, z, margin) => boolean */
export function taken({ houses, streets, creeks = [], ponds = [] }) {
  const shores = ponds.flatMap((p) => p.map((r) => ({ width: 1, points: [...r, r[0]] })));
  const G = 60, grid = new Map(), put = (x0, x1, z0, z1, item) => { for (let i = Math.floor(x0 / G); i <= x1 / G; i++) for (let j = Math.floor(z0 / G); j <= z1 / G; j++) { const key = i * 4096 + j; if (!grid.has(key)) grid.set(key, []); grid.get(key).push(item); } }, REACH = 12;
  for (const b of houses) { const r = Math.hypot(b.w, b.d) / 2 + REACH; put(b.x - r, b.x + r, b.z - r, b.z + r, { x: b.x, z: b.z, w: b.w / 2, d: b.d / 2, c: Math.cos(b.angle), s: Math.sin(b.angle) }); }
  for (const s of [...streets, ...creeks, ...shores]) for (let i = 1; i < s.points.length; i++) { const [a, b] = [s.points[i - 1], s.points[i]], r = s.width / 2 + REACH; put(Math.min(a[0], b[0]) - r, Math.max(a[0], b[0]) + r, Math.min(a[1], b[1]) - r, Math.max(a[1], b[1]) + r, { a, b, r: s.width / 2 }); }
  const wide = ponds.map((p) => { const xs = p[0].map((q) => q[0]), zs = p[0].map((q) => q[1]); return { p, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }; });
  const afloat = (x, z) => wide.some((w) => { if (x < w.x0 || x > w.x1 || z < w.z0 || z > w.z1) return false; let odd = false; for (const r of w.p) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > z !== r[j][1] > z && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) odd = !odd; return odd; });
  return (x, z, margin = 3) => { if (afloat(x, z)) return true; for (const q of grid.get(Math.floor(x / G) * 4096 + Math.floor(z / G)) || []) {
    if (q.a) { const dx = q.b[0] - q.a[0], dz = q.b[1] - q.a[1], t = Math.max(0, Math.min(1, ((x - q.a[0]) * dx + (z - q.a[1]) * dz) / (dx * dx + dz * dz || 1))); if (Math.hypot(x - q.a[0] - dx * t, z - q.a[1] - dz * t) < q.r + margin) return true; }
    else { const dx = x - q.x, dz = z - q.z; if (Math.abs(dx * q.c + dz * q.s) < q.w + margin && Math.abs(dz * q.c - dx * q.s) < q.d + margin) return true; }
  } return false; };
}

/** The trees of the gardens, some along the streets, and those on the banks of the creeks: [x, z, how tall, how wide]. `free(x, z, margin)`: is there room? */
export function gardens({ houses, streets, creeks = [] }, blocked) {
  const rng = makeRng(60913), out = [], stand = (x, z, tall, wide) => { if (!blocked(x, z, 2.2 + wide * 0.16)) out.push([x, z, tall, wide]); };
  for (const b of houses) {
    if (b.kind === HOUSE.HALL || b.kind === HOUSE.SPIRE) continue; const n = b.kind === HOUSE.HOUSE ? 1 + Math.floor(rng() * 3.4) : rng() < 0.4 ? 1 : 0;
    for (let i = 0; i < n; i++) { const a = rng() * 6.283, r = Math.hypot(b.w, b.d) / 2 + 3 + rng() * 15, bush = rng() < 0.3, size = rng(); stand(b.x + Math.cos(a) * r, b.z + Math.sin(a) * r, bush ? 1.6 + 2.2 * size : 6.5 + 9.5 * size, bush ? 2.4 + 2 * size : 5.5 + 5.5 * size); }
  }
  for (const s of streets) if (s.town && s.kind < 2) for (let i = 1; i < s.points.length; i++) {
    const [ax, az] = s.points[i - 1], [bx, bz] = s.points[i], l = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / l, nz = (bx - ax) / l;
    for (let d = 9 * rng(); d < l; d += 13 + 22 * rng()) { const side = rng() < 0.5 ? 1 : -1, o = side * (s.width / 2 + 4.6), size = rng(), x = ax + (bx - ax) * d / l + nx * o, z = az + (bz - az) * d / l + nz * o; if (!blocked(x, z, 2.4)) out.push([x, z, 6 + 6 * size, 5 + 3.5 * size]); }
  }
  for (const s of creeks) if (s.width > 3) for (let i = 1; i < s.points.length; i++) {
    const [ax, az] = s.points[i - 1], [bx, bz] = s.points[i], l = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / l, nz = (bx - ax) / l;
    for (const side of [1, -1]) if (rng() < l / 11) { const d = rng() * l, o = side * (s.width / 2 + 3.4 + 7 * rng() ** 2), size = rng(), bush = rng() < 0.3, x = ax + (bx - ax) * d / l + nx * o, z = az + (bz - az) * d / l + nz * o; if (Math.sin(x / 210) + Math.sin(z / 170 + x / 390) > -0.9 && !blocked(x, z, 1.6)) out.push(bush ? [x, z, 1.8 + 2.4 * size, 3 + 2 * size] : [x, z, 7 + 8 * size, 6 + 5 * size]); }
  }
  return out;
}

// what the walls are painted, of boards and of brick (sRGB); shops, halls and sheds
const BOARDS = [[230, 230, 226], [220, 220, 214], [222, 215, 198], [206, 205, 200], [190, 194, 194], [192, 197, 184], [208, 199, 180], [184, 184, 179], [214, 210, 202], [172, 179, 183]], BRICK = [[138, 116, 106], [146, 122, 112], [130, 109, 100], [152, 132, 121]], SHOPS = [[146, 122, 110], [188, 180, 166], [166, 158, 148], [208, 202, 190], [138, 114, 104]], HALLS = [[200, 200, 194], [188, 190, 186], [212, 204, 188], [172, 176, 174]], BARNS = [[212, 210, 203], [200, 197, 188], [126, 84, 74], [118, 78, 70], [168, 162, 152], [184, 182, 176]], SHEDS = [[200, 195, 184], [152, 104, 90], [174, 162, 144], [190, 190, 186], [140, 126, 110]];
/** Shingles or sheet metal in the photograph's colour (a sunlit roof in it is paler than its shingles). */
const roofPaint = ([r, g, b], h, metal) => { const l = 0.3 * r + 0.59 * g + 0.11 * b, dim = (metal ? 98 : 72) + 0.32 * Math.max(0, Math.min(130, l - 70)) + (h - 0.5) * 14; return [r - l, g - l + 1, b - l].map((v) => Math.max(40, Math.min(200, dim + v * 0.5))); };

/** All houses as meshes by squares of 5 km, the largest first, so that far off only those are drawn: { group, squares, trims, count }. */
export async function buildHouses(houses, { low, smooth, ground, night, light, shade, pause = null, bridges = [] }) {
  const group = new THREE.Group(), material = houseMaterial(night, light), trims = new Trims(low, smooth), lots = new Map(), squares = []; group.name = 'The town';
  for (const b of houses) { const key = `${Math.floor(b.x / SIDE)}:${Math.floor(b.z / SIDE)}`; if (!lots.has(key)) lots.set(key, []); lots.get(key).push(b); }
  for (const [key, list] of lots) {
    const size = (b) => Math.sqrt(b.w * b.d) * (b.eaves + b.rise), keep = (low ? list.filter((b) => b.kind !== HOUSE.SHED) : list).sort((a, b) => size(b) - size(a)), [ox, oz] = key.split(':').map((q) => (+q + 0.5) * SIDE), oy = 300, ends = [];
    const lot = new Lot(keep.reduce((n, b) => n + b.ring.length * 9 + 26, 0), ox, oy, oz, UNIT);
    for (const b of keep) { house(lot, b, { ground, trims, shade }); ends.push(lot.index.length); if (ends.length % 64 === 0) { const wait = pause?.checkpoint(); if (wait) await wait; } }
    const mesh = new THREE.Mesh(lot.geometry(), material); mesh.position.set(ox, oy, oz); mesh.scale.setScalar(UNIT); mesh.name = `Town ${key}`; mesh.castShadow = false; mesh.receiveShadow = !low; group.add(mesh); squares.push({ mesh, ends, sizes: keep.map(size), x: ox, z: oz });
  }
  for (const b of bridges) buildBridge(b, trims, ground);
  trims.finish(night, light); group.add(trims.group);
  const update = (eye) => {
    for (const p of squares) { const away = Math.max(0, beside(p, eye) - 500), least = (away * (low ? 0.0029 : 0.0013)) ** 2; let a = 0, b = p.sizes.length; if (least > p.sizes[b - 1]) while (a < b) { const m = (a + b) >> 1; if (p.sizes[m] >= least) a = m + 1; else b = m; } else a = b; p.mesh.geometry.setDrawRange(0, a ? p.ends[a - 1] : 0); p.mesh.visible = a > 0; }
    trims.update(eye);
  };
  return { group, squares, trims, count: houses.length, update };
}
/** How far a square is from the eye (m). */
const beside = (p, eye) => Math.hypot(Math.max(0, Math.abs(p.x - eye.x) - SIDE / 2), Math.max(0, Math.abs(p.z - eye.z) - SIDE / 2), eye.y * 0.7);

/** One house into its square, with its shade, chimney and porch. */
function house(lot, b, { ground, trims, shade }) {
  const { kind, ring, x, z } = b, feet = ring.map(([px, pz]) => ground(px, pz)), low = Math.min(...feet), h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1, area = b.w * b.d, n = ring.length; let k = 0; const chance = () => { k++; return Math.abs(Math.sin(h * 917.3 + k * 78.233) * 43758.5453) % 1; }, of = (list) => list[Math.floor(chance() * list.length)];
  const top = Math.max(feet.reduce((a, q) => a + q, 0) / n, low + 0.6) + b.eaves, brick = kind === HOUSE.HOUSE && chance() < (b.eaves > 4 ? 0.34 : 0.22), wall = (kind === HOUSE.SHOP ? of(SHOPS) : kind === HOUSE.HALL ? of(HALLS) : kind === HOUSE.SHED ? of(SHEDS) : kind === HOUSE.BARN ? of(BARNS) : kind === HOUSE.SILO ? b.roof : kind === HOUSE.SPIRE ? [222, 220, 214] : brick ? of(BRICK) : of(BOARDS)).map((q) => q * (0.80 + 0.12 * chance()));
  const style = kind === HOUSE.SHED || kind === HOUSE.SPIRE || kind === HOUSE.BARN || kind === HOUSE.SILO ? STYLE.SHED : kind === HOUSE.HALL ? STYLE.WORKS : kind === HOUSE.SHOP ? (b.eaves > 5 ? STYLE.HOUSE : STYLE.OFFICE) : STYLE.HOUSE, metal = kind === HOUSE.HALL || kind === HOUSE.SHED || kind === HOUSE.BARN || kind === HOUSE.SILO;
  if (kind === HOUSE.SPIRE) {                                     // a tower with a steep roof of four sides
    const tile = roofPaint(b.roof, h, true), mid = lot.v; lot.seed = Math.floor(h * 255); lot.style = STYLE.SHED; lot.shown = b.roof; lot.rise = 0;
    for (let i = 0; i < 4; i++) {
      const [p, q] = [ring[i], ring[(i + 1) % 4]], L = Math.hypot(q[0] - p[0], q[1] - p[1]), H = top - low; lot.kind = 0; lot.quad(lot.put(p[0], low - 1, p[1], wall, 0, -1, L, H), lot.put(q[0], low - 1, q[1], wall, L, -1, L, H), lot.put(q[0], top, q[1], wall, L, H, L, H), lot.put(p[0], top, p[1], wall, 0, H, L, H));
      lot.kind = 1; const out = (c) => [x + (c[0] - x) * 1.12, z + (c[1] - z) * 1.12], [e, f] = [out(p), out(q)], S = Math.hypot(L / 2, b.rise); lot.index.push(lot.put(e[0], top - 0.1, e[1], tile, 0, 0, L, S), lot.put(f[0], top - 0.1, f[1], tile, L, 0, L, S), lot.put(x, top + b.rise, z, tile, L / 2, S, L, S));
    }
    shade?.add(ring, top - low + b.rise * 0.5, filled(ring)); return mid;
  }
  const { ridge, rise, fill, L } = raise(lot, { at: [x, z], ring, ground: feet, top, rise: b.rise, area, h, style, plaster: wall, tile: (flat) => (flat ? roofPaint(b.roof, h, true) : roofPaint(b.roof, h, metal)), shown: b.roof, out: kind === HOUSE.SILO ? 0.05 : kind === HOUSE.SHED ? 0.25 : 0.5, end: 0.3, near: false });
  shade?.add(ring, top - low + rise * 0.35, fill || filled(ring));
  if (kind !== HOUSE.HOUSE || !ridge || area < 60) return;
  const [a, c] = [ring[0], ring[1]], u = [(c[0] - a[0]) / L[0], (c[1] - a[1]) / L[0]], w = L[3], turn = Math.atan2(-u[1], u[0]), at = (t, o) => [a[0] + u[0] * t - u[1] * o, a[1] + u[1] * t + u[0] * o];           // (along the first side, and out from it)
  if (chance() < 0.66) { const t = chance() < 0.5 ? 0.5 : L[0] - 0.5, [px, pz] = at(t, -w / 2 + (chance() - 0.5) * w * 0.3); trims.add(TRIM.CHIMNEY, px, top + rise * 0.7, pz, 0.75, rise * 0.3 + 1.1, 0.75, turn, brick ? wall : [126, 78, 62]); }
  if (chance() < 0.6) {                                           // a porch along the front: its roof on posts
    const side = chance() < 0.5 ? 1 : -1, long = Math.min(L[0] * (0.45 + 0.5 * chance()), 11), deep = 2.1, t = L[0] / 2, o = side > 0 ? deep / 2 : -w - deep / 2, floor = low + 0.35, [px, pz] = at(t, o), white = [214, 212, 206];
    trims.add(TRIM.PLAIN, px, floor + 2.55, pz, long + 0.4, 0.22, deep + 0.4, turn, roofPaint(b.roof, h, false), 0, 0.25); trims.add(TRIM.PLAIN, px, low - 0.2, pz, long, 0.5, deep, turn, [150, 146, 138]);
    const posts = Math.max(2, Math.round(long / 3)); for (let i = 0; i < posts; i++) { const [qx, qz] = at(t - long / 2 + 0.1 + (long - 0.2) * i / (posts - 1), side > 0 ? deep - 0.15 : -w - deep + 0.15); trims.add(TRIM.PLAIN, qx, floor, qz, 0.16, 2.6, 0.16, turn, white); }
  }
}

/** What lies on the ground as triangles along the land's own, in squares of 5 km and by kinds: { x, z, position, normal, way (metres across from the middle, along, half its width, kind) }. */
export async function buildGround({ streets, drives, yards, lawns, creeks = [], ponds = [], bridges = [] }, low, pause = null) {
  const squares = new Map(); let position, way, index, known, grid = 0, mx = 0, mz = 0;
  const corner = (p, half, kind) => { const id = `${Math.round(p[0] * 50)}:${Math.round(p[1] * 50)}:${Math.round(p[2] * 20)}:${kind}:${grid}`; let n = known.get(id); if (n !== undefined) return n; n = position.length / 3; known.set(id, n); position.push(p[0], sceneryGroundHeight(p[0] + (mx - p[0]) * 1e-4, p[1] + (mz - p[1]) * 1e-4, low), p[1]); way.push(p[2], p[3], half, kind); return n; };
  const lay = (triangle, half, kind) => cutToPatches(triangle, low, (piece) => { mx = mz = 0; for (const p of piece) { mx += p[0] / piece.length; mz += p[1] / piece.length; } grid = sceneryGroundCell(mx, mz, low).step;
    const key = `${Math.floor(mx / SIDE)}:${Math.floor(mz / SIDE)}`; if (!squares.has(key)) squares.set(key, { x: (Math.floor(mx / SIDE) + 0.5) * SIDE, z: (Math.floor(mz / SIDE) + 0.5) * SIDE, position: [], way: [], index: [], known: new Map() }); ({ position, way, index, known } = squares.get(key));
    const at = piece.map((p) => corner(p, half, kind)); for (let k = 1; k < at.length - 1; k++) { const [a, b, c] = [piece[0], piece[k], piece[k + 1]], up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]); if (Math.abs(up) < 0.01) continue; index.push(at[0], ...(up > 0 ? [at[k], at[k + 1]] : [at[k + 1], at[k]])); } });
  const fill = (rings, kind, half = 0) => { const flat = rings.map((r) => r.map((p) => new THREE.Vector2(...p))), all = rings.flat().map(([x, z]) => [x, z, 0, 0]); for (const t of THREE.ShapeUtils.triangulateShape(flat[0], flat.slice(1))) lay(t.map((i) => all[i]), half, kind); };
  const wait = async () => { const rest = pause?.checkpoint(); if (rest) await rest; };
  for (const p of lawns) { fill(p, GROUND.LAWN); await wait(); } for (const p of yards) { fill(p, GROUND.YARD); await wait(); } for (const p of drives) fill([p], GROUND.DRIVE);
  for (const p of ponds) { fill([widened(p[0], SHORE), widened(p[0], -0.3)], GROUND.BANK, 60); fill(p, GROUND.WATER, 60); await wait(); }
  for (const s of [...mouths(creeks), ...streets]) {
    await wait(); const water = s.kind === undefined, kind = water ? GROUND.WATER : s.kind === 0 ? GROUND.MAIN : GROUND.STREET, half = s.width / 2, pts = s.points, first = pts[0], last = pts[pts.length - 1], n = pts.length;
    // (a little longer than it is: its end lies in the street it comes from)
    const line = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], l1 = i ? [p[0] - a[0], p[1] - a[1]] : [b[0] - p[0], b[1] - p[1]], l2 = i < n - 1 ? [b[0] - p[0], b[1] - p[1]] : l1, u1 = l1.map((v) => v / Math.hypot(...l1)), u2 = l2.map((v) => v / Math.hypot(...l2)), m = [-(u1[1] + u2[1]), u1[0] + u2[0]], k = Math.min(1.6, 2 / Math.max(0.3, m[0] * m[0] + m[1] * m[1])); return { x: p[0], z: p[1], m: m.map((v) => v * k), u: u1 }; });
    if (!s.mouth?.[0]) { line[0].x = first[0] - line[0].u[0] * half * 0.7; line[0].z = first[1] - line[0].u[1] * half * 0.7; } if (!s.mouth?.[1]) { line[n - 1].x = last[0] + line[n - 1].u[0] * half * 0.7; line[n - 1].z = last[1] + line[n - 1].u[1] * half * 0.7; }
    const ribbon = (from, to, kind) => { let along = 0; for (let i = 1; i < n; i++) { const a = line[i - 1], b = line[i], next = along + Math.hypot(b.x - a.x, b.z - a.z), at = (q, o, t) => [q.x + q.m[0] * o, q.z + q.m[1] * o, o, t], [p, q, r, t] = [at(a, from, along), at(b, from, next), at(b, to, next), at(a, to, along)]; lay([p, q, r], half, kind); lay([p, r, t], half, kind); along = next; } };
    // (banks beside the water, not under it: two such large surfaces at one height are not to be told apart from afar)
    if (water) { ribbon(-half - SHORE, 0.3 - half, GROUND.BANK); ribbon(half - 0.3, half + SHORE, GROUND.BANK); } else if (s.town && s.kind < 2) ribbon(-half - 2.9, half + 2.9, GROUND.PAVEMENT); ribbon(-half, half, kind);
  }
  // the bridges' decks: concrete as far out as their railings stand (slabs, drawn between water and street; in a town the pavement has them)
  for (const b of bridges) {
    if (b.town && b.kind < 2 || b.rails.length < 2) continue; const [l, r] = b.rails, half = b.half - 1.3, at = (q, end) => { const o = q.side * (q.out + 0.3), t = q.at + end * (q.long / 2 + 0.2); return [b.x - b.u[1] * o + b.u[0] * t, b.z + b.u[0] * o + b.u[1] * t, Math.sign(o) * Math.min(Math.abs(o), half + 2.4), t]; };
    const [p, q, s, t] = [at(l, -1), at(l, 1), at(r, 1), at(r, -1)]; lay([p, q, s], half, GROUND.PAVEMENT); lay([p, s, t], half, GROUND.PAVEMENT);
  }
  return [...squares.values()];
}

/** What stands on a bridge: on a main road a kerb with steel posts and rails, on a street a wall of stone, brick or concrete with its coping, on a lane two low walls. */
export function buildBridge(b, trims, ground) {
  const turn = Math.atan2(b.u[0], b.u[1]), own = Math.abs(Math.sin(b.x * 12.9 + b.z * 78.2) * 43758.5) % 1, wall = [[176, 171, 160], [158, 146, 124], [139, 104, 84]][b.kind === 1 ? Math.floor(own * 3) : 0];
  for (const r of b.rails) {
    // (the foot at the lowest ground along it, the top level)
    const along = [-0.5, 0, 0.5].map((t) => ground(r.x + b.u[0] * r.long * t, r.z + b.u[1] * r.long * t)), foot = Math.min(...along) - 0.15, top = Math.max(...along), box = (at, y, w, h, d, colour) => trims.add(TRIM.PLAIN, r.x + b.u[0] * at, y, r.z + b.u[1] * at, w, h, d, turn, colour, own);
    if (b.kind === 0) {
      // (sturdy enough to be seen from the air: what is thinner sinks into its wall a few dozen metres off, js/alps/trims.js)
      const n = Math.max(2, Math.round(r.long / 2.8)), steel = [196, 200, 200]; box(0, foot, 0.46, top + 0.62 - foot, r.long, wall);
      for (let i = 0; i <= n; i++) box((i / n - 0.5) * (r.long - 0.3), top + 0.62, 0.22, 0.42, 0.22, steel); box(0, top + 1.02, 0.2, 0.2, r.long, steel);
    } else if (b.kind === 1) { box(0, foot, 0.36, top + 0.82 - foot, r.long, wall); box(0, top + 0.82, 0.5, 0.12, r.long, [190, 185, 174]); for (const e of [-0.5, 0.5]) box(e * r.long, foot, 0.56, top + 1.12 - foot, 0.56, wall); }
    else box(0, foot, 0.42, top + 0.38 - foot, r.long, [150, 143, 128]);
  }
}

/** The creeks as they are drawn: one that flows into another ends at the edge of its water (`mouth`: at its first and its last end), not in the middle of it with its banks across. */
export function mouths(creeks) {
  const nearest = (c, [x, z]) => { let best = { d: 1e9, end: false }; for (let i = 1; i < c.points.length; i++) { const [a, b] = [c.points[i - 1], c.points[i]], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); if (d < best.d) best = { d, end: (i === 1 && t < 0.02) || (i === c.points.length - 1 && t > 0.98) }; } return best; };
  const box = creeks.map((c) => { const xs = c.points.map((p) => p[0]), zs = c.points.map((p) => p[1]); return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]; });
  return creeks.map((c, k) => {
    let points = c.points; const mouth = [false, false];
    for (const last of [0, 1]) {
      let line = last ? [...points].reverse() : points; const [x, z] = line[0], into = creeks.find((o, i) => { if (o === c || o.width < c.width || (o.width === c.width && i > k) || x < box[i][0] - 8 || x > box[i][1] + 8 || z < box[i][2] - 8 || z > box[i][3] + 8) return false; const n = nearest(o, line[0]); return n.d < o.width / 2 + 1 && !n.end; });
      if (!into) continue; const edge = into.width / 2 - 0.4; if (nearest(into, line[0]).d >= edge) { mouth[last] = true; continue; }
      let i = 1; while (i < line.length && nearest(into, line[i]).d < edge) i++; if (i === line.length) continue;
      let lo = 0, hi = 1; const [a, b] = [line[i - 1], line[i]], on = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; for (let n = 0; n < 12; n++) { const m = (lo + hi) / 2; if (nearest(into, on(m)).d < edge) lo = m; else hi = m; }
      line = [on(hi), ...line.slice(i)]; if (line.length < 2) continue; mouth[last] = true; points = last ? line.reverse() : line;
    }
    return { ...c, points, mouth };
  });
}

/** An outline moved outwards (m). */
function widened(ring, by) {
  const n = ring.length, turn = Math.sign(ring.reduce((a, p, i) => { const q = ring[(i + 1) % n]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) || 1;
  return ring.map((p, i) => { const a = ring[(i + n - 1) % n], b = ring[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [p[0] + dz / l * by * turn, p[1] - dx / l * by * turn]; });
}

// (what lies on what: the grass of the gardens under the fields, then banks, water, yards and the streets over them, each a little nearer in depth alone)
const DEPTH = 'float before(float kind) { return kind < .5 ? 2.0e-4 : kind > 6.5 ? 1.02e-4 : kind > 5.5 ? 1.2e-4 : 1.2e-4 - 1.9e-5 * kind; }';
// A creek lies in its bed: the ribbon stays on the land, and every pixel of it follows the line of sight down into the cross-section below, which is the same
// all along: the lip of the grass, a steep bank, the water. `across` is where it enters (metres from the middle), `run` how far it goes across for each metre
// down. Gives { where it ends (metres from the middle), how deep that is (0…1 of `deep`), 1 on a bank and 0 on the water }. Exported for its test.
export const BED = { SLOPE: 1.15, DEEP: [0.55, 0.17, 1.7] };                       // (metres: how wide a bank is, seen from above; how deep the water lies, that for each metre of half the width, and at most)
export const BED_GLSL = `
      vec3 bed(float across, float half_, float slope, float deep, float run) {
        float side = run < 0. ? -1. : 1., x = across * side, k = min(abs(run), 60.) * deep / slope, lip = half_ + slope;      // (mirrored, so that the eye always looks towards the right bank)
        if (x > lip || x < -lip) return vec3(across, 0., 1.);
        if (x < -half_ || k < 1.) { float near_ = (x + k * lip) / (1. - k); if (k < 1. && near_ < -half_) return vec3(near_ * side, clamp((lip + near_) / slope, 0., 1.), 1.); }    // the bank it comes over
        float on = x + k * slope; if (on < half_) return vec3(max(on, -half_) * side, 1., 0.);          // the water
        float far_ = (x + k * lip) / (1. + k); return vec3(far_ * side, clamp((lip - far_) / slope, 0., 1.), 1.);                 // the bank beyond
      }`;
/** The surface of all that: grass mown garden by garden, concrete, asphalt with its lines, water. `flow`: a uniform, the time (s). */
function groundMaterial(world, flow) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.96 }), u = world.groundUniforms;
  material.onBeforeCompile = (sh, renderer) => {
    THREE.Material.prototype.onBeforeCompile.call(material, sh, renderer); for (const k of ['uGrass', 'uWet', 'uAlbedo', 'uWeave']) sh.uniforms[k] = u[k]; sh.uniforms.uFlow = flow;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 way; varying vec4 vWay; varying vec2 vXZ;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vWay = way; vXZ = (modelMatrix * vec4(position, 1.)).xz;')
      .replace('#include <logdepthbuf_vertex>', `#include <logdepthbuf_vertex>
        #ifndef USE_LOGARITHMIC_DEPTH_BUFFER
          vec4 further = projectionMatrix * vec4(mvPosition.xyz * (way.w < .5 ? 1.0022 : way.w > 6.5 ? 1.00113 : way.w > 5.5 ? 1.00133 : 1.0013 - .0002 * way.w), 1.0); gl_Position.z = further.z / further.w * gl_Position.w;
        #endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <logdepthbuf_fragment>', `#include <logdepthbuf_fragment>
      #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
        gl_FragDepth += before(floor(vWay.w + .5));
      #endif`).replace('#include <common>', `#include <common>
      varying vec4 vWay; varying vec2 vXZ; uniform sampler2D uGrass; uniform float uWet, uAlbedo, uWeave, uFlow; vec2 ripple = vec2(0.); float wet_ = 0., tilt_ = 0., sunk_ = 0.; vec3 over_ = vec3(0.); ${DEPTH}${BED_GLSL}
      float hash_(vec2 p){ vec3 q = fract(p.xyx * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float noise_(vec2 p){ vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash_(i), hash_(i + vec2(1., 0.)), f.x), mix(hash_(i + vec2(0., 1.)), hash_(i + 1.), f.x), f.y); }
      float stripe(float x, float half_, float w){ return clamp((half_ - abs(x)) / max(w, .02) + .5, 0., 1.) * min(1., 2. * half_ / max(w, .02) + .35); }`).replace('#include <map_fragment>', `
      // (far off the photograph has them; not all of them end at one line)
      if (length(vViewPosition) > ${STREETS_TO.toFixed(1)} * (.80 + .20 * noise_(vXZ * .004))) discard;
      float kind = floor(vWay.w + .5), across = abs(vWay.x), half_ = vWay.z, w = max(fwidth(vWay.x), .01); vec2 dx = dFdx(vXZ), dy = dFdy(vXZ); float texel = max(length(dx), length(dy)), broad = noise_(vXZ * .021), fine = 1. - smoothstep(.6, 2.4, texel);
      vec3 grass = vec3(.088, .121, .040); float grain = uWeave > .5 && texel < 3. ? textureGrad(uGrass, vXZ / 11., dx / 11., dy / 11.).r : .365; grain = mix(1., clamp(grain * grain * 7.5, .5, 1.6), fine * .8);
      if (kind < .5) {                      // gardens: each with its own grass, some mown to and fro, some dry
        vec2 lot = mat2(.67, .74, -.74, .67) * vXZ / vec2(23., 41.), cell = floor(lot); float own = hash_(cell + 3.), dry = hash_(cell + 11.), to = mix(1., 1. + .10 * sign(sin(lot.x * 23. * 3.6)), step(.5, own) * (1. - smoothstep(.25, .8, texel)));
        grass = mix(grass, vec3(.150, .150, .058), smoothstep(.45, 1., dry) * .75 + .25 * noise_(vXZ * .11)) * (.80 + .36 * own) * to; diffuseColor.rgb = grass * grain * (.86 + .28 * broad);
      } else if (kind < 1.5) { diffuseColor.rgb = vec3(.155, .152, .145) * (.80 + .22 * broad + .20 * noise_(vXZ * .33)) * (1. - .35 * stripe(fract(vXZ.x * .67 + vXZ.y * .74) - .5, .004, .5)); }
      else if (kind < 2.5) diffuseColor.rgb = mix(vec3(.17, .165, .155), vec3(.27, .25, .215), noise_(floor(vXZ / 17.) * 3.7)) * (.88 + .24 * noise_(vXZ * .7));
      else if (kind < 3.5) {                // between street and gardens: a strip of grass, then slabs
        float slab = smoothstep(half_ + 1.05 - w, half_ + 1.05 + w, across) * (1. - smoothstep(half_ + 2.5 - w, half_ + 2.5 + w, across)); vec3 stone = vec3(.30, .287, .262) * (.86 + .2 * noise_(vXZ * .4)) * (1. - .25 * fine * step(.95, fract(vWay.y / 1.5))); diffuseColor.rgb = mix(grass * grain, stone, slab * .9);
      } else if (kind > 5.5) {              // a creek's banks: mud, stones and grass that hangs over; the water: dark, stony and lighter near them
        float rim = half_ - across, bends = noise_(vXZ * .13) * 1.5 + noise_(vXZ * .5) * .7; bool pond = half_ > 50.; vec2 at_ = vWay.xy; float away_ = length(vViewPosition), hold = pond ? 0. : 1. - smoothstep(${BED_FAR[0]}., ${BED_FAR[1]}., away_), shore = kind < 6.5 ? 1. : 0., low_ = 0.;
        if (hold > .01) {                   // its bed (above): from the way 'across' grows over the picture comes its direction, and so how the line of sight crosses it
          vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition), up = (viewMatrix * vec4(0., 1., 0., 0.)).xyz, n_ = cross(px, py), r1 = cross(py, n_), r2 = cross(n_, px); float det = dot(px, r1);
          over_ = r1 * dFdx(vWay.x) + r2 * dFdy(vWay.x); over_ = normalize(over_ * sign(det) * -1. + 1e-9); vec3 sight = -vViewPosition / away_, on_ = normalize(r1 * dFdx(vWay.y) + r2 * dFdy(vWay.y) + 1e-9) * sign(det) * -1.;
          float fall = max(.04, -dot(sight, up)), run = dot(sight, over_) / fall, lipped = half_ + (bends - 1.1) * .32, deep = min(${BED.DEEP[2]}, ${BED.DEEP[0]} + ${BED.DEEP[1]} * half_) * hold; vec3 b_ = bed(vWay.x, lipped, ${BED.SLOPE}, deep, run);
          at_ = vec2(b_.x, vWay.y + dot(sight, on_) / fall * b_.y * deep); low_ = b_.y; shore = b_.z; across = abs(b_.x); rim = half_ - across; bends = 1.; sunk_ = low_ * hold; tilt_ = shore * step(.001, low_) * step(low_, .999) * -sign(b_.x) * deep / ${BED.SLOPE} * .55;
        }
        // (its grass ends in tufts, not in a line)
        if (hold > .25 && kind < 6.5 && abs(vWay.x) > half_ + 1.3 + .9 * noise_(vXZ * .9) * noise_(vXZ * .31 + 5.) * 1.6) discard;
        if (shore > .5) { float mud = pond ? .5 : hold > .01 ? smoothstep(.12, .55, low_ + .35 * (noise_(at_ * vec2(1.1, .9)) - .5)) : smoothstep(-2.0, -.5, rim - bends + .6); vec3 earth = mix(vec3(.105, .088, .058), vec3(.17, .16, .14), step(.72, noise_(hold > .01 ? at_ * 1.7 : vXZ * 1.7)) * fine); diffuseColor.rgb = mix(mix(vec3(.052, .078, .026), vec3(.098, .108, .040), hold * noise_(vXZ * .37)) * grain, earth, mud * .75);
          diffuseColor.rgb *= 1. + hold * (.25 - .40 * smoothstep(.35, 1., low_)); }
        else {
          float deep = pond ? 1. : smoothstep(.2, 2.6, rim); wet_ = pond ? 1. : smoothstep(-.1, .5, rim - bends * .35); vec2 p = pond ? vXZ : vec2(at_.x, at_.y - uFlow * 1.1), q = pond ? vXZ + 7. : vec2(at_.x + 3.1, at_.y - uFlow * .7); wet_ = max(wet_, hold * smoothstep(-.4, .1, rim));
          ripple = ((textureGrad(uGrass, p / 19. + uFlow * .004, dx / 19., dy / 19.).ba + textureGrad(uGrass, q.yx / 31. - uFlow * .003, dx.yx / 31., dy.yx / 31.).ba) - 1.004) * (pond ? .22 : .5);
          vec3 water = mix(vec3(.074, .078, .052), vec3(.027, .040, .032), deep) * (1. + .5 * (noise_(vXZ * .07) - .5)); float white = pond ? 0. : step(.86, noise_(vec2(at_.x * .9, (at_.y - uFlow * .9) * .35))) * (1. - deep) * fine; diffuseColor.rgb = mix(vec3(.105, .088, .058), water + white * .22, wet_); diffuseColor.rgb *= 1. - .5 * hold * (1. - smoothstep(0., .9, rim));
        }
      } else {                              // asphalt: worn where the wheels run, patched, its lines on the main ones
        float worn = noise_(vec2(vWay.y * .06, floor(vWay.x))) , patches = step(.80, noise_(vec2(vWay.y * .045 + 7., vWay.x * .3))); diffuseColor.rgb = vec3(.112, .112, .114) * (.88 + .18 * broad + .16 * worn) * (1. - .22 * patches) * (1. + .16 * stripe(across - half_ * .48, .5, w)) * (.93 + .14 * mix(.5, noise_(vXZ * 2.3), fine));
        if (kind > 4.5) { vec3 yellow = vec3(.56, .36, .055), white = vec3(.52); diffuseColor.rgb = mix(diffuseColor.rgb, yellow, .8 * stripe(across - .17, .055, w)); diffuseColor.rgb = mix(diffuseColor.rgb, white, .65 * stripe(across - half_ + (half_ > 4.6 ? 2.3 : .45), .055, w)); }
      }
      diffuseColor.rgb *= uAlbedo * mix(1., .66, uWet);
    `).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(mix(roughnessFactor, kind > .5 ? .42 : .8, uWet), .10, wet_);')
      // (water lies level, whatever the land under it does)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n if (tilt_ != 0.) normal = normalize(normal + over_ * tilt_);\n if (wet_ > .01) { vec3 up = (viewMatrix * vec4(0., 1., 0., 0.)).xyz; normal = normalize(mix(normal, normalize(up + (viewMatrix * vec4(ripple.x, 0., ripple.y, 0.)).xyz), wet_)); }')
      // it mirrors the trees on its banks as far up as they stand over it, and above them the sky
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
        if (wet_ > .01) { vec3 to = (vec4(reflect(-geometryViewDir, geometryNormal), 0.) * viewMatrix).xyz; float banks = clamp(9. / max(vWay.z * 2., 4.), .10, 1.1), wood = 1. - smoothstep(banks * .55, banks * 1.15, to.y); radiance = mix(radiance, iblIrradiance * RECIPROCAL_PI * vec3(.22, .29, .15), wood * .88); }
        #endif`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectSpecular *= mix(.4, 1., wet_); if (kind < .5) { ' + DULL_GLSL + ' } if (tilt_ != 0.) reflectedLight.indirectDiffuse *= 2.1;          // (the shaded bank has the light of the one opposite)');
  };
  material.customProgramCacheKey = () => 'country-ground-v2'; return material;
}

/** The plain shades of the houses outside the town's map, on the ground: each its outline and that moved away from the sun, as one shape. */
export function plainShades(houses, sun, low) {
  const position = [], steep = Math.max(0.25, sun.y), out = []; let mx = 0, mz = 0;
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), half = (list) => { const h = []; for (const v of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], v) <= 0) h.pop(); h.push(v); } h.pop(); return h; };
  for (const b of houses) {
    const tall = b.eaves + b.rise * 0.6, dx = -sun.x / steep * tall, dz = -sun.z / steep * tall, p = [...b.ring, ...b.ring.map(([x, z]) => [x + dx, z + dz])].sort((q, r) => q[0] - r[0] || q[1] - r[1]), hull = [...half(p), ...half([...p].reverse())];
    for (let i = 1; i < hull.length - 1; i++) cutToPatches([hull[0], hull[i], hull[i + 1]], low, (piece) => { mx = mz = 0; for (const q of piece) { mx += q[0] / piece.length; mz += q[1] / piece.length; } out.length = 0; for (const [x, z] of piece) out.push([x, sceneryGroundHeight(x + (mx - x) * 1e-4, z + (mz - z) * 1e-4, low), z]); for (let k = 1; k < out.length - 1; k++) position.push(...out[0], ...out[k + 1], ...out[k]); });
  }
  return position;
}

/** Puts it all up: world.country = { houses, blocks(x, z, margin), gardens, ways, shade, light, cast(), update(eye), … }. */
export async function addCountry(world) {
  const data = await readCountry(), pause = createWorkSlices(), low = world.lowDetail || world.quality === 'low', ground = (x, z) => sceneryGroundHeight(x, z, world.groundLowDetail), night = { value: 0 };
  const light = { uShade: { value: null }, uShades: { value: 0 }, uLay: { value: null }, uLayOn: { value: 0 }, uClose: { value: null }, uCloseOn: { value: 0 }, area: TOWN }, shade = new Shade(world.lowDetail ? [1536, 1536] : world.quality === 'low' ? [1024, 1024] : [2048, 2048], TOWN);
  const town = await buildHouses(data.houses, { low, smooth: world.quality === 'high', ground, night, light, shade, pause, bridges: data.bridges }), parts = await buildGround(data, world.groundLowDetail, pause), flow = { value: 0 }, material = groundMaterial(world, flow), floor = new THREE.Group(), floors = []; floor.name = 'Streets and gardens'; let triangles = 0;
  for (const p of parts) {
    const g = new THREE.BufferGeometry(); for (let i = 0; i < p.position.length; i += 3) { p.position[i] -= p.x; p.position[i + 2] -= p.z; } g.setAttribute('position', new THREE.Float32BufferAttribute(p.position, 3)); g.setAttribute('way', new THREE.Float32BufferAttribute(p.way, 4)); g.setIndex(p.index); g.computeVertexNormals(); g.computeBoundingSphere(); triangles += p.index.length / 3;
    const mesh = new THREE.Mesh(g, material); mesh.name = `Streets ${p.x}:${p.z}`; mesh.position.set(p.x, 0, p.z); mesh.receiveShadow = !low; mesh.renderOrder = 7; floor.add(mesh); floors.push({ mesh, x: p.x, z: p.z });       // (before the fields and the land, which they hide)
  }
  world.scene.add(town.group, floor);
  // the plain shades, laid anew for each sun
  const rails = data.bridges.flatMap((b) => b.rails.map((r) => ({ x: r.x, z: r.z, eaves: b.kind === 2 ? 0.4 : 0.9, rise: 0, ring: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => [r.x + b.u[0] * s * r.long / 2 - b.u[1] * t * 0.2, r.z + b.u[1] * s * r.long / 2 + b.u[0] * t * 0.2]) }))), outside = [...data.houses, ...rails].filter((b) => Math.abs(b.x - TOWN.x) > TOWN.w / 2 || Math.abs(b.z - TOWN.z) > TOWN.d / 2), dark = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x0b1210, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })); dark.name = 'Shades of farms'; dark.renderOrder = 10; dark.frustumCulled = false; world.scene.add(dark); let last = '';
  const cast = () => {
    dark.visible = !world.night && !world.hasDeck; if (!dark.visible) return; dark.material.opacity = world.baseOvercast > 0.5 ? 0.06 : 0.42; const key = world.lightDir.toArray().map((v) => v.toFixed(2)).join(); if (key === last) return; last = key;
    dark.geometry.dispose(); dark.geometry = new THREE.BufferGeometry(); dark.geometry.setAttribute('position', new THREE.Float32BufferAttribute(plainShades(outside, world.lightDir, world.groundLowDetail), 3));
  }; cast();
  const blocks = taken(data), glow = { set emissiveIntensity(v) { night.value = v * 2.2; }, get emissiveIntensity() { return night.value / 2.2; } }; glow.emissiveIntensity = world.tod === 'night' ? 0.55 : world.tod === 'dusk' ? 0.2 : 0;
  world.country = { ...data, town, floor, blocks, gardens: gardens(data, blocks), light, shade, glow, cast, dark, triangles, ways: data.streets.filter((s) => s.kind === 0).map((s) => ({ points: s.points, width: s.width, name: 'Main road', speed: s.town ? 13 : 21, every: 900, most: 32 })),
    update(eye) { flow.value = world.time % 3000; town.update(eye); for (const p of floors) p.mesh.visible = beside(p, eye) < STREETS_TO; } };
  return world.country;
}
