// The valley's 44,000 houses (tools/alps/buildings.py): outlines and kinds from OpenStreetMap by way of Overture, heights and
// the line of each roof from the laser survey, the roof's colour from the photograph. Two-kilometre squares, each a mesh
// whose houses are sorted by size: from far only its largest are drawn. What the walls and roofs look like: houses.js; the
// chimneys, balconies and dormers beside the approach: trims.js; the shadows on the ground: shade.js.
import * as THREE from 'three';
import { alpsHeight, gunzip } from './heights.js';
import { createWorkSlices } from '../world/work-slices.js';
import { FACE, STYLE, houseMaterial, roofColour, styleOf, wallColour } from './houses.js';
import { TRIM, Trims } from './trims.js';

const TILE = 1000;
/** The file's tables: tiles [tx, tz, houses], and for each house x, z, ground, eaves (m), roof (m, 0: flat), corners, kind and colour. */
export async function readBuildings(file = 'buildings.bin.gz') {
  const b = await gunzip(file), v = new DataView(b.buffer, b.byteOffset); if (String.fromCharCode(...b.subarray(0, 4)) !== 'ALP2') throw new Error('Not a buildings file');
  const tiles = v.getUint32(4, true), n = v.getUint32(8, true), corners = v.getUint32(12, true); let at = 16;
  const take = (Type, count) => { const bytes = count * Type.BYTES_PER_ELEMENT, a = new Type(b.slice(at, at + bytes).buffer); at += bytes; return a; };
  const tab = take(Int32Array, tiles * 3), x = take(Uint16Array, n), z = take(Uint16Array, n), ground = take(Int16Array, n), eaves = take(Uint16Array, n), roof = take(Uint8Array, n), sides = take(Uint8Array, n), kind = take(Uint8Array, n), r = take(Uint8Array, n), g = take(Uint8Array, n), bl = take(Uint8Array, n), dx = take(Int16Array, corners), dz = take(Int16Array, corners);
  const X = new Float32Array(n), Z = new Float32Array(n), first = new Uint32Array(n + 1); let i = 0;
  for (let t = 0; t < tiles; t++) for (let k = 0; k < tab[t * 3 + 2]; k++, i++) { X[i] = tab[t * 3] * TILE + x[i] / 32; Z[i] = tab[t * 3 + 1] * TILE + z[i] / 32; first[i + 1] = first[i] + sides[i]; }
  return { n, tiles: tab, x: X, z: Z, ground, eaves, roof, sides, kind, r, g, b: bl, dx, dz, first };
}
const area2 = (d, i0, n) => { let a = 0; for (let k = 0; k < n; k++) { const p = i0 + k, q = i0 + (k + 1) % n; a += d.dx[p] * d.dz[q] - d.dx[q] * d.dz[p]; } return Math.abs(a) / 512; };
/** Beside the approach and the runway: here a house has its small parts and its boards under the eaves. */
const beside = (x, z) => x > -2600 && x < 9200 && Math.abs(z) < 1700;
const UNIT = 0.05;                                             // (positions are whole numbers of 5 cm)

/** The outline drawn in by `depth` (out: negative), each corner along its bisector; null if it does not fit. Outward is (-dz, dx) of a side. */
function drawnIn(ring, depth) {
  const n = ring.length, out = [], N = ring.map((p, k) => { const q = ring[(k + 1) % n], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l]; });
  for (let k = 0; k < n; k++) { const a = N[(k + n - 1) % n], b = N[k], m = 1 + a[0] * b[0] + a[1] * b[1]; if (m < 0.15) return null; out.push([ring[k][0] - depth * (a[0] + b[0]) / m, ring[k][1] - depth * (a[1] + b[1]) / m]); }
  if (depth <= 0) return out;
  for (let k = 0; k < n; k++) {
    const q = (k + 1) % n, ex = ring[q][0] - ring[k][0], ez = ring[q][1] - ring[k][1]; if ((out[q][0] - out[k][0]) * ex + (out[q][1] - out[k][1]) * ez < 0.02 * (ex * ex + ez * ez)) return null;
    for (let j = 0; j < n; j++) {                              // no corner nearer than that to any side
      const p = ring[j], r = ring[(j + 1) % n], sx = r[0] - p[0], sz = r[1] - p[1], t = Math.max(0, Math.min(1, ((out[k][0] - p[0]) * sx + (out[k][1] - p[1]) * sz) / (sx * sx + sz * sz || 1)));
      if (Math.hypot(out[k][0] - p[0] - sx * t, out[k][1] - p[1] - sz * t) < depth * 0.93) return null;
    }
  }
  return out;
}
/** Triangles that fill an outline, turned to face up. */
export function filled(ring) {
  if (ring.length === 4) return [[0, 1, 2], [0, 2, 3]];
  const v = ring.map(([x, z]) => new THREE.Vector2(x, z)), out = [];
  for (const t of THREE.ShapeUtils.triangulateShape(v, [])) { const [p, q, s] = t.map((k) => v[k]), turn = (q.x - p.x) * (s.y - p.y) - (q.y - p.y) * (s.x - p.x); out.push(turn < 0 ? t : [t[0], t[2], t[1]]); }
  return out;
}

