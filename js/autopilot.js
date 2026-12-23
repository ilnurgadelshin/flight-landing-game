// Test pilot / demo autopilot. It flies the ILS to a landing using ONLY the
// same input channels a human uses (pitch, roll, yaw, throttle, flaps, gear,
// speedbrake, brakes, reversers). Used by the automated tests and by the menu's
// autoland demo; a departure's demo is js/departure-pilot.js, which hands over to it
// for the circuit and the landing of a whole flight (joinCircuit).
//
// Its thrust is a 737-style autothrottle (see throttleForSpeed): command speed Vref + the wind
// additive (windAdditive), the speed filtered with the aircraft's inertial acceleration so gusts
// do not reach the levers, and the levers moved by a rate-limited servo that adds thrust faster
// than it takes it off.
//
// When an approach or a landing goes bad it goes around (goAroundReason, GO_AROUND), as Boeing's
// stabilised-approach criteria and rejected-landing guidance ask: TO/GA thrust, the nose up
// towards 15°, flaps 15, the gear up with a positive rate of climb, flaps 5 at 1000 ft and a climb
// to 3000 ft, then radar vectors round a left-hand circuit to a 30° intercept of the localizer
// and another approach. After two go-arounds a crew would divert; the autoland then lands.
import { RUNWAY, KTS, FT, DEG, NM, AIRCRAFT as AC } from './config.js';
import { stallSpeed } from './takeoff.js';
import { MISSED, nextLeg, legSteer, legVector, turnBank } from './nav.js';
import { AUTOTHROTTLE, SpeedMode, retard } from './autothrottle.js';
import { n1ThrustFraction } from './physics/engines.js';

export { AUTOTHROTTLE };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * The approach speed's wind additive (kt) for a reported wind: half the steady headwind component
 * plus the full gust increment, between 5 and 20 kt (no credit for a tailwind).
 */
export function windAdditive(scenario) {
  if (!scenario) return 5;
  const head = scenario.windKts * Math.cos((scenario.windDirDeg - RUNWAY.headingDeg) * DEG);
  return clamp(Math.max(0, head) / 2 + (scenario.gustKts || 0), 5, 20);
}

/**
 * When the autoland goes around. Each limit must hold for a moment (s) so a single gust does not
 * trigger it; the margins are well clear of what the storm's approaches do (test/game.test.mjs).
 */
export const GO_AROUND = {
  gateFt: 1000,         // below it the approach must be stable
  gsDevDeg: 0.7,        // about 2 dots of glideslope, held 3 s (1000–200 ft)
  locDevDeg: 1.25,      // about 1 dot of localizer, held 3 s (1000–200 ft)
  sinkFpm: 1400,        // held 3 s (1000–100 ft)
  slowKts: 5,           // the gust-filtered speed below Vref by this, held 3 s
  fastKts: 15,          // above the approach speed by this, held 5 s below 500 ft
  bankDeg: 15,          // held 1 s below 300 ft
  lateralM: 10,         // off the centreline, held 1 s between 150 and 40 ft
  balloonFt: 12,        // in the flare: climbing back this far above its lowest height
  flareSlowKts: 10,     // in the flare above 15 ft: below Vref by this, held 1 s
  longM: 1000,          // still airborne this far past the threshold: past the touchdown zone
  max: 2,               // go-arounds before the crew would divert; the autoland then lands
  missedAltFt: MISSED.altFt,     // the missed approach altitude, and the circuit's (js/nav.js)
  circuitKts: MISSED.speedKts,   // with flaps 5
};

export class Autopilot {
  constructor(aircraft, opts = {}) {
    this.ac = aircraft;
    this.opts = Object.assign({
      // deliberately-bad behaviours for failure testing
      noGear: false, noFlare: false, noBrakes: false, hardLanding: false, offsetM: 0, noDecrab: false,
      targetSpeedOffset: 0, flareHeight: 9.5, autobrake: 3, useReversers: true, idleAt: 6,
      // go around when the approach or the landing goes bad (the flight director never decides
      // that for the pilot); goAroundsFlown carries the count over a reposition
      goAround: true, goAroundsFlown: 0,
    }, opts);
    this.phase = 'approach';
    this.goArounds = this.opts.goAroundsFlown;
    this.gaPending = false;      // a go-around the game has not announced yet
    this.gaReason = '';
    this.gaHold = {};            // how long each go-around limit has been exceeded (s)
    this.iPitch = 0; this.iRoll = 0;
    this.prevGsDev = 0; this.prevLoc = 0;
    this.flareStartT = -1;
    this.t = 0;
    this.log = [];
  }

