// Air traffic control: what the controllers and the crew say on the radio, when, and what the
// flight is cleared to do. Pure rules (no DOM, no sound): js/game.js asks it each step what is said
// and passes that on; js/presentation.js plays the recording and shows the words.
//
// Four people speak: ground, tower and the approach (or departure) controller, each with a voice of
// their own, and the pilot monitoring, who makes the calls and reads the clearances back in the
// voice of the flight deck's other callouts. The flying pilot only flies.
//
//   from the gate   push and start, on the pushback step · taxi to the holding point A5, once both
//                   engines run · over to the tower · line up and wait · cleared for take-off
//   in the air      over to departure · vectors round the circuit · the ILS · cleared to land
//   an arrival      the approach clearance, then the tower's with the wind
//   after landing   the exit, over to ground, the way to the stand
//   and             a go-around, a rejected take-off, an engine failure after V1
//   with traffic    the wait for an aircraft that is landing or taking off first; and the other
//                   aircraft's own calls (js/traffic.js), while the flight is on the tower's frequency
//
// PHRASES holds everything that can be said: the words spoken (`say`, numbers digit by digit, as
// they are recorded in audio/radio/ by tools/make-voice.py) and shown (`show`). The winds are the
// scenarios' own, so what is heard is what is flown. What is said differently with runway 09 in use has a
// phrase and a recording of its own, `<id>-09` (idFor): the rules know only the one name. So has what is said
// differently in the Alps (`-inn`): the airport's name, the heights, and vectors for every heading a wind may ask for.
import { SCENARIOS, RUNWAY, NM, FT, DEG, useRunway, scenarioFor } from './config.js';
import { LEGS as VALLEY, vector } from './alps/route.js';
import { ALPS } from './place.js';
import { TAXIWAY_CONNECTORS, connectorName } from './airport-layout.js';
import { TAXI_CONNECTOR_INDEX } from './taxi-route.js';

const DIGIT = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
const digits = (s) => String(s).split('').map((c) => (c === '.' ? 'decimal' : DIGIT[+c])).join(' ');
const pad3 = (n) => String(n).padStart(3, '0');
const CALLSIGN = { say: `Kestrel ${digits(421)}`, show: 'Kestrel 421' };
const FREQ = { tower: '118.3', ground: '121.7', departure: '124.9' };
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** Who speaks, as the subtitle names them. */
export const SPEAKERS = { ground: 'GROUND', tower: 'TOWER', approach: 'APPROACH', crew: 'CREW', falcon: 'FALCON 88', osprey: 'OSPREY 315', heron: 'HERON 62', merlin: 'MERLIN 74' };
/** The other aircraft's callsigns (js/traffic.js), and what each may be told. */
export const OTHERS = { falcon: ['Falcon', 88, ['takeoff']], osprey: ['Osprey', 315, ['land', 'exit', 'around']], heron: ['Heron', 62, ['takeoff']], merlin: ['Merlin', 74, ['land', 'exit', 'around']] };

/** A scenario's wind as the tower gives it. */
export function windReport(s) {
  const gust = s.gustKts ? s.windKts + s.gustKts : 0;
  return { say: `wind ${digits(pad3(s.windDirDeg))}, ${digits(s.windKts)} knots${gust ? `, gusting ${digits(gust)}` : ''}`, show: `wind ${pad3(s.windDirDeg)}/${s.windKts}${gust ? ` gusting ${gust}` : ''}` };
}

