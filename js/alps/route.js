// The ways through the Inn valley for runway 27, worked out on its real heights (test/alps-ways.test.mjs flies them): north
// and west of the airport are walls, but the valley to the Brenner opens in the south at the city, and that of the Inn runs
// on to the east. So a go-around turns left over the city at 1,000 ft, goes back north-east across the city and down the
// valley round its bend at 4,000 ft, and turns right on to the final 13 nm out; and the long approach comes up the valley from
// the north-east. x east, z south (m, over the airport), as in js/config.js. Pure data and geometry: no imports of the game's own.
const NM = 1852, DEG = Math.PI / 180;
export const AIRPORT = { name: 'Innsbruck', ident: 'INN' };
/**
 * The legs: the course over the ground, the height, the speed (kts; else SPEED: slower is a tighter turn), the way of the
 * turn, `to` the point it leads to, and `may` the headings a controller gives for it, by tens (each has its recording).
 * Heights are over the airport, as everywhere in this game; the real field lies 1,900 ft over the sea.
 */
export const LEGS = {
  climb: { course: 270, altFt: 4000, kts: 160 },
  crosswind: { course: 180, altFt: 4000, turn: 'left', kts: 160, may: [170, 190] },
  downwind: { course: 71, altFt: 4000, turn: 'left', kts: 160, to: [28000, -6300], may: [50, 90] },
  valley: { course: 71, altFt: 4000, to: [28000, -6300], may: [50, 90] },            // the same way: a heading put right half-way
  base: { course: 180, altFt: 4000, turn: 'right', may: [170, 190] },
  arrival: { course: 247, altFt: 4500, kts: 210, to: [34500, -9060], may: [240, 260] },
  join: { course: 229, altFt: 3500, turn: 'left', may: [220, 240] },
  intercept: { course: 240, altFt: 4000, turn: 'right', may: [230, 250] },
};
export const TURN_FT = 1000, SPEED = 170, BANK = 30;
/** Where each leg ends (m): the turn back east, half-way, the turn to the final, the bend at Jenbach. */
const SOUTH = 2500, HALF = 13000, EAST = 27200, BEND = 34500;
export const BEND_AT = { x: BEND, z: -9060 };
/** The long approach: over the Inn, 23 nm from the threshold by the way that is flown. */
export const ARRIVAL = { x: 41000, z: -11820, headingDeg: 247, altFt: 6000 };

/** The next leg, or null while this one goes on. `lead`: the radius of the turn (m). */
export function next(leg, st, lead, captureM) {
  const { x, z } = st, tight = (deg) => lead * Math.tan(deg / 2 * DEG);
  if (leg === 'climb' || leg === null) return st.alt > TURN_FT * 0.3048 ? 'crosswind' : null;
  // (not before the left turn has come round so far that 070 is on the left: on the right are the walls of the north)
  if (leg === 'crosswind') return z > SOUTH - tight(110) && Math.cos(st.heading - 145 * DEG) > Math.cos(75 * DEG) ? 'downwind' : null;
  if (leg === 'downwind') return x > HALF ? 'valley' : null;
  if (leg === 'valley') return x > EAST - tight(109) ? 'base' : null;
  if (leg === 'base') return -z < 700 + lead * 1.5 ? 'intercept' : null;
  if (leg === 'arrival') return x < BEND + tight(18) ? 'join' : null;
  return Math.abs(st.lateralOffset) < captureM + (leg === 'join' ? 250 : 0) && z < 900 ? 'established' : null;      // intercept, join
}
/** The course over the ground that a leg needs from where the aircraft is. */
export function courseOf(leg, st = null) {
  const l = LEGS[leg]; if (!l.to || !st) return l.course;
  const dx = l.to[0] - st.x, dz = l.to[1] - st.z; if (dx * Math.sin(l.course * DEG) - dz * Math.cos(l.course * DEG) < 1500) return l.course;       // (past it, or nearly)
  const c = (Math.atan2(dx, -dz) / DEG + 360) % 360; return Math.max(l.course - 22, Math.min(l.course + 14, c));
}
/** A heading that makes good a course in a wind (deg, kt), as a controller gives it: by tens. */
export function vector(leg, st, windDirDeg, windKts, tasKts = SPEED + 8) {
  const course = courseOf(leg, st), [lo, hi] = LEGS[leg].may || [course, course];
  const drift = Math.asin(Math.max(-0.5, Math.min(0.5, windKts * Math.sin((windDirDeg - course) * DEG) / tasKts))) / DEG;
  return Math.max(lo, Math.min(hi, Math.round((course + drift) / 10) * 10));
}
/** The ways as they are drawn: points { x, z } along the legs, the turns rounded. */
function drawn(points, R) {
  const out = [points[0]];
  for (let i = 1; i + 1 < points.length; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]], la = Math.hypot(b.x - a.x, b.z - a.z), lc = Math.hypot(c.x - b.x, c.z - b.z), u = { x: (b.x - a.x) / la, z: (b.z - a.z) / la }, v = { x: (c.x - b.x) / lc, z: (c.z - b.z) / lc };
    const turn = Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.z * v.z))), cut = Math.min(R * Math.tan(turn / 2), la * 0.49, lc * 0.49), p = { x: b.x - u.x * cut, z: b.z - u.z * cut }, q = { x: b.x + v.x * cut, z: b.z + v.z * cut };
    for (let k = 0; k <= 6; k++) { const t = k / 6, s = 1 - t; out.push({ x: s * s * p.x + 2 * s * t * b.x + t * t * q.x, z: s * s * p.z + 2 * s * t * b.z + t * t * q.z }); }
  }
  out.push(points[points.length - 1]); return out;
}
const TURN_X = -400, R = 0.86 * NM, NORTH = LEGS.valley.to[1], SLOPE = (SOUTH - NORTH) / (LEGS.valley.to[0] - TURN_X + R);
export const MISSED_TURN = { x: TURN_X, z: 0 };
export const missedPath = () => drawn([{ x: 1500, z: 0 }, { x: TURN_X, z: 0 }, { x: TURN_X - R, z: 0 }, { x: TURN_X - R, z: SOUTH }, { x: 8000, z: SOUTH - (8000 - TURN_X + R) * SLOPE }], R);
export const circuitPath = () => drawn([missedPath().pop(), { x: EAST, z: SOUTH - (EAST - TURN_X + R) * SLOPE }, { x: EAST, z: -1500 }, { x: EAST - 1500 / Math.tan(30 * DEG), z: 0 }, { x: EAST - 6000, z: 0 }], R);
export const arrivalPath = () => drawn([ARRIVAL, BEND_AT, { x: BEND + BEND_AT.z / Math.tan(41 * DEG), z: 0 }, { x: 19000, z: 0 }], R);
