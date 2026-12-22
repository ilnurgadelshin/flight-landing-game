// Even motion, in Node: how far the aircraft, and the others, move in the picture from one frame to the next, on
// the clocks real browsers have; and which frames a fast display gets (js/platform.js FramePacer).
//   node test/smoothness.test.mjs
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.window ??= { matchMedia: globalThis.matchMedia, addEventListener() {} };
globalThis.location ??= { search: '' }; globalThis.screen ??= { width: 1920, height: 1080 };
const { Simulation } = await import('../js/sim.js');
const { FramePacer } = await import('../js/platform.js');
const { TrafficView } = await import('../js/world/traffic-view.js');

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };
let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** Frame times (ms) as a browser reports them: its display's rate, a little jitter, its clock's ticks. */
function* clock(hz, tick, seconds) { for (let i = 1; i < hz * seconds; i++) yield Math.round((i * 1000 / hz + (rnd() - 0.5) * 0.08) / tick) * tick; }
const uneven = (D) => { const mean = D.reduce((a, b) => a + b, 0) / D.length; return Math.max(...D.map((d) => Math.abs(d / mean - 1))); };
const CLOCKS = { 'Chrome at 60 Hz': [59.94, 0.1], 'Safari at 60 Hz (whole milliseconds)': [60, 1], '120 Hz': [119.88, 0.1], 'Safari at 120 Hz': [120, 1], '75 Hz': [75, 0.1] };

console.log('\n[S1] The aircraft moves evenly');
for (const [name, [hz, tick]] of Object.entries(CLOCKS)) {
  const sim = new Simulation({ startId: 'short', seed: 5 }), D = [], raw = []; let last = 0, x = sim.shown().x, sx = sim.state.x;
  for (const now of clock(hz, tick, 20)) { sim.update((now - last) / 1000); last = now; const X = sim.shown().x; D.push(Math.abs(X - x)); raw.push(Math.abs(sim.state.x - sx)); x = X; sx = sim.state.x; }
  check(`${name}: every frame within 10 % of the others`, uneven(D.slice(30)) < 0.1, `off by ${(100 * uneven(D.slice(30))).toFixed(0)} % at most; by whole steps it was ${(100 * uneven(raw.slice(30))).toFixed(0)} %`);
}
{
  const sim = new Simulation({ startId: 'short', seed: 5 }), len = (q) => Math.hypot(...q); let turned = 0, prev = null, worst = 0;
  sim.input.roll = 0.5; for (let i = 0; i < 180; i++) { sim.update(0.0163); const p = sim.shown(); worst = Math.max(worst, Math.abs(len(p.quat) - 1)); if (prev) turned = Math.max(turned, 1 - Math.abs(p.quat.reduce((s, v, k) => s + v * prev[k], 0))); prev = [...p.quat]; }
  check('its attitude too, a unit quaternion all the way through a roll', worst < 1e-9 && turned > 0 && turned < 1e-4);
  const st = sim.state, p = sim.shown(); check('it is less than one step behind the flight', Math.hypot(p.x - st.x, p.y - st.y, p.z - st.z) < 85 / 120 + 0.01 && sim.behind >= 0 && sim.behind <= sim.fixedDt);
  sim.aircraft.place({ x: 4000, y: 300, z: 50, headingDeg: 200, iasKts: 150 }); const q = sim.shown(); check('put somewhere else, it is there at once', q.x === 4000 && q.y === 300 && q.z === 50 && Math.abs(q.quat[1] - sim.state.quat[1]) < 1e-12);
  sim.paused = true; const a = { ...sim.shown() }; sim.update(0.5); const b = sim.shown(); check('paused, it stands still', a.x === b.x && a.y === b.y);
  sim.paused = false; sim.reposition('runway'); check('a new start shows no way travelled between', sim.shown().x === sim.state.x);
}

console.log('\n[S2] So do the others');
{
  const sim = new Simulation({ startId: 'short', seed: 5 }), a = { x: 0, y: 200, z: 0 }, j = {}, D = []; let last = 0, time = 0, x = null; const v = 72;
  for (const now of clock(60, 1, 10)) { const steps = sim.update((now - last) / 1000); last = now; a.x += v * steps * sim.fixedDt; time += steps * sim.fixedDt; const p = TrafficView.prototype.shown(j, a, { time, behind: sim.behind }); if (x !== null) D.push(Math.abs(p.x - x)); x = p.x; }
  check('an airliner on final, on Safari\'s clock', uneven(D.slice(30)) < 0.1, `off by ${(100 * uneven(D.slice(30))).toFixed(0)} %`);
  a.x += 5000; time += 1 / 60; const p = TrafficView.prototype.shown(j, a, { time, behind: 0.004 }); check('one that appears somewhere else is there at once', p.x === a.x);
  const r = TrafficView.prototype.shown(j, { x: 1, y: 2, z: 3 }, null); check('in a replay they are where the recording has them', r.x === 1 && r.y === 2 && r.z === 3);
}

console.log('\n[S3] A fast display');
/** The gaps (ms) between the frames drawn; `work(k)`: refreshes a drawn frame takes. */
function drawn(hz, tick, work = () => 1, seconds = 8) {
  const P = new FramePacer(), out = []; let last = null, skip = 0, k = 0;
  for (const now of clock(hz, tick, seconds)) { if (skip-- > 0) continue; if (P.skip(now)) { skip = 0; continue; } if (last !== null) out.push(now - last); last = now; skip = work(k++) - 1; }
  return { gaps: out.slice(-Math.floor(out.length / 2)), P };
}
const fps = (g) => 1000 / (g.reduce((a, b) => a + b, 0) / g.length);
for (const [hz, want] of [[60, 60], [75, 75], [120, 60], [144, 72], [240, 60]]) for (const tick of [0.1, 1]) {
  const { gaps } = drawn(hz, tick); check(`${hz} Hz${tick === 1 ? ', whole milliseconds' : ''}: ${want} even frames a second`, Math.abs(fps(gaps) - want) < 1 && Math.max(...gaps) - Math.min(...gaps) < 0.5 + 2 * tick, `${fps(gaps).toFixed(1)}, gaps ${Math.min(...gaps).toFixed(1)} to ${Math.max(...gaps).toFixed(1)} ms`);
}
{
  // a scene that takes now one refresh and now two of a 120 Hz screen: without the pacer 8 and 17 ms by turns
  const { gaps } = drawn(120, 0.1, (k) => (k % 3 ? 1 : 2)); check('a scene just too slow for 120 Hz runs at an even 60', Math.max(...gaps) - Math.min(...gaps) < 0.5, `gaps ${Math.min(...gaps).toFixed(1)} to ${Math.max(...gaps).toFixed(1)} ms`);
  const P = new FramePacer(); let n = 0; for (const now of clock(60, 0.1, 5)) if (P.skip(now)) n++; check('a 60 Hz screen loses none', n === 0);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