const height = (ft) => ({ say: [Math.floor(ft / 1000) && `${DIGIT[Math.floor(ft / 1000)]} thousand`, ft % 1000 && `${DIGIT[ft % 1000 / 100]} hundred`].filter(Boolean).join(' '), show: String(ft) });
/** Everything that can be said with the runway in use, at Westhaven or in the Alps. */
function phrases(alps) {
  const west = RUNWAY.dir > 0, RWY = { say: `runway ${digits(RUNWAY.ident)}`, show: `runway ${RUNWAY.ident}` };   // (landing to the west)
  // (the voice says the name as it is spelt here; as Innsbruck it would rhyme with luck)
  const P = {}, K = CALLSIGN, name = alps ? '[Innsbrook|Innsbruck]' : 'Westhaven', to = alps && west ? 4000 : 3000, alt = height(to);
  const H = west ? { crosswind: 180, downwind: 90, base: 360, intercept: 300 } : { crosswind: 360, downwind: 270, base: 180, intercept: 120 }, KTS = 180;
  // `text` is written once, with the parts that are spoken and shown differently as [spoken|shown]
  const add = (id, who, text) => { P[id] = { who, say: text.replace(/\[([^|\]]*)\|[^\]]*\]/g, '$1'), show: text.replace(/\[[^|\]]*\|([^\]]*)\]/g, '$1') }; };
  const two = (x) => `[${x.say}|${x.show}]`, both = (say, show) => `[${say}|${show}]`;
  const k = two(K), rwy = two(RWY), Rwy = `[${cap(RWY.say)}|${cap(RWY.show)}]`, f = (n) => both(digits(FREQ[n]), FREQ[n]), hdg = (n) => both(digits(pad3(n)), pad3(n)), ft = two(alt), ils = both('I L S', 'ILS');
  const via = both('Alpha', 'A'), exit = (i) => both(`Alpha ${DIGIT[i + 1]}`, connectorName(i)), last = exit(TAXI_CONNECTOR_INDEX);
  // the exits ahead of a landing, the terminal's side, and where one that turned round leaves (as does the traffic)
  const exits = TAXIWAY_CONNECTORS.map((c, i) => i).filter((i) => i !== TAXI_CONNECTOR_INDEX), side = west ? 'left' : 'right', usual = west ? 1 : TAXIWAY_CONNECTORS.length - 2;
  // ---- the gate and the taxi out
  add('push-ask', 'crew', `${name} Ground, ${k}, stand ${both('four', '4')}, request push and start.`);
  add('push', 'ground', `${k}, push and start approved, face ${west ? 'east' : 'west'}.`);
  add('push-read', 'crew', `Push and start approved, face ${west ? 'east' : 'west'}, ${k}.`);
  add('taxi-ask', 'crew', `Ground, ${k}, request taxi.`);
  add('taxi', 'ground', `${k}, taxi to holding point ${last}, ${rwy}, via ${via}.`);
  add('taxi-read', 'crew', `Holding point ${last}, ${rwy}, via ${via}, ${k}.`);
  add('to-tower', 'ground', `${k}, contact Tower, ${f('tower')}.`);
  add('to-tower-read', 'crew', `${both(cap(digits(FREQ.tower)), FREQ.tower)}, ${k}.`);
  add('ready', 'crew', `${name} Tower, ${k}, approaching ${last}, ready for departure.`);
  add('lineup', 'tower', `${k}, ${rwy}, line up and wait.`);
  add('lineup-read', 'crew', `${Rwy}, line up and wait, ${k}.`);
  add('takeoff-read', 'crew', `${Rwy}, cleared for take-off, ${k}.`);
  add('land-read', 'crew', `${Rwy}, cleared to land, ${k}.`);
  for (const id of Object.keys(SCENARIOS)) {
    const s = scenarioFor(id), w = two(windReport(s));
    add(`takeoff-${s.id}`, 'tower', `${k}, ${w}, ${rwy}, cleared for take-off.`);
    add(`land-${s.id}`, 'tower', `${k}, ${w}, ${rwy}, cleared to land.`);
  }
  add('stopping', 'crew', `Tower, ${k}, stopping.`);
  add('stopping-ok', 'tower', `${k}, roger. Do you require assistance?`);
  // ---- behind and between the other aircraft
  add('taxi-behind', 'ground', `${k}, follow the Airbus ahead, taxi to holding point ${last}, ${rwy}, via ${via}.`);
  add('taxi-behind-read', 'crew', `Behind the Airbus, holding point ${last}, ${rwy}, via ${via}, ${k}.`);
  add('hold-final', 'tower', `${k}, hold short of ${rwy}, traffic is landing.`);
  add('hold-ahead', 'tower', `${k}, hold short of ${rwy}, one departure ahead.`);
  add('hold-read', 'crew', `Holding short, ${rwy}, ${k}.`);
  add('continue', 'tower', `${k}, continue approach, number two. Traffic ahead is landing.`);
  add('continue-read', 'crew', `Continue approach, number two, ${k}.`);
  add('order-around', 'tower', `${k}, go around. I say again, go around. Traffic on the runway.`);
  for (const [id, [name, number, may]] of Object.entries(OTHERS)) {
    const o = both(`${name} ${digits(number)}`, `${name} ${number}`), pair = (what, ask, read) => { if (may.includes(what)) { add(`${id}-${what}`, 'tower', `${o}, ${ask}.`); add(`${id}-${what}-read`, id, `${read}, ${o}.`); } };
    pair('takeoff', `${rwy}, cleared for take-off`, `Cleared for take-off, ${rwy}`);
    pair('land', `${rwy}, cleared to land`, `Cleared to land, ${rwy}`);
    pair('exit', `vacate ${side} at ${exit(usual)}, contact Ground, ${f('ground')}`, `${cap(side)} at ${exit(usual)}, ${f('ground')}`);
    pair('around', `go around, the runway is not clear`, 'Going around');
  }
  // ---- in the air
  add('to-departure', 'tower', `${k}, contact Departure, ${f('departure')}. Good day.`);
  add('to-departure-read', 'crew', `${both(cap(digits(FREQ.departure)), FREQ.departure)}, ${k}. Good day.`);
  add('mayday', 'crew', `Mayday, mayday, mayday, ${k}, engine failure, maintaining runway heading.`);
  add('mayday-ok', 'tower', `${k}, roger your mayday. Climb and maintain ${ft}. The runway is yours when you are ready.`);
  const valley = alps && west;              // (its vectors: below, with their headings)
  if (!valley) {
    add('crosswind', 'approach', `${k}, radar contact. Turn left heading ${hdg(H.crosswind)}, climb and maintain ${ft}.`);
    add('crosswind-read', 'crew', `Left heading ${hdg(H.crosswind)}, climbing ${ft}, ${k}.`);
    add('downwind', 'approach', `${k}, turn left heading ${hdg(H.downwind)}, maintain ${ft}, speed ${both(digits(KTS), KTS)} knots.`);
    add('downwind-read', 'crew', `Left heading ${hdg(H.downwind)}, speed ${both(digits(KTS), KTS)}, ${k}.`);
    add('base', 'approach', `${k}, turn left heading ${hdg(H.base)}.`);
    add('base-read', 'crew', `Left heading ${hdg(H.base)}, ${k}.`);
    add('intercept', 'approach', `${k}, turn left heading ${hdg(H.intercept)}, maintain ${ft} until established, cleared ${ils} approach ${rwy}.`);
    add('intercept-read', 'crew', `Left heading ${hdg(H.intercept)}, cleared ${ils} ${rwy}, ${k}.`);
  }
  if (valley) for (const [leg, l] of Object.entries(VALLEY)) for (let h = l.may ? l.may[0] : 1; l.may && h <= l.may[1]; h += 10) {
    // the ways through the valley, for each heading its winds may ask for
    const a = two(height(l.altFt)), turn = l.turn ? `turn ${l.turn} heading ${hdg(h)}` : `fly heading ${hdg(h)}`, back = `${l.turn ? cap(l.turn) + ' heading' : 'Heading'} ${hdg(h)}`, kts = both(digits(170), 170);
    const [ask, read] = {
      crosswind: [`radar contact. ${cap(turn)}, climb and maintain ${a}`, `${back}, climbing ${a}`], downwind: [`${turn}, continue climb ${a}`, `${back}, climbing ${a}`],
      valley: [`${turn}, maintain ${a}, speed ${kts} knots`, `${back}, speed ${kts}`], base: [turn, back],
      intercept: [`${turn}, maintain ${a} until established, cleared ${ils} approach ${rwy}`, `${back}, cleared ${ils} ${rwy}`],
      arrival: [`${name} Approach, radar contact. ${cap(turn)}, descend and maintain ${a}, expect the ${ils} ${rwy}`, `${back}, descending ${a}, expecting the ${ils} ${rwy}`],
      join: [`${turn}, descend and maintain ${a} until established, cleared ${ils} approach ${rwy}`, `${back}, descending ${a}, cleared ${ils} ${rwy}`],
    }[leg];
    add(`${leg}-${pad3(h)}`, 'approach', `${k}, ${ask}.`); add(`${leg}-${pad3(h)}-read`, 'crew', `${read}, ${k}.`);
  }
  add('descend', 'approach', `${k}, ${name} Approach, radar contact. Descend and maintain ${ft}, expect the ${ils} ${rwy}.`);
  add('descend-read', 'crew', `Descending ${ft}, expecting the ${ils} ${rwy}, ${k}.`);
  add('approach', 'approach', `${k}, cleared ${ils} approach ${rwy}. Contact Tower, ${f('tower')}.`);
  add('approach-read', 'crew', `Cleared ${ils} ${rwy}, ${f('tower')}, ${k}.`);
  add('inbound', 'crew', `${name} Tower, ${k}, ${ils} ${rwy}.`);
  add('around', 'crew', `${k}, going around.`);
  add('around-ok', 'tower', `${k}, roger. Fly runway heading, climb and maintain ${ft}${alps && west ? '. Left turn over the city follows' : ''}.`);
  add('around-read', 'crew', `Runway heading, climbing ${ft}, ${k}.`);
  // ---- after the landing
  exits.forEach((i) => {
    add(`exit-${connectorName(i)}`, 'tower', `${k}, vacate ${side} at ${exit(i)}. When clear, contact Ground, ${f('ground')}.`);
    add(`exit-${connectorName(i)}-read`, 'crew', `${cap(side)} at ${exit(i)}, then ${f('ground')}, ${k}.`);
  });
  add('backtrack', 'tower', `${k}, turn around on the runway, backtrack, and vacate at ${exit(usual)}.`);
  add('backtrack-read', 'crew', `Backtrack, vacate at ${exit(usual)}, ${k}.`);
  add('clear', 'crew', `${name} Ground, ${k}, clear of ${rwy}.`);
  add('stand', 'ground', `${k}, taxi to stand ${both('four', '4')} via ${via}.`);
  add('stand-read', 'crew', `Stand ${both('four', '4')} via ${via}, ${k}.`);
  add('stand-across', 'ground', `${k}, cross ${via}, taxi to stand ${both('four', '4')}.`);
  add('stand-across-read', 'crew', `Cross ${via}, stand ${both('four', '4')}, ${k}.`);
  return P;
}
// what is said in each place with each runway: the id the rules use → the one its recording has
const SPOKEN = {};
/** All that is recorded: { id: { who, say, show } }. */
export const ALL_PHRASES = (() => {
  const was = RUNWAY.ident, P = {};
  for (const [alps, runway] of [[false, '27'], [false, '09'], [true, '27'], [true, '09']]) {
    useRunway(runway); const map = SPOKEN[runway + (alps ? '-inn' : '')] = {};
    for (const [id, p] of Object.entries(phrases(alps))) {
      const own = id + (runway === '09' ? '-09' : '') + (alps ? '-inn' : '');
      map[id] = [id, `${id}-09`, `${id}-inn`].find((n) => P[n] && P[n].show === p.show && P[n].who === p.who) || own; P[map[id]] ||= p;
    }
  }
  useRunway(was); return P;
})();
const spoken = (runway = RUNWAY.ident) => SPOKEN[runway + (ALPS ? '-inn' : '')];
/** Everything that can be said here. */
export const PHRASES = Object.fromEntries(['27', '09'].flatMap((r) => Object.values(spoken(r))).map((id) => [id, ALL_PHRASES[id]]));
/** The recordings a flight on a runway may need (`wind`, a scenario's: of the vectors only those it may ask for). */
export const recorded = (runway, wind = null) => [...new Set(Object.entries(spoken(runway)).filter(([id]) => {
  const v = /^([a-z]+)-(\d{3})(-read)?$/.exec(id); if (!v || !wind || !VALLEY[v[1]]) return true;
  return Math.abs(vector(v[1], null, wind.windDirDeg, wind.windKts) - v[2]) <= (VALLEY[v[1]].to ? 10 : 0);
}).map(([, key]) => key))];
/** The phrase for this with the runway in use. */
export const idFor = (id) => spoken()[id] || id;
/** The name the rules know a phrase by. */
const nameOf = (id) => id.replace(/(-09)?(-inn)?$/, '');

