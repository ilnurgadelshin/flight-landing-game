// Runway 09 and the wind that chooses it, in Node: the same rules turned round, at an airport that does
// not turn; every kind of flight on it; and nothing that still says 27.
//   node test/runway.test.mjs [part]     (part: rules, depart, arrive; all of them without one)
import { Game } from '../js/game.js';
import { RUNWAY, RUNWAYS, SCENARIOS, APPROACH_STARTS, useRunway, scenarioFor, startFor, runwayForWind, NM, FT, DEG } from '../js/config.js';
import { ILS, FIXES, MISSED, onCentreline, ilsSignals, missedPath, circuitPath, glidepathFt } from '../js/nav.js';
import { taxiRoute, pastHoldingPoint, TAXI, TAXI_CONNECTOR } from '../js/taxi-route.js';
import { nextExit, arrivalRoute } from '../js/taxi-in.js';
import { TAXIWAY_CONNECTORS } from '../js/airport-layout.js';
import { TERRAIN } from '../js/physics/terrain.js';
import { chartModel, chartStatic, toPlan, toProfile, PLAN } from '../js/chart.js';
import { debriefModel, BOX } from '../js/debrief.js';
import { ndModel } from '../js/nd.js';
import { Traffic, standX } from '../js/traffic.js';
import { PHRASES, recorded, idFor } from '../js/atc.js';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };
const only = process.argv[2], part = (n) => !only || only === n, near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
const wrap = (d) => ((d + 540) % 360 + 360) % 360 - 180;

function rig(opts = {}) {
  const player = { grab: false, update() {}, idle() {}, grabbing() { return this.grab; } };
  const g = new Game({ player }), R = { g, said: [], ids: [], low: Infinity, warned: [], north: 0, south: 0, hold: 0 };
  g.on('radio', (e) => { if (e.id) { R.said.push(e.show); R.ids.push(e.id); } }); g.on('message', (m) => { if (m.text) R.said.push(m.text); }); g.on('instructor', (m) => { if (m.html) R.said.push(m.html); });
  g.start({ mode: 'game', scenarioId: 'clear', startId: 'gate', seed: 7, sound: false, atc: true, traffic: true, runway: '09', demo: true, ...opts });
  R.fly = (s, stop = null) => { for (let t = 0; t < s && g.state !== 'finished'; t += 1 / 30) { g.update(1 / 30); const st = g.sim.state;
    if (!st.onGround && Math.hypot(Math.max(0, Math.abs(st.x) - 1500), st.z) > 2 * NM) R.low = Math.min(R.low, st.agl / FT); if (!st.onGround) { R.north = Math.min(R.north, st.z / NM); R.south = Math.max(R.south, st.z / NM); }
    if (stop && stop(g)) return true; } return false; };
  return R;
}
/** Words that belong to runway 27 (its exits A1 and A5 swap places). */
const wrong = (said) => said.filter((t) => /runway 27|RUNWAY 27|ILS 27|\b27\b(?! ft)/.test(t));

