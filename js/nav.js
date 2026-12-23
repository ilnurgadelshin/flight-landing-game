// Navigation data for Westhaven International (WHV) and the ILS of the runway in use — the one source that the
// navigation display, the approach chart, the debrief map and the autoland's missed approach read —
// and the ILS signals a receiver picks up wherever the aircraft is.
//
// World frame (js/config.js): +X east, +Z south, heading 0 = north (−Z). The threshold is at
// x = RUNWAY.thresholdX; the final approach to 27 comes from the east along z = 0, to 09 from the west.
// 09's procedures are 27's turned by 180°. ILS, FIXES and MISSED are the runway in use's.
// Everything here is pure (no DOM, no Three.js): test/nav.test.mjs runs it in Node.
import { RUNWAY, NM, FT, DEG, onRunway } from './config.js';
import { TERRAIN } from './physics/terrain.js';
import { ALPS } from './place.js';
import * as valley from './alps/route.js';

export const AIRPORT = { ...(ALPS ? valley.AIRPORT : { name: 'Westhaven International', ident: 'WHV' }), elevationFt: RUNWAY.elevation / FT };

/** The ILS: its ground stations and the coverage a receiver can rely on (ICAO Annex 10). */
export const ILS = {
  ident: '', freq: '', courseDeg: 0, gsDeg: RUNWAY.glideslopeDeg,
  tchFt: Math.round(RUNWAY.thresholdCrossingHeight / FT / 5) * 5,
  daFt: 200,                                   // CAT I decision altitude (the threshold is at sea level)
  locAntennaAlong: RUNWAY.length + 300,        // m past the threshold: beyond the far end
  gsAntennaAlong: RUNWAY.papiDistance,         // m past the threshold, beside the touchdown zone
  // the localizer: ±10° out to 25 nm, ±35° out to 17 nm; the glideslope: ±8° out to 10 nm
  loc: { narrowDeg: 10, narrowNm: 25, wideDeg: 35, wideNm: 17 },
  gs: { azDeg: 8, rangeNm: 10 },
};

/** Height of the glidepath above the threshold (ft) at a distance before it (nm). */
export function glidepathFt(distNm) {
  return Math.tan(ILS.gsDeg * DEG) * (distNm * NM + ILS.gsAntennaAlong) / FT;
}
/** Distance before the threshold (nm) where the glidepath is at a height (ft). */
export function glidepathDistNm(heightFt) {
  return (heightFt * FT / Math.tan(ILS.gsDeg * DEG) - ILS.gsAntennaAlong) / NM;
}

/** The approach's fixes on the extended centreline: distance before the threshold (nm) and altitude (ft). */
export const FIXES = ALPS ? [
  // up the valley of the Inn, not on the runway's line (distNm: along it; dme: as the instrument reads)
  { name: 'WOERG', role: 'IAF', distNm: 21.3, dme: 22.3, altFt: valley.ARRIVAL.altFt, at: valley.ARRIVAL },
  { name: 'JENBA', role: 'IF', distNm: 17.8, dme: 18.5, altFt: valley.LEGS.arrival.altFt, at: valley.BEND_AT },
  { name: 'FI27', role: 'FAP', distNm: Math.round(glidepathDistNm(3500) * 10) / 10, altFt: 3500 },
  { name: 'RW27', role: 'THR', distNm: 0, altFt: ILS.tchFt },
] : [
  { name: 'HAVEN', role: 'IAF', distNm: 26, altFt: 7000 },                  // where the full approach starts
  { name: 'WESTY', role: 'IF', distNm: 13, altFt: 3000 },
  { name: 'FI27', role: 'FAP', distNm: Math.round(glidepathDistNm(3000) * 10) / 10, altFt: 3000 },   // the glideslope meets 3000 ft
  { name: 'RW27', role: 'THR', distNm: 0, altFt: ILS.tchFt },
];
/** World position (x, z) of a point on the extended centreline, `distNm` before the threshold. */
export const onCentreline = (distNm) => ({ x: RUNWAY.thresholdX + RUNWAY.dir * distNm * NM, z: 0 });
/** Where a fix is. */
export const fixAt = (f) => f.at || onCentreline(f.distNm);
/** A point (x, z) given for runway 27, for the runway in use. */
const turned = (p) => ({ x: RUNWAY.dir * p.x, z: RUNWAY.dir * p.z || 0 });

/**
 * The missed approach and the radar vectors back to the ILS, as the autoland flies them: climb
 * straight ahead, turn left at 2000 ft, 3000 ft and 180 kt round a left-hand circuit 4 nm beside
 * the runway (south of 27, north of 09), base 13 nm out, and a 30° intercept that joins the localizer about 2 nm outside
 * the final approach fix.
 */
export const MISSED = {
  altFt: 3000, turnAltFt: 2000, speedKts: 180,
  headings: {},         // climb, crosswind, downwind, base, intercept
  downwindNm: 4,        // the downwind leg is flown once this far from the centreline
  baseNm: 13,           // the base leg this far before the threshold
  interceptNm: 1.5,     // the intercept heading this far from the centreline
  captureM: 700,        // then the approach, within this of the centreline
  text: '',
};

