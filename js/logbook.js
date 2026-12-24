// The pilot's logbook: every flight that ends is written down, with its scores, and stays on this
// device (localStorage). From it: the flight time, the best scores in each weather, the scores one
// flight after another, and the debrief of a flight flown earlier, with its map.
//
// This file is the book itself and does no drawing (js/logbook-view.js does); it runs in Node
// (test/logbook.test.mjs) with any { get, set, remove } to keep it in.
//
//   Logbook.record(game, result)   a finished flight, in; what is new about it, out
//   bests(), summary(), trend()    what the page shows, from the list of flights
//   Logbook.copy(), takeIn(text)   a copy as text, and one read back in (another browser or phone)
import { ALPS } from './place.js';
import { inProfile, inRunwayView } from './debrief.js';
import { SCENARIOS, APPROACH_STARTS, RUNWAYS, RUNWAY, FPM } from './config.js';

const KEY = '737.logbook', DEBRIEF = '737.debrief.';
export const MAX_DEBRIEFS = 100;      // debriefs kept (about 6 KB each); a best score's is kept besides
const KINDS = ['approach', 'goaround', 'ground'];

/** The browser's storage for this site. `set` says whether it was kept: private browsing or a full disk refuse. */
export const deviceStore = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
  remove(k) { try { localStorage.removeItem(k); } catch (e) { /* nothing was kept */ } },
};

// ------------------------------------------------------------------ one flight
/**
 * A flight as the book has it. `to`, `ld`, `tx`: the scores of its take-off, landing and taxi in, each
 * null if not flown; `sink` (fpm), `dist` (m past the threshold), `off` (m right of the
 * centreline): the touchdown. (readEntry leaves out what is null or false.)
 */
export function entryOf(game, result, { early = false } = {}) {
  const o = game.opts, c = game.ctx, W = result.wholeFlight, start = game.sim.start;
  const landing = W ? W.landing : result.takeoff ? null : result.landing || result, takeoff = W ? W.takeoff : result.takeoff ? result : null;
  const td = landing && landing.touchdown;
  return {
    start: start.id, whole: !!start.ground && !!o.wholeFlight, gate: !!game.taxiesIn, wx: game.sim.scenario.id, rwy: RUNWAY.ident, at: ALPS ? 'alps' : '',
    night: !!game.night, dusk: !!game.dusk, morning: !!game.morning, winter: !!game.winter, school: game.mode === 'training', full: !!game.systems, ap: !!c.autopilotUsed, ga: c.goArounds || 0,
    fail: !!(game.takeoff && game.takeoff.rec.failure), early, secs: Math.round(game.time),
    out: result.outcome, ok: !!result.success, score: result.score, grade: result.grade, head: result.headline,
    to: takeoff ? takeoff.score : null, toOk: !!takeoff && takeoff.success && takeoff.outcome !== 'rejected',
    ld: landing ? landing.score : null, ldOk: !!landing && landing.success,
    tx: result.taxiIn && result.taxiIn.score !== null ? result.taxiIn.score : null,
    sink: td ? Math.round(td.sink / FPM) : null, dist: td ? Math.round(td.distFromThreshold) : null, off: td ? Math.round(td.lateralOffset * 10) / 10 : null,
  };
}
const tidy = (e) => Object.fromEntries(Object.entries(e).filter(([, v]) => v !== null && v !== undefined && v !== false && v !== ''));

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
/** An entry read back: only what an entry can hold (a copy comes from a file), or null if it is none. */
export function readEntry(e) {
  if (!e || !Number.isFinite(e.id) || e.id <= 0 || !Object.hasOwn(APPROACH_STARTS, e.start) || !Object.hasOwn(SCENARIOS, e.wx) || !Number.isFinite(e.score)) return null;
  const out = { id: Math.round(e.id), start: e.start, wx: e.wx, at: e.at === 'alps' ? 'alps' : '', rwy: Object.hasOwn(RUNWAYS, e.rwy) ? e.rwy : '27', out: text(e.out, 20), head: text(e.head, 200),
    grade: /^[A-F]$/.test(e.grade) ? e.grade : '', score: num(e.score, 0, 100), secs: num(e.secs, 0, 1e6) || 0,
    to: num(e.to, 0, 100), ld: num(e.ld, 0, 100), tx: num(e.tx, 0, 100), sink: num(e.sink, -1e4, 1e4), dist: num(e.dist, -1e5, 1e5), off: num(e.off, -1e5, 1e5), ga: num(e.ga, 0, 99) || null };
  for (const flag of ['whole', 'gate', 'night', 'dusk', 'morning', 'winter', 'school', 'full', 'ap', 'fail', 'early', 'ok', 'toOk', 'ldOk', 'deb']) out[flag] = !!e[flag];
  return tidy(out);
}

