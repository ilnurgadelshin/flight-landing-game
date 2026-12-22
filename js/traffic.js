// The other aircraft at the airport: up to four airliners that push back, taxi, take off, land and
// park, and that the player meets: one taxiing ahead to the runway, one landing while the player holds
// short of it, one landing ahead on the approach, one waiting at the holding point. Pure rules (no
// DOM, no Three.js, no sound). js/game.js steps them; js/world/traffic-view.js draws them; the tower
// (js/atc.js) clears the player by what they leave free, and the player hears some of their calls.
//
// They move on rails: along the same taxi routes as the player, down the glidepath and along the
// runway, with an airliner's speeds. What starts each of them is something the player does, not a
// clock, so that they meet whatever time the player takes; and none waits for another in a circle:
//   from the gate    Falcon 88 (stand 5) pushes back with the player, taxis ahead and takes off;
//                    Osprey 315 lands behind it, while the player waits, and parks on stand 2
//   on the runway    Osprey 315 is just turning off; Heron 62 waits at the holding point
//   an approach      Osprey 315 lands ahead of the player; Heron 62 waits for the runway, and has it
//   (or the end of   once the player has left it. (After a circuit from the gate the one landing
//    a circuit)      ahead is Merlin 74, for stand 5.)
// An aircraft on final goes around if the runway is not free when it gets there.
import { RUNWAY, NM, DEG } from './config.js';
import { TAXIWAY_CONNECTORS, TAXIWAY_Z } from './airport-layout.js';
import { TAXI, TAXI_CONNECTOR, routeThrough } from './taxi-route.js';
import { LANE_Z, TAXI_IN_STAND } from './taxi-in.js';

export const standX = (i) => -320 + i * 160;     // the five stands (js/world/scenery-models.js)
const STAND_Z = TAXI_IN_STAND.z, TAN3 = Math.tan(RUNWAY.glideslopeDeg * DEG), THR = RUNWAY.thresholdX;
const EXIT = 1;                                  // the traffic leaves the runway at A2
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => { a %= 2 * Math.PI; return a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a; };

/** The aircraft, and what each is. */
export const FLEET = { falcon: 'A320', osprey: 'B737', heron: 'A320', merlin: 'B737' };

export const TRAFFIC = {
  pushMs: 1.5, taxiMs: 7.5, turnMs: 4.2, exitMs: 6,       // m/s on the ground
  finalMs: 71,                                            // m/s down the glidepath
  rollAccel: 1.9, rotateMs: 74, climbMs: 82, climbRate: 11,
  behindNm: 6.2,                                          // the landing aircraft is this far ahead of the player
  behindDepartureNm: 7.6,                                 // and this far out as the player taxies up behind a departure
  lineUpNm: 3.6,                                          // nobody lines up with an aircraft this close on final
  enterNm: 2.7,                                           // nor does the traffic (it rolls at once)
  aroundM: 1300,                                          // from the threshold: the runway not free, it goes around
  spacingM: 62,                                           // between two aircraft on a taxiway, centre to centre
  half: { length: 18.5, span: 16.5 },                     // m, for collisions: a little inside the real outline
};

/** The way in from the exit to a stand (index). */
function toStand(i) {
  const x = standX(i), ax = 0, cx = TAXIWAY_CONNECTORS[EXIT];
  return [[cx, TAXIWAY_Z], [ax, TAXIWAY_Z], ...(x === ax ? [] : [[ax, LANE_Z], [x, LANE_Z]]), [x, STAND_Z]];
}

class Airliner {
  constructor(id, type) {
    this.id = id; this.type = type; this.phase = 'parked';
    this.x = 0; this.y = 0; this.z = 0; this.heading = 0; this.pitch = 0; this.v = 0; this.vs = 0;
    this.gear = true; this.path = null; this.s = 0; this.i = 0; this.t = 0; this.called = new Set();
  }
  get airborne() { return this.y > 0.5; }
  /** On the runway, or not yet clear of it. */
  get onRunway() { return !this.airborne && Math.abs(this.z) < 45 && Math.abs(this.x) < 1560 && this.phase !== 'hold'; }
  to(phase) { this.phase = phase; this.t = 0; }

