// What stands and drives on the apron: jet bridges, the equipment around the parked aircraft, crew, markings,
// light masts, and vehicles on the service road. All of plain painted shapes in one material (vertex colours),
// merged: a mesh for each stand and one for each kind of vehicle.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from '../physics/atmosphere.js';
import { floodlit, MASTS, MAST_Z, MAST_HEIGHT } from './floodlight.js';

export const STANDS = [-320, -160, 0, 160, 320];
/** The service road in front of the terminal: its middle, half its length and the lanes' distance from the middle (m). */
export const ROAD = { z: 413.4, half: 470, lane: 2.1 };
/** The jet bridge's cab at the forward door of an aircraft on the stand: on its left, seen from its nose (m). */
export const BRIDGE = { cabX: 4.3, cabZ: 395.4, floor: 2.75, back: 2 };

const C = { white: 0xe4e6e2, cream: 0xd6d3c5, grey: 0x8c9496, steel: 0xa9b0b1, dark: 0x23282b, tyre: 0x17191a, glass: 0x1d2a31, yellow: 0xe0a91c, orange: 0xe2591b, red: 0xb3261c, blue: 0x24507c, lime: 0xb9d21e, navy: 0x232c3b, skin: 0xb98a68, silver: 0xb9bfc0, rubber: 0x2c3133, floor: 0x4d5355 };
const UP = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);

/** Painted shapes put together into one geometry. Lengths in metres; vehicles face -z. */
export class Kit {
  constructor() { this.parts = []; this.frame = new THREE.Matrix4(); }
  put(geometry, color, matrix) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry; g.applyMatrix4(matrix).applyMatrix4(this.frame); g.deleteAttribute('uv');
    const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); this.parts.push(g); return this;
  }
  box(color, x, y, z, w, h, d, turn = {}) { return this.put(new THREE.BoxGeometry(w, h, d), color, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(turn.x || 0, turn.y || 0, turn.z || 0, 'YXZ')), one)); }
  /** @param along 'x', 'y' or 'z' */
  cyl(color, x, y, z, r, length, along = 'y', top = r, sides = 12) { const g = new THREE.CylinderGeometry(top, r, length, sides); if (along === 'x') g.rotateZ(Math.PI / 2); if (along === 'z') g.rotateX(Math.PI / 2); return this.put(g, color, new THREE.Matrix4().makeTranslation(x, y, z)); }
  wheels(half, zs, r = 0.36, w = 0.26) { for (const z of zs) for (const s of [-1, 1]) { this.cyl(C.tyre, s * half, r, z, r, w, 'x', r, 12); this.cyl(C.steel, s * half, r, z, r * 0.5, w + 0.03, 'x', r * 0.5, 8); } return this; }
  /** Put what `draw` adds at a place, turned (rad, about the vertical). */
  at(x, y, z, turn, draw) { const was = this.frame.clone(); this.frame.multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, turn), one)); draw(this); this.frame.copy(was); return this; }
  build() { const g = mergeGeometries(this.parts); this.parts.forEach((p) => p.dispose()); this.parts = []; g.computeBoundingSphere(); return g; }
}

// ---------------------------------------------------------------- vehicles and equipment
export const tractor = (k, paint = C.white) => k.box(paint, 0, 0.62, 0.1, 1.45, 0.5, 2.9).box(paint, 0, 0.98, -0.95, 1.3, 0.34, 0.95).box(C.dark, 0, 0.34, 0, 1.2, 0.2, 2.6).box(C.rubber, 0, 0.98, 0.35, 1.1, 0.2, 0.55).box(C.rubber, 0, 1.3, 0.62, 1.1, 0.55, 0.12)
  .box(C.dark, 0, 1.3, -0.4, 0.4, 0.05, 0.4, { x: 0.9 }).box(C.yellow, 0, 0.55, -1.4, 1.46, 0.16, 0.06).box(C.yellow, 0, 0.55, 1.58, 1.46, 0.16, 0.06).box(paint, 0, 2.02, 0.15, 1.42, 0.07, 1.9)
  .box(C.dark, -0.62, 1.5, -0.72, 0.06, 1, 0.06).box(C.dark, 0.62, 1.5, -0.72, 0.06, 1, 0.06).box(C.dark, -0.62, 1.5, 1.02, 0.06, 1, 0.06).box(C.dark, 0.62, 1.5, 1.02, 0.06, 1, 0.06).cyl(C.orange, 0, 2.14, 0.4, 0.09, 0.16).wheels(0.66, [-0.95, 1.1]);
