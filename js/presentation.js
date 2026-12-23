// How the game reaches the player: sound, vibration and the screens (HUD, mode line, instructor,
// checklist, Flight School, pause, results). It listens to the rules' events (js/game.js) and
// never decides anything about the flight.
//
// It also looks after the player's devices around the flight: they fly only while flying, a
// mouse yoke that was engaged comes back after a pause or Flight School, a new flight starts
// with every control let go, and the controller's buttons work the menus. The devices' actions
// come in through onAction(): menu navigation is handled here, everything else goes to the rules.
import { ndModel, drawND } from './nd.js';
import { chartModel, drawChart } from './chart.js';
import { debriefModel, drawDebrief, drawPastDebrief } from './debrief.js';
import { LogbookView, flightLine } from './logbook-view.js';
import * as THREE from 'three';
import { getScheme } from './controls.js';
import { SCHOOL_STEPS, DEPARTURE_STEPS, DEPARTURE_FROM_RUNWAY, TAXI_IN_STEP } from './ui.js';
import { PANEL } from './systems.js';
import { McpPanel } from './mcp-panel.js';
import { SPEAKERS, spokenSeconds, recorded } from './atc.js';
import { RUNWAY } from './config.js';
import { TrafficView } from './world/traffic-view.js';

const CONTROL_SOUNDS = { systemSwitch: 'click', departure: 'click', parkingBrake: 'click', gear: 'gear', flapsDown: 'flaps', flapsUp: 'flaps', speedbrake: 'click', armSpeedbrake: 'click', autobrake: 'click', mcp: 'click', autothrottle: 'click', toga: 'chime', ndRange: 'click', ndMode: 'click' };
const ND_PERIOD = 1 / 15;            // s between redraws of the ND view's sharp copy of the display
const CHART_PERIOD = 0.25;           // s between redraws of the approach chart (its own-ship)