  /** Whether it may go around: never with a deliberate mistake to fly (the failure tests), nor after the limit. */
  get canGoAround() {
    const o = this.opts;
    return o.goAround && this.goArounds < GO_AROUND.max && !(o.noGear || o.noFlare || o.hardLanding || o.offsetM || o.noDecrab || o.targetSpeedOffset > 0);
  }

  update(dt) {
    const ac = this.ac, st = ac.state, o = this.opts;
    const inp = this.target();   // a shadow input lets the flight director reuse this law without flying the aircraft
    this.t += dt;
    const agl = st.agl;
    const distThr = st.distToThreshold;  // + before the threshold
    // the steady crosswind, as a pilot feels it (not each gust)
    this.xwF = this.xwF === undefined ? st.crosswind : this.xwF + (st.crosswind - this.xwF) * Math.min(1, dt / 4);

    // ---- go around when the approach or the landing goes bad
    if ((this.phase === 'approach' || this.phase === 'flare') && this.canGoAround) {
      const why = this.goAroundReason(dt);
      if (why) this.goAround(why);
    }

    // ---- configuration schedule (distance/altitude based, like a real crew)
    if (this.phase === 'approach') {
      const vref = st.vref;
      // slow down and configure progressively
      if (distThr < 14 * 1852 && inp.flapIndex < 2) { inp.flapIndex = 2; this.note('flaps 5'); }
      if (distThr < 11 * 1852 && inp.flapIndex < 3 && st.ias < 195) { inp.flapIndex = 3; this.note('flaps 15'); }
      if (distThr < 9.5 * 1852 && !inp.gearDown && !o.noGear && st.ias < 190) { inp.gearDown = true; this.note('gear down'); }
      const oneEngine = !!this.engineOutRudder();       // lands with flaps 15, as a 737 does on one engine
      if (!oneEngine && distThr < 8 * 1852 && inp.flapIndex < 4 && st.ias < (ac.mass > 66000 ? 174 : 170)) { inp.flapIndex = 4; this.note('flaps 30'); }
      // the landing checklist with flaps 30: speedbrake armed, its own autobrake setting (a short
      // final starts with the checklist done, at the runway's autobrake; the autoland sets its own)
      if ((inp.flapIndex >= 4 || (oneEngine && inp.flapIndex === 3 && inp.gearDown)) && !this.checklistDone) { this.checklistDone = true; inp.speedbrakeArmed = true; inp.autobrake = o.autobrake; }
      // approach speed: Vref + the wind additive, as Boeing describes it and airlines fly it: half
      // the reported steady headwind plus the full gust, at least 5 and at most 20 kt; else a
      // schedule by flap
      let target = vref + windAdditive(ac.atmosphere.scenario) + o.targetSpeedOffset;
      if (inp.flapIndex < 4) target = Math.max(target, [210, 190, 180, 160][inp.flapIndex] || 160);
      this.targetIas = target;

      this.trackLocalizer(dt, o.offsetM);

      // ---- vertical: capture the glideslope from below, then track it
      let vsTarget;
      const gsAltErr = st.alt - st.gsAltitude;   // + above the GS
      if (this.phase === 'approach' && st.alt > st.gsAltitude + 30 && distThr > 2000) {
        vsTarget = -900 * 0.00508;   // descend to intercept from above
        this.vMode = 'V/S';
      } else if (gsAltErr < -40 && distThr > 4000) {
        vsTarget = 0; // level, wait for the glideslope
        this.vMode = 'ALT HOLD';
      } else {
        this.vMode = 'G/S';
        vsTarget = this.glidepathVs();
      }
      if (agl < 100 * FT && !o.noFlare && this.pitchAvg !== undefined) {
        // below 100 ft fly the approach's attitude (its average over the last few seconds above
        // 100 ft) with only a small correction for the sink rate, as autoland and pilots do:
        // the gusts near the ground are not chased with the nose
        const want = this.pitchAvg + clamp((vsTarget - st.vs) * 0.4, -1.5, 1.5) * DEG;
        this.pitchForAttitude(Math.max(want, -1 * DEG));
      } else {
        // close to the ground the nose never goes more than 1° below the horizon on a 3° approach
        this.pitchForVs(vsTarget, dt, agl < 200 * FT ? -1 * DEG : -Infinity);
        if (agl >= 100 * FT) {
          const k = Math.min(1, dt / 6);
          if (this.pitchAvg === undefined) { this.pitchAvg = st.pitch; this.pitchInAvg = inp.pitch; }
          this.pitchAvg += (st.pitch - this.pitchAvg) * k; this.pitchInAvg += (inp.pitch - this.pitchInAvg) * k;
        }
      }
      this.throttleForSpeed(target, dt);

      // a steeper approach (tailwind: higher ground speed) needs the flare to start a little higher
      // (the deliberate push into the runway begins at 40 ft)
      const flareH = o.hardLanding ? 40 * FT : o.flareHeight * clamp(Math.abs(st.vs) / 3.7, 0.9, 1.35);
      if (agl < flareH && !o.noFlare) { this.phase = 'flare'; this.flareStartT = this.t; this.flarePitch0 = st.pitch; this.flareVs0 = st.vs; this.flareBias = clamp(inp.pitch, -0.3, 0.3); this.crab0 = st.crabDeg; this.note('flare'); }
      if (o.noFlare && agl < 3) { this.phase = 'rollout'; }
    }

    if (this.phase === 'flare') {
      // exponential flare: sink rate proportional to height, throttles closed, decrab with rudder
      const tf = this.t - this.flareStartT;
      // feed-forward: rotate ~3.5° nose-up over 1.5 s, then trim the sink rate with height
      // ~4 s exponential flare from 30 ft to ~200 fpm at touchdown; never asks for more sink than the approach had
      const vsTarget = o.hardLanding ? -8 : -Math.min(0.6 + agl * 0.42, Math.abs(this.flareVs0 || 3.6));
      const err = vsTarget - st.vs;
      // sinking too fast: raise the nose more; floating or ballooning: ease it a little, but never
      // push it down through the flare attitude (hold it and let the aircraft settle)
      const corr = clamp(err * 1.1, -1.5, 3) * DEG;
      const ff = 3.0 * clamp(Math.abs(this.flareVs0 || 3.7) / 3.7, 0.9, 1.4);
      const ramp = clamp(tf / 1.5, 0, 1);
      let pitchTarget = this.flarePitch0 + ramp * ff * DEG + corr;
      // (the attitude reference: the flare's entry attitude, or the approach's average when a
      // gust had the nose low as the flare began)
      const floor0 = this.pitchAvg === undefined ? this.flarePitch0 : Math.max(this.flarePitch0, this.pitchAvg);
      pitchTarget = Math.max(pitchTarget, floor0 + ramp * 0.5 * ff * DEG);
      // in the last few feet hold the attitude reached (lowering the nose there only drops the
      // wheels onto the runway)
      if (agl < 6 * FT) pitchTarget = Math.max(pitchTarget, st.pitch);
      pitchTarget = Math.min(pitchTarget, this.flarePitch0 + 4.5 * DEG, 6.0 * DEG); // tail-strike protection
      const cmd = (pitchTarget - st.pitch) * 8 - st.q * 1.5 + 0.08 + (this.flareBias || 0);
      inp.pitch = clamp(cmd, -0.3, 0.7);
      if (o.hardLanding) inp.pitch = -0.6;
      // the autothrottle's RETARD: from 27 ft the levers come back to idle, reaching it about as
      // the wheels touch; above 27 ft it still holds the speed, so a gust that balloons the
      // aircraft back up gets thrust again as the speed decays (Boeing: in a balloon hold the
      // attitude and add thrust as needed) instead of an idle float that ends in a drop; and
      // with the speed decayed below Vref the thrust stays in to the ground
      if (o.hardLanding) inp.throttle = 0;
      else if (agl < AUTOTHROTTLE.retardFt * FT) { if (st.ias > st.vref - 5) retard(inp, dt); }
      else this.throttleForSpeed(this.targetIas, dt);
      void tf;
      // decrab with rudder as the wheels near the runway (the crab is gone by 5 ft; a balloon
      // brings it back), and hold the centreline with a wing-low sideslip INTO the steady
      // crosswind (+ = from the right -> right bank) plus drift feedback; the bank comes off
      // towards the ground to keep the engine nacelles clear
      const drift = this.prevLatF === undefined ? 0 : (st.lateralOffset - this.prevLatF) / dt;  // m/s, + = drifting right
      this.prevLatF = st.lateralOffset;
      const aglFt = agl / FT, keep = clamp((aglFt - 5) / 20, 0, 1);
      const crabTarget = (this.crab0 || 0) * keep;
      const bankLimit = (4 + 2 * clamp((aglFt - 5) / 15, 0, 1)) * DEG;
      const bankCmd = o.noDecrab ? 0 : clamp((this.xwF * 0.24 * (1 - keep) - st.lateralOffset * 0.3 - drift * 1.6) * DEG, -bankLimit, bankLimit);
      const rollErrF = bankCmd - st.roll;
      this.iRoll = clamp(this.iRoll + rollErrF * dt * 1.5, -0.3, 0.3);
      inp.roll = clamp(rollErrF * 5 - st.p * 1.5 + this.iRoll, -1, 1);
      inp.yaw = o.noDecrab ? 0 : clamp(this.engineOutRudder() - (st.crabDeg - crabTarget) * 0.12 - st.r * 0.8, -1, 1);
      void vsTarget;
      if (st.onGround && st.mainsOnGround) { this.phase = 'rollout'; this.note('touchdown'); }
      if (st.onGround && this.t - this.flareStartT > 3) this.phase = 'rollout';
    }

    if (this.phase === 'goaround') {
      // TO/GA: the 737's autothrottle in GA mode — the levers full forward until the climb is under
      // way (1500 fpm), then back to a reduced go-around thrust (full thrust would climb at nearly
      // 4000 fpm); the nose up towards 15° (8° until clear of the runway, where more
      // would strike the tail) but never so far that the speed falls below the approach's Vref
      // (Boeing keeps the approach speed: with flaps 15 it has ample margin), wings level on the
      // runway heading, and the gear up with a positive rate of climb
      const spd = this.speedFilter(dt);
      if (st.vs > 1500 * 0.00508) this.gaReduced = true;
      if (st.vs < 300 * 0.00508) this.gaReduced = false;           // not climbing: full thrust again
      const lever = this.gaReduced && !legVector('climb').steep ? 0.85 : 1;          // (between mountains, all of it)
      inp.throttle = clamp(inp.throttle + clamp(lever - inp.throttle, -0.1 * dt, 0.35 * dt), 0, 1);
      this.goAroundPitch(spd, dt);
      if (inp.gearDown && !st.onGround && st.vs > 1.5 && agl > this.gaAgl0 + 10 * FT) { inp.gearDown = false; this.note('gear up'); }
      this.holdHeading(RUNWAY.headingDeg, dt, 15);
      if (agl > 1000 * FT) { this.phase = 'missed'; this.leg = 'climb'; this.iPitch = clamp(inp.pitch, -0.4, 0.4); this.vsCmd = st.vs; this.note('acceleration height: flaps 5, climb to 3000 ft'); }
    }

    if (this.phase === 'missed') {
      // the missed approach, then radar vectors back to the ILS: climb straight ahead, flaps 5 and
      // 180 kt, left turn at 2000 ft to a crosswind leg (180), downwind (090) 4 nm abeam at 3000 ft,
      // base (360) 13 nm out, and a 30° intercept (300) until the localizer is close: then the
      // approach as before (the configuration schedule brings flaps 15, the gear and flaps 30)
      if (inp.flapIndex > 2 && st.ias > 170) { inp.flapIndex = 2; this.note('flaps 5'); }
      // (after a take-off the wing is clean: back to flaps 5 as the speed comes down to the circuit's)
      if (inp.flapIndex < 2 && st.ias < 210 && Math.abs(st.flapDeg - AC.flapDetents[inp.flapIndex]) < 0.5) { inp.flapIndex++; this.note(`flaps ${AC.flapDetents[inp.flapIndex]}`); }
      const to = legVector(this.leg), room = to.altFt * FT - st.alt, spd = Math.max(to.speedKts, Math.ceil(1.28 * stallSpeed(inp.flapIndex, this.ac.mass)));
      // between mountains with full thrust, the pitch holding the speed: as steep as this weight allows
      const steep = to.steep && room > 90 && !st.engineFailed.some(Boolean);
      if (steep) inp.throttle = Math.min(1, inp.throttle + 0.2 * dt); else this.throttleForSpeed(spd, dt);
      // climb at up to 2000 fpm, levelling at 3000 ft; the commanded climb rate changes smoothly
      // (from the go-around's climb), so the nose comes down gently at the acceleration height
      let vsWant = clamp(room * 0.04, -5, 10);
      // (where the speed is going counts, not only where it is: else the climb sags each time it settles)
      const was = this.steepIas === undefined ? st.ias : this.steepIas; this.steepIas = st.ias;
      this.steepAcc = (steep ? this.steepAcc || 0 : 0) + ((st.ias - was) / dt - (this.steepAcc || 0)) * Math.min(1, dt / 1.5);
      if (steep) vsWant = clamp(st.vs + (st.ias + 4 * this.steepAcc - spd) * 0.35, st.ias > 1.16 * stallSpeed(inp.flapIndex, this.ac.mass) ? 9 : 2, Math.max(9, Math.min(18, room * 0.12)));
      // on one engine it climbs with the speed it has to spare
      if (this.engineOutRudder()) vsWant = Math.min(vsWant, clamp((this.speedFilter(0) - (GO_AROUND.circuitKts - 8)) * 0.4, 0, 6));
      this.vsCmd += clamp(vsWant - this.vsCmd, -(steep || room < 90 && to.steep ? 1.4 : 0.6) * dt, (steep ? 1.4 : 0.6) * dt);
      this.pitchForVs(this.vsCmd, dt);
      const next = nextLeg(this.leg, st);
      if (next === 'established') { this.resumeApproach(); return; }
      if (next) { this.leg = next; this.note({ crosswind: 'left turn, crosswind', intercept: 'intercept heading' }[next] || next); }
      this.holdHeading(legSteer(this.leg, st), dt, turnBank());
    }

    if (this.phase === 'rollout') {
      inp.throttle = 0;
      if (!st.onGround) {
        // bounced: hold a 3° attitude and wait for the wheels — never push the nose over
        inp.pitch = clamp((3 * DEG - st.pitch) * 6 - st.q * 1.5 + 0.08, -0.2, 0.6);
      } else if (st.groundSpeed > 30) {
        inp.pitch = clamp(inp.pitch - dt * 0.35, -0.15, 1); // lower the nose gently
      } else inp.pitch = 0;
      inp.roll = clamp(-st.roll * 3, -1, 1);
      // steer along the centreline with rudder / nose-wheel steering
      const driftG = (st.lateralOffset - (this.prevLat === undefined ? st.lateralOffset : this.prevLat)) / dt; // + = drifting right
      this.prevLat = st.lateralOffset;
      inp.yaw = clamp(-st.lateralOffset * 0.05 - driftG * 0.12 - st.crabDeg * 0.15, -1, 1);
      // reverse: max reverse to 60 kt (the "sixty knots" call), reverse idle below it, stowed by
      // 30 kt ground speed; less reverse thrust at low speed keeps the exhaust from being blown
      // back into the inlets and debris from being thrown up
      if (o.useReversers && st.groundSpeed > 30 * KTS) inp.reverse = true; else inp.reverse = false;
      if (st.groundSpeed < 30 * KTS && inp.reverse) inp.reverse = false;
      // (reverse idle from the first time through 60 kts: a gust that lifts the airspeed back above
      // it does not bring max reverse back)
      if (st.ias <= AC.engines.reverseIdleKts) this.reverseIdle = true;
      inp.reverseLevel = this.reverseIdle ? 0 : 1;
      // braking: as a crew does, the autobrake to taxi speed, then the pedals (which disarm it) to
      // the stop; with no autobrake set, the pedals from touchdown
      if (o.noBrakes) inp.brake = 0;
      else if (inp.autobrake > 0 && st.groundSpeed > 30 * KTS) inp.brake = 0;
      else inp.brake = st.groundSpeed > 1 ? 0.8 : 1;
      if (st.groundSpeed < 0.5) { this.phase = 'stopped'; }
    }
  }