/** About how long a phrase takes to say (s). The recordings are within a second of it (test/atc.test.mjs). */
export const spokenSeconds = (id) => 0.35 + ALL_PHRASES[id].say.length / 16.4;

const GAP = { reply: 1, read: 0.5 };   // s before a controller answers, and before the crew reads back

export const ATC = {
  landNm: 7,             // the landing clearance comes from here in
  approachNm: 14,        // a long approach is cleared for the ILS here
  handoffFt: 1200,       // over to departure
  maydayFt: 400,         // an engine failure is reported from here, once the aircraft is under control
  towerX: 700,           // m along taxiway A towards the runway's end: over to the tower
  readyX: 1290,          // and here ready for departure
};

/** The clearances a flight needs, by the words on the message line when it acts without one. */
export class Atc {
  /** @param flight { scenarioId, start (config.js APPROACH_STARTS) } */
  constructor({ scenarioId, start }) {
    this.scenarioId = scenarioId; this.start = start;
    this.t = 0; this.queue = []; this.now = null; this.nextAt = 0;
    this.said = new Set();           // exchanges begun: each once, unless it is allowed again
    this.cleared = { push: false, taxi: false, lineup: false, takeoff: false, land: false };
    this.exit = null; this.leg = null; this.around = false;
    this.history = [];               // { t, id }: for the tests and the debrief
  }