/** What was flown, in words. */
export function flightName(e) {
  const s = APPROACH_STARTS[e.start];
  if (!s.ground) return s.name + (e.gate ? ', to the gate' : '');
  if (s.stand) return e.whole ? 'Gate to gate' : 'Gate to 3000 ft';
  return !e.whole ? 'Take-off' : e.gate ? 'Circuit, to the gate' : 'Circuit and landing';
}
/** What was particular about it. */
export function flightTags(e) {
  return [e.at === 'alps' && 'Innsbruck', e.winter && 'winter', e.morning && 'morning fog', e.school && 'Flight School', e.full && 'full procedures', e.fail && 'engine failure', e.ap && 'autopilot', e.ga && (e.ga === 1 ? 'go-around' : `${e.ga} go-arounds`), e.early && 'left early'].filter(Boolean);
}

// ------------------------------------------------------------------ what the flights add up to
// Best scores are the check rides': Flight School's instructor and flight director help with the flying.
const PART = { landing: (e) => (e.ldOk && !e.school ? e.ld : null), takeoff: (e) => (e.toOk && !e.school ? e.to : null) };
const best = (flights, value) => flights.reduce((b, e) => (value(e) !== null && value(e) !== undefined && (!b || value(e) > value(b)) ? e : b), null);
const smooth = (e) => (e.ldOk && !e.school && Number.isFinite(e.sink) ? -e.sink : null);

/** The flights that hold the best scores: { landing: { clear: entry, … }, takeoff: { … }, smoothest }. */
export function bests(flights) {
  const by = (part) => Object.fromEntries(Object.keys(SCENARIOS).map((wx) => [wx, best(flights.filter((e) => e.wx === wx), PART[part])]).filter(([, e]) => e));
  return { landing: by('landing'), takeoff: by('takeoff'), smoothest: best(flights, smooth) };
}
export function summary(flights) {
  const landings = flights.filter((e) => e.ld !== undefined);
  return { flights: flights.length, secs: flights.reduce((s, e) => s + e.secs, 0), landings: landings.length, safe: landings.filter((e) => e.ldOk).length,
    bestLanding: best(flights, PART.landing), smoothest: best(flights, smooth) };
}
/** The scores of one part ('landing' | 'takeoff') in order, each with the average of the last five: [{ e, score, ok, mean }]. */
export function trend(flights, part) {
  const key = part === 'takeoff' ? 'to' : 'ld', S = flights.filter((e) => e[key] !== undefined);
  return S.map((e, i) => { const last = S.slice(Math.max(0, i - 4), i + 1); return { e, score: e[key], ok: !!e[key + 'Ok'] || (part === 'takeoff' && e.out === 'rejected' && !!e.ok), mean: last.reduce((s, x) => s + x[key], 0) / last.length }; });
}

/** What a flight just added means for the book: [{ text, best }] for the results screen. */
export function news(flights, e) {
  const before = flights.filter((x) => x !== e), where = SCENARIOS[e.wx].name, lines = [];
  if (e.school) return [{ text: 'Best scores come from check rides.', best: false }];
  for (const [part, what] of [['landing', 'landing'], ['takeoff', 'take-off']]) {
    const now = PART[part](e); if (now === null || now === undefined) continue;
    const old = best(before.filter((x) => x.wx === e.wx), PART[part]), was = old && PART[part](old);
    if (!old) lines.push({ text: `Your first ${what} in ${where}: ${now} to beat`, best: true });
    else if (now > was) lines.push({ text: `Your best ${what} in ${where}: ${now} (was ${was})`, best: true });
    else lines.push({ text: `Your best ${what} in ${where} is ${was}`, best: false });
  }
  const old = best(before, smooth);
  if (smooth(e) !== null && old && smooth(e) > smooth(old)) lines.push({ text: `Your smoothest touchdown: ${e.sink} fpm (was ${old.sink})`, best: true });
  return lines;
}

// ------------------------------------------------------------------ a debrief, kept
/**
 * The recorded path with the samples that lie on a straight line between others left out: within
 * 1.5 m and 4 ft near the ground, 15 m and 20 ft above it. A quarter of an hour of samples every half
 * second comes down to one or two hundred, and the map looks the same.
 */