onRunway(() => {
  const { ident, dir, headingDeg } = RUNWAY, west = dir < 0, hdg = (h) => (west ? (h + 180) % 360 || 360 : h);
  Object.assign(ILS, west ? { ident: 'IWV', freq: '108.90' } : { ident: 'IWH', freq: '110.30' }, { courseDeg: headingDeg });
  if (ALPS) {                                      // the valley's own ways (js/alps/route.js); from 09 one only takes off
    ILS.ident = 'IIN'; ILS.gs.rangeNm = 15; FIXES[2].name = `FI${ident}`; FIXES[3].name = `RW${ident}`;
    Object.assign(MISSED, west ? { altFt: 3000, turnAltFt: 3000 } : { altFt: valley.LEGS.climb.altFt, turnAltFt: valley.TURN_FT }, { speedKts: valley.SPEED });
    for (const [leg, l] of Object.entries(valley.LEGS)) MISSED.headings[leg] = west ? headingDeg : l.course;
    MISSED.text = `Climb straight ahead. At ${valley.TURN_FT} turn LEFT over the city, climbing to ${valley.LEGS.climb.altFt}, and back east down the valley. Radar vectors, right turn on to another ILS 27. Mountains north and west: do not go on straight ahead.`;
    return;
  }
  (west ? ['BARLO', 'FIELD'] : ['HAVEN', 'WESTY']).concat(`FI${ident}`, `RW${ident}`).forEach((name, i) => { FIXES[i].name = name; });
  Object.assign(MISSED.headings, { climb: headingDeg, crosswind: hdg(180), downwind: hdg(90), base: hdg(360), intercept: hdg(300) });
  MISSED.text = `Climb straight ahead. At 2000 turn LEFT heading ${MISSED.headings.crosswind}, climbing to 3000. Radar vectors for a left-hand circuit and another ILS ${ident}.`;
});

/**
 * The missed approach as the chart and the ND draw it (world x, z): straight ahead to the turn at
 * 2000 ft (drawn 2.5 nm past the threshold, where a normal go-around reaches it), a left turn at
 * 180 kt and 25° of bank onto the crosswind heading, and on to the downwind.
 */
export const MISSED_TURN_NM = ALPS ? (1500 - valley.MISSED_TURN.x) / 1852 : 2.5;
export const TURN_RADIUS_M = 1.1 * NM;
export function missedPath() {
  if (ALPS) return RUNWAY.dir > 0 ? valley.missedPath() : [{ x: RUNWAY.thresholdX, z: 0 }, { x: 24000, z: 0 }];
  const T = Math.abs(RUNWAY.thresholdX), turn = { x: T - MISSED_TURN_NM * NM, z: 0 }, R = TURN_RADIUS_M, pts = [{ x: T, z: 0 }, turn];
  for (let a = 10; a <= 90; a += 10) pts.push({ x: turn.x - R * Math.sin(a * DEG), z: R * (1 - Math.cos(a * DEG)) });
  pts.push({ x: turn.x - R, z: MISSED.downwindNm * NM });
  return pts.map(turned);
}
/** The radar vectors (typical) from there back to the localizer: downwind, base, the 30° intercept. */
export function circuitPath() {
  if (ALPS) return RUNWAY.dir > 0 ? valley.circuitPath() : missedPath().slice(-1).concat({ x: 26000, z: 0 });
  const M = MISSED, T = Math.abs(RUNWAY.thresholdX), start = missedPath().pop();
  return [start, ...[{ x: T + M.baseNm * NM, z: M.downwindNm * NM }, { x: T + M.baseNm * NM, z: M.interceptNm * NM },
    { x: T + (M.baseNm - M.interceptNm / Math.tan(30 * DEG)) * NM, z: 0 }].map(turned)];
}

/** The way in as it is drawn: along the runway's line, or up the valley to it. */
export const arrivalPath = () => (ALPS && RUNWAY.dir > 0 ? [...valley.arrivalPath(), { x: RUNWAY.thresholdX, z: 0 }] : FIXES.map(fixAt));

// The legs of a circuit under vectors, or of an arrival that is not along the runway's line. The one rule for all who
// fly or speak them: the autoland (js/autopilot.js), the guide for a pilot (js/circuit.js) and the radio (js/atc.js).
const routed = () => ALPS && RUNWAY.dir > 0;
/** From this runway one only takes off (in the Alps to the east): there is no approach to it. */
export const departuresOnly = () => ALPS && RUNWAY.dir < 0;
/** The bank (deg) the turns of a circuit are flown with: steeper between mountains, so that they stay in the valley. */
export const turnBank = () => (routed() ? valley.BANK : 25);
/**
 * The leg after this one (null: after the climb straight ahead), or null while it goes on; 'established' at the
 * localizer. Each turn begins early by the distance the turn itself covers, so the legs lie where the
 * chart and the ND draw them.
 */
