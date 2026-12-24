// The Alps (js/place.js, js/alps/) in Node: the land, its houses and trees, the approach and the way out, the charts, the map
// display, the radio's names and the logbook. The longer ways through the valley: test/alps-ways.test.mjs.
//   node test/alps.test.mjs
process.env.PLACE = 'alps';
const fs = (await import('node:fs')).default;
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
// every house built as the game builds it: its faces the right way round, nothing out of range, and what it is made of
const { Lot, build } = await import('../js/alps/city.js'), { Trims } = await import('../js/alps/trims.js'), { FACE, STYLE } = await import('../js/alps/houses.js');
{ const trims = new Trims(false), shade = { n: 0, add() { this.n++; } }, styles = {}, kinds = { wall: 0, roof: 0, flat: 0 }; let wrong = 0, faces = 0, out = 0, most = 0, blocks = 0;
  for (let i = 0; i < d.n; i += 3) {
    const lot = new Lot(d.sides[i] * 9 + 14, d.x[i], Math.round(alpsHeight(d.x[i], d.z[i])), d.z[i]); build(lot, d, i, trims, shade); styles[lot.style] = (styles[lot.style] || 0) + 1; most = Math.max(most, lot.v / (d.sides[i] * 9 + 14)); if (d.roof[i] && d.sides[i] !== 4 && lot.sort.some((q, k) => k % 4 === 0 && q === FACE.ROOF)) blocks++;
    const p = (v) => [lot.at[v * 4], lot.at[v * 4 + 1], lot.at[v * 4 + 2]], near = d.x[i] > -2600 && d.x[i] < 9200 && Math.abs(d.z[i]) < 1700; for (let v = 0; v < lot.v; v++) if (Math.abs(lot.at[v * 4]) > 9000 || Math.abs(lot.at[v * 4 + 1]) > 4000) out++;
    for (let t = 0; t < lot.index.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => p(lot.index[t + k])), kind = lot.sort[lot.index[t] * 4], up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]); faces++; if (kind === FACE.WALL) kinds.wall++; else { kinds[kind === FACE.ROOF ? 'roof' : 'flat']++; if (up < -2 && !(near && kind === FACE.ROOF)) wrong++; } }
  }
  check('each is built with its walls, its roof the right way up, inside what its square allows', wrong < faces * 0.0005 && out === 0 && most <= 1, `${faces} faces, ${wrong} upside down, ${out} out of range`);
  check('of every style, blocks with slopes all round, and small parts beside the approach', Object.values(STYLE).every((k) => styles[k] > 10) && blocks > 500 && trims.count > 8000 && shade.n > 14000, `${JSON.stringify(styles)}, ${blocks} blocks, ${trims.count} parts`); }
const raw = await gunzip('trees.bin.gz'), t = new Int16Array(raw.buffer, raw.byteOffset, raw.length / 2), N = t.length / 4; let bad = 0; for (let i = 0; i < N; i++) { const x = t[i] / 2, z = t[N + i] / 2, h = t[2 * N + i] / 4; if (h < 5 || h > 50 || (x > -1600 && x < 1700 && z > -300 && z < 650)) bad++; }
check('trees, none on the airport', N > 30000 && bad === 0, `${N}`);
{ const b = await gunzip('gardens.bin.gz'), g = new Int16Array(b.buffer, b.byteOffset, b.length / 2), n = g.length / 6; let wrong = 0, high = 0, wide = 0; for (let i = 0; i < n; i++) { const x = g[i] / 2, z = g[n + i] / 2, h = g[2 * n + i] / 8, w = g[3 * n + i] / 8; if (h < 2.3 || h > 43 || w < 1.9 || w > 17 || (x > -1600 && x < 1700 && z > -300 && z < 650)) wrong++; if (w > 8) wide++; if (Math.abs(z) < 90 && x > 1500 && x < 4000 && alpsHeight(x, z) + h > 2 + (x - 1500) * 0.03) high++; }
  check('every garden\'s trees beside the approach, none on the airport or up into the approach path', n > 35000 && wrong === 0 && high === 0 && wide > 5000, `${n}; ${wrong}, ${high}`); }
{ const s = JSON.parse(fs.readFileSync(new URL('../assets/alps/streets.json', import.meta.url), 'utf8')), long = (p) => p.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
  check('the city\'s streets have their own cars', s.city.length > 40 && s.city.every((w) => long(w.points) > 400 && w.points.every(([x, z]) => x > 1490 && x < 9310 && Math.abs(z) < 1510)), `${s.city.length} streets, ${(s.city.reduce((a, w) => a + long(w.points), 0) / 1000).toFixed(0)} km`); }