/** The vertices and triangles of a square's houses, filled one house after another. */
export class Lot {
  /** @param unit metres in a step of a position (Westhaven's squares are larger: js/world/country.js) */
  constructor(vertices, ox, oy, oz, unit = UNIT) { this.unit = unit; this.at = new Int16Array(vertices * 4); this.color = new Uint8Array(vertices * 4); this.face = new Uint16Array(vertices * 4); this.sort = new Uint8Array(vertices * 4); this.roof = new Uint8Array(vertices * 4); this.shown = [128, 128, 128]; this.index = []; this.v = 0; Object.assign(this, { ox, oy, oz }); }
  /** A corner at x, y, z (m), `u` along and `up` the face of L by H; the face's kind and style, a gable's rise. */
  put(x, y, z, c, u, up, L, H) {
    const i = this.v * 4, cm = (m) => Math.max(0, Math.min(65535, Math.round(m * 50))); this.at[i] = Math.round((x - this.ox) / this.unit); this.at[i + 1] = Math.round((y - this.oy) / this.unit); this.at[i + 2] = Math.round((z - this.oz) / this.unit);
    this.color[i] = c[0]; this.color[i + 1] = c[1]; this.color[i + 2] = c[2]; this.color[i + 3] = this.seed; this.face[i] = cm(u); this.face[i + 1] = cm(up + 4); this.face[i + 2] = cm(L); this.face[i + 3] = cm(H); this.sort[i] = this.kind; this.sort[i + 1] = this.style; this.sort[i + 2] = Math.min(255, this.rise * 10); this.roof.set(this.shown, i);
    return this.v++;
  }
  quad(a, b, c, d) { this.index.push(a, b, c, a, c, d); }
  geometry() {
    const g = new THREE.BufferGeometry(), v = this.v * 4; g.setAttribute('position', new THREE.BufferAttribute(this.at.slice(0, v), 4)); g.setAttribute('color', new THREE.BufferAttribute(this.color.slice(0, v), 4, true)); g.setAttribute('face', new THREE.BufferAttribute(this.face.slice(0, v), 4)); g.setAttribute('sort', new THREE.BufferAttribute(this.sort.slice(0, v), 4)); g.setAttribute('roof', new THREE.BufferAttribute(this.roof.slice(0, v), 4, true));
    g.setIndex(this.v > 65535 ? new THREE.Uint32BufferAttribute(this.index, 1) : new THREE.Uint16BufferAttribute(this.index, 1)); g.computeBoundingSphere(); return g;
  }
}

/** One house into the lot, and its outline into the shade; beside the approach with the undersides of its eaves, and its small parts into `trims`. */
export function build(lot, d, i, trims, shade) {
  const n = d.sides[i], f = d.first[i], X = d.x[i], Z = d.z[i], ring = Array.from({ length: n }, (_, k) => [X + d.dx[f + k] / 16, Z + d.dz[f + k] / 16]), ground = ring.map(([x, z]) => alpsHeight(x, z)), near = beside(X, Z);
  const area = area2(d, f, n), h = Math.abs(Math.sin(X * 12.9898 + Z * 78.233) * 43758.5453) % 1, low = Math.min(...ground), top = Math.max(ground.reduce((a, b) => a + b, 0) / n, low + 1) + d.eaves[i] / 10;
  const style = styleOf(d.kind[i], X, Z, area, d.eaves[i] / 10, d.roof[i] / 10, h), plaster = wallColour(style, h, area), attached = style === STYLE.OLD || style === STYLE.TOWN, out = style === STYLE.SHED ? 0.25 : attached ? 0.45 : style === STYLE.ALPINE ? 0.95 : 0.6;
  const { L, hip, deep, rise, ridge, tile, fill } = raise(lot, { at: [X, Z], ring, ground, top, rise: d.roof[i] / 10, area, h, style, plaster, tile: (flat) => roofColour(d.r[i], d.g[i], d.b[i], h, flat), shown: [d.r[i], d.g[i], d.b[i]], out, end: attached ? 0.08 : out * 0.85, near });
  shade.add(ring, top - low + rise * 0.35, fill || filled(ring));
  if (near) parts(trims, { ring, L, n, top, rise, ridge, hip, deep, low, style, h, plaster, tile, area });
  return { x: X, z: Z, w: Math.sqrt(area), d: Math.sqrt(area), angle: Math.atan2(d.dz[f + 1] - d.dz[f], d.dx[f + 1] - d.dx[f]), height: top - low + rise };
}

