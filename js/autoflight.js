// The player's autopilot, worked as a 737's is on its mode control panel (MCP): a speed, a heading and an
// altitude to fly, and APP to follow the ILS. Pure rules (no DOM, no sound). js/flightcontrols.js runs it
// before every physics step; js/game.js passes on the player's actions and what it reports; js/mcp-panel.js
// is the panel on the screen.
//
// It flies with the autoland's own laws (js/autopilot.js: headings, vertical speed, localizer, glidepath, the
// go-around's attitude) through the same controls a pilot has, and the player's autothrottle
// (js/autothrottle.js) does the speed. What it adds is the modes, as the flight mode annunciator names them:
//
//   roll    HDG SEL   the selected heading, 25° of bank          LOC      the localizer, once captured
//   pitch   LVL CHG   climb thrust or idle, the nose holds the speed, to the selected altitude
//           V/S       a small change of altitude: 1000 fpm, the thrust holds the speed
//           ALT ACQ, ALT HOLD   levelling off, level             G/S      the glidepath, once captured
//           TO/GA     a go-around, to 1000 ft; then the selected heading and altitude again
//
// Simplified from the aircraft: one autopilot instead of two, no VNAV or LNAV, no vertical speed wheel, and it
// uses the rudder after an engine failure. As with a single autopilot the landing is the pilot's: it follows the ILS
// to 100 ft and lets go there if it has not been switched off.
import { RUNWAY, FT, DEG, AIRCRAFT as AC } from './config.js';
import { Autopilot } from './autopilot.js';
import { turnBank, legVector } from './nav.js';
import { SpeedMode, commandSpeed } from './autothrottle.js';
import { TAKEOFF, stallSpeed } from './takeoff.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (d) => ((d + 540) % 360 + 360) % 360 - 180;
const FPM = 0.00508;

export const AUTOFLIGHT = {
  engageFt: 400,            // above the ground, after a take-off or anywhere else
  engageBank: 35, engagePitch: 20,   // deg: no further from level than this
  minimumsFt: 200,          // the decision height: the pilot takes over
  offFt: 100,               // and here it lets go
  bankDeg: 25, bankRate: 5,          // deg, deg/s: into and out of a turn
  vsRate: 0.8,              // m/s²: how quickly it changes the climb or the descent
  climbFpm: 3000, descendFpm: 2400,  // no steeper than this in LVL CHG (a light aircraft's thrust is eased for it)
  smallFt: 1100, smallFpm: 1000,     // a change of altitude up to this is flown as a vertical speed
  // the panel's steps and limits
  spd: { step: 5, max: 250 }, hdg: { step: 10 }, alt: { step: 500, min: 500, max: 10000 },
};

export class Autoflight extends Autopilot {
  /** @param at the player's autothrottle, which it engages and gives its thrust modes */
  constructor(aircraft, at) {
    super(aircraft, { goAround: false });
    this.athr = at; this.engaged = false; this.events = [];
    this.playerYaw = 0;                       // the pedals stay the player's
    this.autoSpeed = commandSpeed;            // the speed when none is selected (js/game.js: a take-off's own)
    this.takeoffLever = () => null;           // the thrust of a take-off still under way
    this.powered = () => true;                // the aircraft's electrical power, where its systems are modelled
    this.clear();
  }

  clear() {
    this.roll = ''; this.pitchMode = ''; this.approach = false;     // approach: APP pressed: LOC and G/S armed or flown
    this.hdg = RUNWAY.headingDeg; this.alt = 3000; this.spdSel = null;   // spdSel null: the flaps' own speed
    this.bank = 0; this.vsCmd = 0; this.inPitch = 0; this.flapIndex = null; this.told = {};
  }

