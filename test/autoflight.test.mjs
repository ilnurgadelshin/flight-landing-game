// The player's autopilot (js/autoflight.js) in Node: switching it on and off, how well it flies what is
// set, the ILS, a go-around, one engine, a whole flight as the controllers ask, and what it leaves to the pilot.
//   node test/autoflight.test.mjs [part]     (part: panel, fly, land; all of them without one)
import { Game } from '../js/game.js';
import { AUTOFLIGHT } from '../js/autoflight.js';
import { Autopilot, windAdditive } from '../js/autopilot.js';
import { FT, DEG, NM, SCENARIOS, AIRCRAFT as AC } from '../js/config.js';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };
const only = process.argv[2], part = (n) => !only || only === n, FPM = 0.00508, wrap = (d) => ((d + 540) % 360 + 360) % 360 - 180;

function rig(opts = {}) {
  const player = { steer: false, yaw: 0, throttle: null, update(dt, inp) { inp.pitch = this.steer ? 0.1 : 0; inp.roll = 0; inp.yaw = this.yaw; if (this.throttle !== null) { inp.throttle = this.throttle; this.throttle = null; } }, idle() {}, grabbing() { return false; }, steering() { return this.steer; } };
  const g = new Game({ player }), R = { g, player, msgs: [], news: [] };
  g.on('message', (m) => { if (m.text) R.msgs.push(m.text); }); g.on('autoflight', (e) => R.news.push(e));
  g.start({ mode: 'game', scenarioId: 'clear', startId: 'standard', seed: 7, sound: false, atc: true, ...opts });
  Object.defineProperties(R, { st: { get: () => g.sim.state }, inp: { get: () => g.sim.aircraft.input }, af: { get: () => g.controls.autoflight }, ft: { get: () => g.sim.state.alt / FT }, hdg: { get: () => g.sim.state.heading / DEG } });
  R.fly = (s, each = null) => { for (let t = 0; t < s && g.state !== 'finished'; t += 1 / 30) { g.update(1 / 30); if (each && each(g.sim.state)) return true; } return false; };
  R.turn = (what, by, n = 1) => { for (let i = 0; i < n; i++) g.action('mcp', { what, by }); };
  return R;
}

