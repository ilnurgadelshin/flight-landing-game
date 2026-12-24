// What one knows Innsbruck by: the City Tower and the Golden Roof, the cathedral and some hundred church towers up and down the
// valley, each where the laser survey found it and as high; the triumphal arch, St. Anne's column, the bridges over the Inn;
// and on its hill the ski jump of Bergisel, after its own profile (tools/alps/landmarks.py). One mesh, floodlit at night.
import * as THREE from 'three';
import { alpsHeight } from './heights.js';
import { lieSnow } from './season.js';
import { lightCity } from './shade.js';

const COPPER = [112, 152, 132], SLATE = [92, 94, 98], SHINGLE = [146, 66, 48], STONE = [214, 208, 194], WHITE = [236, 232, 222], DARK = [40, 42, 44], CONCRETE = [186, 184, 178], STEEL = [150, 156, 162], GOLD = [250, 196, 84];
const linear = (c) => { const q = c / 255; return q <= 0.04045 ? q / 12.92 : ((q + 0.055) / 1.055) ** 2.4; };

/** Triangles with a colour and a share of the floodlights each, put together from simple bodies about a place and a turn. */
export class Mason {
  constructor() { this.at = []; this.color = []; this.lit = []; this.place(0, 0, 0, 0); this.glow = 0; }
  /** From here on: x and z about this place, turned so that local x runs along (cos, -sin) of `turn`. */
  place(x, y, z, turn) { Object.assign(this, { ox: x, oy: y, oz: z, c: Math.cos(turn), s: Math.sin(turn) }); return this; }
  tri(a, b, c, paint) { for (const p of [a, b, c]) { this.at.push(this.ox + this.c * p[0] + this.s * p[2], this.oy + p[1], this.oz + this.c * p[2] - this.s * p[0]); this.color.push(linear(paint[0]), linear(paint[1]), linear(paint[2])); this.lit.push(this.glow); } return this; }
  quad(a, b, c, d, paint) { return this.tri(a, b, c, paint).tri(a, c, d, paint); }
  /** A box on its foot: its middle, size across, up and along; `lid`: another colour on top. */
  box(x, y, z, w, h, d, paint, lid = paint) {
    const [l, r, n, f, t] = [x - w / 2, x + w / 2, z + d / 2, z - d / 2, y + h]; this.quad([l, y, n], [r, y, n], [r, t, n], [l, t, n], paint).quad([r, y, f], [l, y, f], [l, t, f], [r, t, f], paint).quad([r, y, n], [r, y, f], [r, t, f], [r, t, n], paint).quad([l, y, f], [l, y, n], [l, t, n], [l, t, f], paint);
    return this.quad([l, t, n], [r, t, n], [r, t, f], [l, t, f], lid).quad([l, y, f], [r, y, f], [r, y, n], [l, y, n], paint);
  }
  /** Turned on a lathe: [radius, height] from below, `n` sides, the first at `from` of a turn. */
  lathe(x, z, profile, n, paint, from = 0.5) {
    for (let i = 0; i + 1 < profile.length; i++) { const [r0, y0] = profile[i], [r1, y1] = profile[i + 1], tone = typeof paint[0] === 'number' ? paint : paint[Math.min(i, paint.length - 1)]; for (let k = 0; k < n; k++) { const a = (k + from) / n * 6.28319, b = (k + 1 + from) / n * 6.28319, p = (r, y, t) => [x + Math.sin(t) * r, y, z + Math.cos(t) * r]; if (r0 > 0.001) this.tri(p(r0, y0, a), p(r0, y0, b), p(r1, y1, b), tone); if (r1 > 0.001) this.tri(p(r0, y0, a), p(r1, y1, b), p(r1, y1, a), tone); } }
    return this;
  }
  /** A bar from one place to another (local, m), square. */
  bar(a, b, thick, paint) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...u) || 1, d = u.map((q) => q / l), side = Math.abs(d[1]) > 0.98 ? [1, 0, 0] : (() => { const q = [d[2], 0, -d[0]], m = Math.hypot(...q); return q.map((v) => v / m); })(), up = [d[1] * side[2] - d[2] * side[1], d[2] * side[0] - d[0] * side[2], d[0] * side[1] - d[1] * side[0]], t = thick / 2;
    const at = (p, i, j) => p.map((v, k) => v + side[k] * i * t + up[k] * j * t), ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; for (let k = 0; k < 4; k++) { const [i, j] = ring[k], [m, n] = ring[(k + 1) % 4]; this.quad(at(a, i, j), at(b, i, j), at(b, m, n), at(a, m, n), paint); } return this;
  }
}

