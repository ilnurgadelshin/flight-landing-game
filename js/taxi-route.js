// The taxi route of a departure from stand 4: from where the pushback leaves the aircraft, along
// the apron, up to the parallel taxiway, along it, up the last connector to the holding point and
// onto the runway: east and A5 for runway 27, west and A1 for 09. Shared by the rules (progress, the holding point), the drawn guidance
// (js/world/taxi-guidance.js), the demos and the tests, which drive it. The way back from a landing
// is built from the same pieces in js/taxi-in.js.
import { RUNWAY, onRunway } from './config.js';
import { TAXIWAY_CONNECTORS } from './airport-layout.js';

/** The connector by the threshold of the runway in use: its index, and where it is (x). */
export let TAXI_CONNECTOR_INDEX = 0, TAXI_CONNECTOR = 0;
onRunway(() => { TAXI_CONNECTOR_INDEX = RUNWAY.dir > 0 ? TAXIWAY_CONNECTORS.length - 1 : 0; TAXI_CONNECTOR = TAXIWAY_CONNECTORS[TAXI_CONNECTOR_INDEX]; });
export const TAXI = {
  radius: 40,                 // m, the turns
  holdZ: 76,                  // the holding point's marking across the connector (m south of the centreline)
  straightKt: 15, turnKt: 8,  // taxi speeds to hold
  runwayKt: 25,               // along the runway to an exit
};
const STAND_X = 160;   // stand 4: the pushback leaves the aircraft 52 m beside it, on the side away from the runway's end
/** `m` metres from the stand towards the end of the runway in use. */
export const towardsRunway = (m, from = STAND_X) => from + RUNWAY.dir * m;

/** The route as points about 2 m apart, each { x, z, s (m along), turn (true on a rounded corner) }. */
export function taxiRoute() {
  // corners (x east, z south): the turns are rounded to TAXI.radius
  const from = towardsRunway(-52), up = towardsRunway(140), end = TAXI_CONNECTOR;
  return routeThrough([[from, 295], [up, 295], [up, 135], [end, 135], [end, 0], [end - RUNWAY.dir * 120, 0]]);
}

/** A route through right-angled corners [x, z], each rounded to TAXI.radius; `lead` points { x, z, turn, tight } come before it. */
export function routeThrough(corners, lead = []) {
  const pts = lead.map((p) => ({ x: p.x, z: p.z, turn: !!p.turn, tight: !!p.tight })), R = TAXI.radius, push = (x, z, turn) => { const p = pts[pts.length - 1]; if (!p || Math.hypot(x - p.x, z - p.z) > 1e-6) pts.push({ x, z, turn }); };
  const line = (ax, az, bx, bz) => { const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 2)); for (let i = 0; i <= n; i++) push(ax + (bx - ax) * i / n, az + (bz - az) * i / n, false); };
  let from = corners[0];
  for (let i = 1; i < corners.length; i++) {
    const c = corners[i], next = corners[i + 1];
    const inL = Math.hypot(c[0] - from[0], c[1] - from[1]), ux = (c[0] - from[0]) / inL, uz = (c[1] - from[1]) / inL;
    if (!next) { line(from[0], from[1], c[0], c[1]); break; }
    const outL = Math.hypot(next[0] - c[0], next[1] - c[1]), vx = (next[0] - c[0]) / outL, vz = (next[1] - c[1]) / outL;
    const a = [c[0] - ux * R, c[1] - uz * R], b = [c[0] + vx * R, c[1] + vz * R];
    line(from[0], from[1], a[0], a[1]);
    // a quarter circle from a to b, its centre the corner of the square they make
    const ox = a[0] + vx * R, oz = a[1] + vz * R;
    for (let k = 1; k < 32; k++) { const t = k / 32 * Math.PI / 2; push(ox - vx * R * Math.cos(t) + ux * R * Math.sin(t), oz - vz * R * Math.cos(t) + uz * R * Math.sin(t), true); }
    from = b;
  }
  let s = 0; pts[0].s = 0;
  for (let i = 1; i < pts.length; i++) { s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z); pts[i].s = s; }
  return pts;
}

/** Where a position is on the route: { i (nearest point's index), s, off (m from the line), left (m to go) }. */
export function routeProgress(route, x, z, from = 0) {
  let best = from, d = Infinity;
  for (let i = Math.max(0, from - 5); i < Math.min(route.length, from + 60); i++) { const e = Math.hypot(route[i].x - x, route[i].z - z); if (e < d) { d = e; best = i; } }
  return { i: best, s: route[best].s, off: d, left: route[route.length - 1].s - route[best].s };
}

/** Past the holding point's marking, towards the runway. */
export function pastHoldingPoint(x, z) { return Math.abs(x - TAXI_CONNECTOR) < 20 && z < TAXI.holdZ && z > RUNWAY.width / 2; }