export const cart = (k, tint = C.blue, load = 0) => {
  k.box(C.steel, 0, 0.56, 0, 1.5, 0.12, 2.7).box(C.dark, 0, 0.4, 0, 0.9, 0.16, 2.3).box(C.dark, 0, 0.5, -1.75, 0.08, 0.08, 0.9).box(tint, 0, 1.98, 0, 1.54, 0.08, 2.74).box(tint, 0, 1.28, 1.32, 1.5, 1.32, 0.05).box(tint, 0, 1.28, -1.32, 1.5, 1.32, 0.05).wheels(0.62, [-0.9, 0.9], 0.24, 0.18);
  const bags = [0x26292e, 0x4a1f1f, 0x1f3344, 0x3a3833, 0x584c36, 0x17191b]; for (let i = 0; i < 8; i++) k.box(bags[(i * 3 + load) % 6], (i % 2 ? 0.36 : -0.36) + ((i * 7 + load) % 3 - 1) * 0.04, 0.8 + (i > 3 ? 0.42 : 0), -0.95 + (i % 4) * 0.62, 0.6, 0.38, 0.5, { y: ((i + load) % 5 - 2) * 0.06 });
  return k;
};
export const beltLoader = (k) => k.box(C.white, 0, 0.62, 0.4, 1.7, 0.42, 5.2).box(C.dark, 0, 0.36, 0.4, 1.3, 0.2, 4.8).box(C.white, -0.6, 1.1, 2.2, 0.55, 0.6, 1.2).box(C.rubber, -0.6, 1.5, 2.3, 0.5, 0.35, 0.5).box(C.rubber, 0.3, 1.72, -0.5, 0.78, 0.1, 7.6, { x: 0.27 })
  .box(C.yellow, -0.12, 1.8, -0.5, 0.06, 0.2, 7.6, { x: 0.27 }).box(C.yellow, 0.72, 1.8, -0.5, 0.06, 0.2, 7.6, { x: 0.27 }).box(C.steel, 0.3, 1.15, -1.4, 0.5, 0.12, 1.6, { x: -0.7 }).wheels(0.78, [-1.3, 2.1], 0.36);
