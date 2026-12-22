// The logbook (js/logbook.js) in Node: flights flown by the demos' pilots written down, what they add up
// to, the kept debriefs and their maps, a storage that is full or keeps nothing, and copies in and out.
//   node test/logbook.test.mjs [file]     (file: also write the flown flights' copy there, for a look at the page)
import fs from 'node:fs';
import { Game } from '../js/game.js';
import { RUNWAY, useRunway } from '../js/config.js';
import { debriefModel, drawPastDebrief, BOX } from '../js/debrief.js';
import { Logbook, MAX_DEBRIEFS, bests, summary, trend, news, thin, packDebrief, readDebrief, readEntry, flightName, flightTags } from '../js/logbook.js';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };

/** A storage in memory, with room for so many characters. */
function storage(room = Infinity) {
  const M = new Map(), size = () => [...M].reduce((s, [k, v]) => s + k.length + v.length, 0);
  return { M, size, room, get: (k) => (M.has(k) ? M.get(k) : null), remove: (k) => { M.delete(k); }, set(k, v) { if (size() - (M.has(k) ? k.length + M.get(k).length : 0) + k.length + v.length > this.room) return false; M.set(k, v); return true; } };
}
/** A flight by the demo's pilot, as if the player had flown it. */
function fly(opts, until = null, max = 2600) {
  const g = new Game({ player: { update() {}, idle() {}, grabbing: () => false } }), out = { g, left: null };
  g.on('left', (e) => { out.left = e.result; });
  g.start({ mode: 'game', scenarioId: 'clear', startId: 'short', seed: 7, sound: false, demo: true, ...opts }); g.opts.demo = !!opts.watched;
  for (let t = 0; t < max && g.state !== 'finished'; t += 1 / 30) { g.update(1 / 30); if (until && until(g)) break; }
  return out;
}

console.log('\n[L1] Flights written down');
let clock = Date.UTC(2026, 11, 1, 9);
const store = storage(), book = new Logbook(store, () => (clock += 3600e3)), flown = [];
{
  const put = (o, until) => { const f = fly(o, until); f.log = book.record(f.g, f.g.result); f.e = book.flights.at(-1); flown.push(f); return f; };
  const a = put({}), r = a.g.result, e = a.e;
  check('a landing: its score, the touchdown, the time, the weather and the runway', e.ld === r.score && e.ldOk && e.to === undefined && e.score === r.score && e.grade === r.grade && e.sink === Math.round(r.touchdown.sink / 0.00508) && e.dist === Math.round(r.touchdown.distFromThreshold) && Math.abs(e.secs - a.g.time) < 1 && e.wx === 'clear' && e.rwy === '27', JSON.stringify(e));
  check('the first one is what there is to beat', a.log.n === 1 && a.log.lines.length === 1 && a.log.lines[0].best && /^Your first landing in Clear Weather: \d+ to beat$/.test(a.log.lines[0].text), a.log.lines[0].text);
  const b = put({ startId: 'gate', wholeFlight: true, runway: '09', scenarioId: 'crosswind', night: true }), W = b.g.result.wholeFlight;
  check('a flight from gate to gate: three scores and the whole\'s', b.e.to === W.takeoff.score && b.e.ld === W.landing.score && b.e.tx === W.taxi.score && b.e.score === b.g.result.score && b.e.toOk && b.e.ldOk && b.e.whole && b.e.gate && b.e.night && b.e.rwy === '09' && flightName(b.e) === 'Gate to gate', JSON.stringify(b.e));
  check('both its take-off and its landing are bests of that weather', b.log.lines.filter((l) => l.best && /Heavy Crosswind/.test(l.text)).length === 2, b.log.lines.map((l) => l.text).join(' | '));
  const c = put({ startId: 'runway', failure: 'v1' }); check('a take-off alone, with an engine failure', c.e.to === c.g.result.score && c.e.ld === undefined && c.e.fail && flightName(c.e) === 'Take-off' && flightTags(c.e).join() === 'engine failure', JSON.stringify(c.e));
  const d = fly({ watched: true }), n = book.flights.length; check('a demo is not the player\'s', book.record(d.g, d.g.result) === null && book.flights.length === n);
  const crash = fly({ startId: 'short' }, (g) => { if (g.time > 5 && g.demoAp) { g.controls.disengageAutopilot(); g.player.update = (dt, i) => { i.pitch = -0.4; i.roll = 0; i.throttle = 1; }; } return false; }); book.record(crash.g, crash.g.result); const ce = book.flights.at(-1);
  check('a crash is written down too, and is no best', !ce.ok && ce.grade === 'F' && ce.ld === 0 && !ce.ldOk && summary(book.flights).safe === 2 && summary(book.flights).landings === 3, `${ce.out} ${ce.head}`);
  const s = fly({ mode: 'training' }); const sl = book.record(s.g, s.g.result); check('Flight School: logged, but the best scores are check rides\'', book.flights.at(-1).school && sl.lines[0].text === 'Best scores come from check rides.' && bests(book.flights).landing.clear.id === flown[0].e.id);
}