  follow(path, s = 0) { this.path = path; this.s = s; this.i = 0; this.place(); }
  /** Where the path has it, nose along it (pushed back: against it). */
  place() {
    const P = this.path; while (this.i < P.length - 2 && P[this.i + 1].s <= this.s) this.i++;
    const a = P[this.i], b = P[this.i + 1], k = clamp((this.s - a.s) / Math.max(b.s - a.s, 1e-6), 0, 1);
    this.x = a.x + (b.x - a.x) * k; this.z = a.z + (b.z - a.z) * k;
    const c = P[Math.min(this.i + 2, P.length - 1)], h0 = Math.atan2(b.x - a.x, -(b.z - a.z)), h1 = this.i + 2 < P.length ? Math.atan2(c.x - b.x, -(c.z - b.z)) : h0;
    this.heading = h0 + wrap(h1 - h0) * k + (this.phase === 'push' ? Math.PI : 0);
  }
  get left() { return this.path[this.path.length - 1].s - this.s; }
  /** Along the path towards a speed, stopping within `stop` metres. Returns whether it stands there. */
  drive(dt, want, stop = Infinity) {
    const v = Math.min(want, Math.sqrt(2 * 0.7 * Math.max(0, stop - 0.3)));
    this.v += clamp(v - this.v, -1.6 * dt, 0.6 * dt); if (this.v < 0.02 && v < 0.02) this.v = 0;
    this.s = Math.min(this.s + this.v * dt, this.path[this.path.length - 1].s); this.place();
    return stop < 0.8 && this.v < 0.4;
  }
  /** The taxi speed for here: slower from 45 m before a turn. */
  taxiSpeed() { for (let k = this.i; k < this.path.length && this.path[k].s - this.s < 45; k++) if (this.path[k].turn) return TRAFFIC.turnMs; return TRAFFIC.taxiMs; }
}

/** The height of the wheels (m) at x on the way down to runway 27: the glidepath, then a flare. */
export function glideHeight(x) {
  const x6 = THR + (6 - RUNWAY.thresholdCrossingHeight) / TAN3;
  return x >= x6 ? RUNWAY.thresholdCrossingHeight + (x - THR) * TAN3 : Math.max(0, 6.25 * Math.exp((x - x6) * TAN3 / 6) - 0.25);
}

/** The smallest distance (m) between two segments on the ground plane, each { x, z, dx, dz } about its middle. */
function segmentGap(a, b) {
  let best = Infinity;
  const point = (px, pz, s) => { const L = s.dx * s.dx + s.dz * s.dz, t = clamp(((px - s.x) * s.dx + (pz - s.z) * s.dz) / L, -1, 1); return Math.hypot(px - s.x - s.dx * t, pz - s.z - s.dz * t); };
  const cross = a.dx * b.dz - a.dz * b.dx;
  if (Math.abs(cross) > 1e-9) { const ex = b.x - a.x, ez = b.z - a.z, t = (ex * b.dz - ez * b.dx) / cross, u = (ex * a.dz - ez * a.dx) / cross; if (Math.abs(t) <= 1 && Math.abs(u) <= 1) return 0; }
  for (const k of [-1, 1]) best = Math.min(best, point(a.x + a.dx * k, a.z + a.dz * k, b), point(b.x + b.dx * k, b.z + b.dz * k, a));
  return best;
}
const outline = (x, z, heading) => { const fx = Math.sin(heading), fz = -Math.cos(heading), H = TRAFFIC.half; return [{ x, z, dx: fx * H.length, dz: fz * H.length }, { x: x - fx * 2, z: z - fz * 2, dx: -fz * H.span, dz: fx * H.span }]; };

export class Traffic {
  /** @param flight { start (config.js), whole (it flies the circuit too), radio (a tower clears the player for each thing by itself) } */
  constructor({ start, whole = false, radio = true }) {
    this.radio = radio; this.kind = start.stand ? 'gate' : start.ground ? 'runway' : 'approach';
    this.whole = whole; this.start = start; this.t = 0;
    this.list = []; this.landed = 0; this.playerWasUp = false;
    // the stands the traffic leaves or comes to: no parked airliner drawn there
    this.emptyStands = this.kind === 'gate' ? [1, 4] : whole ? [1, 4] : [1];
    if (this.kind === 'gate') { const f = this.add('falcon'); f.x = standX(4); f.z = STAND_Z; f.heading = Math.PI; }
    if (this.kind === 'runway') { const o = this.add('osprey'); o.follow(this.wayIn(1, TAXIWAY_CONNECTORS[EXIT] + 60)); while (o.z < (radio ? 21 : 48)) { o.s += 0.5; o.place(); } o.v = TRAFFIC.exitMs; o.to('taxiin'); o.stand = 1; this.landed = 1; }
    if (this.kind !== 'gate') this.waiting();
  }

