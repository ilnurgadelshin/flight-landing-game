// What the demos' crews have in common on the ground (js/departure-pilot.js, js/arrival-pilot.js):
// taxiing along a route with the tiller, the thrust levers and the brakes, and working a flow of
// switches on the overhead panel. They move only what a player has.
//
// `crew` is what they work the flight through, from the rules (js/game.js):
//   departure()          the step the departure is at        takeoff()   the take-off's monitor
//   arrival()            the taxi in (js/taxi-in.js), or null
//   systems()            the full procedures' systems, or null
//   step()               the step control                    set(id, to) a panel switch
//   control(name, value) announces a control it moved       cleared(what) a controller has cleared it
//                        (js/atc.js Atc.cleared); always true without air traffic control
import { KTS, DEG } from './config.js';
import { TRAFFIC } from './traffic.js';
import { TAXI } from './taxi-route.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapDeg = (a) => ((a + 540) % 360 + 360) % 360 - 180;
const SWITCH_S = 1.2;          // s between two switches on the overhead panel

export class DemoCrew {
  constructor(aircraft, crew) {
    this.ac = aircraft; this.crew = crew;
    this.ground = true;        // it works the flight's steps too: the rules word its messages for a watcher
    this.t = 0; this.log = [];
    this.flow = null; this.flowI = 0; this.flowT = 0;
  }

  /** The controls it writes: the aircraft's, or the flight director's copy. */
  target() { return this.inputTarget || this.ac.input; }
  note(msg) { this.log.push({ t: this.t, msg }); }

  /**
   * Work a flow of panel switches one at a time: [switch, position (null: on), what must be true
   * first]. Returns true once it is done (at once without the systems).
   */
  runFlow(F, dt) {
    const sys = this.crew.systems(); if (!sys) return true;
    if (this.flow !== F) { this.flow = F; this.flowI = 0; this.flowT = 0; }
    if (this.flowI >= F.length) return true;
    this.flowT += dt;
    const [id, to = null, ready = null] = F[this.flowI];
    if (this.flowT < SWITCH_S || (ready && !ready(sys))) return false;
    if (to !== null || !sys.on(id)) this.crew.set(id, to);
    this.note(`${id} ${to || 'ON'}`);
    this.flowI++; this.flowT = 0;
    return this.flowI >= F.length;
  }

  /** Steer for a point ahead on the line, further ahead the faster it rolls. `i`: the nearest point. */
  steerAlong(route, i) {
    const st = this.ac.state, look = route[i].tight ? 9 : Math.max(12, st.groundSpeed * 3.5);
    let j = i; while (j < route.length - 1 && route[j].s - route[i].s < look) j++;
    const bearing = Math.atan2(route[j].x - st.x, -(route[j].z - st.z)) / DEG;
    this.target().yaw = clamp(wrapDeg(bearing - st.heading / DEG) * DEG * 2.2, -1, 1);
  }
  /** The speed (kt) for here: slowed for a turn from `before` metres ahead of it. */
  taxiSpeed(route, i, { straight = TAXI.straightKt, before = 60 } = {}) {
    let kt = straight;
    for (let k = i; k < route.length && route[k].s - route[i].s < before; k++) if (route[k].turn) kt = Math.min(kt, route[k].tight ? 3.8 : TAXI.turnKt);
    return kt;
  }
  /** Hold a taxi speed (kt): a little thrust to get there, then idle, and the brakes above it. */
  holdSpeed(want, dt, maxBrake = 0.45) {
    const inp = this.target(), kt = this.ac.state.groundSpeed / KTS;
    // no closer than a taxiway's spacing to an aircraft ahead
    const room = (this.crew.gap ? this.crew.gap() : Infinity) - TRAFFIC.spacingM - 8;
    if (room < 120) { want = Math.min(want, Math.sqrt(2 * 0.25 * Math.max(0, room)) / KTS); if (room <= 0) maxBrake = 0.8; }
    const lever = kt < want - 0.5 ? clamp(0.1 + (want - kt) * 0.04, 0, 0.35) : 0;
    inp.throttle += clamp(lever - inp.throttle, -0.3 * dt, 0.12 * dt);
    inp.brake = kt > want + 1.2 ? clamp((kt - want) * 0.12, 0, maxBrake) : 0;
    // waiting: stopped on the brakes with the nosewheel straight, not creeping on idle thrust
    if (want < 0.3 && kt < 3) { inp.throttle = 0; inp.brake = Math.max(inp.brake, 0.5); if (kt < 1) inp.yaw = 0; }
  }
}