if (part('panel')) {
  console.log('\n[F1] On and off');
  {
    const R = rig({ startId: 'full' }), g = R.g; R.fly(2); const p0 = R.st.pitch; g.action('autopilot');
    check('it keeps the heading and the altitude it finds, and brings the autothrottle', R.af.engaged && R.af.hdg === 270 && R.af.alt === 7000 && R.af.fma.roll === 'HDG SEL' && R.af.fma.pitch === 'ALT HOLD' && g.controls.autothrottle.engaged && R.news.at(-1).on, R.msgs.at(-1));
    R.fly(20); const p1 = R.st.pitch, v1 = R.st.vs; g.action('autopilot'); let dp = 0; R.fly(5, (s) => { dp = Math.max(dp, Math.abs(s.pitch - p1) / DEG); return false; });
    check('switched off, the nose stays where it was with nobody holding it', !R.af.engaged && dp < 0.3 && Math.abs(v1) < 0.3 && Math.abs(p1 - p0) < 3 * DEG && R.news.at(-1).on === false && !R.news.at(-1).warn, `${dp.toFixed(2)}°`);
    check('and the autothrottle goes on, at the flaps\' own speed', g.controls.autothrottle.engaged && g.controls.autothrottle.selected === null);
    g.action('autopilot'); R.fly(1); R.player.steer = true; R.fly(0.2);
    check('the stick takes over at once', !R.af.engaged && R.inp.pitch === 0.1 && /you have control/.test(R.msgs.at(-1)));
    R.player.steer = false; g.action('autopilot'); R.player.yaw = 0.2; R.fly(1); check('the pedals do not, and still work', R.af.engaged && Math.abs(R.inp.yaw - 0.2) < 0.01); R.player.yaw = 0;
    R.player.throttle = 0.5; R.fly(0.2); check('the levers moved by hand: the autothrottle goes, the autopilot stays', R.af.engaged && !g.controls.autothrottle.engaged);
  }
  {
    const R = rig({ startId: 'runway' }), g = R.g; g.action('autopilot'); check('not on the ground', !R.af.engaged && /from 400 ft/.test(R.msgs.at(-1)), R.msgs.at(-1));
    const B = rig({ startId: 'full' }); B.fly(1); B.g.sim.aircraft.input.roll = 1; B.player.update = (dt, i) => { i.roll = 1; i.pitch = 0; i.yaw = 0; }; B.fly(8, (s) => Math.abs(s.roll) > 40 * DEG); B.g.action('autopilot'); check('nor in a steep turn', !B.af.engaged && /level the wings/.test(B.msgs.at(-1)));
    const D = rig({ demo: true }); D.fly(2); D.g.action('autopilot'); check('a demo keeps its own', !D.af.engaged && !!D.g.demoAp);
    const E = rig({ startId: 'runway', demo: true, wholeFlight: true }); E.fly(200, (s) => !s.onGround && s.agl > 450 * FT); E.g.disengageDemo(); E.g.action('autopilot'); E.fly(0.1); check('in the climb after a take-off it goes on to 3000 ft', E.af.engaged && E.af.alt === 3000 && E.af.fma.pitch === 'LVL CHG' && E.g.controls.autothrottle.mode === 'N1');
    const P = rig({ startId: 'full' }); P.fly(1); P.g.action('autopilot'); P.fly(5); P.g.action('reposition'); check('repositioned it is off, without an alarm', !P.af.engaged && P.news.at(-1).on === false && !P.news.at(-1).warn && /REPOSITIONED/.test(P.msgs.at(-1)));
  }

  console.log('\n[F2] The panel');
  {
    const R = rig({ startId: 'full' }), g = R.g; g.action('mcp', { what: 'hdg', by: 1 }); check('off, its knobs do nothing and say so', /A\/P is off/.test(R.msgs.at(-1)));
    R.fly(1); g.action('autopilot'); R.af.hdg = 273; R.turn('hdg', 1); const a = R.af.hdg; R.turn('hdg', -1, 2); const b = R.af.hdg; R.turn('hdg', 1, 11); check('the heading goes to the next ten, then by tens, round through north as 360', a === 280 && b === 260 && R.af.hdg === 10 && (R.turn('hdg', -1), R.af.hdg === 360), `${a}, ${b}`);
    R.turn('alt', -1, 3); check('the altitude by 500 ft, within its limits', R.af.alt === 5500 && (R.turn('alt', -1, 30), R.af.alt === 500) && (R.turn('alt', 1, 40), R.af.alt === 10000));
    check('the speed is the flaps\' own until one is set', R.af.spdSel === null && R.af.speed === 210); R.turn('spd', 1, 2); const s = R.af.speed; g.action('flapsDown'); R.fly(0.1);
    check('a speed set holds until the flaps move', s === 220 && R.af.spdSel === null && R.af.speed === 175, `${s}, then ${R.af.speed}`);
    R.turn('spd', 1, 40); const hi = R.af.speed; R.turn('spd', -1, 40); check('never past the flaps\' limit nor near the stall', hi <= AC.flaps.vfe[2] - 5 && R.af.speed >= 150 && R.af.speed <= 165, `${R.af.speed} to ${hi}`);
    const d = g.speedTarget(), n = g.ndOpts(); check('the displays show what is set', d.kt === R.af.speed && n.hdgBug === 360 && n.hdgSel === true);
  }
}