  add(id) { const a = new Airliner(id, FLEET[id]); this.list.push(a); return a; }
  get(id) { return this.list.find((a) => a.id === id); }
  wayIn(stand, x) { return routeThrough([[x, 0], [TAXIWAY_CONNECTORS[EXIT], 0], ...toStand(stand)]); }
  wayOut(x, z) { return routeThrough([...(z > 200 ? [[x, LANE_Z], [standX(4) + 100, LANE_Z], [standX(4) + 100, TAXIWAY_Z]] : [[x, TAXIWAY_Z]]), [TAXI_CONNECTOR, TAXIWAY_Z], [TAXI_CONNECTOR, 0], [TAXI_CONNECTOR - 120, 0]]); }

  /** Heron 62, at the holding point. */
  waiting() {
    if (this.get('heron')) return;
    const h = this.add('heron'); h.follow(this.wayOut(1200, TAXIWAY_Z)); h.sHold = this.holdS(h); h.s = h.sHold; h.i = 0; h.place(); h.to('hold');
  }
  /** Where on its path an aircraft stops short of the runway. */
  holdS(a) { return a.path.find((p) => Math.abs(p.x - TAXI_CONNECTOR) < 1 && p.z <= TAXI.holdZ + 21).s; }

  /** An aircraft landing `nm` ahead of the threshold; a negative distance: as far on in its landing as that. */
  arrive(id, stand, nm) {
    const a = this.add(id); a.stand = stand; a.v = TRAFFIC.finalMs; a.heading = RUNWAY.headingDeg * DEG; this.landed++;
    a.x = THR + Math.max(nm, 0.3) * NM; a.y = glideHeight(a.x); a.to('final');
    for (let t = Math.min(0, nm - 0.3) * NM / TRAFFIC.finalMs; t < 0; t += 0.05) this.step(a, 0.05, null, []);
    return a;
  }

  // ------------------------------------------------------------------ what they leave free
  /** The nearest aircraft on final (nm from the threshold), Infinity without one. */
  finalNm() { return Math.min(Infinity, ...this.list.filter((a) => a.phase === 'final' && a.x > THR - 100).map((a) => (a.x - THR) / NM)); }
  /** Someone is on the runway: landing, turning off, lining up, or not yet well off it on a take-off. */
  runwayBusy(except = null) { return this.list.some((a) => a !== except && (a.onRunway || a.phase === 'roll' || (a.phase === 'climb' && a.y < 45) || (a.phase === 'final' && a.x <= THR - 100))); }

  /** Why the player may not line up yet: 'final' (an aircraft is landing), 'ahead' (one is to take off first), '' (it may). */
  get holdFor() {
    // (one still taxiing counts while it is nearer the runway than the player: who comes first goes first)
    const p = this.player, ahead = (a) => a.phase === 'taxi' ? !p || a.x > p.x + 5 || a.z < p.z - 20 : ['hold', 'lineup', 'ready'].includes(a.phase);
    if (this.list.some((a) => (a.id === 'falcon' && a.x > 1000 && ahead(a)) || (a.phase === 'roll' && a.x > 700))) return 'ahead';
    if (this.finalNm() < TRAFFIC.lineUpNm || this.list.some((a) => a.phase === 'final' && a.x <= THR - 100 && a.x > 1250)) return 'final';
    // (without a tower to clear the take-off separately: until the runway is free for it)
    return !this.radio && this.runwayBusy() ? 'final' : '';
  }
  get canLineUp() { return !this.holdFor; }
  get canTakeOff() { return !this.runwayBusy() && this.finalNm() > 2; }
  get canLand() { return !this.runwayBusy(); }
  /** One is being pushed back across the player's way out: the taxi waits for it. */
  get blocksTaxi() { return this.list.some((a) => a.phase === 'push' || a.phase === 'ready-to-taxi'); }
  /** One is taxiing out ahead of the player. */
  get lead() { return this.list.some((a) => a.id === 'falcon' && ['taxi', 'hold'].includes(a.phase)); }
  /** Those in the air, as the navigation display shows them. */
  get airborne() { return this.list.filter((a) => a.airborne); }
  /** Where each of them is, for the replay. */
  snapshot() { return this.list.map(({ id, type, phase, x, y, z, heading, pitch, gear }) => ({ id, type, phase, x, y, z, heading, pitch, gear })); }

  /** The nearest aircraft ahead of the player on the ground (m, centre to centre), Infinity without one. */
  gap(st) {
    let best = Infinity;
    for (const a of this.list) {
      if (a.airborne || a.phase === 'parked') continue;
      const dx = a.x - st.x, dz = a.z - st.z, d = Math.hypot(dx, dz);
      if (d < 260 && Math.abs(wrap(Math.atan2(dx, -dz) - st.heading)) < 35 * DEG) best = Math.min(best, d);
    }
    return best;
  }
  /** The aircraft the player has run into, or null. */
  hit(st) {
    const mine = outline(st.x, st.z, st.heading);
    return this.list.find((a) => Math.abs(a.y - st.agl) < 7 && Math.hypot(a.x - st.x, a.z - st.z) < 42 && outline(a.x, a.z, a.heading).some((s) => mine.some((m) => segmentGap(s, m) < 2))) || null;
  }

