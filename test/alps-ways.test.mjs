// The ways through the Inn valley (js/alps/route.js) in Node, flown in each weather by the autoland and by the player's own
// autopilot on the controllers' headings: how near the land they come, what the ground proximity warning says,
// what is said on the radio, and that each ends in a landing.
//   node test/alps-ways.test.mjs [weather]     (all four without one, each in a process of its own)
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const only = process.argv[2], WEATHERS = ['clear', 'tailwind', 'crosswind', 'storm'];
if (!only) {
  const runs = await Promise.all(WEATHERS.map((w) => new Promise((done) => {
    let text = ''; const p = spawn(process.execPath, [fileURLToPath(import.meta.url), w], { env: { ...process.env, PLACE: 'alps' } }); p.stdout.on('data', (d) => { text += d; }); p.stderr.on('data', (d) => { text += d; }); p.on('close', (code) => done({ text, code }));
  })));
  console.log(runs.map((r) => r.text).join('')); const n = (c) => runs.reduce((a, r) => a + (r.text.match(new RegExp(c, 'g')) || []).length, 0);
  console.log(`${n('✔')} passed, ${n('✘')} failed`); process.exit(runs.some((r) => r.code) ? 1 : 0);
}
const { Game } = await import('../js/game.js'), { GPWS } = await import('../js/gpws.js'), { TERRAIN } = await import('../js/physics/terrain.js');
const { FT, DEG, NM } = await import('../js/config.js'), { ALL_PHRASES, recorded } = await import('../js/atc.js'), { terrainAhead } = await import('../js/avionics.js');
let failed = 0; const check = (name, cond, detail = '') => { if (!cond) failed++; console.log(`  ${cond ? '✔' : '✘'} ${only}: ${name}${detail ? '  (' + detail + ')' : ''}`); };

/** The least height over the highest land within 700 m, away from the airport and its approach (ft), and where. */
const RING = [[0, 0], [700, 0], [-700, 0], [0, 700], [0, -700], [500, 500], [-500, 500], [500, -500], [-500, -500]];
function rig(opts, player = { update() {}, idle() {}, grabbing: () => false }) {
  const said = [], legs = [], R = { said, legs, room: [1e9], around: 0, down: null, broken: false }, g = R.g = new Game({ player, gpws: new GPWS({ say: (x) => { said.push(x); return true; }, play() {}, setConfigHorn() {} }) });
  g.on('goaround', () => R.around++); g.on('touchdown', (v) => { R.down = v; }); g.on('damage', () => { R.broken = true; });
  g.start({ mode: 'game', seed: +process.env.SEED || 3, scenarioId: only, runway: '27', sound: false, atc: true, traffic: false, ...opts });
  let last = null, n = 0;
  R.fly = (secs, each = null) => { for (let t = 0; t < secs && g.state !== 'finished'; t += 0.05) {
    g.update(0.05); const st = g.sim.state, leg = g.circuitLeg(); if (leg && leg !== last) legs.push(leg); last = leg;
    if (++n % 4 === 0 && !st.onGround && (st.x < -2700 || st.x > 6000 || Math.abs(st.z) > 400)) { const c = (st.alt - Math.max(...RING.map(([a, b]) => TERRAIN.heightAt(st.x + a, st.z + b)))) / FT; if (c < R.room[0]) R.room = [c, st.x, st.z]; }
    if (each && each(st)) return true; } return false; };
  R.where = () => `${Math.round(R.room[0])} ft at ${(R.room[1] / 1000).toFixed(1)}, ${(R.room[2] / 1000).toFixed(1)} km`;
  R.warned = () => [...new Set(said.filter((x) => /terrain|too low|^pull/i.test(x)))].join(', ');
  return R;
}
const landed = (R) => !!R.down && !R.broken && !!R.g.result, around = (R) => ['crosswind', 'downwind', 'valley', 'base', 'intercept'].every((l) => R.legs.includes(l));
/** All said is recorded, and was loaded for this weather. */
const spoken = (R) => { const load = new Set(recorded('27', R.g.sim.scenario)), ids = R.g.atc.history.map((h) => h.id); return ids.filter((id) => !ALL_PHRASES[id] || !load.has(id) || !fs.existsSync(new URL(`../audio/radio/${id}.mp3`, import.meta.url))); };

// ---- the long approach, a go-around from 60 ft and a circuit from a take-off, by the autoland
{ const R = rig({ startId: 'full', demo: true }); R.fly(2600);
  check('the long approach comes up the valley, clear of it, and lands', landed(R) && R.legs.join(' ').startsWith('arrival join') && R.room[0] > 700 && !R.warned(), `${R.where()}; ${R.warned() || 'no warning'}`);
  const ids = R.g.atc.history.map((h) => h.id); check('the controllers bring it in and clear it, all of it recorded', /^arrival-\d+-inn$/.test(ids[0]) && ids.some((i) => /^join-\d+-inn$/.test(i)) && !ids.some((i) => /^approach/.test(i)) && !spoken(R).length, spoken(R).join() || ids.slice(0, 4).join(' ')); }
{ const R = rig({ startId: 'short', demo: true }); R.fly(200, (st) => st.agl < 60 * FT); R.g.demoAp.goAround('test'); R.fly(2600);
  check('a go-around at 60 ft turns over the city, goes round and lands', landed(R) && around(R) && R.room[0] > 500 && !R.warned(), `${R.where()}; ${R.warned() || 'no warning'}; ${R.legs.join(' ')}`);
  const ids = R.g.atc.history.map((h) => h.id); check('with a vector for each leg, recorded', ['crosswind', 'downwind', 'valley', 'base', 'intercept'].every((l) => ids.some((i) => new RegExp(`^${l}-\\d{3}-inn$`).test(i))) && !spoken(R).length, spoken(R).join()); }