  /**
   * Why the approach or the landing has gone bad, or ''. Called every step in the approach and the
   * flare; the limits are GO_AROUND's. Nothing counts once the wheels have touched: from then on
   * the landing is committed.
   */
  goAroundReason(dt) {
    const st = this.ac.state, G = GO_AROUND, h = this.gaHold, aglFt = st.agl / FT;
    if (st.onGround || this.ac.touchdown) return '';
    const held = (key, cond, secs) => { h[key] = cond ? (h[key] || 0) + dt : 0; return h[key] >= secs; };
    this.gaVs = this.gaVs === undefined ? st.vs : this.gaVs + (st.vs - this.gaVs) * Math.min(1, dt / 2);
    const spd = this.at ? this.at.speed : st.ias, vref = st.vref;
    if (this.phase === 'approach' && aglFt < G.gateFt) {
      if (held('gs', aglFt > 200 && Math.abs(st.gsDev) > G.gsDevDeg, 3)) return 'unstable approach: off the glideslope';
      if (held('loc', aglFt > 200 && Math.abs(st.locDev) > G.locDevDeg, 3)) return 'unstable approach: off the localizer';
      if (held('sink', aglFt > 100 && -this.gaVs > G.sinkFpm * 0.00508, 3)) return 'unstable approach: sink rate';
      if (held('slow', spd < vref - G.slowKts, 3)) return 'speed below Vref';
      if (held('fast', aglFt < 500 && spd > (this.targetIas || vref + 5) + G.fastKts, 5)) return 'unstable approach: speed high';
      if (held('bank', aglFt < 300 && Math.abs(st.roll) > G.bankDeg * DEG, 1)) return 'bank angle near the ground';
      if (held('lat', aglFt < 150 && aglFt > 40 && Math.abs(st.lateralOffset) > G.lateralM, 1)) return 'not lined up with the runway';
    }
    if (this.phase === 'flare') {
      this.flareMinAgl = Math.min(this.flareMinAgl === undefined ? aglFt : this.flareMinAgl, aglFt);
      if (aglFt - this.flareMinAgl > G.balloonFt) return 'balloon in the flare';
      if (held('flareSlow', aglFt > 15 && spd < vref - G.flareSlowKts, 1)) return 'speed decaying in the flare';
      if (aglFt > 3 && st.alongRunway > G.longM) return 'long landing: floated past the touchdown zone';
    }
    return '';
  }