  // ------------------------------------------------------------------ the flight goes on
  /**
   * One step. `f`: { st (the player's state), departure, leg (the circuit's, or null), arrival
   * (js/taxi-in.js, or null) }. Returns the calls to be overheard: arrays of phrase ids (js/atc.js).
   */
  update(dt, f) {
    this.t += dt; const calls = [], st = this.player = f.st;
    if (!st.onGround) this.playerWasUp = true;
    this.begin(f);
    for (const a of this.list) this.step(a, dt, f, calls);
    this.list = this.list.filter((a) => !(a.airborne && (a.x < -14000 || a.y > 1300)));
    return calls;
  }

  /** What the player has come to that sets the next of them going. */
  begin(f) {
    const st = f.st, d = f.departure, falcon = this.get('falcon'), nm = st.distToThreshold / NM;
    if (falcon && falcon.phase === 'parked' && !falcon.left_ && d && d.phase !== 'gate') { falcon.left_ = true; falcon.follow(routeThrough([[standX(4), STAND_Z], [standX(4), LANE_Z], [standX(4) - 52, LANE_Z]])); falcon.to('push'); falcon.place(); }
    // the landing behind it, so that it comes down as the player waits
    if (this.kind === 'gate' && !this.landed && this.taxiedUp(f) && (!falcon || falcon.phase !== 'taxi' || falcon.x > 1000)) this.arrive('osprey', 1, TRAFFIC.behindDepartureNm);
    // on an approach, or back from the circuit: one ahead
    if (f.leg === 'intercept') this.turnedIn = true;
    const inbound = !st.onGround && (this.kind === 'approach' ? this.landed < 1 : this.whole && this.turnedIn && !this.second);
    if (inbound && nm < 11 && nm > 0) {
      if (this.kind === 'approach') this.arrive('osprey', 1, nm - (nm < 5 ? 5.4 : TRAFFIC.behindNm));
      else { this.second = true; this.arrive('merlin', 4, nm - TRAFFIC.behindNm); }
    }
    if (this.kind === 'gate' && this.whole && f.leg === 'downwind') this.waiting();
  }

  /** The player is on its way along taxiway A to the runway. */
  taxiedUp(f) { return !!f.departure && f.departure.phase === 'taxi' && f.st.x > 650 && f.st.z < 160; }

  /** The player keeps the runway: on it, lined up or lining up, or about to land on it. */
  playerHasRunway(f) {
    const st = f.st, d = f.departure;
    if (st.onGround) return (Math.abs(st.z) < 45 && Math.abs(st.x) < 1560) || (Math.abs(st.x - TAXI_CONNECTOR) < 25 && st.z < TAXI.holdZ + 5) || (!!d && ['lineup', 'cleared'].includes(d.phase) && !this.playerWasUp);
    const nm = st.distToThreshold / NM, aligned = Math.abs(wrap(st.heading - RUNWAY.headingDeg * DEG)) < 0.8 && Math.abs(st.lateralOffset) < 1500;
    return aligned && nm > -1.7 && nm < 6 && (st.vs < 2 || st.agl < 60);
  }

