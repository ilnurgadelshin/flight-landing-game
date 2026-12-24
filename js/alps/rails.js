// What runs in the valley on rails and ropes (tools/alps/rails.py): trains on the two main lines, wagons in the yards, trams
// in the city, the Hungerburg funicular, the two cable cars up the Nordkette and the gondolas about it. All by one timetable:
// where a thing is depends on the time alone, so nothing has to be kept and none runs into another. One draw for each kind
// of vehicle, and only those near enough to be more than a dot.
import * as THREE from 'three';
import { alpsHeight } from './heights.js';
import { Mason } from './landmarks.js';
import { lieSnow } from './season.js';

const RED = [186, 28, 32], DARK = [58, 60, 64], GLASS = [26, 32, 38], WHITE = [232, 232, 228], GREY = [120, 124, 128], ROOF = [128, 130, 132], BALLAST = 'vec3(.120, .108, .098)';
/** Seconds after which everything is where it was. */
export const ROUND = 1500, TRAIN_SPEED = 27, TRACK = 2.3;

/** A route with distances along it: { length, at(s) → [x, y, z] }, its height smoothed, on bridges and the viaduct above the ground. */
export function route({ points, tunnels = [], raised = [] }, deckAt = () => null, grade = 0.03) {
  const sum = [0]; for (let i = 1; i < points.length; i++) sum.push(sum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const length = sum[sum.length - 1], flat = (s) => { let lo = 0, hi = sum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (sum[m] <= s) lo = m; else hi = m; } const t = (s - sum[lo]) / Math.max(1e-6, sum[hi] - sum[lo]); return [points[lo][0] + (points[hi][0] - points[lo][0]) * t, points[lo][1] + (points[hi][1] - points[lo][1]) * t]; };
  const STEP = 10, n = Math.ceil(length / STEP) + 1, base = new Float32Array(n), deck = new Uint8Array(n); for (let i = 0; i < n; i++) { const [x, z] = flat(Math.min(length, i * STEP)), d = deckAt(x, z); base[i] = d ?? alpsHeight(x, z); if (d !== null) deck[i] = 1; }
  // (in a tunnel from portal to portal)
  for (const [a, b] of tunnels) { const i = Math.max(0, Math.floor(a / STEP) - 1), j = Math.min(n - 1, Math.ceil(b / STEP) + 1); for (let k = i + 1; k < j; k++) base[k] = base[i] + (base[j] - base[i]) * (k - i) / (j - i); }
  // (up on the viaduct over a hundred metres of ramp)
  for (const [a, b] of raised) for (let i = 0; i < n; i++) { const s = i * STEP, k = Math.max(0, Math.min(1, (s - a) / 110, (b - s) / 110)); base[i] += 5.6 * k * k * (3 - 2 * k); }
  let y = base; for (const r of [8, 4]) { const out = new Float32Array(n); let add = 0, count = 0; for (let i = -r; i < n; i++) { if (i + r < n) { add += y[i + r]; count++; } if (i - r - 1 >= 0) { add -= y[i - r - 1]; count--; } if (i >= 0) out[i] = Math.max(add / count, deck[i] ? base[i] : base[i] - 0.15); } y = out; }
  // no steeper than a train can climb: where the land is, it goes on an embankment
  for (let i = 1; i < n; i++) y[i] = Math.max(y[i], y[i - 1] - grade * STEP); for (let i = n - 2; i >= 0; i--) y[i] = Math.max(y[i], y[i + 1] - grade * STEP);
  return { length, tunnels, raised, y, flat, hidden: (s) => tunnels.some(([a, b]) => s > a && s < b), at(s) { s = Math.max(0, Math.min(length - 1e-3, s)); const [x, z] = flat(s), i = s / STEP, j = Math.min(n - 2, i | 0); return [x, y[j] + (y[j + 1] - y[j]) * (i - j) + 0.35, z]; },
    bounds: [Math.min(...points.map((p) => p[0])), Math.max(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[1]))] };
}