  // ------------------------------------------------------------------ on and off
  /** Why it cannot be engaged now, or ''. */
  get refusal() {
    const st = this.ac.state, A = AUTOFLIGHT;
    if (st.onGround || st.agl < A.engageFt * FT) return `it engages in flight, from ${A.engageFt} ft`;
    if (!this.powered()) return 'no electrical power';
    if (Math.abs(st.roll) > A.engageBank * DEG || Math.abs(st.pitch) > A.engagePitch * DEG) return 'level the wings first';
    if (st.stallWarning) return 'too slow: lower the nose first';
    return '';
  }

  /** On the ILS already: within the needles of both, towards the runway. */
  get onIls() {
    const st = this.ac.state, I = st.ils;
    return !!I && I.locValid && I.gsValid && Math.abs(I.locDev) < 1 && Math.abs(I.gsDev) < 0.5 && Math.abs(wrap(st.heading / DEG - RUNWAY.headingDeg)) < 30;
  }

  /**
   * Engage: on the ILS it takes the approach; otherwise it keeps the heading, and the altitude, or the
   * one a climb or a descent is on its way to (`towardsFt`). Returns whether it engaged.
   */
  engage(towardsFt = null) {
    if (this.engaged || this.refusal) return false;
    const st = this.ac.state, inp = this.ac.input;
    this.clear(); this.engaged = true; this.flapIndex = inp.flapIndex;
    // from the controls as they are: the bank, the climb, and the elevator the pilot is holding
    this.bank = st.roll / DEG; this.vsCmd = st.vs; this.inPitch = inp.pitch;
    this.iPitch = clamp(inp.pitch, -0.4, 0.4); this.iRoll = 0; this.at = new SpeedMode(st.ias);
    this.prevLoc = st.locDev; this.prevLat0 = undefined; this.iLat = 0;
    this.hdg = Math.round(((st.heading / DEG) % 360 + 360) % 360) % 360 || 360;
    this.setRoll('HDG SEL');
    if (this.onIls) { this.approach = true; this.setRoll('LOC'); this.setPitch('G/S'); }
    else { this.setAltitude(towardsFt ?? Math.round(st.alt / FT / 100) * 100); }
    if (!this.athr.engaged) this.athr.engage(st);
    this.events.push({ type: 'on' });
    return true;
  }

  /** Switch off, or let go, for a reason ('' : the pilot switched it off, 'manual': took the controls). Returns whether it was on. */
  disengage(reason = '') {
    if (!this.engaged) return false;
    // the elevator it was holding goes to the stabiliser, so the nose stays where it is
    this.toTrim(this.inPitch); this.ac.input.pitch = 0;
    this.engaged = false; this.setThrust(null); this.athr.selected = null; this.athr.quick = false;
    this.roll = this.pitchMode = ''; this.approach = false;
    this.events.push({ type: 'off', reason });
    return true;
  }
  toTrim(pitch) { const inp = this.ac.input, max = AC.controls.maxTrimDeg; inp.trim = clamp(inp.trim + pitch * AC.controls.maxElevatorDeg, -max, max); }

  // ------------------------------------------------------------------ the panel
  /** The speeds it may be asked for with the flaps as they are (kt). */
  get speedRange() {
    const inp = this.ac.input, i = inp.flapIndex;
    return { min: Math.ceil(1.25 * stallSpeed(i, this.ac.mass)), max: Math.min(AUTOFLIGHT.spd.max, AC.flaps.vfe[i] - 5) };
  }
  /** The speed it flies (kt): the selected one, or the flaps' own, never slower or faster than the flaps allow. */
  get speed() { const r = this.speedRange, inp = this.ac.input; return Math.round(clamp(this.spdSel ?? this.autoSpeed(inp, this.ac.state), r.min, Math.max(r.min, r.max))); }

