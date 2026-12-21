// The departure demo (js/departure-pilot.js) and what a take-off shows on the displays, in Node.
//   node test/departure-pilot.test.mjs
import { Game } from '../js/game.js';
import { FT, KTS, DEG } from '../js/config.js';
import { cleanSpeed, stallSpeed, TAKEOFF } from '../js/takeoff.js';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };

function fakePlayer() { return { grab: false, update() {}, idle() {}, grabbing() { return this.grab; } }; }
/** Fly a departure demo to its end (or until `stop` says so), watching what a test needs. */
function demo(opts, { stop = null, limit = 1800, each = null } = {}) {
  const player = fakePlayer(), g = new Game({ player }), R = { g, player, msgs: [], got: [], phases: [], grass: 0, skid: 0, taxiKt: 0, offLine: 0 };
  for (const type of ['message', 'departure', 'demo', 'goaround', 'control', 'touchdown', 'vector', 'instructor', 'finish']) g.on(type, (d) => { R.got.push({ type, ...d }); if (type === 'message' && d.text) R.msgs.push(d.text); });
  g.start({ mode: 'game', scenarioId: 'clear', startId: 'runway', seed: 7, demo: true, ...opts });
  let t = 0;
  for (; t < limit && g.state !== 'finished' && !(stop && stop(g)); t += 1 / 30) {
    g.update(1 / 30);
    const st = g.sim.state, ap = g.demoAp, ph = ap ? ap.phase : 'player';
    if (R.phases.at(-1) !== ph) R.phases.push(ph);
    if (st.onGround && st.surface === 'grass') R.grass++;
    if (st.skidding) R.skid++;
    if (ph === 'taxi') R.taxiKt = Math.max(R.taxiKt, st.groundSpeed / KTS);
    if (each) each(g, R);
  }
  R.t = t; R.r = g.result; R.st = g.sim.state;
  return R;
}
const bad = (r) => (r ? r.items.filter((i) => !i.ok).map((i) => `${i.label}: ${i.value}`).join('; ') : 'no result');