/** A church tower: walls with belfry windows and clocks, and its helmet (0 spire, 1 onion, 2 dome, 3 low pyramid, 4 the City Tower). */
export function tower(m, [x, z, ground, high, w, turn, shape], chance) {
  const foot = Math.min(ground, alpsHeight(x, z)), H = high + ground - foot; m.place(x, foot, z, turn);
  if (shape === 4) return cityTower(m, H, w);
  const r = w / 2, wall = [WHITE, STONE, [230, 214, 170], [226, 222, 210]][Math.floor(chance * 4)], roof = shape === 0 ? [SHINGLE, COPPER, SLATE, SHINGLE][Math.floor((chance * 7) % 4)] : COPPER, top = shape === 0 ? H * 0.60 : shape === 1 ? H - w * 2.35 : shape === 2 ? H - w * 1.25 : H - w * 0.5;
  if (shape === 2) { m.lathe(0, 0, [[r * 1.02, -2], [r * 1.02, top]], 12, wall); for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * 6.283; m.place(x, foot, z, turn + a).box(0, top - w * 0.55, r * 0.99, w * 0.16, w * 0.42, 0.12, DARK); } m.place(x, foot, z, turn); return m.lathe(0, 0, [[r * 1.1, top], [r * 1.1, top + 0.5], [r, top + 0.6], [r * 0.93, top + w * 0.26], [r * 0.70, top + w * 0.48], [r * 0.36, top + w * 0.61], [r * 0.2, top + w * 0.65], [r * 0.2, top + w * 0.88], [r * 0.26, top + w * 0.92], [0, H]], 12, [wall, wall, COPPER]); }
  m.box(0, -2, 0, w, top + 2, w, wall); for (const y of [top * 0.62, top - 0.5]) m.box(0, y, 0, w + 0.5, 0.45, w + 0.5, wall.map((q) => q * 0.86));
  for (let k = 0; k < 4; k++) { m.place(x, foot, z, turn + k * Math.PI / 2); const tall = Math.min(4.2, w * 0.62); for (const o of w > 5.4 ? [-w * 0.2, w * 0.2] : [0]) m.box(o, top - tall - 1.6, r, w * 0.17, tall, 0.14, DARK); if (top > 18) m.box(0, top * 0.62 - 3.2, r, 2.2, 2.2, 0.16, [232, 228, 214]).box(0, top * 0.62 - 2.2, r + 0.06, 0.16, 0.95, 0.14, DARK).box(0.3, top * 0.62 - 2.2, r + 0.06, 0.6, 0.16, 0.14, DARK); }
  m.place(x, foot, z, turn); const R = r * 1.414;
  if (shape === 0) { for (let k = 0; k < 4; k++) { m.place(x, foot, z, turn + k * Math.PI / 2); m.tri([-r, top, r], [r, top, r], [0, top + w * 0.85, r * 0.94], wall); } m.place(x, foot, z, turn).lathe(0, 0, [[R * 1.04, top], [R * 0.74, top + w * 0.55]], 4, roof).lathe(0, 0, [[R * 0.80, top + w * 0.42], [0, H]], 8, roof, 0.5); }
  else if (shape === 3) m.lathe(0, 0, [[R * 1.08, top], [0, H + w * 0.3]], 4, roof);
  else m.lathe(0, 0, [[R * 1.05, top], [r * 0.86, top + w * 0.20]], 4, roof).lathe(0, 0, [[r * 0.86, top + w * 0.12], [r * 0.86, top + w * 0.34], [r * 1.14, top + w * 0.62], [r * 1.10, top + w * 0.86], [r * 0.74, top + w * 1.14], [r * 0.40, top + w * 1.30], [r * 0.40, top + w * 1.58], [r * 0.56, top + w * 1.72], [r * 0.40, top + w * 1.92], [r * 0.08, top + w * 2.10], [r * 0.05, H + 1.5], [0, H + 1.6]], 8, roof);
  m.glow *= 0.8; m.box(0, H + (shape === 3 ? w * 0.3 : 0.4), 0, 0.12, 2, 0.12, GOLD).box(0, H + (shape === 3 ? w * 0.3 : 0.4) + 1.2, 0, 0.9, 0.12, 0.12, GOLD); m.glow /= 0.8; return m;
}
/** The City Tower: a grey-white shaft with small corner turrets, the watchman's gallery, an octagon and its green onion. */
function cityTower(m, H, w) {
  const r = w / 2 + 0.2, body = [218, 214, 204], top = H * 0.60; m.box(0, -2, 0, r * 2, top + 2, r * 2, body); for (const y of [8, 15, 22]) m.box(0, y, 0, r * 2 + 0.3, 0.3, r * 2 + 0.3, STONE);
  const { ox, oy, oz } = m, turn = Math.atan2(m.s, m.c); for (let k = 0; k < 4; k++) { m.place(ox, oy, oz, turn + k * Math.PI / 2); for (const y of [4, 11, 18, 25]) m.box(0, y, r, 1.1, 2, 0.14, DARK); m.box(0, top - 4.6, r, 2.6, 2.6, 0.16, [40, 60, 96]).box(0, top - 3.4, r + 0.06, 0.18, 1.1, 0.14, GOLD); m.lathe(r, r, [[0.2, top - 5], [1.15, top - 3.4], [1.15, top + 2.4], [1.3, top + 2.5], [0.9, top + 3.6], [0, top + 5.6]], 6, [body, body, COPPER]); }
  m.place(ox, oy, oz, turn).box(0, top, 0, r * 2 + 1.8, 0.4, r * 2 + 1.8, STONE); for (let k = 0; k < 4; k++) m.place(ox, oy, oz, turn + k * Math.PI / 2).box(0, top + 0.4, r + 0.8, r * 2 + 1.8, 1, 0.12, [120, 118, 112]);
  return m.place(ox, oy, oz, turn).lathe(0, 0, [[r * 0.82, top + 0.4], [r * 0.82, top + 8.4], [r * 0.95, top + 8.6], [r * 0.74, top + 9.6], [r * 0.98, top + 11.4], [r * 0.92, top + 12.8], [r * 0.52, top + 14.4], [r * 0.36, top + 14.9], [r * 0.36, top + 16.8], [r * 0.48, top + 17.4], [r * 0.22, top + 18.6], [0.12, H], [0, H + 2]], 8, [body, body, COPPER]);
}

