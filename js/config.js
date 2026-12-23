// ---------------------------------------------------------------------------
// Boeing 737-800 flight simulator — shared constants and scenario definitions
// All physics is SI (metres, kilograms, seconds, newtons, radians).
// World frame: +X = east, +Y = up, +Z = south (so north = -Z). Heading is
// measured clockwise from north, direction = (sin ψ, 0, -cos ψ).
// Aircraft body frame (cannon/three local axes): +X = right wing, +Y = up,
// +Z = tail (nose points along -Z).
// ---------------------------------------------------------------------------

import { ALPS } from './place.js';
import { ARRIVAL } from './alps/route.js';

export const KTS = 0.514444;     // m/s per knot
export const FT = 0.3048;        // metres per foot
export const FPM = 0.00508;      // m/s per foot-per-minute
export const NM = 1852;          // metres per nautical mile
export const DEG = Math.PI / 180;
export const RHO0 = 1.225;       // sea-level air density kg/m^3
export const G = 9.81;

export const PHYSICS_HZ = 120;
export const PHYSICS_DT = 1 / PHYSICS_HZ;

// ---------------------------------------------------------------------------
// Aircraft: Boeing 737-800 at a typical landing weight
// ---------------------------------------------------------------------------
export const AIRCRAFT = {
  name: 'Boeing 737-800',
  mass: 62000,                 // kg (MLW is 66,360 kg)
  wingArea: 124.6,             // m^2
  wingSpan: 34.32,             // m
  chord: 4.17,                 // mean aerodynamic chord, m
  // Moments of inertia about aero axes (kg m^2): roll (about longitudinal),
  // pitch (about lateral), yaw (about vertical).
  inertia: { roll: 1.25e6, pitch: 2.75e6, yaw: 3.9e6 },

  // Engines: 2 x CFM56-7B26 (the ICAO engine emissions databank, as OpenAP gives it: 116.99 kN
  // rated, bypass ratio 5.1). Their thrust lapses with airspeed and altitude (js/physics/engines.js).
  engines: {
    count: 2,
    maxThrust: 116990,         // N per engine (sea level, static, rated)
    bypassRatio: 5.1,
    lateralArm: 4.9,           // m from the fuselage centreline to each engine's thrust line (±193 in, JSBSim's 737)
    idleN1: 0.21,
    reverseMaxN1: 0.85,
    reverseFraction: 0.42,     // fraction of forward thrust available in reverse
    reverseIdleKts: 60,        // reverse idle by this airspeed (Boeing: max reverse to 60 kt, then idle reverse)
    thrustArmY: -1.4,          // engine thrust line below CG (m) -> nose-up moment with thrust
    // spool dynamics (first order), seconds
    tauUpLow: 3.2,             // slow spool below ~55 % N1
    tauUpHigh: 1.1,            // fast above
    tauDown: 1.6,
    // a failed engine winds down to a windmilling fan, whose drag acts on its side
    windmillN1: 0.1,
    windmillDragArea: 0.55,    // m² of drag per unit dynamic pressure: about 0.3 × the 1.55 m fan's area (an estimate)
  },

  // Flap detents (degrees) and their aerodynamic effects
  flapDetents: [0, 1, 5, 15, 30, 40],
  flapMoveRate: 3.0,           // deg/s
  // (their lift, drag and pitching moment are in the aerodynamic tables, js/physics/aero-tables.js)
  flaps: {
    // maximum IAS per detent (kts) — used for warnings and for the airspeed tape flap limits
    vfe: [340, 250, 250, 200, 175, 162],
  },

  // Lift, profile drag and pitching moment by angle of attack and flap angle are tables
  // (js/physics/aero-tables.js, from tools/prepare-aero-tables.mjs); these are the derivatives
  // and increments added to them.
  aero: {
    CLq: 4.5,        // pitch-rate lift
    CLde: 0.30,      // elevator lift
    K: 0.045,        // induced drag factor (1 / (pi AR e))
    dCD_gear: 0.020,
    dCD_speedbrakeFlight: 0.045,
    dCD_speedbrakeGround: 0.10,
    dCL_speedbrakeFlight: -0.12,
    dCL_speedbrakeGround: -0.60,   // lift dump
    Cmq: -24.0,
    Cmde: -0.95,     // per rad of elevator; negative => trailing-edge-down elevator pitches nose down
    CYb: -0.90,
    CYdr: 0.20,
    Clb: -0.12,
    Clp: -0.46,
    Clr: 0.10,
    Clda: 0.085,
    Cldr: 0.012,
    Cnb: 0.16,
    Cnp: -0.08,
    Cnr: -0.26,
    Cnda: 0.006,
    Cndr: -0.105,
  },

  controls: {
    maxElevatorDeg: 25,
    maxAileronDeg: 20,
    maxRudderDeg: 25,
    maxTrimDeg: 20,
    trimRateDegPerSec: 1.2,
    surfaceRate: 3.5,    // how fast the control surfaces follow the input (1/s)
    yawDamperGain: 1.4,  // artificial yaw damping (rudder per rad/s of yaw rate)
  },

  // Landing gear geometry (body frame; y is the fuselage attachment height)
  gear: {
    retractTime: 8.0,   // s
    // attach point, strut rest length (m), stiffness (N/m), damping (N s/m), max travel (m)
    // struts are progressive gas springs: F = k x (1 + 3 (x/travel)^2) + c dx/dt
    nose: { pos: [0, -1.55, -13.2], rest: 1.95, k: 5.0e5, c: 7.0e4, travel: 0.45, steerMaxDeg: 7 },   // the rudder pedals steer the nosewheel ±7° (the tiller's 78° is for taxiing)
    left: { pos: [-2.86, -1.55, 1.6], rest: 1.95, k: 1.25e6, c: 1.6e5, travel: 0.55 },
    right: { pos: [2.86, -1.55, 1.6], rest: 1.95, k: 1.25e6, c: 1.6e5, travel: 0.55 },
    bottomOutK: 2.0e7,
    // vertical touchdown speeds (m/s, positive down)
    firmSink: 1.5,      // ~300 fpm  -> firm
    grassCollapseKts: 70, // leaving the pavement faster than this digs the gear into soft ground
    hardSink: 3.05,     // ~600 fpm  -> hard landing (structural inspection)
    collapseSink: 4.6,  // ~900 fpm  -> gear collapse
    // The game's side-load threshold: past it the main gear fails. Simulation tuning, not a Boeing
    // figure (Boeing gives crosswind techniques, not a crab limit in degrees): it is set above the
    // ~13° of a full crab at the demonstrated 33 kt crosswind, since Boeing permits crab touchdowns.
    maxCrabDeg: 15,
    crabTouchdownDeg: 5, // the crab the grading still counts as aligned on a dry runway (game tuning)
  },

  tyres: {
    muDry: 0.80,
    muWet: 0.42,
    muGrass: 0.45,
    rollingRunway: 0.012,
    rollingGrass: 0.09,
    brakeMuFrac: 0.62,      // max braking friction as fraction of tyre mu (anti-skid keeps it below the peak)
    corneringSlipPeakRad: 0.14,
  },

  // Autobrake: the deceleration each setting holds (m/s²); MAX is Boeing's 12 ft/s² above 80 kts
  // and 14 ft/s² below (on a wet runway the anti-skid limits it). Like the real system it disarms
  // after landing (AUTO BRAKE DISARM, the selector back to OFF) on manual braking, the thrust
  // levers advanced after the first 3 s on the ground, or the speedbrake lever stowed.
  autobrake: {
    decel: [0, 1.1, 1.7, 2.3],
    maxHigh: 3.66, maxLow: 4.27, maxSplitKts: 80,
    disarmBrake: 0.3,       // pedal braking past this
    disarmThrottle: 0.1, disarmAfterS: 3,
  },

  // Collision hull (body frame) used for belly / nacelle / tail / wing strikes.
  // The fuselage tapers aft so a tail strike happens at ~10° pitch with the
  // struts compressed, nacelle strike at ~7° bank, wing tip at ~10° bank.
  // sliding friction of the airframe on the ground (belly / nacelles scraping), applied from the
  // load the hull actually carries, not per contact point
  hullSlideMu: { runway: 0.35, grass: 0.5 },
  hull: {
    fuselage: { half: [1.9, 1.9, 11.5], pos: [0, 0, -2.9] },
    nose:     { half: [1.2, 1.3, 2.6], pos: [0, -0.3, -17.0] },
    tail:     { half: [1.4, 0.9, 2.7], pos: [0, -0.15, 11.3] },
    tail2:    { half: [0.9, 0.7, 2.8], pos: [0, 0.5, 16.8] },
    engL:     { half: [1.1, 0.9, 2.6], pos: [-5.75, -1.45, -1.0] },
    engR:     { half: [1.1, 0.9, 2.6], pos: [5.75, -1.45, -1.0] },
    wingL:    { half: [4.0, 0.25, 2.6], pos: [-6.0, -0.9, 2.0] },
    wingR:    { half: [4.0, 0.25, 2.6], pos: [6.0, -0.9, 2.0] },
    wingTipL: { half: [3.6, 0.2, 1.6], pos: [-13.6, -0.15, 3.6] },
    wingTipR: { half: [3.6, 0.2, 1.6], pos: [13.6, -0.15, 3.6] },
  },

  pilotEye: [-0.52, 0.55, -12.3], // left-seat eye point relative to CG

  // Reference speeds (kts) at this weight. The aerodynamic tables' maximum lift is calibrated so
  // that each is 1.23 times the 1-g stall speed (CS 25.125); stallClean is the flaps-up stall speed.
  vref30: 142,
  vref40: 138,
  vref15: 152,
  stallClean: 135,
};