const cabIn = (k, paint, z = -2.6, w = 2.3) => k.box(paint, 0, 1.25, z, w, 1.05, 1.9).box(C.glass, 0, 2.05, z + 0.1, w - 0.1, 0.72, 1.55).box(paint, 0, 2.46, z + 0.15, w - 0.05, 0.1, 1.6).box(C.dark, 0, 0.72, z - 0.98, w, 0.3, 0.12).box(0xf3ead0, -w * 0.36, 1.05, z - 0.96, 0.3, 0.2, 0.05).box(0xf3ead0, w * 0.36, 1.05, z - 0.96, 0.3, 0.2, 0.05).box(C.dark, -w / 2 - 0.12, 1.95, z - 0.75, 0.16, 0.34, 0.1).box(C.dark, w / 2 + 0.12, 1.95, z - 0.75, 0.16, 0.34, 0.1);
export const catering = (k, up = 0) => {
  cabIn(k, C.white).box(C.dark, 0, 0.75, 0.9, 1.5, 0.26, 7).wheels(1, [-2.5, 2.7], 0.46, 0.32);
  const y = 1.15 + up; k.box(C.cream, 0, y + 1.15, 1, 2.45, 2.3, 5.4).box(C.blue, 0, y + 1.6, 1, 2.48, 0.5, 5.42).box(C.steel, 0, y, 1, 2.45, 0.12, 5.5).box(C.steel, 0, y + 0.02, -2.35, 1.9, 0.08, 1.4).box(C.yellow, -0.93, y + 0.6, -2.35, 0.05, 1.1, 1.4).box(C.yellow, 0.93, y + 0.6, -2.35, 0.05, 1.1, 1.4);
  if (up > 0.3) for (const s of [-0.85, 0.85]) for (const a of [1, -1]) k.box(C.steel, s, 0.95 + up / 2, 1, 0.12, Math.hypot(3.4, up), 0.16, { x: a * Math.atan2(3.4, up) });
  return k;
};
export const fuelTruck = (k) => cabIn(k, C.white).box(C.dark, 0, 0.75, 0.8, 1.4, 0.26, 7.2).cyl(C.silver, 0, 1.85, 1.35, 1.05, 5.3, 'z', 1.05, 18).box(C.red, 0, 1.85, 1.35, 2.14, 0.14, 5.32).box(C.steel, 0, 2.95, 1.3, 0.7, 0.06, 4.4).box(C.grey, 0, 1.4, 4.3, 2, 1.2, 0.5).wheels(1, [-2.5, 2.2, 3.4], 0.46, 0.32);
export const powerCart = (k) => k.box(C.yellow, 0, 0.98, 0, 1.5, 1.05, 2.5).box(C.dark, 0, 1.1, 1.27, 1.1, 0.6, 0.04).box(C.dark, 0.77, 1.05, 0.2, 0.03, 0.5, 1.4).box(C.dark, 0, 0.42, 0, 1.2, 0.12, 2.2).box(C.steel, 0, 0.48, -1.75, 0.08, 0.08, 1.1).wheels(0.66, [-0.75, 0.75], 0.27, 0.2);
export const van = (k, paint = C.white) => k.box(paint, 0, 0.95, 0.2, 1.9, 0.75, 4.7).box(paint, 0, 1.72, 0.55, 1.82, 0.85, 3.7).box(C.glass, 0, 1.68, -1.32, 1.7, 0.62, 0.2, { x: -0.5 }).box(C.glass, 0, 1.75, 0.3, 1.86, 0.46, 2.4).box(C.dark, 0, 0.5, 0.2, 1.8, 0.22, 4.6).box(0xf3ead0, -0.66, 0.95, -2.16, 0.32, 0.2, 0.04).box(0xf3ead0, 0.66, 0.95, -2.16, 0.32, 0.2, 0.04).box(C.red, 0, 0.95, 2.56, 1.7, 0.16, 0.03).cyl(C.orange, 0, 2.24, 0, 0.1, 0.16).wheels(0.84, [-1.35, 1.6], 0.35, 0.24);
export const pickup = (k) => { k.box(C.yellow, 0, 0.92, 0, 1.9, 0.62, 5).box(C.yellow, 0, 1.55, -0.3, 1.75, 0.7, 1.7).box(C.glass, 0, 1.58, -0.3, 1.79, 0.42, 1.5).box(C.dark, 0, 1.24, 1.55, 1.6, 0.06, 1.7).box(C.dark, 0, 0.5, 0, 1.8, 0.2, 4.9).wheels(0.85, [-1.55, 1.55], 0.38, 0.26).cyl(C.orange, 0, 2, -0.3, 0.1, 0.18); for (let i = 0; i < 8; i++) k.box(i % 2 ? C.dark : C.yellow, -0.6 + (i % 4) * 0.4, 1.75 + (i > 3 ? 0.36 : 0), 2.3, 0.4, 0.36, 0.05); return k; };
export const stairs = (k) => { k.box(C.white, 0, 0.6, 0, 1.9, 0.5, 5.4).wheels(0.85, [-1.8, 1.8], 0.34); for (let i = 0; i < 11; i++) k.box(C.grey, 0, 0.95 + i * 0.19, 2.4 - i * 0.42, 1.5, 0.06, 0.42); for (const s of [-0.8, 0.8]) k.box(C.white, s, 2.35, 0.3, 0.06, 0.08, 5.2, { x: 0.425 }).box(C.white, s, 1.75, 0.3, 0.05, 0.7, 5.2, { x: 0.425 }); return k.box(C.grey, 0, 2.95, -2.7, 1.7, 0.08, 1.2); };
export const container = (k) => k.box(C.steel, 0, 0.5, 0, 1.7, 0.1, 3).wheels(0.7, [-1, 1], 0.2, 0.16).box(C.silver, 0, 1.35, 0, 1.5, 1.55, 1.9).box(C.silver, 0, 1.62, 0, 1.52, 1, 2.3).box(C.blue, 0.77, 1.5, 0, 0.02, 0.4, 1.1).box(C.dark, 0, 1.35, 0.96, 1.2, 1.3, 0.02);
export const cone = (k) => k.box(C.dark, 0, 0.02, 0, 0.36, 0.04, 0.36).cyl(C.orange, 0, 0.32, 0, 0.13, 0.56, 'y', 0.025, 8).cyl(C.white, 0, 0.36, 0, 0.1, 0.13, 'y', 0.07, 8);
export const chock = (k) => k.box(C.yellow, 0, 0.09, 0, 0.7, 0.18, 0.2);
/** Someone at work, 1.78 m, facing -z. @param step the legs apart, as when walking @param arms how far they are raised (rad) */
export const person = (k, vest = C.lime, step = 0.12, arms = 0.15) => {
  for (const s of [-1, 1]) k.box(C.navy, s * 0.1, 0.44, s * step * 0.5, 0.15, 0.88, 0.17, { x: -s * step * 0.7 }).box(C.dark, s * 0.1, 0.05, s * step - 0.05, 0.12, 0.1, 0.28).box(vest, s * 0.27, 1.2 + Math.max(0, arms - 0.6) * 0.18, -Math.sin(arms) * 0.24, 0.11, 0.56, 0.13, { x: arms - s * step * 0.6 }).box(C.dark, s * 0.27, 1.2 - Math.cos(arms) * 0.3 + Math.max(0, arms - 0.6) * 0.18, -Math.sin(arms) * 0.52, 0.09, 0.1, 0.1);
  return k.box(vest, 0, 1.18, 0, 0.42, 0.6, 0.25).box(C.silver, 0, 1.06, 0, 0.43, 0.06, 0.26).box(C.silver, 0, 1.28, 0, 0.43, 0.06, 0.26).cyl(C.skin, 0, 1.6, 0, 0.1, 0.22, 'y', 0.1, 10).cyl(0xd8dadb, 0, 1.72, 0, 0.125, 0.12, 'y', 0.09, 10).box(C.orange, -0.13, 1.6, 0, 0.05, 0.1, 0.1).box(C.orange, 0.13, 1.6, 0, 0.05, 0.1, 0.1);
};

