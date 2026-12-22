// The demo's crew after a landing that goes on to the gate: it takes over from the autoland at taxi speed,
// leaves the runway by the exit it is given, does the after-landing items, follows the line to
// stand 4, stops on the mark, and shuts the aircraft down (js/taxi-in.js has the rules it is graded
// by). With the full procedures it works the after-landing and shutdown checklists on the panel.
import { KTS, RUNWAY, AIRCRAFT as AC } from './config.js';
import { TAXI } from './taxi-route.js';
import { DemoCrew } from './demo-crew.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const FLOWS = {
  // clear of the runway
  taxi: [['strobe', 'OFF'], ['landingLights', 'OFF'], ['probeHeat', 'OFF'], ['apu']],
  // on the stand, the parking brake set: the APU carries the buses, then the engines are stopped
  stand: [['apuGen', null, (s) => s.apu.state === 'running'], ['lever1', 'CUTOFF'], ['lever2', 'CUTOFF'],
    ['beacon', 'OFF', (s) => s.eng.every((e) => e.phase === 'off')], ['fuelPump1', 'OFF'], ['fuelPump2', 'OFF'], ['hydElec1', 'OFF'], ['hydElec2', 'OFF'], ['windowHeat', 'OFF']],
};

export class ArrivalPilot extends DemoCrew {
  constructor(aircraft, crew) {
    super(aircraft, crew);
    this.phase = 'vacate';
    this.stepT = 0; this.tidyT = 0;
  }

  update(dt) {
    const A = this.crew.arrival(), st = this.ac.state, inp = this.target();
    this.t += dt; if (!A) return;
    inp.pitch = 0; inp.roll = 0; inp.reverse = false;
    if (A.phase === 'parked' || A.phase === 'off') {
      this.phase = 'shutdown'; inp.throttle = 0; inp.yaw = 0; inp.brake = 0;
      this.stepT += dt;
      // the simplified shutdown is a step; with the systems the flow is, and then a step ends the flight
      if (this.stepT > 3 && this.runFlow(FLOWS.stand, dt) && !this.asked) { this.asked = true; this.crew.step(); }
      return;
    }
    const pr = A.progress(st), D = A.dock;
    this.steerAlong(A.route, pr.i);
    if (A.phase === 'runway') {
      this.phase = 'vacate';
      // (no exit left: firm braking, for room to turn round before the end)
      this.holdSpeed(this.taxiSpeed(A.route, pr.i, { straight: TAXI.runwayKt, before: 90 }), dt, A.route[Math.min(pr.i + 12, A.route.length - 1)].tight ? 0.9 : 0.45);
      return;
    }
    this.phase = A.phase === 'stand' ? 'dock' : 'taxi';
    this.tidy(dt); this.runFlow(FLOWS.taxi, dt);
    if (A.phase !== 'stand') { this.holdSpeed(this.taxiSpeed(A.route, pr.i), dt); return; }
    // onto the stand: slower as the mark comes up, to a stop on it
    const want = Math.min(TAXI.turnKt - 1, Math.sqrt(2 * 0.12 * Math.max(0, D.toGo - 0.15)) / KTS);
    if (D.toGo > 25) this.holdSpeed(Math.max(want, 4), dt);
    else {
      const kt = st.groundSpeed / KTS;
      inp.throttle += clamp((kt < want - 0.8 ? 0.2 : 0) - inp.throttle, -0.3 * dt, 0.12 * dt);
      inp.brake = D.toGo < 0.3 ? 1 : clamp((kt - want) * 0.5, 0, 0.8);
    }
    this.stepT = A.stopped && D.ready ? this.stepT + dt : 0;
    if (this.stepT > 1.5) { this.stepT = 0; this.crew.step(); }           // the parking brake
  }

  /** Clear of the runway: the autobrake off, the speedbrake down, the flaps up a notch at a time. */
  tidy(dt) {
    const inp = this.target(), st = this.ac.state;
    if ((this.tidyT += dt) < 2) return;
    if (inp.speedbrake > 0 || inp.speedbrakeArmed) { inp.speedbrake = 0; inp.speedbrakeArmed = false; this.crew.control('speedbrake', 0); this.tidyT = 0; return; }
    if (inp.autobrake) { inp.autobrake = 0; this.crew.control('autobrake', 0); this.tidyT = 0; return; }
    if (inp.flapIndex > 0 && Math.abs(st.flapDeg - AC.flapDetents[inp.flapIndex]) < 0.5) { inp.flapIndex--; this.crew.control('flapsUp', inp.flapIndex); }
  }

  // the displays: nothing is engaged on the ground
  get fma() { return { at: '', roll: '', pitch: '' }; }
  get mcp() { return { spd: Math.round(this.ac.state.vref + 5), hdg: RUNWAY.headingDeg, alt: 3000 }; }
}