console.log('\n[L2] Left before the end');
{
  const L = new Logbook(storage()), quit = (o, until) => { const f = fly(o, until); f.g.quitToMenu(); if (f.left) L.record(f.g, f.left, { early: true }); return f; };
  quit({}, (g) => g.time > 40); check('nothing scored yet: nothing is written down', L.flights.length === 0);
  const a = quit({ startId: 'runway', wholeFlight: true }, (g) => g.takeoffResult && g.time > 260), e = L.flights[0];
  check('on the circuit: the take-off is kept', e.to === a.g.takeoffResult.score && e.ld === undefined && e.early && flightTags(e).includes('left early') && readDebrief(packDebrief(a.left, a.g.path)).path.marks.at(-1).type === 'end', JSON.stringify(e));
  const b = quit({ taxiIn: true }, (g) => g.ctx.arrival && g.ctx.arrival.phase === 'taxi'), f = L.flights[1];
  check('on the way to the gate: the landing is kept, and the debrief says where it ended', f.ld === b.g.ctx.landing.score && f.tx === undefined && f.early && /ended on the way to the gate/.test(JSON.stringify(b.left.items)), JSON.stringify(f));
  const c = fly({}); c.left = null; c.g.quitToMenu(); check('from the results: it is in the book already', c.left === null);
}

console.log('\n[L3] What they add up to');
{
  let id = 1e12; const F = [], add = (o) => { const e = readEntry({ id: id += 1000, start: 'short', wx: 'clear', rwy: '27', score: o.ld ?? o.to, secs: 120, ok: true, ldOk: o.ld !== undefined, toOk: o.to !== undefined, ...o }); F.push(e); return news(F, e).map((l) => (l.best ? '★ ' : '') + l.text); };
  add({ ld: 80, sink: 200 });
  check('a better landing says what it beat, a smoother touchdown too', add({ ld: 91, sink: 120 }).join(' | ') === '★ Your best landing in Clear Weather: 91 (was 80) | ★ Your smoothest touchdown: 120 fpm (was 200)');
  check('one that is not says what the best is; the same score is no new best', add({ ld: 70, sink: 300 }).join() === 'Your best landing in Clear Weather is 91' && add({ ld: 91, sink: 130 }).join() === 'Your best landing in Clear Weather is 91');
  check('each weather has its own', add({ ld: 60, sink: 250, wx: 'storm' }).join() === '★ Your first landing in Severe Storm: 60 to beat');
  add({ ld: 97, sink: 60, school: true }); add({ ld: 30, ldOk: false, ok: false, sink: 900 }); add({ to: 88, start: 'runway' }); add({ to: 100, start: 'runway', toOk: false, out: 'rejected' });
  const S = summary(F), B = bests(F);
  check('the bests leave out Flight School, failures and rejected take-offs', B.landing.clear.ld === 91 && B.landing.storm.ld === 60 && B.takeoff.clear.to === 88 && B.smoothest.sink === 120 && !B.landing.crosswind);
  check('the totals: flights, time, landings and how many were safe', S.flights === 9 && S.secs === 1080 && S.landings === 7 && S.safe === 6, JSON.stringify([S.flights, S.secs, S.landings, S.safe]));
  const T = trend(F, 'landing'); check('the scores in order, with the average of the last five', T.map((p) => p.score).join() === '80,91,70,91,60,97,30' && Math.abs(T[6].mean - (70 + 91 + 60 + 97 + 30) / 5) < 1e-9 && !T[6].ok && T[0].mean === 80);
  check('a rejected take-off that stopped is no failure on the chart', trend(F, 'takeoff').map((p) => p.ok).join() === 'true,true');
}