if (part('rules')) {
  console.log('\n[W1] The wind chooses');
  {
    const rows = Object.keys(SCENARIOS).flatMap((id) => ['27', '09'].map((r) => ({ id, r, w: scenarioFor(id, r) })));
    check('on either day the runway in use is the one into the wind; Strong Tailwind is the exercise it says', rows.every(({ id, r, w }) => (runwayForWind(w.windDirDeg) === r) === (id !== 'tailwind')), rows.map(({ id, r, w }) => `${id} ${w.windDirDeg}° ${r}`).join(', '));
    const along = (w, r) => w.windKts * Math.cos((w.windDirDeg - RUNWAYS[r].headingDeg) * DEG), across = (w, r) => Math.abs(w.windKts * Math.sin((w.windDirDeg - RUNWAYS[r].headingDeg) * DEG));
    check('as strong along the runway and across it on both, so neither is the harder one', Object.keys(SCENARIOS).every((id) => near(along(scenarioFor(id, '27'), '27'), along(scenarioFor(id, '09'), '09')) && near(across(scenarioFor(id, '27'), '27'), across(scenarioFor(id, '09'), '09'))));
    check('a crosswind "from the north" is from the north on both', [scenarioFor('crosswind', '27'), scenarioFor('crosswind', '09')].every((w) => Math.cos(w.windDirDeg * DEG) > 0.9));
    const g = rig().g; check('a flight without a runway asked for is on 27, whatever the last one used', RUNWAY.ident === '09' && g.sim.scenario.windDirDeg === 100 && (rig({ runway: undefined }), RUNWAY.ident === '27' && ILS.ident === 'IWH' && MISSED.headings.base === 360 && FIXES[0].name === 'HAVEN'));
    let threw = false; try { useRunway('18'); } catch (e) { threw = true; } check('there is no other', threw && RUNWAY.ident === '27');
  }

  console.log('\n[W2] The procedures, turned by 180°');
  {
    const shot = () => ({ fix: FIXES.map((f) => ({ ...f, ...onCentreline(f.distNm) })), hdg: { ...MISSED.headings }, missed: missedPath(), circuit: circuitPath(), ils: { ...ILS }, text: MISSED.text, plan: { ...PLAN }, chart: JSON.stringify(chartStatic()) });
    useRunway('27'); const a = shot(), sa = ilsSignals({ x: 12000, z: 300, alt: 650 }); useRunway('09'); const b = shot(), sb = ilsSignals({ x: -12000, z: -300, alt: 650 });
    const turned = (p, q) => p.length === q.length && p.every((v, i) => near(v.x, -q[i].x, 1e-3) && near(v.z, -q[i].z, 1e-3));
    check('the fixes, the missed approach and the circuit', turned(a.fix, b.fix) && turned(a.missed, b.missed) && turned(a.circuit, b.circuit));
    check('every heading, the turns still to the left', Object.keys(a.hdg).every((k) => Math.abs(wrap(a.hdg[k] - b.hdg[k])) === 180 && b.hdg[k] > 0 && b.hdg[k] <= 360) && /LEFT heading 360/.test(b.text), JSON.stringify(b.hdg));
    check('the localizer and the glideslope read the same from the turned place', near(sa.locDev, sb.locDev) && near(sa.gsDev, sb.gsDev) && near(sa.dmeNm, sb.dmeNm) && sb.locValid && sb.gsValid);
    check('an ILS and fixes with their own names', a.ils.ident !== b.ils.ident && a.ils.freq !== b.ils.freq && b.ils.courseDeg === 90 && a.fix.every((f, i) => f.name !== b.fix[i].name));
    check('the chart is of runway 09: its approach on the left, all of it on the plan, nothing of 27', /ILS RWY 09/.test(b.chart) && !/27\b/.test(b.chart.replace(/-?\d+\.\d+/g, '')) && toPlan(onCentreline(10).x, 0).x < toPlan(0, 0).x && toProfile(10, 0).x < toProfile(0, 0).x && [...b.circuit, ...b.missed].every((p) => p.x > b.plan.west && p.x < b.plan.east && p.z > b.plan.north && p.z < b.plan.south));
    const own = chartModel({ x: -1500 - 5 * NM, z: 0, alt: 500, track: 90 * DEG }).own; check('the aircraft on it: 5 nm out', near(own.distNm, 5) && own.profile && own.plan.rot === 90);
    const path = { samples: Array.from({ length: 60 }, (_, i) => ({ t: i, x: -9000 + i * 150, z: 0, altFt: Math.max(0, 1400 - i * 28), aglFt: 0, kind: 'approach', seg: 0 })), marks: [{ type: 'touchdown', x: -1100, z: 0, altFt: 0, text: '' }] }, m = debriefModel(path);
    check('the debrief\'s maps: from the left to the right, the touchdown in the touchdown zone', m.profile.runs[0].pts[0].x < m.profile.runs[0].pts.at(-1).x && m.runway.marks[0].x > m.runway.tdz[1] && m.runway.marks[0].x < m.runway.tdz[0] && m.runway.marks[0].x < BOX.runway.x + BOX.runway.w / 2 && m.runway.ticks[0].x < m.runway.ticks.at(-1).x);
    // clear of the ground: 1000 ft on the circuit, and the glidepath
    const low = (pts) => { let h = Infinity; for (let i = 1; i < pts.length; i++) for (let k = 0; k <= 40; k++) h = Math.min(h, MISSED.altFt - TERRAIN.heightAt(pts[i - 1].x + (pts[i].x - pts[i - 1].x) * k / 40, pts[i - 1].z + (pts[i].z - pts[i - 1].z) * k / 40) / FT); return h; };
    let slope = Infinity; for (let d = 1.5; d <= 9; d += 0.1) slope = Math.min(slope, (glidepathFt(d) - TERRAIN.heightAt(onCentreline(d).x, 0) / FT) / (d * 100));
    check('the circuit north of the field clears the ground by 1000 ft, and the glidepath rises away from it', low(b.circuit) > 1000 && slope > 1.2, `${low(b.circuit).toFixed(0)} ft`);
  }

  console.log('\n[W3] On the ground');
  {
    useRunway('09'); const off = (path) => path.filter((p) => [[3.6, 0], [-3.6, 0], [0, 3.6], [0, -3.6]].some(([dx, dz]) => TERRAIN.surfaceAt(p.x + dx, p.z + dz) === 'grass')).length;
    const out = taxiRoute(), T = new Traffic({ start: startFor('gate'), whole: true });
    check('west to A1 and on to the runway, on the pavement all the way', TAXI_CONNECTOR === -1450 && !off(out) && out[0].x > 160 && out.at(-1).x === -1330 && out.at(-1).z === 0 && out.some((p) => pastHoldingPoint(p.x, p.z)), `${out.at(-1).s.toFixed(0)} m`);
    check('the tug turns the nose west; lined up at the 09 end, heading 090', startFor('gate').stand.noseToDeg === 270 && startFor('runway').lineUp.x === -1440 && startFor('runway').lineUp.headingDeg === 90 && APPROACH_STARTS.gate.stand.noseToDeg === 90);
    const exits = [-1100, -400, 300, 1200].map((x) => nextExit(x, 8)); check('the exits as they come: A2, A3, A4, A5, then none', exits.join() === '1,2,3,4' && nextExit(1440, 8) === -1, exits.map((i) => `A${i + 1}`).join(', '));
    const round = arrivalRoute(1440, -1), ways = [1, 2, 3, 4].map((i) => arrivalRoute(TAXIWAY_CONNECTORS[i] - 300, i).route);
    check('each leads to the stand on the pavement; past the last one it turns round and takes A4', ways.every((w) => !off(w) && w.at(-1).x === 160 && w.at(-1).z === 380) && round.exit === 3 && !off(round.route) && Math.max(...round.route.map((p) => p.x)) < 1500);
    check('the other aircraft too, and they park where nobody else does', [T.wayOut(52, 295), T.wayOut(-1200, 135), ...T.emptyStands.map((i) => T.wayIn(i, -1200))].every((w) => !off(w)) && !T.emptyStands.includes(3) && T.get('falcon').x === standX(2));
  }

  console.log('\n[W4] What is said');
  {
    const all = Object.entries(PHRASES), own = all.filter(([id]) => /-09$/.test(id));
    check('what names the runway, a heading or a wind has its own words for 09, and they are 09\'s', all.filter(([id, p]) => /runway 27|A5\.|heading/.test(p.show) && !/-09$/.test(id) && !/runway heading/i.test(p.show) && !/^exit-/.test(id)).every(([id]) => PHRASES[`${id}-09`]) && own.every(([, p]) => !/runway 27|two seven,|left at/i.test(p.show + p.say)), `${own.length} phrases`);
    const r27 = recorded('27'), r09 = recorded('09'); check('a flight loads its own runway\'s recordings and the common ones', r27.length + own.length === all.length && r09.every((id) => /-09$/.test(id) || !PHRASES[`${id}-09`]) && r09.length < 90, `${r27.length} and ${r09.length} of ${all.length}`);
    useRunway('09'); const a = idFor('takeoff-clear'), b = idFor('stopping'); useRunway('27'); check('the rules know one name', a === 'takeoff-clear-09' && b === 'stopping' && idFor('takeoff-clear') === 'takeoff-clear');
  }
}