export function thin(S) {
  if (S.length < 3) return S.slice();
  // (where it comes into one of the map's views or leaves it, the samples either side stay)
  const views = (s) => (inProfile(s) ? 1 : 0) + (inRunwayView(s) ? 2 : 0), keep = new Set([0, S.length - 1]);
  let from = 0;
  for (let i = 1; i < S.length; i++) {
    const a = S[i - 1], b = S[i];
    if (a.kind !== b.kind || a.seg !== b.seg || views(a) !== views(b)) { keep.add(i - 1); keep.add(i); from = i; } else if (i - from >= 30) { keep.add(i); from = i; }
  }
  const split = (a, b) => {
    const A = S[a], B = S[b], dx = B.x - A.x, dz = B.z - A.z, L2 = dx * dx + dz * dz;
    let worst = 1, at = -1;
    for (let i = a + 1; i < b; i++) {
      const s = S[i], f = L2 ? Math.min(1, Math.max(0, ((s.x - A.x) * dx + (s.z - A.z) * dz) / L2)) : 0;
      const off = Math.hypot(s.x - A.x - f * dx, s.z - A.z - f * dz) / (s.aglFt < 300 ? 1.5 : 15), up = Math.abs(s.altFt - A.altFt - f * (B.altFt - A.altFt)) / (s.aglFt < 300 ? 4 : 20);
      if (Math.max(off, up) > worst) { worst = Math.max(off, up); at = i; }
    }
    if (at > 0) { keep.add(at); split(a, at); split(at, b); }
  };
  const ends = [...keep].sort((a, b) => a - b);
  for (let i = 1; i < ends.length; i++) split(ends[i - 1], ends[i]);
  return [...keep].sort((a, b) => a - b).map((i) => S[i]);
}

/** The results screen of a flight, small enough to keep: what it shows, and the map's path. */
export function packDebrief(result, path) {
  const r = (v, p = 1) => Math.round(v * p) / p;
  return { runway: RUNWAY.ident,
    result: { outcome: result.outcome, success: !!result.success, headline: result.headline, score: result.score, grade: result.grade, notes: result.notes || [],
      takeoff: !!result.takeoff, wholeFlight: !!result.wholeFlight, taxiIn: result.taxiIn ? { score: result.taxiIn.score } : null,
      items: result.items.map(({ label, value, points, max, note, ok }) => ({ label, value, points, max, note, ok: !!ok })) },
    path: { samples: thin(path.samples).map((s) => [r(s.x), r(s.z, 10), r(s.altFt), r(s.aglFt), KINDS.indexOf(s.kind), s.seg]),
      marks: path.marks.map((m) => ({ type: m.type, x: r(m.x), z: r(m.z, 10), altFt: r(m.altFt), text: m.text || '' })) } };
}
/** A kept debrief as the results screen and its map take it, or null if it is none (a copy comes from a file). */
export function readDebrief(d) {
  try {
    const R = d.result, P = d.path, n = (v) => (Number.isFinite(v) ? v : 0);
    if (!Object.hasOwn(RUNWAYS, d.runway) || !Number.isFinite(R.score)) return null;
    return { runway: d.runway,
      result: { outcome: text(R.outcome, 20), success: !!R.success, headline: text(R.headline, 200), score: num(R.score, 0, 100), grade: /^[A-F]$/.test(R.grade) ? R.grade : 'F', notes: R.notes.map((x) => text(x, 300)),
        takeoff: !!R.takeoff, wholeFlight: !!R.wholeFlight, taxiIn: R.taxiIn ? { score: Number.isFinite(R.taxiIn.score) ? R.taxiIn.score : null } : null,
        items: R.items.map((i) => ({ label: text(i.label, 80), value: text(i.value, 300), points: n(i.points), max: n(i.max), note: text(i.note, 500), ok: !!i.ok })) },
      path: { samples: P.samples.map(([x, z, altFt, aglFt, kind, seg]) => ({ x: n(x), z: n(z), altFt: n(altFt), aglFt: n(aglFt), kind: KINDS[kind] || KINDS[0], seg: n(seg) })),
        marks: P.marks.map((m) => ({ type: text(m.type, 20), x: n(m.x), z: n(m.z), altFt: n(m.altFt), text: text(m.text, 40) })) } };
  } catch (e) { return null; }
}

// ------------------------------------------------------------------ the book
export class Logbook {
  constructor(store = deviceStore, now = () => Date.now()) {
    this.store = store; this.now = now;
    this.flights = [];          // oldest first; the flight's number is its place
    this.kept = true;           // the last write was kept (false: this browser keeps nothing, the book lasts until the page closes)
    this.loose = new Map();     // debriefs that could not be kept
    this.load();
  }