// ---------------------------------------------------------------- the jet bridge
/** The part that stays: walkway from the terminal, round house, tunnel in two telescoping sections, its drive. x from the stand's middle. */
export function bridgeTunnel(k) {
  const a = [14.6, 420.5, 4.35], b = [BRIDGE.cabX + 2.9, BRIDGE.cabZ + 1.3, BRIDGE.floor], dx = b[0] - a[0], dz = b[1] - a[1], long = Math.hypot(dx, dz), turn = Math.atan2(-dx, -dz), fall = Math.atan2(a[2] - b[2], long);
  k.box(C.cream, a[0], 5.8, 425, 3.2, 2.9, 7).box(C.glass, a[0] - 1.62, 6, 425, 0.04, 1.2, 6).box(C.glass, a[0] + 1.62, 6, 425, 0.04, 1.2, 6);
  k.cyl(C.white, a[0], 5.75, a[1], 2.15, 3, 'y', 2.15, 20).cyl(C.grey, a[0], 7.32, a[1], 2.3, 0.16, 'y', 2.3, 20).cyl(C.steel, a[0], 2.16, a[1], 0.62, 4.3, 'y', 0.5, 14).box(C.grey, a[0], 0.2, a[1], 2.6, 0.4, 2.6);
  k.at(a[0], a[2], a[1], turn, (k) => {
    const section = (from, to, w, h, paint) => {
      const l = to - from, m = -(from + to) / 2, y = -Math.tan(fall) * (from + to) / 2, t = { x: -fall };
      k.box(paint, 0, y + h / 2, m, w, h, l, t).box(C.grey, 0, y + h + 0.05, m, w + 0.12, 0.12, l + 0.1, t).box(C.floor, 0, y - 0.08, m, w + 0.08, 0.2, l, t);
      // ribs, and a band of windows
      for (const s of [-1, 1]) { k.box(C.glass, s * (w / 2 + 0.012), y + h * 0.6, m, 0.03, 0.95, l - 0.9, t); for (let d = from + 0.35; d < to; d += 1.3) k.box(C.steel, s * (w / 2 + 0.035), -Math.tan(fall) * d + h / 2, -d, 0.07, h, 0.09); }
      for (const d of [from, to]) k.box(C.steel, 0, -Math.tan(fall) * d + h / 2, -d, w + 0.2, h + 0.2, 0.14);
    };
    section(1.9, long * 0.56, 3.0, 2.75, C.white); section(long * 0.5, long, 2.6, 2.45, C.cream);
    // the drive: two columns, a beam, a pair of wheels, warning stripes
    const d = -long * 0.8, y = -Math.tan(fall) * long * 0.8;
    for (const s of [-1, 1]) k.cyl(C.steel, s * 1.75, (y - a[2]) / 2 + 0.4, d, 0.2, a[2] + y + 0.6, 'y', 0.2, 10).cyl(C.tyre, s * 0.75, -a[2] + 0.5, d, 0.5, 0.42, 'x', 0.5, 16);
    k.box(C.grey, 0, y - 0.35, d, 4, 0.34, 0.5).box(C.yellow, 0, -a[2] + 1.05, d, 3.9, 0.3, 0.7).box(C.dark, 0, -a[2] + 0.55, d, 1.3, 0.3, 0.3);
    for (let i = 0; i < 6; i++) k.box(i % 2 ? C.dark : C.yellow, -1.6 + i * 0.64, -a[2] + 1.05, d - 0.36, 0.32, 0.31, 0.03);
  });
  // the crew's stairs down from the end of the tunnel, away from the aircraft
  const sx = b[0] + 2.2, sz = b[1] + 1.6; k.box(C.grey, sx - 0.4, BRIDGE.floor, sz, 1.5, 0.08, 1.2);
  for (let i = 0; i < 12; i++) k.box(C.grey, sx + 0.6 + i * 0.28, BRIDGE.floor - 0.12 - i * 0.215, sz, 0.3, 0.05, 0.9);
  for (const s of [-0.48, 0.48]) k.box(C.yellow, sx + 2.1, BRIDGE.floor / 2 + 0.75, sz + s, 4.3, 0.06, 0.05, { z: -0.655 });
  return k;
}
/** The cab with its folding canopy: on the player's stand it draws back for the pushback (js/world/taxi-guidance.js). */
export function bridgeCab(k) {
  const { cabX: x, cabZ: z, floor: f } = BRIDGE;
  k.box(C.floor, x + 0.2, f - 0.1, z, 4.6, 0.2, 3.7).box(C.white, x + 0.9, f + 1.35, z + 1.8, 3.2, 2.6, 0.1).box(C.white, x + 0.9, f + 1.35, z - 1.8, 3.2, 2.6, 0.1).box(C.white, x + 2.45, f + 1.35, z - 0.9, 0.1, 2.6, 1.8).box(C.grey, x + 0.6, f + 2.72, z, 4, 0.14, 3.9)
    .box(C.glass, x + 0.9, f + 1.6, z - 1.86, 2.4, 0.95, 0.04).box(C.glass, x + 0.9, f + 1.6, z + 1.86, 2.4, 0.95, 0.04).box(0xe9dcb4, x + 0.6, f + 2.6, z, 1.6, 0.05, 0.5);
  for (let i = 0; i < 4; i++) { const q = x - 0.85 - i * 0.42; for (const s of [-1, 1]) k.box(i % 2 ? C.rubber : C.dark, q, f + 1.3, z + s * (1.75 - i * 0.05), 0.4, 2.7 - i * 0.06, 0.14); k.box(i % 2 ? C.rubber : C.dark, q, f + 2.62 - i * 0.03, z, 0.4, 0.14, 3.6 - i * 0.1); }
  return k.box(C.yellow, x - 2.2, f + 0.02, z, 0.16, 0.14, 3.2);
}