// ---------------------------------------------------------------------------
// Airport / runway
// ---------------------------------------------------------------------------
/**
 * The two directions of the one runway. `dir`: the side the approach comes from (+1 east, -1 west).
 * Everything flown on 09 is 27's turned by 180° about the runway's centre (the world origin): a rule
 * written for 27 holds for 09 with x and z multiplied by `dir`. What does not turn is the airport
 * itself: the terminal and the taxiway are south of both.
 */
export const RUNWAYS = {
  27: { ident: '27', reciprocal: '09', headingDeg: 270, dir: 1, thresholdX: 1500 },
  '09': { ident: '09', reciprocal: '27', headingDeg: 90, dir: -1, thresholdX: -1500 },
};
/** The runway in use: useRunway() sets which. */
export const RUNWAY = {
  ...RUNWAYS[27],
  length: 3000,
  width: 45,
  elevation: 0,
  padLength: 60,        // paved blast pad beyond each end (part of the runway surface)
  // the centre of the runway is at the world origin; the threshold of 27 is at +X, 09's at -X
  // touchdown zone (from threshold) for a "good" landing
  tdzStart: 150,
  tdzIdeal: 300,
  tdzEnd: 900,
  papiDistance: 320,      // m from threshold
  papiOffset: 45,         // m left of centreline (looking along the landing direction)
  glideslopeDeg: 3.0,
  thresholdCrossingHeight: 15, // m (50 ft)
  approachLightLength: 900,
  tdzLightsLength: 900,
  name: ALPS ? 'Innsbruck (INN)' : 'Westhaven International (WHV)',
};
const followers = [];
/** Keep something that depends on the runway in use up to date: called now, and whenever it changes. */
export function onRunway(fn) { followers.push(fn); fn(); }
/** Take a runway into use ('27' or '09'), for a flight and everybody in it (js/sim.js). */
export function useRunway(ident = '27') {
  if (!RUNWAYS[ident]) throw new Error(`no runway ${ident}`);
  if (RUNWAY.ident === ident) return;
  Object.assign(RUNWAY, RUNWAYS[ident]);
  for (const fn of followers) fn();
}