  /**
   * Begin an exchange: phrase ids in the order they are said, a controller's one of them giving the
   * clearance `gives`. `urgent`: what was still waiting to be said is dropped.
   */
  exchange(name, ids, { wait = 1, gives = null, urgent = false } = {}) {
    if (this.said.has(name)) return false;
    this.said.add(name);
    if (urgent) this.queue.length = 0;
    ids.map(idFor).forEach((id, i) => this.queue.push({ id, gap: i === 0 ? wait : PHRASES[id].who === 'crew' ? GAP.read : GAP.reply, from: i === 0 ? this.t : 0, gives: PHRASES[id].who !== 'crew' ? gives : null }));
    return true;
  }
  /** The crew asks to push back (the step control at the gate). Returns whether that was new. */
  askPush() { return this.exchange('push', ['push-ask', 'push', 'push-read'], { wait: 0.2, gives: 'push' }); }

  /** Which frequency the flight is on: the other aircraft are heard on the tower's only. */
  get onTower() {
    const S = this.said, name = (h) => nameOf(h.id), last = [...this.history].reverse().find((h) => ['to-tower-read', 'to-departure-read', 'intercept-read', 'approach-read', 'inbound', 'clear'].includes(name(h)));
    if (last) return !['to-departure-read', 'clear'].includes(name(last));
    return !!this.start.lineUp || (!this.start.ground && !S.has('descend') && !S.has('approach'));
  }
  /** Another aircraft's exchange with the tower: heard if the frequency is this flight's own, and free. */
  overhear(ids) {
    if (this.quiet || !this.onTower || this.busy) return false;
    ids.map(idFor).forEach((id, i) => this.queue.push({ id, gap: i ? GAP.read : 0.3, from: this.t, gives: null }));
    return true;
  }