// ------------------------------------------------------------------ the timetable
const COACHES = [[[122, 16, 24], 7], [[206, 208, 206], 4]], MIXED = [[176, 92, 40], [70, 98, 128], [148, 44, 36], [96, 108, 84], [188, 188, 182], [204, 168, 64], [62, 66, 74]];
/** The trains: which line, which way (1: as its points go), when it leaves, and its vehicles [kind, length, colour] from the front. */
export const TRAINS = [];
for (const [line, dir, start, kind] of [[0, 1, 0, 'fast'], [0, 1, 520, 'local'], [0, 1, 960, 'goods'], [1, 1, 590, 'fast'], [1, 1, 1150, 'goods'], [0, -1, 60, 'local'], [0, -1, 640, 'goods'], [0, -1, 1100, 'fast'], [1, -1, 340, 'goods'], [1, -1, 880, 'fast']]) {
  const seed = TRAINS.length * 5, loco = ['loco', 19.6, kind === 'fast' ? [150, 18, 28] : RED];
  TRAINS.push({ line, dir, start, kind, cars: kind === 'goods' ? [loco, ...Array.from({ length: 21 }, (_, i) => [(i * 7 + seed) % 11 < 4 ? 'tank' : 'box', 17, MIXED[(i * 5 + seed) % MIXED.length]])] : [loco, ...Array.from({ length: COACHES[kind === 'fast' ? 0 : 1][1] }, () => ['coach', 26.6, COACHES[kind === 'fast' ? 0 : 1][0]])] });
}
/** Trams of 28 m in five parts, out and back on lines [name, trams on it, seconds for a round trip, the first one's start]. */
export const TRAMS = [['2', 6, 2400, 0], ['3', 2, 700, 40], ['6', 2, 2400, 300], ['STB', 2, 2700, 200]], TRAM_WAIT = 60, TRAM_PART = 5.7;

/** How far the front of a train is along its line at a time (m; more than the line's length: gone). */
export const trainAt = (t, time) => (((time - t.start) % ROUND) + ROUND) % ROUND * TRAIN_SPEED;
/** Out and back along `length` in `round` seconds with a wait at either end → [m from its start, 1 out or -1 back]. */
export function shuttle(length, round, wait, time) {
  const t = ((time % round) + round) % round, half = round / 2, run = half - wait, there = t < half, u = Math.max(0, Math.min(1, ((there ? t : t - half)) / run)), e = Math.min(0.08, 0.5), k = 1 / (1 - e), s = u < e ? k * u * u / (2 * e) : u > 1 - e ? 1 - k * (1 - u) * (1 - u) / (2 * e) : k * (u - e / 2);
  return there ? [s * length, 1] : [(1 - s) * length, -1];
}
/** Every tram of the city at a time: { line, s, dir }. */
export const tramsAt = (lengths, time) => TRAMS.flatMap(([, n, round, start], line) => Array.from({ length: n }, (_, i) => { const [s, dir] = shuttle(lengths[line], round, TRAM_WAIT, time + start + i * round / n); return { line, s, dir }; }));