console.log('\n[L4] A kept debrief');
{
  // the map drawn from the thinned path lies on the one drawn from every sample
  const seg = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy, f = L ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0; return Math.hypot(p.x - a.x - f * dx, p.y - a.y - f * dy); };
  const away = (full, few, b) => { let w = 0; for (const r of full) for (const p of r.pts) { if (p.x < b.x || p.x > b.x + b.w) continue; let d = 1e9; for (const q of few) for (let i = 1; i < q.pts.length; i++) d = Math.min(d, seg(p, q.pts[i - 1], q.pts[i])); w = Math.max(w, d); } return w; };
  for (const [name, f] of [['a landing', flown[0]], ['gate to gate on 09', flown[1]], ['a take-off', flown[2]]]) {
    const { g } = f, to = !!g.result.takeoff; useRunway(f.e.rwy);
    const packed = packDebrief(g.result, g.path), text = JSON.stringify(packed), back = readDebrief(JSON.parse(text)); useRunway(f.e.rwy);
    const A = debriefModel(g.path, { takeoff: to }), B = debriefModel(back.path, { takeoff: to }), d = ['plan', 'profile', 'runway'].map((k) => away(A[k].runs, B[k].runs, BOX[k]));
    check(`${name}: the map is the same within a pixel or two, in a few KB`, d.every((x) => x < 2.5) && text.length < 16000 && back.path.samples.length < g.path.samples.length / 2, `${g.path.samples.length} → ${back.path.samples.length} samples, ${(text.length / 1024).toFixed(1)} KB, off by ${d.map((x) => x.toFixed(1)).join(' / ')} px`);
    check(`${name}: and every line of the table`, JSON.stringify(back.result.items) === JSON.stringify(g.result.items.map(({ label, value, points, max, note, ok }) => ({ label, value, points, max, note, ok: !!ok }))) && back.result.headline === g.result.headline && A.touchdowns === B.touchdowns);
  }
  useRunway('27'); const g = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  const m = drawPastDebrief(g, book.debrief(flown[1].e.id));
  check('it is drawn for the runway of its day, and the one in use stays', m.runway.outline[0].x < m.runway.outline[1].x && RUNWAY.ident === '27' && RUNWAY.dir === 1);
  check('a path of a sample or two is left as it is', thin([]).length === 0 && thin([{ x: 0 }, { x: 1 }]).length === 2);
}

console.log('\n[L5] Keeping it');
{
  const again = new Logbook(store); check('opened again, the same book', JSON.stringify(again.flights) === JSON.stringify(book.flights) && again.debrief(flown[0].e.id).result.score === flown[0].e.score);
  const f = flown[0].g, other = new Logbook(store, () => (clock += 1000)), n = book.flights.length;
  other.record(f, f.result); book.record(f, f.result); check('two tabs: neither loses the other\'s flight', book.flights.length === n + 2 && new Logbook(store).flights.length === n + 2);
  const still = new Logbook(storage(), () => 5); for (let i = 0; i < 3; i++) still.record(f, f.result); check('flights in the same moment keep their order and their own debriefs', still.flights.map((e) => e.id).join() === '5,6,7' && still.flights.every((e) => still.debrief(e.id)));

  const S2 = storage(), many = new Logbook(S2, () => (clock += 1000)), low = Object.assign({}, f.result, { score: 50, touchdown: Object.assign({}, f.result.touchdown, { sink: 3 }) });
  many.record(f, f.result); for (let i = 0; i < MAX_DEBRIEFS + 5; i++) many.record(f, low);
  check(`the last ${MAX_DEBRIEFS} debriefs are kept, and the best score's though it is older; the flights all stay`, many.flights.length === MAX_DEBRIEFS + 6 && many.flights.filter((e) => e.deb).length === MAX_DEBRIEFS && many.flights[0].deb && !many.flights[1].deb && many.debrief(many.flights[1].id) === null && S2.M.size === MAX_DEBRIEFS + 1, `${(S2.size() / 1024).toFixed(0)} KB in all`);

  const S3 = storage(40000), full = new Logbook(S3, () => (clock += 1000)); let ok = true; for (let i = 0; i < 40; i++) ok = full.record(f, i ? low : f.result).kept && ok;
  const have = new Logbook(S3).flights; check('storage nearly full: old debriefs make room, no flight is lost', ok && have.length === 40 && have.at(-1).deb && have.filter((e) => e.deb).length < 30 && have.every((e) => !e.deb || full.debrief(e.id)), `${have.filter((e) => e.deb).length} debriefs in 40 KB`);

  const none = new Logbook({ get: () => null, set: () => false, remove() {} }, () => (clock += 1000)); none.record(f, f.result); const l = none.record(f, f.result);
  check('a browser that keeps nothing: the book lasts as long as the page, and says so', !l.kept && l.n === 2 && none.flights.length === 2 && none.debrief(none.flights[0].id).result.score === f.result.score && JSON.parse(none.copy()).debriefs[none.flights[0].id]);

  const S4 = storage(); S4.set('737.logbook', '{"v":1,"flights":[{"id":'); const bad = new Logbook(S4); bad.record(f, f.result);
  check('a book that cannot be read is put aside, not written over', bad.flights.length === 1 && S4.get('737.logbook.unreadable').startsWith('{"v":1'));
  bad.erase(); check('until the logbook is erased', S4.M.size === 0);
}

