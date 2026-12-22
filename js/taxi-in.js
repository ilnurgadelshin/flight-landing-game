// The taxi to the gate after a landing (a whole flight from the gate, or an arrival that chose it):
// which exit to take, the route from it to stand 4, what is watched on the way, the docking on the stand, and the grading. Pure rules (no
// DOM, no Three.js, no sound): js/game.js feeds it the aircraft's state each step and passes on what
// it returns; js/world/taxi-guidance.js draws the route and js/world/docking-display.js the docking.
//
// It begins when the roll-out has slowed to taxi speed: the landing is judged there. The exit is the
// next connector the aircraft can slow down for; one it rolls past is replaced by the next, and with
// none left it turns round on the runway. The route joins the apron's taxi lane eastbound or
// westbound and turns onto the stand along the pushback's own path.
import { APPROACH_STARTS, RUNWAY, KTS, DEG } from './config.js';
import { TAXIWAY_CONNECTORS, TAXIWAY_Z, TERMINAL_Z, connectorName } from './airport-layout.js';
import { TAXI, routeThrough, routeProgress } from './taxi-route.js';
import { PUSHBACK } from './pushback.js';

export const TAXI_IN = {
  startKt: 30,               // the roll-out is over below this: the landing is judged and the taxi begins
  exitDecel: 1,              // m/s² to slow down for an exit
  vacatedZ: TAXI.holdZ + 20, // the centre of gravity here: the tail is past the holding point's marking
  uTurnR: 15, uTurnKt: 5,    // m and kt, the turn round on the runway when no exit is left ahead
  dockFromM: 55,             // the docking display guides from here to the stop
  noseM: 19.6,               // the nose ahead of the centre of gravity
  // on the stand: within these the parking brake is offered (short of the mark there is still room to
  // roll on; past it there is no way back, so it may be parked there, without the points)
  stand: { shortM: 3, pastM: 12, offM: 2.5, headingDeg: 12 },
  // full marks up to the first, none from the second
  runwayKt: [32, 45], straightKt: [21, 32], turnKt: [12, 20], alongM: [0.6, 3], offM: [0.6, 2.5], standDeg: [3, 12],
};

const STAND = APPROACH_STARTS.gate.stand;
const LANE_Z = STAND.z - PUSHBACK.straight - PUSHBACK.radius;     // the apron's taxi lane: where the pushback leaves an aircraft
const APRON_X = [0, 300];                                         // where a route from the west, from the east, turns off taxiway A

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapDeg = (a) => ((a + 540) % 360 + 360) % 360 - 180;
/** Still heading the way it landed. */
const onward = (st) => Math.abs(wrapDeg(st.heading / DEG - RUNWAY.headingDeg)) < 90;

/**
 * The next exit (index into TAXIWAY_CONNECTORS) an aircraft rolling out on the runway in use can slow
 * down for, or -1 when none is left ahead. The last one is offered even if it takes firmer braking.
 */
export function nextExit(x, speed = 0) {
  const vt = TAXI.turnKt * KTS, turn = TAXI.radius + 10, room = turn + Math.max(0, speed * speed - vt * vt) / (2 * TAXI_IN.exitDecel);
  // in the order they come, each with how far ahead it is
  const D = RUNWAY.dir, n = TAXIWAY_CONNECTORS.length, order = D > 0 ? [...Array(n).keys()].reverse() : [...Array(n).keys()];
  for (const i of order) if (D * (x - TAXIWAY_CONNECTORS[i]) > (i === order[n - 1] ? turn : room)) return i;
  return -1;
}

/** From an exit's connector to the stand: the corners after the runway's. */
function toStand(i) {
  const cx = TAXIWAY_CONNECTORS[i], end = [[STAND.x, LANE_Z], [STAND.x, STAND.z]];
  if (cx === APRON_X[0]) return [[cx, LANE_Z], ...end];           // straight on across taxiway A
  const ax = cx < STAND.x ? APRON_X[0] : APRON_X[1];
  return [[cx, TAXIWAY_Z], [ax, TAXIWAY_Z], [ax, LANE_Z], ...end];
}

