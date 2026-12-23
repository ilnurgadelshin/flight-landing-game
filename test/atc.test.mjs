// Air traffic control (js/atc.js) in Node: the phrases and their recordings, who says what when, and
// what the flight may do before it is cleared.
//   node test/atc.test.mjs
import fs from 'node:fs';
import { Game } from '../js/game.js';
import { ALL_PHRASES as PHRASES, spokenSeconds, windReport, SPEAKERS } from '../js/atc.js';
import { SCENARIOS, KTS, DEG, FT } from '../js/config.js';
import { ArrivalPilot } from '../js/arrival-pilot.js';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };

function rig(opts = {}) {
  const player = { grab: false, update() {}, idle() {}, grabbing() { return this.grab; } };
  const g = new Game({ player }), R = { g, player, air: [], msgs: [], steps: [] };
  g.on('radio', (e) => { if (e.id) R.air.push({ t: g.time, id: e.id, who: e.who, show: e.show }); }); g.on('message', (m) => { if (m.text) R.msgs.push(m.text); }); g.on('departure', (e) => R.steps.push(e.step));
  g.start({ mode: 'game', scenarioId: 'clear', startId: 'gate', seed: 7, sound: false, atc: true, ...opts });
  R.fly = (s, stop = null) => { for (let t = 0; t < s && g.state !== 'finished'; t += 1 / 30) { g.update(1 / 30); if (stop && stop(g)) return true; } return false; };
  R.ids = () => R.air.map((a) => a.id).join();
  return R;
}