  /** Go around: TO/GA, flaps 15, speedbrakes and autobrake off (the flying is in update's 'goaround' phase). */
  goAround(reason) {
    const st = this.ac.state, inp = this.target();
    this.goArounds++;
    this.gaReason = reason; this.gaPending = true;
    this.phase = 'goaround'; this.gaAgl0 = st.agl; this.gaPitch = st.pitch; this.iHold = undefined; this.gaVref = st.vref; this.gaReduced = false;
    this.gaHold = {}; this.flareMinAgl = undefined;
    inp.flapIndex = Math.min(inp.flapIndex, 3);
    inp.speedbrakeArmed = false; inp.speedbrake = 0; inp.autobrake = 0; inp.reverse = false; inp.brake = 0; this.checklistDone = false;
    this.note(`go-around: ${reason}`);
  }

  /** On its way in up the valley, not going round. */
  get arriving() { return this.phase === 'missed' && (this.leg === 'arrival' || this.leg === 'join'); }
  /** After a take-off: the climb goes on into the circuit, as the missed approach's does. `leg`: begin with that one. */
  joinCircuit(leg = 'climb') {
    const st = this.ac.state, inp = this.target();
    this.phase = 'missed'; this.leg = leg; this.vsCmd = st.vs; this.iPitch = clamp(inp.pitch, -0.4, 0.4);
    this.note(leg === 'climb' ? 'joining the circuit after take-off' : 'up the valley');
    return this;
  }