/** The route from the runway by an exit (index), or by turning round (from 10 m ahead) when it is -1. Returns { exit, route }. */
export function arrivalRoute(x, exit) {
  if (exit >= 0) return { exit, route: routeThrough([[x, 0], [TAXIWAY_CONNECTORS[exit], 0], ...toStand(exit)]) };
  // no exit ahead: right 60°, then left round to the way back, 15 m beside the centreline, back to the
  // centreline (the exits' corners are square: a turn from its edge would cut the grass) and to an exit.
  // (Worked out as on runway 27, and turned for the runway in use.)
  const D = RUNWAY.dir, R = TAXI_IN.uTurnR, a = 60 * DEG, lead = [], tight = { turn: true, tight: true };
  x *= D;
  for (let k = 0; k < 5; k++) lead.push({ x: x - 2 * k, z: 0 });
  x -= 10;
  for (let k = 0; k <= 8; k++) { const t = a * k / 8; lead.push({ x: x - R * Math.sin(t), z: -R * (1 - Math.cos(t)), ...tight }); }
  const p = lead[lead.length - 1], dx = -Math.cos(a), dz = -Math.sin(a), lx = dz, lz = -dx, cx = p.x + R * lx, cz = p.z + R * lz;
  for (let k = 1; k <= 32; k++) { const t = 240 * DEG * k / 32; lead.push({ x: cx + R * (dx * Math.sin(t) - lx * Math.cos(t)), z: cz + R * (dz * Math.sin(t) - lz * Math.cos(t)), ...tight }); }
  const e = lead[lead.length - 1], join = 80, back = TAXIWAY_CONNECTORS.map((c, i) => [D * c, i]).sort((p, q) => p[0] - q[0]).find(([c]) => c - TAXI.radius > e.x + join + 10)[1];
  for (let k = 1; k < join / 2; k++) lead.push({ x: e.x + 2 * k, z: e.z * (1 + Math.cos(Math.PI * k / (join / 2))) / 2 });
  return { exit: back, route: routeThrough([[D * (e.x + join), 0], [TAXIWAY_CONNECTORS[back], 0], ...toStand(back)], lead.map((q) => ({ ...q, x: D * q.x, z: D * q.z }))) };
}

/** The route from a connector the aircraft has taken instead of the exit it was given. */
export function connectorRoute(z, exit) { return { exit, route: routeThrough([[TAXIWAY_CONNECTORS[exit], z], ...toStand(exit)]) }; }

/**
 * Where the aircraft is on the stand: { near (being guided in), toGo (m to the stop mark, negative past
 * it), off (m right of the line, as the pilot sees it), heading (° off the line's), ready (it may be parked here) }.
 */
export function docking(st) {
  const h = STAND.headingDeg * DEG, fx = Math.sin(h), fz = -Math.cos(h), dx = st.x - STAND.x, dz = st.z - STAND.z;
  const toGo = -(dx * fx + dz * fz), off = dx * -fz + dz * fx, heading = wrapDeg(st.heading / DEG - STAND.headingDeg), S = TAXI_IN.stand;
  return { toGo, off, heading, near: toGo < TAXI_IN.dockFromM && toGo > -30 && Math.abs(off) < 12 && Math.abs(heading) < 40,
    ready: toGo <= S.shortM && toGo >= -S.pastM && Math.abs(off) <= S.offM && Math.abs(heading) <= S.headingDeg };
}

/** What the display on the terminal shows for a docking (null: idle): { top, main, color, bar (0–1), side ('' | 'left' | 'right') }. */
export function dockingFace(dock, gate) {
  if (!dock || !dock.near) return { top: `GATE ${gate}`, main: '', color: 'amber', bar: 0, side: '' };
  const m = dock.toGo, bar = Math.max(0, Math.min(1, m / 30));
  if (dock.parked) return { top: `GATE ${gate}`, main: m < -1 ? 'TOO FAR' : 'OK', color: m < -1 ? 'red' : 'green', bar: 0, side: '' };
  if (m <= 0.8) return { top: '737-800', main: 'STOP', color: 'red', bar: 0, side: '' };
  return { top: '737-800', main: m > 20 ? `${Math.ceil(m / 5) * 5}` : `${Math.ceil(m)}`, color: 'amber', bar, side: Math.abs(dock.off) > 0.5 && Math.abs(dock.heading) < 25 ? (dock.off > 0 ? 'left' : 'right') : '' };
}