if (part('depart')) {
  console.log('\n[W5] Departures from 09');
  {
    const R = rig({ wholeFlight: true }), g = R.g; let taxiing = 0; R.fly(2600, () => { if (g.ctx.departure.phase === 'taxi') taxiing = Math.max(taxiing, -g.sim.state.x); return false; });
    check('gate to gate: full marks', g.result && g.result.success && g.result.score >= 95 && !g.result.notes.length && !g.ctx.goArounds, g.result && g.result.headline);
    check('out by A1, round the circuit north of the field, back in by A4', taxiing > 1440 && R.north < -3.5 && R.south < 0.5 && R.ids.includes('exit-A4-09'), `${(-R.north).toFixed(1)} nm north`);
    check('well clear of the ground all the way round', R.low > 400, `${R.low.toFixed(0)} ft at the lowest`);
    check('nobody says 27', !wrong(R.said).length, wrong(R.said).slice(0, 2).join(' | '));
    const calls = R.ids.filter((id) => PHRASES[`${id}-09`]); check('every call is the one for 09', !calls.length, calls.join());
  }
  {
    const bad = [];
    for (const scenarioId of Object.keys(SCENARIOS)) for (const failure of ['none', 'early', 'v1']) {
      const R = rig({ startId: 'runway', scenarioId, failure, seed: 4 }), g = R.g; R.fly(500); const r = g.result;
      if (!r || !r.success || wrong(R.said).length || (failure !== 'early' && R.low < 250)) bad.push(`${scenarioId}/${failure}: ${r ? r.headline : 'not finished'} low ${R.low.toFixed(0)}`);
    }
    check('the take-off in every weather, with an engine failing before V1 and at it', !bad.length, bad.join('; ') || '12 flights');
    const S = rig({ mode: 'training', startId: 'runway', demo: false }); S.g.schoolDone(true); S.fly(20); check('Flight School\'s words too', !wrong(S.said).length, wrong(S.said).join(' | '));
  }
}

