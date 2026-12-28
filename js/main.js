// Bootstrap: build the pieces, wire them together and run the frame loop.
//   Game (js/game.js)                 the rules; owns the Simulation (physics + avionics) and the flight controls
//   GameView (js/view.js)             draws the aircraft, the flight deck and the world from the game's state
//   Presentation (js/presentation.js) sound, vibration and screens, from the game's events
//   InputManager + touch, tilt, gamepad: the player's devices
// Physics runs at a fixed 120 Hz inside Simulation.update(); rendering is
// whatever requestAnimationFrame gives us.
import { World } from './world/scene.js';
import { Cockpit } from './cockpit/cockpit.js';
import { InputManager } from './input.js';
import { AudioSystem } from './audio.js';
import { GPWS } from './gpws.js';
import { UI } from './ui.js';
import { Game } from './game.js';
import { GameView } from './view.js';
import { HeadUpDisplay } from './hud.js';
import { Presentation } from './presentation.js';
import { SCENARIOS, APPROACH_STARTS, scenarioFor } from './config.js';
import { TouchControls } from './touch.js';
import { Platform, ResolutionScaler, FramePacer, FrameStats, WholeFrame, touchFirst, phone, isIOS } from './platform.js';
import { TiltControl, TILT } from './tilt.js';
import { Haptics } from './haptics.js';
import { GamepadInput, PAD } from './gamepad.js';
import { setTilt, getScheme, setPad, controlsHtml } from './controls.js';
import { Replay } from './replay.js';
import { Opening } from './opening.js';
import { Logbook } from './logbook.js';
import { selectGraphicsQuality } from './graphics-quality.js';
import { recorded } from './atc.js';
import { Trouble, interrupted, takeUp } from './trouble.js';

const params = new URLSearchParams(location.search);
// phones get the lighter scene; their resolution then adapts to the frame rate (see ResolutionScaler)
const lowDetail = params.has('lowdetail') || phone;
// Desktop auto mode measures rendered frames; explicit ?quality= overrides it.
// (after the phone took the graphics back a second time: the simple ones, which need less memory)
const quality = ['high', 'low'].includes(params.get('quality')) ? params.get('quality') : interrupted()?.count > 1 ? 'low' : undefined;
// ?selftest: what each part of the picture costs on this device (js/self-test.js)
const selfTest = params.has('selftest');
const autoQuality=!selfTest&&!quality&&!lowDetail&&!touchFirst;
// A phone starts with the good graphics too, on its smaller set of models, and keeps them while it is fast enough.
const phoneQuality=!selfTest&&!quality&&phone&&!params.has('lowdetail');