  /**
   * Track the extended centreline (+ optional deliberate offset, m) using the lateral offset and its
   * rate (like a localizer whose gain is normalised by distance).
   */
  trackLocalizer(dt, offsetM = 0) {
    const st = this.ac.state, agl = st.agl, distThr = st.distToThreshold;
    const latErr = st.lateralOffset - offsetM;              // m, + = right of the desired line
    const latRate = this.prevLat0 === undefined ? 0 : (latErr - this.prevLat0) / dt; this.prevLat0 = latErr;
    const offsetDeg = Math.atan2(offsetM, Math.max(distThr + RUNWAY.length + 300, 200)) / DEG;
    const locErr = st.locDev - offsetDeg;
    const locRate = (locErr - this.prevLoc) / dt; this.prevLoc = locErr;
    // far out: localizer angle; inside 2 nm: direct offset + drift (the loc gets over-sensitive near the antenna)
    let trackCmdDeg = clamp(-locErr * 8 - locRate * 3.0, -25, 25);
    if (distThr < 2 * 1852) trackCmdDeg = clamp(-(latErr * 0.09 + latRate * 1.3), -12, 12);
    // (on one engine, what the bank below leaves of a steady offset)
    this.iLat = this.engineOutRudder() && distThr < 5 * 1852 ? clamp((this.iLat || 0) - latErr * 0.003 * dt, -2, 2) : 0;
    trackCmdDeg += this.iLat;
    const rwyHdg = RUNWAY.headingDeg;
    const trackErr = ((st.track / DEG - (rwyHdg + trackCmdDeg)) + 540) % 360 - 180;
    const bankLimit = agl < 150 ? 8 : (agl < 400 ? 14 : Math.abs(trackErr) > 12 && distThr > 5 * 1852 ? Math.max(20, turnBank() > 25 ? turnBank() : 0) : 20);   // gentle near the ground; the turn on to it between mountains as steep as the others
    this.rollTo(clamp(-trackErr * 1.5, -bankLimit, bankLimit), dt);
  }

