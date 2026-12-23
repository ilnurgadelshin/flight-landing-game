// Avionics: what the instruments and the crew work out from the aircraft's position and
// configuration relative to the airport — which runway it is landing on, the distance to the
// threshold and the offset from the centreline, the localizer and glideslope deviations, the
// reference speed for the flap setting, and rising terrain ahead.
//
// The flight model (js/physics/) knows nothing about runways. The Simulation hands it
// deriveApproach() as a hook that runs each time the aircraft publishes its state, so every
// reader (displays, GPWS, grading, the test pilot) finds these fields in the same state object.
import { AIRCRAFT as AC, RUNWAY, DEG } from './config.js';
import { TERRAIN } from './physics/terrain.js';
import { ilsSignals } from './nav.js';

/** Vref for the flap lever position (kts): the approach speed is Vref + 5. */
export function referenceSpeed(flapIndex, mass = AC.mass) {
  const v = flapIndex >= 5 ? AC.vref40 : flapIndex >= 4 ? AC.vref30 : flapIndex >= 3 ? AC.vref15 : flapIndex >= 2 ? AC.vref15 + 10 : flapIndex >= 1 ? AC.vref15 + 20 : AC.stallClean * 1.3;
  // the table is for the landing weight: at another weight the speeds go with its square root
  return mass === AC.mass ? v : Math.round(v * Math.sqrt(mass / AC.mass));
}

/**
 * Add the approach geometry to a published aircraft state (in place). The landing direction
 * follows the heading: within 90° of the runway in use's it is that one, otherwise the other.
 */
export function deriveApproach(st, runway = RUNWAY) {
  const rwyHdg = runway.headingDeg * DEG;
  let dHdg = st.heading - rwyHdg; while (dHdg > Math.PI) dHdg -= 2 * Math.PI; while (dHdg < -Math.PI) dHdg += 2 * Math.PI;
  const inUse = Math.abs(dHdg) <= Math.PI / 2, dir = (runway.dir || 1) * (inUse ? 1 : -1);   // + landing to the west
  st.landingDirection = inUse ? runway.ident : runway.reciprocal;
  st.alongRunway = Math.abs(runway.thresholdX) - dir * st.x;   // + past the threshold
  st.distFromThreshold = st.alongRunway;
  st.distToThreshold = -st.alongRunway;
  st.lateralOffset = -dir * st.z;                         // + = right of the centreline
  const dirHdg = inUse ? rwyHdg : rwyHdg - Math.PI;
  let crab = st.heading - dirHdg; while (crab > Math.PI) crab -= 2 * Math.PI; while (crab < -Math.PI) crab += 2 * Math.PI;
  st.crabDeg = crab / DEG;
  // ILS-like deviations
  const locAntennaAlong = runway.length + 300;
  const dAlong = locAntennaAlong - st.alongRunway;
  st.locDev = Math.atan2(st.lateralOffset, Math.max(dAlong, 50)) / DEG;   // + = right of centreline
  const gsAntennaAlong = runway.papiDistance;
  const dGs = gsAntennaAlong - st.alongRunway;
  const hAboveThr = st.alt - runway.elevation;
  st.gsAngle = dGs > 100 ? Math.atan2(hAboveThr, dGs) / DEG : runway.glideslopeDeg;
  st.gsDev = st.gsAngle - runway.glideslopeDeg;                          // + = above
  st.gsAltitude = Math.tan(runway.glideslopeDeg * DEG) * Math.max(dGs, 0);
  st.onRunwayStrip = Math.abs(st.z) <= runway.width / 2 && Math.abs(st.x) <= runway.length / 2;
  st.beyondRunwayEnd = st.alongRunway > runway.length;
  st.vref = referenceSpeed(st.flapIndex, st.mass);
  // what the ILS receivers show, wherever the aircraft is (the displays read these; the fields
  // above follow the landing direction for the rules)
  st.ils = runway === RUNWAY ? ilsSignals(st) : null;
  return st;
}

/** Terrain rising into the flight path within about 2.6 km (for the GPWS "terrain" warning). */
export function terrainAhead(st, terrain = TERRAIN) {
  if (st.onGround) return false;
  // where the aircraft goes, not where its nose points: in a crosswind that may be at a hillside beside the approach
  const way = st.track ?? st.heading;
  // along the flight path when it climbs (a take-off or a go-around toward rising ground that the
  // climb clears is no threat); level or descending, the aircraft's own height is what counts
  const climb = Math.max(0, Math.tan(st.gamma || 0));
  // in a turn that leads clear of it, it is no threat: straight on, and on the curve of the turn (the chord to each point)
  const rate = 9.81 * Math.tan(Math.max(-0.6, Math.min(0.6, st.roll || 0))) / Math.max(40, st.groundSpeed || 80) ** 2;
  const near = (curve) => [800, 1600, 2600].some((d) => {
    const half = curve * d / 2, chord = Math.abs(half) > 1e-4 ? d * Math.sin(half) / half : d, hx = Math.sin(way + half), hz = -Math.cos(way + half);
    const h = terrain.heightAt(st.x + hx * chord, st.z + hz * chord);
    return h > 25 && st.alt + d * climb - h < 120 + d * 0.05;
  });
  return near(0) && (Math.abs(st.roll || 0) < 0.1 || near(rate));
}