  /** Read the book (again: another tab may have added to it). */
  load() {
    const raw = this.store.get(KEY);
    if (raw === null || raw === undefined) { this.flights = []; return; }
    try { this.flights = JSON.parse(raw).flights.map(readEntry).filter(Boolean).sort((a, b) => a.id - b.id); }
    catch (e) { this.store.set(KEY + '.unreadable', raw); this.flights = []; }   // (not written over: it may yet be repaired)
  }
  save() {
    const write = () => this.store.set(KEY, JSON.stringify({ v: 1, flights: this.flights.map((e) => (this.loose.has(e.id) ? { ...e, deb: undefined } : e)) }));
    this.kept = write();
    while (!this.kept && this.dropDebrief()) this.kept = write();
    return this.kept;
  }
  /** Make room: the oldest debrief goes, a best score's last. False when there is none left. */
  dropDebrief(spare = null) {
    const have = this.flights.filter((e) => e.deb && e !== spare && !this.loose.has(e.id)); if (!have.length) return false;
    const B = bests(this.flights), held = new Set([...Object.values(B.landing), ...Object.values(B.takeoff), B.smoothest]);
    const e = have.find((x) => !held.has(x)) || have[0];
    delete e.deb; this.store.remove(DEBRIEF + e.id);
    return true;
  }
  keepDebrief(e, d) {
    const t = JSON.stringify(d); e.deb = true;
    while (this.flights.filter((x) => x.deb).length > MAX_DEBRIEFS && this.dropDebrief(e));
    let ok = this.store.set(DEBRIEF + e.id, t);
    while (!ok && this.dropDebrief(e)) ok = this.store.set(DEBRIEF + e.id, t);
    if (!ok) this.loose.set(e.id, t);
  }

  /** Write down a flight that has ended. Returns { n, lines } for the results screen, or null: a demo is not the player's. */
  record(game, result, { early = false } = {}) {
    if (!result || !game.opts || game.opts.demo) return null;
    if (this.kept) this.load();
    const e = readEntry({ id: Math.max(this.now(), this.flights.length ? this.flights[this.flights.length - 1].id + 1 : 0), ...entryOf(game, result, { early }) });
    this.flights.push(e);
    this.keepDebrief(e, packDebrief(result, game.path));
    this.save();
    return { n: this.flights.length, lines: news(this.flights, e), kept: this.kept };
  }
  /** A flight's debrief, or null if it is no longer kept. */
  debrief(id) {
    const t = this.loose.get(id) || this.store.get(DEBRIEF + id);
    try { return t ? readDebrief(JSON.parse(t)) : null; } catch (e) { return null; }
  }

  /** The whole book as text, to keep somewhere else. */
  copy() {
    const debriefs = {};
    for (const e of this.flights) if (e.deb) { try { debriefs[e.id] = JSON.parse(this.loose.get(e.id) || this.store.get(DEBRIEF + e.id)); } catch (err) { /* gone */ } }
    return JSON.stringify({ is: '737 logbook', v: 1, flights: this.flights, debriefs });
  }
  /** Add a copy's flights to the book. Returns { added, known }; throws if the text is no logbook. */
  takeIn(t) {
    let c = null; try { c = JSON.parse(t); } catch (e) { /* below */ }
    if (!c || c.is !== '737 logbook' || !Array.isArray(c.flights)) throw new Error('That file is not a logbook.');
    if (this.kept) this.load();
    const have = new Set(this.flights.map((e) => e.id)), all = c.flights.map(readEntry).filter(Boolean), fresh = all.filter((e) => !have.has(e.id) && have.add(e.id));
    this.flights = [...this.flights, ...fresh].sort((a, b) => a.id - b.id);
    // (newest first: when they do not all fit, the oldest are left out)
    for (const e of [...fresh].reverse()) {
      const d = e.deb && c.debriefs && c.debriefs[e.id]; delete e.deb;
      if (d && readDebrief(d) && this.flights.filter((x) => x.deb).length < MAX_DEBRIEFS && this.store.set(DEBRIEF + e.id, JSON.stringify(d))) e.deb = true;
    }
    this.save();
    return { added: fresh.length, known: all.length - fresh.length };
  }
  erase() {
    for (const e of this.flights) if (e.deb) this.store.remove(DEBRIEF + e.id);
    this.store.remove(KEY); this.store.remove(KEY + '.unreadable'); this.flights = []; this.loose.clear();
  }
}