// ------------------------------------------------------------------ the vehicles, each about its middle, along x, on its rails
const wheels = (m, l, pairs) => { for (const x of pairs) m.box(x, 0.05, 0, 2.6, 0.75, 2.1, [34, 34, 36]); return m.box(0, 0.62, 0, l, 0.32, 2.5, [44, 46, 48]); };
const MODELS = {
  loco: (m) => { wheels(m, 18.6, [-5.6, 5.6]); m.box(0, 0.94, 0, 17.6, 2.5, 2.95, WHITE, ROOF); for (const s of [1, -1]) { m.box(s * 8.95, 0.94, 0, 0.7, 1.5, 2.7, WHITE); m.quad([s * 9.3, 2.4, -1.25 * s], [s * 9.3, 2.4, 1.25 * s], [s * 8.8, 3.4, 1.15 * s], [s * 8.8, 3.4, -1.15 * s], GLASS); m.glow = 5; for (const z of [-0.95, 0.95]) m.box(s * 9.31, 1.3, z, 0.06, 0.22, 0.3, [255, 246, 224]); m.glow = 0; m.box(s * 5, 3.44, 0, 2, 0.5, 1.4, GREY); } for (const s of [1, -1]) m.box(0, 2.2, s * 1.48, 8, 0.6, 0.04, GREY); },
  coach: (m) => { wheels(m, 25.4, [-9.4, 9.4]); m.box(0, 0.94, 0, 26, 2.75, 2.85, WHITE, ROOF); m.glow = 0.9; for (const s of [1, -1]) for (let k = 0; k < 9; k++) m.box(-10.8 + k * 2.7, 2.05, s * 1.43, 1.9, 0.95, 0.05, [44, 50, 58]); m.glow = 0; m.box(0, 3.69, 0, 24, 0.3, 2, ROOF); },
  box: (m) => { wheels(m, 16, [-5.4, 5.4]); m.box(0, 1.1, 0, 15, 2.65, 2.5, WHITE, [214, 214, 210]); for (const x of [-7.5, 0, 7.5]) m.box(x, 1.1, 0, 0.16, 2.7, 2.56, GREY); },
  tank: (m) => { wheels(m, 16, [-5.4, 5.4]); const n = 8, r = 1.38, y = 2.4, at = (k, x) => [x, y + Math.cos(k / n * 6.2832) * r, Math.sin(k / n * 6.2832) * r]; for (let k = 0; k < n; k++) { m.quad(at(k, -7.2), at(k + 1, -7.2), at(k + 1, 7.2), at(k, 7.2), [208, 210, 212]).tri(at(k, 7.2), at(k + 1, 7.2), [7.7, y, 0], [190, 192, 194]).tri(at(k + 1, -7.2), at(k, -7.2), [-7.7, y, 0], [190, 192, 194]); } m.box(0, y + r - 0.1, 0, 1.4, 0.4, 1, GREY); },
  tram: (m) => { m.box(0, 0.12, 0, 5.2, 0.5, 2.3, [52, 54, 58]).box(0, 0.62, 0, 5.4, 2.75, 2.4, WHITE, [206, 206, 204]).box(0, 0.64, 0, 5.42, 0.5, 2.43, RED); m.glow = 0.9; for (const s of [1, -1]) for (const x of [-1.75, 0, 1.75]) m.box(x, 1.5, s * 1.2, 1.55, 1.25, 0.05, [40, 46, 54]); m.glow = 0; for (const s of [1, -1]) m.box(s * 2.71, 1.4, 0, 0.04, 1.5, 2.1, GLASS); m.box(0, 3.37, 0, 3, 0.35, 1.5, GREY); },
  car: (m) => { m.box(0, -6.1, 0, 5.6, 2.9, 3, WHITE, ROOF); m.glow = 0.8; for (const s of [1, -1]) m.box(0, -5, s * 1.5, 5, 1.2, 0.06, GLASS).box(s * 2.8, -5, 0, 0.06, 1.2, 2.5, GLASS); m.glow = 0; m.bar([0, -3.2, 0], [0, 0.2, 0], 0.34, DARK).box(0, 0, 0, 3.4, 0.35, 0.5, DARK); },
  gondola: (m) => { m.box(0, -4.6, 0, 1.9, 2, 1.8, GLASS, WHITE).box(0, -4.7, 0, 1.95, 0.7, 1.85, WHITE).bar([0, -2.6, 0], [0, 0, 0], 0.12, DARK); },
};
const SEEN = { loco: 7000, coach: 7000, box: 6000, tank: 6000, tram: 2600, car: 4500, gondola: 2600 };

function paint(night, painted = true) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6, metalness: 0.05, envMapIntensity: 0.6 });
  material.onBeforeCompile = (sh, renderer) => { THREE.Material.prototype.onBeforeCompile.call(material, sh, renderer); sh.uniforms.uFlood = night;       // (the haze: js/world/sky.js)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float lit; varying float vLit;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vLit = lit;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLit; uniform float uFlood;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(1., .82, .55) * vLit * uFlood;'); lieSnow(sh, 0.6, 0.85, 0.8); };
  material.customProgramCacheKey = () => `alps-rails-${painted}`; return material;
}
const solid = (m) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(m.at, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(m.color, 3)); g.setAttribute('lit', new THREE.Float32BufferAttribute(m.lit, 1)); g.computeVertexNormals(); return g; };