  /** Someone is speaking, or about to. */
  get busy() { return !!this.now || this.queue.length > 0; }

  /**
   * One step. `f` is the flight as the controllers see it: { st, departure, takeoff, leg (the circuit's,
   * or null), goingAround, arrival (js/taxi-in.js TaxiIn, or null) }. Returns what happened:
   * { type: 'said', id, who, say, show } as a transmission begins, { type: 'cleared', what } as a
   * clearance has been given.
   */
  update(dt, f) {
    this.t += dt;
    this.listen(f);
    const out = [];
    if (this.now && this.t >= this.now.end) {
      const g = this.now.gives; this.now = null; this.nextAt = this.t;
      if (g && !this.cleared[g]) { this.cleared[g] = true; out.push({ type: 'cleared', what: g }); }
    }
    if (!this.now && this.queue.length && this.t >= Math.max(this.nextAt, this.queue[0].from) + this.queue[0].gap) {
      const q = this.queue.shift(), p = PHRASES[q.id];
      this.now = Object.assign(q, { end: this.t + spokenSeconds(q.id) }); this.history.push({ t: this.t, id: q.id });
      out.push({ type: 'said', id: q.id, who: p.who, say: p.say, show: p.show });
    }
    return out;
  }

  /** What the flight has come to that needs saying. */
  listen(f) {
    const st = f.st, d = f.departure, T = f.takeoff, sc = this.scenarioId, aglFt = st.agl / FT;
    const started = !!T && T.started, rejected = started && !!T.rec.rejected, failed = st.engineFailed.some(Boolean), traffic = f.traffic || null;
    this.quiet = (started && !T.done && aglFt < 500) || (!st.onGround && !d && aglFt < 500) || (st.onGround && st.groundSpeed > 30);   // the crew's own business
    if (d && !started) this.departing(d, st, traffic);
    // the roll and the climb
    if (rejected) this.exchange('stopping', ['stopping', 'stopping-ok'], { wait: 2, urgent: true });
    if (started && !st.onGround && !T.done && !rejected) {
      if (failed) { if (aglFt > ATC.maydayFt) this.exchange('mayday', ['mayday', 'mayday-ok'], { urgent: true }); }
      else if (aglFt > ATC.handoffFt) this.exchange('to-departure', ['to-departure', 'to-departure-read']);
    }
    // vectors, as each leg of the circuit begins (a second circuit after a go-around has them again)
    if (f.leg !== this.leg) {
      this.leg = f.leg;
      if (f.leg && f.leg !== 'climb' && f.leg !== 'established') {
        const id = spoken()[f.leg] ? f.leg : `${f.leg}-${pad3(f.hdg)}`;            // (between mountains the heading depends on the wind)
        this.said.delete(f.leg); this.exchange(f.leg, [id, `${id}-read`], { wait: 0.4 }); if (f.leg === 'join') this.said.add('intercept');   // (cleared for the ILS with it)
      }
    }
    // a go-around: the landing clearance has gone with it
    if (f.goingAround !== this.around) {
      this.around = f.goingAround;
      if (this.around) { this.cleared.land = false; for (const n of ['land', 'around', 'approach', 'continue', 'order']) this.said.delete(n); this.exchange('around', ['around', 'around-ok', 'around-read'], { wait: 1.5, urgent: true }); }
    }
    this.arriving(f, st, sc, traffic);
    if (f.arrival) this.taxiingIn(f.arrival, st);
  }