export class TaxiIn {
  /** @param st the aircraft's state as the roll-out ends, on the runway */
  constructor(st) {
    this.phase = 'runway';       // runway → taxi → stand → parked (the brake set) → off (the engines stopped)
    this.stand = STAND.index;
    this.rec = { t: 0, exit: null, missed: 0, vacatedT: null, runwayKt: 0, straightKt: 0, turnKt: 0, grass: false,
      afterLanding: null, past: 0, parked: null, parkedT: null, struck: false, ended: null };
    this.i = 0; this.stillT = 0;
    const next = nextExit(st.x, st.groundSpeed);
    this.take(arrivalRoute(st.x, next));
    this.turnRound = next < 0;   // no exit ahead: turning round on the runway
  }

  take({ exit, route }) { this.exit = exit; this.route = route; this.i = 0; this.rec.exit = connectorName(exit); }
  get exitName() { return connectorName(this.exit); }
  /** The aircraft has stopped with the levers closed. */
  get stopped() { return this.stillT > 1; }

  /**
   * One step. Returns what happened in it: { type: 'missed', exit } (rolled past the exit: the next one),
   * 'reroute' (another connector taken), 'vacated', 'grass', 'dock' (the docking begins), 'struck'.
   */
  update(dt, st, inp, ac) {
    const out = [], r = this.rec, kt = st.groundSpeed / KTS, cx = TAXIWAY_CONNECTORS[this.exit];
    r.t += dt;
    this.stillT = st.onGround && st.groundSpeed < 0.3 && inp.throttle < 0.1 ? this.stillT + dt : 0;
    const wheels = Object.values(ac.gear).filter((g) => g.onGround);
    if (!r.grass && wheels.some((g) => g.surface === 'grass')) { r.grass = true; out.push({ type: 'grass' }); }

    if (this.phase === 'runway') {
      const onRunway = Math.abs(st.z) < RUNWAY.width / 2;
      if (onRunway) {
        r.runwayKt = Math.max(r.runwayKt, kt);
        // turning round: the turn stays ahead until the aircraft is slow enough for it
        if (this.turnRound && kt > TAXI_IN.uTurnKt + 1.5 && Math.abs(wrapDeg(st.heading / DEG - RUNWAY.headingDeg)) < 10 && RUNWAY.dir * (this.route[0].x - st.x) > 4) this.take(arrivalRoute(st.x, -1));
        // rolled past the turn, still heading along the runway
        if (!this.turnRound && onward(st) && Math.abs(wrapDeg(st.heading / DEG - RUNWAY.headingDeg)) < 35 && RUNWAY.dir * (st.x - cx) < 8) {
          const next = nextExit(st.x, st.groundSpeed);
          this.turnRound = next < 0; r.missed++; this.take(arrivalRoute(st.x, next));
          out.push({ type: 'missed', exit: this.exitName, turnRound: this.turnRound });
        }
      } else {
        // on a connector, but not the one it was given
        const on = TAXIWAY_CONNECTORS.findIndex((c) => Math.abs(st.x - c) < 14);
        if (on >= 0 && on !== this.exit && st.z > 40 && st.z < TAXIWAY_Z) { this.take(connectorRoute(st.z, on)); out.push({ type: 'reroute', exit: this.exitName }); }
      }
      if (st.z > TAXI_IN.vacatedZ) { this.phase = 'taxi'; r.vacatedT = r.t; out.push({ type: 'vacated', exit: this.exitName }); }
    }
    const pr = this.progress(st), turning = pr.off < 12 && this.route[pr.i].turn;
    if (Math.abs(st.z) >= RUNWAY.width / 2 && this.phase !== 'parked' && this.phase !== 'off') { if (turning) r.turnKt = Math.max(r.turnKt, kt); else r.straightKt = Math.max(r.straightKt, kt); }

    const d = this.dock = docking(st);
    if (this.phase === 'taxi' && d.near) {
      this.phase = 'stand'; out.push({ type: 'dock' });
      r.afterLanding = { flaps: inp.flapIndex === 0, speedbrake: inp.speedbrake < 0.05 };
    }
    if (this.phase === 'stand') r.past = Math.max(r.past, -d.toGo);
    if (!r.struck && st.z + TAXI_IN.noseM > TERMINAL_Z - 0.3 && Math.abs(st.x) < 700) { r.struck = true; out.push({ type: 'struck' }); }
    return out;
  }