/** The Golden Roof: the oriel at the head of the street, facing south, its loggias, and the 2,657 gilded shingles over them. */
function goldenRoof(m, gold) {
  const y = alpsHeight(3390, -326) + 0.2, w = 6.4, d = 2.3, x = 3390.3, z = -331.6; m.place(x, y, z, -0.06); m.glow = 0.75;
  m.box(0, 0, d / 2, w, 1, d, STONE); for (const o of [-w / 2 + 0.3, 0, w / 2 - 0.3]) m.box(o, 1, d - 0.3, 0.55, 3.4, 0.55, STONE);
  m.box(0, 1, 0.15, w, 3.4, 0.3, DARK).box(0, 4.4, d / 2, w + 0.2, 1.5, d + 0.2, [206, 190, 160]).box(0, 5.9, d / 2 - 0.1, w, 2.5, d - 0.2, [112, 96, 78]);
  for (let k = 0; k < 7; k++) m.box(-w / 2 + 0.35 + k * (w - 0.7) / 6, 5.9, d - 0.05, 0.26, 2.5, 0.2, STONE); m.box(0, 8.4, d / 2 + 0.25, w + 0.5, 1.4, d + 0.5, [212, 198, 168]).box(0, 9.8, 0.3, w, 2.6, 0.5, [84, 60, 48]);
  for (let k = 0; k < 7; k++) m.box(-w / 2 + 0.3 + k * (w - 0.6) / 6, 9.8, d + 0.2, 0.24, 2.6, 0.24, [186, 164, 128]);
  gold.place(x, y, z, -0.06); gold.glow = 1; const e = w / 2 + 0.55; gold.quad([-e, 12.2, d + 0.9], [e, 12.2, d + 0.9], [e - 0.35, 16.6, -0.4], [-e + 0.35, 16.6, -0.4], GOLD).tri([-e, 12.2, -0.2], [-e, 12.2, d + 0.9], [-e + 0.35, 16.6, -0.4], GOLD).tri([e, 12.2, d + 0.9], [e, 12.2, -0.2], [e - 0.35, 16.6, -0.4], GOLD).quad([e, 12.2, d + 0.9], [-e, 12.2, d + 0.9], [-e, 11.95, d + 0.9], [e, 11.95, d + 0.9], GOLD);
}
function archAndColumn(m) {
  // the triumphal arch at the foot of Maria-Theresien-Strasse: three ways through, pilasters, an attic with its figures
  m.glow = 0.6; m.place(3397.8, alpsHeight(3398, 342) + 0.1, 341.6, -0.22); const h = 9.6, pale = [212, 200, 178];
  for (const [x, w] of [[-7.6, 2.4], [-3.35, 2.2], [3.35, 2.2], [7.6, 2.4]]) { m.box(x, 0, 0, w, h, 4.2, pale); for (const s of [-1, 1]) m.box(x, 0.8, s * 2.2, w * 0.5, h - 1, 0.5, STONE); }
  m.box(0, 7.4, 0, 4.6, h - 7.4, 4.2, pale).box(-5.6, 5, 0, 2.2, h - 5, 4.2, pale).box(5.6, 5, 0, 2.2, h - 5, 4.2, pale).box(0, h, 0, 18.4, 0.8, 5, STONE).box(0, h + 0.8, 0, 8, 2.8, 3.6, pale).box(0, h + 3.6, 0, 8.6, 0.4, 4.2, STONE); for (const x of [-7.4, -4.8, 4.8, 7.4]) m.lathe(x, 0, [[0.5, h + 0.8], [0.6, h + 1.8], [0.3, h + 3.1], [0, h + 3.6]], 6, STONE);
  // St. Anne's column
  m.place(3392, alpsHeight(3392, 73) + 0.1, 73, 0).box(0, 0, 0, 5, 0.5, 5, STONE).box(0, 0.5, 0, 2.4, 3, 2.4, STONE).lathe(0, 0, [[0.6, 3.5], [0.5, 11.4], [0.8, 11.6], [0.8, 12], [0.4, 12.1], [0.45, 13.2], [0, 14.2]], 8, [[196, 150, 134], STONE, STONE, STONE, GOLD]);
}