export class Presentation {
  constructor({ game, view, world, ui, audio, gpws = null, haptics = null, touch = null, input, logbook }) {
    Object.assign(this, { game, view, world, ui, audio, gpws, haptics, touch, input, logbook });
    this.yokeWasOn = false;          // the mouse yoke was engaged when the flight was interrupted
    this.raining = false;
    this.msgSeq = 0;
    this.soundWait = 0;              // s the sound has been waiting for a gesture while the controller is in use
    this.soundHintOn = false;
    this.nav = { wait: 0 };          // the ND view's redraws
    ui.onEfis = (what, arg) => this.onAction(what, arg);
    this.mcp = new McpPanel(document.getElementById('hud'), (name, arg) => this.onAction(name, arg), () => { if (haptics) haptics.tick(); });
    this.chart = { open: false, wait: 0, canvas: null };
    this.panel = { open: false, wait: 0 };       // the overhead panel page (the full procedures)
    ui.buildSystems(PANEL);
    ui.onPanel = (open) => this.setPanel(open);
    // a click on the flight deck's overhead panel opens its page (the 3D switches are one model)
    world.renderer.domElement.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !game.systems || game.state !== 'flying' || this.panel.open || view.shown !== 'cockpit') return;
      const cam = view.cockpit.camera, r = e.target.getBoundingClientRect();
      this._ray = this._ray || new THREE.Raycaster();
      this._ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
      const hit = this._ray.intersectObject(view.cockpit.group, true)[0];
      if (!hit || hit.distance > 1.4) return;
      const p = cam.worldToLocal(hit.point.clone());
      if (p.y > 0.2 && p.z > -0.8) { e.stopImmediatePropagation(); e.preventDefault(); this.setPanel(true); }
    }, true);
    ui.onSystemSwitch = (id) => { this.onAction('systemSwitch', { id }); ui.updateSystems(game.panelModel()); };
    ui.onChart = (open) => this.setChart(open);
    this.past = false;                           // a flight of the logbook on the results screen
    this.book = new LogbookView(logbook, { onOpen: (e, n) => this.openPast(e, n), onClose: () => this.setLogbook(false) });
    ui.onLogbook = (open) => this.setLogbook(open);
    // the logbook's keys are the page's own (scrolling, Tab, Enter on a flight), not the flight's; Escape goes back
    window.addEventListener('keydown', (e) => {
      if (!this.book.open && !this.past) return;
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); this.setLogbook(false); }
    }, true);
    const on = (type, fn) => game.on(type, fn);

    on('start', ({ opts, scenario }) => {
      this.yokeWasOn = false;        // a new flight never inherits the previous flight's yoke engagement
      input.autopilotOn = false; document.body.classList.remove('ap-on');   // nor its autopilot
      input.resetTouch();            // nor a held stick or a latched reverse lever
      if (haptics) haptics.reset();
      input.opts.invertPitch = !!opts.invertPitch;
      input.opts.mouseSensitivity = opts.mouseSensitivity || 1;
      audio.setEnabled(opts.sound !== false);
      if (opts.atc) audio.loadRadio(recorded(RUNWAY.ident, game.sim.scenario));
      audio.log.length = 0;
      this.raining = scenario.rain > 0;
      this.closeLogbook();
      ui.show('menu', false); ui.show('results', false); ui.show('pause', false);
      this.setChart(false);
      ui.show('hud', true);
      ui.setRain(this.raining);
      ui.setStep('');
      // a flight's own stand, left or taxied to, is free of the parked airliner that otherwise stands there
      world.freeStand = game.ownStand;
      world.trafficStands = game.traffic ? game.traffic.emptyStands : [];
      world.parkedAircraft?.children.forEach((stand, i) => { stand.visible = !world.standTaken(i); });
      if (world.sun.castShadow) world.sun.shadow.needsUpdate = true;
      world.taxiGuidance?.reset(world.freeStand === null || !!game.sim.start.stand);
    });
    on('state', ({ state: s, prev }) => {
      if (prev === 'flying' && s !== 'flying') this.yokeWasOn = input.mouseEngaged;
      input.enabled = s === 'flying';
      if (s !== 'flying') input.setMouse(false);
      if (s === 'flying') {
        input.pad.holdoff = true;    // a controller button still held from a menu press does not fly
        if ((prev === 'paused' || prev === 'school') && this.yokeWasOn) {
          // give the yoke back, blended in over a second so the mouse position cannot jerk the aircraft
          input.setMouse(true, true);
          this.message('MOUSE YOKE ON — you have control', '', 2.5);
        }
        if (prev === 'menu' || prev === 'finished') this.yokeWasOn = false;
      }
      ui.show('pause', s === 'paused');
      if (s === 'menu') { ui.showMenu(); audio.setConfigHorn(false); audio.stopStickShaker(); }
      if (s === 'menu' || s === 'school' || s === 'finished') this.setChart(false);
      if (s === 'menu' || s === 'finished') { ui.setStep(''); audio.radio(null); ui.setRadio(''); this.radioLeft = 0; }
    });
    on('school', () => {
      const start = game.sim.start, steps = !start.ground ? (game.taxiesIn ? [...SCHOOL_STEPS.slice(0, -1), TAXI_IN_STEP, SCHOOL_STEPS.at(-1)] : undefined) : start.stand ? DEPARTURE_STEPS.concat(game.taxiesIn ? TAXI_IN_STEP : []) : DEPARTURE_STEPS.slice(DEPARTURE_FROM_RUNWAY).concat(game.taxiesIn ? TAXI_IN_STEP : []);
      ui.showSchool((name) => view.anchorFor(name), (look) => { view.schoolLook = look; }, steps);
      ui.onSchoolDone = (skipped) => game.schoolDone(skipped);
    });
    on('message', ({ text, kind, duration }) => this.message(text, kind, duration));
    on('departure', ({ step }) => ui.setStep(step));
    ui.onStep = () => this.onAction('departure');
    on('instructor', ({ html }) => ui.setInstructor(html));
    on('control', ({ name }) => audio.play(CONTROL_SOUNDS[name]));
    on('goaround', () => audio.say('Go around, flaps fifteen', { priority: 1 }));
    // air traffic control: the recording, and its words on the screen for as long
    on('radio', ({ id, who, show }) => { audio.radio(id); ui.setRadio(id ? SPEAKERS[who] : '', show, who); this.radioLeft = id ? spokenSeconds(id) + 1.5 : 0; });
    on('sixtyKnots', () => audio.say('Sixty knots'));        // the pilot monitoring's call on the roll-out
    // the pilot monitoring's calls on the take-off (js/takeoff.js)
    on('takeoffCall', ({ call }) => audio.say({ eighty: 'Eighty knots', v1: 'Vee one', rotate: 'Rotate', positive: 'Positive rate' }[call], { priority: 1 }));
    on('takeoffConfig', () => audio.play('caution'));
    on('engineStart', () => audio.play('starter'));
    on('fireTest', () => { audio.play('caution'); setTimeout(() => audio.play('caution'), 900); setTimeout(() => audio.play('caution'), 1800); });
    on('engineFailure', () => { audio.play('caution'); if (haptics) haptics.crash?.(); view.shake(0.03); });
    on('demo', () => audio.play('apdisc'));
    // the player's autopilot: the mouse yoke lets go as it comes on; the wailer as it goes off
    on('autoflight', ({ on: engaged, warn }) => {
      input.autopilotOn = engaged; document.body.classList.toggle('ap-on', engaged);
      if (engaged) { input.setMouse(false); audio.play('click'); } else if (warn !== false || game.state === 'flying') audio.play('apdisc');
      if (warn) { setTimeout(() => audio.play('apdisc'), 700); setTimeout(() => audio.play('apdisc'), 1400); if (haptics) haptics.tick?.(); }
    });
    on('touchdown', ({ sink, hard }) => {
      audio.play(hard ? 'hardlanding' : 'touchdown');
      if (haptics) haptics.touchdown(sink, hard);
      view.shake(Math.min(0.06, 0.01 + sink * 0.012));
    });
    // a landing judged as the taxi in begins: the word on it belongs here, not at the gate
    on('landed', ({ result }) => audio.say(result.score >= 78 ? 'Nice landing, Captain' : 'We are down', { priority: 1 }));
    on('spoilers', () => audio.play('click'));
    on('damage', () => { audio.play('crash'); ui.flash(0.9); if (haptics) haptics.crash(); view.shake(0.12); });
    on('finish', ({ result }) => {
      audio.setConfigHorn(false); audio.stopStickShaker();
      this.lastDebrief = debriefModel(game.path, { takeoff: !!result.takeoff });
      const log = logbook.record(game, result);
      this.showOwnResults = () => ui.showResults(result, (ctx) => drawDebrief(ctx, this.lastDebrief), { log });
      this.showOwnResults();
      if (result.takeoff || result.taxiIn) audio.play(result.success ? 'chime' : 'caution');
      else if (result.success) audio.say(result.score >= 78 ? 'Nice landing, Captain' : 'We are down', { priority: 1 }); else audio.play('caution');
    });
    // back to the menu before the end: what had been scored is in the logbook all the same
    on('left', ({ result }) => logbook.record(game, result, { early: true }));
    // lightning: a flash on the screen, thunder a moment later
    world.onLightning = () => { ui.flash(0.5); setTimeout(() => audio.play('thunder'), 800 + Math.random() * 1500); };
  }

  /** The mode line. A message with a duration (s) clears itself unless another has replaced it. */
  message(text, kind = '', duration = 0) {
    const seq = ++this.msgSeq;
    this.ui.setModeMessage(text, kind);
    if (text && duration > 0) setTimeout(() => { if (this.msgSeq === seq) this.ui.setModeMessage(''); }, duration * 1000);
  }

  /** An action from a device: menu navigation here, everything else to the rules. */
  onAction(name, arg) {
    if (name === 'padButton') { this.padButton(arg); return; }
    if (name === 'camera') { this.view.camera(arg); return; }            // the view is not the rules' business
    if (name === 'chart') { this.setChart(!this.chart.open); return; }
    if (name === 'panel') { this.setPanel(!this.panel.open); return; }
    if (name === 'menu' && this.panel.open) { this.setPanel(false); return; }   // Escape closes the panel first
    if (name === 'menu' && this.chart.open) { this.setChart(false); return; }   // Escape closes the chart first
    // the ND view (js/view.js): lean in to the flight deck's navigation display, or back
    if (name === 'ndView') { this.setNdView(!this.view.ndView); return; }
    // the range and mode controls where the ND is out of sight (the head-up view) show it first
    if ((name === 'ndRange' || name === 'ndMode') && this.view.shown === 'hud' && this.game.state === 'flying') { this.setNdView(true); return; }
    if (this.book.open || this.past) return;                              // (the logbook is over the results)
    if (name === 'enter') { if (this.game.state === 'finished' && this.ui.onAgain) this.ui.onAgain(); return; }
    this.game.action(name, arg);
  }

  /** The overhead panel page, over the flight (which goes on under it). Only with the full procedures. */
  setPanel(open) {
    const g = this.game;
    open = !!open && g.state === 'flying' && !!g.systems;
    if (!open && !this.panel.open) { if (g.state === 'flying' && !g.systems) this.message('OVERHEAD PANEL — used with the full procedures (the menu, from the gate)', '', 3); return; }
    if (open === this.panel.open) return;
    this.panel.open = open; this.panel.wait = 0;
    this.ui.showSystems(open); this.audio.play('click');
    if (open) this.ui.updateSystems(g.panelModel());
  }

  /**
   * The approach chart (js/chart.js), over the flight or the pause menu. The flight goes on under it:
   * a pilot reads the chart while flying.
   */
  setChart(open) {
    const s = this.game.state;
    open = !!open && (s === 'flying' || s === 'paused');
    if (open === this.chart.open) return;
    this.chart.open = open;
    this.chart.canvas = this.ui.showChart(open);
    this.chart.wait = 0;
    this.audio.play('click');
    if (open) this.drawChart();
  }
  drawChart() {
    this.lastChart = chartModel(this.game.sim.state);
    drawChart(this.chart.canvas.getContext('2d'), this.lastChart);
  }

  /**
   * The logbook, over the menu or the results. Closing goes one step back: from a flight's debrief to
   * the book, from the book to where it was opened.
   */
  setLogbook(open) {
    const s = this.game.state, ui = this.ui;
    if (open) { if (this.book.open || this.past || (s !== 'menu' && s !== 'finished')) return; this.book.show(); }
    else if (this.past) { this.past = false; ui.show('results', false); this.book.show(true); }
    else if (this.book.open) { this.book.hide(); if (s === 'finished') this.showOwnResults(); } else return;
    this.shade(); this.audio.play('click');
  }
  /** A flight of the logbook: its debrief on the results screen, with its own map. */
  openPast(e, n) {
    const d = this.logbook.debrief(e.id);
    if (!d) { this.book.tell('This debrief is no longer kept.'); return; }
    this.book.hide(); this.past = true;
    this.ui.showResults(d.result, (ctx) => { this.pastModel = drawPastDebrief(ctx, d); }, { past: flightLine(e, n) });
    document.getElementById('results').scrollTop = 0;
    this.shade(); this.audio.play('click'); document.getElementById('btn-past-back').focus({ preventScroll: true });
  }
  closeLogbook() { if (this.book.open) this.book.hide(); this.past = false; this.shade(); }
  /** What lies under the logbook takes no clicks and no Tab. */
  shade() {
    const over = this.book.open || this.past;
    document.getElementById('menu').inert = over; document.getElementById('results').inert = this.book.open;
  }

  /** Controller buttons outside flying: Menu / A confirm, B goes back, Menu pauses in flight. Y: the chart, or in the menu and the results the logbook. */
  padButton(b) {
    const ui = this.ui, game = this.game;
    if (this.chart.open) { if (b === 'A' || b === 'B' || b === 'Y' || b === 'Menu') this.setChart(false); return; }
    if (game.state === 'paused' && b === 'Y') { this.setChart(true); return; }
    if (b === 'Up' || b === 'Down') { const by = b === 'Up' ? -140 : 140; if (this.book.open) this.book.scroll(by); else if (this.past || game.state === 'finished') document.getElementById('results').scrollBy(0, by); return; }
    if (this.book.open || this.past) { if (b === 'B' || b === 'Y') this.setLogbook(false); return; }
    if (b === 'Y' && (game.state === 'menu' || game.state === 'finished')) { this.setLogbook(true); return; }
    switch (game.state) {
      case 'menu': if (b === 'Menu' || b === 'A') { if (ui.onStart) ui.onStart(ui.getOptions()); } break;
      case 'school': if (b === 'A') ui.schoolStep(1); else if (b === 'B') ui.schoolStep(-1); else if (b === 'Menu') ui.hideSchool(true); break;
      case 'paused': if (b === 'Menu' || b === 'A') game.togglePause(); else if (b === 'B' && ui.onQuit) ui.onQuit(); break;
      case 'finished': if ((b === 'A' || b === 'Menu') && ui.onAgain) ui.onAgain(); else if (b === 'B' && ui.onQuit) ui.onQuit(); break;
      case 'flying': if (b === 'Menu') game.togglePause(); break;
      default: break;
    }
  }

  /** Per frame, after the rules: vibration, the HUD and its captions, the touch controls' state. simDt: simulated time that passed. */
  frame(frameDt, simDt) {
    const g = this.game, st = g.sim.state, inp = g.sim.aircraft.input;
    if (this.haptics && simDt > 0 && g.state === 'flying') this.haptics.update(simDt, st);
    if (this.radioLeft > 0 && g.state === 'flying' && (this.radioLeft -= frameDt) <= 0) this.ui.setRadio('');
    // the ground scene of a departure and of the taxi back in: the route to follow, the tug while it
    // pushes and leaves, the jet bridge at the parked aircraft, the docking display on the stand
    const dep = g.ctx.departure, push = g.pushback, arr = g.ctx.arrival, taxiing = arr && (arr.phase === 'runway' || arr.phase === 'taxi' || arr.phase === 'stand');
    if (this.world.dockingDisplay) this.world.dockingDisplay.update(arr && arr.dock ? Object.assign({ parked: !!arr.rec.parked }, arr.dock) : null);
    if (this.world.taxiGuidance) this.world.taxiGuidance.update({ route: taxiing ? arr.route : !!dep && dep.phase === 'taxi' && st.onGround && g.state !== 'menu', bridge: this.world.freeStand === null || (!!dep && dep.phase === 'gate') || (!!arr && arr.phase === 'off'), towed: st.towed, pushed: !!push && push.done && !!dep && dep.phase !== 'gate',
      x: st.x, z: st.z, heading: st.heading, dt: simDt });
    // the overhead panel: its button while the full procedures are flown, its page while open
    this.ui.setPanelButton(g.state === 'flying' && !!g.systems);
    if (this.panel.open) {
      if (g.state !== 'flying' || !g.systems) this.setPanel(false);
      else if ((this.panel.wait -= frameDt) <= 0) { this.panel.wait = 0.2; this.ui.updateSystems(g.panelModel()); }
    }
    const configWarning = this.gpws && this.gpws.hornOn ? 'GEAR NOT DOWN' : (st.destroyed ? 'CRASHED' : '');
    const view = this.view.shown;
    this.ui.setView(view, view === 'cockpit' && g.state !== 'school' && this.view.cockpit.lookDown > 0.25);
    this.ui.updateHUD(st, { mouse: this.input.mouseEngaged, pad: this.input.pad.active, configWarning, target: g.speedTarget(), fd: g.fdCommand(), headUp: view === 'hud' });
    const af = ['flying', 'paused', 'school'].includes(g.state) ? g.autoflight : null;
    this.mcp.sync(af ? { fma: af.fma, mcp: af.mcp, spdAuto: af.spdSel === null, approach: af.approach, advice: g.advice() } : null, g.state === 'flying' && !g.demoAp && !g.controls.autoflight.refusal);
    if (this.touch) this.touch.sync(st, inp, { gaMode: g.ctx.gaMode, view, ap: !!af, at: g.controls.autothrottle.mode, tiller: st.onGround && g.sim.aircraft.tillerAssist });
    if (this.gpws) this.ui.setCaption(this.gpws.caption, this.gpws.captionKind);
    this.ui.setChecklist(g.state === 'flying' ? g.checklist() : null);
    this.navDisplay(frameDt);
    this.flightDisplay();
    this.ui.setDock(this.view.docked, this.view.cockpit.pfd, this.view.cockpit.nd);
    if (this.chart.open) { this.chart.wait -= frameDt; if (this.chart.wait <= 0) { this.chart.wait = CHART_PERIOD; this.drawChart(); } }
  }

  setNdView(on) {
    const s = this.game.state;
    if (on && s !== 'flying' && s !== 'paused') return;
    if (!!on === this.view.ndView) return;
    this.view.setNdView(on);
    this.audio.play('click');
  }

  /** PANEL on a short touch screen: a readable, native-resolution PFD. */
  flightDisplay() {
    const v = this.view, on = !!v.pfdView;
    if (on) v.pfdFrame = this.ui.pfdFrame();
    const el = v.world.renderer.domElement;
    const ready = on && v.cockpit.focusDisplay === 'pfd' && v.cockpit.focus >= 1;
    const rect = ready ? v.cockpit.displayScreenRect(v.cockpit.pfdScreen,el.clientWidth,el.clientHeight) : null;
    v.cockpit.pfdTarget = this.ui.setPfdView(on,rect);
  }

  /**
   * The ND view: once the camera has leaned in, the ND is drawn again at the screen's own
   * resolution exactly over its 3D screen, because a phone renders the 3D view at 1.5 times its
   * pixels or fewer, too soft for the display's small print. Around it: the EFIS buttons and, on
   * a phone, the speed and the altitude either side.
   */
  navDisplay(frameDt) {
    const g = this.game, v = this.view, n = this.nav, touch = getScheme() === 'touch';
    if (v.ndView && g.state !== 'flying' && g.state !== 'paused') v.setNdView(false);
    if (v.ndView) v.ndFrame = this.ui.ndFrame(touch);
    const el = v.world.renderer.domElement;
    const rect = v.ndSettled ? v.cockpit.ndScreenRect(el.clientWidth, el.clientHeight) : null;
    const out = this.ui.setNdView(v.ndView, rect, touch);
    if (!out) { n.wait = 0; return; }
    n.wait -= frameDt;
    if (!out.resized && n.wait > 0) return;
    n.wait = ND_PERIOD;
    this.lastNd = ndModel(g.sim.state, g.efis, g.ndOpts());
    out.g.setTransform(out.scale, 0, 0, out.scale, 0, 0);
    drawND(out.g, this.lastNd);
    this.ui.setEfisBar(this.lastNd.range, this.lastNd.mode);
  }

  /**
   * Every frame, in the menus too: a player using only a controller cannot start the sound (its
   * buttons are not a gesture, except its first press in Safari), so after half a second of
   * silence the screen says how. A tap, click or key starts it and the note goes.
   */
  soundHint(frameDt) {
    this.soundWait = this.input.pad.active && this.audio.enabled && !this.audio.running ? this.soundWait + frameDt : 0;
    const on = this.soundWait > 0.5;
    if (on !== this.soundHintOn) { this.soundHintOn = on; this.ui.setSoundHint(on); }
  }

  /** Per frame, after the view: engine, wind, rain and rolling sounds. */
  sound(frameDt) {
    const g = this.game, near = g.traffic && g.state === 'flying' ? TrafficView.loudness(g.traffic.list, this.view.eye) : 0;
    this.audio.update(frameDt, g.sim.state, { rain: this.raining ? 1 : 0, traffic: near });
  }
}