  /** The vertical speed (m/s) that flies the glidepath: its descent rate, corrected towards the glideslope. */
  glidepathVs() {
    const st = this.ac.state;
    // (the correction fades out from 150 ft to 50 ft, where the beam is too sensitive to chase)
    const gsVs = -st.groundSpeed * Math.tan(RUNWAY.glideslopeDeg * DEG), gsGain = clamp((st.agl - 50 * FT) / (100 * FT), 0, 1);
    return gsVs - clamp((st.alt - st.gsAltitude) * 0.12, -4, 4) * gsGain;
  }

  /** Back on the localizer after the circuit: the approach again, with its laws' memories cleared. */
  resumeApproach() {
    const st = this.ac.state;
    this.phase = 'approach'; this.leg = null;
    this.pitchAvg = undefined; this.pitchInAvg = undefined;
    this.prevLoc = st.locDev; this.prevLat0 = undefined; this.prevLat = undefined; this.prevLatF = undefined;
    this.gaHold = {}; this.gaVs = undefined; this.flareMinAgl = undefined; this.crab0 = undefined;
    this.note('localizer intercept: another approach');
  }

  /** Fly a heading (deg) with a bank of up to `bankLimitDeg` (the missed approach and the circuit). */
  holdHeading(hdgDeg, dt, bankLimitDeg) {
    const err = ((hdgDeg - this.ac.state.heading / DEG) + 540) % 360 - 180;     // + = turn right
    this.rollTo(clamp(err * 1.2, -bankLimitDeg, bankLimitDeg), dt);
  }