const RAIL = [168, 170, 170];
/** A bridge: its deck a little over the banks, rising to the middle of the river; beams on piers, iron lattice, or hung from pylons. */
function bridge(m, [kind, w, a, b, ha, hb, name], decks) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), turn = Math.atan2(-(b[1] - a[1]), b[0] - a[0]), hung = name === 'Hungerburgbahn', ends = [Math.max(ha, alpsHeight(...a)) + 0.5, Math.max(hb, alpsHeight(...b)) + 0.5], up = hung ? 7 : 2.4, ramp = 26, n = 10;
  // along the deck from a ramp before the one bank to one behind the other: [t (m from a), height]
  const line = [[-ramp, ends[0] - 1.1]]; for (let i = 0; i <= n; i++) { const t = i / n; line.push([t * L, ends[0] + (ends[1] - ends[0]) * t + up * (0.45 + 2.2 * t * (1 - t))]); } line.push([L + ramp, ends[1] - 1.1]);
  const tone = kind === 1 ? [104, 112, 108] : CONCRETE, road = kind === 0 ? [92, 93, 96] : [150, 148, 142]; m.glow = 0.22; m.place(a[0], 0, a[1], turn);
  for (let i = 0; i + 1 < line.length; i++) {
    const [t0, y0] = line[i], [t1, y1] = line[i + 1], d = kind === 0 ? 1.7 : 0.7, h = w / 2; m.quad([t0, y0, h], [t1, y1, h], [t1, y1, -h], [t0, y0, -h], road);
    for (const s of [1, -1]) { const q = [[t0, y0 - d, h * s], [t1, y1 - d, h * s], [t1, y1 + 0.25, h * s], [t0, y0 + 0.25, h * s]]; if (s > 0) m.quad(...q, tone); else m.quad(q[1], q[0], q[3], q[2], tone); m.bar([t0, y0 + 1.1, (h - 0.1) * s], [t1, y1 + 1.1, (h - 0.1) * s], 0.12, RAIL); }
    m.quad([t0, y0 - d, -h], [t1, y1 - d, -h], [t1, y1 - d, h], [t0, y0 - d, h], tone.map((q) => q * 0.6));
    if (kind === 1 && i > 0 && i < line.length - 2) for (const s of [1, -1]) { const z = h * s, k = 2.9; m.bar([t0, y0 + k, z], [t1, y1 + k, z], 0.28, tone).bar(i % 2 ? [t0, y0, z] : [t0, y0 + k, z], i % 2 ? [t1, y1 + k, z] : [t1, y1, z], 0.18, tone).bar([t0, y0, z], [t0, y0 + k, z], 0.18, tone); }
  }
  const deck = (t) => { let i = 0; while (i + 2 < line.length && line[i + 1][0] < t) i++; const [t0, y0] = line[i], [t1, y1] = line[i + 1]; return y0 + (y1 - y0) * Math.max(0, Math.min(1, (t - t0) / (t1 - t0))); };
  if (kind !== 2) for (const t of L > 60 ? [0.33, 0.67] : [0.5]) m.box(t * L, deck(t * L) - 12, 0, 2.2, 10.6, w * 0.82, tone.map((q) => q * 0.9));
  else for (const t of hung ? [0.12, 0.74] : [0.06, 0.94]) { const y = deck(t * L), H = hung ? 21 : 9, z = w / 2 + 0.6; for (const s of [1, -1]) { m.bar([t * L, y - 11, z * s], [t * L, y + H, z * s * 0.7], hung ? 1.3 : 0.7, hung ? [206, 208, 208] : [110, 116, 118]); for (let k = 1; k <= 5; k++) for (const e of [1, -1]) { const q = t * L + e * k * L * (hung ? 0.055 : 0.085); if (q > -ramp * 0.5 && q < L + ramp * 0.5) m.bar([t * L, y + H - k * 0.6, z * s * 0.72], [q, deck(q) + 0.4, z * s * 0.95], 0.12, STEEL); } } m.bar([t * L, y + H * 0.9, z * 0.7], [t * L, y + H * 0.9, -z * 0.7], 0.7, [206, 208, 208]); }
  decks.push({ a, u: [(b[0] - a[0]) / L, (b[1] - a[1]) / L], L, w, ramp, deck, x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, r: L / 2 + ramp + 4 });
}