console.log('\n[D1] The departure demo from the gate');
{
  const R = demo({ startId: 'gate' }), g = R.g;
  check('it flies the whole departure: gate, push, ready, taxi, roll, climb', R.phases.join() === 'gate,push,ready,taxi,roll,climb', R.phases.join(' → '));
  check('to 3000 ft, graded A', R.r && R.r.outcome === 'takeoff' && R.r.score >= 90 && R.r.items.every((i) => i.ok), R.r ? `${R.r.score} after ${(R.t / 60).toFixed(1)} min; ${bad(R.r) || 'every item ok'}` : 'no result');
  check('the taxi: never on the grass, no skidding, at most 17 kt', R.grass === 0 && R.skid === 0 && R.taxiKt > 13 && R.taxiKt < 17, `${R.taxiKt.toFixed(1)} kt`);
  check('it says it is a demo and how to take over, and never asks the watcher to press anything', /^DEPARTURE DEMO — \[\[takeover\]\]/.test(R.msgs[0]) && R.msgs.slice(1).every((m) => !/\[\[/.test(m)), R.msgs.slice(1).filter((m) => /\[\[/.test(m)).join(' | ') || R.msgs.slice(1, 4).join(' | '));
  check('no step is offered on the step control while it flies', R.got.filter((e) => e.type === 'departure').every((e) => !e.step));
  check('the flaps, the gear and the brakes are heard as when a player moves them', ['flapsDown', 'autobrake', 'toga', 'gear', 'flapsUp'].every((n) => R.got.some((e) => e.type === 'control' && e.name === n)));
  check('no go-around, no touchdown', !R.got.some((e) => e.type === 'goaround' || e.type === 'touchdown') && g.ctx.goArounds === 0);
}

const R0 = {};
console.log('\n[D2] The full procedures: the demo works the overhead panel from cold and dark');
{
  const seen = [];
  const R = demo({ startId: 'gate', procedures: 'full' }, { each: (g) => { const m = g.takeoff.started ? null : g.panelModel(); if (m && m.lists[m.current] && seen.at(-1) !== m.lists[m.current].title) seen.push(m.lists[m.current].title); if (g.takeoff.started && !R0.lists) R0.lists = g.panelModel().lists; } });
  check('the checklists are completed in their order', seen.join() === 'POWER UP,BEFORE START,ENGINE START (2, then 1),AFTER START,BEFORE TAKE-OFF', seen.join(' → '));
  check('every item is done as the take-off begins', R0.lists && R0.lists.every((l) => l.items.every((i) => i.done)), R0.lists && R0.lists.flatMap((l) => l.items.filter((i) => !i.done).map((i) => i.text)).join('; '));
  check('no start aborted, and the take-off graded A', !R.msgs.some((m) => /ABORTED/.test(m)) && R.r && R.r.score >= 90, `${R.r && R.r.score}`);
  check('the message says how to open the panel to watch', R.msgs.some((m) => /COLD AND DARK.*\[\[panel\]\] shows it/.test(m)));
}

console.log('\n[D3] Every weather and weight; an engine failure');
{
  const out = [];
  for (const scenarioId of ['clear', 'tailwind', 'crosswind', 'storm']) for (const weightKg of [62000, 78000]) out.push({ scenarioId, weightKg, r: demo({ scenarioId, weightKg, seed: 6 }).r });
  const worst = out.reduce((a, b) => (a.r && b.r && a.r.score <= b.r.score ? a : b));
  check('the take-off is flown well in all of them: no tail strike, 85 points or more', out.every((o) => o.r && o.r.success && o.r.score >= 85), `lowest ${worst.r && worst.r.score} (${worst.scenarioId}, ${worst.weightKg / 1000} t)`);
  const early = ['clear', 'storm'].map((scenarioId) => demo({ scenarioId, failure: 'early', seed: 4, weightKg: 78000 }));
  check('a failure before V1: rejected, stopped on the runway', early.every((R) => R.r && R.r.outcome === 'rejected' && R.r.success && R.phases.includes('reject')), early.map((R) => R.r && R.r.headline).join('; '));
  const late = ['clear', 'tailwind', 'crosswind', 'storm'].map((scenarioId) => demo({ scenarioId, failure: 'v1', seed: 4, weightKg: 78000 }));
  check('at V1, at 78 t: flown away on one engine in every weather', late.every((R) => R.r && R.r.outcome === 'takeoff' && R.r.success), late.map((R) => R.r && R.r.score).join(', '));
}

console.log('\n[D4] The whole flight: the autoland takes the circuit and the landing');
{
  const flights = [['both engines', demo({ wholeFlight: true })], ['one engine', demo({ wholeFlight: true, failure: 'v1', seed: 4 })]];
  for (const [name, R] of flights) {
    const L = R.r && R.r.wholeFlight && R.r.wholeFlight.landing, item = (l) => L && L.items.find((i) => i.label === l);
    check(`${name}: take-off, circuit and landing, one debrief`, R.r && R.r.success && !!R.r.wholeFlight && R.phases.join().startsWith('lineup,roll,climb,missed,approach') && ['crosswind', 'downwind', 'base', 'intercept', 'established'].every((l) => R.got.some((e) => e.type === 'vector' && e.leg === l)), R.r ? `${R.r.headline}` : R.phases.join(' → '));
    // (the wheels' contacts from the taxi and the roll used to be graded as the touchdown: 60 m, 0 kt)
    check(`${name}: the landing graded is the landing`, L && parseInt(item('Touchdown point').value, 10) > 150 && parseInt(item('Airspeed at touchdown').value, 10) > 120 && L.score >= 85, L ? `${item('Touchdown point').value}, ${item('Airspeed at touchdown').value}: ${L.score}` : '');
    check(`${name}: Vref is shown in whole knots although the fuel burned has changed the weight`, L && /\(Vref \d+\)$/.test(item('Airspeed at touchdown').value));
    check(`${name}: the thrust and the climb of the circuit are not taken for a go-around`, R.g.ctx.goArounds === 0);
  }
  const one = flights[1][1].r.wholeFlight.landing.items.find((i) => i.label === 'Configuration');
  check('on one engine it lands with flaps 15, and that is graded as right', /Flaps 15/.test(one.value) && one.ok && one.points === 5, one.note);
}

console.log('\n[D5] Taking over, repositioning');
{
  const T = demo({ startId: 'gate' }, { stop: (g) => g.time > 7 }), g = T.g;
  T.player.grab = true; g.update(1 / 30); T.player.grab = false;
  const step = T.got.filter((e) => e.type === 'departure').at(-1);
  check('a flight control taken during the pushback: the player has the flight, and the step control offers the next step at once', g.demoAp === null && T.got.some((e) => e.type === 'demo') && step && step.step === 'START ENGINES', step && step.step);
  check('it says who has control, and then what the step is', /DISENGAGED/.test(T.msgs.at(-1)) && (() => { for (let t = 0; t < 3; t += 1 / 30) g.update(1 / 30); return /PUSHBACK — \[\[departure\]\]: start the engines/.test(T.msgs.at(-1)); })(), T.msgs.at(-1));
  g.action('departure');
  check('and the player goes on with the departure', g.sim.aircraft.engines[1].starting);
  const P = demo({ startId: 'gate' }, { stop: (x) => x.time > 110 && x.demoAp.phase === 'taxi' });
  P.g.action('parkingBrake');
  check('the parking brake during the taxi takes over too', P.g.demoAp === null && P.g.sim.state.parkingBrake);
  const Q = demo({ startId: 'gate' }, { stop: (x) => x.time > 60 }); Q.g.action('reposition');
  for (let t = 0; t < 120; t += 1 / 30) Q.g.update(1 / 30);
  check('repositioned, the demo begins again at the gate', Q.g.departureDemo && Q.g.ctx.departure.phase === 'taxi', Q.g.ctx.departure.phase);
}

console.log('\n[D6] What a take-off shows: speeds, checklists and the flight director');
{
  const S = { ground: null, low: null, high: null, lists: {}, fd: [] };
  const R = demo({ startId: 'gate', mode: 'training' }, { each: (g) => {
    const st = g.sim.state, t = g.speedTarget(), c = g.checklist();
    if (g.takeoff.started && st.onGround) S.ground = t;
    if (!st.onGround && st.agl > 400 * FT && !S.low) { S.low = t; S.lists.climb = c && c.map((i) => i.text); }
    if (t && !st.onGround && st.agl > 2900 * FT) { S.high = t; S.lists.end = c; }
    if (g.ctx.departure.phase === 'gate') S.lists.gate = c;
    if (g.ctx.departure.phase === 'taxi' && !S.lists.taxi) S.lists.taxi = c && c.map((i) => i.text);
  } });
  check('the target speed is the take-off\'s: VR on the runway, V2 + 15 in the climb, then the clean speed', S.ground && S.ground.text === 'VR 143' && S.low.text === 'V2+15 168' && S.high.text === `CLB ${cleanSpeed(62000)}`, [S.ground, S.low, S.high].map((x) => x && x.text).join(' → '));
  check('the checklists are the departure\'s: before take-off on the taxi, after take-off in the climb, never the landing\'s',
    !S.lists.gate && S.lists.taxi.some((x) => /RTO/.test(x)) && S.lists.climb.join() === 'Gear up,Flaps up (from 1000 ft),Climb thrust (1500 ft)' && S.lists.end.every((i) => i.done), `${S.lists.taxi.join(', ')} | ${S.lists.climb.join(', ')}`);
  const words = R.got.filter((e) => e.type === 'instructor').map((e) => e.html).join(' ');
  check('in Flight School the instructor explains the demo as it flies', /engine 2 is started first/i.test(words) && /15 kt/.test(words) && /Climb thrust/.test(words) && !/\[\[/.test(words));
  // the flight director after a hand-flown lift-off: it used to fly the approach's law and ask for a descent
  const g = new Game({ player: fakePlayer() });
  g.start({ mode: 'training', scenarioId: 'clear', startId: 'runway', seed: 7, skipSchool: true, wholeFlight: true });
  g.engageDeparturePilot(); for (let t = 0; t < 120 && g.sim.state.agl < 300 * FT; t += 1 / 30) g.update(1 / 30);
  g.disengageDemo(); g.update(1 / 30);
  const st = g.sim.state, fd = g.fdCommand(), at0 = fd && fd.pitch / DEG;
  const push = (x) => { g.sim.aircraft.input.pitch = x; for (let t = 0; t < 2.5; t += 1 / 30) g.update(1 / 30); return { nose: st.pitch / DEG, bars: g.fdCommand().pitch / DEG }; };
  const low = push(-0.5), high = push(0.6);
  check('its flight director holds the climb after lift-off: nose up when it is low, nose down when it is high', at0 > 10 && low.nose < 9 && low.bars > low.nose + 1 && high.nose > 17 && high.bars < high.nose - 1,
    `bars at ${at0 && at0.toFixed(1)}°; nose ${low.nose.toFixed(1)}°, bars ${low.bars.toFixed(1)}°; nose ${high.nose.toFixed(1)}°, bars ${high.bars.toFixed(1)}°`);
  const A = new Game({ player: fakePlayer() }); A.start({ mode: 'training', scenarioId: 'clear', startId: 'standard', seed: 7, skipSchool: true }); A.update(1 / 30);
  check('an approach keeps its own: no take-off target, the landing checklist', A.speedTarget() === null && A.checklist().some((i) => i.text === 'Flaps 30'));
  check('the clean speed brings the last flap up at every weight, under the limit', TAKEOFF.weights.every((m) => cleanSpeed(m) > TAKEOFF.retractMargin * stallSpeed(0, m) + 3 && cleanSpeed(m) <= 240), TAKEOFF.weights.map((m) => cleanSpeed(m)).join(', '));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