  step(a, dt, f, calls) {
    a.t += dt; const T = TRAFFIC, say = (key, ...ids) => { if (!a.called.has(key)) { a.called.add(key); if (f) calls.push(ids); } };
    switch (a.phase) {
      case 'push':
        if (a.drive(dt, T.pushMs, a.left)) a.to('ready-to-taxi');
        break;
      case 'ready-to-taxi':
        if (a.t > 12) { a.v = 0;   // (the tug has driven clear)
          a.to('taxi'); a.follow(this.wayOut(a.x, a.z)); a.sHold = this.holdS(a); }
        break;
      case 'taxi': {
        const stop = Math.min(a.sHold - a.s, this.clearAhead(a, f));
        if (this.mayEnter(a, f) && a.sHold - a.s < 40) this.enter(a, say);
        else if (a.drive(dt, a.taxiSpeed(), stop) && a.sHold - a.s < 1) a.to('hold');
        break;
      }
      case 'hold': if (a.t > 1.5 && this.mayEnter(a, f)) this.enter(a, say); break;
      case 'lineup': if (a.drive(dt, a.taxiSpeed(), a.left)) a.to('ready'); break;
      case 'ready': if (a.t > 2) { a.v = 0; a.to('roll'); } break;
      case 'roll':
        a.heading = RUNWAY.headingDeg * DEG; a.z = 0; a.v += T.rollAccel * dt; a.x -= a.v * dt;
        if (a.v > T.rotateMs) a.pitch = Math.min(8 * DEG, a.pitch + 2.6 * DEG * dt);
        if (a.pitch >= 7.9 * DEG) a.to('climb');
        break;
      case 'climb': case 'around':
        a.v = Math.min(T.climbMs, a.v + 0.8 * dt); a.vs = Math.min(T.climbRate, a.vs + (a.phase === 'around' ? 3.5 : 2.4) * dt); a.y = Math.max(0, a.y + a.vs * dt); a.x -= a.v * dt;
        a.pitch = Math.min(12 * DEG, a.pitch + 1.2 * DEG * dt); if (a.t > 6) a.gear = false;
        break;
      case 'final': {
        a.x -= a.v * dt; const y = glideHeight(a.x), flaring = a.x < THR - 100; a.vs = (y - a.y) / dt; a.y = y;
        a.pitch += clamp((flaring ? 4.5 : 2.5) * DEG - a.pitch, -DEG * dt, DEG * dt);
        if (a.x - THR < 2.6 * NM) say('land', `${a.id}-land`, `${a.id}-land-read`);
        if (f && a.x - THR < T.aroundM && a.x > THR - 100 && (this.runwayBusy(a) || this.playerHasRunway(Object.assign({}, f, { st: f.st.onGround ? f.st : { onGround: true, x: 1e5, z: 1e5 } })))) { say('around', `${a.id}-around`, `${a.id}-around-read`); a.to('around'); this.wentAround = a.id; break; }
        if (a.y <= 0) {
          a.y = 0; a.vs = 0; a.to('rollout');
          const x0 = a.x, turn = TAXIWAY_CONNECTORS[EXIT] + TAXI.radius; a.follow(this.wayIn(a.stand, x0)); a.decel = (a.v * a.v - T.exitMs * T.exitMs) / (2 * (x0 - turn - 5));
        }
        break;
      }
      case 'rollout': {
        a.pitch = Math.max(0, a.pitch - 1.6 * DEG * dt);
        const toTurn = a.x - TAXIWAY_CONNECTORS[EXIT] - TAXI.radius;
        a.v = a.z > 0.5 ? T.exitMs : Math.max(T.exitMs, Math.sqrt(T.exitMs * T.exitMs + 2 * a.decel * Math.max(0, toTurn - 5)));
        a.s += a.v * dt; a.place();
        if (a.v < 25) say('exit', `${a.id}-exit`, `${a.id}-exit-read`);
        if (a.z > 60) a.to('taxiin');
        break;
      }
      case 'taxiin': if (a.drive(dt, a.z < 60 ? T.exitMs : a.taxiSpeed(), Math.min(a.left, this.clearAhead(a, f)))  && a.left < 1) { a.v = 0; a.to('parked'); } break;
      default: break;
    }
  }

  enter(a, say) { say('takeoff', `${a.id}-takeoff`, `${a.id}-takeoff-read`); a.to('lineup'); }
  /** The runway is free for an aircraft at the holding point: nobody on it, nobody close on final, not the player's turn. */
  mayEnter(a, f) {
    if (!f || this.runwayBusy(a) || this.finalNm() < TRAFFIC.enterNm || this.playerHasRunway(f)) return false;
    // the one taxiing out ahead takes off as the player comes along the taxiway, however long that takes
    if (a.id === 'falcon') return this.playerWasUp || this.taxiedUp(f);
    // the one at the holding point as the flight begins lets the player go, or land, first
    return a.id !== 'heron' || (this.kind === 'runway' ? this.playerWasUp && f.st.agl > 300 : !!f.arrival && f.arrival.phase !== 'runway');
  }
  /** Metres along its path to where it must stop behind something in the way: another aircraft, or the player. */
  clearAhead(a, f) {
    const others = this.list.filter((b) => b !== a && !b.airborne && b.phase !== 'parked').map((b) => [b.x, b.z]);
    if (f && f.st.onGround) others.push([f.st.x, f.st.z]);
    let stop = Infinity;
    for (let k = a.i; k < a.path.length && a.path[k].s - a.s < 150; k += 2) for (const [x, z] of others) if (Math.hypot(a.path[k].x - x, a.path[k].z - z) < 20 && a.path[k].s - a.s > 8) stop = Math.min(stop, a.path[k].s - a.s - TRAFFIC.spacingM + 10);
    return stop;
  }
}