if (part('fly')) {
  console.log('\n[F3] How it flies, in every weather');
  for (const scenarioId of Object.keys(SCENARIOS)) {
    const R = rig({ startId: 'full', scenarioId }), g = R.g, rough = SCENARIOS[scenarioId].gustKts > 0; R.fly(2); g.action('autopilot');
    let off = 0; R.fly(30, (s) => { off = Math.max(off, Math.abs(s.alt / FT - 7000)); return false; });
    R.turn('alt', -1, 8); let slow = 999, fast = 0; const t0 = g.time; R.fly(400, (s) => { slow = Math.min(slow, s.ias); fast = Math.max(fast, s.ias); return R.af.pitchMode === 'ALT HOLD'; }); const took = g.time - t0; let lowest = 1e9; R.fly(20, (s) => { lowest = Math.min(lowest, s.alt / FT); return false; });
    R.turn('hdg', -1, 9); let over = 0, bank = 0; R.fly(75, (s) => { over = Math.max(over, -wrap(s.heading / DEG - 180)); bank = Math.max(bank, Math.abs(s.roll / DEG)); return false; }); const at = wrap(R.hdg - 180);
    R.turn('alt', 1, 4); let top = 0, quick = 0; R.fly(300, (s) => { top = Math.max(top, s.alt / FT); quick = Math.max(quick, s.ias); return R.af.pitchMode === 'ALT HOLD'; }); R.fly(15, (s) => { top = Math.max(top, s.alt / FT); return false; });
    check(`${scenarioId}: 7000 ft held, 4000 ft down and 2000 up without passing them, 90° round without swinging past`, off < 25 && took < 300 && lowest > 2970 && Math.abs(R.ft - 5000) < 30 && top < 5030 && over < 3 && Math.abs(at) < (rough ? 4 : 1.5) && bank < 31,
      `held within ${off.toFixed(0)} ft, down to ${lowest.toFixed(0)} in ${took.toFixed(0)} s, up to ${top.toFixed(0)}, past the heading ${over.toFixed(1)}°, then ${at.toFixed(1)}° off, bank ${bank.toFixed(0)}°`);
    check(`${scenarioId}: the speed all the while`, slow > (rough ? 193 : 205) && fast < (rough ? 226 : 215) && quick < 232, `${slow.toFixed(0)} to ${fast.toFixed(0)} kt down, ${quick.toFixed(0)} at most up`);
  }
  {
    const R = rig({ startId: 'runway', failure: 'v1', demo: true, wholeFlight: true }), g = R.g; R.fly(300, (s) => !s.onGround && s.agl > 450 * FT); g.disengageDemo(); g.action('autopilot'); const v2 = g.takeoff.speeds.v2; let slow = 999, bank = 0; R.fly(150, (s) => { slow = Math.min(slow, s.ias); bank = Math.max(bank, Math.abs(s.roll / DEG)); return g.ctx.circuit && g.ctx.circuit.leg; });
    check('on one engine it climbs straight, no slower than V2', R.af.engaged && slow > v2 - 3 && bank < 12 && R.st.vs > 0, `${slow.toFixed(0)} kt (V2 ${v2}), bank ${bank.toFixed(0)}°, ${R.ft.toFixed(0)} ft`);
  }
  {
    const R = rig({ startId: 'gate', procedures: 'full' }), g = R.g; check('without electrical power it cannot be used', !!g.systems && !R.af.powered());
  }
}

/** Lands from here as a pilot who has followed through on the controls: the flight director's law takes them. */
const handsOn = (R) => { const g = R.g, d = g.controls.director; d.opts.targetSpeedOffset = 5 - windAdditive(g.sim.scenario);   // (Vref + 5, as the autothrottle flew)
  g.action('autopilot'); g.controls.director = null; d.inputTarget = null; g.controls.engagePilot(d); };