/** The walls and the roof of a house: `at` its place, `ring` its corners (m), `ground` the land's height at each, `top` its eaves, `rise` its roof (0: flat), `out` how far that reaches over the walls and `end` over the gables, `near`: with the undersides. (Also Westhaven's: js/world/country.js) */
export function raise(lot, { at: [X, Z], ring, ground, top, rise, area, h, style, plaster, tile: paint, shown, out, end, near }) {
  const n = ring.length, ridge = rise > 0 && n === 4 && area < 1100; let hip = null, deep = 0;
  if (rise && !ridge) { deep = Math.min(7, Math.max(2.2, rise / 0.72)); while (deep > 1.1 && !(hip = drawnIn(ring, deep))) deep *= 0.78; if (!hip) rise = 0; else rise = Math.min(rise, deep * 1.25); }
  const tile = paint(!rise); lot.shown = shown; lot.seed = Math.min(255, Math.floor(h * 256)); lot.style = style;
  // the walls: each with its own corners, so that its windows can be laid out from its middle
  const L = ring.map((p, k) => Math.hypot(ring[(k + 1) % n][0] - p[0], ring[(k + 1) % n][1] - p[1])); lot.kind = FACE.WALL;
  for (let k = 0; k < n; k++) {
    const q = (k + 1) % n, [a, b] = [ring[k], ring[q]], foot = Math.min(ground[k], ground[q]), H = top - foot; lot.rise = ridge && k % 2 ? rise : 0;
    lot.quad(lot.put(a[0], foot - 1.5, a[1], plaster, 0, -1.5, L[k], H), lot.put(b[0], foot - 1.5, b[1], plaster, L[k], -1.5, L[k], H), lot.put(b[0], top, b[1], plaster, L[k], H, L[k], H), lot.put(a[0], top, a[1], plaster, 0, H, L[k], H));
    if (lot.rise) lot.index.push(lot.put(a[0], top, a[1], plaster, 0, H, L[k], H), lot.put(b[0], top, b[1], plaster, L[k], H, L[k], H), lot.put((a[0] + b[0]) / 2, top + rise, (a[1] + b[1]) / 2, plaster, L[k] / 2, H + rise, L[k], H));
  }
  lot.rise = 0; let fill = null;
  if (ridge) {                                                 // two slopes, the ridge along the first side, reaching out over the walls
    lot.kind = FACE.ROOF; const [a, b, c, e] = ring, along = [(b[0] - a[0]) / L[0], (b[1] - a[1]) / L[0]], w = L[3] / 2, over = [(e[0] - a[0]) / L[3], (e[1] - a[1]) / L[3]], fall = rise / w, S = Math.hypot(w + out, rise + out * fall), R = L[0] + 2 * end;
    const m1 = [(b[0] + c[0]) / 2 + along[0] * end, (b[1] + c[1]) / 2 + along[1] * end], m0 = [(a[0] + e[0]) / 2 - along[0] * end, (a[1] + e[1]) / 2 - along[1] * end], eave = (p, s, t) => [p[0] + over[0] * out * s + along[0] * end * t, p[1] + over[1] * out * s + along[1] * end * t], y0 = top - out * fall + 0.06, y1 = top + rise + 0.06;
    for (const [p, q, r0, r1] of [[eave(a, -1, -1), eave(b, -1, 1), m1, m0], [eave(c, 1, 1), eave(e, 1, -1), m0, m1]]) {
      const v0 = lot.put(p[0], y0, p[1], tile, 0, 0, R, S), v1 = lot.put(q[0], y0, q[1], tile, R, 0, R, S), v2 = lot.put(r0[0], y1, r0[1], tile, R, S, R, S), v3 = lot.put(r1[0], y1, r1[1], tile, 0, S, R, S); lot.quad(v0, v1, v2, v3); if (near) lot.quad(v3, v2, v1, v0);
    }
  } else if (hip) {                                            // slopes all round, up to a flat middle
    const eaves = drawnIn(ring, -out) || ring, fall = rise / deep, S = Math.hypot(deep + out, rise + out * fall), y0 = top - out * fall + 0.06, y1 = top + rise + 0.06; lot.kind = FACE.ROOF; lot.rise = 1;                     // (a slope of a block: no roof windows by the row)
    for (let k = 0; k < n; k++) {
      const q = (k + 1) % n, v0 = lot.put(eaves[k][0], y0, eaves[k][1], tile, 0, 0, L[k], S), v1 = lot.put(eaves[q][0], y0, eaves[q][1], tile, L[k], 0, L[k], S), v2 = lot.put(hip[q][0], y1, hip[q][1], tile, Math.max(0, L[k] - deep), S, L[k], S), v3 = lot.put(hip[k][0], y1, hip[k][1], tile, Math.min(L[k], deep), S, L[k], S); lot.quad(v0, v1, v2, v3); if (near) lot.quad(v3, v2, v1, v0);
    }
    lot.kind = FACE.FLAT; lot.rise = 0; const lid = tile.map((q) => q * 0.86), first = lot.v; hip.forEach(([x, z]) => lot.put(x, y1, z, lid, 200 + x - X, 200 + z - Z, 0, 0)); for (const t of filled(hip)) lot.index.push(first + t[0], first + t[1], first + t[2]);
  } else {
    lot.kind = FACE.FLAT; const c = Math.cos(h * 3), s = Math.sin(h * 3), first = lot.v; ring.forEach(([x, z]) => lot.put(x, top, z, tile, 200 + (x - X) * c + (z - Z) * s, 200 + (z - Z) * c - (x - X) * s, 0, 0)); fill = filled(ring); for (const t of fill) lot.index.push(first + t[0], first + t[1], first + t[2]);
  }
  return { L, hip, deep, rise, ridge, tile, fill };
}

