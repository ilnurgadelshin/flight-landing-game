// The departure's counterpart of the autoland (js/autopilot.js): it takes the aircraft from the
// gate, or from the runway, to 3000 ft, for the menu's "Watch a departure demo". It works the
// aircraft as a player does: the same step control for the tug, the engines and the parking brake,
// the same overhead panel switches with the full procedures, and the same input channels for the
// rest (tiller and rudder, thrust, brakes, flaps, gear, trim, pitch, roll).
//
//   gate     the pushback; with the full procedures the power-up and before-start checklists first
//   push     the engine start, no. 2 then no. 1
//   ready    the after-start items, flaps 5, the trim, the autobrake at RTO
//   taxi     along js/taxi-route.js at 15 kt, 8 kt in the turns, and to a stop lined up on runway 27
//   roll     thrust up to 45 % N1, then take-off thrust; the centreline; rotation at VR
//   climb    gear up, V2 + 17; from 1000 ft accelerate and bring the flaps up; climb thrust at 1500 ft
//   reject   an engine failure before V1: thrust closed, RTO braking, speedbrakes, reverse
//
// An engine failure after V1 is flown on one engine, at V2 to V2 + 20. A whole flight goes on with the
// autoland round the circuit (Autopilot.joinCircuit).
//
// In Flight School the same climb law, flying a copy of the controls (`guidance`), is the flight
// director's: until the take-off is complete its bars command the climb, not an approach.
import { RUNWAY, KTS, FT, DEG, AIRCRAFT as AC } from './config.js';
import { TAKEOFF, stallSpeed, cleanSpeed, configProblems } from './takeoff.js';
import { taxiRoute, routeProgress, TAXI } from './taxi-route.js';
import { MISSED } from './nav.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapDeg = (a) => ((a + 540) % 360 + 360) % 360 - 180;

export const DEPARTURE = {
  briefS: 5,             // s on the stand (or lined up) before the first step, to read the first message
  stepS: 3,              // s between the later steps
  switchS: 1.2,          // s between two switches on the overhead panel
  setN1: 0.4,            // both engines past this before take-off thrust is set, so they spool up together
  climbKt: 17,           // above V2 in the climb (the band graded is V2 + 10 to 25)
  engineOutKt: [0, 20],  // above V2 on one engine: the speed it has when clear of the runway, within these
  pitchDeg: 15,          // the attitude rotated to
  groundPitchDeg: 9,     // no higher until the wheels are off: the tail touches at about 11°
  gearS: 1.5,            // s after the positive rate of climb to select the gear up
};

// The overhead panel's flows with the full procedures (js/systems.js), in the checklists' order:
// [switch, position (null: on), what must be true first].
const FLOWS = {
  gate: [
    ['battery'], ['groundPower'], ['irs'], ['fireTest'], ['position'], ['apu'],
    ['apuGen', null, (s) => s.apu.state === 'running'], ['fuelPump1'], ['fuelPump2'], ['hydElec1'], ['hydElec2'], ['apuBleed'], ['beacon'],
  ],
  push: [
    ['start2'], ['lever2', null, (s) => s.eng[1].n2 >= 25],
    ['start1', null, (s) => s.eng[1].phase === 'running'], ['lever1', null, (s) => s.eng[0].n2 >= 25],
  ],
  ready: [
    ['gen1'], ['gen2'], ['probeHeat'], ['windowHeat'], ['apuBleed', 'OFF'], ['pack1'], ['pack2'], ['apu', 'OFF'], ['yawDamper'],
  ],
  runway: [['strobe'], ['landingLights']],
};

export class DeparturePilot {
  /**
   * @param crew what it needs from the rules (js/game.js): { departure() the step the departure is at,
   *   takeoff() the take-off's monitor, systems() the full procedures' systems or null, step() the
   *   step control, set(id, to) a panel switch, control(name, value) announces a control it moved }
   * @param opts { guidance: true } the climb law alone, for the flight director
   */
  constructor(aircraft, crew, { guidance = false } = {}) {
    this.ac = aircraft; this.crew = crew; this.guidance = guidance;
    this.departure = true;           // which demo this is (the autoland has none of it)
    this.phase = 'gate';
    this.t = 0; this.stepPhase = null; this.stepT = 0;
    this.flow = null; this.flowI = 0; this.flowT = 0;
    this.route = taxiRoute(); this.routeI = 0; this.stopped = false;
    this.pitchCmd = 0; this.rolling = false; this.thrustSet = false; this.positive = 0; this.rejecting = false;
    this.climbI = 0; this.outSpeed = null; this.ias = null; this.xw = null;
    this.log = [];
  }