  /** Turn a selector by `n` steps: 'spd', 'hdg' or 'alt'. */
  turn(what, n) {
    const S = AUTOFLIGHT[what], step = S.step, at = what === 'spd' ? this.speed : this[what];
    // to the next round figure, then in whole steps
    const to = n > 0 ? (Math.floor(at / step + 1e-6) + n) * step : (Math.ceil(at / step - 1e-6) + n) * step;
    this.set(what, to);
  }
  /** Set a window: a speed (null: the flaps' own), a heading (deg), an altitude (ft). */
  set(what, to) {
    if (what === 'spd') { const r = this.speedRange; this.spdSel = to === null ? null : clamp(to, r.min, r.max); }
    else if (what === 'hdg') { this.hdg = ((Math.round(to) - 1) % 360 + 360) % 360 + 1; if (this.roll === 'LOC') this.leaveApproach(); }
    else this.setAltitude(to);
  }
  setAltitude(ft) {
    const A = AUTOFLIGHT.alt, st = this.ac.state;
    const was = this.alt; this.alt = clamp(Math.round(ft / 100) * 100, A.min, A.max);
    if (this.alt === was && this.pitchMode && this.pitchMode !== 'TO/GA' && this.pitchMode !== 'G/S') return;   // on its way there already
    // on the glidepath it is the altitude for a go-around; in one, what follows it
    if (this.pitchMode === 'G/S' || this.pitchMode === 'TO/GA') return;
    const off = Math.abs(this.alt * FT - st.alt);
    this.setPitch(off < 15 && Math.abs(st.vs) < 1.5 ? 'ALT HOLD' : off <= AUTOFLIGHT.smallFt * FT ? 'V/S' : 'LVL CHG');
  }

  /** APP: arm the localizer and the glideslope, or give them up again. */
  toggleApproach() { if (this.approach) this.leaveApproach(); else { this.approach = true; this.events.push({ type: 'armed' }); } return this.approach; }
  leaveApproach() {
    this.approach = false;
    if (this.roll === 'LOC') { this.setRoll('HDG SEL'); }
    if (this.pitchMode === 'G/S') { this.setPitch('ALT HOLD'); this.alt = Math.round(this.ac.state.alt / FT / 100) * 100; this.setAltitude(this.alt); }
  }

  /** TO/GA pressed: it flies the go-around, on the runway's heading, towards `ft`. */
  goAround(ft) {
    if (!this.engaged) return;
    const st = this.ac.state;
    this.approach = false; this.hdg = RUNWAY.headingDeg; this.alt = ft; this.spdSel = null;
    this.setRoll('HDG SEL'); this.setPitch('TO/GA'); this.setThrust(null);
    this.gaVref = st.vref; this.gaPitch = st.pitch; this.iHold = undefined;
  }

  setRoll(mode) { if (this.roll === mode) return; this.roll = mode; this.prevLoc = this.ac.state.locDev; this.prevLat0 = undefined; this.iLat = 0; this.events.push({ type: 'mode', axis: 'roll', mode }); }
  setPitch(mode) {
    if (this.pitchMode === mode) return;
    // from the go-around's attitude law back to the climb rate's
    if (this.pitchMode === 'TO/GA') { this.iPitch = clamp(this.inPitch, -0.4, 0.4); this.vsCmd = this.ac.state.vs; }
    this.pitchMode = mode; this.events.push({ type: 'mode', axis: 'pitch', mode });
  }
  /** The autothrottle's part in a level change: thrust set, not a speed held. */
  setThrust(fixed) { this.athr.setFixed(fixed, this.ac.state); }