  departing(d, st, traffic) {
    const taxiing = d.phase === 'taxi', on = st.onGround && st.surface === 'runway' && Math.abs(st.z) < 8 && Math.abs(st.heading / DEG - RUNWAY.headingDeg) < 12;
    // both engines run and the tug has gone (or the brake is off already): the way to the runway
    if ((d.phase === 'ready' && !(traffic && traffic.blocksTaxi)) || taxiing) { const id = traffic && traffic.lead ? 'taxi-behind' : 'taxi'; this.exchange('taxi', ['taxi-ask', id, `${id}-read`], { wait: 1.5, gives: 'taxi' }); }
    const u = RUNWAY.dir * st.x;                      // m along taxiway A, towards the end in use
    if (taxiing && u > ATC.towerX && st.z < 160) this.exchange('to-tower', ['to-tower', 'to-tower-read']);
    if (taxiing && u > ATC.readyX && st.z < 160 && !this.said.has('lineup')) {
      const why = traffic ? traffic.holdFor : '', first = this.said.has('hold') ? [] : ['ready'];
      if (why) this.exchange('hold', ['ready', `hold-${why}`, 'hold-read']);
      else this.exchange('lineup', [...first, 'lineup', 'lineup-read'], { gives: 'lineup' });
    }
    // lined up: at the end of the taxi, or as the flight begins
    if (d.phase === 'lineup' || d.phase === 'cleared') { this.cleared.push = this.cleared.taxi = this.cleared.lineup = true; }
    if (on && this.cleared.lineup && !(traffic && !traffic.canTakeOff)) this.exchange('takeoff', [`takeoff-${this.scenarioId}`, 'takeoff-read'], { wait: d.phase === 'taxi' ? 1 : 1.5, gives: 'takeoff' });
  }