export function nextLeg(leg, st) {
  const lead = (st.groundSpeed * st.groundSpeed) / (9.81 * Math.tan((turnBank() - (routed() ? 2 : 0)) * DEG)), M = MISSED;
  if (routed()) return valley.next(leg, st, lead, M.captureM);
  // (x and z as they are for runway 27; 0.87 of the radius for the 60° turn onto the intercept)
  const D = RUNWAY.dir, T = D * RUNWAY.thresholdX, x = D * st.x, z = D * st.z;
  if (leg === null || leg === 'climb') return st.alt > M.turnAltFt * FT ? 'crosswind' : null;
  if (leg === 'crosswind') return z > M.downwindNm * NM - lead ? 'downwind' : null;
  if (leg === 'downwind') return x > T + M.baseNm * NM - lead ? 'base' : null;
  if (leg === 'base') return z < M.interceptNm * NM + 0.87 * lead ? 'intercept' : null;
  return st.landingDirection === RUNWAY.ident && Math.abs(st.lateralOffset) < M.captureM ? 'established' : null;
}
/** What a controller gives for a leg (in the first turns of a climb between mountains the speed `st` has: neither gained nor lost there): { hdg (made good in the wind, between mountains), altFt, speedKts, turn, steep (climb with all the thrust) }. */
export function legVector(leg, wind = null, st = null) {
  const l = routed() && valley.LEGS[leg];
  if (!l) return { hdg: leg && MISSED.headings[leg] !== undefined ? MISSED.headings[leg] : RUNWAY.headingDeg, altFt: MISSED.altFt, speedKts: MISSED.speedKts, turn: 'left' };
  return { hdg: valley.vector(leg, st, wind ? wind.windDirDeg : 0, wind ? wind.windKts : 0), altFt: l.altFt, steep: ['climb', 'crosswind', 'downwind'].includes(leg), speedKts: l.kts === 160 && st ? Math.round(Math.max(155, Math.min(162, st.ias)) / 5) * 5 : l.kts || MISSED.speedKts, turn: l.turn || '' };
}
/** The heading that flies a leg now: in the valley its course over the ground, whatever the wind does. */
export function legSteer(leg, st) {
  if (!routed()) return MISSED.headings[leg];
  const drift = ((st.track - st.heading) / DEG + 540) % 360 - 180; return (valley.courseOf(leg, st) - Math.max(-15, Math.min(15, drift)) + 360) % 360;
}

/** Minimum sector altitude within 25 nm: the highest ground + 1000 ft, up to the next 100 ft. */
export const MSA_FT = (() => {
  let hi = 0;
  for (let x = -25 * NM; x <= 25 * NM; x += 400) for (let z = -25 * NM; z <= 25 * NM; z += 400) {
    if (Math.hypot(x, z) <= 25 * NM) hi = Math.max(hi, TERRAIN.heightAt(x, z));
  }
  return Math.ceil((hi / FT + 1000) / 100) * 100;
})();

/**
 * The ILS signals where the aircraft is (st: x, z, alt). Deviations in degrees: locDev + = right
 * of the course (looking along it), gsDev + = above the glidepath. A signal outside its coverage
 * (behind the antenna, too far off the course or too far away) is not valid, and a display shows
 * nothing for it. The DME reads the slant distance from the threshold (nm).
 */
export function ilsSignals(st) {
  const along = RUNWAY.dir * (RUNWAY.thresholdX - st.x);   // m past the threshold (− before it)
  const lateral = -RUNWAY.dir * st.z;               // m right of the centreline, looking along the landing
  const h = st.alt - RUNWAY.elevation;
  const dLoc = ILS.locAntennaAlong - along;       // m from the localizer antenna, towards the approach
  const locAz = Math.atan2(lateral, dLoc) / DEG, locNm = Math.hypot(dLoc, lateral) / NM;
  const L = ILS.loc;
  const locValid = dLoc > 0 && ((Math.abs(locAz) <= L.narrowDeg && locNm <= L.narrowNm) || (Math.abs(locAz) <= L.wideDeg && locNm <= L.wideNm));
  const dGs = ILS.gsAntennaAlong - along;
  const gsAz = Math.atan2(lateral, dGs) / DEG, gsNm = Math.hypot(dGs, lateral) / NM;
  const gsValid = dGs > 0 && gsNm <= ILS.gs.rangeNm && Math.abs(gsAz) <= ILS.gs.azDeg;
  const gsDev = Math.atan2(h, Math.max(dGs, 1)) / DEG - ILS.gsDeg;
  const dmeNm = Math.hypot(st.x - RUNWAY.thresholdX, st.z, h) / NM;
  return { locDev: locAz, gsDev, locValid, gsValid, dmeNm, along, lateral };
}

/** Bearing (deg true, 0 = north) and distance (nm) from the aircraft to a world point. */
export function bearingTo(st, x, z) {
  const dx = x - st.x, dz = z - st.z;
  return { deg: ((Math.atan2(dx, -dz) / DEG) + 360) % 360, nm: Math.hypot(dx, dz) / NM };
}