  // ------------------------------------------------------------------ flying
  update(dt) {
    if (!this.engaged) return;
    const st = this.ac.state, inp = this.ac.input, A = AUTOFLIGHT;
    this.t += dt;
    if (st.onGround) { this.disengage('landed'); return; }
    if (!this.powered()) { this.disengage('power'); return; }
    if (st.stallWarning && st.agl > 30 * FT && (this.stallT = (this.stallT || 0) + dt) > 1) { this.disengage('stall'); return; }
    if (!st.stallWarning) this.stallT = 0;
    if (st.agl < A.offFt * FT && st.vs < 0 && this.pitchMode !== 'TO/GA') { this.disengage('low'); return; }
    if (this.approach && this.pitchMode === 'G/S' && st.agl < A.minimumsFt * FT && !this.told.minimums) { this.told.minimums = true; this.events.push({ type: 'minimums' }); }
    // the flaps moved: back to their own speed
    if (inp.flapIndex !== this.flapIndex) { this.flapIndex = inp.flapIndex; this.spdSel = null; }
    this.athr.selected = this.speed; this.athr.quick = this.pitchMode === 'ALT ACQ';
    const spd = this.speedFilter(dt);

    if (this.approach) this.capture();
    if (this.roll === 'LOC') { this.trackLocalizer(dt); this.bank = st.roll / DEG; } else this.holdHeading(this.hdg, dt, Math.max(A.bankDeg, turnBank()));
    inp.yaw = clamp(inp.yaw + this.playerYaw, -1, 1);
    this.flyPitch(dt, spd);

    // the elevator held for long goes to the stabiliser (a 737's autopilot trims as it flies)
    this.inPitch += (inp.pitch - this.inPitch) * Math.min(1, dt / 1.5);
    const move = clamp(this.inPitch * AC.controls.maxElevatorDeg / 3, -0.6, 0.6) * dt, eq = move / AC.controls.maxElevatorDeg;
    this.toTrim(eq); this.inPitch -= eq; this.iPitch -= eq; if (this.iHold !== undefined) this.iHold -= eq;
  }

  /** The localizer and the glideslope are taken as the aircraft comes to them. */
  capture() {
    const st = this.ac.state, I = st.ils;
    if (this.roll !== 'LOC' && I && I.locValid) {
      const cut = Math.abs(wrap(st.track / DEG - RUNWAY.headingDeg)), lat = I.lateral, v = st.groundSpeed;
      // early by what the turn on to it takes; closing on it, or as good as there
      const lead = v * v / (9.81 * Math.tan(20 * DEG)) * (1 - Math.cos(Math.min(cut, 90) * DEG)) + 180;
      const closing = Math.sign(lat) * Math.sin(wrap(st.track / DEG - RUNWAY.headingDeg) * DEG) < 0;
      // (or near it on about its course, even if a crosswind is taking it away)
      if ((cut < 100 && closing && Math.abs(lat) < lead) || (cut < 40 && Math.abs(I.locDev) < 1)) this.setRoll('LOC');
    }
    // from below in level flight, or from above in a descent
    if (this.roll === 'LOC' && this.pitchMode !== 'G/S' && I && I.gsValid && Math.abs(st.alt - st.gsAltitude) < 40 && Math.abs(I.locDev) < 2.5) { this.setPitch('G/S'); this.setThrust(null); }
    // lost behind the antenna or out of reach
    if (this.roll === 'LOC' && !(I && I.locValid)) this.leaveApproach();
  }