// ---------------------------------------------------------------- the apron
/** Everything that stands: { near: around the aircraft parked there, clear: beside the stand, whoever uses it } for each stand, and what belongs to none. */
export function rampParts() {
  const rng = makeRng(7043), stands = STANDS.map((x, i) => {
    const near = new Kit(), clear = new Kit(), w = (n) => (rng() - 0.5) * n;
    // the aircraft's nose is at +z; its right, where it is loaded, at -x
    near.at(x - 6.6, 0, 367.4 + w(0.6), -Math.PI / 2 + 0.05, beltLoader).at(x - 11.4, 0, 371.2, -Math.PI / 2 + w(0.2), (k) => cart(k, C.blue, i)).at(x - 15.2, 0, 371.6, -Math.PI / 2 + w(0.2), (k) => cart(k, C.blue, i + 2)).at(x - 19, 0, 371.8, -Math.PI / 2, (k) => tractor(k, i % 2 ? C.white : C.blue));
    if (i % 2 === 0) near.at(x - 6.9, 0, 393.4, -Math.PI / 2, (k) => catering(k, 1.55)); else near.at(x - 21, 0, 386, -0.35, fuelTruck);
    near.at(x - 2.6, 0, 404, 0.4 + w(0.3), powerCart);
    for (const [cx, cz] of [[-18.6, 376], [18.6, 376], [-7.4, 387.5], [7.4, 387.5], [0, 402.6]]) near.at(x + cx, 0, cz, rng() * 6, cone);
    for (const [cx, cz] of [[-2.86, 377.2], [2.86, 377.2], [-2.86, 378.8], [2.86, 378.8], [0, 392.5], [0, 393.5]]) near.at(x + cx, 0, cz, 0, chock);
    near.at(x - 8.2, 0, 369.6, 1.2, (k) => person(k, C.lime, 0.05, 0.9)).at(x - 13.4, 0, 369.2, 2.8, (k) => person(k, C.orange, 0.14, 0.5)).at(x - 1.2, 0, 401.6, 0.4, (k) => person(k, C.lime, 0.04, 0.2)).at(x - 14.5 + w(2), 0, 383.5, 0.8, (k) => person(k, C.lime, 0.2, 0.2));
    // the parking places for equipment between the stands
    clear.at(x - 27, 0, 396.5, w(0.1), container).at(x - 27, 0, 400.4, w(0.1), container).at(x - 30.2, 0, 397.5, Math.PI + w(0.1), (k) => cart(k, C.grey, i + 1)).at(x - 30.2, 0, 401.6, Math.PI, (k) => cart(k, C.grey, i + 3)).at(x - 34, 0, 399, w(0.12), i % 2 ? stairs : beltLoader);
    if (i % 2) clear.at(x + 33, 0, 396, Math.PI, (k) => van(k, C.white)); else clear.at(x + 32, 0, 398, Math.PI, powerCart);
    clear.at(x - 28.6, 0, 393.4, 2.2, (k) => person(k, C.lime, 0.08, 0.3)).at(x - 29.5, 0, 394.1, -0.6, (k) => person(k, C.orange, 0.05, 0.7));
    clear.at(x, 0, 0, 0, bridgeTunnel);
    return { x, near: near.build(), clear: clear.build() };
  });
  const masts = new Kit();
  for (const x of MASTS) masts.cyl(C.steel, x, MAST_HEIGHT / 2, MAST_Z, 0.26, MAST_HEIGHT, 'y', 0.13, 10).box(C.grey, x, 0.35, MAST_Z, 1.3, 0.7, 1.3).box(C.steel, x, MAST_HEIGHT, MAST_Z, 4.4, 0.16, 0.16).at(x, MAST_HEIGHT - 0.1, MAST_Z - 0.2, 0, (k) => { for (let i = 0; i < 4; i++) k.box(C.dark, -1.8 + i * 1.2, 0, 0, 0.8, 0.5, 0.24, { x: 0.6 }).box(0xf6efdc, -1.8 + i * 1.2, -0.06, -0.12, 0.68, 0.38, 0.05, { x: 0.6 }); });
  const cab = new Kit(); bridgeCab(cab);
  return { stands, masts: masts.build(), cab: cab.build() };
}