const follow = (R) => { R.g.controls.enableDirector(new Autopilot(R.g.sim.aircraft, { goAround: false })); };
/** The pilot's part: the flaps, the gear, and what the controllers ask, set on the panel. */
function crew(R) {
  const g = R.g, seen = { loc: 0, gs: 0, off: null }; let wait = 0, hands = false; g.on('vector', (e) => { if (R.af.engaged && e.leg !== 'established') g.action('asCleared'); });
  return { seen, step(s) {
    if ((wait -= 1 / 30) > 0 || hands || !R.af.engaged) return false; const nm = s.distToThreshold / NM, i = R.inp, inbound = R.af.approach || (!g.ctx.circuit && !g.departing), act = (...names) => { for (const n of names) g.action(n); wait = 7; };
    if (g.departing) { if (s.agl > 1000 * FT && i.flapIndex > 0 && s.ias > 165 + (2 - i.flapIndex) * 15) act('flapsUp'); }
    else if (i.flapIndex < 2 && s.ias < 235 && (inbound ? nm < 14 : s.vs < 5)) act('flapsDown');
    else if (inbound && nm < 10 && i.flapIndex < 3 && s.ias < 190) act('flapsDown');
    else if (inbound && nm < 9 && !i.gearDown) act('gear');
    else if (inbound && nm < 8 && i.flapIndex === 3 && s.ias < 170) { act('flapsDown'); i.speedbrakeArmed = true; i.autobrake = 3; }
    if (R.af.pitchMode === 'G/S' && nm < 6 && nm > 0.8) { seen.loc = Math.max(seen.loc, Math.abs(s.locDev)); seen.gs = Math.max(seen.gs, Math.abs(s.gsDev)); }
    if (R.af.pitchMode === 'G/S' && s.agl < 200 * FT) { hands = true; seen.off = s.agl / FT; seen.dev = Math.abs(s.lateralOffset); handsOn(R); }
    return false;
  } };
}