  progress(st) { const pr = routeProgress(this.route, st.x, st.z, this.i); this.i = pr.i; return pr; }

  /** The parking brake is set on the stand: where it stands is what is graded. */
  park(st) { this.phase = 'parked'; this.rec.parked = docking(st); this.rec.parkedT = this.rec.t; }

  /** The docking as a sentence for the message line, in steps a pilot can read ('' away from the stand). */
  dockText() {
    const d = this.dock; if (!d || !d.near) return '';
    const m = d.toGo, side = Math.abs(d.off) > 0.8 && Math.abs(d.heading) < 12 ? ` — steer ${d.off > 0 ? 'left' : 'right'}` : '';
    if (m < -1) return `STOP — ${Math.round(-m)} m past the mark`;
    if (m <= 0.8) return 'STOP';
    return `${m > 20 ? Math.ceil(m / 5) * 5 : Math.ceil(m)} m${side}`;
  }
}

const grade = (score) => (score >= 90 ? 'A' : score >= 78 ? 'B' : score >= 62 ? 'C' : score >= 45 ? 'D' : 'E');

/**
 * The debrief of the taxi in: the same shape as a landing's (js/evaluate.js). A flight ended before
 * the stand has no score for it (`score` null): it was not flown, not flown badly.
 * @param shutdown the full procedures' last checklists as { done, of }, or null
 */