async function boot() {
  const ui = new UI();
  ui.hideLoading('Building the world…');
  await new Promise((r) => setTimeout(r, 30));
  const canvas = document.getElementById('gl');
  const world = new World(canvas, { lowDetail, quality: phoneQuality ? 'high' : quality, pixelRatio: selfTest?1:autoQuality?1:touchFirst ? Math.min(window.devicePixelRatio || 1, 1.5) : undefined,
    sharp: (touchFirst?lowDetail:devicePixelRatio>=1.7)&&!selfTest&&params.get('sharp')!=='0', logDepth: params.has('depth')?params.get('depth')!=='plain':undefined, antialias: params.has('msaa')||undefined });   // (both only for the self-test to compare)
  world.autoQuality=autoQuality||phoneQuality;
  ui.hideLoading('Loading flight deck…');
  await new Promise((r) => setTimeout(r, 10));
  const cockpit = new Cockpit(world.camera, { lowDetail: world.lowDetail || world.quality === 'low', phone, fine: world.quality === 'high', atlas: !!world.sharp?.smooth });
  await Promise.all([world.assetsReady, cockpit.assetsReady]);
  world.setupCockpit(cockpit.root,cockpit.eyeLocal,cockpit.windshield,cockpit.levers());
  // the cockpit's part-fitted finish arrives with the scenery, behind the menu
  world.sceneryJobs.push(() => cockpit.authoredModel?.userData.loadSurfaceWear?.());
  const input = new InputManager(canvas);
  const audio = new AudioSystem({ ios: isIOS });
  const gpws = new GPWS(audio);
  const haptics = new Haptics();
  const touch = new TouchControls(input, document.getElementById('hud'), haptics);
  const game = new Game({ player: input, gpws });
  const view = new GameView({ game, world, cockpit, look: input.look, hud: new HeadUpDisplay(document.getElementById('hud-canvas')),
    compactCockpit: () => getScheme() === 'touch' && innerHeight <= 600 && innerWidth / innerHeight >= 1.35,
    outsideFirst: () => getScheme() !== 'touch' });
  const replay = new Replay({ game, world, view, audio }), opening = new Opening({ world, game });
  const presentation = new Presentation({ game, view, world, ui, audio, gpws, haptics, touch, input, logbook: new Logbook() });
  input.onAction((name, arg) => presentation.onAction(name, arg));
  const platform = new Platform({ game, input, world });
  const tilt = new TiltControl(input);
  touch.onCenter = () => tilt.center();
  const pad = new GamepadInput(input);
  haptics.pad = pad;
  // a flight that starts or resumes takes the way the phone is held as level; anything else stops vibrating
  game.on('state', ({ state: s }) => {
    platform.onGameState(s);
    if (s === 'flying') {
      tilt.requestCenter();
      // Normally loaded behind the menu already; a flight started another way streams it.
      requestAnimationFrame(()=>setTimeout(()=>world.loadScenery(),0));
    } else {
      haptics.stop();
      // back in the menu: stream the short final's ground tiles again (the only start inside them)
      if (s === 'menu') { ui.drawDay(); world.groundDetail?.prefetch(ui.runway); }   // (another day, another wind)
    }
  });

  // the autopilot switched off: however the phone was held meanwhile, that is level now
  game.on('autoflight', ({ on }) => { if (!on) tilt.requestCenter(); });

  // ---- tilt steering and vibration options (remembered on this device)
  const pref = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private browsing: not remembered */ } },
  };
  const optTilt = document.getElementById('opt-tilt'), optVib = document.getElementById('opt-vib'), tiltMsg = document.getElementById('tilt-msg');
  document.body.classList.toggle('can-vibrate', haptics.supported);
  optVib.checked = pref.get('vibration') !== '0';
  haptics.enabled = optVib.checked;
  optVib.addEventListener('change', () => { haptics.enabled = optVib.checked; pref.set('vibration', optVib.checked ? '1' : '0'); haptics.tick(); });
  optTilt.checked = pref.get('tilt') === '1';
  // the view (cockpit or head-up) is remembered on this device
  if (pref.get('view') === 'hud') view.setMode('hud');
  view.onMode = (m) => pref.set('view', m);
  const TILT_MSG = {
    denied: 'Motion access was declined, so the stick stays on. On iPhone, close and reopen the tab to be asked again.',
    nosensor: 'No motion sensor found, so the stick stays on.',
  };
  tilt.onStatus = (st) => {
    const on = st === 'on' || st === 'waiting';
    document.body.classList.toggle('tilt', on);
    setTilt(on);
    if (on) { tiltMsg.textContent = ''; return; }
    if (st === 'denied' || st === 'nosensor') {
      optTilt.checked = false; pref.set('tilt', '0'); tiltMsg.textContent = TILT_MSG[st];
      if (game.state === 'flying') presentation.message('TILT UNAVAILABLE — fly with the stick', 'ga', 3);
    }
  };
  // tilt is switched on from a tap (the option, or Start): iOS only asks for motion access then
  optTilt.addEventListener('click', () => {
    pref.set('tilt', optTilt.checked ? '1' : '0');
    if (optTilt.checked) tilt.enable(); else tilt.disable();
  });
  const tiltFromTap = () => { if (optTilt.checked && !tilt.enabled && getScheme() === 'touch') tilt.enable(); };

  // ---- game controller: in use from its first press until a key, the mouse or a touch is used
  const padMsg = document.getElementById('pad-msg'), padHint = document.getElementById('pad-hint');
  const PAD_HINT = 'Controller: [[pitch]] to fly · thrust [[thrust]] · rudder [[rudder]] · flaps [[flapsUp]] / [[flapsDown]] · gear [[gear]] · '
    + 'speedbrakes [[armSpeedbrake]] (arm), [[speedbrake]] (extend) · brakes [[brakes]] · autobrake [[autobrake]] · trim D-pad ↑/↓ · TO/GA [[toga]] · look [[look]] · pause [[pause]]';
  let padWas = false;
  pad.onChange = ({ connected, active, labels }) => {
    if (connected !== padWas) platform.setController(connected);
    document.body.classList.toggle('pad', active);
    document.body.classList.toggle('pad-rumble', connected && pad.canRumble);
    setPad(active ? labels : null);
    if (active) padHint.innerHTML = controlsHtml(PAD_HINT);
    if (connected && !padWas) {
      padMsg.innerHTML = `🎮 ${labels.name} controller connected: <span class="gp">${labels.Menu}</span> or <span class="gp">${labels.A}</span> starts, <span class="gp">${labels.Y}</span> opens the logbook, the left stick flies.`;
      if (game.state === 'flying') presentation.message('CONTROLLER CONNECTED', '', 2.5);
    } else if (!connected && padWas) {
      padMsg.textContent = '';
      if (game.state === 'flying') game.togglePause();          // the controller in hand is gone: stop the flight
      presentation.message(game.state === 'paused' ? 'CONTROLLER DISCONNECTED — paused' : '', 'ga');
    }
    padWas = connected;
  };
  for (const ev of ['keydown', 'pointerdown']) window.addEventListener(ev, () => pad.otherDeviceUsed(), true);
  const scaler = new ResolutionScaler(world, {
    enabled: selfTest ? false : params.has('drs') ? params.get('drs') !== '0' : touchFirst||autoQuality,
    start: world.pixelRatio,
    maxRatio: autoQuality?Math.min(window.devicePixelRatio||1,1.5):touchFirst?Math.min(window.devicePixelRatio||1,2.5):world.pixelRatio,   // sharper where there is time for it
    targetMs: autoQuality?1000/60:undefined,   // a computer holds a steady 60 fps (see ResolutionScaler)
  });
  world.applyScenario(SCENARIOS.clear, false);
  if(world.autoQuality&&world.quality==='high'){
    ui.hideLoading('Checking graphics performance…');
    await selectGraphicsQuality(world,view,phoneQuality?30:undefined);   // (a phone may settle at a little less than 60)
  }
  ui.hideLoading();
  ui.showMenu();

  // audio can only start from a user gesture; iOS counts a tap only when it ends (not pointerdown),
  // and needs it again after a call or the app switcher, so every gesture tries (see AudioSystem.unlock)
  const armAudio = () => { audio.unlock(); const o = ui.getOptions(); if (o.atc) audio.loadRadio(recorded(o.runway, scenarioFor(o.scenarioId, o.runway))); };
  for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(ev, armAudio);
  // Safari counts a game controller's first press (when the page first sees it: gamepadconnected)
  // as a gesture, the only one a controller gives: the sound and the screen wake lock start there,
  // so an iPhone player with only a controller has both. Other browsers fire it without a gesture.
  window.addEventListener('gamepadconnected', () => { armAudio(); platform.setController(true); });

  // The detailed scenery loads while the menu is up (prepareScenery, started below). A flight
  // starts once it is ready, reducing visible scenery arrivals and first-use work;
  // a press before that shows progress. A very slow connection still gets its flight after
  // a minute, and the rest streams in.
  let sceneryReady = false, sceneryWait = null;
  const prepareScenery = () => world.prepareScenery(() => game.state === 'menu')
    .then(() => { if (game.state === 'menu' && drawing) opening.draw(0); sceneryReady = true; }, (err) => { console.warn('Scenery preparation failed:', err); sceneryReady = true; });
  const afterScenery = async (begin) => {
    if (sceneryReady) { if (settling) await settling; return begin(); }
    if (sceneryWait) return;                                   // already waiting: another press does nothing
    const p = world.sceneryProgress;
    const show = () => ui.showLoading(`Loading scenery… ${Math.round(100 * p.done / Math.max(1, p.total))}%`);
    show(); const timer = setInterval(show, 250);
    sceneryWait = Promise.race([prepareScenery(), new Promise((r) => setTimeout(r, 60000))]).then(() => {
      clearInterval(timer); ui.hideLoading(); sceneryWait = null; begin();
    });
  };
  // starting a flight is a tap: on Android that is the moment full screen and landscape can be requested
  // the ground photographs of the approach to the runway in use: the first set comes with the scenery
  ui.onRunway = (runway) => { world.wantedRunway = runway; if (game.state === 'menu') world.groundDetail?.prefetch(runway); };
  ui.onRunway(ui.runway);
  // the light chosen in the menu, on the airport behind it
  ui.onLight = ({ scenarioId, night, dusk, morning, winter }) => { if (game.state === 'menu') world.applyScenario(SCENARIOS[scenarioId] || SCENARIOS.clear, night, dusk, { morning, winter }); };
  { const o = ui.getOptions(); if (o.winter || o.morning) ui.onLight(o); }          // (asked for in the address)
  ui.onStart = (opts) => { armAudio(); platform.enterFullscreen(); tiltFromTap(); afterScenery(() => game.start(opts)); };
  ui.onDemo = (opts) => { armAudio(); platform.enterFullscreen(); tiltFromTap(); afterScenery(() => game.start(Object.assign({}, opts, { demo: true }))); };
  ui.onResume = () => game.togglePause();
  ui.onQuit = () => game.quitToMenu();
  ui.onAgain = async () => { platform.enterFullscreen(); tiltFromTap(); await settleGraphics(); game.start(Object.assign({}, game.opts, { skipSchool: true, demo: false })); };
  ui.onHelp = () => game.action('help');
  // the results screen's replay: any key, click or tap returns to the results
  ui.onReplay = () => { if (replay.start()) ui.setReplay(true); };
  replay.onEnd = () => ui.setReplay(false, replay.available);
  const endReplay = (e) => { if (replay.active && e.target.id !== 'btn-replay') { e.preventDefault(); replay.stop(); } };
  window.addEventListener('keydown', endReplay, true); window.addEventListener('pointerdown', endReplay, true);
  game.on('state', ({ state }) => { if (state !== 'finished') replay.stop(); else ui.setReplay(false, replay.available); });

  // ---- the phone takes the graphics back (it needs the memory), or every frame goes wrong: the flight waits, and the page says so
  const trouble = new Trouble({ canvas, game, ui, resume: (flight) => { armAudio(); platform.enterFullscreen(); tiltFromTap(); afterScenery(() => takeUp(game, flight)); } });
  trouble.offer();

  // ---- a flight that was too slow for the better graphics gets the simpler ones once it is over: the change builds
  // most of the shaders anew, which takes seconds (World.lighten)
  let settling = null;
  const settleGraphics = () => settling ??= !world.wantsLower ? null : (async () => {
    ui.showLoading('Adjusting the graphics…'); await new Promise((r) => setTimeout(r, 50));
    try { world.reduceQuality(); await world.warmUp(); if (game.state === 'menu' && drawing) opening.draw(0); } catch (error) { console.warn('Graphics not adjusted:', error); } finally { ui.hideLoading(); settling = null; }
  })();
  game.on('state', ({ state }) => { if (state === 'menu') settleGraphics(); });

  // ---- main loop
  let last = performance.now();
  let frames = 0, fpsT = 0, lastDraw = 0;
  // wallTime: frame time seen by the loop; frameTime: the part handed to the game (after the 1 s cap)
  const stats = { fps: 0, frameMs: 0, frames: 0, wallTime: 0, frameTime: 0, failed: 0 };
  // tests without a graphics card switch the 3D drawing off (software rendering is ~95% of a
  // frame) and draw on demand when they look at pixels; everything else runs as usual
  let drawing = true;
  const pacer = new FramePacer(), whole = scaler.enabled && touchFirst || params.has('stats') ? new WholeFrame(world.renderer) : null;
  const readout = params.has('stats') ? new FrameStats(world, pacer, whole) : null;
  let sharpness = world.pixelRatio, quiet = false;
  // One frame that goes wrong must not be the last: the next is asked for first, and the fault is reported (once each).
  const faults = new Set();
  function frame(now) {
    requestAnimationFrame(frame);
    try { step(now); stats.failed = 0; } catch (error) {
      if (++stats.failed === 120) trouble.show('fault');                       // (two seconds of nothing else)
      if (!faults.has(String(error))) { faults.add(String(error)); setTimeout(() => { throw error; }); }
    }
  }
  function step(now) {
    if (pacer.skip(now)) return;            // a fast display: every second refresh
    let dt = (now - last) / 1000; last = now;
    stats.wallTime += dt;
    if (dt > 1.0) dt = 1.0;                 // tab was hidden etc. — never integrate a huge step
    if (game.state === 'flying') stats.frameTime += dt;
    scaler.frame(dt * 1000, game.state === 'flying', whole?.ms, pacer.limit);
    if (whole && world.pixelRatio !== sharpness) { sharpness = world.pixelRatio; whole.forget(); }
    // touch devices draw a still screen (menu, pause, results) at ~15 fps to spare the battery
    const still = touchFirst && (game.state === 'menu' || game.state === 'paused' || game.state === 'finished');
    // (the opening behind the menu: 24 a second for its first minute)
    const draw = !still || now - lastDraw > (game.state === 'menu' && opening.time < 60 && !opening.still ? 40 : 66), since = (now - lastDraw) / 1000;
    if (draw) lastDraw = now;
    if (quiet) pacer.idle(dt * 1000);      // (nothing was drawn since the last frame: this is the browser's own pace)
    quiet = !draw;
    if (tilt.enabled) tilt.update();       // a sensor that stops reporting lets go of the controls
    pad.poll(now / 1000);
    presentation.soundHint(dt);
    const t0 = performance.now();
    if (replay.active) {
      replay.frame(dt);                     // the landing again, from beside the runway
    } else if (game.state !== 'menu') {
      const simDt = game.update(dt);        // controls, physics, rules
      presentation.frame(dt, simDt);        // vibration, HUD
      view.update(dt);                      // aircraft, flight deck, world
      presentation.sound(dt);
      if (draw && drawing) view.draw();
      if (game.state === 'school') ui.updateSchoolHighlight();
    } else if (draw && drawing) {
      opening.draw(Math.min(since, 0.1));
    }
    stats.frameMs = performance.now() - t0;
    if (whole && draw && drawing && game.state === 'flying') whole.check(t0, stats.fps < 45);
    if (readout) readout.frame(dt * 1000, stats.frameMs);
    stats.onFrame?.(dt * 1000, stats.frameMs);
    stats.frames++;
    frames++; fpsT += dt; if (fpsT >= 1) { stats.fps = frames / fpsT; frames = 0; fpsT = 0; }
  }
  requestAnimationFrame(frame);

  // ---- test / automation hooks
  window.__sim = {
    game, view, presentation, world, cockpit, inputManager: input, audio, gpws, ui, stats, touch, platform, scaler, tilt, haptics, pad,
    tiltRange: { pitch: TILT.pitchRange * 180 / Math.PI, roll: TILT.rollRange * 180 / Math.PI },   // degrees for full deflection
    padDeadZone: PAD.stickDeadZone,
    scenarios: Object.keys(SCENARIOS), starts: Object.keys(APPROACH_STARTS),
    start: (opts) => game.start(Object.assign({ mode: 'game', scenarioId: 'clear', startId: 'standard', sound: false }, opts)),
    state: () => game.sim.state,
    input: () => game.sim.aircraft.input,
    setTimeScale: (s) => { game.sim.timeScale = s; },
    autopilot: (opts) => game.engageAutopilot(opts || {}),
    disengage: () => game.disengageDemo(),
    events: () => game.events,
    gpwsEvents: () => gpws.events,
    audioLog: () => audio.log,
    result: () => game.result,
    press: (code) => input.press(code), release: (code) => input.release(code),
    replay, pacer, opening, trouble,
    setDrawing: (on) => { drawing = !!on; },
    drawNow: () => view.draw(),
    errors: [],
  };
  window.addEventListener('error', (e) => window.__sim.errors.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => window.__sim.errors.push(String(e.reason)));
  window.dispatchEvent(new Event('sim-ready'));
  // after the menu's first frame (tests may replace the scenery loader on sim-ready)
  requestAnimationFrame(() => setTimeout(prepareScenery, 0));
  if (selfTest) import('./self-test.js').then((m) => m.selfTest({ world, view, cockpit, game, stats, params, ready: () => world.prepareScenery() }));
}

boot().catch((err) => { console.error(err); document.getElementById('loading-msg').textContent = 'Failed to start: ' + err.message; });