console.log('\n[L6] A copy');
{
  const text = book.copy(), T = new Logbook(storage()), r = T.takeIn(text), n = book.flights.length;
  check('in another browser: every flight and its debrief', r.added === n && r.known === 0 && JSON.stringify(T.flights) === JSON.stringify(book.flights) && JSON.stringify(T.debrief(flown[1].e.id)) === JSON.stringify(book.debrief(flown[1].e.id)), `${(text.length / 1024).toFixed(0)} KB for ${n} flights`);
  const again = T.takeIn(text); check('read in twice: nothing twice', again.added === 0 && again.known === n && T.flights.length === n);
  const M = new Logbook(storage(), () => Date.UTC(2026, 11, 1, 11, 30)); M.record(flown[0].g, flown[0].g.result); M.takeIn(text); check('added to a book with its own flights, all in order of time', M.flights.length === n + 1 && M.flights.every((e, i) => !i || e.id > M.flights[i - 1].id));
  const fails = (t) => { try { M.takeIn(t); return false; } catch (e) { return e.message === 'That file is not a logbook.'; } };
  check('another file is refused', ['hello', '{}', 'null', '[1]', JSON.stringify({ is: '737 logbook', flights: 3 })].every(fails) && M.flights.length === n + 1);
  const evil = { id: 1.5e12, start: 'short', wx: 'clear', rwy: 'XX', score: 1e9, head: '<img src=x onerror=alert(1)>'.repeat(20), grade: '<b>', out: 5, sink: 'x', secs: -4, extra: { a: 1 }, deb: true };
  const h = readEntry(evil); check('an entry holds only what an entry can', h.score === 100 && h.rwy === '27' && h.head.length === 200 && h.grade === undefined && h.out === undefined && h.sink === undefined && h.secs === 0 && !('extra' in h), JSON.stringify(h).slice(0, 90));
  const junk = [null, 5, {}, { ...evil, start: 'constructor' }, { ...evil, wx: '__proto__' }, { ...evil, id: 'a' }]; check('and what is none is left out', junk.every((x) => readEntry(x) === null));
  const Q = new Logbook(storage()); Q.takeIn(JSON.stringify({ is: '737 logbook', flights: [evil], debriefs: { [evil.id]: { runway: '27', result: { score: 1, items: 'no' } } } }));
  check('a debrief that is none is not kept', Q.flights.length === 1 && !Q.flights[0].deb && Q.debrief(evil.id) === null);
  Q.erase(); check('erased: nothing is left behind', Q.flights.length === 0 && Q.store.M.size === 0); T.erase(); check('nor the debriefs', T.store.M.size === 0);
}
if (process.argv[2]) fs.writeFileSync(process.argv[2], book.copy());

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
