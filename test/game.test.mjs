// The game's rules (js/game.js) and the flight controls' owner (js/flightcontrols.js) in Node:
// no browser, no DOM, no Three.js, no sound. The rules only emit events; this test records them.
// R7 checks that every phrase the game speaks has a voice recording (audio/voice).
//   node test/game.test.mjs
import { Game } from '../js/game.js';
import { GPWS } from '../js/gpws.js';
import { FlightControls } from '../js/flightcontrols.js';
import { FT, DEG, AIRCRAFT } from '../js/config.js';
import { ndModel, autoRange, activeFix } from '../js/nd.js';
import { MISSED } from '../js/nav.js';
import { debriefModel } from '../js/debrief.js';
import fs from 'node:fs';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };
const NM = 1852;

// a player's devices: moves nothing unless told to; can be made to "grab" the controls
function fakePlayer() {
  return { updates: 0, idled: 0, grab: false, pitch: null,
    update(dt, input) { this.updates++; if (this.pitch !== null) input.pitch = this.pitch; }, idle() { this.idled++; }, grabbing() { return this.grab; } };
}
// a game with every event recorded, and a GPWS whose voice is recorded
function rig(opts = {}) {
  const player = fakePlayer();
  const said = [];
  const gpws = new GPWS({ say: (t) => { said.push(t); return true; }, play: (t) => said.push('sound:' + t), setConfigHorn() {} });
  const game = new Game({ player, gpws });
  const got = [];
  for (const t of ['state', 'start', 'school', 'message', 'instructor', 'control', 'goaround', 'reposition', 'demo', 'touchdown', 'spoilers', 'damage', 'finish', 'sixtyKnots', 'engineStart', 'fireTest']) game.on(t, (d) => got.push({ type: t, ...d }));
  const fly = (seconds, frame = 0.1) => { let sim = 0; for (let t = 0; t < seconds && game.state !== 'finished'; t += frame) sim += game.update(frame); return sim; };
  game.start(Object.assign({ mode: 'game', scenarioId: 'clear', startId: 'short', seed: 3 }, opts));
  return { game, player, got, said, fly, of: (t) => got.filter((e) => e.type === t) };
}

console.log('\n[R1] Rules without a browser');
{
  check('the rules and the controls load in Node with no window, document or WebGL', typeof globalThis.window === 'undefined' && typeof globalThis.document === 'undefined');
  const R = rig();
  check('a flight starts: start then state flying events, the log records it', R.of('start').length === 1 && R.of('state').some((e) => e.state === 'flying' && e.prev === 'menu') && R.game.events.some((e) => e.type === 'start'));
  const sim = R.fly(2);
  check('update() advances the physics and returns the simulated time', Math.abs(sim - 2) < 0.02 && R.game.time > 1.9, `${sim.toFixed(3)} s`);
  check('the player\'s devices move the controls once per frame while flying', R.player.updates >= 19, `${R.player.updates} updates`);
}

console.log('\n[R2] Actions');
{
  const R = rig();
  const inp = R.game.sim.aircraft.input;
  R.game.action('gear');
  check('gear: the control moves, a control event and the log entry', inp.gearDown === false && R.of('control').some((e) => e.name === 'gear' && e.value === false) && R.game.events.some((e) => e.text === 'gear up'));
  R.game.action('flapsDown');
  check('flaps down one stop (30 → 40)', inp.flapIndex === 5 && R.game.events.some((e) => e.text === 'flaps 40'));
  const n = R.of('control').length;
  R.game.action('flapsDown');
  check('flaps already at the last stop: nothing changes, nothing announced', inp.flapIndex === 5 && R.of('control').length === n);
  R.game.action('flapsUp'); R.game.action('flapsUp');
  check('flaps up two stops', inp.flapIndex === 3 && R.game.events.some((e) => e.text === 'flaps 15'));
  check('the short final starts configured: speedbrakes armed, autobrake 2 on a dry runway', inp.speedbrakeArmed && inp.autobrake === 2);
  R.game.action('armSpeedbrake'); R.game.action('autobrake');
  check('the speedbrake lever disarms, the autobrake goes to 3', !inp.speedbrakeArmed && inp.autobrake === 3);
  R.game.action('armSpeedbrake');
  const wet = rig({ scenarioId: 'storm' }).game.sim.aircraft.input, far = rig({ startId: 'standard' }).game.sim.aircraft.input;
  check('a wet short final starts at autobrake 3; the 10 nm start is left to the pilot', wet.speedbrakeArmed && wet.autobrake === 3 && !far.speedbrakeArmed && far.autobrake === 0);
  R.game.action('reverseLocked');
  check('R with thrust still set: the reverse levers stay down, and the game says why', R.of('message').some((m) => /REVERSE — close the thrust levers first/.test(m.text)));
  R.game.action('toga');
  check('TO/GA: full thrust and a go-around, announced', inp.throttle === 1 && R.game.ctx.gaMode && R.of('goaround').some((e) => e.manual) && R.of('message').some((e) => /GO-AROUND/.test(e.text)));
  R.fly(4);
  R.game.action('reposition');
  check('reposition during the go-around: back at the start, with a message that clears itself', Math.abs(R.game.sim.state.distToThreshold - 4 * NM) < 5 && !R.game.ctx.gaMode && R.of('reposition').length === 1 && R.of('message').some((e) => /REPOSITIONED/.test(e.text) && e.duration > 0));
  R.game.togglePause();
  const t0 = R.game.time;
  check('pause: the state and no simulated time passes', R.game.state === 'paused' && R.fly(1) === 0 && R.game.time === t0);
  const gear = inp.gearDown;
  R.game.action('gear');
  check('actions do nothing while paused', inp.gearDown === gear);
  R.game.togglePause();
  check('resume', R.game.state === 'flying' && R.fly(0.5) > 0.4);
}

console.log('\n[R3] Autoland demo and taking over');
{
  const R = rig({ demo: true });
  check('the demo has command and says so', !!R.game.demoAp && R.game.controls.commander === 'autopilot' && R.of('message').some((e) => /AUTOLAND DEMO/.test(e.text)));
  const u0 = R.player.updates;
  R.fly(3);
  check('while the autoland flies, the devices only keep time', R.player.updates === u0 && R.player.idled > 20);
  R.player.grab = true; R.player.pitch = 0.3;
  R.fly(0.2);
  check('grabbing a control takes command: demo event, message, log', R.game.demoAp === null && R.of('demo').length === 1 && R.of('message').some((e) => /DISENGAGED/.test(e.text)) && R.game.events.some((e) => e.type === 'demo' && e.text === 'disengaged'));
  check('from then on the player\'s devices fly', R.player.updates > u0 && R.game.sim.aircraft.input.pitch === 0.3);
  const R2 = rig({ demo: true });
  R2.game.action('flapsUp');
  check('a configuration action also takes over from the demo', R2.game.demoAp === null && R2.of('demo').length === 1);
}

console.log('\n[R4] A whole landing, flown by the test pilot');
{
  const R = rig({ scenarioId: 'crosswind', seed: 3 });
  R.game.engageAutopilot();
  R.fly(400);
  const td = R.of('touchdown')[0], fin = R.of('finish')[0];
  check('touchdown reported with its sink rate and position', !!td && td.sink > 0 && td.sink < 4 && td.distFromThreshold > 100, td ? `${(td.sink / 0.00508).toFixed(0)} fpm at ${td.distFromThreshold.toFixed(0)} m` : 'none');
  check('ground spoilers reported', R.of('spoilers').length >= 1);
  check('finished: graded, the state machine at finished, the simulation stopped', !!fin && fin.result.success && R.game.state === 'finished' && R.game.sim.paused && R.game.result === fin.result, fin ? `${fin.result.score} ${fin.result.grade}` : '');
  check('the GPWS called out the approach through its voice output', R.said.includes('Minimums') && R.said.includes('Fifty'), R.said.slice(0, 6).join(', '));
  check('the log has the flight\'s story', ['start', 'touchdown', 'systems', 'result'].every((t) => R.game.events.some((e) => e.type === t)));
  // the roll-out as a crew flies it: the autobrake to taxi speed, then the pedals, which disarm it
  check('the autobrake does the braking to taxi speed, then the pedals disarm it ("AUTOBRAKE DISARM"): a roll-out of about 1,100 m', R.of('message').some((m) => m.text === 'AUTOBRAKE DISARM') && R.game.events.some((e) => e.text === 'autobrake disarmed: manual braking') && R.game.sim.aircraft.landingRollDistance > 950 && R.game.sim.aircraft.landingRollDistance < 1400, `${R.game.sim.aircraft.landingRollDistance.toFixed(0)} m`);
  const stop = fin.result.items.find((i) => i.label === 'Stopping');
  check('the roll-out: "60 KNOTS" (on screen, and the call for the voice, once), then reverse idle as Boeing has it, so the debrief has nothing to say about it', R.of('message').some((m) => m.text === '60 KNOTS') && R.of('sixtyKnots').length === 1 && !R.game.ctx.maxReverseSlow && stop.points === 5, stop.note);
  // in gusts the airspeed crosses 60 kts more than once: one call per landing all the same, and the
  // autoland stays at reverse idle after it (12 crosswind and storm landings)
  const calls = [];
  for (const sc of ['crosswind', 'storm']) for (let seed = 1; seed <= 6; seed++) {
    const G = rig({ scenarioId: sc, seed, demo: true });
    G.fly(400);
    calls.push({ n: G.of('sixtyKnots').length, slow: !!G.game.ctx.maxReverseSlow });
  }
  check('gusty roll-outs: "sixty knots" called once each, and no max reverse after it', calls.every((c) => c.n === 1 && !c.slow), calls.map((c) => c.n + (c.slow ? '!' : '')).join(' '));
  // the same landing with max reverse held to 30 kts
  const H = rig({ scenarioId: 'crosswind', seed: 3 });
  H.game.engageAutopilot();
  const pre = H.game.sim.preStep, hin = H.game.sim.aircraft.input;
  H.game.sim.preStep = (dt) => { pre(dt); hin.reverseLevel = 1; };
  H.fly(400);
  const hstop = H.game.result.items.find((i) => i.label === 'Stopping');
  check('max reverse held below 60 kts: noted in the debrief, 2 points off the stopping', H.game.ctx.maxReverseSlow && hstop.points === 3 && /Max reverse was held below 60 kts/.test(hstop.note), hstop.note);
}

console.log('\n[R5] Training: Flight School first, flight director, checklist, instructor');
{
  const R = rig({ mode: 'training', startId: 'standard' });
  check('training opens Flight School before the flight, paused', R.game.state === 'school' && R.of('school').some((e) => e.fromStart) && R.fly(1) === 0);
  R.game.schoolDone(true);
  check('closing it starts the flight, logged as skipped', R.game.state === 'flying' && R.game.events.some((e) => e.type === 'school' && e.text === 'skipped'));
  R.fly(2);
  const fd = R.game.fdCommand(), cl = R.game.checklist();
  check('the flight director gives an attitude to fly, from its own copy of the controls', !!fd && Number.isFinite(fd.pitch) && R.game.controls.shadow !== R.game.sim.aircraft.input);
  check('the landing checklist', Array.isArray(cl) && cl.length === 4 && cl.some((c) => c.text === 'Gear down' && !c.done));
  check('the instructor speaks every half second', R.of('instructor').filter((e) => e.html).length >= 3);
  R.game.action('help');
  check('help in flight opens Flight School and pauses', R.game.state === 'school' && R.of('school').some((e) => !e.fromStart));
  R.game.schoolDone(false);
  check('closing it resumes (not logged again)', R.game.state === 'flying' && R.game.events.filter((e) => e.type === 'school').length === 1);
  R.game.quitToMenu();
  check('quit to the menu', R.game.state === 'menu' && R.game.sim.paused);
}