/** Bergisel: the run-in on its bridge, down from the head of the tower, the café and the terrace round it. */
function skiJump(m, { run, head }) {
  const [x, z, ground, top] = head, foot = Math.min(ground, alpsHeight(x, z)); m.glow = 0.85; const white = [222, 224, 226], glass = [44, 58, 70];
  m.place(x, 0, z + 7, 0.075).box(0, foot - 4, 0, 6.6, top - 15 - foot + 4, 7, CONCRETE);                 // the shaft
  // the head: two storeys of glass and a terrace, longer than wide, cantilevered to the north over the run-in
  const slab = (y0, y1, w, back, front, paint) => { const p = [[-w / 2 + 2, back], [w / 2 - 2, back], [w / 2, back - 4], [w / 2 - 0.6, front + 3], [w / 2 - 3, front], [-w / 2 + 3, front], [-w / 2 + 0.6, front + 3], [-w / 2, back - 4]]; for (let k = 0; k < 8; k++) { const q = p[(k + 1) % 8]; m.quad([p[k][0], y0, p[k][1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[k][0], y1, p[k][1]], paint); if (k > 0 && k < 7) m.tri([p[0][0], y1, p[0][1]], [p[k][0], y1, p[k][1]], [q[0], y1, q[1]], white).tri([p[0][0], y0, p[0][1]], [q[0], y0, q[1]], [p[k][0], y0, p[k][1]], CONCRETE); } };
  m.place(x, 0, z, 0.075); slab(top - 16, top - 14.6, 12.5, 14, -12, white); slab(top - 14.6, top - 10.6, 11.6, 13.2, -10.5, glass); slab(top - 10.6, top - 9.4, 14, 15.6, -13.5, white); slab(top - 9.4, top - 5.4, 12.6, 14.4, -11.5, glass); slab(top - 5.4, top - 4.2, 14.6, 15.8, -8, white); m.box(0, top - 4.2, 7, 5, 4.2, 6, white);
  // the run-in: a trough of concrete, green on its floor, from the start to the table
  const pts = [...run.map((p) => [p[0], p[2], p[1]]), [x + 2.6, top - 17.5, z - 9]].sort((a, b) => a[2] - b[2]); m.place(0, 0, 0, 0);
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0, z0] = pts[i], [x1, y1, z1] = pts[i + 1], h = 1.9, side = (s, lift) => [[x0 + h * s, y0 + lift, z0], [x1 + h * s, y1 + lift, z1]]; const [a, b] = side(-1, 0.1), [c, d] = side(1, 0.1), [e, f] = side(-1, 1.3), [g, k] = side(1, 1.3), [o, p] = side(-1, -2.6), [q, r] = side(1, -2.6);
    m.quad(b, d, c, a, [92, 132, 112]); m.quad(o, p, f, e, white).quad(f, p, o, e, white).quad(r, q, g, k, white).quad(q, r, k, g, white).quad(p, o, q, r, CONCRETE);
    if (i > 1 && i % 3 === 0) { const g0 = alpsHeight(x0, z0); if (y0 - 2.6 - g0 > 3) m.box(x0, g0 - 2, z0, 1.6, y0 - 2.4 - g0 + 2, 2.4, CONCRETE); }
  }
}

