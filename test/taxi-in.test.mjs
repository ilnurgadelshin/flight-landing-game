// The taxi to the gate after a landing, a whole flight's or an arrival's (js/taxi-in.js, js/arrival-pilot.js), in Node.
//   node test/taxi-in.test.mjs
import { Game } from '../js/game.js';
import { KTS, DEG } from '../js/config.js';
import { TERRAIN } from '../js/physics/terrain.js';
import { TAXIWAY_CONNECTORS } from '../js/airport-layout.js';
import { nextExit, arrivalRoute, connectorRoute, docking, dockingFace } from '../js/taxi-in.js';
import { debriefModel } from '../js/debrief.js';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };
const item = (r, l) => r.items.find((i) => i.label === l);

function rig(opts = {}) {
  const player = { grab: false, update() {}, idle() {}, grabbing() { return this.grab; } };
  const g = new Game({ player }), R = { g, player, msgs: [], steps: [], got: [] };
  g.on('message', (m) => { if (m.text) R.msgs.push(m.text); }); g.on('departure', (e) => R.steps.push(e.step)); g.on('landed', () => R.got.push('landed')); g.on('damage', (e) => R.got.push(e.type));
  g.start({ mode: 'game', scenarioId: 'clear', startId: 'gate', wholeFlight: true, seed: 7, sound: false, ...opts });
  R.fly = (s, each = null) => { for (let t = 0; t < s && g.state !== 'finished'; t += 1 / 30) { g.update(1 / 30); if (each && each(g)) return true; } return false; };
  return R;
}
/** A whole flight as its landing begins: the take-off scored, the aircraft a few feet over the runway at x; then braked to taxi speed. */
function landed(opts = {}, { x = 1200, z = 0, brakeTo = 28 } = {}) {
  const R = rig(opts), g = R.g, ac = g.sim.aircraft, sys = g.systems;
  g.ctx.departure.phase = 'airborne'; g.takeoff.phase = 'done'; g.takeoff.rec = { liftoff: {} }; g.pushback = null;
  if (sys) { sys.setRunning(); sys.disconnectGroundPower(); }
  g.takeoffResult = { success: true, score: 90, grade: 'A', headline: 'Good take-off', items: [], notes: [] };
  ac.place({ x, y: 4, z, headingDeg: 270, iasKts: 140, gammaDeg: -0.4, flapIndex: 4, gearDown: true, throttle: 0 });
  ac.systems = sys; ac.input.throttle = 0; ac.input.speedbrakeArmed = true; ac.input.autobrake = 0; ac.input.parkingBrake = false;
  R.arrived = R.fly(90, () => { const st = g.sim.state, inp = ac.input; inp.brake = st.onGround && st.groundSpeed > brakeTo * KTS ? 0.7 : 0; inp.pitch = st.onGround ? 0 : 0.05; inp.yaw = Math.max(-1, Math.min(1, st.z * 0.05 - (st.heading - 270 * DEG) * 6 - st.r * 3)); return !!g.ctx.arrival; });
  return R;
}
/** Hand the taxi in to the demo's crew. */
async function crew(R) { const { ArrivalPilot } = await import('../js/arrival-pilot.js'); R.g.controls.engagePilot(new ArrivalPilot(R.g.sim.aircraft, R.g.crew())); }