for (const weightKg of only === 'clear' ? [62000, 78000] : [62000]) { const R = rig({ startId: 'runway', demo: true, wholeFlight: true, weightKg }); R.fly(2600);
  check(`a circuit from the take-off, ${weightKg / 1000} t`, landed(R) && around(R) && R.room[0] > 400 && !R.warned(), `${R.where()}; ${R.warned() || 'no warning'}`); }

// ---- the same with the player's autopilot, set as the controllers ask, a few seconds after they do
function crew(R, last = 'intercept') {
  const g = R.g, due = g.ctx.circuit && !g.ctx.circuit.arrival ? [2] : []; let wait = 0, t = 0; g.on('vector', (e) => { if (e.leg !== 'established') due.push(t + 4); });
  return (s) => { t += 0.05; const af = g.controls.autoflight, i = g.sim.aircraft.input, nm = s.distToThreshold / NM; if (!af.engaged) { R.off = true; return true; } if (terrainAhead(s) && s.agl > 250 * FT) R.ahead = (R.ahead || 0) + 1;
    // as far as 3 nm before the threshold, on the ILS: the landing is another suite's (test/autoflight.test.mjs)
    if (R.legs.includes(last) && !g.ctx.circuit && nm < 3 && nm > 0) { R.ils = Math.abs(s.locDev) < 0.3 && Math.abs(s.gsDev) < 0.4 && af.fma.pitch === 'G/S'; return true; }
    if (due.length && t >= due[0]) { due.shift(); g.action('asCleared'); } if ((wait -= 0.05) > 0 || g.departing) return false;
    const inbound = af.approach || (!g.ctx.circuit && !g.departing), act = (n) => { g.action(n); wait = 7; };
    if (i.flapIndex < 2 && s.ias < 235 && inbound && nm < 14) act('flapsDown'); else if (inbound && nm < 10 && i.flapIndex < 3 && s.ias < 190) act('flapsDown'); else if (inbound && nm < 9 && !i.gearDown) act('gear');
    else if (inbound && nm < 8 && i.flapIndex === 3 && s.ias < 172) act('flapsDown');
    return false; };
}
const arrived = (R) => R.ils && !R.off && !R.ahead && !R.warned() && !R.broken, how = (R) => `${R.where()}; ${R.warned() || 'no warning'}${R.off ? '; the autopilot let go' : R.ils ? '' : '; not on the ILS'}`;
{ const R = rig({ startId: 'full' }), step = crew(R, 'join'); R.fly(5); R.g.action('autopilot'); R.g.action('asCleared'); R.fly(900, step);
  check('the player\'s autopilot up the valley, on the headings given', arrived(R) && R.legs.join(' ') === 'arrival join' && R.room[0] > 700, how(R)); }
{ const R = rig({ startId: 'short' }), g = R.g; R.fly(5); g.action('autopilot'); R.fly(200, (s) => s.agl < 230 * FT); g.action('toga'); const step = crew(R); let up = false; R.fly(1300, (s) => { if (!up && s.vs > 3) { up = true; g.action('gear'); g.action('flapsUp'); } return step(s); });
  check('and round after a go-around with TO/GA', arrived(R) && around(R) && R.room[0] > 500, how(R)); }
{ const R = rig({ startId: 'runway', wholeFlight: true, demo: true }), g = R.g; R.fly(300, (s) => !s.onGround && s.agl > 450 * FT && !g.controls.autoflight.refusal); g.disengageDemo(); g.sim.aircraft.input.gearDown = false; g.action('autopilot'); const step = crew(R); R.fly(1300, step);
  check('and round from a take-off', arrived(R) && around(R) && R.room[0] > 500, how(R)); }
// ---- on one engine the way out is to the east, down the valley
{ const R = rig({ startId: 'runway', demo: true, runway: '09', failure: 'v1', weightKg: only === 'storm' ? 78000 : 62000 }); let low = 1e9; R.fly(500, (s) => { if (!s.onGround && s.x > 8000) low = Math.min(low, s.agl / FT); });
  check('an engine failure on the way out to the east: it climbs clear', !R.broken && low > 200 && !R.warned() && R.g.result && R.g.result.success, `${Math.round(low)} ft over the ground at the least, from 8 km out; ${R.warned() || 'no warning'}`);
  const W = rig({ startId: 'runway', wholeFlight: true, failure: 'v1' }); check('and none is practised on a flight that turns over the city', !W.g.takeoffFailure()); }
process.exit(failed ? 1 : 0);