// the landmarks: church towers as the survey found them, bridges over the Inn that carry their cars, the ski jump
{ const { Mason, tower } = await import('../js/alps/landmarks.js'), marks = JSON.parse(fs.readFileSync(new URL('../assets/alps/landmarks.json', import.meta.url), 'utf8')), byName = (n) => marks.towers.filter((q) => q[7] === n); let astray = 0, inWay = 0, broken = 0, triangles = 0;
  for (const q of marks.towers) { const [x, z, ground, high, w] = q; let near = 1e9; for (let i = 0; i < d.n; i++) near = Math.min(near, Math.hypot(d.x[i] - x, d.z[i] - z) - Math.sqrt(d.eaves[i] + 1) * 2); if (near > 45 || Math.abs(ground - alpsHeight(x, z)) > 25 || high < 9 || high > 70 || w < 3 || w > 9) astray++; if (Math.abs(z) < 160 && x > 1500 && x < 12000 && ground + high > 15 + (x - 1500) * Math.tan(2 * Math.PI / 180)) inWay++; const m = new Mason(); tower(m, q, 0.4); triangles += m.at.length / 9; if (m.at.some((v) => !Number.isFinite(v)) || m.at.length !== m.color.length || Math.max(...m.at.filter((_, i) => i % 3 === 1)) > ground + high + 6) broken++; }
  check('a hundred church towers, each on its church, none in the way of the approach', marks.towers.length > 100 && astray < 4 && inWay === 0 && broken === 0, `${marks.towers.length}; ${astray} astray, ${inWay} in the way, ${triangles} triangles`);
  check('the cathedral has its two towers and its dome, the City Tower stands beside the Golden Roof', byName('Dom zu St. Jakob').length === 3 && byName('Dom zu St. Jakob').filter((q) => q[6] === 1 && q[3] > 48).length === 2 && byName('Stadtturm').length === 1 && Math.hypot(byName('Stadtturm')[0][0] - 3390, byName('Stadtturm')[0][1] + 331) < 45 && byName('St. Nikolaus')[0][3] > 52);
  const run = marks.jump.run; check('twelve bridges; the ski jump\'s run-in falls to its table, its head 213 m over the runway', marks.bridges.length === 12 && marks.bridges.every(([, , a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 60) && run.every((q, i) => !i || q[2] > run[i - 1][2]) && marks.jump.head[3] > 210 && marks.jump.hill.h.length === marks.jump.hill.nx * marks.jump.hill.nz); }

console.log('\n[A3] Flights');
function fly(opts, seconds, until = () => false) {
  const said = [], events = [], gpws = new GPWS({ say: (x) => { said.push(x); return true; }, play: () => {}, setConfigHorn() {} }), game = new Game({ player: { update() {}, idle() {}, grabbing: () => false }, gpws }); for (const e of ['damage', 'finish', 'goaround', 'touchdown', 'message']) game.on(e, (v) => events.push({ e, v }));
  game.start({ mode: 'game', scenarioId: 'clear', seed: 3, ...opts }); let clear = 1e9; for (let s = 0; s < seconds && game.state !== 'finished' && !until(game); s += 0.1) { game.update(0.1); const st = game.sim.state; if (!st.onGround && Math.abs(st.x) > 2600) clear = Math.min(clear, st.y - TERRAIN.heightAt(st.x, st.z)); }
  return { game, said, events, clear, warned: [...new Set(said.filter((x) => /terrain|pull|glideslope|sink|too low/i.test(String(x))))] };
}
for (const [scenarioId, startId] of [['clear', 'short'], ['clear', 'standard'], ['tailwind', 'standard'], ['crosswind', 'standard'], ['storm', 'standard']]) {
  const r = fly({ scenarioId, startId, demo: true, runway: '27' }, 700), down = r.events.find((q) => q.e === 'touchdown');
  check(`the autoland lands in the valley: ${scenarioId}, ${startId}`, !!down && !r.events.some((q) => q.e === 'damage') && r.warned.length === 0, `${down ? Math.round(down.v.sink / 0.00508) + ' ft/min, ' + Math.round(down.v.distFromThreshold) + ' m' : 'no touchdown'}; warnings: ${r.warned.join(', ') || 'none'}`);
}
const out = fly({ startId: 'runway', demo: true, runway: '09' }, 400); check('a departure to the east climbs clear', out.game.sim.state.agl > 600 && out.clear > 60 && out.warned.length === 0 && RUNWAY.ident === '09', `${Math.round(out.game.sim.state.y / FT)} ft, never under ${Math.round(out.clear / FT)} ft over the land; warnings: ${out.warned.join(', ') || 'none'}`);

console.log('\n[A4] Its own airport: route, charts, map, radio, logbook');
const { AIRPORT, ILS, FIXES, MISSED, missedPath, circuitPath, arrivalPath, nextLeg, legVector, fixAt } = await import('../js/nav.js'), { useRunway, NM, DEG } = await import('../js/config.js'), route = await import('../js/alps/route.js');
useRunway('27');
const RING = [[0, 0], [700, 0], [-700, 0], [0, 700], [0, -700]], room = (pts, ft) => { let w = [1e9]; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.z - a.z); for (let q = 0; q <= L; q += 150) for (const [dx, dz] of RING) { const x = a.x + (b.x - a.x) * q / L, z = a.z + (b.z - a.z) * q / L, c = ft - TERRAIN.heightAt(x + dx, z + dz) / FT; if (c < w[0]) w = [c, x, z]; } } return w; };
const ways = { 'the way round at 4,000 ft': room([...missedPath(), ...circuitPath()], 4000), 'the long approach at 3,500 ft': room(arrivalPath().slice(0, -1), 3500) };
for (const [name, w] of Object.entries(ways)) check(`${name} is 1,000 ft or more over the highest land within 700 m`, w[0] > 1000, `${Math.round(w[0])} ft at ${(w[1] / 1000).toFixed(1)}, ${(w[2] / 1000).toFixed(1)} km`);
const at = (x, z, ft, hdg, more = {}) => ({ x, z, alt: ft * FT, groundSpeed: 88, heading: hdg * DEG, track: hdg * DEG, lateralOffset: -z, landingDirection: '27', ias: 160, ...more });
check('no turn before 1,000 ft; and 070 is not given while it is nearer through the north', nextLeg('climb', at(-500, 0, 900, 270)) === null && nextLeg('climb', at(-500, 0, 1010, 270)) === 'crosswind' && nextLeg('crosswind', at(-2500, 2400, 2000, 262)) === null && nextLeg('crosswind', at(-2500, 2400, 2000, 200)) === 'downwind');
const winds = [[260, 6], [90, 18], [350, 28], [320, 22]], given = winds.flatMap(([windDirDeg, windKts]) => Object.keys(route.LEGS).filter((l) => route.LEGS[l].may).map((l) => [l, legVector(l, { windDirDeg, windKts }, null)]));
check('headings by tens, turned into the wind, and only ones that are recorded', given.every(([l, v]) => v.hdg % 10 === 0 && v.hdg >= route.LEGS[l].may[0] && v.hdg <= route.LEGS[l].may[1]) && legVector('downwind', { windDirDeg: 350, windKts: 28 }).hdg < legVector('downwind', { windDirDeg: 90, windKts: 18 }).hdg);
const { chartModel, toPlan } = await import('../js/chart.js'), { ndModel } = await import('../js/nd.js'), { ilsSignals } = await import('../js/nav.js'), own = { ...at(18000, -3000, 4000, 70), agl: 900, tasKts: 175, windDirDeg: 260, windKts: 6, onGround: false, vs: 0, gsAltitude: 0 }; own.ils = ilsSignals(own);
let c = chartModel(own); const jenba = c.plan.fixes.find((f) => f.name === 'JENBA'), p = toPlan(fixAt(FIXES[1]).x, fixAt(FIXES[1]).z);
check('the chart is Innsbruck\'s: the land, the bend of the approach, the way round', AIRPORT.name === 'Innsbruck' && c.header.ident === 'INN' && c.header.title === 'ILS RWY 27' && c.plan.relief.length > 1000 && c.plan.arrival.length > 10 && Math.hypot(jenba.x - p.x, jenba.y - p.y) < 1 && jenba.y < c.plan.final[0].y - 60 && c.missedText === MISSED.text && /1000 turn LEFT/.test(c.missedText) && c.own.plan.inside, `${c.plan.relief.length} strips of land`);
let nd = ndModel(own, { mode: 'MAP', range: 20 }, { circuit: true }); check('the map display shows the same way', nd.missed.active && nd.missed.pts.length > 20 && nd.fixes.some((f) => f.name === 'JENBA') && ILS.ident === 'IIN');
useRunway('09'); c = chartModel(own); nd = ndModel(own, { mode: 'MAP', range: 20 }, {}); check('to the east it is a departure\'s chart: no approach that is not there', /DEPARTURE RWY 09/.test(c.header.title) && !c.plan.final && !c.plan.fixes.length && !c.profile.da && nd.fixes.length === 0 && nd.route.active); useRunway('27');
const { ALL_PHRASES, PHRASES, recorded, idFor } = await import('../js/atc.js'), wind = { windDirDeg: 350, windKts: 28 };
check('the radio says Innsbruck, never Westhaven', Object.values(PHRASES).every((q) => !/Westhaven/.test(q.say + q.show)) && Object.values(PHRASES).filter((q) => /Innsbruck/.test(q.show) && /Innsbrook/.test(q.say)).length >= 8 && Object.values(ALL_PHRASES).some((q) => /Westhaven/.test(q.say)) && idFor('inbound') === 'inbound-inn' && idFor('push') === 'push');
check('of the vectors a flight loads only those its wind may ask for', recorded('27', wind).length < recorded('27').length - 20 && recorded('27', wind).includes('base-180-inn') && !recorded('27', wind).some((id) => /^downwind-090/.test(id)), `${recorded('27', wind).length} of ${recorded('27').length}`);
const { entryOf, readEntry, flightTags } = await import('../js/logbook.js'), L = fly({ startId: 'short', demo: true, runway: '27' }, 400), entry = readEntry({ id: 1, ...entryOf(L.game, L.game.result) });
check('the logbook says where it was', entry.at === 'alps' && flightTags(entry).includes('Innsbruck') && !readEntry({ ...entry, at: '<b>' }).at);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