console.log('\n[T1] Exits and routes');
{
  check('the exit is the next connector there is room to slow down for: a faster aircraft gets the one after', nextExit(300, 28 * KTS) === 2 && nextExit(120, 28 * KTS) === 1 && nextExit(120, 8 * KTS) === 2 && nextExit(1200, 28 * KTS) === 3);
  check('the last one is offered on firmer braking; past it there is none', nextExit(-1300, 28 * KTS) === 0 && nextExit(-1420, 5) === -1);
  const routes = [...[0, 1, 2, 3].map((e) => [`exit A${e + 1}`, arrivalRoute(TAXIWAY_CONNECTORS[e] + 300, e).route]), ['turning round', arrivalRoute(-1430, -1).route], ['a connector', connectorRoute(60, 2).route]];
  const bad = routes.filter(([, r]) => r.some((p, i) => TERRAIN.surfaceAt(p.x, p.z) === 'grass' || (i && Math.hypot(p.x - r[i - 1].x, p.z - r[i - 1].z) > 2.6)) || Math.hypot(r.at(-1).x - 160, r.at(-1).z - 380) > 0.1);
  check('every route is unbroken, on the pavement all the way, and ends on stand 4', !bad.length, bad.map((b) => b[0]).join(', ') || routes.map(([n, r]) => `${n} ${r.at(-1).s.toFixed(0)} m`).join(', '));
  const at = (x, z, h = 180) => docking({ x, z, heading: h * DEG });
  check('the docking: metres to the mark, right of the line as the pilot sees it, and where it may be parked', Math.abs(at(160, 350).toGo - 30) < 1e-6 && at(158, 350).off > 1.9 && at(162, 350).off < -1.9 && at(160, 379).ready && !at(160, 370).ready && !at(156, 380).ready && !at(160, 380, 160).ready && at(160, 386).ready && !at(160, 200).near);
  const f = (d) => dockingFace(d, 4), show = (x) => `${x.main}${x.side ? ' ' + x.side : ''}`;
  check('the display: the metres and the way to steer, STOP, then OK or TOO FAR; idle it names the gate', show(f(at(158, 347))) === '35 left' && show(f(at(160, 372.4))) === '8' && f(at(160, 379.8)).main === 'STOP' && f({ ...at(160, 380), parked: true }).main === 'OK' && f({ ...at(160, 385), parked: true }).main === 'TOO FAR' && f(null).top === 'GATE 4' && f(null).main === '');
}

