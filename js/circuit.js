// Radar vectors round the left-hand circuit back to the ILS, for a pilot flying it by hand after
// a take-off: the same legs the autoland flies after a go-around and the chart draws (js/nav.js
// MISSED). Each leg is a heading, an altitude and a speed to fly, given as the last one ends.
import { RUNWAY } from './config.js';
import { MISSED, nextLeg, legVector } from './nav.js';
import { ALPS } from './place.js';

const LEGS = ['crosswind', 'downwind', 'base', 'intercept', 'established'], pad = (h) => String(h).padStart(3, '0');

export class CircuitGuide {
  /** @param wind { windDirDeg, windKts } what the headings make good @param leg 'arrival': up the valley to the runway, not round a circuit */
  constructor(wind = null, leg = null) { this.wind = wind; this.arrival = leg === 'arrival'; this.leg = leg; this.set(legVector(leg, wind)); }
  set(v) { this.hdg = v.hdg; this.altFt = v.altFt; this.speedKts = v.speedKts; }

  get done() { return this.leg === 'established'; }
  /** The last vector: cleared for the approach. */
  get closing() { return this.leg === 'intercept' || this.leg === 'join'; }

  /** What the controller says for a leg. */
  text(leg = this.leg) {
    const H = MISSED.headings, alt = MISSED.altFt;
    if (ALPS && leg !== 'established' && leg) {
      const v = leg === this.leg ? { ...legVector(leg, this.wind), hdg: this.hdg } : legVector(leg, this.wind), to = `${v.turn ? `TURN ${v.turn.toUpperCase()} ` : ''}HEADING ${pad(v.hdg)}`;
      return { arrival: `${to}, DESCEND AND MAINTAIN ${v.altFt}`, join: `${to}, DESCEND AND MAINTAIN ${v.altFt}, CLEARED ILS RUNWAY ${RUNWAY.ident}`, crosswind: `${to}, CLIMB AND MAINTAIN ${v.altFt}`,
        base: `${to}, MAINTAIN ${v.altFt}`, intercept: `${to}, CLEARED ILS RUNWAY ${RUNWAY.ident}`, downwind: `${to}, MAINTAIN ${v.altFt}` }[leg] || `${to}, MAINTAIN ${v.altFt}, ${v.speedKts} KNOTS`;
    }
    return {
      crosswind: `TURN LEFT HEADING ${H.crosswind}, CLIMB AND MAINTAIN ${alt}`,
      downwind: `TURN LEFT HEADING ${String(H.downwind).padStart(3, '0')}, MAINTAIN ${alt}, ${MISSED.speedKts} KNOTS`,
      base: `TURN LEFT HEADING ${H.base}, MAINTAIN ${alt}`,
      intercept: `TURN LEFT HEADING ${H.intercept}, CLEARED ILS RUNWAY ${RUNWAY.ident}`,
      established: `ESTABLISHED ON THE LOCALIZER — RUNWAY ${RUNWAY.ident}, CLEARED TO LAND`,
    }[leg] || '';
  }

  /**
   * One step. Returns the new leg's name on the step it begins (its vector is then spoken), or null.
   */
  update(st) {
    if (this.done) return null;
    const next = nextLeg(this.leg, st); if (!next) return null;
    this.leg = next;
    this.set(next === 'established' ? { hdg: RUNWAY.headingDeg, altFt: this.altFt, speedKts: this.speedKts } : legVector(next, this.wind, st));
    return next;
  }
}

export { LEGS as CIRCUIT_LEGS };