console.log('\n[R6] One owner of the controls');
{
  const R = rig();
  const fc = new FlightControls(R.game.sim.aircraft, null);
  const inp = R.game.sim.aircraft.input;
  const before = inp.gearDown;
  check('discrete actions go through one place and report what changed', fc.act('gear').value === !before && inp.gearDown === !before && fc.act('nonsense') === null);
  fc.enableDirector();
  const thr = inp.throttle, pitch = inp.pitch;
  for (let i = 0; i < 240; i++) fc.step(1 / 120);
  check('the flight director never moves the aircraft\'s controls', inp.throttle === thr && inp.pitch === pitch && fc.shadow.pitch !== 0);
}

console.log('\n[R8] The autoland\'s autothrottle in a storm');
{
  const { AUTOTHROTTLE, windAdditive } = await import('../js/autopilot.js');
  const { SCENARIOS } = await import('../js/config.js');
  const add = Object.fromEntries(Object.keys(SCENARIOS).map((k) => [k, windAdditive(SCENARIOS[k])]));
  check('approach speed: Vref + half the steady headwind + the gust, between 5 and 20 kt', add.clear === 5 && add.tailwind === 5 && Math.abs(add.crosswind - 10.4) < 0.1 && add.storm === 20, JSON.stringify(Object.fromEntries(Object.entries(add).map(([k, v]) => [k, +v.toFixed(1)]))));
  const R = rig({ scenarioId: 'storm', startId: 'standard', seed: 3 });
  R.game.engageAutopilot();
  const ap = R.game.demoAp, st = R.game.sim.state, inp = R.game.sim.aircraft.input, frame = 1 / 30;
  const L = [], modes = [];
  let prev = inp.throttle;
  for (let t = 0; t < 600 && R.game.state !== 'finished'; t += frame) {
    R.game.update(frame);
    const m = ap.atMode; if (modes[modes.length - 1] !== m) modes.push(m);
    if (ap.phase === 'approach' && st.agl < 1500 * FT && st.agl > 50 * FT) L.push({ lever: inp.throttle, rate: (inp.throttle - prev) / frame, ias: st.ias, filtered: ap.at.speed, vref: st.vref });
    prev = inp.throttle;
  }
  const up = Math.max(...L.map((x) => x.rate)), down = -Math.min(...L.map((x) => x.rate));
  check('the servo moves the levers no faster than its rates: 8 %/s up, 4 %/s down', up <= AUTOTHROTTLE.rateUp * 100 / 100 + 1e-6 && down <= AUTOTHROTTLE.rateDown + 1e-6, `up ${(up * 100).toFixed(1)} %/s, down ${(down * 100).toFixed(1)} %/s`);
  let rev = 0, dir = 0, ext = L[0].lever;
  for (const x of L) { if (Math.abs(x.lever - ext) > 0.03) { const s = Math.sign(x.lever - ext); if (dir && s !== dir) rev++; dir = s; ext = x.lever; } }
  const minutes = L.length * frame / 60;
  check('no pumping: under 15 reversals a minute, never at idle or full', rev / minutes < 15 && L.every((x) => x.lever > 0.02 && x.lever < 0.98), `${(rev / minutes).toFixed(1)} reversals/min, lever ${Math.round(Math.min(...L.map((x) => x.lever)) * 100)}–${Math.round(Math.max(...L.map((x) => x.lever)) * 100)} %`);
  const m = (a) => a.reduce((s, x) => s + x, 0) / a.length, sd = (a) => { const k = m(a); return Math.sqrt(m(a.map((x) => (x - k) ** 2))); };
  // the gusts' quick changes of airspeed are what the filter keeps from the levers
  const rate = (k) => L.slice(1).map((x, i) => (x[k] - L[i][k]) / frame);
  const rIas = sd(rate('ias')), rFil = sd(rate('filtered'));
  check('the gusts are filtered out of the speed it controls (it changes at under half the airspeed\'s rate)', rFil < 0.5 * rIas, `airspeed ${rIas.toFixed(2)} kt/s, filtered ${rFil.toFixed(2)} kt/s (σ)`);
  const over = m(L.map((x) => x.ias - x.vref));
  check('and it holds Vref + 20 on average', Math.abs(over - 20) < 3, `Vref + ${over.toFixed(1)}`);
  check('the flight mode annunciator: MCP SPD, RETARD from 27 ft, ARM after touchdown', modes.join(' ') === 'MCP SPD RETARD ARM', modes.join(' → '));
  const fin = R.of('finish')[0];
  check('it lands', !!fin && fin.result.success, fin ? `${fin.result.score} ${fin.result.grade}` : 'no result');
}

// what the navigation display, the FMA and the MCP show, sampled through R9's go-around flight (R10)
const navLog = [];
let navGA = null;
const snapNav = (game) => {
  const ap = game.demoAp, st = game.sim.state;
  if (!ap) return;
  const opts = game.ndOpts(), nd = ndModel(st, game.efis, opts);
  navLog.push({ t: st.time, phase: ap.phase, leg: ap.leg, fma: ap.fma, mcp: ap.mcp, opts, alt: st.alt / FT, agl: st.agl / FT, trk: st.track / DEG, x: st.x, z: st.z,
    range: nd.range, auto: autoRange(st, opts.circuit), routeActive: nd.route.active, missedActive: nd.missed.active, fix: nd.active.name, bug: nd.hdgBug, hdgLine: nd.hdgLine,
    loc: st.ils.locValid, gs: st.ils.gsValid, kind: game.path.samples.length ? game.path.samples[game.path.samples.length - 1].kind : '' });
};