console.log('\n[A1] The phrases and their recordings');
{
  const dir = new URL('../audio/radio/', import.meta.url), spec = JSON.parse(fs.readFileSync(new URL('phrases.json', dir), 'utf8')), ids = Object.keys(PHRASES);
  check('the list that is recorded is exactly what can be said (tools/radio-phrases.mjs)', spec.phrases.length === ids.length && spec.phrases.every((p) => PHRASES[p.id] && PHRASES[p.id].say === p.say && PHRASES[p.id].who === p.who), `${ids.length} phrases`);
  const secs = (id) => fs.statSync(new URL(id + '.mp3', dir)).size * 8 / 24000, missing = ids.filter((id) => !fs.existsSync(new URL(id + '.mp3', dir))), extra = fs.readdirSync(dir).filter((f) => /\.mp3$/.test(f) && !PHRASES[f.slice(0, -4)]);
  check('each has its recording, and there are no others', !missing.length && !extra.length, [...missing, ...extra].join(', '));
  const worst = ids.map((id) => [id, secs(id) - spokenSeconds(id)]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
  check('a recording is as long as the rules take it to be, within a second: the next call does not run into it', Math.abs(worst[1]) < 1, `${worst[0]} ${worst[1].toFixed(2)} s`);
  check('eight speakers, a voice for each: the controllers, the crew, the four other aircraft', new Set(Object.values(PHRASES).map((p) => p.who)).size === 8 && Object.keys(SPEAKERS).every((w) => spec.voices[w]) && new Set(Object.values(spec.voices)).size === 8);
  check('every call has the callsign, spoken digit by digit and shown as a number', ids.every((id) => (/Kestrel four two one/.test(PHRASES[id].say) && /Kestrel 421/.test(PHRASES[id].show)) || (/(Falcon eight eight|Osprey three one five|Heron six two|Merlin seven four)/.test(PHRASES[id].say) && /(Falcon 88|Osprey 315|Heron 62|Merlin 74)/.test(PHRASES[id].show))));
  check('nothing spoken has a digit in it, nothing shown is spelled out', ids.every((id) => !/\d/.test(PHRASES[id].say) && !/niner|decimal|Alpha|[|[\]]/.test(PHRASES[id].show)));
  check('the winds are the ones flown', Object.values(SCENARIOS).every((s) => PHRASES[`takeoff-${s.id}`].show.includes(windReport(s).show) && PHRASES[`land-${s.id}`].say.includes(windReport(s).say)), windReport(SCENARIOS.storm).say);
}

console.log('\n[A2] From gate to gate');
{
  const R = rig({ wholeFlight: true, demo: true }), g = R.g, quiet = []; let fast = false;
  R.fly(2400, () => { const st = g.sim.state, T = g.takeoff; if (T.started && !T.done && st.onGround && st.ias > 80) fast = true; if (T.started && !T.done && st.ias > 80 && st.agl < 500 * FT && g.atc.now) quiet.push(g.atc.now.id); return false; });
  check('every call in its order: the gate, the taxi, the tower, departure, the circuit, the landing, the exit, the stand',
    R.ids() === 'push-ask,push,push-read,taxi-ask,taxi,taxi-read,to-tower,to-tower-read,ready,lineup,lineup-read,takeoff-clear,takeoff-read,to-departure,to-departure-read,crosswind,crosswind-read,downwind,downwind-read,base,base-read,intercept,intercept-read,inbound,land-clear,land-read,exit-A2,exit-A2-read,clear,stand,stand-read', `${R.air.length} calls`);
  check('one speaks at a time', R.air.every((a, i) => !i || a.t >= R.air[i - 1].t + spokenSeconds(R.air[i - 1].id)));
  check('nobody speaks from 80 knots to 500 ft', fast && !quiet.length, quiet.join());
  check('the controllers cost the flight nothing: it is graded as without them', g.state === 'finished' && g.result.success && g.result.score >= 95 && !g.result.notes.length, g.result && g.result.headline);
}

console.log('\n[A3] Waiting for the clearances');
{
  const R = rig(), g = R.g, d = () => g.ctx.departure;
  g.action('departure'); R.fly(3);
  check('the pushback is asked for, and the tug waits', d().phase === 'gate' && !g.sim.state.towed && g.sim.state.parkingBrake && R.steps.at(-1) === '' && /PUSHBACK REQUESTED/.test(R.msgs.at(-1)) && R.ids() === 'push-ask', R.msgs.at(-1));
  g.action('departure'); R.fly(1);
  check('asking again changes nothing', R.ids() === 'push-ask');
  R.fly(12, () => g.sim.state.towed);
  check('approved, it pushes', g.sim.state.towed && d().phase === 'push' && R.ids().startsWith('push-ask,push'), `${g.time.toFixed(1)} s after the request`);
  g.action('departure'); R.fly(140, () => d().phase === 'ready'); R.fly(0.2);
  check('with the engines running the first officer asks for the taxi; the parking brake is not offered yet', R.steps.at(-1) === '' && /taxi clearance/.test(R.msgs.at(-1)), R.msgs.at(-1));
  g.action('departure');
  check('the step pressed early: it says what it waits for, and the brake stays set', d().phase === 'ready' && g.sim.state.parkingBrake && /WAIT FOR THE TAXI CLEARANCE/.test(R.msgs.at(-1)));
  R.fly(20, () => g.atc.cleared.taxi); R.fly(0.1);
  check('cleared, the step is there', R.steps.at(-1) === 'RELEASE PARKING BRAKE' && R.ids().endsWith('taxi-ask,taxi'));
  g.action('departure'); check('and the taxi begins', d().phase === 'taxi' && !g.sim.state.parkingBrake);
}
{
  const R = rig({ startId: 'runway' }), g = R.g;
  check('lined up on the runway, not yet cleared: it says so', /RUNWAY 27, LINED UP/.test(R.msgs.at(-1)), R.msgs.at(-1));
  R.fly(12, () => g.atc.cleared.takeoff); R.fly(0.1);
  check('the tower clears it for take-off with the wind', R.air[0].id === 'takeoff-clear' && /wind 260\/6, runway 27, cleared for take-off/.test(R.air[0].show) && /CLEARED FOR TAKE-OFF/.test(R.msgs.at(-1)));
  const U = rig({ startId: 'runway' }), u = U.g; u.action('departure'); u.sim.aircraft.input.throttle = 1; U.fly(3);
  check('take-off thrust before the clearance: told at once', U.msgs.some((m) => /NOT YET CLEARED FOR TAKE-OFF/.test(m)));
  u.sim.aircraft.input.throttle = 1; U.fly(15); u.sim.aircraft.input.throttle = 0; u.sim.aircraft.input.brake = 1; U.fly(60);
  check('and noted in the debrief', u.state === 'finished' && u.result.notes.some((n) => /without the take-off clearance/.test(n)), u.result && u.result.notes.join('; '));
  // on to the runway without waiting
  const I = rig(), ig = I.g, ac = ig.sim.aircraft; ig.ctx.departure.phase = 'taxi'; ig.pushback = null;
  ac.place({ x: 1450, y: 3.35, z: 80, headingDeg: 0, iasKts: 0, flapIndex: 2, gearDown: true, throttle: 0, onGround: true }); ac.tillerAssist = true; ac.input.throttle = 0.4; I.fly(12, () => ig.ctx.departure.holdPassed);
  check('past the holding point without a clearance: HOLD SHORT, and a note', ig.ctx.departure.incursion && /HOLD SHORT OF RUNWAY 27/.test(I.msgs.at(-1)), I.msgs.at(-1));
}

console.log('\n[A4] Arrivals, a go-around, the exits');
{
  const from = (startId, o = {}) => { const R = rig({ startId, demo: true, ...o }); R.fly(1500); return R; };
  const F = from('full'), S = from('standard'), Q = from('short');
  check('a full approach is brought down first, a standard one cleared for the ILS at once, a short one cleared to land', F.ids() === 'descend,descend-read,approach,approach-read,inbound,land-clear,land-read' && S.ids() === 'approach,approach-read,inbound,land-clear,land-read' && Q.ids() === 'inbound,land-clear,land-read');
  const R = rig({ startId: 'short', scenarioId: 'storm' }), g = R.g; R.fly(20, () => g.atc.cleared.land); R.fly(4);
  check('cleared to land: the message says so', g.atc.cleared.land && R.msgs.includes('RUNWAY 27, CLEARED TO LAND') && R.air.some((a) => a.id === 'land-storm'));
  g.action('toga'); R.fly(1.8);
  check('a go-around: the clearance is gone, the crew says so', !g.atc.cleared.land && R.ids().endsWith('around'), R.ids());
  R.fly(14); check('and the tower answers', R.ids().endsWith('around,around-ok,around-read'));
  g.action('reposition'); R.fly(20, () => g.atc.cleared.land);
  check('back on final it is cleared again', g.atc.cleared.land && R.air.filter((a) => a.id === 'land-storm').length === 2);
  // the autoland's own circuit after a go-around has its vectors
  const G = from('short', { scenarioId: 'storm', seed: 8 });
  check('the autoland\'s circuit after a go-around: its vectors, and a second landing clearance', /around,around-ok,around-read,crosswind,crosswind-read,downwind,downwind-read,base,base-read,intercept,intercept-read,inbound,land-storm,land-read$/.test(G.ids()), G.ids());
  // the exit rolled past, then none left
  const X = rig({ startId: 'short', taxiIn: true, demo: true }), xg = X.g; X.fly(400, () => !!xg.ctx.arrival); xg.controls.disengageAutopilot(); const inp = xg.sim.aircraft.input;
  X.fly(400, () => { const st = xg.sim.state; inp.throttle = st.groundSpeed < 20 * KTS ? 0.35 : 0; inp.brake = 0; inp.reverse = false; inp.speedbrake = 0; inp.autobrake = 0; inp.yaw = Math.max(-1, Math.min(1, st.z * 0.05 - (st.heading - 270 * DEG) * 6 - st.r * 3)); return xg.ctx.arrival.turnRound; });
  xg.controls.engagePilot(new ArrivalPilot(xg.sim.aircraft, xg.crew())); X.fly(900);
  check('an exit missed: the tower gives the next, and after the last the way back', /exit-A2.*exit-A1.*backtrack,backtrack-read,clear,stand,stand-read$/.test(X.ids()) && xg.result && xg.result.success, X.ids());
}

console.log('\n[A5] When things go wrong, and switched off');
{
  const fly = (failure) => { const R = rig({ startId: 'runway', failure, seed: 4, demo: true }); R.fly(400); return R; };
  const V = fly('v1'), E = fly('early');
  check('an engine failure after V1: a mayday once it is climbing, no hand-over', V.ids() === 'takeoff-clear,takeoff-read,mayday,mayday-ok', V.ids());
  check('a rejected take-off: stopping, and the tower asks', E.ids() === 'takeoff-clear,takeoff-read,stopping,stopping-ok', E.ids());
  const O = rig({ atc: false }), g = O.g; g.action('departure'); O.fly(2);
  check('switched off: no calls, and nothing waits', !O.air.length && !g.atc && g.sim.state.towed && !g.events.some((e) => e.type === 'radio'));
  const P = rig({ startId: 'runway' }); P.fly(4); P.g.action('reposition'); P.fly(10);
  check('repositioned, the radio starts again', P.air.filter((a) => a.id === 'takeoff-clear').length === 2);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
