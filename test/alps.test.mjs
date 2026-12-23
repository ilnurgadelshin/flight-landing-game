// The trial in the Alps (`?place=alps`) in Node: its land, its houses and trees, and flights down the valley.
//   node test/alps.test.mjs
process.env.PLACE = 'alps';
const { TERRAIN } = await import('../js/physics/terrain.js'), { alpsHeight, gunzip, NEAR } = await import('../js/alps/heights.js'), { readBuildings } = await import('../js/alps/city.js');
const { Game } = await import('../js/game.js'), { GPWS } = await import('../js/gpws.js'), { RUNWAY, FT } = await import('../js/config.js');
let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };

console.log('\n[A1] The land');
let worst = 0; for (let x = -1550; x <= 1700; x += 10) for (let z = -250; z <= 600; z += 10) worst = Math.max(worst, Math.abs(TERRAIN.heightAt(x, z)));
check('the airport is level', worst < 0.001, `${worst.toFixed(4)} m`);
let above = -1e9; for (let d = 100; d < 18520; d += 20) for (const z of [-60, 0, 60]) above = Math.max(above, TERRAIN.heightAt(1500 + d, z) - (15 + d * Math.tan(Math.PI / 60)));
check('the approach from 10 nm is clear of the land', above < -15, `${(-above).toFixed(0)} m at the least`);
above = -1e9; for (let d = 0; d < 9000; d += 20) above = Math.max(above, TERRAIN.heightAt(1500 + d, 0) - (5 + d * 0.07)); check('and so is the way out to the east', above < 0, `${(-above).toFixed(0)} m`);
check('there are mountains', alpsHeight(4000, -6500) > 1100 && alpsHeight(9000, 9000) > 1000, `${alpsHeight(4000, -6500).toFixed(0)} and ${alpsHeight(9000, 9000).toFixed(0)} m over the runway`);
let step = 0; for (let z = -11000; z < 11000; z += 500) step = Math.max(step, Math.abs(alpsHeight(NEAR.x + 36000 - 0.5, z) - alpsHeight(NEAR.x + 36000 + 0.5, z))); check('the near grid joins the far one', step < 60, `${step.toFixed(0)} m at the most, under the skirts`);

console.log('\n[A2] Its houses and trees');
const d = await readBuildings(); let turned = 0, low = 0, tall = 0, onField = 0, inPath = 0;
for (let i = 0; i < d.n; i++) { let a = 0; const n = d.sides[i], f = d.first[i]; for (let k = 0; k < n; k++) { const p = f + k, q = f + (k + 1) % n; a += d.dx[p] * d.dz[q] - d.dx[q] * d.dz[p]; } if (a >= 0) turned++; const h = (d.eaves[i] + d.roof[i]) / 10, x = d.x[i], z = d.z[i]; if (h < 2) low++; if (h > 90) tall++; if (x > -1600 && x < 1700 && z > -300 && z < 650) onField++; if (Math.abs(z) < 100 && x > 1500 && x < 14000 && alpsHeight(x, z) + h > 15 + (x - 1500) * Math.tan(2.2 * Math.PI / 180)) inPath++; }
check('over 40,000 houses, each a sound outline of a sensible height', d.n > 40000 && turned === 0 && low < d.n * 0.01 && tall === 0, `${d.n}; ${low} under 2 m, ${tall} over 90 m`);
check('none on the airport or in the way of the approach', onField === 0 && inPath === 0, `${onField}, ${inPath}`);
const raw = await gunzip('trees.bin.gz'), t = new Int16Array(raw.buffer, raw.byteOffset, raw.length / 2), N = t.length / 4; let bad = 0; for (let i = 0; i < N; i++) { const x = t[i] / 2, z = t[N + i] / 2, h = t[2 * N + i] / 4; if (h < 5 || h > 50 || (x > -1600 && x < 1700 && z > -300 && z < 650)) bad++; }
check('trees, none on the airport', N > 30000 && bad === 0, `${N}`);

console.log('\n[A3] Flights');
function fly(opts, seconds, until = () => false) {
  const said = [], events = [], gpws = new GPWS({ say: (x) => { said.push(x); return true; }, play: () => {}, setConfigHorn() {} }), game = new Game({ player: { update() {}, idle() {}, grabbing: () => false }, gpws }); for (const e of ['damage', 'finish', 'goaround', 'touchdown', 'message']) game.on(e, (v) => events.push({ e, v }));
  game.start({ mode: 'game', scenarioId: 'clear', seed: 3, ...opts }); let clear = 1e9; for (let s = 0; s < seconds && game.state !== 'finished' && !until(game); s += 0.1) { game.update(0.1); const st = game.sim.state; if (!st.onGround && Math.abs(st.x) > 2600) clear = Math.min(clear, st.y - TERRAIN.heightAt(st.x, st.z)); }
  return { game, said, events, clear, warned: [...new Set(said.filter((x) => /terrain|pull|glideslope|sink|too low/i.test(String(x))))] };
}
for (const [scenarioId, startId] of [['clear', 'short'], ['clear', 'standard'], ['tailwind', 'standard'], ['crosswind', 'standard'], ['storm', 'standard']]) {
  const r = fly({ scenarioId, startId, demo: true, runway: '27' }, 700), down = r.events.find((q) => q.e === 'touchdown');
  check(`the autoland lands down the valley: ${scenarioId}, ${startId}`, !!down && !r.events.some((q) => q.e === 'damage') && r.warned.length === 0, `${down ? Math.round(down.v.sink / 0.00508) + ' ft/min, ' + Math.round(down.v.distFromThreshold) + ' m' : 'no touchdown'}; warnings: ${r.warned.join(', ') || 'none'}`);
}
const out = fly({ startId: 'runway', demo: true, runway: '09' }, 400); check('a departure to the east climbs clear', out.game.sim.state.agl > 600 && out.clear > 60 && out.warned.length === 0 && RUNWAY.ident === '09', `${Math.round(out.game.sim.state.y / FT)} ft, never under ${Math.round(out.clear / FT)} ft over the land; warnings: ${out.warned.join(', ') || 'none'}`);
const g = fly({ startId: 'short', runway: '27' }, 260, () => false); void g;
{ const r = fly({ startId: 'short', runway: '27' }, 0), G = r.game; G.action?.('autopilot'); for (let s = 0; s < 40; s += 0.1) G.update(0.1); G.controls.disengageAutopilot?.(); G.action?.('toga'); const I = G.sim.aircraft.input; for (let s = 0; s < 90 && G.state !== 'finished'; s += 0.1) { I.throttle = 1; I.pitch = Math.max(-1, Math.min(1, (0.21 - G.sim.state.pitch) * 4)); G.update(0.1); }
  check('a go-around ends the flight in the climb, clear of the mountains', G.state === 'finished' && G.ctx.gaMode && G.sim.state.y - TERRAIN.heightAt(G.sim.state.x, G.sim.state.z) > 200, `${G.state}, at ${Math.round(G.sim.state.y / FT)} ft, x ${Math.round(G.sim.state.x)}`); }

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
