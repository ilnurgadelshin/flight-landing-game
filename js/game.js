// The game's rules: the state machine (menu → school → flying ⇄ paused → finished), what the
// player's actions do, go-around detection, excursions and overruns, the finish, the grading,
// the instructor's hints in training and the demos (the autoland's approach, a departure).
//
// No DOM, no Three.js, no sound: it runs in Node (test/game.test.mjs). It tells the rest of the
// game what happened through events (on / emit); js/presentation.js turns them into sound,
// vibration and screens, and js/view.js draws the aircraft and the world. The aircraft's controls
// are owned by FlightControls (js/flightcontrols.js).
//
// Events:
//   state        { state, prev }                      the state machine moved
//   start        { opts, scenario, night, dusk, morning, winter }          a flight is set up (before it begins)
//   school       { fromStart }                        show Flight School (the flight is paused)
//   message      { text, kind, duration }             the mode line; duration in s (0: until replaced)
//   instructor   { html }                             training hint ('' clears it)
//   control      { name, value }                      a discrete control moved (gear, flaps, TO/GA …)
//   goaround     { manual, reason }                  reason: why the autoland went around ('' otherwise)
//   reposition   { distanceNm }
//   demo         { engaged }                          a demo handed over to the player
//   touchdown    { sink, hard, distFromThreshold }
//   landed       { result }                           the landing judged, the taxi to the gate begins
//   spoilers     {}
//   damage       { type, reason }                     strikes, gear collapse, destruction
//   radio        { id, who, show }                    a controller or the crew speaks on the radio (js/atc.js)
//   finish       { result }
import { ALPS } from './place.js';
import { Simulation } from './sim.js';
import { Pushback } from './pushback.js';
import { TakeoffMonitor, evaluateTakeoff, wholeFlightResult, takeoffTrim, cleanSpeed, configProblems, TAKEOFF } from './takeoff.js';
import { DeparturePilot } from './departure-pilot.js';
import { ArrivalPilot } from './arrival-pilot.js';
import { Atc, ATC } from './atc.js';
import { Traffic, TRAFFIC } from './traffic.js';
import { TaxiIn, evaluateTaxiIn, arrivalResult, TAXI_IN, TAXI_IN_STAND } from './taxi-in.js';
import { Autopilot } from './autopilot.js';
import { TAXI_CONNECTOR_INDEX, pastHoldingPoint } from './taxi-route.js';
import { MISSED, legVector } from './nav.js';
import { CircuitGuide } from './circuit.js';
import { Systems } from './systems.js';
import { FlightControls } from './flightcontrols.js';
import { commandSpeed } from './autothrottle.js';
import { evaluateLanding } from './evaluate.js';
import { terrainAhead } from './avionics.js';
import { TAXIWAY_CONNECTORS, connectorName } from './airport-layout.js';
import { ND_RANGES, ND_MODES, autoRange } from './nd.js';
import { RUNWAY, FT, KTS, DEG, NM, AIRCRAFT as AC } from './config.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const PATH_PERIOD = 0.5;          // s of flight between the recorded path's samples
const PATH_MAX = 4000;            // samples kept; past this the path keeps every other one
// the actions with which the player takes over from a demo: the flight controls' own, and on a
// departure the steps, the brakes and the panel too
const TAKES_OVER = ['gear', 'flapsDown', 'flapsUp', 'speedbrake', 'toga'];
const TAKES_OVER_DEPARTURE = [...TAKES_OVER, 'departure', 'parkingBrake', 'armSpeedbrake', 'autobrake', 'autothrottle', 'systemSwitch'];
/** A message for a player who is watching: without the controls it would have them use. */
const asWatched = (text) => text.replace(/ \(\[\[\w+\]\]\)/g, '').replace(/\[\[\w+\]\]: /g, '');
// The turns on the ground by the runway in use: the terminal is on the left of a landing on 27 and on the
// right of one on 09, and the way out to the runway turns the same way round.
const terminalSide = () => (RUNWAY.dir > 0 ? 'left' : 'right'), otherSide = () => (RUNWAY.dir > 0 ? 'right' : 'left');
const DAMAGE = ['gearcollapse', 'destroyed', 'bellycontact', 'wingstrike', 'tailstrike', 'enginestrike', 'nosefirst'];

export class Game {
  /**
   * @param player the player's devices (see FlightControls), or null
   * @param gpws   the ground proximity warning system (js/gpws.js), or null
   */
  constructor({ player = null, gpws = null } = {}) {
    this.player = player;
    this.gpws = gpws;
    this.listeners = {};
    this.sim = new Simulation({ scenarioId: 'clear', startId: 'standard' });
    this.controls = new FlightControls(this.sim.aircraft, player);
    this.state = 'menu';
    this.mode = 'game';
    this.opts = null;
    this.night = false; this.dusk = false;
    this.events = [];           // the flight's log, for the debrief and the tests: { t, type, text }
    this.ctx = this.newCtx();
    this.time = 0;
    this.result = null;
    this.efis = this.newEfis();
    this.path = this.newPath();
    this.replay = [];           // the last minute's positions and attitudes (js/replay.js)
    this.replayWait = 0;
  }

  /**
   * The flight's path for the debrief map (js/debrief.js): samples { t, x, z, altFt, aglFt, kind,
   * seg } every half second (kind 'approach' | 'goaround' | 'ground'; seg changes at a reposition),
   * and marks { type, t, x, z, altFt, text } for the go-arounds, touchdowns and the stop.
   */
  newPath() { return { samples: [], marks: [], seg: 0, wait: 0, period: PATH_PERIOD }; }
  recordPath(dt) {
    const p = this.path, st = this.sim.state;
    p.wait -= dt;
    if (p.wait > 0) return;
    p.wait = p.period;
    p.samples.push({ t: this.time, x: st.x, z: st.z, altFt: (st.alt - RUNWAY.elevation) / FT, aglFt: st.agl / FT,
      kind: st.onGround ? 'ground' : (this.inCircuit() ? 'goaround' : 'approach'), seg: p.seg });
    if (p.samples.length > PATH_MAX) { p.samples = p.samples.filter((s, i) => i % 2 === 0); p.period *= 2; }
  }
  /** For the replay: { t, x, y, z, q, ground } ten times a second, the last 60 s. */
  recordReplay(dt) {
    this.replayWait -= dt;
    if (this.replayWait > 0) return;
    this.replayWait = 0.1;
    const st = this.sim.state;
    this.replay.push({ t: this.time, x: st.x, y: st.y, z: st.z, q: [st.quat[0], st.quat[1], st.quat[2], st.quat[3]], ground: !!st.onGround,
      n1: (st.n1[0] + st.n1[1]) / 2, reverser: st.reverser, speed: st.groundSpeed,   // for the replay's sound
      traffic: this.traffic ? this.traffic.snapshot() : null });
    if (this.replay.length > 600) this.replay.shift();
  }
  mark(type, text = '') {
    const st = this.sim.state;
    this.path.marks.push({ type, t: this.time, x: st.x, z: st.z, altFt: (st.alt - RUNWAY.elevation) / FT, text, seg: this.path.seg });
  }

  /** The EFIS control panel: the navigation display's mode and range (automatic until the pilot turns it). */
  newEfis() { return { mode: 'MAP', range: 20, auto: true }; }
  /**
   * What the navigation display needs besides the state and the EFIS panel (js/nd.js): the selected
   * heading (the autoland's, or the runway's), whether the autopilot flies it, and whether a
   * go-around and its circuit are under way (the autoland's until it is back on the approach; the
   * pilot's until the game sees a stabilised approach again or a reposition).
   */
  ndOpts() {
    const ap = this.demoAp, mcp = ap ? ap.mcp : null, fma = ap ? ap.fma : null;
    const af = this.autoflight; if (af) return { hdgBug: af.hdg, hdgSel: af.roll === 'HDG SEL', circuit: this.inCircuit(), traffic: this.traffic ? this.traffic.airborne : null };
    return { hdgBug: mcp ? mcp.hdg : this.ctx.circuit ? this.ctx.circuit.hdg : RUNWAY.headingDeg, hdgSel: !!fma && fma.roll === 'HDG SEL', circuit: this.inCircuit(), traffic: this.traffic ? this.traffic.airborne : null };
  }
  /** A go-around and its circuit are under way (the display's and the debrief map's sense). */
  inCircuit() { const ap = this.demoAp, k = this.ctx.circuit; return ap ? ap.phase === 'goaround' || (ap.phase === 'missed' && !ap.arriving) : this.ctx.gaMode || (!!k && !k.arrival); }