console.log('\n[R9] The autoland goes around when an approach or a landing goes bad');
{
  const { Autopilot, GO_AROUND } = await import('../js/autopilot.js');
  const { SCENARIOS } = await import('../js/config.js');
  // the criteria on made-up states: a stable approach at 800 ft unless told otherwise
  const stub = (over) => ({ state: Object.assign({ agl: 800 * FT, onGround: false, vs: -3.9, gsDev: 0, locDev: 0, ias: 147, vref: 142, roll: 0, lateralOffset: 0, alongRunway: -3000 }, over), input: {}, touchdown: null, atmosphere: { scenario: SCENARIOS.clear } });
  const reason = (over, secs, phase = 'approach', opts = {}) => {
    const ap = new Autopilot(stub(over), opts); ap.phase = phase;
    let r = '', t = 0;
    for (; t < secs && !r; t += 0.1) r = ap.canGoAround ? ap.goAroundReason(0.1) : '';
    return { r, t };
  };
  check('a stable approach never goes around', reason({}, 20).r === '');
  const sink = reason({ vs: -1500 * 0.00508 }, 10);
  check('sinking at 1500 fpm below 1000 ft for 3 s: go around (a moment is not enough)', /sink rate/.test(sink.r) && sink.t > 2.9 && reason({ vs: -1500 * 0.00508 }, 2.5).r === '', `${sink.r} after ${sink.t.toFixed(1)} s`);
  check('a glideslope 1° off at 800 ft: go around', /glideslope/.test(reason({ gsDev: 1.0 }, 10).r));
  check('the localizer 2° off: go around', /localizer/.test(reason({ locDev: 2.0 }, 10).r));
  check('the gust-filtered speed 8 kt below Vref: go around', /below Vref/.test(reason({ ias: 134 }, 10).r));
  check('18° of bank at 200 ft: go around', /bank/.test(reason({ agl: 200 * FT, roll: 18 * Math.PI / 180 }, 5).r));
  check('14 m off the centreline at 80 ft: go around', /lined up/.test(reason({ agl: 80 * FT, lateralOffset: 14 }, 5).r));
  {
    const ap = new Autopilot(stub({ agl: 20 * FT, alongRunway: 400 })); ap.phase = 'flare';
    const seq = [20, 16, 12, 14, 18, 22, 26].map((ft) => { ap.ac.state.agl = ft * FT; return ap.goAroundReason(0.1); });
    check(`a balloon of more than ${GO_AROUND.balloonFt} ft in the flare: go around (not a smaller one)`, seq.slice(0, 5).every((x) => !x) && /balloon/.test(seq[6]), seq.map((x) => x || '·').join(' '));
  }
  check(`still airborne ${GO_AROUND.longM} m past the threshold: go around (long landing)`, /long landing/.test(reason({ agl: 4 * FT, alongRunway: 1100 }, 1, 'flare').r) && reason({ agl: 4 * FT, alongRunway: 800 }, 1, 'flare').r === '');
  {
    const ap = new Autopilot(stub({ vs: -2000 * 0.00508 })); ap.ac.touchdown = { t: 1 };
    let r = ''; for (let t = 0; t < 5; t += 0.1) r = r || ap.goAroundReason(0.1);
    check('never once the wheels have touched (the landing is committed)', r === '');
  }
  check('never for the flight director, the failure tests, or after two go-arounds (a crew would divert)',
    [{ goAround: false }, { noFlare: true }, { hardLanding: true }, { goAroundsFlown: 2 }].every((o) => reason({ vs: -2000 * 0.00508 }, 10, 'approach', o).r === '') && new FlightControls(stub({}), null).enableDirector() !== false);

  // a go-around forced at 200 ft, flown through the circuit to the next landing
  const R = rig({ scenarioId: 'clear', startId: 'short', seed: 3 });
  R.game.engageAutopilot();
  const ap = R.game.demoAp, st = R.game.sim.state, inp = R.game.sim.aircraft.input, frame = 1 / 30;
  let tGA = null, h0 = 0, low = 1e9, maxPitch = 0, gearUpVs = null, thr3 = null, level = [], legs = [], modes = new Set(), saidAt = 0;
  for (let t = 0; t < 2400 && R.game.state !== 'finished'; t += frame) {
    if (tGA === null && st.agl < 200 * FT) { ap.goAround('forced for the test'); tGA = st.time; h0 = st.agl; saidAt = R.said.length; }
    const gearWas = inp.gearDown;
    R.game.update(frame);
    if (Math.round(st.time * 30) % 10 === 0) snapNav(R.game);
    modes.add(ap.atMode);
    if (tGA !== null && ap.phase === 'goaround') { low = Math.min(low, st.agl); maxPitch = Math.max(maxPitch, st.pitch); if (thr3 === null && st.time - tGA > 3) thr3 = inp.throttle; }
    if (gearWas && !inp.gearDown && gearUpVs === null) gearUpVs = st.vs;
    if (ap.phase === 'missed' && legs[legs.length - 1] !== ap.leg) legs.push(ap.leg);
    if (ap.leg === 'downwind') level.push(st.alt / FT);
  }
  const ga = R.of('goaround')[0], fin = R.of('finish')[0];
  navGA = { tGA, path: R.game.path, game: R.game };
  check('TO/GA: the game announces it with the reason ("Go around, flaps fifteen" follows)', !!ga && ga.reason === 'forced for the test' && R.of('message').some((m) => /AUTOLAND GO-AROUND — forced/.test(m.text)));
  check('go-around thrust within 3 s, flaps 15, the nose towards 15° (at most 17°)', thr3 >= 0.85 && maxPitch < 17 * Math.PI / 180, `levers ${Math.round(thr3 * 100)} % after 3 s, pitch up to ${(maxPitch * 180 / Math.PI).toFixed(1)}°`);
  check('it stops the descent within 60 ft and climbs away', h0 - low < 60 * FT, `lost ${((h0 - low) / FT).toFixed(0)} ft`);
  check('gear up with a positive rate of climb', gearUpVs > 1, `climbing ${(gearUpVs / 0.00508).toFixed(0)} fpm`);
  check('the autothrottle mode shows GA', modes.has('GA'));
  check('the missed approach: climb, then a left-hand circuit — crosswind, downwind, base, intercept', legs.join(' ') === 'climb crosswind downwind base intercept', legs.join(' → '));
  const lv = level.slice(Math.floor(level.length / 3));
  check('downwind level at 3000 ft', lv.length && Math.max(...lv.map((a) => Math.abs(a - GO_AROUND.missedAltFt))) < 150, `${Math.round(Math.min(...lv))}–${Math.round(Math.max(...lv))} ft`);
  check('the missed approach message; no "too low" warning during the go-around and the circuit', R.of('message').some((m) => /MISSED APPROACH/.test(m.text)) && !R.said.slice(saidAt).some((x) => /Too low|Don't sink|Pull up/.test(x)));
  check('another approach from the localizer intercept, and a landing', !!fin && fin.result.success && ap.log.some((l) => /another approach/.test(l.msg)), fin ? `${fin.result.score} ${fin.result.grade}` : 'no result');
  check('the debrief grades that landing and counts the go-around', fin && fin.result.touchdown.t > tGA + 300 && fin.result.items.some((i) => i.label === 'Go-arounds' && i.value === '1'), fin ? `touchdown at ${fin.result.touchdown.t.toFixed(0)} s, go-around at ${tGA.toFixed(0)} s` : '');

  // the storm: approaches that go bad by themselves
  const storm = (startId, seed) => {
    const Q = rig({ scenarioId: 'storm', startId, seed }); Q.game.engageAutopilot();
    for (let t = 0; t < 2400 && Q.game.state !== 'finished'; t += frame) Q.game.update(frame);
    const f = Q.of('finish')[0], g = Q.game.events.filter((e) => e.type === 'goaround');
    return { f, g, gaT: g.length ? g[0].t : null };
  };
  // (a seed whose turbulence balloons the flare: a change to the flight model moves every gust,
  // so this is re-chosen with it; seed 85 balloons and then lands at about 200 fpm in both the
  // table-based model and the one before it, and their storm landings are alike over 200 seeds)
  const b = storm('standard', 85);
  check('storm: a balloon in the flare — it goes around, and lands from the next approach', b.g.length && /balloon/.test(b.g[0].text) && b.f && b.f.result.success && b.f.result.touchdown.sink < 3.05, b.f ? `${b.g.map((e) => e.text).join('; ')} → ${(b.f.result.touchdown.sink / 0.00508).toFixed(0)} fpm` : 'no result');
  const l = storm('short', 8);
  check('storm: floating past the touchdown zone — it goes around; the touch-and-go is not the landing graded', l.g.some((e) => /long landing/.test(e.text)) && l.g.some((e) => /touch-and-go/.test(e.text)) && l.f && l.f.result.success && l.f.result.touchdown.alongRunway < 1000 && l.f.result.touchdown.flapDeg === 30, l.f ? `graded touchdown ${l.f.result.touchdown.alongRunway.toFixed(0)} m past the threshold, flaps ${l.f.result.touchdown.flapDeg}` : 'no result');
  const n = storm('short', 11);
  check('storm: an approach that stays within the limits lands without a go-around', n.g.length === 0 && n.f && n.f.result.success);

  // a reposition during the go-around: the autoland starts the new approach and keeps count
  const P = rig({ scenarioId: 'clear', startId: 'short', seed: 3 });
  P.game.engageAutopilot();
  let repositioned = false;
  for (let t = 0; t < 900 && P.game.state !== 'finished'; t += frame) {
    const a = P.game.demoAp;
    if (a && a.phase === 'approach' && !a.goArounds && P.game.sim.state.agl < 300 * FT) a.goAround('forced for the test');
    if (!repositioned && a && a.phase === 'missed') { P.game.action('reposition'); repositioned = true; }
    P.game.update(frame);
  }
  const pf = P.of('finish')[0];
  check('repositioned on final during the go-around: the autoland flies the new approach and lands (one go-around counted)', repositioned && P.game.demoAp && P.game.demoAp.goArounds === 1 && pf && pf.result.success && P.game.ctx.goArounds === 1, pf ? `${pf.result.score} ${pf.result.grade}` : 'no result');
}

console.log('\n[R10] The navigation display, the FMA and the MCP through a go-around and the circuit');
{
  // the EFIS control panel
  const R = rig({ scenarioId: 'clear', startId: 'standard', seed: 3 });
  const e = R.game.efis, st = R.game.sim.state;
  check('a flight starts with the ND in MAP on the automatic range (20 nm at 10 nm out)', e.mode === 'MAP' && e.auto && autoRange(st, false) === 20);
  R.game.action('ndRange', 1);
  check('the range knob steps from the range shown (20 → 40), and from then on it is the pilot\'s', e.range === 40 && !e.auto && R.of('control').some((c) => c.name === 'ndRange' && c.value === 40));
  for (let i = 0; i < 4; i++) R.game.action('ndRange', 1);
  const top = e.range; R.game.action('ndRange', 'cycle');
  check('it stops at 160 nm; the controller\'s tap goes round to 5 nm', top === 160 && e.range === 5);
  R.game.action('ndRange', -1);
  check('and it stops at 5 nm', e.range === 5);
  const modes = []; for (let i = 0; i < 3; i++) { R.game.action('ndMode'); modes.push(e.mode); }
  check('the mode selector: MAP → APP → PLN → MAP', modes.join(' ') === 'APP PLN MAP' && R.game.events.some((x) => x.text === 'ND APP'));
  R.game.togglePause(); R.game.action('ndMode');
  check('the knobs do nothing while paused', e.mode === 'MAP'); R.game.togglePause();
  R.game.start({ mode: 'game', scenarioId: 'clear', startId: 'standard', seed: 3 });
  check('a new flight resets the panel', R.game.efis.mode === 'MAP' && R.game.efis.auto);
  check('without the autoland: the heading bug on the runway heading, no HDG SEL line, no circuit', (() => { const o = R.game.ndOpts(); return o.hdgBug === 270 && !o.hdgSel && !o.circuit; })());
  R.game.action('toga');
  check('the pilot\'s TO/GA: the ND shows the circuit (missed approach active, FI27 next)', (() => { const o = R.game.ndOpts(), m = ndModel(R.game.sim.state, R.game.efis, o); return o.circuit && m.missed.active && !m.route.active && m.active.name === 'FI27'; })());

  // R9's flight: an approach, a go-around at 200 ft, the missed approach and the circuit, the ILS again, a landing
  const L = navLog, tGA = navGA.tGA;
  const before = L.filter((s) => s.t < tGA - 1 && s.phase === 'approach'), gaPh = L.filter((s) => s.phase === 'goaround'), missed = L.filter((s) => s.phase === 'missed');
  const tRes = missed.length ? missed[missed.length - 1].t : 1e9;
  const after = L.filter((s) => s.t > tRes && s.phase === 'approach');
  const all = (arr, f) => arr.length > 0 && arr.every(f);
  const bad = (arr, f) => arr.filter((s) => !f(s));
  check('on the approach: LOC and G/S (or V/S before the capture), the route active, the bug on 270, no circuit',
    all(before, (s) => s.fma.roll === 'LOC' && ['G/S', 'V/S', 'ALT HOLD'].includes(s.fma.pitch) && s.routeActive && !s.missedActive && s.mcp.hdg === 270 && !s.opts.circuit && !s.hdgLine), `${before.length} samples`);
  check('TO/GA: the FMA reads TO/GA TO/GA; the MCP speed is the go-around speed; the missed approach is the active leg',
    all(gaPh, (s) => s.fma.roll === 'TO/GA' && s.fma.pitch === 'TO/GA' && s.mcp.spd >= 145 && s.mcp.spd <= 175 && s.opts.circuit && s.missedActive && !s.routeActive && s.fix === 'FI27'), `${gaPh.length} samples, speed ${gaPh.length ? gaPh[0].mcp.spd : '-'} kt`);
  const legs = [...new Set(missed.map((s) => s.leg))];
  check('the missed approach: every leg shows its heading on the MCP and the ND, with HDG SEL and its line',
    legs.join(' ') === 'climb crosswind downwind base intercept' && all(missed, (s) => s.fma.roll === 'HDG SEL' && s.mcp.hdg === MISSED.headings[s.leg] && s.opts.hdgBug === s.mcp.hdg && s.opts.hdgSel && s.hdgLine),
    legs.map((l) => `${l} ${MISSED.headings[l]}`).join(', '));
  const vmode = (s) => (Math.abs(s.alt - 3000) < 60 ? 'ALT HOLD' : Math.abs(s.alt - 3000) < 400 ? 'ALT ACQ' : 'V/S');
  check('...and 180 kt, 3000 ft on the MCP; V/S climbing, ALT ACQ levelling off, ALT HOLD at 3000 ft',
    all(missed, (s) => s.mcp.spd === MISSED.speedKts && s.mcp.alt === 3000 && s.fma.pitch === vmode(s)) && ['V/S', 'ALT ACQ', 'ALT HOLD'].every((v) => missed.some((s) => s.fma.pitch === v)));
  const settled = legs.map((l) => { const x = missed.filter((s) => s.leg === l); return x[x.length - 1]; });
  check('by the end of each leg the aircraft flies the heading: the bug at the top of the track-up map', settled.every((s) => Math.abs(s.bug) < 10), settled.map((s) => `${s.leg} ${s.bug.toFixed(0)}°`).join(', '));
  check('the range stays automatic: 20 nm in the circuit; the ND always shows the range the crew would pick', all(L, (s) => s.range === s.auto) && all([...gaPh, ...missed], (s) => s.range === 20));
  check('back on the localizer: LOC and the approach again, the route active, the bug on 270',
    all(after, (s) => s.fma.roll === 'LOC' && !s.opts.circuit && s.routeActive && !s.missedActive && s.mcp.hdg === 270 && !s.hdgLine), `${after.length} samples`);
  check('...with FI27 next while outside it, then the threshold', after.some((s) => s.fix === 'FI27') && after[after.length - 1].fix === 'RW27' && all(after.filter((s) => (s.x - 1500) / 1852 > 9.3), (s) => s.fix === 'FI27'));
  // the localizer antenna is 300 m past the far end (3300 m past the threshold); on the downwind 4 nm
  // abeam, its ±35° sector starts about 6 nm east of the threshold; the glideslope's ±8° is far off
  const climbOut = missed.filter((s) => 1500 - s.x > 3400 && Math.abs(s.z) < 0.3 * 1852), down = missed.filter((s) => s.leg === 'downwind' && s.x > 1500 + 7 * 1852);
  check('the ILS where it is received: none climbing out past the localizer antenna', climbOut.length && climbOut.every((s) => !s.loc), `${climbOut.length} samples`);
  check('...on the downwind (4 nm abeam, 7 nm out and more): the localizer\'s wide sector but no glideslope', down.length && down.every((s) => s.loc && !s.gs), `${down.length} samples, ${(Math.min(...down.map((s) => s.z)) / 1852).toFixed(1)}–${(Math.max(...down.map((s) => s.z)) / 1852).toFixed(1)} nm abeam`);
  check('the circuit is flown where the chart draws it: the downwind 4 nm abeam, the localizer joined 2 nm outside FI27',
    down.every((s) => Math.abs(s.z / 1852 - MISSED.downwindNm) < 0.4) && after.length && (after[0].x - 1500) / 1852 > 10 && (after[0].x - 1500) / 1852 < 12.5, `joined ${after.length ? ((after[0].x - 1500) / 1852).toFixed(1) : '-'} nm out`);
  check('...on the ILS again: both', after.filter((s) => s.agl > 300 && (s.x - 1500) / 1852 < 9).every((s) => s.loc && s.gs));
  // the recorded path and the debrief map
  const P = navGA.path, kinds = P.samples.map((s) => s.kind).filter((k, i, a) => i === 0 || k !== a[i - 1]);
  check('the recorded path: the approach, the go-around and circuit, the approach again, the ground roll', kinds.join(' ') === 'approach goaround approach ground', kinds.join(' → '));
  check('its marks: the go-around (with the reason), the touchdown, the stop', P.marks.map((m) => m.type).join(' ') === 'goaround touchdown stop' && /forced for the test/.test(P.marks[0].text));
  const d = debriefModel(P);
  check('the debrief map counts one go-around and one touchdown; its profile reaches the circuit\'s intercept', d.goArounds === 1 && d.touchdowns === 1 && d.profile.farNm >= 10, `profile to ${d.profile.farNm} nm, ${P.samples.length} samples`);
  const tdm = d.runway.marks.find((m) => m.type === 'touchdown');
  check('the runway strip puts the touchdown where the grading measured it', tdm && Math.abs(tdm.alongM - navGA.game.result.touchdown.alongRunway) < 40, tdm ? `${tdm.alongM.toFixed(0)} m vs ${navGA.game.result.touchdown.alongRunway.toFixed(0)} m` : '');

  // every scenario (the storm's approach goes around), and the full approach from 26 nm, which starts
  // outside the localizer's coverage: what the displays show must agree with the receiver and the
  // route at every moment
  const frame = 1 / 30;
  const sweep = (scenarioId, startId, seed) => {
    const Q = rig({ scenarioId, startId, seed }); Q.game.engageAutopilot();
    const g = Q.game, st = g.sim.state, bad = [], seen = { roll: [], pitch: [], range: [], fix: [] };
    const note = (k, v) => { if (seen[k][seen[k].length - 1] !== v) seen[k].push(v); };
    let n = 0;
    for (let t = 0; t < 2400 && g.state !== 'finished'; t += frame) {
      g.update(frame);
      const ap = g.demoAp;
      if (!ap || ++n % 10 || st.onGround) continue;
      const o = g.ndOpts(), map = ndModel(st, g.efis, o), app = ndModel(st, { mode: 'APP', range: 20, auto: true }, o), f = ap.fma, ils = st.ils;
      const fail = (why) => { if (bad.length < 5) bad.push(`${st.time.toFixed(0)} s ${ap.phase}: ${why}`); };
      if (map.range !== autoRange(st, o.circuit)) fail(`range ${map.range}`);
      if ((app.loc !== null) !== ils.locValid || (app.glide !== null) !== ils.gsValid) fail('APP pointers without the signal (or missing with it)');
      if (f.roll === 'LOC' && !ils.locValid) fail('LOC without the localizer');
      if (f.roll === 'LNAV' && ils.locValid) fail('LNAV with the localizer');
      if (f.pitch === 'G/S' && !ils.gsValid) fail('G/S without the glideslope');
      if (o.circuit) {
        if (!map.missed.active || map.route.active || map.active.name !== 'FI27') fail('circuit: not on the missed approach');
        if (ap.phase === 'missed' && (o.hdgBug !== ap.mcp.hdg || !o.hdgSel)) fail('circuit: heading bug');
      } else {
        if (!map.route.active || map.missed.active || o.hdgBug !== 270 || o.hdgSel) fail('approach: route or bug');
        if (map.active.name !== activeFix(st, false).name) fail(`next fix ${map.active.name}`);
      }
      const last = g.path.samples[g.path.samples.length - 1];
      if (last && last.kind === 'goaround' && !o.circuit && g.path.wait > g.path.period * 0.9) fail('path: go-around colour outside the circuit');
      if (ap.phase === 'approach') { note('roll', f.roll); note('pitch', f.pitch); note('range', map.range); note('fix', map.active.name); }
    }
    return { bad, seen, fin: Q.of('finish')[0], gas: Q.game.ctx.goArounds };
  };
  // repositioned on final from the circuit: the ND is back on the route, and the path starts a new line
  {
    const Q = rig({ scenarioId: 'clear', startId: 'short', seed: 3 }); Q.game.engageAutopilot();
    const g = Q.game;
    for (let t = 0; t < 600 && !(g.demoAp && g.demoAp.phase === 'missed' && g.demoAp.leg === 'crosswind'); t += frame) {
      if (g.demoAp && g.demoAp.phase === 'approach' && !g.demoAp.goArounds && g.sim.state.agl < 200 * FT) g.demoAp.goAround('forced for the test');
      g.update(frame);
    }
    const before = g.ndOpts().circuit;
    g.action('reposition'); for (let t = 0; t < 2; t += frame) g.update(frame);
    const o = g.ndOpts(), m = ndModel(g.sim.state, g.efis, o), segs = new Set(g.path.samples.map((s) => s.seg));
    check('repositioned from the circuit: the ND back on the route (the next fix ahead, the bug on 270), the path on a new line',
      before && !o.circuit && m.route.active && !m.missed.active && o.hdgBug === 270 && m.active.name === activeFix(g.sim.state, false).name && segs.size === 2,
      `next ${m.active.name}, ${segs.size} path segments`);
  }
  const full = sweep('clear', 'full', 3);
  check('full approach from 26 nm: LNAV until the localizer is received, then LOC; VNAV PTH until the glideslope is, then G/S',
    full.bad.length === 0 && full.seen.roll.join(' ') === 'LNAV LOC' && full.seen.pitch.join(' ').endsWith('VNAV PTH G/S'), `${full.seen.roll.join(' → ')}; ${full.seen.pitch.join(' → ')}${full.bad.length ? '; ' + full.bad.join('; ') : ''}`);
  check('...the range 40 → 20 → 10 nm and the next fix WESTY → FI27 → RW27 as it comes in, and a landing',
    full.seen.range.join(' ') === '40 20 10' && full.seen.fix.join(' ') === 'WESTY FI27 RW27' && full.fin && full.fin.result.success, `${full.seen.range.join(' → ')} nm; ${full.seen.fix.join(' → ')}`);
  for (const [sc, seed] of [['tailwind', 3], ['crosswind', 3], ['storm', 21]]) {
    const r = sweep(sc, 'standard', seed);
    check(`${sc}: the ND, the FMA and the MCP agree with the receiver and the route all the way${r.gas ? ' (through its go-around and circuit)' : ''}, and it lands`,
      r.bad.length === 0 && r.fin && r.fin.result.success && (sc !== 'storm' || r.gas >= 1), r.bad.join('; ') || `${r.gas} go-around${r.gas === 1 ? '' : 's'}, ${r.fin ? r.fin.result.score : '-'} points`);
  }
}

console.log('\n[R11] The player\'s autothrottle on a manual landing');
{
  // a manual landing: the pilot flies pitch, roll and rudder (the flight director's law, on its copy
  // of the controls) and brakes after touchdown; the thrust levers are the autothrottle's
  const manual = (scenarioId, seed = 3) => {
    const R = rig({ scenarioId, seed }), g = R.game, inp = g.sim.aircraft.input, st = g.sim.state;
    g.controls.enableDirector();
    const sh = g.controls.shadow;
    R.player.update = function (dt, input) { this.updates++; input.pitch = sh.pitch; input.roll = sh.roll; input.yaw = sh.yaw; if (st.onGround) input.brake = sh.brake; };
    g.action('autothrottle');
    const at = g.controls.autothrottle, engaged = { mode: at.mode, msg: R.of('message').map((m) => m.text).join(' | ') };
    const modes = [], L = [];
    let tdT = null, offT = null, thrTd = null, retardThr = null, retardAgl = null;
    for (let t = 0; t < 300 && g.state !== 'finished'; t += 1 / 30) {
      g.update(1 / 30);
      const m = at.mode; if (modes[modes.length - 1] !== m) { modes.push(m); if (m === 'RETARD') { retardThr = inp.throttle; retardAgl = st.agl / FT; } }
      if (!st.onGround && st.agl < 1000 * FT && st.agl > 100 * FT) L.push(st.ias);
      if (tdT === null && g.sim.aircraft.touchdown) { tdT = g.time; thrTd = inp.throttle; }
      if (tdT !== null && offT === null && !at.engaged) offT = g.time;
    }
    const mean = L.reduce((a, b) => a + b, 0) / L.length;
    return { R, g, engaged, modes, mean, lo: Math.min(...L), hi: Math.max(...L), vref: g.sim.aircraft.input.flapIndex >= 5 ? 138 : 142, tdT, offT, thrTd, retardThr, retardAgl, log: g.events.filter((e) => /A\/T/.test(e.text)).map((e) => e.text) };
  };
  const C = manual('clear');
  check('engaged in flight: MCP SPD at Vref + 5, announced', C.engaged.mode === 'MCP SPD' && C.engaged.msg.includes(`A/T ENGAGED — MCP SPD ${C.vref + 5} kts`), C.engaged.msg);
  check('MCP SPD holds Vref + 5 down the glideslope (1000–100 ft)', Math.abs(C.mean - (C.vref + 5)) < 2 && C.lo > C.vref + 1 && C.hi < C.vref + 10, `mean ${C.mean.toFixed(1)}, ${C.lo.toFixed(0)}–${C.hi.toFixed(0)} kts`);
  check('RETARD from 27 ft, the levers at idle by touchdown, then off 2 s after it', C.modes.join(' → ') === 'MCP SPD → RETARD → ' && C.retardAgl < 27.5 && C.retardThr > 0.2 && C.thrTd < 0.05 && C.offT - C.tdT >= 1.9 && C.offT - C.tdT < 3,
    `${C.modes.join(' → ')}OFF; RETARD at ${C.retardAgl.toFixed(0)} ft from ${(C.retardThr * 100).toFixed(0)} %, ${(C.thrTd * 100).toFixed(0)} % at touchdown, off ${(C.offT - C.tdT).toFixed(1)} s later`);
  const spd = C.g.result.items.find((i) => i.label === 'Airspeed at touchdown');
  check('a good landing; the debrief judges the speed against Vref (no gust additive on the autothrottle)', C.g.result.success && spd.points === 15 && /autothrottle/.test(spd.note), `${C.g.result.score} points, ${spd.value}: ${spd.note}`);
  check('the log: engaged, then disengaged after touchdown', C.log.join(', ') === 'A/T engaged, A/T disengaged after touchdown', C.log.join(', '));
  // the storm (gusts +14 kt) at Vref + 5, as Boeing has it with the autothrottle: its gust protection
  // (thrust added twice as fast as it is taken off) keeps the average speed at the command speed.
  // The test pilot's flare is tuned for the autoland's Vref + 20, so one landing in six may be hard.
  const storms = [1, 2, 3, 4, 5, 6].map((seed) => manual('storm', seed));
  const sMean = storms.reduce((a, x) => a + x.mean, 0) / storms.length, sLo = Math.min(...storms.map((x) => x.lo)), landed = storms.filter((x) => x.g.result.success).length;
  check('in the storm: the average speed held at Vref + 5 (gust protection), never below Vref − 12, and the landings made', Math.abs(sMean - 147) < 1.5 && sLo > 142 - 12 && landed >= 5, `mean ${sMean.toFixed(1)}, lowest ${sLo.toFixed(0)} kts; ${landed} of 6 landed (${storms.map((x) => x.g.result.score).join(', ')} points)`);

  // a balloon in RETARD: the pilot pulls up for 2 s as RETARD begins. Back above 37 ft it returns
  // to MCP SPD and adds thrust as the speed decays (it used to hold idle all the way up and down:
  // 62 ft, 21 kts lost and a 1,235 fpm touchdown); below 27 ft RETARD comes again
  {
    const B = rig(), bg = B.game, bin = bg.sim.aircraft.input, bst = bg.sim.state, bat = bg.controls.autothrottle;
    bg.controls.enableDirector();
    const sh = bg.controls.shadow;
    let pullT = null;
    B.player.update = function (dt, input) { this.updates++; input.pitch = pullT !== null && bg.time - pullT < 2 ? 0.7 : sh.pitch; input.roll = sh.roll; input.yaw = sh.yaw; };
    bg.action('autothrottle');
    const seq = [];
    let peak = 0, thrBack = null, thrLow = null;
    for (let t = 0; t < 300 && !bst.onGround; t += 1 / 30) {
      bg.update(1 / 30);
      if (seq[seq.length - 1] !== bat.mode) seq.push(bat.mode);
      if (bat.mode === 'RETARD' && pullT === null) pullT = bg.time;
      if (pullT !== null) peak = Math.max(peak, bst.agl / FT);
      if (seq.length === 3 && thrBack === null) thrBack = bin.throttle;
      if (seq.length === 3) thrLow = bin.throttle;
    }
    check('a balloon in RETARD back above 37 ft: MCP SPD again, adding thrust; RETARD again below 27 ft', seq.join(' → ') === 'MCP SPD → RETARD → MCP SPD → RETARD' && peak > 37 && thrLow > thrBack + 0.2,
      `${seq.join(' → ')}; balloon to ${peak.toFixed(0)} ft, levers ${(thrBack * 100).toFixed(0)} → ${(thrLow * 100).toFixed(0)} % before RETARD again`);
  }

  // disconnecting it
  const R = rig(), g = R.game, inp = g.sim.aircraft.input, at = g.controls.autothrottle;
  g.action('autothrottle'); R.fly(1);
  R.player.update = function (dt, input) { this.updates++; input.throttle = Math.min(1, input.throttle + 0.05); };
  R.fly(0.2);
  check('moving the thrust levers by hand disconnects it, announced', !at.engaged && R.of('message').some((m) => m.text === 'A/T DISCONNECT') && g.events.some((e) => e.text === 'A/T disconnected: thrust levers moved'));
  R.player.update = function () { this.updates++; };
  g.action('autothrottle'); R.fly(0.5);
  const msgs = R.of('message').length;
  R.player.update = function (dt, input) { this.updates++; input.reverse = true; };
  R.fly(0.2);
  check('reverse selected (after touchdown): it disengages without a warning, logged', !at.engaged && !R.of('message').slice(msgs).some((m) => m.text === 'A/T DISCONNECT') && g.events.some((e) => e.text === 'A/T disengaged: reverse selected'));
  R.player.update = function (dt, input) { this.updates++; input.reverse = false; };
  R.fly(0.2);
  R.player.update = function () { this.updates++; };
  g.action('autothrottle'); g.action('toga'); R.fly(2);
  check('TO/GA: GA mode, holding the go-around thrust', at.engaged && at.mode === 'GA' && inp.throttle === 1);
  R.fly(3); g.action('reposition'); R.fly(1);
  check('a reposition: MCP SPD again from the new start', at.engaged && at.mode === 'MCP SPD' && inp.throttle < 0.9, `${at.mode}, levers ${(inp.throttle * 100).toFixed(0)} %`);
  g.action('autothrottle');
  check('the switch again: off', !at.engaged && at.mode === '' && R.of('message').filter((m) => m.text === 'A/T DISCONNECT').length === 2);
  g.action('autothrottle'); g.controls.engageAutopilot({});
  check('the autoland flies its own autothrottle: the player\'s goes off', !at.engaged);
  const Gr = rig(); Gr.game.sim.aircraft.place({ x: 0, y: 0, z: 0, headingDeg: 270, iasKts: 0, flapIndex: 4, gearDown: true }); Gr.fly(0.5);
  Gr.game.action('autothrottle');
  check('on the ground it does not engage, and says so', !Gr.game.controls.autothrottle.engaged && Gr.of('message').some((m) => /engages in flight only/.test(m.text)));
}

console.log('\n[R7] Every phrase the game speaks has a recording');
{
  // the phrases in the code: the strings on the lines that speak (say, announce, the height callouts)
  const src = ['gpws.js', 'presentation.js'].map((f) => fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8')).join('\n');
  const spoken = new Set();
  for (const line of src.split('\n').filter((l) => /\b(say|announce)\(|const text =/.test(l))) for (const m of line.matchAll(/'([A-Z][a-z][^']*)'/g)) spoken.add(m[1]);
  const dir = new URL('../audio/voice/', import.meta.url);
  const { phrases } = JSON.parse(fs.readFileSync(new URL('phrases.json', dir), 'utf8'));
  const missing = [...spoken].filter((t) => !phrases.includes(t)), unused = phrases.filter((t) => !spoken.has(t));
  check('the phrase list is exactly what the GPWS and the game say', spoken.size >= 20 && !missing.length && !unused.length, missing.length || unused.length ? `missing: ${missing.join(', ') || '-'}; never said: ${unused.join(', ') || '-'}` : `${phrases.length} phrases`);
  const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const bad = phrases.filter((t) => { try { const b = fs.readFileSync(new URL(slug(t) + '.mp3', dir)); return b.length < 1500 || !(b[0] === 0xff && (b[1] & 0xe0) === 0xe0 || b.toString('latin1', 0, 3) === 'ID3'); } catch (e) { return true; } });
  check('each phrase has its MP3 file', !bad.length, bad.length ? 'bad or missing: ' + bad.join(', ') : `${phrases.length} files`);
}

console.log('\n[R8] Departure: from the gate, pushback, engine start, taxi, take-off');
{
  const R = rig({ startId: 'gate' }), g = R.game, ac = g.sim.aircraft, st = () => g.sim.state;
  const KT = 0.514444;
  const prompts = () => R.of('message').map((m) => m.text).filter(Boolean);
  check('the flight starts on stand 4: on the ground, engines off, parking brake set, no lessons or demo',
    g.state === 'flying' && st().onGround && st().n1[0] === 0 && !st().engineRunning[0] && st().parkingBrake && Math.abs(st().x - 160) < 1 && Math.abs(st().z - 380) < 1 && /GATE 4/.test(prompts()[0]),
    prompts()[0]);
  R.fly(20);
  check('nothing moves until the pushback is asked for', st().groundSpeed < 0.05 && Math.hypot(st().x - 160, st().z - 380) < 0.5);
  g.action('departure');
  check('the pushback starts: parking brake released, the tug has the aircraft', !st().parkingBrake || ac.tow !== null, g.ctx.departure.phase);
  R.fly(15);
  const backing = st().z < 378 && Math.abs(st().x - 160) < 1 && st().towed;
  check('the tug pushes straight back off the stand at walking pace', backing && Math.abs(st().groundSpeed - 1.5) < 0.2, `${(380 - st().z).toFixed(1)} m back, ${st().groundSpeed.toFixed(2)} m/s`);
  g.action('departure');
  check('the engines are started during the push: no. 2 first', ac.engines[1].starting && !ac.engines[0].starting && /ENGINE 2 STARTING/.test(prompts().at(-1)), prompts().at(-1));
  let worstRoll = 0, worstPitch = 0;
  for (let t = 0; t < 130 && g.ctx.departure.phase !== 'ready'; t += 0.1) { g.update(0.1); worstRoll = Math.max(worstRoll, Math.abs(st().roll)); worstPitch = Math.max(worstPitch, Math.abs(st().pitch)); }
  const hdg = st().heading / DEG;
  check('the push ends on the taxi lane with the nose to the east, parking brake set, the aircraft undisturbed',
    g.ctx.departure.phase === 'ready' && Math.abs(hdg - 90) < 1.5 && st().parkingBrake && !st().towed && st().groundSpeed < 0.05 && worstRoll < 1 * DEG && worstPitch < 1.5 * DEG && st().surface === 'taxiway' && !ac.damage.notes.length,
    `heading ${hdg.toFixed(1)}°, at ${st().x.toFixed(0)}, ${st().z.toFixed(0)}, roll ≤ ${(worstRoll / DEG).toFixed(2)}°`);
  check('both engines run at idle, no. 1 started after no. 2', st().engineRunning.every(Boolean) && st().n1.every((n) => Math.abs(n - 0.21) < 0.01) && g.events.filter((e) => /engine . start/.test(e.text)).map((e) => e.text).join() === 'engine 2 start,engine 1 start');
  R.fly(10);
  check('the parking brake holds against idle thrust', st().groundSpeed < 0.05);
  g.action('departure');
  check('the last step releases the parking brake and gives the taxi route', !st().parkingBrake && g.ctx.departure.phase === 'taxi' && /TAXI TO RUNWAY 27/.test(prompts().at(-1)));
  R.fly(40);
  check('idle thrust alone gets the aircraft rolling', st().groundSpeed > 2 * KT && st().groundSpeed < 12 * KT, `${(st().groundSpeed / KT).toFixed(1)} kt after 40 s`);
  // a left turn with the rudder control at taxi speed: the tiller's angles, not the pedals' 7°
  const h0 = st().heading; let steer = 0; ac.input.yaw = -1;
  for (let t = 0; t < 10; t += 0.1) { g.update(0.1); steer = Math.max(steer, Math.abs(st().noseSteer)); }
  ac.input.yaw = 0;
  let turned = (h0 - st().heading) / DEG; if (turned < 0) turned += 360;
  check('the rudder control steers the nosewheel as a tiller at taxi speed', steer > 30 * DEG && turned > 45 && !st().skidding, `${(steer / DEG).toFixed(0)}° of nosewheel, ${turned.toFixed(0)}° of turn in 10 s`);
  g.action('parkingBrake'); R.fly(8);
  check('the parking brake control sets and releases the brake on the ground', st().parkingBrake && st().groundSpeed < 0.1);
  g.action('parkingBrake');
  // the step control while taxiing: nothing while rolling, the parking brake once stopped
  const steps = []; g.on('departure', (e) => steps.push(e.step));
  R.fly(12); const rolling = steps.at(-1) ?? ''; g.action('departure'); const stillOff = !st().parkingBrake;
  ac.input.brake = 1; R.fly(6); ac.input.brake = 0; R.fly(0.3);
  const offered = steps.at(-1); g.action('departure'); R.fly(1); const set = st().parkingBrake, release = steps.at(-1);
  g.action('departure'); R.fly(0.5);
  check('while taxiing the step control offers the parking brake once the aircraft has stopped (the phone has no other control for it)',
    rolling === '' && stillOff && offered === 'SET PARKING BRAKE' && set && release === 'RELEASE PARKING BRAKE' && !st().parkingBrake, `${rolling || '-'} → ${offered} → ${release}`);
  check('each engine start is announced to the presentation (its starter sound)', R.got.filter((e) => e.type === 'engineStart').length === 2);
  // the whole taxi: a pilot following the drawn route from where the pushback ended to the runway
  {
    const { taxiRoute, routeProgress, TAXI } = await import('../js/taxi-route.js');
    const T = rig({ startId: 'gate' }), tg = T.game, tac = tg.sim.aircraft, ts = () => tg.sim.state, route = taxiRoute();
    tg.action('departure'); T.fly(5); tg.action('departure');
    for (let t = 0; t < 140 && tg.ctx.departure.phase !== 'ready'; t += 0.1) tg.update(0.1);
    const startOff = routeProgress(route, ts().x, ts().z).off;
    tg.action('departure');
    const wrap = (a) => { a %= 2 * Math.PI; return a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a; };
    let i = 0, off = 0, grass = 0, skid = 0, t = 0, fast = 0;
    for (; t < 600; t += 0.1) {
      const st = ts(), pr = routeProgress(route, st.x, st.z, i); i = pr.i; if (pr.left < 3) break;
      const look = Math.max(12, st.groundSpeed * 3.5); let j = i; while (j < route.length - 1 && route[j].s - route[i].s < look) j++;
      tac.input.yaw = Math.max(-1, Math.min(1, wrap(Math.atan2(route[j].x - st.x, -(route[j].z - st.z)) - st.heading) * 2.2));
      let turn = false; for (let k = i; k < route.length && route[k].s - route[i].s < 60; k++) if (route[k].turn) turn = true;
      const want = (turn ? TAXI.turnKt : TAXI.straightKt) * (pr.left < 40 ? 0.4 : 1), kt = st.groundSpeed / KT;
      tac.input.throttle = kt < want - 1 ? 0.22 : 0; tac.input.brake = kt > want + 1.5 ? 0.35 : 0;
      tg.update(0.1); off = Math.max(off, pr.off); if (st.surface === 'grass') grass++; if (st.skidding) skid++; fast = Math.max(fast, kt);
    }
    const msgs = T.of('message').map((m) => m.text);
    check('the route starts where the pushback leaves the aircraft', startOff < 3, `${startOff.toFixed(1)} m from it`);
    check('driven from the pushback to the runway: on the pavement all the way, no skidding, within 8 m of the line, lined up on 27',
      t < 420 && grass === 0 && skid === 0 && off < 8 && ts().surface === 'runway' && Math.abs(ts().heading / DEG - 270) < 4 && Math.abs(ts().z) < 3 && !tac.damage.notes.length,
      `${t.toFixed(0)} s, at most ${off.toFixed(1)} m off the line and ${fast.toFixed(0)} kt, heading ${(ts().heading / DEG).toFixed(1)}°`);
    check('the clearance comes at the holding point, and the take-off is briefed on the runway (flaps and trim still to set)',
      msgs.some((m) => /CLEARED TO LINE UP/.test(m)) && /BEFORE TAKE-OFF/.test(msgs.filter((m) => /TAKE-OFF|V1/.test(m)).at(-1) || ''), msgs.filter(Boolean).slice(-2).join(' | '));
  }
  // the take-off itself, from the runway: the stage's physics, lined up by placing the aircraft
  ac.place({ x: 1440, y: 3.35, z: 0, headingDeg: 270, iasKts: 0, flapIndex: 2, gearDown: true, throttle: 0, onGround: true });
  ac.input.throttle = 1; let lift = null;
  for (let t = 0; t < 70 && !lift; t += 0.05) {
    if (st().ias > 145) ac.input.pitch = Math.max(-1, Math.min(0.7, (12 * DEG - st().pitch) * 4 - st().q * 2));
    g.update(0.05); if (g.ctx.departure.phase === 'airborne') lift = { x: st().x, ias: st().ias };
  }
  check('a take-off from the runway is recognised: airborne within 1,600 m, the gear prompt, no go-around or landing counted',
    lift && 1440 - lift.x < 1600 && /POSITIVE RATE/.test(prompts().at(-1)) && g.ctx.goArounds === 0 && !ac.touchdown && g.state === 'flying' && !ac.damage.notes.length,
    lift ? `airborne ${(1440 - lift.x).toFixed(0)} m down the runway at ${lift.ias.toFixed(0)} kt` : 'never airborne');
  const R2 = rig({ startId: 'gate', mode: 'training', skipSchool: true });
  const Sc = rig({ startId: 'gate', mode: 'training' });
  const schooled = Sc.game.state === 'school' && Sc.of('school').length === 1; Sc.game.schoolDone(false);
  check('Flight School opens before a departure in training mode, and the gate\'s first step is offered when it closes; a demo from the gate is flown by the departure\'s pilot, not the autoland',
    schooled && Sc.game.state === 'flying' && /GATE 4/.test(Sc.of('message').map((m) => m.text).filter(Boolean).at(-1)) && R2.game.state === 'flying' && !!rig({ startId: 'gate', demo: true }).game.departureDemo && !rig({ startId: 'short', demo: true }).game.departureDemo);
  {
    // the instructor through a training take-off: taxi speed, rotate, gear, the clean-up
    const I = rig({ startId: 'runway', mode: 'training', skipSchool: true }), ig = I.game, iac = ig.sim.aircraft, heard = new Set();
    ig.on('instructor', (e) => { for (const h of (e.html || '').split('<br>')) if (h) heard.add(h.replace(/<[^>]+>/g, '').slice(0, 90)); });
    ig.action('departure'); iac.input.throttle = 1;
    for (let t = 0; t < 160 && ig.state !== 'finished'; t += 1 / 30) {
      const st = ig.sim.state, inp = iac.input;
      if (st.onGround) inp.yaw = Math.max(-1, Math.min(1, -st.lateralOffset * 0.05 - (st.heading - 270 * DEG) * 8 - st.r * 3)); else inp.yaw = 0;
      if (st.ias > 150) inp.pitch = Math.max(-1, Math.min(1, ((st.agl > 30 ? 13 : 12) * DEG - st.pitch) * 6 - st.q * 2.5 + 0.1));   // late, and then nothing else: no gear, no clean-up
      ig.update(1 / 30);
    }
    const h = [...heard].join(' | ');
    check('the instructor on a careless take-off: rotate, gear up, flaps up, climb thrust', /Rotate/.test(h) && /gear up/.test(h) && /flaps up/.test(h) && /climb thrust/.test(h), h);
  }
  R2.game.action('departure'); R2.fly(10); R2.game.action('reposition');
  check('repositioning returns to the stand, parked', R2.game.ctx.departure.phase === 'gate' && R2.game.sim.state.parkingBrake && Math.abs(R2.game.sim.state.z - 380) < 1 && !R2.game.sim.state.towed);
}

console.log('\n[R9b] Take-off from the runway: speeds, calls, the configuration warning and the grading');
{
  const { takeoffSpeeds, takeoffTrim, stallSpeed, TAKEOFF } = await import('../js/takeoff.js');
  // a pilot: full thrust, hold the centreline with the rudder, rotate at `at` kt at `rate`°/s to `to`°, gear up `gearS` after lift-off
  // then from 1000 ft: accelerate towards 220 kt, the flaps up as the speed allows, climb thrust at 1500 ft (unless `cleanUp` is false)
  const fly = (R, { at = null, rate = 2.5, to = 15, gearS = 2, thrust = null, until = 220, rejectAt = null, cleanUp = true, brake = true, engineOut = false, rejectOnFailure = false } = {}) => {
    const g = R.game, ac = g.sim.aircraft, V = g.takeoff.speeds; let tgt = 0, off = null;
    if (g.ctx.departure.phase === 'lineup') g.action('departure');
    for (let t = 0; t < until && g.state !== 'finished'; t += 1 / 60) {
      const st = g.sim.state, inp = ac.input;
      const aglFt = st.agl / FT, lever = thrust ?? g.takeoff.lever;
      if (rejectOnFailure && rejectAt === null && st.engineFailed.some(Boolean)) rejectAt = 0;
      inp.throttle = rejectAt !== null && (st.ias >= rejectAt || inp.throttle === 0 && st.ias > 5) ? 0 : cleanUp && aglFt >= 1500 ? Math.min(lever, 0.9) : lever;
      if (rejectAt !== null && inp.throttle === 0) { inp.brake = brake ? 1 : 0; inp.speedbrake = 1; }
      // the rudder holds the heading (firmly: an engine may fail), then the wings level
      // (a pilot who knows which engine failed leads with the rudder towards the live one)
      const lead = st.engineFailed[0] ? 0.6 : st.engineFailed[1] ? -0.6 : 0;
      if (st.onGround) inp.yaw = Math.max(-1, Math.min(1, lead - st.lateralOffset * 0.05 - (st.heading - 270 * DEG) * 8 - st.r * 3));
      else if (st.engineFailed.some(Boolean)) { inp.yaw = Math.max(-1, Math.min(1, lead - (st.heading - 270 * DEG) * 6 - st.r * 3)); inp.roll = Math.max(-1, Math.min(1, -st.roll * 3 - st.p)); }
      else { inp.yaw = 0; inp.roll = Math.max(-1, Math.min(1, -st.roll * 2 - st.lateralOffset * 0.002)); }
      if (rejectAt === null && st.ias >= (at ?? V.vr)) {
        const out = engineOut && st.engineFailed.some(Boolean);   // on one engine: a slower rotation that keeps the tail clear, then V2 + 10
        tgt = Math.min(out && st.onGround ? 9.5 : out ? 12.5 : to, tgt + (out ? 2 : rate) / 60);
        // in the climb: pitch for V2 + 17
        const target = out ? V.v2 + 10 : cleanUp && aglFt >= 1000 ? 220 : V.v2 + 17;
        const want = !st.onGround && st.agl > (out ? 15 : 30) ? Math.max(out ? 4 : 6, Math.min(out ? 16 : 20, (out ? 12 : to) + (st.ias - target) * (out ? 0.6 : 0.5))) : tgt;
        inp.pitch = Math.max(-1, Math.min(1, (want * DEG - st.pitch) * 6 - st.q * 2.5 + 0.1));
      }
      if (!st.onGround && off === null) off = t;
      if (off !== null && t - off > gearS && inp.gearDown) g.action('gear');
      if (cleanUp && aglFt >= 1000 && inp.flapIndex > 0 && st.ias > 1.3 * stallSpeed(inp.flapIndex - 1, ac.mass) + 3 && Math.abs(st.flapDeg - AIRCRAFT.flapDetents[inp.flapIndex]) < 0.5) g.action('flapsUp');
      g.update(1 / 60);
    }
    return g.result;
  };
  const V = takeoffSpeeds(2), referenceLight = 170;
  check('take-off speeds from the flight model: flaps 5 at 62 t, V1 < VR < V2, less flap is faster', V.v1 === 140 && V.vr === 143 && V.v2 === 153 && takeoffSpeeds(1).v2 > V.v2 && takeoffSpeeds(3).v2 < V.v2 && takeoffSpeeds(2, true).v1 === 135,
    `${V.v1} / ${V.vr} / ${V.v2} kt; flaps 1 V2 ${takeoffSpeeds(1).v2}, flaps 15 V2 ${takeoffSpeeds(3).v2}`);

  const R = rig({ startId: 'runway' }), g = R.game, st0 = g.sim.state;
  const msgs = () => R.of('message').map((m) => m.text).filter(Boolean);
  check('the take-off start: lined up on runway 27, engines at idle, flaps 5, the trim set, held on the parking brake',
    st0.onGround && st0.surface === 'runway' && Math.abs(st0.heading / DEG - 270) < 0.1 && st0.flapIndex === 2 && st0.parkingBrake && g.sim.aircraft.input.trim === takeoffTrim(g.sim.aircraft, 2) && /CLEARED FOR TAKE-OFF/.test(msgs()[0]),
    `trim ${g.sim.aircraft.input.trim}`);
  const info = g.takeoffInfo();
  check('the displays get the speeds and the trim', info && info.v1 === 140 && info.vr === 143 && info.v2 === 153 && info.trim === 4);
  const calls = []; g.on('takeoffCall', (c) => calls.push(`${c.call}@${g.sim.state.ias.toFixed(0)}`));
  const res = fly(R);
  check('the parking brake released: the speeds are briefed', msgs().some((m) => /V1 140 · VR 143 · V2 153/.test(m)));
  check('the calls come in order at their speeds: 80 knots, V1, rotate, then positive rate', calls.map((c) => c.split('@')[0]).join() === 'eighty,v1,rotate,positive' && Math.abs(+calls[0].split('@')[1] - 80) <= 1 && Math.abs(+calls[1].split('@')[1] - 140) <= 1 && Math.abs(+calls[2].split('@')[1] - 143) <= 1, calls.join(' '));
  const T = res && res.takeoff;
  check('the flight ends 3000 ft above the runway with a take-off debrief', g.state === 'finished' && res.outcome === 'takeoff' && res.success && g.sim.state.agl / FT >= 3000 && g.sim.state.agl / FT < 3080, `${res.outcome}, ${(g.sim.state.agl / FT).toFixed(0)} ft`);
  check('a take-off flown to the book scores an A', res.score >= 90 && res.grade === 'A' && res.items.every((i) => i.ok), `${res.score}: ${res.items.map((i) => `${i.label} ${i.points}/${i.max}`).join(', ')}`);
  check('what it measured: rotation at VR at 2–3° a second, lift-off below the tail-strike attitude, the climb at V2 + 10 to 25',
    Math.abs(T.rotate.ias - 143) < 6 && T.rate >= 2 && T.rate <= 3 && T.liftoff.pitch / DEG < 11 && T.liftoff.dist < 1500 && T.speed.sum / T.speed.n > 163 && T.speed.sum / T.speed.n < 178 && T.gearUpT < 8,
    `rotation ${T.rotate.ias.toFixed(0)} kt at ${T.rate.toFixed(1)}°/s, lift-off ${T.liftoff.ias.toFixed(0)} kt ${(T.liftoff.pitch / DEG).toFixed(1)}° after ${T.liftoff.dist.toFixed(0)} m, climb ${(T.speed.sum / T.speed.n).toFixed(0)} kt`);
  const cl = T.clean;
  check('after take-off: the prompts at 1000 and 1500 ft, the flaps up on schedule, climb thrust set, under 250 kt',
    msgs().some((m) => /1000 FT/.test(m)) && msgs().some((m) => /CLIMB THRUST/.test(m)) && cl.upFt > 1000 && cl.lowFt === null && !cl.slow && cl.reducedFt >= 1500 && cl.reducedFt < 1600 && cl.maxIas < 250 && g.sim.state.flapIndex === 0,
    `flaps up at ${cl.upFt && cl.upFt.toFixed(0)} ft, climb thrust at ${cl.reducedFt && cl.reducedFt.toFixed(0)} ft, ${cl.maxIas.toFixed(0)} kt at most`);
  check('the line-up has the autobrake at RTO; lift-off puts it to OFF', T.rto && g.sim.aircraft.input.autobrake === 0);
  check('no landing rules fired: no go-around, no touchdown, no GPWS warning', g.ctx.goArounds === 0 && !R.of('touchdown').length && !R.said.some((t) => /Sink|Pull|Too low|Terrain|Bank|Stall/.test(t)), R.said.join(', '));

  // wrong configuration: flaps up and the trim out of the band
  const C = rig({ startId: 'runway' }); C.game.sim.aircraft.input.flapIndex = 0; C.game.sim.aircraft.flapDeg = 0; C.game.sim.aircraft.input.trim = 0;
  let warned = null; C.game.on('takeoffConfig', (e) => { warned = e.problems; });
  C.game.action('departure'); C.fly(1);
  const before = C.of('message').map((m) => m.text).at(-1);
  const cr = fly(C, { at: 160 });
  check('before the roll the crew is told what is not set', /BEFORE TAKE-OFF/.test(before) && /flaps/.test(before) && /trim 4\.0/.test(before), before);
  check('take-off thrust with the flaps up and the trim off: the configuration warning, and no points for it', warned && warned.includes('FLAPS') && warned.includes('TRIM') && cr && cr.items[0].points === 0 && !cr.items[0].ok, JSON.stringify(warned));

  // early and abrupt: a full pull 20 kt before VR
  const E = rig({ startId: 'runway' }); const er = fly(E, { at: 123, rate: 8, to: 18 });
  check('pulling early and hard strikes the tail: TAIL STRIKE, graded F', er.outcome === 'tailstrike' && er.grade === 'F' && !er.success && er.score <= 30, `${er.outcome} ${er.score}: ${er.headline}`);
  // late and slow
  const L = rig({ startId: 'runway' }); const lr = fly(L, { at: 165, rate: 1.2 });
  const item = (r, l) => r.items.find((i) => i.label === l);
  check('a late, slow rotation loses points on both and uses more runway', lr.success && item(lr, 'Rotation speed').points < 8 && item(lr, 'Rotation rate').points < 15 && lr.takeoff.liftoff.dist > T.liftoff.dist + 200 && lr.score < res.score, `${lr.score}: lift-off after ${lr.takeoff.liftoff.dist.toFixed(0)} m`);
  // gear left down
  const G = rig({ startId: 'runway' }); const gr = fly(G, { gearS: 999 });
  check('the gear left down: no points for it', gr.success && item(gr, 'Gear up').points === 0);
  // rejected before V1
  const J = rig({ startId: 'runway' }); const jr = fly(J, { rejectAt: 100 });
  check('thrust closed at 100 kt: a rejected take-off, stopped on the runway, a success', jr.outcome === 'rejected' && jr.success && J.game.sim.state.surface === 'runway' && J.game.sim.state.groundSpeed < 1 && /REJECTED/.test(J.of('message').map((m) => m.text).join('|')), `${jr.headline} (${jr.score})`);
  // clean-up left undone: the flaps and the take-off thrust all the way up
  const U = rig({ startId: 'runway' }); const ur = fly(U, { cleanUp: false });
  check('the flaps and take-off thrust left set to 3000 ft: the clean-up loses its points', ur.success && item(ur, 'After take-off').points <= 2 && /flaps not up/.test(item(ur, 'After take-off').value) && /thrust left set/.test(item(ur, 'After take-off').value), item(ur, 'After take-off').value);
  // RTO autobrake: thrust closed at 120 kt, feet off the brakes
  const B = rig({ startId: 'runway' }); let peak = 0; B.game.on('message', () => {});
  const brk = B.game.sim.aircraft; const b0 = fly(B, { rejectAt: 120, brake: false });
  check('RTO: thrust closed at 120 kt with the feet off the brakes: maximum braking by itself to a stop on the runway',
    b0.outcome === 'rejected' && b0.success && B.game.events.some((e) => /RTO autobrake/.test(e.text)) && brk.state.brake > 0.9 && 1440 - B.game.sim.state.x < 1700, `stopped ${(1440 - B.game.sim.state.x).toFixed(0)} m from the start of the roll`);
  const B2 = rig({ startId: 'runway' }); const b2 = fly(B2, { rejectAt: 70, brake: false, until: 60 });
  check('below 90 kt RTO does nothing: the aircraft rolls on until the pilot brakes', !B2.game.events.some((e) => /RTO autobrake/.test(e.text)) && B2.game.sim.state.groundSpeed > 5, `${(B2.game.sim.state.groundSpeed / 0.514444).toFixed(0)} kt after a minute`);
  // reduced thrust
  const D = rig({ startId: 'runway' }), dg = D.game;
  dg.action('autothrottle'); dg.action('autothrottle');
  const rated = dg.takeoff.rating; dg.action('departure'); dg.action('toga');
  const leverSet = dg.sim.aircraft.input.throttle; const dr = fly(D);
  check('reduced thrust: the switch steps to TO-2, TO/GA sets its lever position, and the roll is longer',
    rated === 2 && Math.abs(leverSet - 0.8) < 1e-9 && dg.ctx.goArounds === 0 && dr.success && dr.takeoff.rating === 'TO-2' && dr.takeoff.liftoff.dist > T.liftoff.dist + 150 && /TO-2/.test(item(dr, 'Configuration').value),
    `lift-off after ${dr.takeoff.liftoff.dist.toFixed(0)} m (full thrust ${T.liftoff.dist.toFixed(0)} m), ${dr.score} points`);
  // weight
  const H = rig({ startId: 'runway', weightKg: 78000 }), hV = H.game.takeoff.speeds; const hr = fly(H, { until: 300 });
  check('78 t: the speeds are higher (V2 172), the trim and Vref follow, and the take-off uses more runway',
    H.game.sim.aircraft.mass > 77000 && H.game.sim.aircraft.mass < 78000 && hV.v2 === Math.round(1.2 * stallSpeed(2, 78000)) && hV.v2 > 168 && H.game.sim.state.vref > referenceLight && hr.success && hr.takeoff.liftoff.dist > T.liftoff.dist + 400 && hr.score >= 85,
    `V1 ${hV.v1} VR ${hV.vr} V2 ${hV.v2}, lift-off after ${hr.takeoff.liftoff.dist.toFixed(0)} m, ${hr.score} points: ${hr.items.filter((i) => !i.ok).map((i) => i.label + ' ' + i.value).join('; ')}`);
  check('an approach keeps the landing weight whatever the menu holds', rig({ startId: 'short', weightKg: 78000 }).game.sim.aircraft.mass === 62000);
  // an engine failure just after V1: continued on one engine
  const F1 = rig({ startId: 'runway', failure: 'v1', seed: 4 }); let failMsg = false; F1.game.on('engineFailure', () => { failMsg = true; });
  const f1 = fly(F1, { engineOut: true, until: 300 }), fr = f1.takeoff;
  check('an engine failure at V1, continued: held on the runway with the rudder, airborne without a tail strike, climbing on one engine to 1500 ft',
    f1.success && f1.outcome === 'takeoff' && failMsg && fr.failure && !fr.failure.beforeV1 && fr.maxDev < 22 && F1.game.sim.state.engineFailed.filter(Boolean).length === 1 && F1.game.sim.state.agl / FT >= 1500 && F1.game.sim.state.agl / FT < 1560 && !F1.game.sim.aircraft.damage.notes.length && item(f1, 'Engine failure').ok && !item(f1, 'After take-off'),
    `${f1.headline} (${f1.score}): ${fr.maxDev.toFixed(1)} m off the centreline, lift-off after ${fr.liftoff.dist.toFixed(0)} m at ${fr.liftoff.ias.toFixed(0)} kt, climb ${(fr.speed.sum / fr.speed.n).toFixed(0)} kt; ${f1.items.filter((i) => !i.ok).map((i) => i.label).join(', ') || 'every item ok'}`);
  check('its points add up to 100', f1.items.reduce((s, i) => s + i.max, 0) === 100, `${f1.items.map((i) => `${i.label} ${i.max}`).join(', ')}`);
  // rejecting after V1 is the wrong answer
  const F2 = rig({ startId: 'runway', failure: 'v1', seed: 4 }); const f2 = fly(F2, { rejectOnFailure: true, until: 120 });
  check('the same failure rejected after V1: the decision is marked wrong', f2.takeoff.rejected && f2.takeoff.rejected.afterV1 && !f2.success && !item(f2, 'The decision').ok && !item(f2, 'Engine failure').ok, `${f2.headline}`);
  // an engine failure 20 kt before V1: the answer is to stop
  const F3 = rig({ startId: 'runway', failure: 'early', seed: 4 }); const f3 = fly(F3, { rejectOnFailure: true, brake: false, until: 120 });
  check('an engine failure 20 kt before V1, rejected (RTO braking on one reverser less): stopped on the runway, the right call',
    f3.success && f3.outcome === 'rejected' && f3.takeoff.failure.beforeV1 && Math.abs(f3.takeoff.failure.ias - 120) < 2 && item(f3, 'Engine failure').ok && f3.items.reduce((s, i) => s + i.max, 0) === 100 && F3.game.sim.state.surface === 'runway',
    `${f3.headline} (${f3.score}), failed at ${f3.takeoff.failure.ias.toFixed(0)} kt`);
  const F4 = rig({ startId: 'runway', failure: 'early', seed: 4 }); const f4 = fly(F4, { engineOut: true, until: 300 });
  check('the same failure continued: airborne, but the decision is marked wrong', f4.takeoff.liftoff && !item(f4, 'Engine failure').ok && item(f4, 'Engine failure').points === 0 && /before V1/.test(f4.headline), `${f4.headline} (${f4.score})`);
  // none, and the surprise
  check('no failure unless asked for; "surprise" draws none, early or V1 from the seed, either engine',
    !rig({ startId: 'runway' }).game.takeoff.failure && new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((seed) => { const f = rig({ startId: 'runway', failure: 'surprise', seed }).game.takeoff.failure; return f ? `${f.at}${f.engine}` : 'none'; })).size >= 4);
  check('an approach never has one', !rig({ startId: 'short', failure: 'v1' }).game.takeoff);
  // the whole flight: the take-off to the book, then the circuit and the landing (flown here by the autoland from 3000 ft)
  {
    const Wf = rig({ startId: 'runway', wholeFlight: true }), wg = Wf.game, vectors = []; wg.on('vector', (v) => vectors.push(v.leg));
    fly(Wf, { until: 200 });
    const mid = { state: wg.state, to: wg.takeoffResult && wg.takeoffResult.score, circuit: wg.inCircuit(), agl: wg.sim.state.agl / FT };
    const ap = wg.engageAutopilot({}); ap.phase = 'missed'; ap.leg = 'climb'; ap.vsCmd = wg.sim.state.vs; ap.iPitch = 0;
    let t = 0, bugs = new Set(); for (; t < 1500 && wg.state !== 'finished'; t += 0.1) { wg.update(0.1); if (wg.ctx.circuit && wg.ctx.circuit.leg) bugs.add(wg.ndModel ? 0 : wg.ctx.circuit.hdg); }
    const r = wg.result, msgs = Wf.of('message').map((m) => m.text).filter(Boolean);
    check('the whole flight: at 3000 ft the take-off is scored and the flight goes on, in the circuit', mid.state === 'flying' && mid.to >= 90 && mid.circuit && mid.agl >= 3000, JSON.stringify(mid));
    check('radar vectors round the left-hand circuit: 180, 090, 360, 300, then established and cleared to land',
      vectors.join() === 'crosswind,downwind,base,intercept,established' && [180, 90, 360, 300].every((h) => bugs.has(h)) && msgs.some((m) => /TURN LEFT HEADING 180, CLIMB AND MAINTAIN 3000/.test(m)) && msgs.some((m) => /HEADING 090/.test(m)) && msgs.some((m) => /CLEARED ILS RUNWAY 27/.test(m)) && msgs.some((m) => /CLEARED TO LAND/.test(m)) && !wg.ctx.circuit,
      vectors.join(' → '));
    check('it ends with the landing, and one debrief: the take-off\'s line, the landing\'s line and items, the scores averaged',
      wg.state === 'finished' && r && r.success && r.wholeFlight && r.items[0].label === 'Take-off' && r.items[1].label === 'Landing' && r.items.length > 6 && r.score === Math.round((r.wholeFlight.takeoff.score + r.wholeFlight.landing.score) / 2) && /Flight complete/.test(r.headline) && !r.takeoff && wg.ctx.goArounds === 0,
      r ? `${r.headline} → ${r.score} (${r.grade}) after ${(wg.time / 60).toFixed(0)} min` : 'no result');
    // a rejected take-off still ends a whole flight
    const Wj = rig({ startId: 'runway', wholeFlight: true }); const wj = fly(Wj, { rejectAt: 100 });
    check('a rejected take-off ends a whole flight there', wj.outcome === 'rejected' && !wj.wholeFlight);
    check('the whole flight lands lighter than it took off, and at 62 t below the landing limit: no overweight note', wg.sim.aircraft.mass < 62000 - 600 && wg.sim.aircraft.mass > 60000 && !r.items.some((i) => i.label === 'Landing weight'), `${(62000 - wg.sim.aircraft.mass).toFixed(0)} kg burned`);
  }
  // V1 with the thrust rating, the weight and the runway
  {
    const full = takeoffSpeeds(2, false, 78000, 1), red = takeoffSpeeds(2, false, 78000, 0.8), light = takeoffSpeeds(2, false, 62000, 0.8);
    check('V1 follows the thrust selected where the runway is the limit: 78 t at TO-2 has a lower V1 than at full thrust; VR and V2 do not change; a light aircraft is not limited',
      !full.stopLimited && red.stopLimited && red.v1 < full.v1 - 10 && red.vr === full.vr && red.v2 === full.v2 && !light.stopLimited && light.v1 === 140, `78 t: V1 ${full.v1} at TO, ${red.v1} at TO-2`);
    // the simulation agrees: a rejected take-off at that V1 stops on the runway, 15 kt later does not
    const stopFrom = (ias) => { const Q = rig({ startId: 'runway', weightKg: 78000 }); Q.game.action('autothrottle'); Q.game.action('autothrottle'); const r = fly(Q, { rejectAt: ias, until: 200 }); return { ok: r.outcome === 'rejected', x: Q.game.sim.state.x, briefed: Q.of('message').some((m) => /V1 limited by the runway/.test(m.text)), v1: Q.game.takeoff.speeds.v1 }; };
    const at = stopFrom(red.v1 - 1), late = stopFrom(red.v1 + 15);   // (at V1 itself the decision is already to go)
    check('flown: rejected at that V1 the aircraft stops on the runway, and 15 kt later it does not; the briefing says V1 is limited by the runway',
      at.ok && at.x > -1500 && at.briefed && at.v1 === red.v1 && late.x < -1500, ` stopped ${(at.x + 1500).toFixed(0)} m before the end; 15 kt later ${late.ok ? (late.x + 1500).toFixed(0) + ' m before it' : 'off the end'}`);
  }
  // fuel: burned from the gate on, and the weight with it
  {
    const Fu = rig({ startId: 'runway' }), fa = Fu.game.sim.aircraft, f0 = fa.fuel, m0 = fa.mass;
    const fr = fly(Fu), used = f0 - fa.fuel;
    check('a departure carries fuel (6 t at 62 t) and burns it: about 2.4 kg/s at take-off thrust, and the weight falls with it',
      f0 === 6000 && used > 150 && used < 500 && Math.abs((m0 - fa.mass) - used) < 30 && fr.success, `${used.toFixed(0)} kg used to 3000 ft, ${(m0 - fa.mass).toFixed(0)} kg lighter`);
    const idle = rig({ startId: 'runway' }); idle.fly(60);
    check('at idle on the ground: about 0.22 kg/s for the two engines', Math.abs((6000 - idle.game.sim.aircraft.fuel) / 60 - 0.22) < 0.03, `${((6000 - idle.game.sim.aircraft.fuel) / 60).toFixed(3)} kg/s`);
    check('heavier aircraft carry more; an approach burns none (its weight is the landing weight)', rig({ startId: 'runway', weightKg: 78000 }).game.sim.aircraft.fuel === 14000 && rig({ startId: 'short' }).game.sim.aircraft.fuel === null);
    const dry = rig({ startId: 'runway' }); dry.game.sim.aircraft.setFuel(3); dry.game.action('departure'); dry.game.sim.aircraft.input.throttle = 1; dry.fly(20);
    check('with the fuel gone the engines stop', dry.game.sim.aircraft.fuel === 0 && dry.game.sim.state.engineFailed.every(Boolean) && dry.game.sim.state.n1[0] < 0.6);
  }
  // the wet runway's V1
  const W = rig({ startId: 'runway', scenarioId: 'storm' });
  check('a wet runway lowers V1', W.game.takeoff.speeds.v1 === 135 && W.game.takeoff.speeds.vr === 143);
  // from the gate the same monitor waits for the runway
  const Gt = rig({ startId: 'gate' });
  Gt.fly(2);
  check('from the gate the take-off is briefed only on the runway', !Gt.game.takeoff.started && !Gt.of('message').some((m) => /BEFORE TAKE-OFF|V1 1/.test(m.text)));
}

console.log('\n[R9c] The full procedures: a cold and dark aircraft, from the panel to the taxi');
{
  const R = rig({ startId: 'gate', procedures: 'full' }), g = R.game, ac = g.sim.aircraft, sys = g.systems, st = () => g.sim.state;
  const sw = (id, to) => g.action('systemSwitch', { id, to }), last = () => R.of('message').map((m) => m.text).filter(Boolean).at(-1);
  let M = g.panelModel();
  check('cold and dark: the systems are modelled, nothing is powered, the first checklist is POWER UP', !!sys && !M.power.displays && !M.power.standby && M.positions.battery === 'OFF' && M.lists[M.current].title === 'POWER UP' && /COLD AND DARK/.test(last()), last());
  check('the simplified gate start has no systems and no panel', !rig({ startId: 'gate' }).game.panelModel() && !rig({ startId: 'runway', procedures: 'full' }).game.systems);
  g.action('departure');
  check('the tug will not come yet: the message says what is missing', g.ctx.departure.phase === 'gate' && /PUSHBACK NOT READY/.test(last()) && /battery/.test(last()) && /APU/.test(last()) && /anti-collision/.test(last()), last());
  sw('battery'); sw('groundPower'); sw('irs'); sw('position'); sw('fireTest'); R.fly(4); M = g.panelModel();
  check('the fire warning test is announced', R.of('message').some((m) => /FIRE WARNING TEST/.test(m.text)) && M.lights.fireTest && M.lights.fireTest.text === 'TESTED');
  check('power up: the displays come alive on ground power; the next checklist is BEFORE START', M.power.displays && M.gauges.source === 'GROUND POWER' && M.lists[0].items.every((i) => i.done) && M.lists[M.current].title === 'BEFORE START');
  sw('apu'); R.fly(47);
  check('the APU starts and is announced', sys.apu.state === 'running' && R.of('message').some((m) => /APU RUNNING/.test(m.text)));
  for (const id of ['apuGen', 'fuelPump1', 'fuelPump2', 'hydElec1', 'hydElec2', 'apuBleed', 'beacon']) sw(id);
  R.fly(3); g.action('departure'); R.fly(2);
  check('ready: the pushback begins, the ground power is unplugged, the APU carries the buses', g.ctx.departure.phase === 'push' && st().towed && !sys.groundPowerAvailable && sys.acSource === 'APU' && /start the engines on the panel/.test(last()), last());
  g.action('departure'); R.fly(1);
  check('the one control does not start the engines here: the crew does, on the panel', !ac.engines[1].starting && !ac.engines[1].running);
  const starts = R.of('engineStart').length;
  sw('start2'); R.fly(22); sw('lever2'); R.fly(40);
  sw('start1'); R.fly(22); sw('lever1');
  for (let t = 0; t < 120 && g.ctx.departure.phase !== 'ready'; t += 0.5) R.fly(0.5);
  check('both engines started by the start switches and levers; with the push over the aircraft is ready', g.ctx.departure.phase === 'ready' && ac.engines.every((e) => e.running && !e.starting) && R.of('engineStart').length === starts + 2 && R.of('message').some((m) => /ENGINE 2 LIGHT-OFF/.test(m.text)) && /ENGINES RUNNING/.test(last()), last());
  for (const id of ['gen1', 'gen2', 'probeHeat', 'windowHeat', 'pack1', 'pack2']) sw(id);
  sw('apuBleed', 'OFF'); sw('apu', 'OFF'); R.fly(4);
  check('before the after-start flow is finished the take-off would not be ready: the yaw damper is still off', g.takeoff.systems === sys && sys.takeoffProblems().join() === 'YAW DAMPER', sys.takeoffProblems().join(', '));
  sw('yawDamper'); R.fly(1); M = g.panelModel();
  check('after start done: the engines carry the buses, hydraulics on both systems; the next checklist is BEFORE TAKE-OFF', sys.acSource === 'ENGINE GENERATORS' && sys.hydA && sys.hydB && M.lists[M.current].title === 'BEFORE TAKE-OFF' && sys.takeoffProblems().length === 0);
  g.action('departure'); ac.input.throttle = 0.25; R.fly(12); ac.input.throttle = 0;
  const h0 = st().heading; ac.input.yaw = -1; R.fly(6); ac.input.yaw = 0;
  check('it taxis and steers (hydraulic system A)', st().groundSpeed > 1 && Math.abs(st().heading - h0) > 5 * DEG);
  // an aborted start reaches the crew
  const A = rig({ startId: 'gate', procedures: 'full' }), ag = A.game, as = (id, to) => ag.action('systemSwitch', { id, to });
  for (const id of ['battery', 'groundPower', 'apu']) as(id); A.fly(47); for (const id of ['apuGen', 'fuelPump1', 'fuelPump2', 'apuBleed', 'beacon']) as(id);
  as('start2'); A.fly(3); as('lever2'); A.fly(1);
  check('the start lever moved too early: START ABORTED with the reason, and the caution', A.of('message').some((m) => /ENGINE 2 START ABORTED/.test(m.text) && /N2/.test(m.text)) && !ag.sim.aircraft.engines[1].running);
  // hydraulics off: the take-off briefing names the systems
  const H = rig({ startId: 'gate', procedures: 'full' });
  H.game.sim.aircraft.place({ x: 1440, y: 3.35, z: 0, headingDeg: 270, iasKts: 0, flapIndex: 2, gearDown: true, throttle: 0, onGround: true });
  H.game.sim.aircraft.systems = H.game.systems; H.game.ctx.departure.phase = 'taxi'; H.fly(1);
  check('on the runway with the systems not set, the briefing names them', /BEFORE TAKE-OFF/.test(H.of('message').map((m) => m.text).at(-1)) && /generators/.test(H.of('message').map((m) => m.text).at(-1)) && /hydraulics/.test(H.of('message').map((m) => m.text).at(-1)), H.of('message').map((m) => m.text).at(-1));
  R.game.action('reposition');
  check('repositioning gives a cold aircraft again', R.game.systems !== sys && !R.game.systems.dc && R.game.ctx.departure.phase === 'gate');
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