  /** The controls it writes: the aircraft's, or the flight director's copy. */
  target() { return this.inputTarget || this.ac.input; }
  note(msg) { this.log.push({ t: this.t, msg }); }

  update(dt) {
    const st = this.ac.state, T = this.crew.takeoff();
    this.t += dt;
    // the airspeed and the crosswind as a pilot reads them, not each gust
    this.ias = this.ias === null ? st.ias : this.ias + (st.ias - this.ias) * Math.min(1, dt / 1.2);
    this.xw = this.xw === null ? st.crosswind : this.xw + (st.crosswind - this.xw) * Math.min(1, dt / 4);
    if (!T || T.done) return;
    if (this.guidance) { if (!st.onGround && T.started) this.climb(dt, T); return; }
    if (T.started) {
      if (st.onGround && !T.rec.liftoff) this.roll(dt, T);
      else { this.phase = 'climb'; this.climb(dt, T); }
      return;
    }
    const d = this.crew.departure(); if (!d) return;
    if (d.phase !== this.stepPhase) { this.stepPhase = d.phase; this.stepT = 0; }
    this.stepT += dt;
    switch (d.phase) {
      case 'gate':
        this.phase = 'gate';
        if (this.stepT > DEPARTURE.briefS && this.runFlow('gate', dt)) this.crew.step();
        break;
      case 'push': case 'pushed':
        this.phase = 'push';
        if (this.crew.systems()) { if (this.stepT > DEPARTURE.stepS || d.phase === 'pushed') this.runFlow('push', dt); }
        else if (!d.enginesAsked && this.stepT > DEPARTURE.stepS) this.crew.step();
        break;
      case 'ready':
        this.phase = 'ready';
        if (this.stepT > DEPARTURE.stepS && this.runFlow('ready', dt) && this.configure(dt, T) && this.aligned()) this.crew.step();
        break;
      case 'lineup':
        this.phase = 'lineup';
        if (this.configure(dt, T) && this.stepT > DEPARTURE.briefS) this.crew.step();
        break;
      case 'taxi': if (!this.stopped) { this.phase = 'taxi'; this.taxi(dt); this.configure(dt, T); break; }
      // falls through: lined up at the end of the taxi, the same as cleared from the line-up
      case 'cleared': this.setThrust(dt, T); break;
      default: break;
    }
  }

  // ------------------------------------------------------------------ on the stand
  /** Work a flow of panel switches one at a time. Returns true once it is done (at once without the systems). */
  runFlow(name, dt) {
    const sys = this.crew.systems(); if (!sys) return true;
    if (this.flow !== name) { this.flow = name; this.flowI = 0; this.flowT = 0; }
    const F = FLOWS[name];
    if (this.flowI >= F.length) return true;
    this.flowT += dt;
    const [id, to = null, ready = null] = F[this.flowI];
    if (this.flowT < DEPARTURE.switchS || (ready && !ready(sys))) return false;
    if (to !== null || !sys.on(id)) this.crew.set(id, to);
    this.note(`${id} ${to || 'ON'}`);
    this.flowI++; this.flowT = 0;
    return this.flowI >= F.length;
  }
  aligned() { const sys = this.crew.systems(); return !sys || sys.takeoffProblems().length === 0; }

  /** Flaps 5, the trim for them, the autobrake at RTO. Returns true once it is all set. */
  configure(dt, T) {
    const inp = this.target(), st = this.ac.state;
    if (inp.flapIndex < 2) { if (Math.abs(st.flapDeg - AC.flapDetents[inp.flapIndex]) < 0.5) { inp.flapIndex++; this.crew.control('flapsDown', inp.flapIndex); } }
    inp.trim += clamp(T.trim - inp.trim, -AC.controls.trimRateDegPerSec * dt, AC.controls.trimRateDegPerSec * dt);
    if (inp.autobrake !== 5) { inp.autobrake = 5; this.crew.control('autobrake', 5); }
    return !configProblems(st, inp, T.trim).filter((p) => p !== 'PARKING BRAKE').length;
  }