  on(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  emit(type, data = {}) { for (const fn of this.listeners[type] || []) fn(data); }
  message(text, kind = '', duration = 0) { this.emit('message', { text: this.crewDemo ? asWatched(text) : text, kind, duration }); }

  newCtx() {
    return { usedReversers: false, usedSpeedbrake: false, maxBrake: 0, goArounds: 0, excursion: false, overrun: false, overrunSpeedKts: 0,
      gaMode: false, gaTimer: 0, gaMaxAgl: 0, wasLow: false, finished: false, finishTimer: 0, elapsed: 0, touchdownSeen: false, crashSeen: false, minAglOnApproach: 1e9 };
  }

  log(type, text) { this.events.push({ t: this.time, type, text }); }

  /** The demo's pilot, while it has command (null otherwise): the autoland, or a departure's pilot. */
  get demoAp() { return this.controls.autopilot; }
  /** The departure demo's pilot, while it has command: from the gate or the runway to 3000 ft. */
  get departureDemo() { const ap = this.demoAp; return ap && ap.departure ? ap : null; }
  /** The player's autopilot while it is on, or null. */
  get autoflight() { const a = this.controls.autoflight; return a.engaged ? a : null; }
  /** A demo's crew at work through the flight's steps: the departure's, or after a landing the taxi in's. */
  get crewDemo() { const ap = this.demoAp; return ap && ap.ground ? ap : null; }
  /** What the demos' crews work the flight through (js/demo-crew.js). */
  crew() {
    return { departure: () => this.ctx.departure, arrival: () => this.ctx.arrival || null, takeoff: () => this.takeoff, systems: () => this.systems,
      step: () => this.departureStep(), set: (id, to) => this.setSystemSwitch(id, to),
      cleared: (what) => this.mayGo(what),
      gap: () => (this.traffic ? this.traffic.gap(this.sim.state) : Infinity),
      control: (name, value) => { this.emit('control', { name, value }); this.log('demo', `${name} ${value}`); } };
  }
  /** Cleared for the taxi, the runway or the take-off: by the controllers, or without them when nobody is in the way. */
  mayGo(what) {
    const T = this.traffic;
    if (this.atc) return this.atc.cleared[what];
    return !T || { push: true, taxi: !T.blocksTaxi, lineup: !T.holdFor, takeoff: T.canTakeOff, land: T.canLand }[what];
  }
  engageDeparturePilot() { return this.controls.engagePilot(new DeparturePilot(this.sim.aircraft, this.crew())); }
  /** Put the autoland in command without announcing a demo (tests, automation). */
  engageAutopilot(opts) { return this.controls.engageAutopilot(opts); }

  // ------------------------------------------------------------------ setup
  start(opts) {
    this.opts = opts;
    this.mode = opts.mode;
    this.night = !!opts.night; this.dusk = !!opts.dusk && !this.night; this.morning = !!opts.morning && !this.night && !this.dusk && opts.scenarioId !== 'storm'; this.winter = !!opts.winter;      // (the Alps' own)
    this.seed = opts.seed || (Date.now() % 1000) + 1;
    this.sim = new Simulation({ scenarioId: opts.scenarioId, startId: opts.startId, seed: this.seed, runway: opts.runway });
    const scenario = this.sim.scenario;
    this.controls = new FlightControls(this.sim.aircraft, this.player);
    // the player's autopilot: the speeds and the thrust of a take-off still under way, and the electrical power
    Object.assign(this.controls.autoflight, {
      autoSpeed: (inp, s) => { const t = this.departing ? this.speedTarget() : null; return t && !s.onGround ? t.kt : commandSpeed(inp, s); },
      takeoffLever: () => (this.departing ? this.takeoff.lever : null), powered: () => !this.systems || this.systems.limits.displays,
    });
    const ground = !!this.sim.start.ground;   // a departure: from the gate (the README's departure plan)
    this.pushback = ground && this.sim.start.stand ? new Pushback(this.sim.aircraft, this.sim.start.stand) : null;
    this.takeoffResult = null;
    this.newTakeoff();
    this.controls.onAutothrottle = (on, reason) => this.announceAutothrottle(on, reason);
    // the flight director: a departure's climb first, then (and on an approach) the approach's law
    if (this.mode === 'training') this.controls.enableDirector(ground ? new DeparturePilot(this.sim.aircraft, this.crew(), { guidance: true }) : null);
    this.sim.preStep = (dt) => {
      if (this.systems) this.systems.step(dt);
      if (this.pushback && this.pushback.step(dt)) this.pushbackDone();
      if (this.controls.step(dt)) this.announceTakeover();
      // the autoland decided to go around: announced like TO/GA pressed, before the GPWS looks at
      // the flaps coming up to 15
      const ap = this.demoAp;
      if (ap && ap.gaPending) { ap.gaPending = false; this.beginGoAround(true, ap.gaReason); }
    };
    this.sim.postStep = (dt) => { if (this.state === 'flying' && this.gpws) this.gpws.update(dt, this.sim.state, { gaMode: this.ctx.gaMode || !!(this.takeoff && this.takeoff.started && !this.takeoff.done), gaAltitudeLoss: this.ctx.gaMaxAgl - this.sim.state.agl, terrainAhead: this.terrainAhead() }); };
    if (this.gpws) this.gpws.reset();
    this.ctx = this.newCtx();
    this.ctx.departure = ground ? { phase: this.sim.start.lineUp ? 'lineup' : 'gate', enginesAsked: false } : null;
    this.efis = this.newEfis();
    this.path = this.newPath();
    this.replay = []; this.replayWait = 0;
    this.events.length = 0;
    this.time = 0;
    this.result = null;
    this._instT = 0; this._gaHint = false;
    this.newAtc();
    this.emit('start', { opts, scenario, night: this.night, dusk: this.dusk, morning: this.morning, winter: this.winter });
    this.emit('instructor', { html: '' });
    if (ground) {
      // Flight School has a departure's own lessons, and the menu a departure's own demo
      if (opts.demo) {
        this.engageDeparturePilot();
        this.setState('flying');
        this.emit('departure', { phase: this.ctx.departure.phase, step: '' });
        this.message('DEPARTURE DEMO — [[takeover]] to take over', 'ga');
        this.ctx.departure.promptIn = 4;
        this.log('demo', 'departure demo started');
      } else if (this.mode === 'training' && !opts.skipSchool) this.openSchool(true);
      else { this.setState('flying'); this.departurePrompt(); }
    } else if (opts.demo) {
      this.controls.engageAutopilot({}); this.joinArrival();
      this.setState('flying');
      this.message('AUTOLAND DEMO — [[takeover]] to take over', 'ga');
      this.log('demo', 'autoland demo started');
    } else if (this.mode === 'training' && !opts.skipSchool) {
      this.openSchool(true);
    } else {
      this.setState('flying'); this.joinArrival();
    }
    this.log('start', `${opts.mode} ${opts.scenarioId} ${opts.startId}`);
  }

  setState(s) {
    const prev = this.state;
    this.state = s;
    if (s === 'flying') this.message('');
    if (prev !== s) this.emit('state', { state: s, prev });
  }

  // ------------------------------------------------------------------ the player's actions
  /** An action from any device (the key, button or touch that sent it does not matter here). */
  action(name, arg) {
    const st = this.sim.state;
    if (name === 'pause') { this.togglePause(); return; }
    if (name === 'menu') { if (this.state === 'flying') this.togglePause(); return; }
    if (name === 'help') { if (this.state === 'flying') this.openSchool(false); return; }
    if (name === 'togaOrReposition') {
      // the controller's View button: TO/GA, and once the go-around is under way, back on final
      const d = this.ctx.departure;
      if (this.state === 'flying' && this.ctx.arrival) this.action('departure');            // taxiing in: the step offered
      else if (this.state === 'flying' && d && ['gate', 'push', 'pushed', 'ready', 'lineup'].includes(d.phase)) this.action('departure');   // at the gate: the next step
      else if (this.state === 'flying') this.action(this.ctx.gaMode && this.ctx.gaTimer > 3 ? 'reposition' : 'toga');
      return;
    }
    if (this.state !== 'flying') return;
    if (this.demoAp && (this.crewDemo ? TAKES_OVER_DEPARTURE : TAKES_OVER).includes(name)) this.disengageDemo();
    // taxiing in, TO/GA has nothing to do
    if (this.ctx.arrival && name === 'toga') { this.message('TO/GA — not while taxiing in', '', 2); return; }
    // before a take-off, on the ground: TO/GA sets the take-off thrust selected, and the autothrottle
    // switch steps through the ratings (full, TO-1, TO-2)
    const T = this.takeoff;
    if (T && !T.done && st.onGround && !this.sim.aircraft.touchdown && (name === 'toga' || name === 'autothrottle')) {
      const inp = this.sim.aircraft.input;
      if (name === 'toga') {
        if (inp.parkingBrake) { this.message('PARKING BRAKE SET', 'warn', 2); return; }
        inp.throttle = T.lever; inp.reverse = false; this.emit('control', { name: 'toga', value: true }); this.log('input', `take-off thrust ${TAKEOFF.ratings[T.rating].id}`);
      } else if (!T.started) {
        T.rating = (T.rating + 1) % TAKEOFF.ratings.length;
        const r = TAKEOFF.ratings[T.rating];
        this.message(`TAKE-OFF THRUST ${r.id} — ${Math.round((0.21 + 0.79 * r.lever) * 100)} % N1`, '', 3); this.emit('control', { name: 'autothrottle', value: r.id }); this.log('input', `take-off thrust rating ${r.id}`);
      }
      return;
    }
    switch (name) {
      case 'gear': case 'flapsDown': case 'flapsUp': case 'speedbrake': case 'armSpeedbrake': case 'autobrake': case 'toga': {
        const c = this.controls.act(name);
        if (!c) break;
        this.emit('control', c);
        this.log('input', ({
          gear: () => `gear ${c.value ? 'down' : 'up'}`, flapsDown: () => `flaps ${AC.flapDetents[c.value]}`, flapsUp: () => `flaps ${AC.flapDetents[c.value]}`,
          speedbrake: () => `speedbrake ${c.value ? 'up' : 'down'}`, armSpeedbrake: () => `speedbrake ${c.value ? 'armed' : 'disarmed'}`,
          autobrake: () => `autobrake ${c.value}`, toga: () => 'TOGA',
        })[name]());
        if (name === 'toga') this.beginGoAround(true);
        break;
      }
      case 'autothrottle': {
        // the autoland flies its own; on the ground there is nothing to engage
        if (this.demoAp) break;
        if (!this.controls.setAutothrottle(!this.controls.autothrottle.engaged, 'switch') && st.onGround) this.message('A/T — engages in flight only', '', 2);
        break;
      }
      case 'autopilot': this.toggleAutopilot(); break;
      // the autopilot's panel: { what: 'spd' | 'hdg' | 'alt', by (steps) } or { what, to: 'advice' }
      case 'mcp': case 'approach': case 'asCleared': {
        const af = this.autoflight;
        if (!af) { if (!this.demoAp) this.message('A/P is off — [[autopilot]] switches it on', '', 2.5); break; }
        if (name === 'approach') af.toggleApproach();
        else if (name === 'asCleared') this.setAsCleared();
        else if (arg.to === 'advice') this.setAsCleared(arg.what);
        else af.turn(arg.what, arg.by);
        this.emit('control', { name: 'mcp', value: name === 'approach' ? af.approach : af.mcp }); this.log('input', name === 'approach' ? `APP ${af.approach ? 'armed' : 'off'}` : `MCP ${af.speed} kt ${af.hdg}° ${af.alt} ft`);
        this.autoflightNews();
        break;
      }
      case 'departure': this.departureStep(); break;
      case 'systemSwitch': this.setSystemSwitch(arg.id, arg.to ?? null); break;
      case 'parkingBrake': {
        const inp = this.sim.aircraft.input;
        if (!this.toggleParkingBrake()) break;
        const d = this.ctx.departure;
        if (d && (d.phase === 'ready' || d.phase === 'lineup') && !inp.parkingBrake) { d.phase = d.phase === 'lineup' ? 'cleared' : 'taxi'; this.departurePrompt(); }
        break;
      }
      case 'reposition': if (this.ctx.gaMode || st.alt > 900 || st.onGround) this.reposition(); break;
      case 'ndRange': {
        // the range knob: from the range shown now, one step (or round the ranges, from a controller)
        const e = this.efis, shown = e.auto ? autoRange(st, this.inCircuit()) : e.range;
        let i = Math.max(0, ND_RANGES.indexOf(shown));
        i = arg === 'cycle' ? (i + 1) % ND_RANGES.length : clamp(i + (arg < 0 ? -1 : 1), 0, ND_RANGES.length - 1);
        e.range = ND_RANGES[i]; e.auto = false;
        this.emit('control', { name, value: e.range }); this.log('input', `ND range ${e.range} nm`);
        break;
      }
      case 'ndMode': {
        const e = this.efis;
        e.mode = ND_MODES[(ND_MODES.indexOf(e.mode) + 1) % ND_MODES.length];
        this.emit('control', { name, value: e.mode }); this.log('input', `ND ${e.mode}`);
        break;
      }
      case 'mouse': this.log('input', `mouse yoke ${arg ? 'on' : 'off'}`); break;
      case 'reverse': this.log('input', `reverse ${arg ? 'on' : 'off'}`); break;
      // the reverse levers only lift with the thrust levers at idle (the interlock)
      case 'reverseLocked': this.message('REVERSE — close the thrust levers first ([[thrustDown]])', '', 2.5); this.log('input', 'reverse: thrust levers not at idle'); break;
      default: break;
    }
  }

  // ------------------------------------------------------------------ the player's autopilot (js/autoflight.js)
  toggleAutopilot() {
    const af = this.controls.autoflight, st = this.sim.state, c = this.ctx;
    if (this.demoAp) { this.message('The demo is flying — [[takeover]] to take over', '', 2.5); return; }
    if (af.engaged) af.disengage();
    else if (af.refusal) { this.message(`A/P — ${af.refusal}`, '', 2.5); return; }
    // a climb goes on to the altitude it is cleared to
    else af.engage((this.departing || c.circuit || c.gaMode) && st.alt < MISSED.altFt * FT && st.vs > 1 ? MISSED.altFt : null);
    // between mountains it is no place to go on straight ahead: it takes the vector that has been given
    if (ALPS && af.engaged && c.circuit && !c.circuit.done) this.setAsCleared();
    this.autoflightNews();
  }
  /** What the flight is asked to do now, by the controllers or its circuit: { hdg, alt, spd (null: the flaps' own), app (the ILS) }. */
  advice() {
    const c = this.ctx, k = c.circuit && !c.circuit.done ? c.circuit : null;
    if (k && k.leg) return { hdg: k.hdg, alt: k.altFt, spd: k.closing ? null : k.speedKts, app: k.closing };
    if (k || (c.gaMode && !c.backOnFinal) || this.departing) return { hdg: RUNWAY.headingDeg, alt: k ? k.altFt : MISSED.altFt, spd: null, app: false };
    // inbound: the runway's heading on its line, and beside it a 30° cut back to it (never parallel to it)
    const off = this.sim.state.ils.lateral, cut = Math.abs(off) < 250 ? 0 : off > 0 ? -30 : 30;
    return { hdg: (RUNWAY.headingDeg + cut + 359) % 360 + 1, alt: MISSED.altFt, spd: null, app: true };
  }
  /** Set the panel to that: one window, or all of them. */
  setAsCleared(only = null) {
    const af = this.autoflight, a = this.advice(); if (!af) return;
    if ((!only || only === 'spd') && (only || a.spd !== null)) af.set('spd', a.spd);
    if ((!only || only === 'hdg') && af.roll !== 'LOC') af.set('hdg', a.hdg);
    // (an approach that is already below it is not sent back up)
    if ((!only || only === 'alt') && af.pitchMode !== 'G/S' && (only || !a.app || this.sim.state.alt > a.alt * FT - 100 * FT || this.ctx.circuit)) af.set('alt', a.alt);
    if (!only && a.app && !af.approach) af.toggleApproach();
  }
  /** Pass on what the autopilot reported. */
  autoflightNews() {
    const af = this.controls.autoflight;
    for (const e of af.events.splice(0)) {
      if (e.type === 'on') {
        this.message(`AUTOPILOT ON — ${af.roll === 'LOC' ? 'it follows the ILS' : `heading ${String(af.hdg).padStart(3, '0')}, ${af.alt} ft`}. To take over: [[steer]]`, '', 4);
        this.ctx.autopilotUsed = true; this.emit('autoflight', { on: true }); this.log('autopilot', `on: ${af.roll}, ${af.pitchMode}`);
      } else if (e.type === 'off') {
        if (e.reason === 'demo' || e.reason === 'reposition') { this.emit('autoflight', { on: false, warn: false }); continue; }
        const own = !e.reason || e.reason === 'manual', why = { low: 'land by hand', landed: 'the wheels touched', power: 'no electrical power', stall: 'too slow: nose down, thrust' }[e.reason];
        this.message(own ? 'AUTOPILOT OFF — you have control' : `AUTOPILOT DISCONNECT — ${why}`, own ? '' : 'warn', own ? 2.5 : 5);
        this.emit('autoflight', { on: false, warn: !own }); this.log('autopilot', `off${e.reason ? `: ${e.reason}` : ''}`);
      } else if (e.type === 'armed') this.message('APPROACH ARMED — it takes the localizer, then the glideslope', '', 3);
      else if (e.type === 'minimums') this.message('MINIMUMS — take over and land: [[steer]]', 'warn', 8);
      else if (e.type === 'mode') {
        this.log('autopilot', e.mode);
        if (e.mode === 'LOC' && af.approach && af.pitchMode !== 'G/S') this.message('LOCALIZER CAPTURED', '', 3);
        else if (e.mode === 'G/S') this.message(`GLIDESLOPE CAPTURED${this.sim.state.flapIndex < 4 || !this.sim.aircraft.input.gearDown ? ' — gear down ([[gear]]), flaps 30 ([[flapsDown]])' : ''}. You land it, from 200 ft`, 'ga', 7);
      }
    }
    // flying the localizer above the glideslope in level flight: it will never meet it
    const st = this.sim.state;
    if (af.engaged && af.approach && af.roll === 'LOC' && af.pitchMode === 'ALT HOLD' && st.ils && st.ils.gsValid && st.ils.gsDev > 0.5) { if (!af.told.above) { af.told.above = true; this.message('ABOVE THE GLIDESLOPE — set a lower altitude', 'warn', 6); } }
  }

  /** A switch on the overhead panel, moved to a position (null: its next one). */
  setSystemSwitch(id, to = null) {
    if (!this.systems) return;
    const now = this.systems.set(id, to);
    this.emit('control', { name: 'systemSwitch', value: now }); this.log('input', `${id} ${now}`);
  }

  /** Flight School: before the flight (training) or opened from the flight (help). */
  openSchool(fromStart) {
    this._schoolFromStart = fromStart;
    this.sim.paused = true;
    this.setState('school');
    this.emit('school', { fromStart });
  }

  schoolDone(skipped) {
    if (this.state !== 'school') return;
    this.sim.paused = false;
    this.setState('flying');
    if (this._schoolFromStart) this.log('school', skipped ? 'skipped' : 'completed');
    if (this._schoolFromStart) this.joinArrival();
    if (this.ctx.departure && this.ctx.departure.phase !== 'airborne') this.departurePrompt();   // the step it is waiting at
  }

  disengageDemo() { if (this.controls.disengageAutopilot()) this.announceTakeover(); }
  announceTakeover() {
    this.emit('demo', { engaged: false });
    this.message('AUTOPILOT DISENGAGED — you have control', '', 2.5);
    this.log('demo', 'disengaged');
    // taken over before the take-off: the step it is at, on the step control now and in words in a moment
    if (this.ctx.arrival) { this.ctx.arrival.step = null; this.arrivalStep(); this.ctx.arrival.promptIn = 2.5; return; }
    const d = this.ctx.departure;
    if (d && d.phase !== 'airborne' && !(this.takeoff && this.takeoff.started)) { this.departurePrompt(true); this.taxiStep(true); d.promptIn = 2.5; }
  }

  /** The player's autothrottle engaged or disengaged: the switch, the levers taken by hand, or 2 s after touchdown. */
  announceAutothrottle(on, reason) {
    const st = this.sim.state;
    this.emit('control', { name: 'autothrottle', value: on });
    if (on) {
      this.message(`A/T ENGAGED — MCP SPD ${commandSpeed(this.sim.aircraft.input, st)} kts. Moving the thrust levers disconnects it`, '', 3);
      this.log('input', 'A/T engaged');
    } else if (reason === 'landed' || reason === 'reverse') {
      this.log('systems', reason === 'reverse' ? 'A/T disengaged: reverse selected' : 'A/T disengaged after touchdown');
    } else {
      this.message('A/T DISCONNECT', '', 2);
      this.log('input', reason === 'manual' ? 'A/T disconnected: thrust levers moved' : 'A/T disconnected');
    }
  }

  togglePause() {
    if (this.state === 'flying') { this.sim.paused = true; this.setState('paused'); }
    else if (this.state === 'paused') { this.sim.paused = false; this.setState('flying'); }
  }

  quitToMenu() {
    // left before its end: what was scored of it by then (js/logbook.js writes it down)
    const scored = this.state !== 'menu' && this.scoredSoFar();
    if (scored) { this.path.wait = 0; this.recordPath(0); this.mark('end'); this.ctx.finished = true; this.emit('left', { result: scored }); }
    this.setState('menu'); this.sim.paused = true;
  }

  reposition() {
    const demo = !!this.demoAp;
    this.controls.autoflight.disengage('reposition'); this.autoflightNews();
    this.sim.reposition();
    this.newAtc();
    if (this.sim.start.ground) {
      // back on the stand, as the flight began
      this.pushback = this.sim.start.stand ? new Pushback(this.sim.aircraft, this.sim.start.stand) : null;
      this.newTakeoff(); this.takeoffResult = null;
      this.ctx.departure = { phase: this.sim.start.lineUp ? 'lineup' : 'gate', enginesAsked: false };
      this.ctx.gaMode = false; this.ctx.wasLow = false;
      if (this.gpws) this.gpws.reset();
      this.path.seg++; this.path.wait = 0;
      this.ctx.circuit = null; this.forgetLanding();
      if (demo) this.engageDeparturePilot();
      if (this.controls.director) this.controls.enableDirector(new DeparturePilot(this.sim.aircraft, this.crew(), { guidance: true }));
      this.emit('reposition', { distanceNm: 0 }); this.log('reposition', this.sim.start.lineUp ? 'lined up again' : 'back at the gate');
      this.departurePrompt();
      return;
    }
    this.ctx.gaMode = false; this.ctx.wasLow = false; this.ctx.gaTimer = 0; this.ctx.touchAndGo = false; this.ctx.circuit = null;
    this.forgetLanding();
    // the autoland flies the new approach from the start (it keeps count of its go-arounds)
    const ap = this.controls.autopilot;
    if (ap) this.controls.engageAutopilot(Object.assign({}, ap.opts, { goAroundsFlown: ap.goArounds || 0 }));
    this.joinArrival();
    this.controls.autothrottle.repositioned(this.sim.state);
    if (this.gpws) this.gpws.reset();
    this.path.seg++; this.path.wait = 0;
    this.message(`REPOSITIONED — ${this.sim.start.distanceNm} nm final`, 'ga', 2.5);
    this.emit('reposition', { distanceNm: this.sim.start.distanceNm });
    this.log('reposition', 'back on final');
  }

  /** Repositioned from the ground: what the last landing and its taxi in left behind is not the next one's. */
  forgetLanding() {
    const c = this.ctx, taxied = !!c.arrival;
    Object.assign(c, { arrival: null, landing: null, noTaxi: false, slowT: 0, sixtyCalled: false, touchdownSeen: false, atTouchdown: undefined, finishTimer: 0,
      usedReversers: false, usedSpeedbrake: false, maxBrake: 0, maxReverseSlow: false, excursion: false, overrun: false, overrunSpeedKts: 0 });
    if (taxied) this.emit('departure', { phase: 'arrival', step: '' });
  }

  // ------------------------------------------------------------------ the radio
  /** Air traffic control for this flight (the menu's setting; opts.atc), from its beginning. Null without it: nothing is waited for. */
  newAtc() {
    this.atc = this.opts.atc ? new Atc({ scenarioId: this.opts.scenarioId, start: this.sim.start }) : null;
    // the other aircraft (the menu's setting; opts.traffic): js/traffic.js
    this.traffic = this.opts.traffic ? new Traffic({ start: this.sim.start, whole: !!this.opts.wholeFlight, radio: !!this.atc }) : null;
    this.emit('radio', { id: null });                       // nobody is speaking
  }

  /** The leg of the circuit being flown under vectors: after a take-off, or the autoland's after a go-around. Null otherwise. */
  circuitLeg() {
    const c = this.ctx.circuit, ap = this.demoAp;
    return c ? c.leg : ap && ap.phase === 'missed' ? ap.leg : null;
  }

  /** The heading a controller gives for that leg. */
  circuitHeading() { const c = this.ctx.circuit, leg = this.circuitLeg(); return c ? c.hdg : leg ? legVector(leg, this.sim.scenario, this.sim.state).hdg : null; }

  /** One step of the radio: what is said, and what a clearance lets the flight do. */
  radio(dt) {
    const c = this.ctx, ap = this.demoAp, st = this.sim.state, d = c.departure;
    // (a go-around is over for the controllers once the aircraft is back on a long final)
    const goingAround = c.gaMode && (ap && !ap.ground ? ap.phase === 'goaround' || ap.phase === 'missed' : !c.backOnFinal);
    for (const e of this.atc.update(dt, { st, departure: d, takeoff: this.takeoff, leg: this.circuitLeg(), hdg: this.circuitHeading(), goingAround, arrival: c.arrival || null, traffic: this.traffic })) {
      if (e.type === 'said') { this.emit('radio', { id: e.id, who: e.who, show: e.show }); this.log('radio', `${e.who}: ${e.show}`); continue; }
      this.log('radio', `cleared: ${e.what}`);
      if (e.what === 'push' && d.phase === 'gate') this.startPushback();
      else if (e.what === 'taxi' && d.phase === 'ready') this.departurePrompt();
      else if (e.what === 'lineup') this.message(`RUNWAY ${RUNWAY.ident}, LINE UP AND WAIT`, 'ga', 8);
      else if (e.what === 'takeoff' && this.takeoff && !this.takeoff.started) { if (d.phase === 'lineup') this.departurePrompt(); else this.message(this.takeoffBrief(this.briefed), 'ga'); }
      else if (e.what === 'land' && !ap) this.message(`RUNWAY ${RUNWAY.ident}, CLEARED TO LAND`, 'ga', 5);
    }
  }

  /** One step of the other aircraft, and what the player has to know of them. */
  trafficStep(dt) {
    const c = this.ctx, st = this.sim.state, d = c.departure, T = this.traffic, ap = this.demoAp;
    const calls = T.update(dt, { st, departure: d, leg: this.circuitLeg(), arrival: c.arrival || null });
    if (this.atc) for (const ids of calls) this.atc.overhear(ids);
    const near = T.hit(st);
    if (near && !this.sim.aircraft.damage.destroyed) { this.sim.aircraft.damage.collision = true; this.sim.aircraft.destroy('Collision with another aircraft'); return; }
    // at the holding point: why it waits, and without a tower to say so, that it need not any longer
    if (d && d.phase === 'taxi' && !d.holdPassed && RUNWAY.dir * st.x > ATC.readyX && st.z < 160 && !(this.atc && this.atc.cleared.lineup)) {
      const why = T.holdFor;
      if (why !== (d.holdFor || '')) {
        d.holdFor = why;
        if (why) { this.message(`HOLD SHORT OF RUNWAY ${RUNWAY.ident} — ${why === 'final' ? 'an aircraft is landing' : 'the aircraft ahead takes off first'}`, 'ga'); this.log('traffic', `hold short: ${why}`); }
        else if (!this.atc) { this.message(`RUNWAY ${RUNWAY.ident} — CLEARED TO LINE UP AND TAKE OFF`, 'ga', 6); d.told = true; }
      }
    }
    // taxiing up behind one
    c.gapQuiet = Math.max(0, (c.gapQuiet || 0) - dt);
    if (st.onGround && !ap && st.groundSpeed > 2.5 && Math.abs(st.z) > 45 && !c.gapQuiet && T.gap(st) < TRAFFIC.spacingM + 6 * st.groundSpeed - 15) { c.gapQuiet = 15; this.message('AIRCRAFT AHEAD — slow down', 'warn', 4); }
    // short final, and the runway is not free
    const nm = st.distToThreshold / NM, landing = !st.onGround && nm > 0 && nm < 0.6 && st.vs < 0 && !c.gaMode && Math.abs(st.lateralOffset) < 300;
    if (landing && !c.toldAround && !T.canLand) {
      c.toldAround = true; this.log('traffic', 'the runway is not free: go around');
      if (ap && ap.canGoAround) ap.goAround('an aircraft is on the runway');
      else this.message('GO AROUND — an aircraft is on the runway', 'warn', 8);
    }
    if (c.toldAround && (c.gaMode || st.agl > 250)) c.toldAround = false;
    // (the runway may have become free in the last seconds: then there is nothing to say)
    if (c.toldAround && st.onGround) { c.toldAround = false; if (!T.canLand) c.landedOnBusy = true; }
  }

  // ------------------------------------------------------------------ departure
  /** A long approach that is not along the runway's line (in the Alps, up the valley): under vectors until the localizer. */
  joinArrival() {
    if (!this.sim.start.at) return;
    const ap = this.controls.autopilot, k = new CircuitGuide(this.sim.scenario, 'arrival');
    if (ap) ap.joinCircuit('arrival'); else this.ctx.circuit = k;
    if (this.controls.director) this.controls.enableDirector(new Autopilot(this.sim.aircraft, { goAround: false })).joinCircuit('arrival');
    if (!ap) { this.message(k.text(), 'ga'); this.emit('vector', { leg: 'arrival', text: k.text() }); }
  }
  /** A departure's take-off is watched and graded (js/takeoff.js); an approach's start has none. */
  newTakeoff() {
    const start = this.sim.start, ac = this.sim.aircraft;
    // a departure's weight: the menu's choice (62 t if none)
    // the full procedures (the menu's choice, from the gate): a cold and dark aircraft with its systems
    this.systems = start.stand && this.opts.procedures === 'full' ? new Systems(ac, { cold: true }) : null;
    ac.systems = this.systems;
    if (start.ground) { const kg = TAKEOFF.weights.includes(this.opts.weightKg) ? this.opts.weightKg : TAKEOFF.weights[0]; ac.setMass(kg); ac.setFuel(TAKEOFF.fuel[kg]); }   // a departure burns its fuel
    this.takeoff = start.ground ? new TakeoffMonitor(ac, { wet: this.sim.scenario.wet, failure: this.takeoffFailure(), systems: this.systems, endFt: ALPS && this.opts.wholeFlight ? MISSED.turnAltFt : undefined }) : null;
    // lined up, the before-take-off checks are done: the trim in the green band, the autobrake at RTO
    if (start.lineUp) { ac.input.trim = ac.state.trim = takeoffTrim(ac, start.flaps); ac.input.autobrake = ac.state.autobrake = 5; }
  }

  /** The practice engine failure chosen in the menu: when and which engine, or none. 'surprise' draws from the flight's seed. */
  takeoffFailure() {
    let at = TAKEOFF.failures.includes(this.opts.failure) ? this.opts.failure : 'none';
    if (ALPS && RUNWAY.dir > 0) at = 'none';                 // (on one engine there is no way out to the west: only from 09, down the valley)
    const seed = this.seed, draw = ((seed * 9301 + 49297) % 233280) / 233280;
    if (at === 'surprise') at = draw < 1 / 3 ? 'none' : draw < 2 / 3 ? 'early' : 'v1';
    return at === 'none' ? null : { at, engine: seed % 2 };
  }

  /** The overhead panel page's content, with the full procedures: switches, lights, gauges, checklists. Null otherwise. */
  panelModel() {
    const sys = this.systems; if (!sys) return null;
    const st = this.sim.state, inp = this.sim.aircraft.input, d = this.ctx.departure, t = this.takeoff;
    const lists = this.ctx.arrival ? this.arrivalLists() : sys.checklists({ pushed: !!d && d.phase !== 'gate', flapsSet: TAKEOFF.flaps.includes(inp.flapIndex), trimSet: !!t && Math.abs(inp.trim - t.trim) <= TAKEOFF.trimBand, rto: inp.autobrake === 5, parkingBrake: st.parkingBrake });
    const current = lists.findIndex((l) => l.items.some((i) => !i.done));
    return { positions: Object.fromEntries(Object.keys(sys.sw).map((id) => [id, sys.position(id)])), lights: Object.fromEntries(Object.keys(sys.sw).map((id) => [id, sys.light(id)])), gauges: sys.gauges(), lists, current, power: sys.limits };
  }

  /** A take-off is ahead or under way: from the gate until it is complete, or has become a landing. */
  get departing() { return !!this.takeoff && !this.takeoff.done && !this.sim.aircraft.touchdown; }
  /** The take-off speeds and trim for the displays, while a take-off is ahead or under way. */
  takeoffInfo() {
    const t = this.takeoff;
    if (!t || t.done || (this.ctx.departure && this.ctx.departure.phase === 'airborne' && this.sim.state.agl > 600 * FT)) return null;
    return Object.assign({ trim: t.trim, rolling: t.started, rating: TAKEOFF.ratings[t.rating].id, lever: t.lever }, t.speeds);
  }

  /**
   * The speed to fly, for the displays: { kt, text, lo, hi, select (on the mode control panel) } on a take-off (VR on the runway, V2 + 15
   * in the climb, the clean speed from 1000 ft) and in the circuit after it. Null on an approach,
   * whose speed is Vref + 5.
   */
  speedTarget() {
    const t = this.takeoff, ac = this.sim.aircraft, st = ac.state, c = this.ctx.circuit, af = this.autoflight;
    // the autopilot's (with the landing flaps' own speed the displays show Vref + 5, as without it)
    if (af && (af.spdSel !== null || st.flapIndex < 4) && !this.departing) return { kt: af.speed, select: af.speed, text: `SPD ${af.speed}`, lo: af.speed - 10, hi: af.speed + 10 };
    if (c && !c.done && !c.closing) return { kt: c.speedKts, select: c.speedKts, text: `${c.speedKts} KT`, lo: c.speedKts - 10, hi: 250 };
    if (!this.departing) return null;
    const V = t.speeds;
    if (st.onGround) return st.surface === 'runway' ? { kt: V.v2, select: V.v2, text: `VR ${V.vr}`, lo: 0, hi: Infinity } : null;
    if (st.engineFailed.some(Boolean)) return { kt: V.v2 + 10, select: V.v2, text: `V2+10 ${V.v2 + 10}`, lo: V.v2, hi: V.v2 + 20 };
    if (st.agl < 1000 * FT) return { kt: V.v2 + 15, select: V.v2, text: `V2+15 ${V.v2 + 15}`, lo: V.v2 + 5, hi: V.v2 + 25 };
    const kt = cleanSpeed(ac.mass);
    return { kt, select: kt, text: `CLB ${kt}`, lo: V.v2 + 10, hi: TAKEOFF.maxKt };
  }

  /** On the runway before the roll: what is still to set, or the speeds. */
  takeoffBrief(problems = null) {
    const t = this.takeoff, V = t.speeds, speeds = `V1 ${V.v1} · VR ${V.vr} · V2 ${V.v2}`;
    const todo = { FLAPS: 'flaps 1, 5 or 15 ([[flapsDown]])', TRIM: `trim ${t.trim.toFixed(1)} nose up ([[trim]])`, SPEEDBRAKE: 'speedbrake down ([[speedbrake]])' };
    if (problems && problems.length) return `BEFORE TAKE-OFF — ${problems.map((p) => todo[p] || p.toLowerCase()).join(', ')}`;
    if (this.atc && !this.atc.cleared.takeoff) return `RUNWAY ${RUNWAY.ident}, LINE UP AND WAIT — ${speeds}`;
    return `RUNWAY ${RUNWAY.ident}${this.atc ? ', CLEARED FOR TAKE-OFF' : ''} — ${speeds}${V.stopLimited ? ' (V1 limited by the runway)' : ''} — [[toga]]: take-off thrust ${TAKEOFF.ratings[t.rating].id}, rotate at VR`;
  }

  /** What the take-off's monitor reported this step. */
  takeoffEvents(events) {
    const d = this.ctx.departure;
    for (const e of events) {
      if (e.type === 'brief') { this.briefed = e.problems; if (!d || d.phase !== 'lineup') this.message(this.takeoffBrief(e.problems), 'ga'); }
      else if (e.type === 'config') {
        this.message(`TAKEOFF CONFIG — ${e.problems.join(', ')}`, 'warn', 4); this.emit('takeoffConfig', { problems: e.problems });
        this.log('takeoff', `configuration warning: ${e.problems.join(', ').toLowerCase()}`);
      } else if (e.type === 'call') {
        const text = { eighty: '80 KNOTS', v1: 'V1', rotate: 'ROTATE', positive: 'POSITIVE RATE' }[e.call];
        if (e.call !== 'positive') this.message(text, '', 2);
        this.emit('takeoffCall', { call: e.call }); this.log('takeoff', text.toLowerCase());
      } else if (e.type === 'rejected') {
        this.message('REJECTED TAKE-OFF — brakes ([[brakes]]), speedbrakes ([[speedbrake]]), reverse ([[reverse]])', 'warn', 6);
        this.log('takeoff', `rejected at ${e.ias.toFixed(0)} kt`); this.mark('rejected', `${e.ias.toFixed(0)} kt`);
      } else if (e.type === 'engineFailure') {
        this.message(`ENGINE ${e.engine + 1} FAILURE`, 'warn', 6); this.emit('engineFailure', { engine: e.engine });
        this.log('takeoff', `engine ${e.engine + 1} failed at ${e.ias.toFixed(0)} kt`); this.mark('enginefail', `engine ${e.engine + 1}`);
      } else if (e.type === 'cleanup') {
        this.message(e.step === 'accelerate' ? '1000 FT — lower the nose, accelerate, flaps up on schedule ([[flapsUp]])' : 'CLIMB THRUST — thrust levers back to 90 % ([[thrustDown]])', 'ga', 7);
      } else if (e.type === 'done') {
        // the whole flight (the menu's choice): the take-off's debrief is kept, and the flight goes on
        // round the circuit to a landing. A rejected take-off ends the flight either way.
        if (this.opts.wholeFlight && this.takeoff.rec.liftoff && !this.sim.aircraft.damage.destroyed) {
          this.takeoffResult = evaluateTakeoff(this.takeoff, this.sim.aircraft);
          this.sim.aircraft.forgetTouchdown();   // (it may have settled back once on one engine: not the landing)
          this.ctx.circuit = new CircuitGuide(this.sim.scenario);
          this.message(`TAKE-OFF COMPLETE: ${this.takeoffResult.score} — now the circuit and the landing`, 'ga', 5);
          this.log('takeoff', `complete: ${this.takeoffResult.score} points`); this.mark('takeoffend', `${this.takeoffResult.score}`);
          // a demo goes on with the autoland; Flight School's flight director follows the same circuit
          if (this.departureDemo) this.controls.engageAutopilot({}).joinCircuit();
          if (this.controls.director) this.controls.enableDirector(new Autopilot(this.sim.aircraft, { goAround: false })).joinCircuit();
        } else this.finish();
      }
    }
  }

  // ------------------------------------------------------------------ the taxi in
  /** This flight goes on to the gate after its landing: a whole flight from the gate, or another flight that lands and chose to (the menu). */
  get taxiesIn() { const s = this.sim.start, o = this.opts; return s.stand ? !!o.wholeFlight : !!o.taxiIn && (!s.ground || !!o.wholeFlight); }
  /** The stand this flight leaves or comes to (its index), which is kept free of the parked airliner; null: neither. */
  get ownStand() { return this.sim.start.stand ? this.sim.start.stand.index : this.taxiesIn ? TAXI_IN_STAND.index : null; }

  /** The roll-out has slowed to taxi speed: the landing is judged here, and unless it failed the taxi in begins. */
  landingComplete() {
    const c = this.ctx, ac = this.sim.aircraft, st = ac.state;
    const L = evaluateLanding(ac, Object.assign({}, c, { taxiIn: true }));
    if (!L.success) { c.arrival = null; c.noTaxi = true; return; }       // it ends where it stops, as any landing
    c.landing = L; c.arrival = new TaxiIn(st);
    ac.tillerAssist = true;
    this.mark('slow'); this.emit('landed', { result: L }); this.log('taxiin', `landing complete: ${L.score} points, exit ${c.arrival.exitName}`);
    if (this.demoAp) this.controls.engagePilot(new ArrivalPilot(ac, this.crew()));
    this.arrivalStep(); this.arrivalPrompt(`LANDING COMPLETE: ${L.score} — `);
  }

  /** What the crew is told on the way in. */
  arrivalPrompt(first = '') {
    const a = this.ctx.arrival; if (!a) return;
    const gate = a.stand + 1, demo = this.crewDemo && !first ? 'DEMO: ' : '';
    if (a.phase === 'runway') {
      this.message(first + demo + (a.turnRound ? `no exit ahead: turn round on the runway at walking pace, then vacate at ${a.exitName}` : `vacate ${terminalSide()} at ${a.exitName}, then taxi to gate ${gate}. Slow to 10 kt for the turn`), 'ga');
    } else if (a.phase === 'taxi') this.message(`${demo}RUNWAY VACATED — speedbrake down ([[speedbrake]]), flaps up ([[flapsUp]]). Follow the line to gate ${gate}`, 'ga', 14);
    else if (a.phase === 'stand') this.message(`${demo}GATE ${gate}: ${a.dockText()}`, 'ga');
    else if (a.phase === 'parked') this.message(demo + (this.systems ? 'PARKED — the shutdown checklist ([[panel]]): power from the APU or the stand, then the start levers to CUTOFF' : 'PARKED — [[departure]]: shut down the engines'), 'ga');
    else this.message(`${demo}GATE ${gate}, ENGINES OFF${this.systems && !this.crewDemo ? ' — finish the checklist ([[panel]]), then [[departure]]: end the flight' : ''}`, 'ga');
  }

  /** The step control on the taxi in: the parking brake and the shutdown on the stand; elsewhere, stopped, an end to the flight. */
  arrivalStep() {
    const a = this.ctx.arrival, E = this.sim.aircraft.engines, running = E.some((e) => e.running && !e.failed); if (!a) return;
    let step = '';
    if (this.crewDemo) step = '';
    else if (a.phase === 'parked') step = running && !this.systems ? 'SHUT DOWN ENGINES' : '';
    else if (a.phase === 'off') step = this.systems ? 'END THE FLIGHT' : '';
    else if (a.stopped) step = a.dock && a.dock.ready ? 'SET PARKING BRAKE' : 'END THE FLIGHT HERE';
    if (step !== a.step) { a.step = step; this.emit('departure', { phase: 'arrival', step }); }
  }

  /** The step control pressed on the taxi in. */
  arrivalAction() {
    const a = this.ctx.arrival, ac = this.sim.aircraft;
    if (a.phase === 'parked') {
      if (this.systems) return;                                          // the start levers are on the panel
      for (const i of [0, 1]) ac.stopEngine(i);
      this.emit('control', { name: 'departure', value: 'shutdown' }); this.log('taxiin', 'engines shut down');
    } else if (a.phase === 'off') { if (this.systems) this.finish(); }
    else if (a.stopped && a.dock && a.dock.ready) { if (!this.sim.state.parkingBrake) this.toggleParkingBrake(); }
    else if (a.stopped) {
      a.rec.ended = a.phase === 'runway' ? 'on the runway' : a.phase === 'taxi' ? 'on the taxiway' : a.dock.toGo > TAXI_IN.stand.shortM ? 'short of the stand' : 'off the stand\'s line';
      this.log('taxiin', `ended ${a.rec.ended}`); this.finish();
    }
  }

  /** One step of the taxi in: what the rules report, the docking, the brake and the engines on the stand. */
  taxiInStep(dt) {
    const c = this.ctx, a = c.arrival, ac = this.sim.aircraft, st = ac.state, inp = ac.input;
    if (!st.onGround && st.agl > 5) { c.arrival = null; c.landing = null; c.slowT = 0; ac.tillerAssist = false; this.emit('departure', { phase: 'arrival', step: '' }); return; }   // it took off again
    for (const e of a.update(dt, st, inp, ac)) {
      if (e.type === 'missed') { this.message(e.turnRound ? 'NO EXIT LEFT — turn round on the runway at walking pace and follow the line' : `EXIT MISSED — the next is ${e.exit}`, 'warn', 6); this.log('taxiin', e.turnRound ? 'no exit left' : `exit missed, next ${e.exit}`); }
      else if (e.type === 'reroute') { this.message(`EXIT ${e.exit} — follow the line`, 'ga', 5); this.log('taxiin', `took exit ${e.exit}`); }
      else if (e.type === 'vacated') { this.mark('vacate', e.exit); this.log('taxiin', `runway vacated at ${e.exit}`); this.arrivalPrompt(); }
      else if (e.type === 'grass') { this.message('OFF THE PAVEMENT — steer back slowly', 'warn', 5); this.log('taxiin', 'a wheel left the pavement'); }
      else if (e.type === 'dock') { this.log('taxiin', `stand ${a.stand + 1} ahead`); }
      else if (e.type === 'struck') { this.emit('damage', { type: 'collision', reason: 'Struck the terminal' }); this.log('damage', 'the nose struck the terminal'); this.finish(); return; }
    }
    if (a.phase === 'stand') {
      const text = a.dockText(); if (text && text !== a.told) { a.told = text; this.arrivalPrompt(); }
      if (st.parkingBrake && a.stopped && a.dock.ready) {
        a.park(st); if (this.systems) this.systems.connectGroundPower();
        this.log('taxiin', `parked ${a.rec.parked.toGo.toFixed(1)} m from the mark`); this.mark('gate'); this.arrivalPrompt();
      }
    }
    if (a.phase === 'parked' && ac.engines.every((e) => !e.running || e.failed)) { a.phase = 'off'; a.offT = 0; this.arrivalPrompt(); }
    if (a.promptIn > 0 && (a.promptIn -= dt) <= 0) this.arrivalPrompt();
    this.arrivalStep();
    // simplified, the flight ends as the fans run down; with the systems when the crew says so (a demo: its checklists done)
    if (a.phase === 'off') {
      a.offT += dt;
      if (!this.systems && a.offT > 6) this.finish();
    }
  }

  /** The after-landing and shutdown checklists, with the full procedures. */
  arrivalLists() {
    const st = this.sim.state, inp = this.sim.aircraft.input, a = this.ctx.arrival;
    return this.systems.arrivalChecklists({ flapsUp: inp.flapIndex === 0, speedbrakeDown: inp.speedbrake < 0.05 && !inp.speedbrakeArmed, autobrakeOff: inp.autobrake === 0, parked: st.parkingBrake && (a.phase === 'parked' || a.phase === 'off') });
  }

  /**
   * The next step of a departure from the gate, one control for all of them: request the pushback,
   * start the engines (no. 2, then no. 1 follows by itself), release the parking brake.
   */
  departureStep() {
    const d = this.ctx.departure, ac = this.sim.aircraft;
    if (this.ctx.arrival) { this.arrivalAction(); return; }              // (an arrival has no departure)
    if (!d) return;
    if (d.phase === 'gate') {
      const sys = this.systems, missing = sys ? sys.pushbackProblems() : [];
      if (missing.length) { this.message(`PUSHBACK NOT READY — first: ${missing.join('; ')}`, 'warn', 6); return; }
      // with a controller to ask, the tug waits for the approval (radio())
      if (this.atc && !this.atc.cleared.push) {
        if (this.atc.askPush()) { d.asked = true; this.emit('control', { name: 'departure', value: 'ask' }); this.log('departure', 'pushback requested'); this.departurePrompt(); }
        return;
      }
      this.startPushback(); return;
    } else if ((d.phase === 'push' || d.phase === 'pushed') && !d.enginesAsked && !this.systems) {
      d.enginesAsked = true; ac.startEngine(1);
      this.emit('control', { name: 'departure', value: 'start' });
    } else if (d.phase === 'ready' || d.phase === 'lineup') {
      if (d.phase === 'ready' && this.atc && !this.atc.cleared.taxi) { this.message(this.atc.missing('taxi'), '', 2.5); d.promptIn = 2.5; return; }
      this.setParkingBrake(false); d.phase = d.phase === 'lineup' ? 'cleared' : 'taxi';
      this.emit('control', { name: 'parkingBrake', value: false }); this.log('input', 'parking brake released');
    } else if (d.phase === 'taxi' || d.phase === 'cleared') {
      // on the way to the runway: the same control sets the parking brake once stopped, and releases it
      const st = this.sim.state;
      if (!st.onGround || (!st.parkingBrake && st.groundSpeed > 0.5)) return;
      this.action('parkingBrake'); this.taxiStep(true);
      return;
    } else return;
    this.departurePrompt();
  }

  /** The tug pushes. */
  startPushback() {
    const d = this.ctx.departure;
    if (this.systems) this.systems.disconnectGroundPower();
    this.setParkingBrake(false); this.pushback.start(); d.phase = 'push';
    this.emit('control', { name: 'departure', value: 'push' }); this.log('departure', 'pushback started');
    this.departurePrompt();
  }

  /** While taxiing: offer the parking brake on the step control when the aircraft has stopped. */
  taxiStep(now = false) {
    const d = this.ctx.departure, st = this.sim.state;
    if (!d || this.departureDemo || (d.phase !== 'taxi' && d.phase !== 'cleared')) return;
    const step = !st.onGround ? '' : st.parkingBrake ? 'RELEASE PARKING BRAKE' : st.groundSpeed < 0.5 && st.throttle < 0.1 ? 'SET PARKING BRAKE' : '';
    if (step !== d.step || now) { d.step = step; this.emit('departure', { phase: d.phase, step }); }
  }

  /** The parking brake lever, on the ground. Returns whether it moved. */
  toggleParkingBrake() {
    const st = this.sim.state, on = !this.sim.aircraft.input.parkingBrake;
    if (!st.onGround || st.towed) return false;
    this.setParkingBrake(on);
    this.emit('control', { name: 'parkingBrake', value: on }); this.log('input', `parking brake ${on ? 'set' : 'released'}`);
    this.message(on ? 'PARKING BRAKE SET' : 'PARKING BRAKE RELEASED', '', 2);
    return true;
  }
  setParkingBrake(on) { this.sim.aircraft.input.parkingBrake = this.sim.state.parkingBrake = on; }

  /** The instructor on a departure: taxi speed, the configuration, the rotation, the climb. */
  departureHints() {
    const st = this.sim.state, inp = this.sim.aircraft.input, d = this.ctx.departure, t = this.takeoff, V = t.speeds, hints = [], kt = st.groundSpeed / KTS, aglFt = st.agl / FT;
    if (st.onGround && !t.started) {
      if (d && (d.phase === 'gate' || d.phase === 'push' || d.phase === 'pushed' || d.phase === 'ready' || d.phase === 'lineup')) return hints;
      if (st.surface === 'grass') hints.push('<b>You are on the grass.</b> Steer back to the pavement, slowly.');
      else if (st.surface !== 'runway' && kt > 22) hints.push('Taxi speed: <b>brake to about 15 kt</b> ([[brakes]]), 8 kt before a turn.');
      else if (st.surface !== 'runway' && kt < 1 && !st.parkingBrake && inp.throttle < 0.05) hints.push('A little thrust ([[thrustUp]]) gets you moving; take it off once you roll.');
    } else if (st.onGround) {
      if (t.rec.rejected) hints.push('<b>Stop:</b> brakes ([[brakes]]), speedbrakes ([[speedbrake]]), reverse ([[reverse]]).');
      else if (st.engineFailed.some(Boolean)) hints.push(st.ias < V.v1 ? '<b>Engine failure before V1: stop.</b> Close the thrust levers ([[thrustDown]]).' : '<b>Engine failure: go.</b> Rudder towards the live engine ([[rudder]]), rotate gently.');
      else if (st.ias >= V.vr && st.pitch < 3 * DEG) hints.push('<b>Rotate:</b> pull smoothly to 15° ([[pitch]]).');
      else if (Math.abs(st.lateralOffset) > 5) hints.push('Back to the centreline with the rudder ([[rudder]]).');
    } else {
      const out = st.engineFailed.some(Boolean), lo = V.v2 + (out ? 0 : 10), hi = V.v2 + (out ? 20 : 25);
      if (st.gearDown && st.vs > 1.5 && aglFt > 30) hints.push('Positive rate: <b>gear up</b> ([[gear]]).');
      if (!out && aglFt >= 1500 && inp.throttle > 0.905) hints.push('Above 1500 ft: <b>climb thrust</b>, the levers back to 90 % ([[thrustDown]]).');
      if (aglFt < 1000 || out) { if (st.ias < lo) hints.push(`Slow: lower the nose a little (aim for ${lo} to ${hi} kt).`); else if (st.ias > hi + 5) hints.push(`Fast: raise the nose a little (aim for ${lo} to ${hi} kt).`); }
      else if (st.flapIndex > 0) hints.push('Above 1000 ft: let the speed build and bring the <b>flaps up</b> a notch at a time ([[flapsUp]]).');
      if (Math.abs(st.roll) > 12 * DEG) hints.push('Wings level.');
    }
    return hints;
  }

  /** The tug has stopped: parking brake set, tug away. */
  pushbackDone() {
    const d = this.ctx.departure, ac = this.sim.aircraft;
    this.setParkingBrake(true);
    d.phase = ac.engines.every((e) => e.running && !e.starting) ? 'ready' : 'pushed';
    this.log('departure', 'pushback complete'); this.emit('control', { name: 'parkingBrake', value: true });
    this.departurePrompt();
  }

  /** What a watcher is told at this step of a departure demo, or '' for the take-off's own messages. */
  demoPrompt(engines) {
    const d = this.ctx.departure, say = {
      gate: this.systems ? 'COLD AND DARK, the crew works the overhead panel — [[panel]] shows it' : `GATE ${this.sim.start.stand ? this.sim.start.stand.index + 1 : ''}`,
      push: this.systems ? 'PUSHBACK, the engines started on the overhead panel — [[panel]] shows it' : `PUSHBACK${engines ? `, ${engines}` : ''}`,
      ready: this.systems ? 'ENGINES RUNNING, the after-start checklist — [[panel]] shows it' : 'ENGINES RUNNING — flaps 5, the trim, the autobrake at RTO',
      taxi: `TAXI TO RUNWAY ${RUNWAY.ident} VIA A, ${connectorName(TAXI_CONNECTOR_INDEX)} — 15 kt, 8 kt in the turns`, lineup: `RUNWAY ${RUNWAY.ident}, CLEARED FOR TAKE-OFF` };
    // (while a controller is still to answer)
    if (d.asked && d.phase === 'gate') say.gate = 'PUSHBACK REQUESTED';
    if (this.atc && !this.atc.cleared.takeoff) say.lineup = `RUNWAY ${RUNWAY.ident}, LINED UP`;
    say.pushed = this.systems ? say.push : `PUSHBACK COMPLETE${engines ? `, ${engines}` : ''}`;
    return say[d.phase] ? `DEMO: ${say[d.phase]}` : '';
  }

  /** What the crew is told at this step, and the step the one control would take next. `quiet`: the step only. */
  departurePrompt(quiet = false) {
    const d = this.ctx.departure; if (!d) return;
    const E = this.sim.aircraft.engines, starting = E[1].starting ? 2 : E[0].starting ? 1 : 0;
    const engines = starting ? `ENGINE ${starting} STARTING` : '';
    const atc = this.atc, waits = atc && ((d.phase === 'gate' && d.asked) || (d.phase === 'ready' && !atc.cleared.taxi));   // for a controller's answer
    let text = '', step = '';
    if (this.departureDemo && (text = this.demoPrompt(engines))) {
      this.message(text, 'ga'); d.step = ''; this.emit('departure', { phase: d.phase, step: '' });
      return;
    }
    if (waits) {
      if (!quiet) this.message(d.phase === 'gate' ? 'PUSHBACK REQUESTED — the tug waits for the approval' : `ENGINES ${this.systems ? 'RUNNING — the after-start checklist ([[panel]]), and' : 'STABLE —'} the taxi clearance is on its way`, 'ga');
      d.step = ''; this.emit('departure', { phase: d.phase, step: '' });
      return;
    }
    if (this.systems && ['gate', 'push', 'pushed', 'ready'].includes(d.phase)) {
      // the full procedures: the crew works the overhead panel; the one control is the tug and the brake
      if (d.phase === 'gate') { text = 'COLD AND DARK — [[panel]]: the overhead panel and its checklists. Then [[departure]]: the pushback'; step = 'PUSHBACK'; }
      else if (d.phase === 'ready') { text = 'ENGINES RUNNING — the after-start checklist ([[panel]]), then [[departure]]: release the parking brake'; step = 'RELEASE PARKING BRAKE'; }
      else text = `${d.phase === 'push' ? 'PUSHBACK' : 'PUSHBACK COMPLETE'} — start the engines on the panel ([[panel]]): start switch to GRD, at 25 % N2 the start lever to IDLE`;
      if (!quiet) this.message(text, 'ga');
      d.step = step; this.emit('departure', { phase: d.phase, step });
      return;
    }
    if (d.phase === 'gate') { text = `GATE ${this.sim.start.stand.index + 1} — [[departure]]: request the pushback`; step = 'PUSHBACK'; }
    else if (d.phase === 'push') { text = d.enginesAsked ? `PUSHBACK — ${engines || 'ENGINES RUNNING'}` : 'PUSHBACK — [[departure]]: start the engines'; step = d.enginesAsked ? '' : 'START ENGINES'; }
    else if (d.phase === 'pushed') { text = d.enginesAsked ? `PUSHBACK COMPLETE — ${engines}` : 'PUSHBACK COMPLETE, parking brake set — [[departure]]: start the engines'; step = d.enginesAsked ? '' : 'START ENGINES'; }
    else if (d.phase === 'ready') { text = 'ENGINES STABLE — [[departure]]: release the parking brake and taxi'; step = 'RELEASE PARKING BRAKE'; }
    else if (d.phase === 'lineup') { text = `RUNWAY ${RUNWAY.ident}, ${!atc || atc.cleared.takeoff ? 'CLEARED FOR TAKE-OFF' : 'LINED UP'} — [[departure]]: release the parking brake`; step = 'RELEASE PARKING BRAKE'; }
    else if (d.phase === 'cleared') text = this.takeoffBrief();
    else if (d.phase === 'taxi') text = `TAXI TO RUNWAY ${RUNWAY.ident} VIA A, ${connectorName(TAXI_CONNECTOR_INDEX)} — follow the line: ${terminalSide()} to taxiway A, ${otherSide()} along it, ${terminalSide()} onto ${connectorName(TAXI_CONNECTOR_INDEX)}. [[rudder]] steers the nosewheel`;
    else if (d.phase === 'airborne') text = 'POSITIVE RATE — [[gear]]: gear up';
    if (!quiet) this.message(text, 'ga', d.phase === 'taxi' ? 14 : d.phase === 'airborne' ? 6 : 0);
    d.step = step;
    this.emit('departure', { phase: d.phase, step });
  }

  /** A go-around: TO/GA pressed (manual), detected from the flying, or the autoland's (with its reason). */
  beginGoAround(manual, reason = '') {
    if (this.ctx.gaMode) return;
    this.ctx.gaMode = true; this.ctx.gaTimer = 0; this.ctx.goArounds++; this.ctx.gaMaxAgl = this.sim.state.agl; this.ctx.gaStartAgl = this.sim.state.agl; this.ctx.backOnFinal = false;
    this.message(reason ? `AUTOLAND GO-AROUND — ${reason}. [[reposition]]: back on final` : 'GO-AROUND — pitch up, gear up, flaps 15. [[reposition]]: back on final', 'ga');
    this.emit('goaround', { manual, reason });
    this.mark('goaround', reason ? `autoland: ${reason}` : (manual ? 'TO/GA' : 'go-around'));
    this.log('goaround', reason ? `autoland: ${reason}` : (manual ? 'TOGA pressed' : 'detected'));
  }

  // ------------------------------------------------------------------ per frame
  /** Advance by a frame's time (s). Returns the simulated time that passed. */
  update(frameDt) {
    const st = this.sim.state;
    if (this.state === 'flying' && this.controls.frame(Math.min(frameDt, 1.0) * this.sim.timeScale, frameDt, st)) this.announceTakeover();
    const steps = this.sim.update(frameDt);
    if (steps === 0 || this.sim.paused) return 0;
    const dt = steps * this.sim.fixedDt;
    this.time += dt;
    this.ctx.elapsed += dt;
    this.track(dt);
    if (!this.ctx.finished) { this.recordPath(dt); if (!this.ctx.arrival) this.recordReplay(dt); }   // (the replay is the landing's, not the taxi in's)
    if (this.state === 'flying' && this.mode === 'training') this.instructor(dt);
    return dt;
  }

  terrainAhead() {
    const st = this.sim.state;
    if (st.onGround) return false;
    if (this._taT !== undefined && st.time - this._taT < 0.5) return this._taV;
    this._taT = st.time;
    this._taV = terrainAhead(st);
    return this._taV;
  }

  track(dt) {
    const ac = this.sim.aircraft, st = ac.state, inp = ac.input, c = this.ctx;
    if (st.reverser > 0.5) c.usedReversers = true;
    // the pilot monitoring's "sixty knots" on the roll-out, once per landing (in gusts the airspeed
    // crosses 60 kts more than once): reverse idle from here. Max reverse still held 2 s after the
    // call (time to react), below 60 kts, is noted in the debrief.
    const revKts = AC.engines.reverseIdleKts;
    if (st.onGround && ac.touchdown && !c.sixtyCalled && c.iasPrev > revKts && st.ias <= revKts) {
      c.sixtyCalled = true; c.sixtyT = c.elapsed;
      this.message(`${revKts} KNOTS`, '', 2); this.emit('sixtyKnots');
    }
    if (c.sixtyCalled && c.elapsed - c.sixtyT > 2 && st.onGround && inp.reverse && inp.reverseLevel > 0.5 && st.ias < revKts && st.groundSpeed > 5 * KTS) c.maxReverseSlow = true;
    c.iasPrev = st.ias;
    if (st.speedbrake > 0.5 && st.onGround) c.usedSpeedbrake = true;
    c.maxBrake = Math.max(c.maxBrake, st.brake);
    if (!st.onGround) c.minAglOnApproach = Math.min(c.minAglOnApproach, st.agl);
    const ap = this.demoAp;
    // go-around detection: was low, then full thrust + climbing
    if (!st.onGround && st.agl < 1500 * FT && st.distToThreshold > -200) c.wasLow = true;
    // automatic detection: full thrust held for 2 s while climbing away (a sloppy approach that
    // briefly balloons with high thrust must not count as a go-around)
    if (!st.onGround && inp.throttle > 0.9) { c.togaT = (c.togaT || 0) + dt; c.togaMinAgl = Math.min(c.togaMinAgl === undefined ? st.agl : c.togaMinAgl, st.agl); }
    else { c.togaT = 0; c.togaMinAgl = undefined; }
    // (nor the thrust and the climbs of the circuit after a take-off)
    if (!c.gaMode && !c.circuit && c.wasLow && !st.onGround && c.togaT > 2 && st.vs > 2 && st.agl - c.togaMinAgl > 15 && !ac.touchdown) this.beginGoAround(false);
    if (c.gaMode) {
      c.gaTimer += dt; c.gaMaxAgl = Math.max(c.gaMaxAgl, st.agl);
      if (c.gaTimer > 8 && st.agl > 900 * FT && inp.gearDown === false && !this._gaHint) {
        this._gaHint = true;
        this.message(ap ? `MISSED APPROACH — climbing to ${MISSED.altFt} ft, then vectors for another approach. [[reposition]]: back on final`
          : `GO-AROUND complete — climb to ${MISSED.altFt} ft: vectors for another approach follow. Or [[reposition]]: back on final`, 'ga');
      }
      // flown by the player: radar vectors round the circuit to another approach, as after a take-off
      if (!ap && !c.circuit && !c.backOnFinal && c.gaTimer > 8 && st.agl > 1000 * FT && !st.onGround) {
        c.circuit = new CircuitGuide(this.sim.scenario);
        if (this.controls.director) this.controls.enableDirector(new Autopilot(this.sim.aircraft, { goAround: false })).joinCircuit();
      }
      // climbing away after a touch-and-go: that contact is not the landing to grade
      if (!st.onGround && st.agl > 50 * FT && (ac.touchdown || (ac.landingTouches && ac.landingTouches.length))) {
        ac.forgetTouchdown(); c.touchAndGo = false; c.touchdownSeen = false; c.atTouchdown = undefined; c.sixtyCalled = false;
      }
      // the go-around ends if the pilot is back on a stabilised approach below 1000 ft
      if (c.gaTimer > 30 && st.agl < 1000 * FT && st.vs < 0 && inp.throttle < 0.8) { c.gaMode = false; this._gaHint = false; this.message(''); this.log('goaround', 'ended, approach resumed'); }
    }
    // what the aircraft reported: touchdown, spoilers, bounces, damage
    for (const e of ac.events.splice(0)) {
      if (e.type === 'touchdown') {
        c.touchdownSeen = true;
        // the touchdown that is graded: flown onto the runway by the player's autothrottle or not
        if (c.atTouchdown === undefined) c.atTouchdown = this.controls.autothrottle.engaged;
        this.emit('touchdown', { sink: e.sink, hard: e.sink > AC.gear.hardSink, distFromThreshold: e.distFromThreshold });
        this.log('touchdown', `${(e.sink / 0.00508).toFixed(0)} fpm at ${e.distFromThreshold.toFixed(0)} m`);
        // the wheels on the runway in the first seconds of a go-around, or with go-around thrust
        // set: a touch-and-go, not the landing
        if (c.gaMode && (inp.throttle > 0.8 || c.gaTimer < 8)) { c.touchAndGo = true; this.log('goaround', 'touch-and-go: the wheels touched during the go-around'); }
        else if (c.gaMode) c.gaMode = false;
        this.mark(c.touchAndGo && c.gaMode ? 'touchandgo' : 'touchdown', `${(e.sink / 0.00508).toFixed(0)} fpm`);
      } else if (e.type === 'spoilers') { this.emit('spoilers'); this.log('systems', 'ground spoilers deployed'); }
      else if (e.type === 'liftoff') { this.log('bounce', `bounce ${e.bounce}`); }
      else if (e.type === 'engineStart') { this.log('systems', `engine ${e.engine + 1} start`); this.emit('engineStart', { engine: e.engine }); }
      else if (e.type === 'engineStable') {
        this.log('systems', `engine ${e.engine + 1} stable at idle`);
        const d = c.departure;
        if (d) {
          if (!this.systems && e.engine === 1) ac.startEngine(0);              // no. 2 first, then no. 1, as crews start them
          else if (d.phase === 'pushed' && ac.engines.every((x) => x.running && !x.starting)) d.phase = 'ready';
          this.departurePrompt();
        }
      }
      else if (e.type === 'rtoBrake') { this.message('RTO — MAXIMUM BRAKING', 'warn', 4); this.log('systems', 'RTO autobrake'); }
      else if (e.type === 'autobrakeDisarm') {
        this.message('AUTOBRAKE DISARM', '', 2.5);
        this.emit('control', { name: 'autobrake', value: 0 });
        this.log('systems', `autobrake disarmed: ${e.reason}`);
      }
      else if (DAMAGE.includes(e.type)) {
        this.emit('damage', { type: e.type, reason: e.reason });
        this.log('damage', e.reason || e.type);
        if (e.type === 'destroyed') c.crashSeen = true;
      } else if (e.type === 'hardlanding') { this.log('damage', 'hard landing'); }
    }
    this.taxiStep();
    if (c.departure && c.departure.promptIn > 0 && (c.departure.promptIn -= dt) <= 0) this.departurePrompt();
    // the systems' news: the APU, the starters, an aborted start
    if (this.systems) for (const e of this.systems.events.splice(0)) {
      const n = (e.engine ?? 0) + 1;
      if (e.type === 'apuRunning') this.message('APU RUNNING', '', 3);
      else if (e.type === 'starter') this.emit('engineStart', { engine: e.engine });
      else if (e.type === 'lightoff') this.message(`ENGINE ${n} LIGHT-OFF`, '', 3);
      else if (e.type === 'startAborted') { this.message(`ENGINE ${n} START ABORTED — ${e.reason}. Start lever to CUTOFF for 20 s`, 'warn', 9); this.emit('takeoffConfig', { problems: ['START'] }); }
      else if (e.type === 'engineShutdown' && !c.arrival) this.message(`ENGINE ${n} SHUT DOWN`, 'warn', 4);
      else if (e.type === 'fireTest') { this.message('FIRE WARNING TEST', 'warn', 3); this.emit('fireTest'); }
      else if (e.type === 'cabinAltitude') { this.message('CABIN ALTITUDE — a pack on, with bleed air ([[panel]])', 'warn', 8); this.emit('takeoffConfig', { problems: ['CABIN'] }); }
      if (e.type !== 'starter') this.log('systems', `${e.type}${e.engine !== undefined ? ' ' + n : ''}${e.reason ? ': ' + e.reason : ''}`);
    }
    // a go-around is over once the vectors have brought the flight back to the ILS (or it descends again)
    if (c.gaMode && ((c.circuit && c.circuit.closing) || (!c.circuit && c.gaTimer > 60 && st.vs < 0))) c.backOnFinal = true;
    this.autoflightNews();
    // the circuit after a take-off or a go-around: each vector as its leg begins, until established on the ILS
    if (c.circuit) {
      const leg = c.circuit.update(st);
      if (leg) { const text = leg === 'established' && this.atc ? `ESTABLISHED ON THE LOCALIZER, RUNWAY ${RUNWAY.ident}` : c.circuit.text(); this.message(text, 'ga', leg === 'established' ? 8 : 0); this.emit('vector', { leg, text }); this.log('circuit', leg); }
      if (c.circuit.done) c.circuit = null;
    }
    // the holding point: the tower's clearance came on the way to it; without the radio it comes here,
    // unless one of the other aircraft is in the way (trafficStep)
    if (c.departure && c.departure.phase === 'taxi' && !c.departure.holdPassed && st.onGround && pastHoldingPoint(st.x, st.z)) {
      c.departure.holdPassed = true; this.log('departure', 'passed the holding point');
      if (!this.atc && this.traffic && this.traffic.holdFor) { c.departure.incursion = true; this.message(`HOLD SHORT OF RUNWAY ${RUNWAY.ident} — it is not free`, 'warn', 6); this.log('departure', 'on to the runway while it was not free'); }
      else if (!this.atc) { if (!c.departure.told) this.message(`RUNWAY ${RUNWAY.ident} — CLEARED TO LINE UP AND TAKE OFF`, 'ga', 6); }
      else if (!this.atc.cleared.lineup) { c.departure.incursion = true; this.message(this.atc.missing('lineup'), 'warn', 6); this.log('departure', 'on to the runway without a clearance'); }
    }
    if (this.traffic && !c.finished && this.state === 'flying') this.trafficStep(dt);
    if (this.atc && !c.finished) {
      // take-off thrust before the clearance: the take-off is flown, and the debrief has a word on it
      if (this.takeoff && this.takeoff.started && !c.rollSeen) { c.rollSeen = true; if (!this.atc.cleared.takeoff) { c.departure.uncleared = true; this.message(this.atc.missing('takeoff'), 'warn', 4); this.log('departure', 'took off without a clearance'); } }
      if (this.state === 'flying') this.radio(dt);
    }
    if (this.takeoff && !c.finished) this.takeoffEvents(this.takeoff.update(dt, st, inp));
    if (c.finished) return;
    // a departure: off the ground
    if (c.departure && c.departure.phase !== 'airborne' && !st.onGround && st.agl > 5) {
      // (the wheels' contacts on the stand, the taxi and the roll are not the landing's, nor is a
      // moment back on the runway at lift-off)
      ac.forgetTouchdown();
      c.departure.phase = 'airborne'; this.log('departure', `airborne at ${st.ias.toFixed(0)} kt`); this.mark('takeoff', `${st.ias.toFixed(0)} kt`); this.departurePrompt();
    }
    // excursion / overrun
    if (st.onGround && ac.touchdown && !c.arrival) {
      if (st.surface === 'grass' && !st.beyondRunwayEnd && Math.abs(st.z) > RUNWAY.width / 2 && !c.excursion) { c.excursion = true; this.log('excursion', 'left the runway side'); }
      if (st.beyondRunwayEnd && !c.overrun) { c.overrun = true; c.overrunSpeedKts = st.groundSpeed / KTS; this.log('overrun', `${c.overrunSpeedKts.toFixed(0)} kts`); }
    }
    // on to the gate: at taxi speed the landing is judged, and the taxi in begins
    if (this.taxiesIn && (this.takeoffResult || !this.takeoff) && !c.arrival && !c.noTaxi && this.state === 'flying') {
      c.slowT = ac.touchdown && st.onGround && st.mainsOnGround && st.groundSpeed < TAXI_IN.startKt * KTS && !c.gaMode ? (c.slowT || 0) + dt : 0;
      if (c.slowT > 0.5) this.landingComplete();
    } else if (c.arrival && this.state === 'flying') this.taxiInStep(dt);
    // finish conditions
    if (!c.finished && this.state === 'flying') {
      const stopped = ac.touchdown && st.onGround && st.groundSpeed < 0.6 && !c.gaMode && (!c.arrival || ac.damage.gearCollapsed);
      const destroyed = ac.damage.destroyed;
      if (stopped || destroyed) {
        c.finishTimer += dt;
        if (c.finishTimer > (destroyed ? 2.5 : 1.5)) this.finish();
      } else c.finishTimer = 0;
      // flew off (e.g. missed approach and left the area)
      if (Math.abs(st.distToThreshold) > 40 * NM || Math.abs(st.z) > 30000) { this.log('abort', 'left the area'); this.finish(); }
    }
  }

  /** The score of a flight that has landed and taxied: its landing's and the taxi in's, and the take-off's before them. */
  arrivalScore() {
    const c = this.ctx, lists = this.systems ? this.arrivalLists().flatMap((l) => l.items) : null;
    const taxi = evaluateTaxiIn(c.arrival, this.sim.aircraft, { shutdown: lists && { done: lists.filter((i) => i.done).length, of: lists.length } });
    return this.takeoffResult ? wholeFlightResult(this.takeoffResult, c.landing, taxi) : arrivalResult(c.landing, taxi);
  }
  /** What a flight that is not over has been scored for: its landing (and take-off), or its take-off alone. Null: nothing yet. */
  scoredSoFar() {
    const c = this.ctx, a = c.arrival;
    if (c.finished || !this.opts) return null;
    if (!a) return this.takeoffResult;
    if (!a.rec.parked && !a.rec.ended) a.rec.ended = 'on the way to the gate';
    return this.arrivalScore();
  }

  finish() {
    const c = this.ctx;
    c.finished = true;
    // a departure ends with its take-off's debrief, unless the flight went on to a landing
    const T = this.takeoff, flewAway = !!T && T.done && T.rec.liftoff && !this.sim.state.onGround;
    let res = T && T.started && !this.takeoffResult && (!this.sim.aircraft.touchdown || flewAway) ? evaluateTakeoff(this.takeoff, this.sim.aircraft) : evaluateLanding(this.sim.aircraft, c);
    if (c.arrival) res = this.arrivalScore();
    else if (this.takeoffResult) res = wholeFlightResult(this.takeoffResult, res);
    const dep = c.departure;
    if (dep && (dep.incursion || dep.uncleared)) res.notes = [...res.notes, dep.uncleared ? 'The take-off roll began without the take-off clearance.' : this.atc ? 'Taxied on to the runway without a clearance.' : 'Taxied on to the runway while it was not free.'];
    if (c.landedOnBusy) res.notes = [...res.notes, 'Landed while another aircraft was on the runway: a go-around was called for.'];
    this.result = res;
    this.path.wait = 0; this.recordPath(0);
    if (!(c.arrival && c.arrival.rec.parked)) this.mark(this.sim.aircraft.damage.destroyed ? 'crash' : (this.sim.state.onGround ? 'stop' : 'end'), res.outcome);
    this.setState('finished');
    this.sim.paused = true;
    this.emit('instructor', { html: '' });
    this.message('');
    this.emit('finish', { result: res });
    this.log('result', `${res.outcome} ${res.score} ${res.grade} — ${res.headline}`);
  }

  // ------------------------------------------------------------------ training
  instructor(dt) {
    this._instT = (this._instT || 0) + dt;
    if (this._instT < 0.5) return;
    this._instT = 0;
    const st = this.sim.state, inp = this.sim.aircraft.input, c = this.ctx;
    if (this.departureDemo) { this.emit('instructor', { html: this.departureCommentary() }); return; }
    if (c.arrival) { this.emit('instructor', { html: this.arrivalHint() }); return; }
    if (this.demoAp) { this.emit('instructor', { html: 'Watch the demo: notice the small, smooth control inputs and how thrust is used to hold the speed.' }); return; }
    if (this.autoflight) { this.emit('instructor', { html: this.autopilotHint() }); return; }
    if (this.departing) { this.emit('instructor', { html: this.departureHints().slice(0, 2).join('<br>') }); return; }
    if (c.circuit && c.circuit.leg) { this.emit('instructor', { html: `Fly heading <b>${String(c.circuit.hdg).padStart(3, '0')}</b>, <b>${c.circuit.altFt} ft</b>, about ${c.circuit.speedKts} kt with flaps 5. The navigation display shows the circuit ([[ndView]]).` }); return; }
    const aglFt = st.agl / FT, dNm = st.distToThreshold / NM;
    const target = st.vref + 5, atOn = this.controls.autothrottle.engaged;
    const hints = [];
    if (st.onGround && this.sim.aircraft.touchdown) {
      // Boeing's roll-out: max reverse to 60 kts, then reverse idle; stowed by taxi speed
      const revMax = inp.reverse && inp.reverseLevel > 0.5, revKts = AC.engines.reverseIdleKts;
      if (st.ias > revKts) hints.push('<b>Rolling out.</b> Max reverse: [[reverse]]; brakes: hold [[brakes]]. Keep straight with [[rudder]].');
      else if (revMax) hints.push(`<b>${revKts} knots:</b> reverse idle ([[reverseIdle]]).`);
      else if (inp.reverse && st.groundSpeed < 30 * KTS) hints.push('Taxi speed: stow the reversers ([[reverseStow]]) and brake to a stop.');
      else if (st.groundSpeed > 1) hints.push('Brake to a stop ([[brakes]]) and keep straight with [[rudder]].');
    } else if (c.gaMode) {
      hints.push('<b>Go-around:</b> pitch to +12° with full thrust, gear up when climbing ([[gear]]), flaps 15 ([[flapsUp]]). Above 1000 ft press [[reposition]] to reposition.');
    } else if (aglFt < 60) {
      if (atOn) hints.push(aglFt < 35 ? '<b>Flare!</b> Raise the nose 2–3°; the autothrottle brings the levers to idle (RETARD). Hold it… let it settle.' : 'Approaching the flare. Wings level, aim for the touchdown zone; the autothrottle will close the levers.');
      else hints.push(aglFt < 35 ? '<b>Flare!</b> Raise the nose 2–3° and close the throttle ([[thrustDown]]). Hold it… let it settle.' : 'Approaching the flare. Wings level, aim for the touchdown zone, throttle coming back.');
      if (Math.abs(st.crabDeg) > 3) hints.push(`Kick off the crab: ${st.crabDeg > 0 ? 'left rudder ([[rudderLeft]])' : 'right rudder ([[rudderRight]])'} to align with the runway.`);
    } else {
      hints.push(...this.configHints(dNm, target));
      // energy
      // target speeds per configuration: flaps 5 ~175, flaps 15 ~162, landing flaps Vref+5
      const dv = st.ias - (inp.flapIndex >= 4 ? target : (inp.flapIndex >= 3 ? 162 : (inp.flapIndex >= 2 ? 175 : 210)));
      // (with the autothrottle engaged the speed is its job; the pilot flies the path)
      if (atOn) { /* the autothrottle holds the speed */ } else if (dv > 12) hints.push(`Speed high (+${dv.toFixed(0)}): reduce thrust ([[thrustDown]]).`);
      else if (dv < -10) hints.push(`Speed low (${dv.toFixed(0)}): add thrust ([[thrustUp]]) — do not raise the nose to hold altitude.`);
      // glideslope
      if (dNm < 12 && st.gsDev > 0.4) hints.push('Above the glideslope: lower the nose a little, reduce thrust.');
      else if (dNm < 12 && st.gsDev < -0.4) hints.push('Below the glideslope: raise the nose a little and add a touch of thrust.');
      if (Math.abs(st.locDev) > 0.5 && dNm < 12) hints.push(`${st.locDev > 0 ? 'Right' : 'Left'} of the centreline: bank ${st.locDev > 0 ? 'left' : 'right'} a few degrees to rejoin.`);
      if (Math.abs(st.roll) > 12 * DEG) hints.push('Bank angle too large — ease off the roll input.');
      if (aglFt < 500 && (Math.abs(st.gsDev) > 0.7 || Math.abs(st.locDev) > 1.2 || st.ias > target + 20)) hints.push('<b>Unstable approach — consider a go-around ([[toga]]).</b>');
      if (!hints.length) hints.push(dNm > 2 ? 'Nicely stable. Small corrections only; keep the diamonds centred and the speed on target.' : 'On profile. Look at the runway, keep it steady.');
    }
    this.emit('instructor', { html: hints.slice(0, 2).join('<br>') });
  }

  /** The configuration an approach still needs at this distance (nm). */
  configHints(dNm, target) {
    const st = this.sim.state, inp = this.sim.aircraft.input, out = [];
    if (dNm > 8 && inp.flapIndex < 2 && st.ias < 220) out.push('Select <b>flaps 5</b> ([[flapsDown]]).');
    if (dNm <= 8 && dNm > 6 && inp.flapIndex < 3 && st.ias < 195) out.push('Slow to about 160 kts and select <b>flaps 15</b> ([[flapsDown]]).');
    if (dNm <= 7 && !inp.gearDown) out.push('<b>Gear down</b> ([[gear]]) — you are near glideslope intercept.');
    if (dNm <= 6 && inp.flapIndex < 4 && st.ias < 168) out.push('<b>Flaps 30</b> ([[flapsDown]]) — landing flaps. Speed target Vref+5 = ' + target + ' kts.');
    if (dNm <= 5 && !inp.speedbrakeArmed && st.speedbrake < 0.1) out.push('Arm the speedbrakes ([[armSpeedbrake]]) and set autobrake 2 or 3 ([[autobrake]]).');
    return out;
  }

  /** The instructor while the player's autopilot flies: what is left for the pilot. */
  autopilotHint() {
    const af = this.autoflight, a = this.advice(), st = this.sim.state, inp = this.sim.aircraft.input, dNm = st.distToThreshold / NM, hints = [];
    if (this.departing) {
      if (inp.gearDown) hints.push('<b>Gear up</b> ([[gear]]).');
      hints.push(st.agl > 1000 * FT && inp.flapIndex > 0 ? 'The autopilot lets the speed build: <b>flaps up</b> one notch at a time ([[flapsUp]]).' : `The autopilot climbs to <b>${af.alt} ft</b>.`);
      return hints.join('<br>');
    }
    const asked = [af.roll !== 'LOC' && a.hdg !== af.hdg && `heading <b>${String(a.hdg).padStart(3, '0')}</b>`, af.pitchMode !== 'G/S' && a.alt !== af.alt && !(a.app && af.alt < a.alt) && `<b>${a.alt} ft</b>`, a.app && !af.approach && 'the <b>ILS</b> ([[approachMode]])'].filter(Boolean);
    if (asked.length) hints.push(`The controllers asked for ${asked.join(', ')}. [[asCleared]] sets it, or turn it yourself: heading [[mcpHeading]], altitude [[mcpAltitude]].`);
    if (this.ctx.circuit && !af.approach) { if (inp.flapIndex < 2) hints.push('Slow down for the circuit: <b>flaps 5</b> ([[flapsDown]]).'); }
    else if (a.app) hints.push(...this.configHints(dNm, st.vref + 5));
    if (!hints.length) hints.push(af.pitchMode === 'G/S' ? 'On the ILS. Watch the needles and the speed, and be ready: at <b>200 ft</b> it is yours to land ([[steer]]).' : `The autopilot has it: ${af.roll}, ${af.pitchMode}. The modes are on top of the flight display.`);
    return hints.slice(0, 2).join('<br>');
  }

  /** The instructor on the taxi in, flown or watched. */
  arrivalHint() {
    const a = this.ctx.arrival, st = this.sim.state, inp = this.sim.aircraft.input, kt = st.groundSpeed / KTS, d = a.dock, demo = !!this.crewDemo;
    if (demo) return { vacate: 'The runway is left at the first exit it can slow down for: <b>25 kt</b> along it, <b>8 kt</b> for the turn.', taxi: 'Clear of the runway: speedbrake down, flaps up. Then the line, at <b>15 kt</b> and <b>8 kt</b> in the turns.',
      dock: 'The display on the terminal counts down to the mark. Walking pace, and the brakes to a stop on it.', shutdown: 'Parking brake first, then the engines.' }[this.demoAp.phase] || '';
    if (st.surface === 'grass') return '<b>You are on the grass.</b> Steer back to the pavement, slowly.';
    if (a.phase === 'runway') return kt > 12 && RUNWAY.dir * (st.x - TAXIWAY_CONNECTORS[a.exit]) < 130 && !a.turnRound ? `Slow for the turn: about <b>10 kt</b> ([[brakes]]), then ${terminalSide()} with [[rudder]].` : `Roll on to exit <b>${a.exitName}</b>, no faster than 25 kt. [[rudder]] steers the nosewheel.`;
    if (a.phase === 'taxi') return kt > 22 ? 'Taxi speed: <b>brake to about 15 kt</b> ([[brakes]]), 8 kt before a turn.' : inp.speedbrake > 0.05 ? 'Speedbrake down ([[speedbrake]]).' : inp.flapIndex > 0 ? 'Flaps up ([[flapsUp]]).' : 'Follow the line. A little thrust ([[thrustUp]]) keeps you rolling.';
    if (a.phase === 'stand') return d && d.toGo < -1 ? 'Past the mark: that is as far as it goes. Set the parking brake.' : kt > 6 ? 'Walking pace onto the stand: <b>under 5 kt</b> ([[brakes]]).' : 'Keep the line under you and brake as the display counts down to zero ([[brakes]]).';
    return a.phase === 'parked' ? 'Parking brake set. Now the engines.' : '';
  }

  /** What the instructor points out while the departure demo flies. */
  departureCommentary() {
    const ap = this.departureDemo, st = this.sim.state, T = this.takeoff, V = T.speeds, aglFt = st.agl / FT;
    switch (ap.phase) {
      case 'gate': return this.systems ? 'Watch the order: battery, ground power, the IRS, then the APU for its electricity and its bleed air.' : 'Watch the departure: one step at a time, from the pushback to the climb.';
      case 'push': return 'Engine 2 is started first, then engine 1. N1 settles at <b>21 %</b>.';
      case 'ready': return `Set before the taxi: <b>flaps 5</b>, the trim at <b>${T.trim.toFixed(1)}</b> nose up, the autobrake at <b>RTO</b>.`;
      case 'taxi': return 'Watch the speed: <b>15 kt</b> on the straights, <b>8 kt</b> before each turn. Thrust gets it moving and then comes off.';
      case 'lineup': return `The speeds: V1 <b>${V.v1}</b>, VR <b>${V.vr}</b>, V2 <b>${V.v2}</b>.`;
      case 'roll': return st.ias < 80 ? 'Both engines spool up together first, then take-off thrust. The rudder keeps the centreline.' : `At <b>${V.vr} kt</b> the nose comes up at 2 to 3° a second, no faster: the tail is close to the runway.`;
      case 'reject': return '<b>Before V1: stop.</b> Thrust closed, maximum braking, speedbrakes, reverse.';
      default: return st.engineFailed.some(Boolean) ? `On one engine: rudder towards the live one, and pitch to keep <b>V2 to V2 + 20</b> (${V.v2} to ${V.v2 + 20} kt).`
        : aglFt < 1000 ? `Pitch holds the speed: <b>V2 + 15 to 20</b>. The thrust stays where it is.` : 'The nose comes down, the speed builds, and the flaps come up one notch at a time. Climb thrust at 1500 ft.';
    }
  }

  /** Flight director command bars (training only): the attitude the autoland law would fly now. */
  fdCommand() {
    const sh = this.controls.shadow;
    if (this.mode !== 'training' || !this.controls.director || this.demoAp) return null;
    const st = this.sim.state;
    if (st.onGround) return null;
    return { pitch: st.pitch + clamp(sh.pitch, -1, 1) * 6 * DEG, roll: st.roll + clamp(sh.roll, -1, 1) * 20 * DEG };
  }

  /**
   * The checklist shown in training (null when there is none for the moment): before take-off while
   * taxiing and lined up, after take-off in the climb, and landing on an approach (after a take-off,
   * from the base leg of the circuit).
   */
  checklist() {
    const st = this.sim.state, inp = this.sim.aircraft.input, t = this.takeoff, d = this.ctx.departure, c = this.ctx.circuit;
    if (this.mode !== 'training') return null;
    if (this.ctx.arrival) {
      const a = this.ctx.arrival, off = this.sim.aircraft.engines.every((e) => !e.running || e.failed);
      return a.phase === 'runway' ? null : [{ text: 'Speedbrake down', done: inp.speedbrake < 0.05 }, { text: 'Flaps up', done: inp.flapIndex === 0 }, { text: 'Parking brake set', done: !!a.rec.parked }, { text: 'Engines off', done: off }];
    }
    if (this.departing) {
      if (st.onGround) {
        if (t.started || !['ready', 'taxi', 'lineup', 'cleared'].includes(d.phase)) return null;
        const bad = configProblems(st, inp, t.trim);
        return [
          { text: 'Flaps 1, 5 or 15', done: !bad.includes('FLAPS') && !bad.includes('FLAPS MOVING') }, { text: `Trim ${t.trim.toFixed(1)} nose up`, done: !bad.includes('TRIM') }, { text: 'Speedbrake down', done: !bad.includes('SPEEDBRAKE') }, { text: 'Autobrake RTO', done: inp.autobrake === 5 },
        ];
      }
      if (st.engineFailed.some(Boolean)) return [{ text: 'Gear up', done: !inp.gearDown }];
      return [{ text: 'Gear up', done: !inp.gearDown }, { text: 'Flaps up (from 1000 ft)', done: inp.flapIndex === 0 }, { text: 'Climb thrust (1500 ft)', done: st.agl >= TAKEOFF.thrustReductionFt * FT && inp.throttle <= TAKEOFF.climbLever + 0.005 }];
    }
    if (st.onGround || (c && !['base', 'intercept', 'established'].includes(c.leg))) return null;
    const one = st.engineFailed.some(Boolean);
    return [
      one ? { text: 'Flaps 15 (one engine)', done: inp.flapIndex >= 3 } : { text: 'Flaps 30', done: inp.flapIndex >= 4 }, { text: 'Gear down', done: inp.gearDown }, { text: 'Speedbrake armed', done: inp.speedbrakeArmed || st.speedbrake > 0.5 }, { text: 'Autobrake set', done: inp.autobrake > 0 },
    ];
  }
}