/** The tracks: a bed of stones with two rails, for each direction, the banks they lie on and the viaduct's walls. `routes`: [route, metres from the middle to each track, half a bed]. */
function tracks(routes) {
  const at = [], across = [], index = [], walls = new Mason();
  for (const [r, TRACK, half] of routes) for (const side of [1, -1]) {
    let last = -1; for (let s = 0; s <= r.length; s += 20) {
      if (r.hidden(s)) { last = -1; continue; } const [x, y, z] = r.at(s), [a, , b] = r.at(Math.max(0, s - 8)), [c, , d] = r.at(Math.min(r.length, s + 8)), l = Math.hypot(c - a, d - b) || 1, nx = -(d - b) / l, nz = (c - a) / l, v = at.length / 3;
      const put = (o, h, w) => { at.push(x + nx * o, h, z + nz * o); across.push(w, s); }, inner = side * (TRACK - half), outer = side * (TRACK + half), on = r.raised.some(([p, q]) => s > p && s < q); put(inner, y - 0.06, -half); put(outer, y - 0.06, half);
      // (the bank: from the outer edge down to the land)
      const drop = Math.max(0.2, Math.min(14, y - alpsHeight(x + nx * outer, z + nz * outer))), foot = outer + side * drop * 1.3; put(foot, on ? y - 0.3 : Math.min(y - 0.3, alpsHeight(x + nx * foot, z + nz * foot) - 0.4), 9);
      if (last >= 0) index.push(last, last + 1, v, last + 1, v + 1, v, last + 1, last + 2, v + 1, last + 2, v + 2, v + 1); last = v;
    }
    // (a portal at either end of a tunnel)
    if (side > 0) for (const span of r.tunnels) for (const [s, d] of [[span[0], -1], [span[1], 1]]) { if (s < 20 || s > r.length - 20) continue; const p = r.at(s - 3), q = r.at(s + 3), mid = r.at(s), turn = Math.atan2(-(q[2] - p[2]), q[0] - p[0]), wide = 2 * (TRACK + half) + 0.6; walls.place(mid[0], mid[1] - 3, mid[2], turn).box(-d * 2, 0, 0, 5, 11.4, wide + 4, [150, 142, 128], [128, 122, 112]).box(d * 0.55, 2.7, 0, 0.2, 6.4, wide - 0.6, [18, 18, 20]); }
    if (side > 0) for (const [a, b] of r.raised) for (let s = a + 40; s < b - 40; s += 20) { const p = r.at(s), q = r.at(s + 20.5), h = (o) => o[1] - 0.12 - alpsHeight(o[0], o[2]); if (h(p) < 1.2) continue; const l = Math.hypot(q[0] - p[0], q[2] - p[2]), turn = Math.atan2(-(q[2] - p[2]), q[0] - p[0]); walls.place((p[0] + q[0]) / 2, p[1] - 0.12 - h(p) - 1, (p[2] + q[2]) / 2, turn).box(0, 0, 0, l, h(p) + 1, 9.6, [168, 158, 142], [120, 114, 106]); for (const z of [4.85, -4.85]) walls.box(0, 1, z, l * 0.5, Math.max(0.5, h(p) - 1.3), 0.1, [70, 66, 62]); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('across', new THREE.Float32BufferAttribute(across, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(at.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(index);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide, envMapIntensity: 0.6 });
  material.onBeforeCompile = (sh, renderer) => { THREE.Material.prototype.onBeforeCompile.call(material, sh, renderer);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 across; varying vec2 vAcross;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vAcross = across;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vAcross;').replace('#include <color_fragment>', `float w = max(fwidth(vAcross.x), .004), rail = smoothstep(.055 + w, .035, abs(abs(vAcross.x) - .75)) * min(1., .09 / w), tie = step(.45, fract(vAcross.y / .62)) * step(abs(vAcross.x), 1.3) * (1. - smoothstep(.1, .5, w)); diffuseColor.rgb = mix(mix(${BALLAST} * (1. - .35 * tie), vec3(.34, .33, .32), rail), vec3(.062, .080, .036), smoothstep(2.6, 4., vAcross.x));`); lieSnow(sh, 0.5, 0.8, 0.45); };
  material.customProgramCacheKey = () => 'alps-tracks'; const bed = new THREE.Mesh(g, material); bed.name = 'Tracks'; return { bed, walls };
}

export async function addRails(world) {
  const response = await fetch(new URL('../../assets/alps/rails.json', import.meta.url)); if (!response.ok) throw new Error(`rails.json: HTTP ${response.status}`);
  const data = await response.json(), deck = (x, z) => world.alps.deckAt?.(x, z) ?? null, group = new THREE.Group(), night = world.alps.landmarks?.night || { value: 0 }, material = paint(night), statics = new Mason(); group.name = 'Rails and ropes';
  const lines = data.trains.map((t) => route(t, deck)), trams = data.trams.map((t) => route(t, deck, 0.065)), funicular = route(data.funicular, deck, 0.5), ropes = data.ropes.map((r) => { const sum = [0]; for (let i = 1; i < r.at.length; i++) sum.push(sum[i - 1] + Math.hypot(r.at[i][0] - r.at[i - 1][0], r.at[i][2] - r.at[i - 1][2])); return { ...r, sum, length: sum[sum.length - 1] }; });
  /** On a rope: it hangs between its pylons. */
  const onRope = (r, s) => { let i = 0; while (i + 2 < r.sum.length && r.sum[i + 1] < s) i++; const a = r.at[i], b = r.at[i + 1], L = r.sum[i + 1] - r.sum[i], t = Math.max(0, Math.min(1, (s - r.sum[i]) / L)); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * 0.02 * L * t * (1 - t), a[2] + (b[2] - a[2]) * t]; };
  // the vehicles that stand
  const still = []; for (const [k, row] of data.sidings.entries()) { const r = route(row, deck); for (let i = 0; i < row.n; i++) { const s = row.start + i * 17 + 8.5, p = r.at(s - 5.4), q = r.at(s + 5.4), pick = (k * 5 + (i >> 1) * 3) % 11, coach = k % 5 === 4; if (coach && i % 3) { if (i % 3 === 1) still.push(['coach', r.at(s + 8.5 - 9), r.at(s + 8.5 + 9), COACHES[(k >> 1) % 2][0]]); } else if (!coach) still.push([pick < 3 ? 'tank' : 'box', p, q, MIXED[(k * 3 + (i >> 2)) % MIXED.length]]); } }
  const most = { loco: 0, coach: 0, box: 0, tank: 0, tram: TRAMS.reduce((n, l) => n + l[1] * 5, 0) + 2, car: 4, gondola: 0 }; for (const t of TRAINS) for (const c of t.cars) most[c[0]]++; for (const v of still) most[v[0]]++;
  const APART = 115; for (const r of ropes) if (r.kind === 'gondola') most.gondola += Math.floor(2 * r.length / APART);
  const meshes = {}; for (const kind in MODELS) { const m = new Mason(); MODELS[kind](m); const mesh = meshes[kind] = new THREE.InstancedMesh(solid(m), material, Math.max(1, most[kind])); mesh.name = `Rails ${kind}`; mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.setColorAt(0, new THREE.Color(1, 1, 1)); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage); mesh.count = 0; mesh.visible = false; group.add(mesh); }
  // tracks, viaduct, pylons and stations
  const { bed, walls } = tracks([...lines.map((r) => [r, TRACK, 2.1]), ...trams.slice(2).map((r) => [r, 1.7, 1.5])]); group.add(bed);        // (in the city the trams run in the street) for (const r of ropes) r.at.forEach(([x, y, z, h], i) => { const q = r.at[Math.max(0, i - 1)], n = r.at[Math.min(r.at.length - 1, i + 1)], turn = Math.atan2(-(n[2] - q[2]), n[0] - q[0]), foot = y - h, end = i === 0 || i === r.at.length - 1; if (end) statics.place(x, foot - 2, z, turn).box(0, 0, 0, 16, h + 6.5, 11, [188, 184, 176], [108, 104, 100]); else statics.place(x, foot - 2, z, turn).lathe(0, 0, [[r.kind === 'car' ? 1.5 : 0.7, 0], [r.kind === 'car' ? 0.8 : 0.45, h + 2]], 6, [150, 156, 160]).box(0, h + 1.6, 0, 1.2, 0.6, r.kind === 'car' ? 9 : 6, DARK); });
  for (const m of [walls, statics]) { const mesh = new THREE.Mesh(solid(m), material); mesh.name = m === walls ? 'Viaduct' : 'Pylons'; group.add(mesh); }
  // (white instances only: a plain mesh has no instance colour)
  const rope = []; for (const r of ropes) for (const side of [-1, 1]) { const o = (r.kind === 'car' ? 4 : 2.6) * side, N = Math.ceil(r.length / 40); let last = null; for (let i = 0; i <= N; i++) { const s = i / N * r.length, p = onRope(r, s), q = onRope(r, Math.min(r.length, s + 2)), l = onRope(r, Math.max(0, s - 2)), d = Math.hypot(q[0] - l[0], q[2] - l[2]) || 1, at = [p[0] - (q[2] - l[2]) / d * o, p[1], p[2] + (q[0] - l[0]) / d * o]; if (last) rope.push(...last, ...at); last = at; } }
  const wire = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(rope, 3)), new THREE.LineBasicMaterial({ color: 0x5a6066, transparent: true, opacity: 0.55 })); wire.name = 'Ropes'; group.add(wire); world.scene.add(group);

  const m4 = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color(), used = {}; let where = null;
  /** A vehicle between two points of its track, if it is near enough. */
  const put = (kind, a, b, color, level = false) => {
    const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2, z = (a[2] + b[2]) / 2; if (Math.abs(x - where.x) > SEEN[kind] || Math.abs(z - where.z) > SEEN[kind]) return; const mesh = meshes[kind], i = used[kind]; if (i >= mesh.instanceMatrix.count) return; used[kind]++;
    X.set(b[0] - a[0], level ? 0 : b[1] - a[1], b[2] - a[2]).normalize(); Z.crossVectors(X, up).normalize(); Y.crossVectors(Z, X); m4.makeBasis(X, Y, Z).setPosition(x, y, z); mesh.setMatrixAt(i, m4); mesh.setColorAt(i, tint.setRGB(...color.map((q) => q / 255), THREE.SRGBColorSpace));
  };
  const beside = (r, s, off) => { const p = r.at(s), a = r.at(s - 4), b = r.at(s + 4), l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1; return [p[0] - (b[2] - a[2]) / l * off, p[1], p[2] + (b[0] - a[0]) / l * off]; };
  const far = (b, eye, reach) => b[0] - eye.x > reach || eye.x - b[1] > reach || b[2] - eye.z > reach || eye.z - b[3] > reach, PALE = [255, 255, 255];
  const api = world.alps.rails = { group, data, lines, trams, funicular, ropes, meshes, still: still.length, shown: 0, update(time, eye) {
    where = eye; for (const k in meshes) used[k] = 0;
    for (const v of still) put(v[0], v[1], v[2], v[3]);
    for (const t of TRAINS) { const r = lines[t.line]; if (far(r.bounds, eye, 7000)) continue; let front = trainAt(t, time); for (const [kind, l, color] of t.cars) { const s = front - l / 2; front -= l; if (s < 12 || s > r.length - 12) continue; const m = t.dir > 0 ? s : r.length - s; if (r.hidden(m)) continue; const w = l * 0.34 * t.dir; put(kind, beside(r, m - w, TRACK * t.dir), beside(r, m + w, TRACK * t.dir), color); } }
    for (const { line, s, dir } of tramsAt(trams.map((r) => r.length), time)) { const r = trams[line]; if (far(r.bounds, eye, 2600)) continue; for (let i = 0; i < 5; i++) { const m = s - dir * (i - 2) * TRAM_PART; if (m < 3 || m > r.length - 3 || r.hidden(m)) continue; put('tram', beside(r, m - 2 * dir, 1.7 * dir), beside(r, m + 2 * dir, 1.7 * dir), PALE); } }
    for (const i of [0, 1]) { const [s, dir] = shuttle(funicular.length - 30, 900, 90, time + i * 450); if (!funicular.hidden(s + 15)) for (const o of [-3, 3]) put('tram', funicular.at(s + 15 + o - 2), funicular.at(s + 15 + o + 2), [214, 226, 232]); }
    for (const r of ropes) {
      if (r.kind === 'car') for (const side of [-1, 1]) { const [s] = shuttle(r.length - 24, 2 * (r.length / 9 + 70), 70, time + (side > 0 ? r.length / 9 + 70 : 0)), a = onRope(r, s + 10), b = onRope(r, s + 14), l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, ox = -(b[2] - a[2]) / l * 4 * side, oz = (b[0] - a[0]) / l * 4 * side; put('car', [a[0] + ox, a[1], a[2] + oz], [b[0] + ox, b[1], b[2] + oz], side > 0 ? [206, 40, 40] : PALE, true); }
      else if (Math.abs(r.at[0][0] - eye.x) < 5200 && Math.abs(r.at[0][2] - eye.z) < 5200) for (let k = 0, n = Math.floor(2 * r.length / APART); k < n; k++) { const m = (k * 2 * r.length / n + time * 5) % (2 * r.length), side = m < r.length ? 1 : -1, s = side > 0 ? m : 2 * r.length - m, a = onRope(r, Math.max(0, s - 1)), b = onRope(r, Math.min(r.length, s + 1)), l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, ox = -(b[2] - a[2]) / l * 2.6 * side, oz = (b[0] - a[0]) / l * 2.6 * side; put('gondola', [a[0] + ox, a[1], a[2] + oz], [b[0] + ox, b[1], b[2] + oz], PALE, true); }
    }
    api.shown = 0; for (const k in meshes) { const m = meshes[k]; m.count = used[k]; m.visible = used[k] > 0; api.shown += used[k]; if (m.visible) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; } }
  } };
  return api;
}