/** The hill of the ski jump and its stands, finer than the valley's own grid, in the ground's own material. */
function jumpHill(world, { hill }) {
  const { x, z, step, nx, nz, h } = hill, at = [], normal = [], index = [], edge = (i, j) => Math.min(i, j, nx - 1 - i, nz - 1 - j), H = (i, j) => { const own = alpsHeight(x + i * step, z + j * step), e = edge(i, j); return e === 0 ? own - 2 : Math.max(own + 0.25, h[j * nx + i] + 0.25); };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { at.push(x + i * step, H(i, j), z + j * step); const c = (q, n) => Math.max(0, Math.min(n - 1, q)), dx = (H(c(i - 1, nx), j) - H(c(i + 1, nx), j)) / (2 * step), dz = (H(i, c(j - 1, nz)) - H(i, c(j + 1, nz))) / (2 * step), l = Math.hypot(dx, 1, dz); normal.push(dx / l, 1 / l, dz / l); }
  for (let j = 0; j + 1 < nz; j++) for (let i = 0; i + 1 < nx; i++) { const a = j * nx + i, b = a + nx; index.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(at.length / 3 * 2), 2)); g.setIndex(index); const mesh = new THREE.Mesh(g, world.groundMat); mesh.name = 'Bergisel'; mesh.receiveShadow = true; return mesh;
}