  // ------------------------------------------------------------------ the taxi
  taxi(dt) {
    const st = this.ac.state, inp = this.target(), route = this.route;
    const pr = routeProgress(route, st.x, st.z, this.routeI); this.routeI = pr.i;
    const kt = st.groundSpeed / KTS;
    if (st.surface === 'runway') this.runFlow('runway', dt);
    if (pr.left < 4) {
      // lined up: stop, and hold on the brakes
      inp.throttle = 0; inp.brake = 1; inp.yaw = 0;
      if (st.groundSpeed < 0.2 && this.runFlow('runway', dt)) { this.stopped = true; this.stepT = 0; this.note('lined up'); }
      return;
    }
    // steer for a point ahead on the line, further ahead the faster it rolls
    const look = Math.max(12, st.groundSpeed * 3.5);
    let j = pr.i; while (j < route.length - 1 && route[j].s - route[pr.i].s < look) j++;
    const bearing = Math.atan2(route[j].x - st.x, -(route[j].z - st.z)) / DEG;
    inp.yaw = clamp(wrapDeg(bearing - st.heading / DEG) * DEG * 2.2, -1, 1);
    // 15 kt, 8 kt from 60 m before a turn, slower to the stop on the runway
    let turn = false;
    for (let k = pr.i; k < route.length && route[k].s - route[pr.i].s < 60; k++) if (route[k].turn) turn = true;
    const want = (turn ? TAXI.turnKt : TAXI.straightKt) * (pr.left < 40 ? 0.4 : 1);
    const lever = kt < want - 0.5 ? clamp(0.1 + (want - kt) * 0.04, 0, 0.35) : 0;
    inp.throttle += clamp(lever - inp.throttle, -0.3 * dt, 0.12 * dt);
    inp.brake = kt > want + 1.2 ? clamp((kt - want) * 0.12, 0, 0.45) : 0;
  }

  // ------------------------------------------------------------------ the take-off
  /** Before the roll: part thrust until both engines have spooled up, then take-off thrust. */
  setThrust(dt, T) {
    const st = this.ac.state, inp = this.target();
    this.phase = 'roll';
    if (!this.configure(dt, T) || this.stepT < DEPARTURE.stepS) { inp.brake = st.groundSpeed < 1 ? 1 : 0; return; }
    inp.brake = 0;
    const spooled = st.n1.every((n) => n > DEPARTURE.setN1);
    if (spooled && !this.thrustSet) { this.thrustSet = true; this.crew.control('toga', true); }
    this.levers(this.thrustSet ? T.lever : 0.3, 0.35, dt);
    this.centreline(0);
  }
  levers(to, rate, dt) { const inp = this.target(); inp.throttle += clamp(to - inp.throttle, -rate * dt, rate * dt); }

  /** Keep to the centreline with the rudder; `lead` is the rudder already known to be needed (a failed engine). */
  centreline(lead) {
    const st = this.ac.state, inp = this.target();
    inp.yaw = clamp(lead - this.right() * 0.05 - wrapDeg(st.heading / DEG - RUNWAY.headingDeg) * DEG * 8 - st.r * 3, -1, 1);
    // aileron into the wind, less of it as the speed builds
    inp.roll = clamp(this.xw * 0.02 * (st.ias < 100 ? 1 : 0.5), -0.4, 0.4);
  }
  /** Metres right of the runway's line, looking along a departure from runway 27. */
  right() { return -this.ac.state.z; }

  roll(dt, T) {
    const st = this.ac.state, inp = this.target(), V = T.rec.speeds, failed = st.engineFailed;
    const lead = this.rejecting ? 0 : failed[0] ? 0.6 : failed[1] ? -0.6 : 0;
    if (failed.some(Boolean) && !this.rejecting && !this.decided) {
      this.decided = true;                              // stop before V1, go after it
      if (st.ias < V.v1) { this.rejecting = true; this.rto = inp.autobrake === 5 && st.ias > 90; this.note(`reject at ${st.ias.toFixed(0)} kt`); }
    }
    this.centreline(lead);
    if (this.rejecting) {
      this.phase = 'reject';
      inp.throttle = 0; inp.pitch = 0; inp.speedbrake = 1;
      const kt = st.groundSpeed / KTS;
      inp.reverse = kt > 30; inp.reverseLevel = st.ias > AC.engines.reverseIdleKts ? 1 : 0;
      inp.brake = this.rto && kt > 30 ? 0 : 1;          // RTO brakes to taxi speed, then the pedals
      return;
    }
    this.phase = 'roll';
    this.levers(T.lever, 0.35, dt);
    // the nosewheel held down until VR (a gust can raise the nose early), and VR not taken from one gust
    if (Math.min(st.ias, this.ias + 3) < V.vr && !this.rotating) { inp.pitch = clamp(-st.pitch * 6 - st.q * 2.5, -0.3, 0.1); return; }
    // rotate at 2.5° a second, a little slower on one engine, and hold below the tail-strike attitude until airborne
    if (!this.rotating) { this.rotating = true; this.pitchCmd = 0; }
    const out = failed.some(Boolean);
    this.pitchCmd = Math.min(DEPARTURE.groundPitchDeg, this.pitchCmd + (out ? 2 : 2.5) * dt);
    this.holdPitch(this.pitchCmd);
  }
  holdPitch(deg) { const st = this.ac.state; this.target().pitch = clamp((deg * DEG - st.pitch) * 6 - st.q * 2.5 + 0.1, -1, 1); }