if (part('arrive')) {
  console.log('\n[W6] Arrivals to 09');
  for (const startId of ['short', 'standard', 'full']) {
    const bad = [], score = [];
    for (const scenarioId of Object.keys(SCENARIOS)) {
      const R = rig({ startId, scenarioId, taxiIn: true }), g = R.g; R.fly(1700); const r = g.result, td = g.sim.aircraft.touchdown; score.push(r ? r.score : '-');
      if (!r || !r.success || wrong(R.said).length || !td || td.distFromThreshold < 100 || td.distFromThreshold > 1000 || g.path.marks.find((m) => m.type === 'touchdown').x > 0) bad.push(`${scenarioId}: ${r ? r.headline : 'not finished'} ${wrong(R.said)[0] || ''}`);
    }
    check(`${startId}, in every weather: landed in the touchdown zone, at the gate`, !bad.length, bad.join('; ') || score.join(', '));
  }
  {
    // a go-around flown by the autoland: vectors round the other side, and it lands
    const R = rig({ startId: 'short' }), g = R.g; R.fly(60); g.demoAp.goAround('a test'); R.fly(1500);
    check('a go-around: left-hand vectors to the north, and the next approach lands', R.ids.join().includes('crosswind-09') && R.ids.join().includes('intercept-09') && R.north < -3.5 && R.south < 0.5 && g.ctx.goArounds === 1 && g.result && g.result.success, g.result && g.result.headline);
    const st = { ...g.sim.state }; R.g = null;
    const N = rig({ startId: 'standard' }); N.fly(5); const s = N.g.sim.state, m = ndModel(s, N.g.efis, N.g.ndOpts());
    check('the navigation display: heading 090, the runway ahead, its own fixes', Math.abs(wrap(m.up - 90)) < 3 && m.runway.every((p) => p.y < m.aircraft.y) && m.fixes.some((f) => f.name === 'FI09') && !JSON.stringify(m).includes('27"') && Number.isFinite(st.x));
  }
}

useRunway('27');
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
