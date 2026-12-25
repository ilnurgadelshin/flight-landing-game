// The 3D view of a flight: the aircraft (with the flight deck and the camera in it) placed from the
// published physics state, the displays and levers updated, the world around it, and the drawing.
// It reads the game and never changes it.
//
// Two first-person views from the captain's eye point:
//   cockpit   the flight deck around the eye. Keyboard/controller: looking 6° down over the glareshield
//             with the PFD and ND docked along the bottom; touch: 14° down (7° on short screens);
//             PANEL tilts down on desktop, or enlarges the PFD on a short touch screen
//   head-up   the flight deck hidden and a head-up display over the outside world (js/hud.js), like
//             X-Plane's "forward with HUD" or a 737 flown on its head-up guidance system. The eye
//             looks 6° below the nose, so on the approach the runway is near the middle of the
//             screen, and the field of view is about 100° wide on any screen shape.
// Flight School always shows the cockpit: its pages point at the flight deck.
//
// From either view, the ND view leans in to the captain's navigation display, the way Microsoft
// Flight Simulator's instrument views frame a display: the camera moves in front of it until it
// fills most of the screen (MAP on a phone, J on a computer). There is one navigation display, the
// flight deck's; nothing copies it over the view.
import * as THREE from 'three';
import { DEG } from './config.js';
import { MISSED } from './nav.js';

const COCKPIT_PITCH = -14 * DEG, HUD_PITCH = -6 * DEG, COCKPIT_FOV = 58;
// A computer's flight deck view looks out over the glareshield: the world fills most of the screen
// and the primary and navigation displays are docked, sharp, along the bottom (ui.setDock).
const OUTSIDE_PITCH = -6 * DEG, OUTSIDE_FOV = 50;
const ND_FOV = 50;                          // the ND view's vertical field of view (deg)
/** The head-up view's vertical field of view (degrees) for a screen shape: about 100° across, 45–70° high. */
export function hudFov(aspect) {
  return Math.min(70, Math.max(45, 2 * Math.atan(Math.tan(50 * DEG) / aspect) / DEG));
}

export class GameView {
  /**
   * @param game    the rules (js/game.js), read only
   * @param world   js/world/scene.js
   * @param cockpit js/cockpit/cockpit.js
   * @param look    { yaw, pitch, down } where the player is looking (InputManager.look)
   */
  constructor({ game, world, cockpit, look, hud = null, compactCockpit = () => false, outsideFirst = () => false }) {
    this.outsideFirst = outsideFirst;           // a keyboard/controller screen: look out over the glareshield
    this.game = game; this.world = world; this.cockpit = cockpit; this.look = look;
    this.hud = hud;                             // js/hud.js HeadUpDisplay (the head-up view's symbols)
    this.compactCockpit = compactCockpit;       // short landscape touch viewport, independent of graphics quality
    this.mode = 'cockpit';                      // 'cockpit' | 'hud', chosen by the player
    this.onMode = null;                         // (mode) => void: the choice changed
    this.ndView = false;                        // leaning in to the ND (over either view)
    this.ndFrame = { h: 0.7, cx: 0.5, cy: 0.5 }; // where the ND sits in the ND view (fractions of the screen)
    this.speedTrend = { ias: 0, t: -1, rate: 0 };
    this.aircraft = new THREE.Group();          // follows the aircraft; the flight deck and camera hang in it
    this.aircraft.add(cockpit.group);
    world.cockpitScene.add(this.aircraft);
    this.eye = new THREE.Vector3();             // the pilot's eye, world space
    this.schoolLook = 0;                        // Flight School tilts the view down to the panel (0..1)
    this.raining = false;
    game.on('start', ({ scenario, night, dusk, morning, winter }) => {
      world.applyScenario(scenario, night, dusk, { morning, winter });
      cockpit.setNight(night || scenario.timeOfDay !== 'day', dusk);
      this.raining = scenario.rain > 0;
      cockpit.windshield?.reset();
      cockpit.turns.all();                 // another flight: every display is out of date
      this.schoolLook = 0;
      this.ndView = false;
      this.sync();
    });
    game.on('state', ({ state, prev }) => { if (prev === 'school') this.schoolLook = 0; if (state === 'school' || state === 'menu') this.ndView = false; });
    game.on('reposition', () => { this.sync(); cockpit.turns.all(); });
    this.sync();
  }

  /** Place the aircraft where the picture has it: between the last two physics steps (js/sim.js shown). */
  sync() {
    const st = this.game.sim.shown(), q = st.quat;
    this.aircraft.position.set(st.x, st.y, st.z);
    this.aircraft.quaternion.set(q[0], q[1], q[2], q[3]);
  }

  /** The view shown now: the player's choice, 'nd' while leaning in to the ND; Flight School shows the cockpit. */
  get shown() { return this.game.state === 'school' ? 'cockpit' : (this.ndView ? 'nd' : this.mode); }

