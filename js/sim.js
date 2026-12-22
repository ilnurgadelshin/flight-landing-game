// Simulation session: atmosphere + aircraft (+ its avionics) + fixed-step integration with a
// frame-time accumulator. Shared by the game (browser) and the tests (Node).
import { Atmosphere } from './physics/atmosphere.js';
import { Aircraft, CG_HEIGHT_ON_GROUND } from './physics/aircraft.js';
import { deriveApproach } from './avionics.js';
import { RUNWAY, useRunway, scenarioFor, startFor, PHYSICS_DT, NM, FT, KTS, DEG } from './config.js';

export class Simulation {
  /** @param runway the runway in use, '27' or '09': its wind, its approach, its end to line up at (js/config.js) */
  constructor({ scenarioId = 'clear', startId = 'standard', seed = 7, runway = '27' } = {}) {
    useRunway(runway);
    this.scenario = scenarioFor(scenarioId);
    this.start = startFor(startId);
    this.atmosphere = new Atmosphere(this.scenario, seed);
    // the flight model publishes its state; the avionics add the approach geometry to it
    this.aircraft = new Aircraft({ atmosphere: this.atmosphere, derive: (st) => deriveApproach(st) });
    this.accumulator = 0;
    this.fixedDt = PHYSICS_DT;
    this.maxSubSteps = 120;  // up to 1 s of physics per frame: never falls behind on slow machines
    this.timeScale = 1;
    this.paused = false;
    this.preStep = null;
    this.postStep = null;
    this.stepCount = 0;
    this.reposition();
  }

  /** Put the aircraft on final approach for the selected start. */
  reposition(startId) {
    if (startId) this.start = startFor(startId);
    const s = this.start;
    this.accumulator = 0;
    this.stepCount = 0;
    if (s.ground) {
      // parked on the stand as a crew finds it for a departure: engines off, parking brake set
      const ac = this.aircraft;
      if (s.lineUp) {
        // lined up for take-off: engines at idle, held on the parking brake
        ac.place({ x: s.lineUp.x, y: CG_HEIGHT_ON_GROUND + 0.05, z: s.lineUp.z, headingDeg: s.lineUp.headingDeg, iasKts: 0,
          flapIndex: s.flaps, gearDown: true, throttle: 0, onGround: true });
        ac.input.parkingBrake = ac.state.parkingBrake = true;
        return;
      }
      ac.place({ x: s.stand.x, y: CG_HEIGHT_ON_GROUND + 0.05, z: s.stand.z, headingDeg: s.stand.headingDeg, iasKts: 0,
        flapIndex: s.flaps, gearDown: true, throttle: 0, onGround: true, enginesRunning: false });
      ac.input.parkingBrake = ac.state.parkingBrake = true; ac.tillerAssist = true;
      return;
    }
    const dist = s.distanceNm * NM;
    const x = RUNWAY.thresholdX + RUNWAY.dir * dist;    // before the threshold, flying towards it
    const alt = s.altFt * FT;
    // the standard/full starts are level slightly below the glideslope; the short final is on it.
    // place() sets the thrust and stabiliser trim for equilibrium so the aircraft starts stable.
    this.aircraft.place({
      x, y: alt, z: 0, headingDeg: RUNWAY.headingDeg, iasKts: s.iasKts,
      flapIndex: s.flaps, gearDown: s.gear, gammaDeg: s.id === 'short' ? -3 : 0,
    });
    // "fully configured" is the landing checklist done, as a crew completes it before 1000 ft:
    // speedbrake ARMED and the autobrake set (2 on a dry runway, 3 on a wet one)
    if (s.id === 'short') {
      this.aircraft.input.speedbrakeArmed = true;
      this.aircraft.input.autobrake = this.scenario.wet ? 3 : 2;
    }
    this.accumulator = 0;
    this.stepCount = 0;
  }

  /** Advance by a frame's worth of wall-clock time (seconds). */
  update(frameDt) {
    if (this.paused) return 0;
    const dt = Math.min(frameDt, 1.0) * this.timeScale;
    this.accumulator += dt;
    let steps = 0;
    const maxSteps = Math.ceil(this.maxSubSteps * Math.max(1, this.timeScale));
    while (this.accumulator >= this.fixedDt && steps < maxSteps) {
      this.stepOnce();
      this.accumulator -= this.fixedDt;
      steps++;
    }
    if (steps === maxSteps) this.accumulator = 0; // avoid a spiral of death
    return steps;
  }

  stepOnce() {
    if (this.preStep) this.preStep(this.fixedDt);
    this.atmosphere.step(this.fixedDt, this.aircraft.state);   // the turbulence scales with height and airspeed
    this.aircraft.step(this.fixedDt);
    this.stepCount++;
    if (this.postStep) this.postStep(this.fixedDt);
  }

  /** Run exactly `seconds` of simulated time (tests). */
  run(seconds, perStep) {
    const n = Math.round(seconds / this.fixedDt);
    for (let i = 0; i < n; i++) {
      if (perStep) perStep(this.aircraft.state, this.aircraft, i * this.fixedDt);
      this.stepOnce();
    }
  }

  get state() { return this.aircraft.state; }
  get input() { return this.aircraft.input; }
}

export { RUNWAY, NM, FT, KTS, DEG };