if (part('land')) {
  console.log('\n[F4] The ILS');
  for (const startId of ['standard', 'full']) {
    const bad = [], seen = [];
    for (const scenarioId of Object.keys(SCENARIOS)) for (const runway of ['27', '09']) {
      const R = rig({ startId, scenarioId, runway }), C = crew(R); follow(R); R.fly(5); R.g.action('autopilot'); R.g.action('asCleared'); R.fly(1500, C.step); const r = R.g.result; seen.push(`${C.seen.loc.toFixed(2)}/${C.seen.gs.toFixed(2)}`);
      if (C.seen.off === null || C.seen.loc > 0.15 || C.seen.gs > 0.35 || C.seen.dev > 8 || !r || !r.success) bad.push(`${scenarioId} ${runway}: loc ${C.seen.loc.toFixed(2)} gs ${C.seen.gs.toFixed(2)} ${r ? r.headline : 'not finished'}`);
    }
    check(`${startId}, every weather, both runways: on the needles from 6 nm to 200 ft, and landed by hand from there`, !bad.length, bad.join('; ') || `worst localizer/glideslope (°): ${seen.join(' ')}`);
  }
  {
    const R = rig({ startId: 'short' }), g = R.g; R.fly(5); g.action('autopilot'); check('on the ILS already, it takes the approach', R.af.roll === 'LOC' && R.af.pitchMode === 'G/S' && /follows the ILS/.test(R.msgs.at(-1)));
    R.fly(200, () => !R.af.engaged); check('at 200 ft it is told to take over; left on, it lets go at 100 ft with the warning', R.msgs.some((m) => /^MINIMUMS/.test(m)) && R.st.agl / FT < 101 && R.st.agl / FT > 85 && R.news.at(-1).warn && /DISCONNECT — land by hand/.test(R.msgs.at(-1)), `${(R.st.agl / FT).toFixed(0)} ft`);
    const H = rig({ startId: 'standard' }); H.fly(3); H.g.action('autopilot'); H.turn('alt', 1, 4); H.fly(60); H.g.action('approach'); H.fly(200, () => H.af.told.above); check('kept above the glideslope it does not take it, and says why', H.af.pitchMode !== 'G/S' && H.msgs.some((m) => /ABOVE THE GLIDESLOPE/.test(m)));
  }

  {
    // beside the localizer in every crosswind, the ATC button pressed at any moment: it always gets there
    const bad = []; let n = 0;
    for (const scenarioId of ['clear', 'crosswind']) for (const runway of ['27', '09']) for (const side of [-1, 1]) for (const when of [0, 12, 40]) {
      const R = rig({ startId: 'standard', scenarioId, runway }), g = R.g, D = runway === '27' ? 1 : -1; g.sim.aircraft.place({ x: D * (1500 + 12 * NM), y: 3000 * FT, z: side * 1400, headingDeg: runway === '27' ? 270 : 90, iasKts: 175, flapIndex: 2, gearDown: false }); g.update(1 / 30); n++;
      g.action('autopilot'); g.action('asCleared'); R.fly(when); g.action('asCleared'); R.fly(220, () => R.af.pitchMode === 'G/S'); if (R.af.roll !== 'LOC' || R.af.pitchMode !== 'G/S') bad.push(`${scenarioId} ${runway} ${side} ${when}: ${R.af.roll} ${R.af.pitchMode} ${R.st.ils.lateral.toFixed(0)} m`);
    }
    check('sent back to the localizer from either side of it, whenever it is asked for', !bad.length, bad.join('; ') || `${n} times`);
  }

  console.log('\n[F5] A go-around, and a whole flight');
  {
    const R = rig({ startId: 'short', scenarioId: 'crosswind' }), g = R.g; R.fly(5); g.action('autopilot'); R.fly(200, (s) => s.agl < 230 * FT); g.action('toga'); let low = 1e9, nose = 0, slow = 99; g.on('vector', () => g.action('asCleared'));
    const C = crew(R); follow(R); R.fly(12, (s) => { low = Math.min(low, s.agl / FT); nose = Math.max(nose, s.pitch / DEG); slow = Math.min(slow, s.ias - s.vref); if (s.vs > 3 && R.inp.gearDown) { g.action('gear'); g.action('flapsUp'); } return false; }); const ga = R.af.fma;
    check('TO/GA with it on: it climbs away', R.af.engaged && low > 190 && nose > 10 && nose < 18 && slow > -6 && (ga.pitch === 'TO/GA' || ga.pitch === 'LVL CHG'), `down to ${low.toFixed(0)} ft, nose ${nose.toFixed(0)}°`);
    R.fly(1500, C.step); check('then vectors round the circuit, a second approach, and the landing', R.msgs.some((m) => /TURN LEFT HEADING 180/.test(m)) && g.result && g.result.success && g.atc.history.filter((h) => h.id === 'around').length === 1, g.result ? g.result.headline : `${g.state} ${JSON.stringify(R.af.fma)} ${R.ft.toFixed(0)} ft ${(R.st.distToThreshold / NM).toFixed(1)} nm ${R.msgs.slice(-3).join(' | ')}`);
  }
  for (const scenarioId of ['clear', 'storm']) {
    const R = rig({ startId: 'runway', wholeFlight: true, demo: true, scenarioId }), g = R.g; R.fly(300, (s) => !s.onGround && s.agl > 450 * FT); g.disengageDemo(); R.inp.gearDown = false; g.action('autopilot'); follow(R); const C = crew(R); let lo = 1e9, hi = 0;
    R.fly(2000, (s) => { if (g.ctx.circuit && ['downwind', 'base', 'intercept'].includes(g.ctx.circuit.leg)) { lo = Math.min(lo, s.alt / FT); hi = Math.max(hi, s.alt / FT); } return C.step(s); });
    check(`${scenarioId}: take-off by hand, the circuit on the autopilot as the controllers ask, the landing by hand`, g.result && g.result.success && lo > 2920 && hi < 3060 && C.seen.off > 180, g.result ? `${g.result.headline}; ${lo.toFixed(0)} to ${hi.toFixed(0)} ft` : 'not finished');
  }
  {
    const T = rig({ mode: 'training', startId: 'full' }), g = T.g, said = []; g.on('instructor', (e) => said.push(e.html)); g.schoolDone(true); T.fly(5); g.action('autopilot'); T.fly(2); const a = said.at(-1); g.action('asCleared'); T.fly(2);
    check('the instructor says what the controllers asked for, then what is left to do', /3000 ft/.test(a) && /\[\[asCleared\]\]/.test(a) && !/3000 ft<\/b>\. \[\[asCleared/.test(said.at(-1)), a);
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
