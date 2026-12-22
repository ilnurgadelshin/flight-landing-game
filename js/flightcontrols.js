// The one owner of the aircraft's control inputs (aircraft.input).
//
// Exactly one pilot has command at a time: the player, through their devices (keyboard, mouse,
// touch, tilt, controller: InputManager), or a demo: the autoland (Autopilot) or a departure's
// pilot (DeparturePilot). The player grabbing a control takes command back from it. Discrete actions (gear, flaps, speedbrakes,
// autobrake, TO/GA) are applied here, whoever asks for them. The Flight School flight director
// flies the same autopilot law on a copy of the controls, so its guidance never moves the aircraft.
//
// The player can also engage the autothrottle (js/autothrottle.js) for a manual landing: it moves
// the thrust levers before every physics step, and the player's devices moving them disconnect it. And
// the player's autopilot (js/autoflight.js), which flies pitch and roll until the player takes the stick.
//
// The player's devices are anything with this shape:
//   update(dt, input, state)  move the controls for dt of simulated time
//   idle(dt)                  time passes while the autoland flies
//   grabbing()                the player is holding a flight control right now
//   steering()                ...the pitch and roll control (not the thrust, the rudder or a tilted phone)
import { AIRCRAFT as AC } from './config.js';
import { MISSED } from './nav.js';
import { Autopilot } from './autopilot.js';
import { Autothrottle } from './autothrottle.js';
import { Autoflight } from './autoflight.js';

export class FlightControls {
  constructor(aircraft, player = null) {
    this.ac = aircraft;
    this.player = player;
    this.autopilot = null;      // the demo's pilot (the autoland, or a departure's), while it has command
    this.director = null;       // the flight director: an autopilot flying `shadow`
    this.shadow = null;
    this.autothrottle = new Autothrottle();   // the player's, for a manual landing
    this.onAutothrottle = null;               // (engaged, reason): it engaged or disengaged
    this.autoflight = new Autoflight(aircraft, this.autothrottle);   // the player's autopilot
  }

  get input() { return this.ac.input; }
  get commander() { return this.autopilot ? 'autopilot' : 'player'; }
  grabbing() { return !!(this.player && this.player.grabbing()); }

  /** The autoland flies its own autothrottle: the player's disengages without a word. */
  engageAutopilot(opts = {}) { return this.engagePilot(new Autopilot(this.ac, opts)); }
  /** Give command to a demo's pilot: the autoland, or a departure's (js/departure-pilot.js). */
  engagePilot(pilot) { this.autoflight.disengage('demo'); this.autothrottle.disengage(); this.autopilot = pilot; return pilot; }
  /** Hand command back to the player. Returns whether the autoland had it. */
  disengageAutopilot() { const had = !!this.autopilot; this.autopilot = null; return had; }

  /** The flight director flies the approach's law, or the law it is given (a departure's climb), on a copy of the controls. */
  enableDirector(law = null) {
    this.shadow = Object.assign({}, this.ac.input);
    this.director = law || new Autopilot(this.ac, { goAround: false });   // the pilot decides when to go around
    this.director.inputTarget = this.shadow;
    return this.director;
  }

  /**
   * Once per frame while flying: the player's devices move the controls (dt is simulated time, so
   * a slowed simulation sees the same control movements as real time). While the autoland flies,
   * the devices only keep time. Returns true when the player just took command from the autoland.
   */
  frame(dt, wallDt, state) {
    if (this.autopilot) {
      if (this.player) this.player.idle(wallDt);
      return this.grabbing() && this.disengageAutopilot();
    }
    if (this.player) {
      // the levers moved by hand while the autothrottle has them: disconnect; reverse selected after
      // touchdown: it disengages, as it would 2 s later anyway
      const inp = this.ac.input, lever = inp.throttle, rev = inp.reverse;
      this.player.update(dt, inp, state);
      const af = this.autoflight; af.playerYaw = inp.yaw;
      if (af.engaged && this.player.steering && this.player.steering()) af.disengage('manual');
      if (this.autothrottle.engaged && inp.reverse && !rev) this.setAutothrottle(false, 'reverse');
      else if (this.autothrottle.engaged && inp.throttle !== lever) this.setAutothrottle(false, 'manual');
    }
    return false;
  }

  /** Engage or disengage the player's autothrottle. Returns whether it changed. */
  setAutothrottle(on, reason = '') {
    const changed = on ? !this.autothrottle.engaged && this.autothrottle.engage(this.ac.state) : this.autothrottle.disengage();
    if (changed && this.onAutothrottle) this.onAutothrottle(on, reason);
    return changed;
  }

  /** Before every physics step: the autoland flies; the flight director computes its guidance. Returns true on a takeover. */
  step(dt) {
    let takeover = false;
    if (this.autopilot) {
      this.autopilot.update(dt);
      takeover = this.grabbing() && this.disengageAutopilot();
    } else {
      this.autoflight.update(dt);
      if (this.autothrottle.engaged && this.autothrottle.update(dt, this.ac.input, this.ac.state) && this.onAutothrottle) {
        this.onAutothrottle(false, 'landed');
      }
    }
    if (this.director && !this.autopilot) {
      const inp = this.ac.input;
      Object.assign(this.shadow, { flapIndex: inp.flapIndex, gearDown: inp.gearDown, throttle: inp.throttle });
      this.director.update(dt);
    }
    return takeover;
  }

  /**
   * A discrete action. Returns { name, value } for what changed, or null when nothing did
   * (flaps already at a stop, an unknown action).
   */
  act(name) {
    const inp = this.ac.input;
    switch (name) {
      case 'gear': inp.gearDown = !inp.gearDown; return { name, value: inp.gearDown };
      case 'flapsDown': if (inp.flapIndex >= AC.flapDetents.length - 1) return null; inp.flapIndex++; return { name, value: inp.flapIndex };
      case 'flapsUp': if (inp.flapIndex <= 0) return null; inp.flapIndex--; return { name, value: inp.flapIndex };
      case 'speedbrake': inp.speedbrake = inp.speedbrake > 0.5 ? 0 : 1; inp.speedbrakeArmed = false; return { name, value: inp.speedbrake };
      case 'armSpeedbrake': inp.speedbrakeArmed = !inp.speedbrakeArmed; if (inp.speedbrakeArmed) inp.speedbrake = 0; return { name, value: inp.speedbrakeArmed };
      // before a flight, on the ground: RTO or off (the selector's take-off position); otherwise the landing settings
      case 'autobrake': inp.autobrake = !this.ac.airborne && !this.ac.touchdown ? (inp.autobrake === 5 ? 0 : 5) : (inp.autobrake + 1) % 5; return { name, value: inp.autobrake };
      case 'toga': inp.throttle = 1; inp.reverse = false; inp.speedbrake = 0; this.autothrottle.goAround(); this.autoflight.goAround(MISSED.altFt); return { name, value: true };
      default: return null;
    }
  }
}