// ---------------------------------------------------------------------------
// Scenarios — these directly set the atmosphere / physics parameters
// ---------------------------------------------------------------------------
export const SCENARIOS = {
  clear: {
    id: 'clear',
    name: 'Clear Weather',
    tagline: 'Calm winds, unlimited visibility. Learn the aircraft.',
    departure: 'Calm winds, unlimited visibility. The place to learn the take-off.',
    windDirDeg: 260, windKts: 6, gustKts: 0,
    turbulence: 0.0,
    visibility: 40000, cloudBase: 99999,
    rain: 0, wet: false, lightning: false,
    timeOfDay: 'day',
    icon: '☀️',
  },
  tailwind: {
    id: 'tailwind',
    name: 'Strong Tailwind',
    tagline: '18 kt tailwind. High ground speed, long float, brakes get hot.',
    departure: '18 kt tailwind. A longer roll and a higher ground speed at lift-off.',
    windDirDeg: 90, windKts: 18, gustKts: 4,
    turbulence: 0.25,
    visibility: 25000, cloudBase: 2500, cloudThickness: 1500,
    rain: 0, wet: false, lightning: false,
    timeOfDay: 'day',
    icon: '💨',
  },
  crosswind: {
    id: 'crosswind',
    name: 'Heavy Crosswind',
    tagline: '28 kt crosswind from the north. Crab in, kick it straight with rudder.',
    departure: '28 kt crosswind from the north. Rudder on the roll, into the wind at lift-off.',
    windDirDeg: 350, windKts: 28, gustKts: 8,
    turbulence: 0.5,
    visibility: 20000, cloudBase: 1500, cloudThickness: 1100,
    rain: 0, wet: false, lightning: false,
    timeOfDay: 'day',
    icon: '↔️',
  },
  storm: {
    id: 'storm',
    name: 'Severe Storm',
    tagline: 'Heavy rain, 900 m visibility, gusts to 40 kt, wet runway. Fly the ILS.',
    departure: 'Heavy rain, gusts to 40 kt, wet runway. A lower V1, and on instruments at once.',
    windDirDeg: 320, windKts: 22, gustKts: 14,
    turbulence: 0.75,
    visibility: 900, cloudBase: 260, cloudThickness: 99999,
    rain: 1, wet: true, lightning: true,
    timeOfDay: 'dusk',
    icon: '⛈️',
  },
};