export function evaluateTaxiIn(taxi, ac, { shutdown = null } = {}) {
  const r = taxi.rec, T = TAXI_IN, dmg = ac.damage, items = [], gate = taxi.stand + 1;
  const add = (label, value, points, max, note, ok) => items.push({ label, value, points: Math.round(points), max, note, ok });
  const within = (v, [full, zero]) => clamp((zero - v) / (zero - full), 0, 1);
  const failed = r.struck || dmg.destroyed || dmg.gearCollapsed;
  if (r.ended && !failed) return { outcome: 'ended', success: true, score: null, grade: '', headline: `ended ${r.ended}`, items: [], notes: [] };

  add('Leaving the runway', r.vacatedT === null ? 'not vacated' : `at ${r.exit}${r.missed ? `, ${r.missed === 1 ? 'one exit' : `${r.missed} exits`} missed` : ''}`, r.vacatedT === null ? 0 : r.missed ? 5 : 10, 10,
    r.missed ? 'Slow to about 10 kt before the turn: another aircraft may be waiting for the runway.' : 'At the exit given.', r.vacatedT !== null && !r.missed);
  const fast = Math.min(within(r.runwayKt, T.runwayKt), within(r.straightKt, T.straightKt), within(r.turnKt, T.turnKt));
  add('Taxi speed', `${r.straightKt.toFixed(0)} kt on the straights, ${r.turnKt.toFixed(0)} kt in the turns`, 25 * fast, 25, fast === 1 ? 'About 15 kt, and 8 in the turns.' : 'Slower: about 15 kt on the straights and 8 kt before a turn.', fast > 0.5);
  add('On the pavement', r.grass ? 'a wheel left it' : 'all the way', r.grass ? 0 : 20, 20, r.grass ? 'Start the turn later and slower: the main wheels cut the corner.' : 'Every wheel on it.', !r.grass);
  const after = r.afterLanding || { flaps: false, speedbrake: false }, left = [!after.flaps && 'flaps', !after.speedbrake && 'speedbrake'].filter(Boolean);
  add('After landing', left.length ? `not stowed by the stand: ${left.join(', ')}` : 'flaps up, speedbrake down', left.length ? 5 * (2 - left.length) : 10, 10, left.length ? 'Once clear of the runway: speedbrake down, flaps up.' : 'Done on the way in.', !left.length);
  const p = r.parked;
  if (p) {
    const q = Math.min(within(Math.abs(p.toGo), T.alongM), within(Math.abs(p.off), T.offM), within(Math.abs(p.heading), T.standDeg));
    add('Parking', `${Math.abs(p.toGo).toFixed(1)} m ${p.toGo >= 0 ? 'short of' : 'past'} the mark, ${Math.abs(p.off).toFixed(1)} m ${p.off >= 0 ? 'right' : 'left'} of the line`, 25 * q, 25, q === 1 ? 'On the mark.' : 'Walking pace on the stand, and the brakes as the display counts down.', q > 0.3);
  } else add('Parking', 'not on the stand', 0, 25, 'Stop on the mark and set the parking brake.', false);
  if (shutdown) add('Shutdown', `${shutdown.done} of ${shutdown.of} checklist items`, 10 * shutdown.done / shutdown.of, 10, shutdown.done === shutdown.of ? 'The after-landing and shutdown checklists complete.' : 'The overhead panel lists what was left.', shutdown.done === shutdown.of);
  else add('Shutdown', taxi.phase === 'off' ? 'parking brake, then the engines' : 'engines left running', taxi.phase === 'off' ? 10 : 0, 10, taxi.phase === 'off' ? 'In that order.' : 'Parking brake, then the engines.', taxi.phase === 'off');

  const notes = [];
  if (r.struck) notes.push('The nose struck the terminal.');
  let score = items.reduce((s, i) => s + i.points, 0);
  if (failed) score = Math.min(score, 30);
  const outcome = r.struck ? 'collision' : dmg.destroyed ? 'crash' : dmg.gearCollapsed ? 'collapse' : 'parked';
  const headline = r.struck ? 'Did not stop on the stand: the nose struck the terminal' : dmg.collision ? 'Collision with another aircraft on the taxi in' : failed ? 'The aircraft was damaged on the taxi in' : score >= 90 ? `Parked on the mark at gate ${gate}` : score >= 62 ? `At gate ${gate}` : `At gate ${gate}, but it was untidy`;
  return { outcome, success: !failed, score, grade: failed ? 'F' : grade(score), headline, items, notes };
}

/** The debrief's line for the taxi in, above the items of each part. */
export function taxiLine(taxi) {
  const flown = taxi.score !== null;
  return { label: 'Taxi to the gate', value: flown ? `${taxi.headline}: ${taxi.score} / 100 (grade ${taxi.grade})` : `Not flown: ${taxi.headline}`, points: flown ? taxi.score : 0, max: flown ? 100 : 0, note: flown ? 'Its items come last.' : 'Not counted.', ok: taxi.success };
}

/**
 * The debrief of an arrival that taxied to the gate: the landing's, which counts four fifths, and the
 * taxi in's. Ended before the stand, it is the landing's own with a line that says so.
 */
export function arrivalResult(landing, taxi) {
  if (taxi.score === null) return Object.assign({}, landing, { items: [...landing.items, taxiLine(taxi)], taxiIn: taxi });
  const score = taxi.success ? Math.round(0.8 * landing.score + 0.2 * taxi.score) : taxi.score;
  const first = { label: 'Landing', value: `${landing.headline}: ${landing.score} / 100 (grade ${landing.grade})`, points: landing.score, max: 100, note: 'Its items follow.', ok: landing.success };
  return Object.assign({}, landing, { score, grade: taxi.success ? grade(score) : 'F', success: taxi.success, outcome: taxi.outcome, items: [first, taxiLine(taxi), ...landing.items, ...taxi.items],
    notes: [...landing.notes, ...taxi.notes], headline: taxi.success ? `Arrived — landing ${landing.score}, taxi in ${taxi.score}` : taxi.headline, landing, taxiIn: taxi });
}

export { STAND as TAXI_IN_STAND, LANE_Z };