  climb(dt, T) {
    const st = this.ac.state, inp = this.target(), V = T.rec.speeds, aglFt = st.agl / FT, out = st.engineFailed.some(Boolean);
    // pitch for the speed: V2 + 17 to 1000 ft, then the clean speed; V2 to V2 + 20 on one engine
    const clear = st.agl > (out ? 15 : 30);                 // m: clear of the runway before the speed is held
    if (out && (!clear || this.outSpeed === null)) this.outSpeed = clamp(this.ias, V.v2 + DEPARTURE.engineOutKt[0], V.v2 + DEPARTURE.engineOutKt[1]);
    const speed = this.climbSpeed(T);
    // (the attitude that holds it depends on the weight, the flaps and the thrust: the integral finds it)
    if (clear) this.climbI = clamp(this.climbI + (this.ias - speed) * 0.06 * dt, -5, 5);
    const want = clear ? clamp((out ? 9 : DEPARTURE.pitchDeg) + this.climbI + (this.ias - speed) * (out ? 0.4 : 0.5), out ? (aglFt < 400 ? 6 : 3) : 5, out ? 15 : 20)
      : out ? DEPARTURE.groundPitchDeg : DEPARTURE.pitchDeg;
    // the attitude asked for changes at a pilot's pace
    this.pitchCmd += clamp(want - this.pitchCmd, -2 * dt, 2.5 * dt);
    this.holdPitch(this.pitchCmd);

    // the runway's track, corrected gently towards its line
    const trackErr = wrapDeg(st.track / DEG - RUNWAY.headingDeg - clamp(-this.right() * 0.05, -8, 8));
    if (out) {
      const lead = st.engineFailed[0] ? 0.6 : -0.6;
      inp.yaw = clamp(lead - trackErr * DEG * 6 - st.r * 3, -1, 1);
      inp.roll = clamp(-st.roll * 3 - st.p, -1, 1);
    } else {
      const limit = aglFt < 100 ? 5 : 15, bank = clamp(-trackErr * 1.5, -limit, limit) * DEG;
      inp.yaw = 0;
      inp.roll = clamp((bank - st.roll) * 2.2 - st.p * 0.6, -1, 1);
    }
    if (this.guidance) return;                              // the flight director shows an attitude, no more

    // gear up with the positive rate; the flaps on schedule and climb thrust, with both engines
    this.positive = T.rec.positiveT ? this.positive + dt : 0;
    if (inp.gearDown && this.positive > DEPARTURE.gearS) { inp.gearDown = false; this.crew.control('gear', false); }
    if (!out && aglFt >= 1000 && inp.flapIndex > 0 && Math.abs(st.flapDeg - AC.flapDetents[inp.flapIndex]) < 0.5
      && Math.min(st.ias, this.ias) > TAKEOFF.retractMargin * stallSpeed(inp.flapIndex - 1, this.ac.mass) + 3) { inp.flapIndex--; this.crew.control('flapsUp', inp.flapIndex); }
    this.levers(!out && aglFt >= TAKEOFF.thrustReductionFt ? Math.min(T.lever, TAKEOFF.climbLever) : T.lever, 0.15, dt);
  }
  climbSpeed(T) {
    const st = this.ac.state, V = T.speeds;
    return st.engineFailed.some(Boolean) ? this.outSpeed : st.agl / FT >= 1000 ? cleanSpeed(this.ac.mass) : V.v2 + DEPARTURE.climbKt;
  }

  // ------------------------------------------------------------------ what the displays show
  /** The flight mode annunciator: N1 and TO/GA for the take-off (THR HLD from 84 kt), heading and speed in the climb. */
  get fma() {
    const st = this.ac.state, T = this.crew.takeoff(), aglFt = st.agl / FT;
    if (!this.thrustSet || !T || this.rejecting) return { at: '', roll: '', pitch: '' };
    return { at: st.onGround ? (st.ias < 84 ? 'N1' : 'THR HLD') : aglFt < 800 ? 'THR HLD' : 'N1', roll: st.onGround || aglFt < 400 ? '' : 'HDG SEL', pitch: aglFt < 1000 ? 'TO/GA' : 'MCP SPD' };
  }
  /** The mode control panel: V2 for the take-off, then the climb's speed; runway heading; 3000 ft. */
  get mcp() {
    const st = this.ac.state, T = this.crew.takeoff();
    return { spd: !T ? MISSED.speedKts : !st.onGround && st.agl / FT >= 1000 && !st.engineFailed.some(Boolean) ? cleanSpeed(this.ac.mass) : T.speeds.v2, hdg: RUNWAY.headingDeg, alt: MISSED.altFt };
  }
}