/**
 * A weather on a day when a runway is in use. The winds above are those of a westerly day, with
 * runway 27; on an easterly day the same wind comes from the other side of north, and 09 is in use:
 * so the runway follows from the wind. (Strong Tailwind is the exercise it says: the wind is behind.)
 */
export function scenarioFor(id, ident = RUNWAY.ident) {
  const s = SCENARIOS[id];
  return ident === '27' ? s : { ...s, windDirDeg: (360 - s.windDirDeg) % 360 };
}
/** The runway to use in a wind: the one with the wind on the nose. */
export function runwayForWind(windDirDeg) { return Math.cos((windDirDeg - RUNWAYS[27].headingDeg) * DEG) >= 0 ? '27' : '09'; }

// Approach starting positions (distance from threshold along the extended centreline)
export const APPROACH_STARTS = {
  short: { id: 'short', name: 'Short final', distanceNm: 4, altFt: 1300, iasKts: 145, flaps: 4, gear: true,
           desc: '4 nm, 1300 ft, fully configured. About 2 minutes.' },
  standard: { id: 'standard', name: 'Standard final', distanceNm: 10, altFt: 3000, iasKts: 175, flaps: 2, gear: false,
           desc: '10 nm, 3000 ft, flaps 5. Configure and intercept the glideslope. About 5 minutes.' },
  full: { id: 'full', name: 'Full approach', distanceNm: 26, altFt: 7000, iasKts: 210, flaps: 1, gear: false,
           desc: '26 nm, 7000 ft, flaps 1. Descend, slow down and configure. About 12 minutes.' },
  // a take-off: lined up on the runway, the engines running, configured (js/takeoff.js)
  runway: { id: 'runway', name: 'On the runway', ground: true, lineUp: { x: 1440, z: 0, headingDeg: 270 }, flaps: 2, gear: true,
           desc: 'Lined up, engines running. Take off, clean up and climb to 3000 ft. About 3 minutes.' },
  // a departure: parked on stand 4, engines off (js/pushback.js, the README's departure plan)
  gate: { id: 'gate', name: 'At the gate', ground: true, flaps: 0, gear: true,
           stand: { x: 160, z: 380, headingDeg: 180, noseToDeg: 90, index: 3 },
           desc: 'Gate 4, engines off. Push back, start the engines, taxi to the runway and take off. About 12 minutes.' },
};

// in the Alps the long approach comes up the valley, not along the runway's line (js/alps/route.js)
if (ALPS) Object.assign(APPROACH_STARTS.full, { distanceNm: 21.3, altFt: ARRIVAL.altFt, at: ARRIVAL, desc: '23 nm, 6000 ft, flaps 1. Up the valley of the Inn, then on to the final. About 9 minutes.' });

export const DEFAULTS = {
  scenario: 'clear',
  start: 'standard',
  invertPitch: false,   // false: up-arrow / mouse-up = nose up. true: pilot yoke style.
  mouseSensitivity: 1.0,
};
/** A start as it is with a runway in use: where a take-off lines up, and which way the tug turns the nose. */
export function startFor(id, ident = RUNWAY.ident) {
  const s = APPROACH_STARTS[id];
  if (ident === '27' || !s.ground) return s;
  return s.stand ? { ...s, stand: { ...s.stand, noseToDeg: 360 - s.stand.noseToDeg } } : { ...s, lineUp: { x: -s.lineUp.x, z: -s.lineUp.z, headingDeg: s.lineUp.headingDeg - 180 } };
}
