// The other aircraft (js/traffic.js) in Node: they keep to the pavement, to the runway one at a time
// and clear of each other and of the player; the player waits for them and lands behind them; and
// what happens when somebody does not.
//   node test/traffic.test.mjs [part]     (part: gate, arrive, wrong; all of them without one)
import { Game } from '../js/game.js';
import { Traffic, TRAFFIC, FLEET, glideHeight, standX } from '../js/traffic.js';
import { OTHERS, PHRASES } from '../js/atc.js';
import { TERRAIN } from '../js/physics/terrain.js';
import { ndModel } from '../js/nd.js';
import { APPROACH_STARTS, RUNWAY, NM, DEG, KTS } from '../js/config.js';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };
const only = process.argv[2], part = (name) => !only || only === name;
const DT = 1 / 30, onRunway = (p, agl) => agl < 1 && Math.abs(p.z) < RUNWAY.width / 2 && Math.abs(p.x) < RUNWAY.length / 2;

/** A flight with the others about, measured as it goes. */
function rig(opts = {}) {
  const player = { grab: false, update() {}, idle() {}, grabbing() { return this.grab; } };
  const g = new Game({ player }), R = { g, air: [], msgs: [], phases: {}, together: '', near: Infinity, between: Infinity, jump: 0, turn: 0, why: [] };
  g.on('radio', (e) => { if (e.id) R.air.push({ t: g.time, id: e.id, who: e.who, alt: g.sim.state.agl }); }); g.on('message', (m) => { if (m.text) R.msgs.push(m.text); });
  g.start({ mode: 'game', scenarioId: 'clear', startId: 'gate', seed: 7, sound: false, atc: true, traffic: true, ...opts });
  const last = new Map();
  R.fly = (s, stop = null) => {
    for (let t = 0; t < s && g.state !== 'finished'; t += DT) {
      g.update(DT); const T = g.traffic, st = g.sim.state;
      if (T) {
        const on = T.list.filter((a) => onRunway(a, a.y)).map((a) => a.id); if (onRunway(st, st.agl)) on.push('player');
        // one lining up behind another that has just left the ground, or is turning off, is as it should be: two rolling is not
        const rolling = [...T.list.filter((a) => onRunway(a, a.y) && a.v > 30).map((a) => a.id), ...(onRunway(st, st.agl) && st.groundSpeed > 30 ? ['player'] : [])];
        if (rolling.length && on.length > 1 && !R.together) R.together = `${on.join(' and ')} at ${g.time.toFixed(0)} s`;
        for (const a of T.list) {
          (R.phases[a.id] ||= []).at(-1) === a.phase || R.phases[a.id].push(a.phase);
          R.near = Math.min(R.near, Math.hypot(a.x - st.x, a.y - st.agl, a.z - st.z));
          for (const b of T.list) if (b !== a) R.between = Math.min(R.between, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
          const p = last.get(a); if (p) { R.jump = Math.max(R.jump, Math.hypot(a.x - p.x, a.y - p.y, a.z - p.z) / DT - Math.max(a.v, p.v) - Math.abs(a.vs)); R.turn = Math.max(R.turn, Math.abs(Math.atan2(Math.sin(a.heading - p.heading), Math.cos(a.heading - p.heading))) / DT / DEG); }
          last.set(a, { x: a.x, y: a.y, z: a.z, v: a.v, heading: a.heading });
        }
        const why = g.ctx.departure && g.ctx.departure.holdFor || ''; if (R.why.at(-1) !== why) R.why.push(why);
      }
      if (stop && stop(g)) return true;
    }
    return false;
  };
  R.ids = () => R.air.map((a) => a.id).join();
  return R;
}
const smooth = (R) => R.jump < 0.6 && R.turn < 30, apart = (R) => !R.together && R.near > 45 && R.between > 45;
const facts = (R) => `player ${R.near.toFixed(0)} m, each other ${R.between === Infinity ? '-' : R.between.toFixed(0)} m${R.together ? `, ${R.together}` : ''}`;

if (part('gate')) {
  console.log('\n[T1] What they are');
  {
    const T = new Traffic({ start: APPROACH_STARTS.gate, whole: true }), off = [];
    for (const path of [T.wayOut(268, 295), T.wayOut(1200, 135), T.wayIn(1, 1200), T.wayIn(4, 1200)]) for (const p of path) for (const [dx, dz] of [[3.6, 0], [-3.6, 0], [0, 3.6], [0, -3.6]]) if (TERRAIN.surfaceAt(p.x + dx, p.z + dz) === 'grass') off.push(`${p.x.toFixed(0)},${p.z.toFixed(0)}`);
    check('every way they taxi is on the pavement, wheels and all', !off.length, off.slice(0, 4).join(' '));
    check('each has its callsign, and the calls for what it does', Object.keys(FLEET).every((id) => OTHERS[id] && OTHERS[id][2].every((w) => PHRASES[`${id}-${w}`] && PHRASES[`${id}-${w}-read`].who === id)));
    const h = [3 * NM, 0, -300, -600].map((d) => glideHeight(RUNWAY.thresholdX + d));
    check('down the 3° glidepath, over the threshold at 50 ft, and a flare', Math.abs(h[0] - 3 * NM * Math.tan(3 * DEG) - 15.24) < 0.3 && Math.abs(h[1] - 15.24) < 0.3 && h[2] > 0 && h[2] < 4 && h[3] === 0, h.map((x) => x.toFixed(1)).join(', '));
    check('the stands they use have no parked airliner on them, and none is the player\'s', T.emptyStands.join() === '1,4' && !T.emptyStands.includes(APPROACH_STARTS.gate.stand.index) && standX(3) === APPROACH_STARTS.gate.stand.x);
  }

  console.log('\n[T2] From the gate, and round the circuit');
  {
    const R = rig({ wholeFlight: true, demo: true }), g = R.g; R.fly(2600);
    check('one leaves the next stand and takes off ahead', R.phases.falcon.join() === 'parked,push,ready-to-taxi,taxi,lineup,ready,roll,climb', R.phases.falcon.join());
    check('one lands while the player waits, and parks', R.phases.osprey.join() === 'final,rollout,taxiin,parked', R.phases.osprey.join());
    check('after the circuit one lands ahead, and the one at the holding point goes once the runway is left', R.phases.merlin.join() === 'final,rollout,taxiin,parked' && R.phases.heron.join().startsWith('hold,lineup,ready,roll'), `${R.phases.merlin.join()}; ${R.phases.heron.join()}`);
    check('the player waits first for the departure, then for the landing', R.why.join().includes('ahead,final,'), R.why.join());
    check('told to follow the one ahead, to hold short, to go on as number two', ['taxi-behind', 'hold-ahead', 'hold-read', 'continue', 'land-clear'].every((id) => R.air.some((a) => a.id === id)) && /hold-read.*lineup,lineup-read.*takeoff-clear/.test(R.ids()) && /continue,continue-read.*land-clear/.test(R.ids()));
    check('one on the runway at a time, everybody clear of everybody', apart(R), facts(R));
    check('they move as aircraft do: no jumps, no pirouettes', smooth(R), `${R.jump.toFixed(2)} m/s, ${R.turn.toFixed(0)}°/s`);
    check('the flight is graded as without them', g.result && g.result.success && g.result.score >= 95 && !g.result.notes.length && !g.ctx.goArounds, g.result && g.result.headline);
    const others = R.air.filter((a) => FLEET[a.who] || new RegExp(`^(${Object.keys(FLEET).join('|')})-`).test(a.id)), at = (id) => R.air.findIndex((a) => a.id === id);
    check('they are heard on the tower\'s frequency only', others.length >= 6 && others.every((a) => { const i = R.air.indexOf(a); return (i > at('to-tower-read') && i < at('to-departure-read')) || (i > at('intercept-read') && i < at('clear')); }), `${others.length} calls`);
  }
  {
    const R = rig({ demo: true, atc: false }), g = R.g; R.fly(900);
    check('without the controllers it waits all the same, and the screen says for what', R.msgs.some((m) => /HOLD SHORT OF RUNWAY 27 — the aircraft ahead/.test(m)) && R.msgs.some((m) => /HOLD SHORT OF RUNWAY 27 — an aircraft is landing/.test(m)) && apart(R) && g.result && g.result.score >= 95 && !R.air.length, facts(R));
    // a player who takes a long time, and one who is at the runway first
    const L = rig(), l = L.g, f = l.traffic.get('falcon'); l.ctx.departure.phase = 'push'; L.fly(500);
    const waited = f.phase === 'hold'; l.ctx.departure.phase = 'taxi'; l.pushback = null;
    const put = (g, x, z, headingDeg) => { const ac = g.sim.aircraft; ac.input.parkingBrake = false; ac.place({ x, z, y: 3.35, headingDeg, iasKts: 0, flapIndex: 2, gearDown: true, throttle: 0, onGround: true }); ac.input.brake = 1; };
    put(l, 700, 135, 90); L.fly(4);
    check('however long the player takes, the departure ahead and the landing are still to come', waited && f.phase === 'lineup' && l.traffic.get('osprey').phase === 'final');
    const F = rig(), q = F.g, b = q.traffic.get('falcon'); q.ctx.departure.phase = 'taxi'; q.pushback = null; q.atc.said.add('taxi'); q.atc.cleared.taxi = true; put(q, 1450, 92, 0);
    b.follow(q.traffic.wayOut(1200, 135)); b.sHold = q.traffic.holdS(b); b.to('taxi'); F.fly(200, () => q.atc.cleared.lineup || q.traffic.runwayBusy()); const first = q.atc.cleared.lineup; F.fly(40);
    check('the player at the holding point first is not told to wait for the one behind, which stops behind', q.traffic.landed === 1 && F.why.join() !== 'ahead' && !/hold-ahead/.test(F.ids()) && b.phase === 'taxi' && b.v < 0.3 && F.near > 45, `${first ? 'cleared' : 'waits for the landing'}, ${F.near.toFixed(0)} m`);
    const O = rig({ demo: true, traffic: false }); O.fly(700);
    check('switched off there is nobody, and no wait', !O.g.traffic && !/hold|behind/.test(O.ids()) && O.g.result && O.g.result.success);
  }
}

if (part('arrive')) {
  console.log('\n[T3] Landing behind one, in every weather and from every start');
  for (const startId of ['short', 'standard', 'full']) {
    const bad = [], seen = [];
    for (const scenarioId of ['clear', 'tailwind', 'crosswind', 'storm']) {
      const R = rig({ startId, scenarioId, demo: true, taxiIn: true }), g = R.g; R.fly(1600);
      const told = R.msgs.some((m) => /an aircraft is on the runway/.test(m)); seen.push(R.near.toFixed(0));
      if (!apart(R) || !smooth(R) || told || g.traffic.wentAround || !g.result || !g.result.success) bad.push(`${scenarioId}: ${facts(R)} told ${told} ${g.traffic.wentAround || ''} ${g.result && g.result.headline}`);
    }
    check(`${startId}: the one ahead is off the runway in time, and nobody comes near`, !bad.length, bad.join('; ') || `nearest ${seen.join(', ')} m`);
  }
  {
    const R = rig({ startId: 'runway', wholeFlight: true, taxiIn: true, demo: true }), g = R.g; R.fly(1700);
    check('from the runway: cleared once the last landing has turned off, then round to the gate', apart(R) && g.result && g.result.success && g.result.score >= 95 && R.phases.osprey.join() === 'taxiin,parked', facts(R));
  }
  {
    // on the navigation display
    const R = rig({ startId: 'standard', demo: true }), g = R.g; R.fly(30); const st = g.sim.state, m = ndModel(st, g.efis, g.ndOpts()), o = g.traffic.get('osprey');
    check('the navigation display shows it: where it is, below, descending', m.traffic.length === 1 && m.traffic[0].rel === Math.round((o.y - st.agl) / 0.3048 / 100) && m.traffic[0].rel < 0 && m.traffic[0].trend === -1 && Math.abs(m.traffic[0].x - 256) < 12, JSON.stringify(m.traffic[0]));
  }
}

if (part('wrong')) {
  console.log('\n[T4] When somebody does not wait');
  const place = (g, o) => { const ac = g.sim.aircraft; g.pushback = null; if (ac.input.parkingBrake) ac.input.parkingBrake = false; ac.place({ y: 3.35, iasKts: 0, flapIndex: 2, gearDown: true, throttle: 0, onGround: true, ...o }); ac.tillerAssist = true; };
  {
    const R = rig(), g = R.g; g.ctx.departure.phase = 'taxi'; place(g, { x: 1450, z: 84, headingDeg: 0 }); g.sim.aircraft.input.throttle = 0.4;
    g.traffic.list = []; g.traffic.arrive('osprey', 1, 2); R.fly(14); g.sim.aircraft.input.throttle = 0; g.sim.aircraft.input.brake = 1; R.fly(50);
    check('the player on the runway: the one on final goes around', g.traffic.wentAround === 'osprey' && R.near > 60 && !g.sim.aircraft.damage.destroyed, `passes ${R.near.toFixed(0)} m away`);
    check('and the player is told: hold short', g.ctx.departure.incursion && R.msgs.some((m) => /HOLD SHORT/.test(m)), R.msgs.filter((m) => /HOLD/.test(m)).join('; '));
  }
  {
    const R = rig(), g = R.g; g.ctx.departure.phase = 'taxi'; place(g, { x: 800, z: 135, headingDeg: 90 });
    const f = g.traffic.get('falcon'); f.follow(g.traffic.wayOut(870, 135)); f.sHold = g.traffic.holdS(f); f.v = 0; f.to('stuck');
    g.sim.aircraft.input.throttle = 0.45; R.fly(60, () => g.sim.aircraft.damage.destroyed); R.fly(5);
    check('taxied into one: told to slow down, and the flight ends there', R.msgs.some((m) => /AIRCRAFT AHEAD/.test(m)) && g.result && !g.result.success && /Collision with another aircraft/.test(g.result.headline), g.result && g.result.headline);
  }
  {
    // the runway kept busy: one that has stopped on it
    const block = (R) => { const T = R.g.traffic; T.list = []; T.landed = 1; const o = T.add('osprey'); o.follow(T.wayIn(1, -600)); o.v = 0; o.to('stuck'); return o; };
    const R = rig({ startId: 'short' }), g = R.g; g.engageAutopilot({ goAround: false }); block(R); let ordered = 0;
    R.fly(200, () => { if (!ordered && R.ids().includes('order-around')) ordered = g.sim.state.distToThreshold; return g.sim.state.onGround; });
    check('the runway not free: no clearance, and on short final the tower orders a go-around', !g.atc.cleared.land && /continue/.test(R.ids()) && ordered > 0 && ordered < 0.7 * NM, `at ${(ordered / NM).toFixed(2)} nm`);
    R.fly(150); check('landed all the same: noted in the debrief', g.result && g.result.notes.some((n) => /another aircraft was on the runway/.test(n)), g.result && `${g.result.headline}; ${g.result.notes.join('; ')}`);
    const L = rig({ startId: 'short' }), l = L.g; l.engageAutopilot({ goAround: false }); const gone = block(L);
    L.fly(200, () => l.ctx.toldAround); L.fly(3); l.traffic.list = l.traffic.list.filter((a) => a !== gone); L.fly(150);
    check('the runway free again before the touchdown: nothing to note', L.msgs.some((m) => /GO AROUND — an aircraft is on the runway/.test(m)) && l.result && l.result.success && !l.result.notes.length, l.result && l.result.headline);
    const D = rig({ startId: 'short', demo: true }), d = D.g, o = block(D); D.fly(200, () => d.ctx.goArounds > 0);
    check('the autoland goes around for it', d.ctx.goArounds === 1 && D.msgs.some((m) => /AUTOLAND GO-AROUND — an aircraft is on the runway/.test(m)) && d.sim.state.agl > 15, `at ${(d.sim.state.agl / 0.3048).toFixed(0)} ft`);
    d.traffic.list = d.traffic.list.filter((a) => a !== o); D.fly(1500);
    check('and lands the next time', d.result && d.result.success, d.result && d.result.headline);
  }
  {
    const R = rig({ startId: 'standard', demo: true }), g = R.g; R.fly(8); g.action('reposition'); const T = g.traffic;
    check('repositioned, they start again too', T.t < 1 && T.list.length <= 2, `${T.t.toFixed(1)} s, ${T.list.map((a) => `${a.id} ${a.phase}`).join()}`); R.fly(500);
    check('and the approach goes as before', g.result && g.result.success && apart(R), facts(R));
    const S = rig({ startId: 'short', demo: true }); S.fly(120); const s = S.g.replay.at(-1).traffic;
    check('the replay has them, each moment', Array.isArray(s) && s.length === S.g.traffic.list.length && s.every((a) => a.id && Number.isFinite(a.x) && a.phase) && JSON.stringify(S.g.replay[0].traffic) !== JSON.stringify(s));
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