/** Chimneys, dormers, balconies, bay windows, the rims of flat roofs and what stands on them. */
function parts(trims, { ring, L, n, top, rise, ridge, hip, deep, low, style, h, plaster, tile, area }) {
  let k = 0; const { SHED, ALPINE, TOWN, MODERN, WORKS, OLD, CHURCH } = STYLE, chance = () => { k++; return Math.abs(Math.sin(h * 917.3 + k * 78.233) * 43758.5453) % 1; }; if (style === SHED || style === CHURCH) return;
  // along side `s`: a point `t` from its start and `o` out from it, and the turn that faces outwards
  const side = (s, t, o) => { const [a, b] = [ring[s], ring[(s + 1) % n]], u = [(b[0] - a[0]) / L[s], (b[1] - a[1]) / L[s]]; return [a[0] + u[0] * t - u[1] * o, a[1] + u[1] * t + u[0] * o]; }, facing = (s) => { const [a, b] = [ring[s], ring[(s + 1) % n]]; return Math.atan2(-(b[1] - a[1]), b[0] - a[0]); };
  const brick = chance() < 0.4 ? [150, 92, 74] : plaster.map((q) => q * 0.82), H = top - low;
  if (ridge) {
    const w = L[3] / 2, turn = facing(0);
    for (let c = 0, m = Math.min(4, Math.max(1, Math.round(L[0] / 9 + chance() - 0.5))); c < m; c++) { const t = L[0] * (c + 0.25 + chance() * 0.5) / m, o = -w + (chance() - 0.5) * w * 0.9, [x, z] = side(0, t, o), on = top + rise * (1 - Math.abs(o + w) / w); trims.add(TRIM.CHIMNEY, x, on - 0.5, z, 0.55 + chance() * 0.35, 1.9 + chance() * 0.6, 0.6 + chance() * 0.9, turn, brick); }
    if ((style === TOWN || style === OLD || (style === ALPINE && chance() < 0.3)) && rise > 2.6 && L[0] > 7) for (const s of [0, 2]) { if (chance() < 0.3) continue; const m = Math.floor(L[s] / 4.4); for (let c = 0; c < m; c++) { const inn = w * 0.52, [x, z] = side(s, L[s] * (c + 0.5) / m, -inn), y = top + rise * 0.24; trims.add(TRIM.WINDOW, x, y, z, 1.7, 1.55, w * 0.66, facing(s), chance() < 0.25 ? plaster.map((q) => q * 0.8) : tile.map((q) => q * 0.82), chance(), 0.7); } }
  }
  if (hip) {
    for (let s = 0; s < n; s++) { const m = Math.floor((L[s] - deep * 1.6) / 4.6); if (style !== WORKS && deep > 2.2) for (let c = 0; c < m; c++) { const [x, z] = side(s, deep * 0.8 + (L[s] - deep * 1.6) * (c + 0.5) / m, -deep * 0.55); trims.add(TRIM.WINDOW, x, top + rise * 0.22, z, 1.6, 1.6, deep * 0.62, facing(s), tile.map((q) => q * 0.84), chance(), 0.65); } }
    for (let c = 0, m = Math.min(5, 1 + Math.round(area / 260)); c < m; c++) { const p = hip[Math.floor(chance() * n)], q = hip[Math.floor(chance() * n)], t = 0.1 + chance() * 0.25, x = p[0] + (q[0] - p[0]) * t, z = p[1] + (q[1] - p[1]) * t; trims.add(TRIM.CHIMNEY, x, top + rise - 0.6, z, 0.7 + chance(), 2 + chance() * 0.7, 0.7 + chance() * 0.5, facing(0), brick); }
  }
  if (!rise) {
    const rim = style === WORKS ? tile.map((q) => q * 0.9) : plaster.map((q) => q * 0.88); if (n <= 14 && area > 90) for (let s = 0; s < n; s++) { const [x, z] = side(s, L[s] / 2, -0.14); trims.add(TRIM.PLAIN, x, top - 0.05, z, L[s], style === WORKS ? 0.35 : 0.6, 0.28, facing(s), rim); }
    const mid = ring.reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n], [0, 0]);
    if (area > 160) for (let c = 0, m = Math.min(style === WORKS ? 12 : 6, Math.round(area / (style === WORKS ? 260 : 330)) + 1); c < m; c++) { const p = ring[Math.floor(chance() * n)], t = 0.35 + chance() * 0.6, x = p[0] + (mid[0] - p[0]) * t, z = p[1] + (mid[1] - p[1]) * t, big = c === 0 && style !== WORKS; trims.add(TRIM.PLAIN, x, top - 0.1, z, big ? 3.4 : 1.2 + chance() * 2.2, big ? 2.7 : 0.7 + chance() * 0.9, big ? 4.2 : 1.2 + chance() * 1.6, facing(0), big ? plaster : [178, 180, 182].map((q) => q - 60 * c / m)); }
  }
  // balconies: along the sunny long side of an alpine house, each storey; in stacks on a block of flats
  const storey = 2.85, floors = Math.floor(H / storey + 0.35), sunny = ring.map((p, s) => [s, L[s] * (((ring[(s + 1) % n][0] - p[0]) / L[s]) + 0.35)]).sort((a, b) => b[1] - a[1])[0][0], wood = [[104, 66, 38], [128, 84, 50], [88, 54, 32]][Math.floor(chance() * 3)];
  if (style === ALPINE && floors > 1 && h < 0.72 && L[sunny] > 6) { const long = L[sunny] * (chance() < 0.6 ? 0.92 : 0.6), t = L[sunny] / 2, step = H / Math.max(1, floors); for (let f = 1; f < floors; f++) { const [x, z] = side(sunny, t, 0.55); trims.add(TRIM.BALCONY, x, low + f * step - 0.16, z, long, 1.12, 1.15, facing(sunny), wood, chance()); } }
  if (style === MODERN && floors > 1) for (let s = 0; s < n; s++) { if (L[s] < 9 || (s !== sunny && chance() < 0.55)) continue; const m = Math.floor(L[s] / 7), pale = chance() < 0.5 ? [212, 210, 206] : [150, 158, 164], step = H / floors; for (let c = 0; c < m; c++) for (let f = 1; f < floors; f++) { const [x, z] = side(s, L[s] * (c + 0.5) / m, 0.6); trims.add(TRIM.BALCONY, x, low + f * step - 0.14, z, 3.6, 1.1, 1.25, facing(s), pale, 0); } }
  if (style === OLD && H > 8) for (let s = 0; s < n; s++) if (L[s] > 5 && L[s] < 24 && chance() < 0.42) { const [x, z] = side(s, L[s] * (chance() < 0.5 ? 0.28 : 0.5), 0.4); trims.add(TRIM.WINDOW, x, low + 3.4, z, 2.1, H - 4.6, 0.95, facing(s), plaster.map((q) => Math.min(255, q * 1.05)), chance(), 0.5); }
}