  /** Roll to a bank (deg, + = right) and hold it, with the lean and the rudder a failed engine needs. (The flare's own law is quicker.) */
  rollTo(bankDeg, dt) {
    const st = this.ac.state, inp = this.target(), rollErr = (bankDeg + this.engineOutBank()) * DEG - st.roll;
    this.iRoll = clamp(this.iRoll + rollErr * dt * 0.5, -0.3, 0.3);
    inp.roll = clamp(rollErr * 2.2 - st.p * 0.6 + this.iRoll, -1, 1);
    inp.yaw = this.engineOutRudder();         // coordinated: the yaw damper handles the rest
  }

  /** The rudder that balances the live engine after a failure: with its thrust, less of it at a higher speed. */
  engineOutRudder() {
    const st = this.ac.state, F = st.engineFailed;
    if (!F || F[0] === F[1]) return 0;
    const v = 145 / Math.max(st.ias, 100);
    return (F[0] ? 1 : -1) * clamp(0.6 * n1ThrustFraction(st.n1[F[0] ? 1 : 0]) * v * v, 0, 0.8);
  }

  /** The bank (deg) towards the live engine that flies straight with that rudder held. */
  engineOutBank() { return this.engineOutRudder() * 7; }

  /** The go-around's attitude, for the filtered speed `spd` (kt). */
  goAroundPitch(spd, dt) {
    const st = this.ac.state, agl = st.agl;
    // rotate at up to 3°/s towards 15°; once climbing, pitch for the go-around speed (Vref + 15),
    // as the 737's flight director does, while the thrust holds the climb rate
    const cap = (agl < 25 * FT ? 8 : 15) * DEG;
    const was = this.gaPitch;
    if (st.vs > 500 * 0.00508) this.gaPitch += clamp((spd - (this.gaVref + 15)) * 0.4, -2, 2) * DEG * dt;
    else this.gaPitch += clamp((cap - this.gaPitch) * 0.8, 0, 3 * DEG) * dt;
    // (between mountains it goes on climbing while it gains the speed: never flatter than 8°)
    this.gaPitch = clamp(this.gaPitch, legVector('climb').steep ? Math.max(0, Math.min(was, 8 * DEG, cap)) : 0, cap);
    this.pitchHold(this.gaPitch - clamp((this.gaVref - spd) * 0.8, 0, 12) * DEG, dt);
  }

  /** Hold a pitch attitude with a proportional-integral law (the go-around: thrust, flaps and speed all change). */
  pitchHold(pitchTarget, dt) {
    const st = this.ac.state, inp = this.target();
    const err = pitchTarget - st.pitch;
    if (this.iHold === undefined) this.iHold = inp.pitch;
    this.iHold = clamp(this.iHold + err * dt * 2, -0.7, 0.7);
    inp.pitch = clamp(this.iHold + err * 5 - st.q * 3, -0.8, 0.8);
  }