console.log('\n[T2] The demo, from the gate back to the gate');
for (const procedures of ['simple', 'full']) {
  const R = rig({ demo: true, procedures }), g = R.g, phases = []; let inAir = false, tow = 0;
  R.fly(2400, () => { const p = g.demoAp && g.demoAp.phase; if (phases.at(-1) !== p) phases.push(p); if (g.ctx.arrival && g.sim.state.skidding) tow++; return false; }); void inAir;
  const r = g.result, X = r && r.wholeFlight && r.wholeFlight.taxi;
  check(`${procedures}: it leaves the runway, taxis in, docks and shuts down`, g.state === 'finished' && phases.slice(-4).join() === 'vacate,taxi,dock,shutdown', phases.slice(-5).join(' → '));
  check(`${procedures}: one debrief for the three, AT THE GATE, the taxi in counting a fifth`, r && r.success && r.outcome === 'parked' && r.items.slice(0, 3).map((i) => i.label).join() === 'Take-off,Landing,Taxi to the gate' && r.score === Math.round(0.4 * r.wholeFlight.takeoff.score + 0.4 * r.wholeFlight.landing.score + 0.2 * X.score), r && r.headline);
  check(`${procedures}: the taxi in is flown to the book`, X && X.score >= 95 && X.items.reduce((s, i) => s + i.max, 0) === 100 && tow === 0, X && X.items.map((i) => `${i.label} ${i.points}/${i.max}`).join(', '));
  check(`${procedures}: it stands where it started: on the mark, nose to the terminal, engines off, brake set`, Math.hypot(g.sim.state.x - 160, g.sim.state.z - 380) < 1 && Math.abs(g.sim.state.heading / DEG - 180) < 2 && g.sim.state.parkingBrake && g.sim.aircraft.engines.every((e) => !e.running));
  if (procedures === 'full') check('full: the after-landing and shutdown checklists are complete', item(X, 'Shutdown').value === '13 of 13 checklist items', item(X, 'Shutdown').value);
  else {
    const said = R.msgs.filter((m) => /DEMO/.test(m) && /GATE 4: \d/.test(m));
    check('it says what it does, and never asks the watcher to press anything', said.length > 10 && !R.msgs.slice(R.msgs.findIndex((m) => /LANDING COMPLETE/.test(m))).some((m) => /\[\[/.test(m)));
    check('the replay is still the landing\'s, not the taxi in\'s', g.replay.at(-1).x > -1500 && Math.abs(g.replay.at(-1).z) < 22 && g.replay.some((s) => !s.ground));
    const m = debriefModel(g.path, {});
    check('the debrief map marks the exit and the gate on the plan, and leaves them off the runway strip', m.plan.marks.some((k) => k.type === 'gate') && m.plan.marks.some((k) => k.type === 'vacate' && /^A\d$/.test(k.text)) && !m.runway.marks.some((k) => k.type === 'gate' || k.type === 'vacate'));
  }
}

console.log('\n[T3] Flown by hand');
{
  const R = landed(), g = R.g, a = g.ctx.arrival;
  check('at 30 kt the landing is judged and the taxi begins: the exit in the message, the tiller, no end to the flight', R.arrived && g.state === 'flying' && R.got.includes('landed') && /LANDING COMPLETE: \d+ — vacate left at A\d, then taxi to gate 4/.test(R.msgs.at(-1)) && g.sim.aircraft.tillerAssist, R.msgs.at(-1));
  g.action('toga');
  check('TO/GA does nothing while taxiing in', g.sim.aircraft.input.throttle === 0 && g.ctx.goArounds === 0 && /not while taxiing/.test(R.msgs.at(-1)));
  g.sim.aircraft.input.brake = 1; g.sim.aircraft.input.yaw = 0; R.fly(20);
  check('stopped on the runway it may be ended there, and the step control says so', a.stopped && R.steps.at(-1) === 'END THE FLIGHT HERE' && g.state === 'flying', R.steps.at(-1));
  g.action('departure');
  const r = g.result;
  check('ended there, the taxi in is not counted: the take-off and the landing averaged as before', g.state === 'finished' && r.success && r.outcome === 'success' && r.score === Math.round((90 + r.wholeFlight.landing.score) / 2) && /Not flown: ended on the runway/.test(item(r, 'Taxi to the gate').value) && item(r, 'Taxi to the gate').max === 0, item(r, 'Taxi to the gate').value);
}
{
  // rolled past the exit, then past the last one: turned round on the runway
  const R = landed({}, { x: 900 }), g = R.g, inp = g.sim.aircraft.input, first = g.ctx.arrival.exitName;
  R.fly(400, () => { const st = g.sim.state; inp.throttle = st.groundSpeed < 22 * KTS ? 0.3 : 0; inp.brake = st.groundSpeed > 26 * KTS ? 0.4 : 0; inp.yaw = Math.max(-1, Math.min(1, st.z * 0.05 - (st.heading - 270 * DEG) * 6 - st.r * 3)); return g.ctx.arrival.turnRound; });
  check('an exit rolled past is replaced by the next, and after the last the aircraft is to turn round', R.msgs.some((m) => /EXIT MISSED — the next is A1/.test(m)) && /NO EXIT LEFT/.test(R.msgs.filter((m) => /EXIT/.test(m)).at(-1)), `${first} → ${R.msgs.filter((m) => /EXIT/.test(m)).join(' → ')}`);
  await crew(R); let edge = 0; R.fly(900, () => { if (g.ctx.arrival.phase === 'runway') edge = Math.max(edge, ...Object.values(g.sim.aircraft.gear).map((w) => Math.abs(w.contactPoint.z) * (Math.abs(g.sim.state.x + 700) > 60 ? 1 : 0))); return false; });
  const X = g.result && g.result.wholeFlight.taxi;
  check('the turn round fits on the runway, and the flight still ends at the gate', X && X.outcome === 'parked' && item(X, 'On the pavement').ok && edge < 22.5, X ? `wheels at most ${edge.toFixed(1)} m from the centreline; ${X.score} points` : 'no result');
  check('the missed exits cost points', X && item(X, 'Leaving the runway').points === 5 && /2 exits missed|one exit missed/.test(item(X, 'Leaving the runway').value), X && item(X, 'Leaving the runway').value);
}
{
  // a nearer connector than the one given
  const R = landed({}, { x: 1000, brakeTo: 28 }), g = R.g, a = g.ctx.arrival, given = a.exitName;
  g.sim.aircraft.place({ x: 700, y: 3.35, z: 50, headingDeg: 180, iasKts: 6, flapIndex: 4, gearDown: true, throttle: 0, onGround: true }); g.sim.aircraft.tillerAssist = true; R.fly(0.5);
  check('another connector taken: the route starts again from it', given !== 'A4' && a.exitName === 'A4' && Math.abs(a.route[0].x - 700) < 1 && /EXIT A4/.test(R.msgs.at(-1)), `${given} → ${a.exitName}`);
}
{
  // on the stand: the brakes late
  const park = async (stopZ, x = 160) => {
    const R = landed(), g = R.g, ac = g.sim.aircraft;
    ac.place({ x, y: 3.35, z: 330, headingDeg: 180, iasKts: 8, flapIndex: 0, gearDown: true, throttle: 0, onGround: true }); ac.tillerAssist = true; ac.input.speedbrakeArmed = false;
    const a = g.ctx.arrival; a.phase = 'taxi'; a.rec.vacatedT = 60;
    R.fly(120, () => { const st = g.sim.state; ac.input.throttle = st.groundSpeed < 3 && st.z < stopZ - 5 ? 0.3 : 0; ac.input.brake = st.z >= stopZ - 0.2 - st.groundSpeed ** 2 / 6 ? 1 : 0; return a.stopped && st.z > 340; });
    return R;
  };
  const R = await park(380), g = R.g; R.fly(1);
  check('stopped on the mark: the parking brake is offered, then the engines', R.steps.at(-1) === 'SET PARKING BRAKE' && /STOP/.test(R.msgs.at(-1)), `${R.steps.at(-1)}; ${R.msgs.at(-1)}`);
  g.action('departure'); R.fly(0.5); const second = R.steps.at(-1); g.action('departure'); R.fly(0.3);
  check('the engines stop, the fans run down, and the flight ends', second === 'SHUT DOWN ENGINES' && !g.sim.aircraft.engines.some((e) => e.running) && (R.fly(15), g.state === 'finished') && g.sim.state.n1[0] < 0.1 && g.result.outcome === 'parked', `${second}; ${g.result && g.result.headline}`);
  check('parked within half a metre: full marks', item(g.result.wholeFlight.taxi, 'Parking').points === 25, item(g.result.wholeFlight.taxi, 'Parking').value);
  const L = await park(386); L.fly(1); const told = L.msgs.at(-1); L.g.action('departure'); L.fly(0.5); L.g.action('departure'); L.fly(12);
  const P = L.g.result && item(L.g.result.wholeFlight.taxi, 'Parking');
  check('6 m past the mark: it says so, may still be parked, and gets nothing for the parking', /STOP — \d m past the mark/.test(told) && P && P.points === 0 && !P.ok && L.g.result.success, `${told}; ${P && P.value}`);
  const S = await park(9999);
  check('never stopped: the nose strikes the terminal, and the flight fails', S.g.state === 'finished' && S.g.result.outcome === 'collision' && !S.g.result.success && S.g.result.grade === 'F' && S.g.result.score <= 30 && S.got.includes('collision'), S.g.result && `${S.g.result.headline} (${S.g.result.score})`);
  const O = await park(380, 155);
  check('stopped 5 m off the line: not the stand, so only an end to the flight is offered', O.steps.at(-1) === 'END THE FLIGHT HERE', O.steps.at(-1));
}
{
  // the grass, and the after-landing items left undone
  const R = landed(), g = R.g, ac = g.sim.aircraft; R.fly(0.5);
  ac.place({ x: -300, y: 3.35, z: 135, headingDeg: 90, iasKts: 6, flapIndex: 4, gearDown: true, throttle: 0, onGround: true }); ac.tillerAssist = true; g.ctx.arrival.take(connectorRoute(100, 1)); g.ctx.arrival.phase = 'taxi'; g.ctx.arrival.rec.vacatedT = 60;
  ac.input.yaw = -0.6; ac.input.throttle = 0.3; R.fly(40, () => g.ctx.arrival.rec.grass);
  check('a wheel on the grass is told and marked', g.ctx.arrival.rec.grass && R.msgs.some((m) => /OFF THE PAVEMENT/.test(m)));
  const { evaluateTaxiIn } = await import('../js/taxi-in.js');
  g.ctx.arrival.rec.afterLanding = { flaps: false, speedbrake: true }; const e = evaluateTaxiIn(g.ctx.arrival, ac);
  check('its points go, and half of the after-landing ones with the flaps still down', item(e, 'On the pavement').points === 0 && item(e, 'After landing').points === 5 && /flaps/.test(item(e, 'After landing').value));
}
{
  const R = landed({}, { z: 40 }), g = R.g; R.fly(60);
  check('a landing that failed still ends where it stops: no taxi in', !R.arrived && !g.ctx.arrival && g.state === 'finished' && !g.result.success && !item(g.result, 'Taxi to the gate'), g.result && g.result.headline);
}

console.log('\n[T4] Taking over, Flight School, the full procedures');
{
  const R = landed({ mode: 'training', skipSchool: true }), g = R.g, hints = new Set(); g.on('instructor', (e) => hints.add(e.html));
  await crew(R); R.fly(1); check('watched, no step is offered', R.steps.at(-1) === '' || R.steps.length === 0 || !R.steps.at(-1));
  R.fly(200, () => g.ctx.arrival.phase === 'taxi'); R.fly(20);
  const list = g.checklist();
  check('the checklist is the arrival\'s', list && list.map((i) => i.text).join() === 'Speedbrake down,Flaps up,Parking brake set,Engines off', list && list.map((i) => `${i.text} ${i.done ? '✓' : '–'}`).join(', '));
  R.player.grab = true; R.fly(0.1); R.player.grab = false; R.fly(3.5);
  check('taken over on the taxiway: the player is told where to go', g.demoAp === null && /Follow the line to gate 4/.test(R.msgs.at(-1)), R.msgs.at(-1));
  g.sim.aircraft.input.throttle = 0; g.sim.aircraft.input.brake = 1; R.fly(12); g.action('reposition'); R.fly(1);
  check('repositioned: back at the gate for a new departure', g.ctx.departure.phase === 'gate' && !g.ctx.arrival && /GATE 4/.test(R.msgs.at(-1)));
  check('the instructor talks the taxi in through', [...hints].some((h) => /25 kt/.test(h)) && [...hints].some((h) => /Clear of the runway/.test(h)));
}
{
  const R = landed({ procedures: 'full' }), g = R.g, sw = (id, to) => g.action('systemSwitch', { id, to }), lists = () => g.panelModel().lists;
  check('with the full procedures the panel has the after-landing and shutdown checklists', lists().map((l) => l.title).join() === 'AFTER LANDING,SHUTDOWN');
  const ac = g.sim.aircraft; ac.place({ x: 160, y: 3.35, z: 379.6, headingDeg: 180, iasKts: 0, flapIndex: 0, gearDown: true, throttle: 0, onGround: true }); ac.systems = g.systems; ac.tillerAssist = true; ac.input.speedbrake = 0; ac.input.speedbrakeArmed = false;
  g.ctx.arrival.phase = 'taxi'; g.ctx.arrival.rec.vacatedT = 50; ac.input.brake = 1; R.fly(2.5); g.action('departure'); R.fly(0.5);
  check('parked, the shutdown is on the panel and the stand\'s power is there', g.ctx.arrival.phase === 'parked' && !R.steps.at(-1) && /shutdown checklist/.test(R.msgs.at(-1)) && g.systems.groundPowerAvailable, R.msgs.at(-1));
  g.action('departure'); check('the step control does not stop the engines here', ac.engines.every((e) => e.running));
  for (const id of ['strobe', 'landingLights', 'probeHeat']) sw(id, 'OFF'); sw('groundPower'); sw('lever1', 'CUTOFF'); sw('lever2', 'CUTOFF'); R.fly(3);
  check('the start levers do, on ground power the displays stay lit, and the flight waits for the crew', ac.engines.every((e) => !e.running) && g.systems.limits.displays && g.ctx.arrival.phase === 'off' && g.state === 'flying' && R.steps.at(-1) === 'END THE FLIGHT', R.steps.at(-1));
  R.fly(10); g.action('departure');
  const s = item(g.result.wholeFlight.taxi, 'Shutdown');
  check('ended with items left: the shutdown is marked by how many were done', g.state === 'finished' && s.points > 5 && s.points < 10 && !s.ok, s.value);
}

console.log('\n[T5] After an arrival, when it is chosen');
{
  const arrive = (o = {}, stop = null) => { const R = rig({ startId: 'short', wholeFlight: false, taxiIn: true, ...o }); if (o.demo !== undefined) R.fly(1500, stop); return R; };
  const R = arrive({ demo: true }), g = R.g, r = g.result, X = r && r.taxiIn;
  check('the autoland demo goes on to the gate and shuts down there', g.state === 'finished' && r.success && r.outcome === 'parked' && Math.hypot(g.sim.state.x - 160, g.sim.state.z - 380) < 1 && !g.sim.aircraft.engines.some((e) => e.running), r && r.headline);
  check('one debrief: the landing counts four fifths, the taxi in one', r && r.items.slice(0, 2).map((i) => i.label).join() === 'Landing,Taxi to the gate' && r.score === Math.round(0.8 * r.landing.score + 0.2 * X.score) && !r.wholeFlight && r.items.length === 2 + r.landing.items.length + X.items.length, r && `${r.landing.score} and ${X.score}: ${r.score}`);
  check('the stand is kept free for it, and only when it taxies in', g.ownStand === 3 && rig({ startId: 'short', wholeFlight: false }).g.ownStand === null && rig({ startId: 'runway', wholeFlight: true }).g.ownStand === null);
  const N = arrive({ demo: true, taxiIn: false });
  check('not chosen, an arrival ends on the runway as before', N.g.state === 'finished' && N.g.result.outcome === 'success' && !N.g.result.taxiIn && Math.abs(N.g.sim.state.z) < 20 && !N.g.ctx.arrival);
  check('a flight from the runway: to the gate when it lands and chose to, never after a take-off alone', rig({ startId: 'runway', wholeFlight: true, taxiIn: true }).g.taxiesIn && !rig({ startId: 'runway', wholeFlight: false, taxiIn: true }).g.taxiesIn && !rig({ startId: 'runway', wholeFlight: true }).g.taxiesIn && !rig({ startId: 'gate', wholeFlight: false, taxiIn: true }).g.taxiesIn);

  // from the runway, round the circuit, and to the gate
  const W = rig({ startId: 'runway', wholeFlight: true, taxiIn: true, demo: true }), wg = W.g; W.fly(2400); const w = wg.result;
  check('from the runway round the circuit to the gate: the stand free for it, one debrief for the three parts, scored as from the gate', wg.ownStand === 3 && wg.state === 'finished' && w.outcome === 'parked' && w.items.slice(0, 3).map((i) => i.label).join() === 'Take-off,Landing,Taxi to the gate' && w.score === Math.round(0.4 * w.wholeFlight.takeoff.score + 0.4 * w.wholeFlight.landing.score + 0.2 * w.taxiIn.score) && Math.hypot(wg.sim.state.x - 160, wg.sim.state.z - 380) < 1, w && w.headline);
  const Wb = rig({ startId: 'runway', wholeFlight: true, taxiIn: true, demo: true }); Wb.fly(2400, (x) => x.ctx.arrival && x.ctx.arrival.phase === 'taxi'); Wb.g.action('reposition'); Wb.fly(1);
  check('repositioned from the taxiway it is lined up on the runway again', Wb.g.ctx.departure.phase === 'lineup' && !Wb.g.ctx.arrival && Math.abs(Wb.g.sim.state.x - 1440) < 2 && !Wb.g.sim.aircraft.tillerAssist && !!Wb.g.departureDemo);

  // by hand from the landing on: the autoland hands over at the exit
  const H = arrive({ demo: true }, (x) => !!x.ctx.arrival), hg = H.g, inp = hg.sim.aircraft.input;
  H.player.grab = true; H.fly(0.1); H.player.grab = false; inp.throttle = 0; inp.yaw = 0; inp.brake = 1; H.fly(15);
  check('stopped on the runway: the step control offers to end it there', H.steps.at(-1) === 'END THE FLIGHT HERE' && hg.state === 'flying', H.steps.at(-1));
  hg.action('departure'); const e = hg.result, landing = hg.ctx.landing;
  check('ended there it is the landing\'s own debrief and score, with a line that says so', hg.state === 'finished' && e.score === landing.score && e.headline === landing.headline && e.outcome === 'success' && e.items.length === landing.items.length + 1 && /Not flown: ended on the runway/.test(e.items.at(-1).value), `${e.score}, ${e.items.at(-1).value}`);

  // back to final from the taxiway: nothing of the first landing is left for the second
  const B = arrive({ demo: true }, (x) => x.ctx.arrival && x.ctx.arrival.phase === 'taxi'), bg = B.g, had = { ...bg.ctx };
  bg.ctx.excursion = true; bg.ctx.maxReverseSlow = true; bg.action('reposition');
  check('repositioned from the taxiway: on final again, no step left on the screen, the last landing forgotten', had.usedReversers && !bg.sim.state.onGround && !bg.ctx.arrival && !bg.ctx.landing && !B.steps.at(-1) && !bg.ctx.usedReversers && !bg.ctx.excursion && !bg.ctx.maxReverseSlow && !bg.sim.aircraft.tillerAssist && bg.demoAp && bg.demoAp.goArounds === 0);
  B.fly(1500);
  check('and the second landing is judged on its own, and taxies in too', bg.state === 'finished' && bg.result.outcome === 'parked' && bg.result.landing.success && bg.result.score >= 80, bg.result && bg.result.headline);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