export async function addCity(world) {
  const work = createWorkSlices(), low = world.lowDetail || world.quality === 'low', night = { value: 0 }, material = houseMaterial(night, world.groundUniforms), group = new THREE.Group(), trims = new Trims(low, world.quality === 'high'), { shade } = world.alps; group.name = 'Innsbruck';
  const footprints = [], squares = [];
  /** Put up these houses, a mesh for each square of two kilometres; returns how many. */
  const settle = async (d, name, footprints) => {
    const lots = new Map(); let drawn = 0; for (let i = 0; i < d.n; i++) { const k = `${Math.floor(d.x[i] / 2000)}:${Math.floor(d.z[i] / 2000)}`; if (!lots.has(k)) lots.set(k, []); lots.get(k).push(i); }
    for (const [key, list] of lots) {
      const size = (i) => Math.sqrt(area2(d, d.first[i], d.sides[i])) * (d.eaves[i] + d.roof[i]) / 10, sizes = new Map(list.map((i) => [i, size(i)]));
      // (a phone leaves out the sheds: the photograph shows them)
      const keep = (low ? list.filter((i) => sizes.get(i) > 52) : list).sort((a, b) => sizes.get(b) - sizes.get(a)); if (!keep.length) continue;
      let vertices = 0; for (const i of keep) vertices += d.sides[i] * 9 + 14;
      const [tx, tz] = key.split(':').map(Number), ox = tx * 2000 + 1000, oz = tz * 2000 + 1000, oy = Math.round(alpsHeight(ox, oz)), lot = new Lot(vertices, ox, oy, oz), ends = [];
      for (const i of keep) { const foot = build(lot, d, i, trims, shade); footprints?.push(foot); ends.push(lot.index.length); drawn++; if ((drawn & 63) === 0) { const pause = work.checkpoint(); if (pause) await pause; } }
      const mesh = new THREE.Mesh(lot.geometry(), material); mesh.position.set(ox, oy, oz); mesh.scale.setScalar(UNIT); mesh.name = `${name} ${key}`; mesh.castShadow = mesh.receiveShadow = !low; group.add(mesh); squares.push({ mesh, ends, sizes: keep.map((i) => sizes.get(i)), x: ox, z: oz });
    }
    return drawn;
  };
  const d = await readBuildings(), drawn = await settle(d, 'Houses', footprints);
  trims.finish(night, world.groundUniforms); group.add(trims.group); world.scene.add(group);
  // Houses of a pixel or two are the photograph's: each square draws its largest, as many as are seen from there.
  const update = (eye) => { for (const p of squares) { const away = Math.max(0, Math.hypot(p.x - eye.x, p.z - eye.z, eye.y * 0.7) - 1300), least = (away * (low ? 0.0029 : 0.0013)) ** 2; let a = 0, b = p.sizes.length; if (least > p.sizes[b - 1]) while (a < b) { const m = (a + b) >> 1; if (p.sizes[m] >= least) a = m + 1; else b = m; } else a = b; p.mesh.geometry.setDrawRange(0, a ? p.ends[a - 1] : 0); p.mesh.visible = a > 0; } trims.update(eye); };
  world.alps.city = { group, data: d, parts: squares, trims, count: drawn, update, night, async extend(d, name) { const n = await settle(d, name, null); world.alps.city.beyond = n; } };
  // (what the lamps, the gardens and the scene's own bookkeeping ask of the houses: js/world/approach-buildings.js)
  const glow = { set emissiveIntensity(v) { night.value = v * 2.2; world.alps.landmarks?.setNight(v); }, get emissiveIntensity() { return night.value / 2.2; } };
  world.approachBuildings = { group, materials: [glow], footprints, updateShadows() {} };                 // (its shadows: land.js)
  glow.emissiveIntensity = world.tod === 'night' ? 0.55 : world.tod === 'dusk' ? 0.2 : 0;
}