  /** Lean in to the navigation display, or back to the view chosen. */
  setNdView(on) { this.ndView = !!on && this.game.state !== 'school'; }
  /** The camera is in front of the ND (the move has finished). */
  get ndSettled() { return this.ndView && this.cockpit.focusDisplay === 'nd' && this.cockpit.focus >= 1; }

  /** Short touch screens use PANEL to read the captain's primary flight display. */
  get pfdView() {
    return !this.ndView && this.mode === 'cockpit' && this.look.down && this.compactCockpit()
      && (this.game.state === 'flying' || this.game.state === 'paused');
  }

  /** The flight deck view is looking out over the glareshield (not Flight School, PANEL or MAP). */
  get outside() {
    return this.mode === 'cockpit' && this.game.state !== 'school' && !this.compactCockpit() && this.outsideFirst()
      && this.world.camera.aspect >= 1.35;
  }
  /** The docked displays are shown: flying, looking ahead over the glareshield. */
  get docked() {
    const s = this.game.state;
    return this.outside && (s === 'flying' || s === 'paused') && !this.ndView && this.cockpit.focus === 0 && this.cockpit.lookDown < 0.3;
  }

  setMode(mode) {
    if (mode !== 'cockpit' && mode !== 'hud') return;
    if (mode === this.mode) return;
    this.mode = mode;
    if (this.onMode) this.onMode(mode);
  }

  /**
   * A view control: 'toggle' switches cockpit ↔ head-up (the keyboard, where the panel is a held
   * key); 'cycle' steps cockpit → panel → head-up → cockpit (the touch VIEW button and the
   * controller's right stick press).
   */
  camera(action) {
    if (this.ndView) { this.ndView = false; return; }   // any view change first leaves the ND view
    if (action === 'toggle') { this.look.down = false; this.setMode(this.mode === 'hud' ? 'cockpit' : 'hud'); return; }
    if (action !== 'cycle') return;
    if (this.mode === 'hud') { this.look.down = false; this.setMode('cockpit'); }
    else if (!this.look.down) this.look.down = true;
    else { this.look.down = false; this.setMode('hud'); }
  }

  /** Camera shake (m), e.g. at touchdown; it dies away by itself. */
  shake(amount) { this.cockpit.shakeAmt = amount; this.cockpit.bobV = -Math.min(0.6, amount * 9); }

  /** Screen position of a named flight-deck part (Flight School highlights). */
  anchorFor(name) {
    const a = this.cockpit.anchorScreen(name, this.world.renderer);
    if (!a) return null;
    const sizes = { windshield: 420, attitude: 130, airspeed: 60, altimeter: 60, nd: 130, pfd: 150, upper: 150, lower: 150, gear: 70, flapLever: 70, throttle: 110, speedbrake: 70, trim: 90, rudder: 160, yoke: 160, mcp: 300 };
    return { x: a.x, y: a.y, size: sizes[name] || 120, aspect: name === 'windshield' ? 0.6 : (name === 'airspeed' || name === 'altimeter' ? 3.5 : 1) };
  }