  flyPitch(dt, spd) {
    const st = this.ac.state, A = AUTOFLIGHT, err = this.alt * FT - st.alt, up = err > 0;
    if (this.pitchMode === 'TO/GA') {
      this.goAroundPitch(spd, dt);
      // (between mountains the climb goes on as steeply through the first turn)
      if (st.agl > 1000 * FT && (!legVector('climb').steep || st.alt > 2500 * FT || Math.abs(this.alt * FT - st.alt) < 300 * FT)) { this.pitchMode = ''; this.iPitch = clamp(this.inPitch, -0.4, 0.4); this.vsCmd = st.vs; this.athr.backToSpeed(st); this.setAltitude(this.alt); }
      return;
    }
    let want;
    if (this.pitchMode === 'G/S') want = this.glidepathVs();
    else if (this.pitchMode === 'ALT HOLD') want = clamp(err * 0.08, -3, 3);
    else {
      // levelling off: the climb or the descent fades with the height left, over about 17 s
      const fade = Math.abs(err) * 0.06 + 0.3;
      if (this.pitchMode === 'LVL CHG') {
        // climb thrust, or idle; the nose holds the speed: the acceleration it wants, by what a change of
        // the climb rate does to it (1 m/s of climb costs about 0.2 kt/s)
        want = this.lvl ?? st.vs;
        const e = spd - this.speed, accel = clamp(-e * 0.12, -1.2, 1.2);
        want += clamp((this.at.accel - accel) * 1.7, -1.6, 1.6) * dt;
        const slow = e < -8 && this.at.accel < 0.2, floor = this.speedRange.min + 3 > spd ? -3 : slow ? 0 : 300 * FPM;
        want = up ? clamp(want, floor, A.climbFpm * FPM) : clamp(want, -A.descendFpm * FPM, -300 * FPM);
        // in the climbing turns between mountains the speed has the first word at once (as in js/autopilot.js)
        if (up && legVector('climb').steep && err > 90) want = clamp(st.vs + (st.ias + 4 * this.at.accel - this.speed) * 0.35, spd > this.speedRange.min ? 1200 * FPM : 0, A.climbFpm * 1.25 * FPM);
        this.lvl = want;
      } else want = (up ? 1 : -1) * A.smallFpm * FPM;
      if (Math.abs(want) > fade) { want = Math.sign(want) * fade; if (this.pitchMode !== 'ALT ACQ') this.setPitch('ALT ACQ'); }
      if (this.pitchMode === 'ALT ACQ') { want = Math.sign(err) * Math.min(fade, Math.max(Math.abs(this.vsCmd), 2)); if (Math.abs(err) < 12) this.setPitch('ALT HOLD'); }
    }
    if (this.pitchMode !== 'LVL CHG') this.lvl = null;
    // the thrust that goes with it
    if (this.pitchMode === 'LVL CHG' && up) this.ease = clamp((this.ease || 0) + (spd - this.speed > 3 && this.lvl >= A.climbFpm * FPM - 0.01 ? 0.03 : spd < this.speed + 1 ? -0.03 : 0) * dt, 0, 0.4); else this.ease = 0;
    if (this.pitchMode === 'LVL CHG') this.setThrust(up ? { mode: 'N1', lever: legVector('climb').steep && Math.abs(this.bank) > 15 && st.alt < 3500 * FT ? 1 : this.climbThrust() - this.ease } : { mode: 'ARM', lever: 0 });
    else this.setThrust(null);
    // on one engine, no more climb than the speed has to spare
    if (this.engineOutRudder() && this.pitchMode !== 'G/S') want = Math.min(want, clamp((spd - (this.speed - 8)) * 0.4, 0, 6));
    this.vsCmd += clamp(want - this.vsCmd, -A.vsRate * dt, A.vsRate * dt);
    this.pitchForVs(this.vsCmd, dt);
  }
  /** Climb thrust; below 1500 ft after a take-off, still the take-off's. */
  climbThrust() { const T = this.takeoffLever(); if (this.engineOutRudder()) return T ?? 1; return T !== null && this.ac.state.agl < TAKEOFF.thrustReductionFt * FT ? T : Math.min(T ?? 1, TAKEOFF.climbLever); }

  /** The selected heading, rolling in and out at a passenger's pace. */
  holdHeading(hdgDeg, dt, bankLimitDeg) {
    const R = AUTOFLIGHT.bankRate * dt;
    this.bank += clamp(clamp(wrap(hdgDeg - this.ac.state.heading / DEG) * 1.2, -bankLimitDeg, bankLimitDeg) - this.bank, -R, R);
    this.rollTo(this.bank, dt);
  }

  // ------------------------------------------------------------------ what the displays show
  /** The flight mode annunciator: autothrottle, roll, pitch, and what is armed. */
  get fma() {
    return { at: this.athr.mode, roll: this.roll, pitch: this.pitchMode, armed: this.approach ? [this.roll === 'LOC' ? '' : 'LOC', this.pitchMode === 'G/S' ? '' : 'G/S'] : ['', ''], cmd: this.engaged };
  }
  get mcp() { return { spd: this.speed, hdg: this.hdg, alt: this.alt }; }
}