export async function addLandmarks(world) {
  const response = await fetch(new URL('../../assets/alps/landmarks.json', import.meta.url)); if (!response.ok) throw new Error(`landmarks.json: HTTP ${response.status}`);
  const data = await response.json(), m = new Mason(), gold = new Mason(), decks = [], { shade } = world.alps, group = new THREE.Group(); group.name = 'Landmarks';
  for (const t of data.towers) { m.glow = t[7] ? 0.55 : 0.4; tower(m, t, Math.abs(Math.sin(t[0] * 12.9898 + t[1] * 78.233) * 43758.5453) % 1); shade.tree(t[0], t[1], t[4] * 1.05, t[3]); }
  goldenRoof(m, gold); archAndColumn(m); for (const b of data.bridges) bridge(m, b, decks); skiJump(m, data.jump);
  const night = { value: 0 }, make = (mason, { snowy = true, ...options }) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(mason.at, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(mason.color, 3)); g.setAttribute('lit', new THREE.Float32BufferAttribute(mason.lit, 1)); g.computeBoundingSphere();
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, envMapIntensity: 0.6, ...options });
    material.onBeforeCompile = (sh, renderer) => { THREE.Material.prototype.onBeforeCompile.call(material, sh, renderer); /* (the haze: js/world/sky.js) */ sh.uniforms.uFlood = night; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float lit; varying float vLit;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vLit = lit;'); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLit; uniform float uFlood;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * vec3(1., .80, .52) * vLit * uFlood;'); if (snowy) lieSnow(sh, 0.5, 0.8, 0.85); lightCity(sh, world.groundUniforms); };
    material.customProgramCacheKey = () => `alps-landmarks-${snowy}`; const mesh = new THREE.Mesh(g, material); mesh.receiveShadow = mesh.castShadow = !(world.lowDetail || world.quality === 'low'); group.add(mesh); return mesh;
  };
  make(m, { roughness: 0.85 }).name = 'Towers and bridges'; make(gold, { snowy: false, roughness: 0.3, metalness: 0.62, envMapIntensity: 1.4 }).name = 'The Golden Roof'; group.add(jumpHill(world, data.jump)); world.scene.add(group);
  /** How high the road lies here if a bridge carries it, else null (js/world/cars.js). */
  world.alps.deckAt = (x, z) => { for (const d of decks) { const px = x - d.a[0], pz = z - d.a[1]; if (Math.abs(x - d.x) > d.r || Math.abs(z - d.z) > d.r) continue; const t = px * d.u[0] + pz * d.u[1], o = Math.abs(pz * d.u[0] - px * d.u[1]); if (t > -d.ramp && t < d.L + d.ramp && o < d.w / 2 + 1) return d.deck(t); } return null; };
  world.alps.landmarks = { group, towers: data.towers, decks, night, triangles: (m.at.length + gold.at.length) / 9, extend(towers) { const q = new Mason(); for (const t of towers) { q.glow = 0.5; tower(q, t, Math.abs(Math.sin(t[0] * 12.9898 + t[1] * 78.233) * 43758.5453) % 1); } make(q, { roughness: 0.85 }).name = 'Far towers'; }, setNight(k) { night.value = k; } };
  world.alps.landmarks.setNight(world.tod === 'night' ? 0.55 : world.tod === 'dusk' ? 0.22 : 0);
}