  /** Per frame: the aircraft, the flight deck (displays, levers, camera) and the world around the eye. */
  update(frameDt) {
    const g = this.game, st = g.sim.state, inp = g.sim.aircraft.input;
    this.sync();
    this.cockpit.eyeWorld(this.eye);
    const look = { yaw: this.look.yaw, pitch: this.look.pitch, down: this.look.down ? 1 : (this.schoolLook || 0) };
    const demo = !!g.demoAp;
    // what the demo's pilot has selected and the modes it flies (the pilot's defaults without it)
    const target = g.speedTarget(), af = g.autoflight, fma = demo ? g.demoAp.fma : af ? af.fma : null;
    // the player's autothrottle: its mode on the FMA, and the speed it holds on the speed tape
    const at = g.controls.autothrottle, atSpd = at.engaged && !st.onGround ? at.target(inp, st) : null;
    // (hand-flown without it, a take-off's speed is on the panel as a crew sets it: V2, then the climb's)
    const mcp = demo ? g.demoAp.mcp : af ? af.mcp : target && !at.engaged ? { spd: target.select, hdg: g.ndOpts().hdgBug, alt: g.ctx.circuit ? g.ctx.circuit.altFt : MISSED.altFt } : null;
    // the flight deck is drawn while the camera leans in to the ND or back out of it, and the field
    // of view narrows with the move (it eases: cockpit.focus)
    const focusDisplay = this.ndView ? 'nd' : this.pfdView ? 'pfd' : null;
    if (focusDisplay && focusDisplay !== this.cockpit.focusDisplay) {
      this.cockpit.focus = 0;
      this.cockpit.focusDisplay = focusDisplay;
    }
    const f = this.cockpit.focus, s = f * f * (3 - 2 * f);
    const hud = this.shown === 'hud' && f === 0, cam = this.world.camera;
    const headUp = this.mode === 'hud' && this.game.state !== 'school';
    // Preserve the panel coverage on narrow screens; a desktop no longer uses a
    // 100-degree wide-angle lens that shrinks the runway and exaggerates pillars.
    // On a phone the wide desktop lens makes both the windshield and instruments tiny.
    // A narrower lens and a slightly higher gaze use the same source-model eye point.
    // PANEL frames the primary display on a phone. School keeps its original
    // camera for highlights; desktop PANEL and MAP retain their framing.
    const compact = this.compactCockpit() && g.state !== 'school';
    // PANEL (L) tilts back down to the instruments with the original lens and framing.
    const out = this.outside, down = this.cockpit.lookDown;
    const deckFov = cam.aspect < 1.35 ? 70 : compact ? 40 : out ? OUTSIDE_FOV + (COCKPIT_FOV - OUTSIDE_FOV) * down : COCKPIT_FOV;
    const deckPitch = out ? OUTSIDE_PITCH : COCKPIT_PITCH + (compact ? 7 * DEG : 0);
    const fov = (headUp ? hudFov(cam.aspect) : deckFov) * (1 - s) + ND_FOV * s;
    if (Math.abs(cam.fov - fov) > 1e-3) { cam.fov = fov; cam.updateProjectionMatrix(); }
    this.world.drawCockpit = !hud;
    this.cockpit.update(st, inp, frameDt, {
      // the selected speed: the demo's on its MCP, the player's autothrottle's, a take-off's, otherwise the approach's Vref + 5
      look, takeoff: g.takeoffInfo(), departing: g.departing ? g.takeoff.speeds : null, power: g.systems ? g.systems.limits : null, fd: g.fdCommand(), targetSpeed: demo ? (st.onGround && !target ? null : mcp.spd) : atSpd || (target ? target.kt : st.onGround ? null : st.vref + 5), papi: this.world.lights.papiWhites(this.eye), checklist: g.checklist(),
      gaMode: g.ctx.gaMode, rain: this.raining, daylight:this.world.daylight, autothrottle: fma ? fma.at : at.mode,
      rollMode: fma ? fma.roll : (g.mode === 'training' ? 'FD' : ''), pitchMode: fma ? fma.pitch : (g.mode === 'training' ? 'FD' : ''),
      armed: af ? af.fma.armed : null, cmd: !!af, mcp, efis: g.efis, nd: g.ndOpts(),
      hidden: hud, viewPitch: headUp ? HUD_PITCH : deckPitch,
      panelTilt: (compact && !headUp ? 0 : 40) * DEG + (out && !headUp ? deckPitch - COCKPIT_PITCH : 0),
      focus: !!focusDisplay, focusFov: ND_FOV, focusFrame: this.pfdView ? this.pfdFrame : this.ndFrame,
    });
    this.world.cabinParts = this.cockpit.movingParts();
    // the display drawn in this frame, copied to the graphics chip
    for (const tex of this.cockpit.fresh) this.world.renderer.initTexture(tex);
    // The focused PANEL/MAP view prioritizes its existing native display sampling.
    this.world.displayFocused=this.cockpit.focus>0;
    // the speed trend for the display's acceleration caret (kt per simulated second, smoothed)
    const tr = this.speedTrend;
    if (tr.t < 0 || st.time < tr.t) { tr.ias = st.ias; tr.t = st.time; tr.rate = 0; }
    else if (st.time - tr.t > 0.05) { const r = (st.ias - tr.ias) / (st.time - tr.t), k = Math.min(1, (st.time - tr.t) / 0.6); tr.rate += (r - tr.rate) * k; tr.ias = st.ias; tr.t = st.time; }
    this.world.traffic?.update(frameDt, g.traffic && g.state !== 'menu' ? g.traffic.list : null, this.eye, this.world.camera.fov, { time: g.time, behind: g.sim.behind });
    const own = g.state === 'menu' ? null : { x: st.x, z: st.z, height: Math.max(0, st.agl), heading: st.heading };
    this.world.traffic?.ownShadow(own);
    // the landing lights: with the systems by their switch, otherwise from the first engine on
    const dark = Math.exp(-10 * this.world.daylight), lit = g.systems ? g.systems.sw.landingLights : !st.engineRunning || st.engineRunning.some((e) => e);
    this.world.lightPool?.update(own, this.world.composer && lit ? dark : 0);
    this.world.update(frameDt, st, this.eye);
    // keep the camera's matrices current even on frames that are not drawn (the Flight School
    // highlights project flight-deck parts onto the screen)
    this.world.cockpitScene.updateMatrixWorld(true);
  }

  draw() {
    this.world.render();
    if (!this.hud) return;
    // the head-up display is fixed ahead of the eye: it leaves the view when the pilot looks away
    const g = this.game, st = g.sim.state, c = this.cockpit;
    const ahead = Math.abs(c.lookYaw) < 0.35 && Math.abs(c.lookPitch) < 0.3 && c.lookDown < 0.3;
    this.hud.render(this.world.camera, st, {
      visible: this.shown === 'hud' && c.focus === 0 && g.state !== 'menu' && ahead,
      target: !st.onGround && st.flapIndex >= 4 ? st.vref + 5 : null, accel: this.speedTrend.rate, fd: g.fdCommand(),
    });
  }
}