  arriving(f, st, sc, traffic) {
    if (st.onGround || f.goingAround || (f.departure && !(f.takeoff && f.takeoff.done))) return;
    const nm = st.distToThreshold / NM, aligned = Math.abs(((st.heading / DEG - RUNWAY.headingDeg + 540) % 360) - 180) < 45 && Math.abs(st.lateralOffset) < 900;
    if (f.leg && f.leg !== 'established') return;
    // an approach that began far out: down first, then the ILS; nearer, the ILS at once. (After a
    // circuit the ILS clearance came with the last vector.)
    if (!f.departure && !this.said.has('intercept')) {
      if (nm > ATC.approachNm) this.exchange('descend', ['descend', 'descend-read'], { wait: 2 });
      else if (nm > ATC.landNm) this.exchange('approach', ['approach', 'approach-read'], { wait: 2 });
    }
    if (nm > 0.4 && nm < ATC.landNm && aligned && !this.said.has('land')) {
      // number two: the clearance comes when the one ahead has left the runway
      const first = this.said.has('continue') ? [] : ['inbound'];
      if (!traffic || traffic.canLand && traffic.finalNm() > nm) this.exchange('land', [...first, `land-${sc}`, 'land-read'], { wait: 1.5, gives: 'land' });
      else this.exchange('continue', ['inbound', 'continue', 'continue-read'], { wait: 1.5 });
    }
    if (traffic && nm > 0 && nm < 0.6 && !traffic.canLand) this.exchange('order', ['order-around'], { wait: 0, urgent: true });
  }

  taxiingIn(a, st) {
    const onRunway = Math.abs(st.z) < RUNWAY.width / 2;
    if (a.phase === 'runway' && onRunway && this.exit !== a.exitName + a.turnRound) {
      const first = this.exit === null; this.exit = a.exitName + a.turnRound;
      const id = a.turnRound ? 'backtrack' : `exit-${a.exitName}`;
      this.said.delete('exit'); this.exchange('exit', [id, `${id}-read`], { wait: first ? 2.5 : 1, urgent: true });
    }
    if (a.phase === 'taxi') { const id = TAXIWAY_CONNECTORS[a.exit] === 0 ? 'stand-across' : 'stand'; this.exchange('stand', ['clear', id, `${id}-read`], { wait: 1.5 }); }
  }

  /** The words for a flight that goes ahead without its clearance, or '' when it has it. */
  missing(what) { return this.cleared[what] ? '' : { taxi: 'WAIT FOR THE TAXI CLEARANCE', lineup: `HOLD SHORT OF RUNWAY ${RUNWAY.ident} — wait for the clearance`, takeoff: 'NOT YET CLEARED FOR TAKE-OFF' }[what] || ''; }
}
export { CALLSIGN };