/** White and red lines, the stands' numbers, and the service road's edges: thin boxes just above the slabs. */
function markings() {
  const k = new Kit(), white = 0xd9d8cf, red = 0xa8362a, line = (c, x, z, w, d) => k.box(c, x, 0.022, z, w, 0.012, d);
  for (const s of [-1, 1]) line(white, 0, ROAD.z + s * 4.4, ROAD.half * 2, 0.16);
  for (let x = -ROAD.half; x < ROAD.half; x += 7) line(white, x, ROAD.z, 3, 0.12);
  const seg = { 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd' };
  STANDS.forEach((x, i) => {
    // where the wings and the tail reach: equipment keeps outside
    for (const s of [-1, 1]) { line(red, x + s * 21, 383, 0.18, 44); for (let z = 364; z < 404; z += 4.2) line(white, x + s * 21.25, z, 0.14, 2.1); }
    line(red, x, 405, 42, 0.18);
    for (let d = -8; d <= 8; d += 1.25) line(white, x + 14.6 + d * 0.18, ROAD.z + d * 0.55, 1.7, 0.42);     // the way across to the bridge's stairs
    // the number, read on the way in (towards +z): 2.6 m high
    const at = { a: [0, 1.3, 1.5, 0.3], d: [0, -1.3, 1.5, 0.3], g: [0, 0, 1.5, 0.3], f: [0.6, 0.65, 0.3, 1.5], e: [0.6, -0.65, 0.3, 1.5], b: [-0.6, 0.65, 0.3, 1.5], c: [-0.6, -0.65, 0.3, 1.5] };
    for (const q of seg[i + 1]) { const [u, v, w, d] = at[q]; line(white, x + 5 + u, 352 + v, w, d); }
  });
  return k.build();
}

/** A place on the loop: east on the far side of the road, a half circle, back on the near one. → [x, z, heading of travel] */
export const roadLoop = (s) => {
  const L = ROAD.half * 2, r = ROAD.lane, bend = Math.PI * r, round = 2 * L + 2 * bend; s = ((s % round) + round) % round;
  if (s < L) return [-ROAD.half + s, ROAD.z + r, Math.PI / 2]; s -= L;
  if (s < bend) { const a = s / r; return [ROAD.half + Math.sin(a) * r, ROAD.z + Math.cos(a) * r, Math.PI / 2 - a]; } s -= bend;
  if (s < L) return [ROAD.half - s, ROAD.z - r, -Math.PI / 2]; s -= L;
  const a = s / r; return [-ROAD.half - Math.sin(a) * r, ROAD.z - Math.cos(a) * r, -Math.PI / 2 - a];
};

/** Put it all on the apron. `update(time, eye)` once a frame. */
export function addRamp(world) {
  const group = new THREE.Group(); group.name = 'Ramp'; world.scene.add(group);
  const paint = world.rampMaterial = floodlit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.06 }));
  const solid = (geometry, name, shade = true) => { const m = new THREE.Mesh(geometry, paint); m.name = name; m.castShadow = m.receiveShadow = shade; group.add(m); return m; };
  const { stands, masts, cab } = rampParts(), own = 3;
  const sets = stands.map((s, i) => ({ near: solid(s.near, `Stand ${i + 1}, around the aircraft`), clear: solid(s.clear, `Stand ${i + 1}, equipment and bridge`), cab: null, x: s.x }));
  solid(masts, 'Floodlight masts'); const lines = solid(markings(), 'Apron markings', false); lines.receiveShadow = true;
  // the cab of the player's stand moves by itself
  const jetBridge = new THREE.Group(); jetBridge.name = 'Stand 4 jet bridge';
  sets.forEach((s, i) => { const m = new THREE.Mesh(cab, paint); m.castShadow = m.receiveShadow = true; m.name = 'Jet bridge cab'; m.position.x = s.x; (i === own ? jetBridge : group).add(m); s.cab = m; });
  group.add(jetBridge); jetBridge.traverse((o) => { if (o.isMesh) o.castShadow = false; });     // (the airport's shadows are drawn once)

  // ---- what moves: along the service road and back, each kind in one draw
  const kinds = { tractor: (k) => tractor(k, C.white), cart: (k) => cart(k, C.blue, 1), van: (k) => van(k, C.white), truck: (k) => catering(k, 0), fuel: fuelTruck, pickup, walker: (k) => person(k, C.lime, 0.22, 0.15), walker2: (k) => person(k, C.orange, -0.22, 0.15) };
  const traffic = [], speed = 5.8;     // (all at one speed: nobody overtakes on it)
  const add = (kind, start, behind = 0) => traffic.push({ kind, start, speed, behind });
  for (const start of [60, 1010]) { add('tractor', start); for (let i = 1; i <= 3; i++) add('cart', start, 0.4 + i * 3.35); }
  add('van', 420); add('van', 1350); add('truck', 760); add('fuel', 1640); add('pickup', 250);
  const walkers = []; { const rng = makeRng(88); for (let i = 0; i < 12; i++) walkers.push({ kind: i % 3 ? 'walker' : 'walker2', x: (rng() - 0.5) * 760, reach: 14 + rng() * 40, z: i % 2 ? 419.6 + rng() * 1.6 : 407.2 + rng() * 1.2, phase: rng() * 6.28, pace: 1.15 + rng() * 0.35 }); }
  const meshes = {}; for (const kind of Object.keys(kinds)) { const k = new Kit(); kinds[kind](k); const n = traffic.filter((t) => t.kind === kind).length + walkers.filter((t) => t.kind === kind).length, m = new THREE.InstancedMesh(k.build(), paint, n); m.name = `Ramp ${kind}`; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(m); meshes[kind] = m; }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3();
  const set = (kind, i, x, y, z, heading) => meshes[kind].setMatrixAt(i, m4.compose(p.set(x, y, z), q.setFromAxisAngle(UP, -heading), one));
  const ramp = { group, jetBridge, sets, traffic, walkers, place: roadLoop, meshes, shown: true };
  ramp.update = (time, eye) => {
    // (nothing of it is a pixel high from three kilometres)
    const near = Math.hypot(Math.max(0, Math.abs(eye.x) - 480), eye.z - 400, eye.y) < 3000; group.visible = ramp.shown = near; if (!near) return;
    for (let i = 0; i < sets.length; i++) sets[i].near.visible = !world.standTaken(i);
    const n = {}, next = (k) => (n[k] = (n[k] ?? -1) + 1);
    for (const t of traffic) { const [x, z, h] = roadLoop(t.start + time * t.speed - t.behind); set(t.kind, next(t.kind), x, 0, z, h); }
    // back and forth, with a rest at each end
    for (const w of walkers) { const u = time * w.pace / w.reach + w.phase, tri = Math.abs(((u / Math.PI) % 2) - 1), e = Math.max(0, Math.min(1, tri * 1.3 - 0.15)), going = ((u / Math.PI) % 2) > 1; set(w.kind, next(w.kind), w.x + (e - 0.5) * 2 * w.reach, Math.abs(Math.sin(time * w.pace * 3.6 + w.phase)) * 0.03, w.z, going ? Math.PI / 2 : -Math.PI / 2); }
    for (const k in meshes) meshes[k].instanceMatrix.needsUpdate = true;
  };
  ramp.update(0, new THREE.Vector3(0, 3, 380)); world.ramp = ramp; return ramp;
}