  /**
   * The flight mode annunciator as a 737's shows the autoland: autothrottle, roll and pitch modes.
   * LOC and G/S on the approach (LNAV and VNAV PTH where the ILS is not received yet); TO/GA in
   * the go-around; HDG SEL with V/S, ALT ACQ and ALT HOLD at 3000 ft in the circuit.
   */
  get fma() {
    const st = this.ac.state, at = this.atMode;
    if (this.phase === 'goaround') return { at, roll: 'TO/GA', pitch: 'TO/GA' };
    if (this.phase === 'missed') {
      // the climb is flown as a vertical speed that eases off into the level-off at 3000 ft
      const err = Math.abs(legVector(this.leg).altFt * FT - st.alt);
      return { at, roll: 'HDG SEL', pitch: err < 60 * FT ? 'ALT HOLD' : (err < 400 * FT ? 'ALT ACQ' : 'V/S') };
    }
    if (this.phase === 'approach') {
      // what the receiver has: outside the localizer's coverage (the full approach's first miles) the
      // route is flown in LNAV, and the glidepath beyond the glideslope's 10 nm in VNAV PTH
      const ils = st.ils, v = this.vMode || 'G/S';
      return { at, roll: !ils || ils.locValid ? 'LOC' : 'LNAV', pitch: v === 'G/S' && ils && !ils.gsValid ? 'VNAV PTH' : v };
    }
    if (this.phase === 'flare') return { at, roll: 'LOC', pitch: 'FLARE' };
    return { at, roll: 'ROLLOUT', pitch: '' };
  }

  /** What the autoland has set on the mode control panel: speed (kt), heading and altitude (ft). */
  get mcp() {
    const st = this.ac.state;
    const spd = this.phase === 'goaround' ? this.gaVref + 15 : this.phase === 'missed' ? legVector(this.leg).speedKts : (this.targetIas || st.vref + 5);
    const hdg = this.phase === 'missed' ? Math.round(legSteer(this.leg, st)) % 360 || 360 : RUNWAY.headingDeg;
    return { spd: Math.round(spd), hdg, alt: this.phase === 'missed' ? legVector(this.leg).altFt : MISSED.altFt };
  }

  /** The autothrottle's mode as a 737's flight mode annunciator shows it. */
  get atMode() {
    const st = this.ac.state;
    if (this.phase === 'goaround') return 'GA';
    if (this.phase === 'missed') return 'MCP SPD';
    if (this.phase === 'approach') return 'MCP SPD';
    if (this.phase === 'flare' && !st.onGround) return st.agl < 27 * FT ? 'RETARD' : 'MCP SPD';
    return 'ARM';
  }

  /** The controls this autopilot writes: the aircraft's, or the flight director's shadow copy. */
  target() { return this.inputTarget || this.ac.input; }

  pitchForVs(vsTarget, dt, minPitch = -Infinity) {
    const st = this.ac.state, inp = this.target();
    const err = vsTarget - st.vs;   // m/s
    this.iPitch = clamp(this.iPitch + err * dt * 0.02, -0.4, 0.4);
    // pitch input: proportional on VS error, damping on pitch rate
    let cmd = err * 0.10 + this.iPitch - st.q * 3.0;
    // an attitude floor: below it, pull back towards it instead
    if (st.pitch < minPitch + 0.5 * DEG) cmd = Math.max(cmd, (minPitch + 0.5 * DEG - st.pitch) * 8 - st.q * 1.5);
    inp.pitch = clamp(cmd, -0.7, 0.7);
  }

  /** Hold a pitch attitude, from the elevator the vertical speed law used on the approach. */
  pitchForAttitude(pitchTarget) {
    const st = this.ac.state, inp = this.target();
    inp.pitch = clamp(this.pitchInAvg + (pitchTarget - st.pitch) * 8 - st.q * 1.5, -0.7, 0.7);
  }

  /**
   * The autothrottle's speed mode, as a 737's works.
   *  - The speed it controls is the indicated airspeed blended with the aircraft's inertial
   *    acceleration along its path (a complementary filter): a gust that changes the airspeed for
   *    a few seconds barely moves it, a real change of speed shows at once. Airspeed alone would
   *    have the levers chase every gust (in the storm the airspeed changes by several kt/s).
   *  - A servo moves the levers at a limited rate, adding thrust twice as fast as it takes it off:
   *    in gusts the average thrust, and so the average speed, stays a little above the command
   *    speed (Boeing's gust protection with the autothrottle engaged).
   * Pilots flying by hand in turbulence do the same: set the thrust, do not chase the airspeed,
   * correct only its trend.
   */
  throttleForSpeed(targetKts, dt) { this.speedMode().hold(this.target(), this.ac.state, targetKts, dt); }

  /** The speed the autothrottle sees: airspeed blended with the inertial acceleration (js/autothrottle.js). */
  speedFilter(dt) { return this.speedMode().filter(this.ac.state, dt); }
  speedMode() { return this.at || (this.at = new SpeedMode(this.ac.state.ias)); }

  note(msg) { this.log.push({ t: this.t, msg }); }
}
