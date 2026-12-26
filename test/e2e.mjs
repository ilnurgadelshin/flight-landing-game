import {functionalScene,completeScenery} from './scene-ready.mjs';
// Browser end-to-end QA: plays the game in headless Chromium (SwiftShader).
//   node test/e2e.mjs            (all)      node test/e2e.mjs quick   (skip the slow keyboard, touch, tilt and controller landings)
// Software rendering (no graphics card) is ~95% of a frame, so the pages run with the 3D drawing
// switched off (window.__sim.setDrawing): the game loop, physics, rules, displays and interface run
// as usual at 30-50 fps. A frame is drawn for every screenshot; E1 and E16 check drawn pixels, and
// E16 draws every scenario by day and night on both graphics tiers. The functional groups use the
// fast 'low' tier and real cockpit, without optional scenery/reflection rebakes;
// E16 restores full assets and explicitly selects high. VISUAL_GPU=metal enables
// Mac hardware validation. Each group reports how long it took.
import {launchBrowser, scaledTimeout} from './browser.mjs';
import path from 'node:path';
import fs from 'node:fs';
import { startServer } from './server.mjs';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const out = path.join(root, 'test', 'output'); fs.mkdirSync(out, { recursive: true });
const quick = process.argv.includes('quick');
const only = (process.argv.find((a) => a.startsWith('only=')) || '').slice(5);
const onlyGroups = only ? only.split(',') : null;          // only=tilt,tiltland runs several groups
const want = (g) => !onlyGroups || onlyGroups.includes(g);

let passed = 0, failed = 0; const failures = [];
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✔ ${name}${detail ? '  (' + detail + ')' : ''}`); } else { failed++; failures.push(name); console.log(`  ✘ ${name}${detail ? '  (' + detail + ')' : ''}`); } };
const fmt = (n, d = 1) => Number(n).toFixed(d);
// group headers, timed
const sections = [];
const tStart = Date.now();
const section = (id, title) => {
  const now = Date.now(), prev = sections[sections.length - 1];
  if (prev) prev.s = (now - prev.t0) / 1000;
  sections.push({ id, title, t0: now });
  console.log(`\n[${id}] ${title}`);
};

const { server, url } = await startServer(root);
const angle=process.env.VISUAL_GPU||'swiftshader';
const browser = await launchBrowser({args:['--autoplay-policy=no-user-gesture-required']});
const page = await browser.newPage({ viewport: { width: 1024, height: 576 } });
await functionalScene(page);
const VW = 1024, VH = 576;
const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleErrors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => consoleErrors.push(`[pageerror] ${e.message}`));

// screenshots draw a frame first (the pages run with drawing off)
// screenshots are for people to look at, not checks: a slow one (a busy machine) is skipped, not fatal
const snap = async (p, name) => {
  try { await p.evaluate(() => window.__sim.drawNow()); await p.screenshot({ path: path.join(out, name + '.png'), timeout: 90000 }); }
  catch (e) { console.log(`    (screenshot ${name} skipped: ${String(e.message).split('\n')[0]})`); }
};
const shot = (name) => snap(page, name);
const drawOff = (p) => p.evaluate(() => window.__sim.setDrawing(false));
const S = () => page.evaluate(() => { const s = window.__sim.state(); const g = window.__sim.game; return Object.assign({}, s, { gameState: g.state, gaMode: g.ctx.gaMode, time: s.time }); });
const I = () => page.evaluate(() => Object.assign({}, window.__sim.input()));
const start = (opts) => page.evaluate((o) => window.__sim.start(o), opts);
const waitFor = async (fn, timeout, label) => { try { await page.waitForFunction(fn, null, { timeout }); return true; } catch (e) { console.log(`    (timeout waiting for ${label || fn})`); return false; } };
// frame-based waits: SwiftShader frames can take 100–400 ms, so wall-clock holds are unreliable
const frames = async (n) => { await page.evaluate((n) => new Promise((res) => { const f0 = window.__sim.stats.frames; const chk = () => (window.__sim.stats.frames - f0 >= n ? res() : requestAnimationFrame(chk)); chk(); }), n); };
// a key held for at least `ms` and at least two frames (so the game reads it whatever the frame rate)
const holdKey = async (code, ms) => { const t0 = Date.now(); await page.keyboard.down(code); await frames(2); const left = ms - (Date.now() - t0); if (left > 0) await page.waitForTimeout(left); await page.keyboard.up(code); await frames(1); };
const tap = async (code) => { await page.keyboard.down(code); await frames(1); await page.keyboard.up(code); await frames(1); };
// frames flowing steadily on a page (5 in a row, under 100 ms apart). In software rendering the
// graphics work queued when a flight starts (the sky's lighting map) can hold frames back for up to
// a second some time later, while the page's timers and sensor events carry on
const steady = (p) => p.evaluate(() => new Promise((res) => { let last = performance.now(), n = 0; const f = (t) => { n = t - last < 100 ? n + 1 : 0; last = t; if (n >= 5) res(); else requestAnimationFrame(f); }; requestAnimationFrame(f); }));
// simulated time passing on any page (a hold that means the same at any frame rate)
const simWaitOn = async (p, sec) => {
  const t = await p.evaluate((sec) => window.__sim.state().time + sec, sec);
  await p.waitForFunction((t) => window.__sim.state().time >= t || window.__sim.game.state !== 'flying', t, { timeout: 120000 });
};
const simWait = async (sec) => { await page.evaluate((sec) => { window.__until = window.__sim.state().time + sec; }, sec); await waitFor(() => window.__sim.state().time >= window.__until || window.__sim.game.state !== 'flying', 120000, 'sim time'); };

// --------------------------------------------------------------------------- load
section('E1', 'Page loads, WebGL renderer up, no errors');
await page.goto(url + '/?lowdetail', { waitUntil: 'load' });
const ready = await waitFor(() => window.__sim, 60000, 'sim ready');
check('sim ready', ready);
const gl = await page.evaluate(() => ({ renderer: !!window.__sim.world.renderer, scenarios: window.__sim.scenarios, menu: !document.getElementById('menu').classList.contains('hidden') }));
check('renderer created and menu visible', gl.renderer && gl.menu, gl.scenarios.join(','));
await shot('e2e-menu');
// a real frame: the drawn picture is not a blank canvas (the other groups run with drawing off)
const drawn = await page.evaluate(() => {
  window.__sim.drawNow();
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 36;
  const g = cv.getContext('2d'); g.drawImage(window.__sim.world.renderer.domElement, 0, 0, 64, 36);
  const d = g.getImageData(0, 0, 64, 36).data; let lo = 255, hi = 0;
  for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; lo = Math.min(lo, l); hi = Math.max(hi, l); }
  return { lo, hi };
});
check('a frame draws: the 3D scene behind the menu, not a blank canvas', drawn.hi - drawn.lo > 40, `luminance ${fmt(drawn.lo, 0)}..${fmt(drawn.hi, 0)}`);
await drawOff(page);

// --------------------------------------------------------------------------- menu flow
if (want('menu')) {
  section('E2', 'Menu: choose mode / scenario / start with the mouse, start the approach');
  await page.click('#mode-row .choice[data-mode="game"]');
  await page.click('#scenario-row .choice[data-scenario="crosswind"]');
  await page.click('#start-row .choice[data-start="short"]');
  await page.click('#btn-start');
  await page.waitForTimeout(600);
  let s = await S();
  const applied = await page.evaluate(() => ({ sc: window.__sim.world.scenario.id, hud: !document.getElementById('hud').classList.contains('hidden'), menu: document.getElementById('menu').classList.contains('hidden') }));
  check('game starts flying the selected scenario', s.gameState === 'flying' && applied.sc === 'crosswind' && applied.hud && applied.menu, `state=${s.gameState} scenario=${applied.sc}`);
  check('crosswind scenario changed the physics (crosswind component > 15 kt)', Math.abs(s.crosswind) > 15, `${fmt(s.crosswind)} kt`);
  await page.keyboard.press('KeyP'); await page.waitForTimeout(200);
  s = await S(); check('P pauses', s.gameState === 'paused');
  await page.keyboard.press('KeyP'); await page.waitForTimeout(200);
  s = await S(); check('P resumes', s.gameState === 'flying');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  check('Esc opens the pause menu', (await S()).gameState === 'paused');
  await page.click('#btn-quit'); await page.waitForTimeout(200);
  check('Back to menu works', (await S()).gameState === 'menu' && !(await page.evaluate(() => document.getElementById('menu').classList.contains('hidden'))));
}

// --------------------------------------------------------------------------- keyboard & mouse mapping
if (want('keys')) {
  section('E3', 'Every mapped key drives the right control (real key events)');
  await start({ scenarioId: 'clear', startId: 'standard', mode: 'game', sound: false });
  await page.waitForTimeout(300);
  let i0 = await I();
  await page.keyboard.down('KeyW'); await simWait(0.6); await page.keyboard.up('KeyW'); await frames(1); let i1 = await I();
  check('W increases throttle', i1.throttle > i0.throttle + 0.12, `${fmt(i0.throttle, 2)} -> ${fmt(i1.throttle, 2)}`);
  await page.keyboard.down('KeyS'); await simWait(0.6); await page.keyboard.up('KeyS'); await frames(1); let i2 = await I();
  check('S decreases throttle', i2.throttle < i1.throttle - 0.12, `${fmt(i1.throttle, 2)} -> ${fmt(i2.throttle, 2)}`);
  await tap('KeyG'); let i3 = await I();
  check('G lowers the gear', i3.gearDown === true);
  await tap('KeyG'); check('G again raises the gear', (await I()).gearDown === false);
  await tap('KeyG');
  const f0 = (await I()).flapIndex;
  await tap('KeyF'); check('F extends flaps one notch', (await I()).flapIndex === f0 + 1);
  await tap('KeyV'); check('V retracts flaps one notch', (await I()).flapIndex === f0);
  await tap('Space'); check('Space extends the speedbrake', (await I()).speedbrake === 1);
  await tap('Space'); check('Space again retracts it', (await I()).speedbrake === 0);
  await tap('KeyX'); check('X arms the speedbrake', (await I()).speedbrakeArmed === true);
  const ab0 = (await I()).autobrake; await tap('KeyN'); check('N cycles the autobrake', (await I()).autobrake === (ab0 + 1) % 5);
  await page.keyboard.down('KeyB'); await simWait(0.4); check('B applies the wheel brakes', (await I()).brake > 0.5, `${fmt((await I()).brake, 2)}`); await page.keyboard.up('KeyB'); await simWait(0.4);
  check('brakes release', (await I()).brake < 0.1);
  await page.keyboard.down('KeyR'); await frames(3); const ir = await I(); check('R in flight: the reverse levers stay locked (they unlock only on the ground)', ir.reverse === false); await page.keyboard.up('KeyR'); await frames(3);
  const AT = () => page.evaluate(() => ({ on: window.__sim.game.controls.autothrottle.engaged, fma: window.__sim.cockpit.pfd.fma[0], mcp: window.__sim.cockpit._mcpKey }));
  await tap('KeyQ'); await frames(3); const at1 = await AT();
  check('Q engages the autothrottle: MCP SPD on the FMA, the flap speed on the MCP', at1.on && at1.fma === 'MCP SPD' && at1.mcp.startsWith('175|'), JSON.stringify(at1));
  await holdKey('KeyS', 200); await frames(3); const at2 = await AT();
  check('moving the thrust levers (S) disconnects it, and the FMA blanks', !at2.on && at2.fma === '', JSON.stringify(at2));
  const sR = await S(); check('reversers cannot deploy in flight', sR.reverser < 0.05, `reverser ${fmt(sR.reverser, 2)}`);
  const tr0 = (await I()).trim; await holdKey('BracketLeft', 400); const tr = (await I()).trim; check('[ trims nose up', tr > tr0, `${fmt(tr0, 2)} -> ${fmt(tr, 2)}`);
  // primary controls: hold and look at the physics response
  await page.evaluate(() => { window.__sim.input().throttle = 0.6; });
  const p0 = await S();
  await page.keyboard.down('ArrowUp'); await simWait(1.2); const pu = await S(); const ipu = await I(); await page.keyboard.up('ArrowUp');
  check('↑ commands nose up (pitch input > 0) and the aircraft pitches up', pu.pitch > p0.pitch + 1.0 * Math.PI / 180 && ipu.pitch > 0.5 && pu.q > 0, `Δpitch ${fmt((pu.pitch - p0.pitch) * 57.3)}° q=${fmt(pu.q * 57.3)}°/s input ${fmt(ipu.pitch, 2)}`);
  await simWait(0.6);
  await page.keyboard.down('ArrowDown'); await simWait(1.2); const pd = await S(); await page.keyboard.up('ArrowDown');
  check('↓ commands nose down', pd.q < -0.01, `q=${fmt(pd.q * 57.3)}°/s`);
  await page.keyboard.down('ArrowRight'); await simWait(1.5); const rr = await S(); await page.keyboard.up('ArrowRight');
  check('→ rolls right', rr.roll > 3 * Math.PI / 180, `roll ${fmt(rr.roll * 57.3)}°`);
  await page.keyboard.down('ArrowLeft'); await simWait(2.5); const rl = await S(); await page.keyboard.up('ArrowLeft');
  // the key's input ramps in (fast through zero, then progressively), so from a right bank the aircraft
  // first stops rolling right: the check is a left roll rate and a bank angle already coming back
  check('← rolls left', rl.p < -3 * Math.PI / 180 && rl.roll < rr.roll - 2 * Math.PI / 180, `roll ${fmt(rr.roll * 57.3)}° → ${fmt(rl.roll * 57.3)}°, p=${fmt(rl.p * 57.3)}°/s`);
  await page.keyboard.down('KeyD'); await simWait(1.5); const yd = await S(); const iy = await I(); await page.keyboard.up('KeyD');
  check('D applies right rudder (nose right / sideslip)', iy.yaw > 0.5 && (yd.r > 0.005 || yd.beta < -0.5 * Math.PI / 180), `yaw input ${fmt(iy.yaw, 2)}, r=${fmt(yd.r * 57.3)}°/s beta=${fmt(yd.beta * 57.3)}°`);
  await simWait(0.8);
  await page.keyboard.down('KeyA'); await simWait(1.5); const ya = await S(); await page.keyboard.up('KeyA');
  check('A applies left rudder', ya.r < -0.005 || ya.beta > 0.5 * Math.PI / 180, `r=${fmt(ya.r * 57.3)}°/s beta=${fmt(ya.beta * 57.3)}°`);
  await page.keyboard.down('KeyL'); await frames(8); const camL = await page.evaluate(() => window.__sim.world.camera.rotation.x); await page.keyboard.up('KeyL');
  check('L looks down at the pedestal', camL < -0.5, `cam pitch ${fmt(camL * 57.3)}°`);
  const viewNow = () => page.evaluate(() => { const w = window.__sim.world; return { mode: window.__sim.view.shown, body: document.body.classList.contains('view-hud'), deck: w.drawCockpit !== false, fov: +w.camera.fov.toFixed(1), pitch: +(w.camera.rotation.x * 57.3).toFixed(1) }; });
  const settled = () => page.waitForFunction(() => window.__sim.cockpit.lookDown < 0.005, null, { timeout: 30000 });   // the look eases back from L
  await settled(); await tap('KeyC'); await frames(3); const hv = await viewNow();
  await tap('KeyC'); await frames(3); const cv = await viewNow();
  check('C switches to the head-up view (no flight deck, the eye 6° below the nose) and back', hv.mode === 'hud' && hv.body && !hv.deck && Math.abs(hv.pitch + 6) < 0.5 && cv.mode === 'cockpit' && !cv.body && cv.deck && cv.fov === 50 && Math.abs(cv.pitch + 6) < 0.5, `head-up ${JSON.stringify(hv)}, cockpit ${JSON.stringify(cv)}`);
  // mouse yoke
  await page.mouse.click(VW / 2, VH / 2); await frames(2);
  check('click engages the mouse yoke', await page.evaluate(() => window.__sim.inputManager.mouseEngaged));
  await page.mouse.move(VW / 2, VH * 0.2); await frames(3);
  check('mouse up = nose up command', (await I()).pitch > 0.3, `pitch input ${fmt((await I()).pitch, 2)}`);
  await page.mouse.move(VW * 0.85, VH / 2); await frames(3);
  check('mouse right = roll right command', (await I()).roll > 0.3, `roll input ${fmt((await I()).roll, 2)}`);
  await page.mouse.move(VW / 2, VH / 2); await page.keyboard.press('Escape'); await frames(3);
  check('Esc releases the mouse yoke', !(await page.evaluate(() => window.__sim.inputManager.mouseEngaged)) && Math.abs((await I()).roll) < 0.05);
  // pilot-style inversion option
  await page.evaluate(() => { window.__sim.inputManager.opts.invertPitch = true; });
  await page.keyboard.down('ArrowUp'); await frames(6); const inv = await I(); await page.keyboard.up('ArrowUp');
  check('pilot-style option inverts the pitch axis', inv.pitch < 0, `pitch input ${fmt(inv.pitch, 2)}`);
  await page.evaluate(() => { window.__sim.inputManager.opts.invertPitch = false; });
  await tap('KeyT');
  const it = await I(); const ev = await page.evaluate(() => window.__sim.events().map((e) => e.type));
  check('T sets TOGA thrust and triggers a go-around', it.throttle === 1 && ev.includes('goaround'));
  await tap('KeyH');
  check('H opens Flight School in flight', (await S()).gameState === 'school' && !(await page.evaluate(() => document.getElementById('school').classList.contains('hidden'))));
  await page.click('#school-skip'); await frames(2);
  check('Skip returns to flying', (await S()).gameState === 'flying');
  // the aircraft flies on while the key is down: check the jump back and the event, not an exact distance
  const dRp = (await S()).distToThreshold;
  await tap('Backspace');
  const sRp = await S(); const rp = await page.evaluate(() => window.__sim.events().some((e) => e.type === 'reposition'));
  check('Backspace repositions on final after a go-around', rp && !sRp.gaMode && sRp.distToThreshold <= 10.02 * 1852 && sRp.distToThreshold > 9.6 * 1852 && sRp.distToThreshold > dRp + 0.2 * 1852, `${fmt(dRp / 1852)} → ${fmt(sRp.distToThreshold / 1852)} nm`);
  // the autopilot: its button, its keys, the panel with the mouse, and an arrow key to take over
  await start({ scenarioId: 'clear', startId: 'full', mode: 'game', sound: false, atc: true }); await simWait(0.5);
  const AF = () => page.evaluate(() => { const g = window.__sim.game, a = g.controls.autoflight, e = (id) => document.getElementById(id); return { on: a.engaged, hdg: a.hdg, alt: a.alt, spd: a.spdSel, app: a.approach, at: g.controls.autothrottle.engaged, panel: !e('mcp').classList.contains('hidden'), offer: getComputedStyle(e('mcp-on')).display !== 'none', yoke: window.__sim.inputManager.mouseEngaged, fma: window.__sim.cockpit.pfd.fma.join('/'), mcp: Object.values(window.__sim.cockpit.mcp).join('/') }; });
  await page.evaluate(() => window.__sim.inputManager.setMouse(true)); await page.evaluate(() => window.__sim.inputManager.setMouse(false)); await frames(2);
  const a0 = await AF(); await page.click('#mcp-on'); await frames(3); const a1 = await AF();
  check('a button offers the autopilot; it brings the panel and the autothrottle, and the flight deck shows its modes', a0.offer && !a0.panel && a1.on && a1.panel && !a1.offer && a1.at && /HDG SEL\/ALT HOLD$/.test(a1.fma) && a1.mcp === '210/270/7000', JSON.stringify(a1));
  await tap('Digit3'); await tap('Digit5'); await tap('Digit2'); const a2 = await AF(); await tap('Digit8'); await frames(2); const a3 = await AF();
  check('1–6 turn the windows, 8 sets what the controllers asked for, with the approach', a2.hdg === 260 && a2.alt === 6500 && a2.spd === 215 && a3.hdg === 270 && a3.alt === 3000 && a3.app, JSON.stringify([a2, a3]));
  await page.click('[data-what="hdg"] [data-by="1"]'); await tap('Digit7'); await frames(2); const a4 = await AF();
  await page.keyboard.down('ArrowUp'); await simWait(0.15); await page.keyboard.up('ArrowUp'); await frames(2); const a5 = await AF();
  check('the panel by the mouse, 7 gives up the approach; an arrow key takes over', a4.hdg === 280 && !a4.app && a4.on && !a5.on && !a5.panel && a5.offer, JSON.stringify([a4, a5]));
  await tap('KeyZ'); const a6 = await AF(); await tap('KeyZ'); const a7 = await AF();
  await tap('KeyZ'); const gone = await page.evaluate(() => { const s = window.__sim, g = s.game, hidden = () => document.getElementById('mcp').classList.contains('hidden'); const before = hidden(); g.finish(); s.presentation.frame(1 / 60, 0); const after = hidden(); g.quitToMenu(); s.start({ scenarioId: 'clear', startId: 'full', mode: 'game', sound: false }); s.presentation.frame(1 / 60, 0); return !before && after && hidden() && !document.body.classList.contains('ap-on') && !g.autoflight; });
  check('its panel goes with the flight, and the next one starts without it', gone);
  check('Z switches it on and off', a6.on && !a7.on);
}

// --------------------------------------------------------------------------- flight school
if (want('school')) {
  section('E4', 'Flight School onboarding (training mode)');
  await page.evaluate(() => window.__sim.game.quitToMenu());
  await page.click('#mode-row .choice[data-mode="training"]');
  await page.click('#start-row .choice[data-start="short"]');
  await page.click('#btn-start'); await page.waitForTimeout(500);
  check('school overlay shown and the sim is paused', (await S()).gameState === 'school' && await page.evaluate(() => window.__sim.game.sim.paused));
  const nSteps = await page.evaluate(() => document.getElementById('school-step').textContent);
  check('step counter shows 1 / N', /^1 \/ \d+/.test(nSteps), nSteps);
  await shot('e2e-school-1');
  let allOnScreen = true, titles = [], kbdSteps = 0;
  const total = parseInt(nSteps.split('/')[1], 10);
  for (let k = 0; k < total; k++) {
    await frames(8);   // let the camera settle on the step's view
    const info = await page.evaluate(() => { const h = document.getElementById('school-highlight').getBoundingClientRect(); return { title: document.getElementById('school-title').textContent, body: document.getElementById('school-body').textContent, kbd: document.getElementById('school-body').innerHTML.includes('<kbd>'), x: h.x, y: h.y, w: h.width, h: h.height }; });
    titles.push(info.title); if (info.kbd) kbdSteps++;
    if (!(info.x + info.w / 2 > 0 && info.x + info.w / 2 < VW && info.y + info.h / 2 > 0 && info.y + info.h / 2 < VH)) { allOnScreen = false; console.log(`    highlight off screen for "${info.title}": ${JSON.stringify(info)}`); }
    if (k === 6) await shot('e2e-school-throttle');
    if (k < total - 1) { await page.click('#school-next'); await page.waitForTimeout(120); }
  }
  check(`all ${total} steps have their highlight on screen`, allOnScreen, titles.slice(0, 4).join(' | ') + ' …');
  check('steps show the key mapping', kbdSteps >= 9, `${kbdSteps} steps with key caps`);
  await page.click('#school-next'); await page.waitForTimeout(500);
  check('"Start flying" closes the school and unpauses', (await S()).gameState === 'flying' && !(await page.evaluate(() => window.__sim.game.sim.paused)));
  // Hints advance on simulated time. A wall-clock sleep can expire before the
  // first 0.5 s update when software-rendered screenshot work is still queued.
  await simWait(1);
  const inst = await page.evaluate(() => document.getElementById('instructor').textContent);
  check('instructor hints are shown in training mode', inst.length > 10, inst.slice(0, 60));
  check('flight director is displayed in training mode', await page.evaluate(() => window.__sim.cockpit.pfd.fdEnabled));
  await shot('e2e-training');
}

// --------------------------------------------------------------------------- autoland every scenario
async function autoland(scenarioId, startId, apOpts = {}, extra = {}) {
  await start(Object.assign({ scenarioId, startId, mode: 'game', sound: false, night: !!extra.night, seed: extra.seed || 11 }, extra.startOpts || {}));
  await page.waitForTimeout(200);
  if (extra.before) await page.evaluate(extra.before);
  await page.evaluate((o) => { window.__sim.autopilot(o); window.__sim.setTimeScale(16); }, apOpts);
  let shotDone = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 240000) {
    const s = await S();
    if (!shotDone && s.agl < 110 && extra.shotName) { await page.evaluate(() => window.__sim.setTimeScale(1)); await page.waitForTimeout(300); await shot(extra.shotName); await page.evaluate(() => window.__sim.setTimeScale(16)); shotDone = true; }
    if (s.gameState === 'finished') break;
    await page.waitForTimeout(250);
  }
  await page.evaluate(() => window.__sim.setTimeScale(1));
  const res = await page.evaluate(() => ({ result: window.__sim.result(), events: window.__sim.events(), gpws: window.__sim.gpwsEvents(), audio: window.__sim.audioLog(), state: window.__sim.game.state, resultsVisible: !document.getElementById('results').classList.contains('hidden'), headline: document.getElementById('res-headline').textContent, outcome: document.getElementById('res-outcome').textContent }));
  if (extra.shotName) await shot(extra.shotName + '-result');
  return res;
}
const said = (r, re) => r.audio.some((a) => a.kind === 'voice' && re.test(a.text));

if (want('land')) {
  section('E5', 'Autoland in every scenario, day and night, with GPWS callouts in the recorded voice');
  // the voice is recorded clips played through Web Audio like the engines (an iPhone plays nothing
  // else reliably); they load after the first key press or tap
  await page.keyboard.press('Shift');
  const clips = await page.evaluate(async () => { const a = window.__sim.audio; return { n: await a.clipsReady, state: a.ctx && a.ctx.state }; });
  const nPhrases = JSON.parse(fs.readFileSync(path.join(root, 'audio', 'voice', 'phrases.json'), 'utf8')).phrases.length;
  check(`the voice recordings load after the first key press (${nPhrases} phrases)`, clips.n === nPhrases, `${clips.n} decoded, sound ${clips.state}`);
  const cases = [['clear', 'short', false], ['tailwind', 'short', false], ['crosswind', 'short', false], ['storm', 'short', true], ['clear', 'standard', true]];
  for (const [sc, st, night] of cases) {
    const sound = sc === 'clear' && st === 'short';   // one landing with the sound on
    const r = await autoland(sc, st, {}, { shotName: `e2e-land-${sc}${night ? '-night' : ''}`, night, startOpts: { sound } });
    const td = r.result && r.result.touchdown;
    console.log(`  ${sc}/${st}${night ? ' night' : ''}: ${r.result ? `${r.result.outcome} ${r.result.score} ${r.result.grade} — ${r.result.headline}` : 'no result'} | td ${td ? `${fmt(td.sink / 0.00508, 0)} fpm @ ${fmt(td.distFromThreshold, 0)} m` : '-'}`);
    check(`${sc}: results screen shown with a successful landing`, r.resultsVisible && r.result && r.result.success, r.headline);
    check(`${sc}: altitude callouts heard (500 … 10)`, said(r, /Five hundred/) && said(r, /One hundred/) && said(r, /Fifty/) && said(r, /Thirty/) && said(r, /Ten/), r.audio.filter((a) => a.kind === 'voice').map((a) => a.text).join(', ').slice(0, 120));
    check(`${sc}: "Minimums" called`, said(r, /Minimums/));
    check(`${sc}: touchdown sound played`, r.audio.some((a) => a.kind === 'sound' && /touchdown|hardlanding/.test(a.text)));
    check(`${sc}: no GPWS warnings during a good approach`, !r.gpws.some((e) => e.type === 'warning'), r.gpws.filter((e) => e.type !== 'callout').map((e) => e.text).join(', '));
    if (sound) {
      // at 16× time many callouts are dropped as stale; the ones spoken must all be recordings
      const spoken = r.audio.filter((a) => a.kind === 'voice' && a.via), fallbacks = await page.evaluate(() => window.__sim.audio.fallbacks);
      check(`${sc}: the callouts play the recordings, none left to the browser's speech`, spoken.length >= 3 && spoken.every((a) => a.via === 'clip') && !fallbacks.length, `${spoken.map((a) => `${a.text} (${a.via})`).join(', ').slice(0, 140)}${fallbacks.length ? ' | fallbacks: ' + fallbacks.join(', ') : ''}`);
    }
  }
  // the results screen's replay of the landing just flown (the model stands in if the scenery's is not loaded)
  const rp = await page.evaluate(async () => {
    const s = window.__sim, w = s.world, btn = document.getElementById('btn-replay'), shown = (id) => getComputedStyle(document.getElementById(id)).display !== 'none';
    const out = { samples: s.game.replay.length, touched: s.game.replay.some((p) => p.ground), offered: !btn.hidden === s.replay.available };
    if (!s.replay.available) {
      const THREE = await import('three');
      w.parkedAircraft = new THREE.Group(); w.parkedAircraft.add(new THREE.Mesh(new THREE.BoxGeometry(30, 4, 38), new THREE.MeshBasicMaterial()));
      btn.hidden = false;
    }
    const flightCamera = w.camera; btn.click();
    out.playing = s.replay.active && document.body.classList.contains('replay') && !shown('results') && w.camera !== flightCamera;
    for (let i = 0; i < 12; i++) s.replay.frame(0.1);
    const m = s.replay.model.position, c = w.camera.position;
    out.distance = Math.hypot(m.x - c.x, m.y - c.y, m.z - c.z); out.fov = w.camera.fov; out.stillPlaying = s.replay.active; out.heard = s.audio.listener;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }));
    out.returned = !s.replay.active && !document.body.classList.contains('replay') && shown('results') && w.camera === flightCamera && !s.replay.model.visible && s.game.state === 'finished' && s.audio.listener === 1;
    return out;
  });
  check('the flight is recorded for the replay, through the touchdown', rp.samples > 20 && rp.touched, `${rp.samples} samples`);
  check('"Watch the landing" is offered only when there is a model to fly', rp.offered);
  check('the replay follows the aircraft from beside the runway on a long lens', rp.playing && rp.stillPlaying && rp.distance > 50 && rp.distance < 6000 && rp.fov <= 38, `${fmt(rp.distance, 0)} m away, ${fmt(rp.fov, 1)}° lens`);
  check('the replay is heard from the camera: quieter with distance', rp.heard > 0.05 && rp.heard < 1, `level ${fmt(rp.heard, 2)}`);
  check('a key ends the replay and returns to the results, the sound back in the flight deck', rp.returned);
}

// --------------------------------------------------------------------------- departure
if (want('depart')) {
  section('E5d', 'Departure: the take-off start and the gate start in the page');
  const menu = await page.evaluate(() => {
    const s = window.__sim; if (s.game.state !== 'menu') s.game.quitToMenu();
    const pick = (id) => { document.querySelector(`[data-start="${id}"]`).click(); return { start: document.getElementById('btn-start').textContent, demo: document.getElementById('btn-demo').textContent, weather: [...document.querySelectorAll('#scenario-row .tagline')].map((e) => e.textContent).join(' ') }; };
    const out = { runway: pick('runway'), gate: pick('gate') };
    document.getElementById('opt-flight').value = 'gate'; document.getElementById('opt-failure').value = 'v1'; document.getElementById('opt-weight').value = '70000';
    out.options = { shown: ['opt-flight-label', 'opt-failure-label', 'opt-weight-label'].every((id) => !document.getElementById(id).classList.contains('hidden')), got: (({ wholeFlight, failure, weightKg }) => ({ wholeFlight, failure, weightKg }))(window.__sim.ui ? window.__sim.ui.getOptions() : {}) };
    document.getElementById('opt-flight').value = 'takeoff'; document.getElementById('opt-failure').value = 'none'; document.getElementById('opt-weight').value = '62000';
    out.short = pick('short'); out.hiddenForApproach = ['opt-flight-label', 'opt-failure-label', 'opt-weight-label'].every((id) => document.getElementById(id).classList.contains('hidden'));
    return out;
  });
  check('the menu offers the take-off and the gate; the start button says which; the demo button offers a departure or an autoland to match',
    menu.runway.start === 'Start take-off' && menu.gate.start === 'Start at the gate' && menu.short.start === 'Start approach' && [menu.runway, menu.gate].every((m) => m.demo === 'Watch a departure demo') && menu.short.demo === 'Watch an autoland demo', JSON.stringify(menu));
  check('the weather is described for the flight chosen: the roll and the lift-off for a departure, the landing for an approach', /V1/.test(menu.gate.weather) && !/ILS|float|kick/.test(menu.gate.weather) && /ILS/.test(menu.short.weather) && !/V1/.test(menu.short.weather), menu.gate.weather);
  check('a departure\'s options (the whole flight, an engine failure, the weight) show for ground starts only and reach the flight',
    menu.options.shown && menu.hiddenForApproach && (!menu.options.got.failure || (menu.options.got.wholeFlight === true && menu.options.got.failure === 'v1' && menu.options.got.weightKg === 70000)), JSON.stringify(menu.options));
  const flow = await page.evaluate(async () => {
    const s = window.__sim, g = s.game, el = (id) => document.getElementById(id), out = {};
    s.start({ mode: 'game', scenarioId: 'clear', startId: 'runway', seed: 5, sound: false }); s.setTimeScale(1);
    for (let i = 0; i < 5; i++) { s.presentation.frame(1 / 60, 0); s.view.update(1 / 60); }
    out.lineup = { msg: el('mode-msg').textContent, step: el('btn-step').textContent, brake: el('h-brk').textContent, parked: s.world.parkedAircraft ? s.world.parkedAircraft.children.every((c) => c.visible) : true, info: g.takeoffInfo() };
    el('btn-step').click();
    out.cleared = { msg: el('mode-msg').textContent, stepHidden: el('btn-step').classList.contains('hidden'), brake: g.sim.state.parkingBrake };
    // a scripted pilot through the physics steps (no drawing): full thrust, the centreline, rotate at VR
    const ac = g.sim.aircraft, V = g.takeoff.speeds, D = Math.PI / 180; let tgt = 0;
    for (let i = 0; i < 120 * 300 && g.state === 'flying'; i++) {
      const st = g.sim.state, inp = ac.input, aglFt = st.agl / 0.3048; inp.throttle = aglFt >= 1500 ? 0.9 : 1;
      if (st.onGround) inp.yaw = Math.max(-1, Math.min(1, -st.lateralOffset * 0.05 - (st.heading - 270 * D) * 3)); else { inp.yaw = 0; inp.roll = Math.max(-1, Math.min(1, -st.roll * 2 - st.lateralOffset * 0.002)); }
      if (st.ias >= V.vr) { tgt = Math.min(15, tgt + 2.5 / 120); const want = !st.onGround && st.agl > 30 ? Math.max(6, Math.min(20, 15 + (st.ias - (aglFt >= 1000 ? 220 : V.v2 + 17)) * 0.5)) : tgt; inp.pitch = Math.max(-1, Math.min(1, (want * D - st.pitch) * 6 - st.q * 2.5 + 0.1)); }
      if (!st.onGround && st.agl > 15 && inp.gearDown) g.action('gear');
      if (aglFt >= 1000 && inp.flapIndex > 0 && st.ias > [185, 178][inp.flapIndex - 1] && i % 600 === 0) g.action('flapsUp');   // flaps 1 above 178 kt, up above 185
      g.sim.stepOnce(); g.track(1 / 120);   // past the player's devices, which would centre the controls each frame
    }
    out.end = { state: g.state, result: g.result && { outcome: g.result.outcome, score: g.result.score, grade: g.result.grade }, shown: !el('results').classList.contains('hidden'), outcome: el('res-outcome').textContent, headline: el('res-headline').textContent,
      rows: el('res-table').rows.length, voices: s.audioLog().filter((a) => a.kind === 'voice').map((a) => a.text) };
    // then the gate: the step button through the pushback
    s.start({ mode: 'game', scenarioId: 'clear', startId: 'gate', seed: 5, sound: false }); s.setTimeScale(1);
    for (let i = 0; i < 5; i++) { s.presentation.frame(1 / 60, 0); s.view.update(1 / 60); }
    const stand = g.sim.start.stand.index;
    out.gate = { msg: el('mode-msg').textContent, step: el('btn-step').textContent, brake: el('h-brk').textContent, n1: el('h-n1') ? el('h-n1').textContent : '', free: s.world.parkedAircraft ? s.world.parkedAircraft.children.map((c) => c.visible).join() : 'none', stand };
    el('btn-step').click();
    for (let i = 0; i < 600; i++) g.update(1 / 60);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyU', key: 'u', bubbles: true })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyU', key: 'u', bubbles: true }));
    out.push = { phase: g.ctx.departure.phase, towed: g.sim.state.towed, moved: 380 - g.sim.state.z, starting: ac.engines !== undefined && g.sim.aircraft.engines[1].starting, msg: el('mode-msg').textContent };
    for (let i = 0; i < 60 * 130 && g.ctx.departure.phase !== 'ready'; i++) g.update(1 / 60);
    for (let i = 0; i < 3; i++) { s.presentation.frame(1 / 60, 0); s.view.update(1 / 60); }
    out.ready = { phase: g.ctx.departure.phase, hdg: g.sim.state.heading / D, step: el('btn-step').textContent, brake: el('h-brk').textContent };
    out.errors = s.errors.slice();
    g.quitToMenu();
    return out;
  });
  check('the take-off start: cleared for take-off, the step button, PARK on the brake readout, the speeds for the displays',
    /CLEARED FOR TAKE-OFF/.test(flow.lineup.msg) && /RELEASE PARKING BRAKE/.test(flow.lineup.step) && flow.lineup.brake === 'PARK' && flow.lineup.parked && flow.lineup.info && flow.lineup.info.vr === 143, JSON.stringify(flow.lineup).slice(0, 200));
  check('the button releases the brake and the speeds are briefed', !flow.cleared.brake && flow.cleared.stepHidden && /V1 140 · VR 143 · V2 153/.test(flow.cleared.msg), flow.cleared.msg);
  check('a take-off flown to the book ends at 3000 ft with the take-off debrief on the results screen',
    flow.end.state === 'finished' && flow.end.result && flow.end.result.outcome === 'takeoff' && flow.end.result.score >= 90 && flow.end.shown && flow.end.outcome === 'AIRBORNE' && /take-off/.test(flow.end.headline) && flow.end.rows >= 9,
    `${flow.end.outcome}: ${flow.end.headline} (${flow.end.result && flow.end.result.score})`);
  check('the four calls are spoken in order', flow.end.voices.join() === 'Eighty knots,Vee one,Rotate,Positive rate', flow.end.voices.join(', '));
  check('the gate start: the pushback offered, engines off, the departure stand free of its parked airliner',
    /GATE 4/.test(flow.gate.msg) && /PUSHBACK/.test(flow.gate.step) && flow.gate.brake === 'PARK' && (flow.gate.free === 'none' || flow.gate.free === '' || flow.gate.free.split(',').every((v, i) => (v === 'true') === (i !== flow.gate.stand))), JSON.stringify(flow.gate));
  check('the button starts the pushback and the U key starts the engines', flow.push.towed && flow.push.moved > 5 && flow.push.starting && /ENGINE 2 STARTING/.test(flow.push.msg), JSON.stringify(flow.push));
  check('the push ends with the nose to the east, both engines stable and the brake set', flow.ready.phase === 'ready' && Math.abs(flow.ready.hdg - 90) < 2 && /RELEASE PARKING BRAKE/.test(flow.ready.step) && flow.ready.brake === 'PARK', JSON.stringify(flow.ready));
  // the demo from the menu's button: the departure's pilot flies, the displays show a take-off
  await page.click('[data-start="runway"]');
  await page.click('#btn-demo');
  await page.waitForFunction(() => window.__sim.game.state === 'flying', null, { timeout: scaledTimeout(60000) });
  const demo = await page.evaluate(() => {
    const s = window.__sim, g = s.game, el = (id) => document.getElementById(id), C = s.view.cockpit, out = { start: { msg: el('mode-msg').textContent, step: !el('btn-step').classList.contains('hidden'), pilot: !!g.departureDemo } };
    // (the panel is drawn in the flight deck's view, the target speed in the head-up view)
    const look = () => { for (const v of ['cockpit', 'hud']) { s.view.setMode(v); for (let i = 0; i < 8; i++) { s.presentation.frame(1 / 60, 0); s.view.update(1 / 60); } } const m = g.demoAp && g.demoAp.mcp; return { fma: C.pfd.fma.join('/'), lower: C.lower.title, mcp: m && m.spd, target: el('g-tgt').textContent, msg: el('mode-msg').textContent, ias: g.sim.state.ias }; };
    const until = (f, max) => { for (let i = 0; i < max * 30 && !f(g.sim.state) && g.state === 'flying'; i++) g.update(1 / 30); return look(); };
    out.roll = until((st) => st.ias > 60, 60); out.climb = until((st) => !st.onGround && st.agl > 500 * 0.3048, 60); out.clean = until((st) => st.agl > 2500 * 0.3048, 120);
    until(() => false, 200); s.view.setMode('cockpit');
    out.end = { state: g.state, headline: el('res-headline').textContent, score: g.result && g.result.score, replay: el('btn-replay').textContent };
    out.errors = s.errors.slice(); g.quitToMenu();
    document.querySelector('[data-start="short"]').click();
    return out;
  });
  check('the menu\'s demo button starts the departure demo, which says how to take over and offers no steps', demo.start.pilot && !demo.start.step && /^DEPARTURE DEMO — press any flight key to take over/.test(demo.start.msg), JSON.stringify(demo.start));
  check('its displays are a take-off\'s: N1 and TO/GA, TAKE-OFF CONFIG, V2 selected, VR and then V2 + 15 as the target',
    demo.roll.fma === 'N1//TO/GA' && demo.roll.lower === 'TAKE-OFF CONFIG' && demo.roll.mcp === 153 && demo.roll.target === 'VR 143' && demo.climb.fma === 'THR HLD/HDG SEL/TO/GA' && demo.climb.target === 'V2+15 168' && demo.clean.fma === 'N1/HDG SEL/MCP SPD' && demo.clean.target === 'CLB 220' && demo.clean.lower === 'TAKE-OFF CONFIG', JSON.stringify([demo.roll, demo.climb, demo.clean]));
  check('it ends with a graded take-off and its replay, without an error', demo.end.state === 'finished' && demo.end.score >= 90 && demo.end.replay === 'Watch the take-off' && !demo.errors.length, JSON.stringify(demo.end) + demo.errors.join());
  // a whole flight from the gate goes back to it: flown by the demo here, the page followed at each step
  const home = await page.evaluate(() => {
    const s = window.__sim, g = s.game, w = s.world, el = (id) => document.getElementById(id), out = {}, pick = (id) => document.querySelector(`[data-start="${id}"]`).click();
    const list = () => [...el('opt-flight').options].map((o) => o.textContent).join(' | '), got = () => { const o = s.ui.getOptions(); return `${o.wholeFlight ? 'whole' : 'take-off'}${o.taxiIn ? '+gate' : ''}`; };
    const choose = (v) => { el('opt-flight').value = v; el('opt-flight').dispatchEvent(new Event('change')); };
    pick('runway'); out.runwayText = list(); out.kept = [got()]; choose('whole'); out.kept.push(got()); pick('gate'); out.gateText = list(); out.kept.push(got());
    pick('runway'); out.kept.push(got()); choose('gate'); out.kept.push(got()); pick('gate'); pick('short'); out.kept.push(got()); pick('runway'); out.kept.push(got()); choose('takeoff'); pick('gate'); out.kept.push(got());
    s.start({ mode: 'game', scenarioId: 'clear', startId: 'gate', wholeFlight: true, demo: true, seed: 7, sound: false });
    const look = () => { for (let i = 0; i < 6; i++) { s.presentation.frame(1 / 60, 1 / 60); s.view.update(1 / 60); } return { msg: el('mode-msg').textContent, line: w.taxiGuidance.line.visible, points: w.taxiGuidance.line.geometry.attributes.position.count, bridge: -w.jetBridge.position.x, face: { ...w.dockingDisplay.face } }; };
    // (the ground scene moves with the flight, so it is stepped with it)
    const until = (f, max) => { for (let i = 0; i < max * 30 && !f(g.ctx.arrival) && g.state === 'flying'; i++) { g.update(1 / 30); if (i % 15 === 0) s.presentation.frame(1 / 30, 0.5); } return look(); };
    out.gate = look(); out.push = until(() => g.ctx.departure.phase === 'ready', 200);
    out.exit = until((a) => a && a.phase === 'runway', 2000); out.dock = until((a) => a && a.phase === 'stand' && a.dock.toGo < 12, 900);
    out.off = until((a) => a && a.phase === 'off' && a.offT > 5.5, 200);
    until(() => false, 60);
    out.end = { state: g.state, outcome: el('res-outcome').textContent, headline: el('res-headline').textContent, rows: [...el('res-table').rows].slice(0, 3).map((r) => r.cells[0].querySelector('b').textContent), legend: el('lg-marks').textContent, replay: el('btn-replay').textContent,
      voices: s.audioLog().filter((a) => a.kind === 'voice').map((a) => a.text).slice(-1) };
    out.errors = s.errors.slice(); g.quitToMenu(); pick('short');
    return out;
  });
  check('After take-off: three choices from the runway, two from the gate, where a circuit comes back to it', home.runwayText === 'end at 3000 ft | circuit and landing | land, taxi to the gate' && home.gateText === 'end at 3000 ft | land, back to the gate', `${home.runwayText} // ${home.gateText}`);
  check('the choice is kept from one start to another, and an arrival has its own', home.kept.join() === 'take-off,whole,whole+gate,whole,whole+gate,whole,whole+gate,take-off', home.kept.join(' → '));
  check('the jet bridge is at the aircraft on the stand, pulls back for the pushback and returns once the engines have stopped', home.gate.bridge > -0.01 && home.push.bridge < -1.9 && home.dock.bridge < -1.9 && home.off.bridge > -0.4, [home.gate, home.push, home.dock, home.off].map((x) => x.bridge.toFixed(1)).join(' → '));
  check('after the landing the line drawn is the way to the gate, and the display counts down on the stand', home.exit.line && home.exit.points !== home.push.points && /vacate left at A\d/.test(home.exit.msg) && /^1\d$/.test(home.dock.face.main) && home.dock.face.top === '737-800' && home.off.face.main === 'OK' && !home.off.line, `${home.exit.msg} | ${home.dock.face.main} | ${home.off.face.main}`);
  check('it ends at the gate with one debrief for the three parts, the landing\'s replay and the word on the landing', home.end.state === 'finished' && home.end.outcome === 'AT THE GATE' && home.end.rows.join() === 'Take-off,Landing,Taxi to the gate' && /gate/.test(home.end.legend) && home.end.replay === 'Watch the landing' && !home.errors.length, JSON.stringify(home.end) + home.errors.join());
  // air traffic control: the setting, the recordings on their own channel, the words on the screen
  await page.mouse.click(5, 5);                                          // a gesture: the sound may start
  const radio = await page.evaluate(async () => {
    const s = window.__sim, g = s.game, A = s.audio, el = (id) => document.getElementById(id), out = { on: s.ui.getOptions().atc }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
    el('opt-atc').checked = false; out.off = s.ui.getOptions().atc; el('opt-atc').checked = true;
    A.unlock(); out.clips = await A.loadRadio((await import('./js/atc.js')).recorded('27')); out.voices = await A.clipsReady;
    s.start({ mode: 'game', scenarioId: 'storm', startId: 'runway', seed: 5, sound: true, atc: true }); s.setTimeScale(1);
    const air = () => A.log.filter((e) => e.kind === 'radio');
    for (let i = 0; i < 60 && !(air().length && air()[0].via); i++) await wait(100);
    out.first = { ...air()[0] }; out.playing = !!A.radioNow && A.radioNow.id; out.sub = { shown: !el('radio').classList.contains('hidden'), who: el('radio').firstElementChild.textContent, text: el('radio').lastElementChild.textContent, cls: el('radio').className };
    // a warning over it: heard at once, the radio turned down and then back up
    const g0 = A.radioBus.gain.value; A.say('Sink rate', { priority: 2 }); await wait(250); out.duck = { before: g0, during: A.radioBus.gain.value, speaking: A.speaking, radioStill: !!A.radioNow };
    for (let i = 0; i < 40 && A.speaking; i++) await wait(100); await wait(700); out.duck.after = A.radioBus.gain.value;
    for (let i = 0; i < 150 && air().length < 2; i++) await wait(100); out.second = air()[1] && air()[1].text;
    g.quitToMenu(); await wait(50); out.quit = { hidden: el('radio').classList.contains('hidden'), playing: !!A.radioNow };
    // switched off: no words, no waiting
    s.start({ mode: 'game', scenarioId: 'clear', startId: 'gate', seed: 5, sound: false, atc: false }); g.action('departure'); out.plain = { towed: !!g.sim.aircraft.tow, sub: !el('radio').classList.contains('hidden') };
    out.errors = s.errors.slice(); g.quitToMenu(); return out;
  });
  check('Air traffic control is a setting, on at first; its 82 recordings load after the callouts', radio.on === true && radio.off === false && radio.clips === 82 && radio.voices >= 30, `${radio.clips} and ${radio.voices}`);
  check('the tower is heard from its recording, and its words are on the screen with who speaks', radio.first.text === 'takeoff-storm' && radio.first.via === 'clip' && radio.playing === 'takeoff-storm' && radio.sub.shown && radio.sub.who === 'TOWER' && /^Kestrel 421, wind 320\/22 gusting 36, runway 27, cleared for take-off\.$/.test(radio.sub.text) && radio.sub.cls === 'tower', JSON.stringify(radio.sub));
  check('a warning is not held up by it: spoken at once, the radio turned down under it and back up after', radio.duck.speaking && radio.duck.radioStill && radio.duck.during < radio.duck.before * 0.4 && radio.duck.after > radio.duck.before * 0.8, JSON.stringify(radio.duck));
  check('the first officer reads it back, and the end of the flight ends the radio', radio.second === 'takeoff-read' && radio.quit.hidden && !radio.quit.playing, radio.second);
  check('switched off, the tug comes at once and nobody speaks', radio.plain.towed && !radio.plain.sub && !radio.errors.length, JSON.stringify(radio.plain) + radio.errors.join());
  // an arrival that taxies to the gate, by the menu's choice
  const arrival = await page.evaluate(async () => {
    const s = window.__sim, g = s.game, w = s.world, el = (id) => document.getElementById(id), pick = (id) => document.querySelector(`[data-start="${id}"]`).click(), out = {};
    const shown = () => [...document.querySelectorAll('#flight-opts label')].filter((l) => !l.classList.contains('hidden')).map((l) => l.id);
    pick('gate'); out.gate = shown(); pick('runway'); out.runway = shown(); pick('short'); out.short = shown();
    out.pages = (await import('./js/ui.js')).SCHOOL_STEPS.length;
    out.stop = s.ui.getOptions().taxiIn; el('opt-after').value = 'gate'; const opts = s.ui.getOptions(); out.gateChosen = opts.taxiIn;
    const settle = () => { for (let i = 0; i < 6; i++) { s.presentation.frame(1 / 60, 1 / 60); s.view.update(1 / 60); } };
    s.start({ mode: 'game', scenarioId: 'clear', startId: 'short', seed: 7, sound: false }); settle(); out.plain = { free: w.freeStand, bridge: -w.jetBridge.position.x };
    s.start({ ...opts, mode: 'game', scenarioId: 'clear', demo: true, seed: 7, sound: false }); settle(); out.own = { free: w.freeStand, bridge: -w.jetBridge.position.x };
    for (let i = 0; i < 30 * 900 && g.state === 'flying'; i++) { g.update(1 / 30); if (i % 15 === 0) s.presentation.frame(1 / 30, 0.5); if (g.ctx.arrival && g.ctx.arrival.phase === 'taxi') out.line = w.taxiGuidance.line.visible; }
    settle(); out.end = { state: g.state, outcome: el('res-outcome').textContent, headline: el('res-headline').textContent, legend: el('lg-marks').textContent, rows: [...el('res-table').rows].slice(0, 2).map((r) => r.cells[0].querySelector('b').textContent), bridge: -w.jetBridge.position.x };
    // Flight School for it: the approach's pages and the taxi in's, before the last
    s.start({ mode: 'training', scenarioId: 'clear', startId: 'short', taxiIn: true, seed: 5, sound: false }); out.school = { count: el('school-step').textContent, titles: [] };
    for (let k = 0; k < 30 && g.state === 'school'; k++) { out.school.titles.push(el('school-title').textContent); el('school-next').click(); }
    // and from the runway with the gate chosen: the stand free, and the page after the take-off's
    g.quitToMenu(); s.start({ mode: 'training', scenarioId: 'clear', startId: 'runway', wholeFlight: true, taxiIn: true, seed: 5, sound: false });
    out.fromRunway = { free: w.freeStand, pages: [] }; for (let k = 0; k < 30 && g.state === 'school'; k++) { out.fromRunway.pages.push(el('school-title').textContent); el('school-next').click(); }
    settle(); out.fromRunway.bridge = -w.jetBridge.position.x;
    out.errors = s.errors.slice(); g.quitToMenu(); el('opt-after').value = 'stop'; pick('short');
    return out;
  });
  check('the menu shows each flight its own choices: After landing for an arrival, stop on the runway unless chosen', arrival.short.join() === 'opt-after-label' && !arrival.gate.includes('opt-after-label') && arrival.gate.length === 4 && arrival.runway.length === 3 && arrival.stop === false && arrival.gateChosen === true, JSON.stringify([arrival.gate, arrival.runway, arrival.short]));
  check('stand 4 is free, its jet bridge back, for an arrival that comes to it; otherwise the parked airliner keeps it', arrival.plain.free === null && arrival.plain.bridge > -0.01 && arrival.own.free === 3 && arrival.own.bridge < -1.9, JSON.stringify([arrival.plain, arrival.own]));
  check('it follows the line to the gate and ends there with one debrief', arrival.line && arrival.end.state === 'finished' && arrival.end.outcome === 'AT THE GATE' && /^Arrived — landing \d+, taxi in \d+$/.test(arrival.end.headline) && arrival.end.rows.join() === 'Landing,Taxi to the gate' && /■ gate/.test(arrival.end.legend) && arrival.end.bridge > -0.4 && arrival.fromRunway.free === 3 && arrival.fromRunway.bridge < -1.9 && arrival.fromRunway.pages.at(-1) === 'To the gate' && !arrival.errors.length, JSON.stringify(arrival.end) + arrival.errors.join());
  check('Flight School has a page for it, before the last one', arrival.school.count === `1 / ${arrival.pages + 1}` && arrival.school.titles.at(-2) === 'To the gate' && arrival.school.titles.at(-1) === 'Landing criteria', `${arrival.school.count}: ${arrival.school.titles.slice(-3).join(', ')}`);
  // Flight School before a departure: its own pages, each pointing at a part of the flight deck
  const school = await page.evaluate(async () => {
    const s = window.__sim, g = s.game, el = (id) => document.getElementById(id), ui = await import('./js/ui.js'), out = {};
    for (const [id, n] of [['gate', ui.DEPARTURE_STEPS.length], ['runway', ui.DEPARTURE_STEPS.length - ui.DEPARTURE_FROM_RUNWAY]]) {
      s.start({ mode: 'training', scenarioId: 'clear', startId: id, seed: 5, sound: false });
      const o = out[id] = { state: g.state, count: el('school-step').textContent, first: el('school-title').textContent, expected: n, titles: [], shown: !el('school').classList.contains('hidden') };
      for (let k = 0; k < n; k++) { o.titles.push(el('school-title').textContent); o.keys = (o.keys || 0) + (el('school-body').innerHTML.includes('<kbd>') ? 1 : 0); if (k < n - 1) el('school-next').click(); }
      o.last = el('school-next').textContent; el('school-next').click();
      o.after = { state: g.state, msg: el('mode-msg').textContent, hidden: el('school').classList.contains('hidden') };
    }
    out.anchors = ui.DEPARTURE_STEPS.map((p) => [p.anchor, !!s.view.anchorFor(p.anchor)]);
    const ts = s.world.taxiSigns; out.signs = ts ? { n: ts.signs.length, hold: ts.signs.filter((x) => x.yaw === 0).map((x) => x.panels.map((k) => ts.panels[k].text).join('|')) } : null;
    g.quitToMenu();
    return out;
  });
  check('Flight School from the gate: eight departure pages, then the pushback is offered',
    school.gate.state === 'school' && school.gate.shown && school.gate.count === '1 / 8' && school.gate.first === 'From the gate' && new Set(school.gate.titles).size === 8 && school.gate.keys >= 7 && school.gate.last === 'Start flying' && school.gate.after.state === 'flying' && school.gate.after.hidden && /GATE 4/.test(school.gate.after.msg),
    `${school.gate.count}: ${school.gate.titles.join(', ')}`);
  check('from the runway it starts at the take-off pages, then the clearance', school.runway.count === '1 / 6' && school.runway.first === 'Before take-off' && school.runway.after.state === 'flying' && /CLEARED FOR TAKE-OFF/.test(school.runway.after.msg), `${school.runway.count}: ${school.runway.first}`);
  check('taxiway signs: location and runway at the five holding points, directions along taxiway A', school.signs && school.signs.n === 15 && school.signs.hold.join() === 'A1|09,A2|09-27,A3|09-27,A4|09-27,A5|27', school.signs && school.signs.hold.join(' '));
  check('every page points at a part of the flight deck that exists', school.anchors.every(([, ok]) => ok), school.anchors.filter(([, ok]) => !ok).map(([a]) => a).join(', '));
  // the full procedures: a cold and dark flight deck and the overhead panel page
  const cold = await page.evaluate(async () => {
    const s = window.__sim, g = s.game, el = (id) => document.getElementById(id), out = {};
    const frames = (n) => { for (let i = 0; i < n; i++) { s.presentation.frame(0.3, 1 / 60); s.view.update(1 / 60); } };
    const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });   // a copy to read back: the display's own context is not for that
    const lit = () => { const c = s.cockpit.pfd.canvas; probe.canvas.width = c.width; probe.canvas.height = c.height; probe.drawImage(c, 0, 0); const d = probe.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 64) if (d[i] + d[i + 1] + d[i + 2] > 90) n++; return n; };
    document.querySelector('[data-start="gate"]').click(); out.menuGate = !el('opt-proc-label').classList.contains('hidden');
    document.querySelector('[data-start="runway"]').click(); out.menuRunway = el('opt-proc-label').classList.contains('hidden');
    s.start({ mode: 'game', scenarioId: 'clear', startId: 'gate', seed: 5, sound: false, procedures: 'full' }); s.setTimeScale(1);
    frames(4);
    out.cold = { msg: el('mode-msg').textContent, panelButton: !el('btn-panel').classList.contains('hidden'), pfdLit: lit(), open: !el('systems').classList.contains('hidden'), switches: document.querySelectorAll('.sys-sw').length };
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyO', key: 'o', bubbles: true })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyO', key: 'o', bubbles: true }));
    frames(2);
    out.opened = { open: !el('systems').classList.contains('hidden'), source: el('sys-source').textContent, current: document.querySelector('.sys-list.current h4')?.textContent, first: document.querySelector('.sys-list .first')?.textContent };
    const click = (id) => document.querySelector(`[data-sw="${id}"]`).click();
    click('battery'); click('groundPower');
    for (let i = 0; i < 240; i++) g.update(1 / 60);
    frames(4);
    const b = document.querySelector('[data-sw="battery"]');
    out.powered = { source: el('sys-source').textContent, batteryOn: b.classList.contains('on') && b.children[1].textContent === 'ON', gpuLight: document.querySelector('[data-sw="groundPower"] small').textContent, pumpLight: document.querySelector('[data-sw="fuelPump1"] small').className, pfdLit: lit(),
      ticked: document.querySelectorAll('.sys-list .done').length, gauges: el('sys-gauges').textContent.includes('HYD A') };
    el('sys-close').click(); frames(1); out.closed = el('systems').classList.contains('hidden');
    // a click on the 3D overhead opens the page; one on the windshield does not
    s.view.setMode('cockpit'); frames(30);
    const canvas = s.world.renderer.domElement, r = canvas.getBoundingClientRect(), press = (fx, fy) => canvas.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: r.left + r.width * fx, clientY: r.top + r.height * fy, bubbles: true, cancelable: true }));
    press(0.8, 0.08); frames(1); out.overheadClick = !el('systems').classList.contains('hidden');
    el('sys-close').click(); frames(1); press(0.49, 0.37); frames(1); out.windshieldClick = !el('systems').classList.contains('hidden'); s.inputManager.setMouse(false);
    el('btn-step').click(); frames(1); out.notReady = el('mode-msg').textContent;
    // the simplified gate start: no panel
    s.start({ mode: 'game', scenarioId: 'clear', startId: 'gate', seed: 5, sound: false }); frames(3);
    out.simple = { panelButton: !el('btn-panel').classList.contains('hidden'), pfdLit: lit() };
    out.errors = s.errors.slice(); g.quitToMenu();
    return out;
  });
  check('the menu offers the full procedures from the gate only', cold.menuGate && cold.menuRunway);
  check('cold and dark: the displays are dark, the overhead panel is offered', /COLD AND DARK/.test(cold.cold.msg) && cold.cold.panelButton && cold.cold.pfdLit === 0 && !cold.cold.open && cold.cold.switches === 31, JSON.stringify(cold.cold));
  check('O opens the panel page: 31 switches, the gauges, the POWER UP checklist with Battery ON first', cold.opened.open && /NO POWER/.test(cold.opened.source) && cold.opened.current === 'POWER UP' && /Battery ON/.test(cold.opened.first || ''), JSON.stringify(cold.opened));
  check('battery and ground power clicked: the switches show ON, the lights follow, two items are ticked and the displays come alive',
    /GROUND POWER/.test(cold.powered.source) && cold.powered.batteryOn && cold.powered.gpuLight === 'GRD POWER AVAILABLE' && cold.powered.pumpLight === 'amber' && cold.powered.pfdLit > 200 && cold.powered.ticked === 2 && cold.powered.gauges, JSON.stringify(cold.powered));
  check('a click on the flight deck\'s overhead opens the page; a click on the windshield does not', cold.overheadClick && !cold.windshieldClick);
  check('the page closes, and the tug still waits for the APU and the beacon', cold.closed && /PUSHBACK NOT READY/.test(cold.notReady) && /APU/.test(cold.notReady), cold.notReady);
  check('the simplified gate start has lit displays and no panel button', !cold.simple.panelButton && cold.simple.pfdLit > 200);
  check('no JavaScript errors with the full procedures', !cold.errors.length, cold.errors.join(' | '));
  check('no JavaScript errors in either departure', !flow.errors.length, flow.errors.join(' | '));
  // the other aircraft: drawn where the rules have them, their stands without a parked airliner, a
  // shadow on the ground, lights that blink; heard as one passes; none with the setting off
  const others = await page.evaluate(async () => {
    const s = window.__sim, g = s.game, w = s.world, el = (id) => document.getElementById(id), out = { on: s.ui.getOptions().traffic };
    el('opt-traffic').checked = false; out.off = s.ui.getOptions().traffic; el('opt-traffic').checked = true;
    await w.loadScenery();
    const run = (until) => { while (g.time < until && g.state === 'flying') g.update(1 / 30); s.view.update(0.02); }, mesh = (id) => { const j = w.traffic.jets.get(id), a = g.traffic && g.traffic.list.find((x) => x.id === id); return { shown: j.model.visible, shadow: j.shadow.visible, off: a ? Math.hypot(j.model.position.x - a.x, j.model.position.y - a.y, j.model.position.z - a.z) : null, gear: j.gear.visible, under: Math.abs(j.shadow.position.z - (a ? a.z : 0)), y: j.model.position.y }; };
    const flight = (o) => { s.start(Object.assign({ mode: 'game', scenarioId: 'clear', startId: 'gate', seed: 7, sound: false, demo: true, atc: true, traffic: true }, o)); g.sim.paused = false; };
    flight(); run(40); out.push = mesh('falcon'); out.tug = !!w.traffic.tug && w.traffic.tug.visible; const stands = () => [0, 1, 2, 3, 4].filter((i) => w.standTaken(i)).join() + (w.parkedAircraft.children.length === 5 && w.parkedAircraft.children.some((c, i) => c.visible === w.standTaken(i)) ? ' (not so)' : ''); out.stands = stands();
    while (g.state === 'flying' && !(g.traffic.get('osprey') && g.traffic.get('osprey').x < 1440)) g.update(1 / 30); s.view.update(0.02); s.view.update(0.02); out.landing = mesh('osprey'); const { TrafficView } = await import('./js/world/traffic-view.js'); out.loud = TrafficView.loudness(g.traffic.list, s.view.eye);
    out.blinks = new Set(Array.from({ length: 40 }, () => { w.traffic.update(0.05, g.traffic.list, s.view.eye, 60); return w.traffic.jets.get('osprey').lamps.strobe[0].visible; })).size;
    const d = g.efis.mode; out.nd = g.ndOpts().traffic.length; out.efis = d;
    g.quitToMenu(); s.view.update(0.02); out.menu = [...w.traffic.jets.values()].some((j) => j.model.visible);
    flight({ traffic: false, atc: false }); run(40); out.none = { shown: [...w.traffic.jets.values()].some((j) => j.model.visible || j.shadow.visible), stands: stands() };
    g.quitToMenu(); return out;
  });
  check('the other aircraft are drawn where they are, on their wheels and with a shadow: one pushed back by its tug, one landing in front', [others.push, others.landing].every((m) => m.shown && m.shadow && m.gear && m.off < 0.01 && m.under < 60) && others.tug && others.landing.y < 12, JSON.stringify([others.push, others.landing]));
  check('their stands and the flight\'s own have no parked airliner', others.stands === '1,3,4' && others.none.stands === '3', others.stands);
  check('one passing is heard, its strobes blink', others.loud > 0.2 && others.blinks === 2, `${others.loud.toFixed(2)}`);
  check('the setting is on, and turns them off; the menu has none', others.on === true && others.off === false && !others.none.shown && !others.menu);
  // runway 09: chosen by the wind or by hand; the lights, the line, the recordings and the photographs go with it
  const nine = await page.evaluate(async () => {
    const s = window.__sim, g = s.game, w = s.world, el = (id) => document.getElementById(id), L = w.lights, out = {}, { RUNWAY } = await import('./js/config.js');
    const cards = () => [...document.querySelectorAll('#scenario-row .wind')].map((e) => e.textContent).join(' | '), pick = (v) => { el('opt-runway').value = v; el('opt-runway').dispatchEvent(new Event('change')); };
    const papi = () => { const e = L.entries[L.papi[0]], a = L.points.geometry.getAttribute('position'), i = L.papi[0]; return [e.x, e.z, a.getX(i), a.getZ(i)].map(Math.round).join(); };
    out.wind = { cards: cards(), runway: s.ui.getOptions().runway, papi: papi() };
    s.ui.day = '09'; s.ui.refreshMenu(); out.east = { cards: cards(), runway: s.ui.getOptions().runway }; pick('27'); out.by27 = s.ui.getOptions().runway; pick('09'); out.by09 = s.ui.getOptions().runway; s.ui.day = '27'; s.ui.refreshMenu(); out.kept = s.ui.getOptions().runway;
    s.start({ ...s.ui.getOptions(), mode: 'game', scenarioId: 'clear', startId: 'gate', demo: true, seed: 7, sound: true }); g.sim.paused = false; s.audio.unlock(); await s.audio.radioReady;
    out.clips = ['takeoff-clear-09', 'taxi-09', 'stopping'].every((id) => s.audio.radioClips.has(id)) && !s.audio.radioClips.has('nonsense');
    while (g.state === 'flying' && g.ctx.departure.phase !== 'taxi') g.update(1 / 30); s.presentation.frame(1 / 30, 1 / 30); s.view.update(0.02);
    const line = w.taxiGuidance.line; line.geometry.computeBoundingBox(); out.flight = { runway: RUNWAY.ident, papi: papi(), line: line.visible && line.geometry.boundingBox.min.x < -1440, msg: el('mode-msg').textContent, hdg: Math.round(g.sim.state.heading * 180 / Math.PI) };
    s.start({ mode: 'game', scenarioId: 'clear', startId: 'short', runway: '09', seed: 7, sound: false }); g.sim.paused = false; s.view.update(0.02); s.view.update(0.02); out.whites = L.papiWhites(s.view.eye); out.x = g.sim.state.x;
    g.quitToMenu(); pick('wind'); s.start({ mode: 'game', scenarioId: 'clear', startId: 'short', seed: 7, sound: false }); out.back = { runway: RUNWAY.ident, papi: papi(), x: g.sim.state.x }; g.quitToMenu(); return out;
  });
  check('each weather says its wind and the runway it gives; an easterly day has 09', /^Wind 260° \/ 6 kt · Runway 27/.test(nine.wind.cards) && nine.wind.runway === '27' && /^Wind 100° \/ 6 kt · Runway 09 \| Wind 270° .* \| Wind 010° .* \| Wind 040° /.test(nine.east.cards) && nine.east.runway === '09', nine.east.cards);
  check('or the runway is chosen, and stays chosen when the wind changes', nine.by27 === '27' && nine.by09 === '09' && nine.kept === '09');
  check('from the gate to 09: its lights are the ones lit, the line leads to A1, the message and the recordings are its own', nine.flight.runway === '09' && nine.wind.papi === '1180,45,1180,45' && nine.flight.papi === '-1180,-45,-1180,-45' && nine.flight.line && /RUNWAY 09 VIA A, A1/.test(nine.flight.msg) && nine.flight.hdg === 270 && nine.clips, JSON.stringify(nine.flight));
  check('on its final the PAPI shows two white and two red; the next flight is back on 27', nine.whites === 2 && nine.x < -8000 && nine.back.runway === '27' && nine.back.papi === nine.wind.papi && nine.back.x > 8000, `${nine.whites} white`);
}

// --------------------------------------------------------------------------- failure consequences
if (want('fail')) {
  section('E6', 'Intentional errors: the simulation reacts with alarms and consequences');
  let r = await autoland('clear', 'short', { noGear: true }, { before: () => { window.__sim.input().gearDown = false; window.__sim.game.sim.aircraft.gearPos = 0; }, shotName: 'e2e-fail-gearup' });
  console.log(`  gear up: ${r.outcome} — ${r.headline}`);
  check('gear-up: "Too low, gear" warning and the configuration horn', said(r, /Too low, gear/) && r.gpws.some((e) => e.type === 'horn'), r.gpws.map((e) => e.text).join(', ').slice(0, 100));
  check('gear-up: belly landing outcome on the results screen', r.result && r.result.outcome === 'belly' && /BELLY/.test(r.outcome));
  check('gear-up: crash sound and screen flash', r.audio.some((a) => a.text === 'crash') && r.events.some((e) => e.type === 'damage'));
  // a phone speaker plays little below 400 Hz, so a thud is not enough: each sound rendered offline
  // and its loudest 200 ms between 400 Hz and 8 kHz compared with the engines' (dBFS)
  const band = await page.evaluate(async () => {
    const { AudioSystem } = await import(new URL('js/audio.js', location.href).href);
    const fft = (re, im) => {
      const n = re.length;
      for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
      for (let len = 2; len <= n; len <<= 1) {
        const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
        for (let i = 0; i < n; i += len) for (let k = 0, cr = 1, ci = 0; k < len / 2; k++) {
          const p = i + k, q = p + len / 2, vr = re[q] * cr - im[q] * ci, vi = re[q] * ci + im[q] * cr;
          re[q] = re[p] - vr; im[q] = im[p] - vi; re[p] += vr; im[p] += vi;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    };
    const st = (n1, kts, onGround) => ({ n1: [n1, n1], reverser: 0, tasKts: kts, speedbrake: 0, gearDown: true, groundSpeed: kts * 0.514, onGround, surface: 'runway', skidding: false, stallWarning: false });
    const out = {};
    for (const name of ['approach', 'rollout', 'touchdown', 'hardlanding', 'crash', 'voice', 'shaker']) {
      const fs = 48000, N = 1 << 18, ctx = new OfflineAudioContext(1, N, fs), a = new AudioSystem();
      a.init(ctx);
      if (name === 'approach') a.update(0.016, st(0.55, 145, false), {}); else if (name === 'rollout') a.update(0.016, st(0.3, 110, true), {});
      else if (name === 'voice') { await a.loadClips(); a.say('Sink rate', { priority: 2 }); } else if (name === 'shaker') a.startStickShaker(); else a.play(name);
      const re = Float64Array.from((await ctx.startRendering()).getChannelData(0)), im = new Float64Array(N);
      fft(re, im);
      for (let k = 0; k < N; k++) { const f = Math.min(k, N - k) * fs / N; if (f < 400 || f > 8000) { re[k] = 0; im[k] = 0; } im[k] = -im[k]; }
      fft(re, im);
      const w = fs * 0.2; let acc = 0, best = 0;
      for (let i = 0; i < N; i++) { const y = re[i] / N, z = i >= w ? re[i - w] / N : 0; acc += y * y - z * z; best = Math.max(best, acc); }
      out[name] = 10 * Math.log10(best / w + 1e-12);
    }
    return out;
  });
  const dB = (k) => `${fmt(band[k])} dB`;
  console.log(`  phone band: approach ${dB('approach')}, roll-out ${dB('rollout')}, touchdown ${dB('touchdown')}, hard landing ${dB('hardlanding')}, crash ${dB('crash')}, "Sink rate" ${dB('voice')}, stick shaker ${dB('shaker')}`);
  check('on a phone speaker a touchdown is heard over the roll-out (≥ 5 dB)', band.touchdown - band.rollout >= 5, fmt(band.touchdown - band.rollout) + ' dB');
  check('a hard landing clearly over it (≥ 10 dB)', band.hardlanding - band.rollout >= 10, fmt(band.hardlanding - band.rollout) + ' dB');
  check('a crash over the engines on approach (≥ 8 dB)', band.crash - band.approach >= 8, fmt(band.crash - band.approach) + ' dB');
  check('the voice warnings over the engines on approach (≥ 8 dB)', band.voice - band.approach >= 8, fmt(band.voice - band.approach) + ' dB');
  check('the stick shaker over them too (≥ 4 dB)', band.shaker - band.approach >= 4, fmt(band.shaker - band.approach) + ' dB');

  r = await autoland('clear', 'short', { noFlare: true }, {});
  console.log(`  no flare: ${r.outcome} — ${r.headline}`);
  check('no flare: hard landing recorded', r.result && r.result.touchdown.sink > 3.0 && r.result.notes.some((n) => /Hard landing/.test(n)), r.headline);
  check('no flare: "Sink rate" or hard-landing sound', said(r, /Sink rate/) || r.audio.some((a) => a.text === 'hardlanding'));

  r = await autoland('clear', 'short', { hardLanding: true }, { shotName: 'e2e-fail-crash' });
  console.log(`  pushed into the runway: ${r.outcome} — ${r.headline}`);
  check('pushed into the runway: crash / gear collapse with the aircraft destroyed', r.result && ['crash', 'collapse'].includes(r.result.outcome), r.headline);
  check('crash: "Sink rate"/"Pull up" warning was voiced', said(r, /Sink rate|Pull up/), r.gpws.map((e) => e.text).join(', ').slice(0, 100));

  r = await autoland('clear', 'short', { offsetM: 60 }, {});
  console.log(`  60 m right: ${r.outcome} — ${r.headline}`);
  check('landing beside the runway: "missed the runway"', r.result && r.result.outcome === 'missed');

  r = await autoland('clear', 'short', { noBrakes: true, useReversers: false, autobrake: 0 }, {});
  console.log(`  no brakes: ${r.outcome} — ${r.headline}`);
  check('no braking: runway overrun', r.result && r.result.outcome === 'overrun');

  r = await autoland('clear', 'short', { targetSpeedOffset: -32, flareHeight: 25 }, {});
  console.log(`  far too slow (Vref-27): ${r.outcome} — ${r.headline}`);
  check('flying too slowly: stick shaker / stall warning heard', r.audio.some((a) => /stick shaker/.test(a.text)) || said(r, /Stall/), r.audio.filter((a) => /stick|Stall/.test(a.text)).map((a) => a.text).join(', '));
  check('flying too slowly: airspeed penalised or a crash', (r.result && r.result.items.some((i) => /Airspeed/.test(i.label) && !i.ok)) || (r.result && !r.result.success), r.headline);
}

// --------------------------------------------------------------------------- go-around with the keyboard
if (want('ga')) {
  section('E7', 'Go-around flown with the keyboard from 500 ft, then reposition (check ride and Flight School)');
  for (const mode of ['game', 'training']) {
    const tag = mode === 'training' ? 'Flight School ' : '';
    await start({ scenarioId: 'clear', startId: 'short', mode, sound: false, skipSchool: true });
    await page.evaluate(() => { window.__sim.autopilot(); window.__sim.setTimeScale(6); });
    await waitFor(() => window.__sim.state().agl < 500 * 0.3048, 120000, '500 ft');
    await page.evaluate(() => { window.__sim.setTimeScale(1); window.__sim.disengage(); });
    const agl0 = (await S()).agl;
    await tap('KeyT');                       // TOGA
    let minAgl = agl0; const t0 = Date.now();
    // pilot: pulse the up arrow to hold ~12° pitch, raise the gear when climbing, flaps 15
    let gearUp = false, flapsSet = false;
    while (Date.now() - t0 < 60000) {
      const s = await S();
      minAgl = Math.min(minAgl, s.agl);
      const pitchDeg = s.pitch * 57.3;
      if (pitchDeg < 11) await holdKey('ArrowUp', 120); else if (pitchDeg > 14) await holdKey('ArrowDown', 100); else await page.waitForTimeout(100);
      if (Math.abs(s.roll) > 0.05) await holdKey(s.roll > 0 ? 'ArrowLeft' : 'ArrowRight', 80);
      if (!gearUp && s.vs > 2) { await tap('KeyG'); gearUp = true; }
      if (!flapsSet && s.agl > 400 * 0.3048) { await tap('KeyV'); flapsSet = true; }
      if (s.agl > 1100 * 0.3048) break;
    }
    const s1 = await S(); const ev = await page.evaluate(() => window.__sim.events().map((e) => e.type + ':' + e.text));
    check(tag + 'go-around: aircraft climbed away without touching down', s1.agl > 1000 * 0.3048 && !s1.onGround && minAgl > 20, `from ${fmt(agl0 / 0.3048, 0)} ft, lowest ${fmt(minAgl / 0.3048, 0)} ft, now ${fmt(s1.agl / 0.3048, 0)} ft, gear ${s1.gearDown ? 'down' : 'up'}`);
    check(tag + 'go-around: detected and announced', ev.some((e) => e.startsWith('goaround')) && (await page.evaluate(() => window.__sim.audioLog().some((a) => /Go around/.test(a.text)))), ev.filter((e) => e.startsWith('goaround')).join(', '));
    check(tag + 'go-around: gear retracted with G', !s1.gearDown);
    await shot(mode === 'training' ? 'e2e-goaround-school' : 'e2e-goaround');
    await tap('Backspace'); await page.waitForTimeout(300);
    const s2 = await S();
    check(tag + 'Backspace repositions for another approach (same 4 nm start)', s2.distToThreshold <= 4.02 * 1852 && s2.distToThreshold > 3.6 * 1852 && !s2.gaMode && s2.gameState === 'flying', `${fmt(s2.distToThreshold / 1852)} nm, ${fmt(s2.alt / 0.3048, 0)} ft`);
  }
}

// --------------------------------------------------------------------------- maps: the ND, the approach chart, the debrief map
if (want('maps')) {
  section('E17', 'Navigation display, approach chart and debrief map (desktop and phone), through a go-around');
  // a canvas's pixels, read from a throwaway copy (reading one 2D context again and again makes Chrome warn)
  const pixelsHelper = () => { window.__pixels = (c) => { const t = document.createElement('canvas'); t.width = c.width; t.height = c.height; const g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; }; };
  await page.evaluate(pixelsHelper);
  await start({ scenarioId: 'clear', startId: 'standard', mode: 'game', sound: false, seed: 3 });
  await frames(4);
  const nd = () => page.evaluate(() => { const g = window.__sim.game, l = window.__sim.cockpit.nd.last; return { efis: Object.assign({}, g.efis), mode: l.mode, range: l.range, fix: l.active ? l.active.name : null, ils: l.ilsText || null, knob: window.__sim.cockpit.efisKnobs ? window.__sim.cockpit.efisKnobs.mode[0].rotation.z : null }; });
  const n0 = await nd();
  check('the flight deck ND starts in MAP on the automatic range (20 nm at 10 nm out), FI27 next', n0.mode === 'MAP' && n0.range === 20 && n0.efis.auto && n0.fix === 'FI27', `${n0.mode} ${n0.range} nm, ${n0.fix}`);
  await tap('Period'); await frames(4); const n1 = await nd();
  await tap('Comma'); await tap('Comma'); await frames(4); const n2 = await nd();
  check('. and , turn the range knob (20 → 40, then 10) and the ND follows', n1.range === 40 && n2.range === 10 && !n2.efis.auto, `${n0.range} → ${n1.range} → ${n2.range}`);
  await tap('KeyK'); await frames(4); const n3 = await nd();
  check('K: APP, with the ILS ident, course and DME; the mode knob turns', n3.mode === 'APP' && n3.ils && n3.ils[0] === 'IWH 110.30' && /^DME \d/.test(n3.ils[2]) && n3.knob !== n0.knob, n3.ils ? n3.ils.join(' · ') : '');
  await tap('KeyK'); await frames(4); const n4 = await nd(); await tap('KeyK'); await frames(4); const n5 = await nd();
  check('K again: PLN, then MAP', n4.mode === 'PLN' && n5.mode === 'MAP');
  // the ND view: the camera leans in to the flight deck's ND; nothing copies it over the view
  const ndv = (p) => p.evaluate(() => {
    const s = window.__sim, v = s.view, c = document.getElementById('nd-view'), r = c.getBoundingClientRect(), el = s.world.renderer.domElement;
    const proj = v.cockpit.ndScreenRect(el.clientWidth, el.clientHeight), shown = getComputedStyle(c).display !== 'none';
    let lit = 0; if (shown) { const d = window.__pixels(c); for (let i = 0; i < d.length; i += 64) if (d[i] + d[i + 1] + d[i + 2] > 150) lit++; }
    const box = (id) => { const e = document.getElementById(id), q = e.getBoundingClientRect(); return { l: q.left, t: q.top, r: q.right, b: q.bottom, w: q.width, h: q.height, on: q.width > 0 && getComputedStyle(e).visibility !== 'hidden' }; };
    return { on: v.ndView, settled: v.ndSettled, shown, r: { x: r.left, y: r.top, w: r.width, h: r.height }, proj, backing: c.width, dpr: devicePixelRatio, lit, deck: s.world.drawCockpit, view: v.shown,
      bar: box('efis-bar'), rng: document.getElementById('efis-rng').textContent, btns: ['efis-rng-dn', 'efis-rng-up', 'efis-mode', 'efis-close'].map(box), map: document.getElementById('t-map') ? box('t-map') : null,
      spd: box('g-spd'), alt: box('g-alt'), hgsStyle: document.getElementById('hgs').style.cssText, efis: Object.assign({}, s.game.efis), copies: document.querySelectorAll('canvas').length,
      // what covers the other displays (the PFD, the standby instruments): the backdrop, or the flight deck itself
      // (the backdrop takes no pointer events, so this is read from its geometry and its stacking: it lies
      // in #hud, over the 3D view, and under the sharp ND drawn after it)
      shade: (() => {
        const sh = document.getElementById('nd-shade'), cs = getComputedStyle(sh), sr = sh.getBoundingClientRect();
        const visible = cs.visibility === 'visible' && Number(cs.opacity) > 0.99;
        const over = (a) => (visible && a && a.x >= sr.left && a.x <= sr.right && a.y >= sr.top && a.y <= sr.bottom ? 'nd-shade' : 'gl');
        const stacked = sh.parentElement.id === 'hud' && Number(getComputedStyle(sh.parentElement).zIndex) > 0 && !!(sh.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING);
        return { visible: visible && stacked, colour: cs.backgroundColor, pfd: over(v.anchorFor('pfd')), standby: over({ x: r.right + 60, y: r.top + r.height * 0.3 }) };
      })() };
  });
  const settle = (p) => p.waitForFunction(() => window.__sim.view.ndSettled && document.body.classList.contains('nd-ready'), null, { timeout: 60000 });
  const back = (p) => p.waitForFunction(() => !window.__sim.view.ndView && window.__sim.cockpit.focus === 0, null, { timeout: 60000 }).then(() => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))));
  await start({ scenarioId: 'clear', startId: 'standard', mode: 'game', sound: false, seed: 3 });     // the EFIS panel as a flight starts
  await frames(4);
  const aligned = (x) => x.proj && Math.abs(x.r.x - x.proj.x) < 1 && Math.abs(x.r.y - x.proj.y) < 1 && Math.abs(x.r.w - x.proj.w) < 1 && Math.abs(x.r.h - x.proj.h) < 1;
  const v0 = await ndv(page);
  check('the cockpit view: the flight deck\'s ND is the only one (no copy over the view)', !v0.on && !v0.shown && v0.view === 'cockpit', `${v0.copies} canvases on the page`);
  await tap('KeyJ'); await settle(page); await frames(3);
  const v1 = await ndv(page);
  check('J leans in to the ND: its sharp copy lies exactly on the 3D screen, at the screen\'s own resolution, drawn', v1.settled && v1.shown && aligned(v1) && v1.backing === Math.round(v1.r.w * v1.dpr) && v1.lit > 100 && v1.r.h > 0.6 * VH, `${Math.round(v1.r.w)} px square at ${Math.round(v1.r.x)},${Math.round(v1.r.y)}; ${v1.lit} lit samples`);
  check('the EFIS buttons sit below it with the range; on a computer the flight deck stays around it (no backdrop), as in an instrument view', v1.bar.on && v1.bar.t >= v1.r.y + v1.r.h && v1.rng === '20 NM' && v1.btns.every((b) => b.on) && !v1.shade.visible && v1.shade.pfd === 'gl', `PFD's place: ${v1.shade.pfd}`);
  await shot('e2e-nd-view');
  await page.click('#efis-rng-up'); await frames(6); const v2 = await ndv(page);
  await page.click('#efis-mode'); await frames(6); const v3 = await ndv(page);
  await page.click('#efis-rng-dn'); await page.click('#efis-mode'); await page.click('#efis-mode'); await frames(6); const v4 = await ndv(page);
  check('its buttons: + to 40 nm, the mode to APP, − back to 20, the mode round to MAP', v2.efis.range === 40 && v2.rng === '40 NM' && v3.efis.mode === 'APP' && v4.efis.range === 20 && v4.efis.mode === 'MAP', `${v2.rng}, ${v3.efis.mode}, ${v4.efis.range} nm ${v4.efis.mode}`);
  await page.click('#efis-close'); await back(page); const v5 = await ndv(page);
  check('✕ leans back out to the cockpit view', !v5.on && !v5.shown && v5.view === 'cockpit' && !v5.bar.on);
  await tap('KeyC'); await frames(4);
  await tap('Comma'); await settle(page); await frames(3); const v6 = await ndv(page);
  check('in the head-up view (no flight deck): the range key leans in to the flight deck\'s ND first, leaving the range', v6.settled && v6.deck && aligned(v6) && v6.efis.range === 20, `range ${v6.efis.range}`);
  await tap('KeyJ'); await back(page); const v7 = await ndv(page);
  check('J again: back to the head-up view, the flight deck hidden again', !v7.on && v7.view === 'hud' && !v7.deck && !v7.shown);
  await tap('KeyC'); await frames(3);
  const chart = () => page.evaluate(() => { const p = window.__sim.presentation, c = document.getElementById('chart'); return { open: p.chart.open, shown: !c.classList.contains('hidden'), state: window.__sim.game.state, own: p.lastChart ? p.lastChart.own : null }; });
  await tap('KeyE'); await frames(3); const c1 = await chart();
  check('E opens the approach chart over the flight (it flies on), with the aircraft on the plan and the profile', c1.open && c1.shown && c1.state === 'flying' && c1.own && c1.own.plan.inside && !!c1.own.profile, c1.own ? `${fmt(c1.own.distNm)} nm, ${fmt(c1.own.altFt, 0)} ft` : '');
  await simWait(4); await frames(12); const c2 = await chart();
  check('its own-ship moves with the aircraft', c2.own && c2.own.distNm < c1.own.distNm - 0.05, c2.own ? `${fmt(c1.own.distNm, 2)} → ${fmt(c2.own.distNm, 2)} nm` : '');
  await shot('e2e-chart');
  await tap('KeyE'); await frames(2);
  check('E closes it', !(await chart()).shown);
  await tap('KeyP'); await frames(2); await page.click('#btn-chart'); await frames(2); const c3 = await chart();
  await page.keyboard.press('Escape'); await frames(2); const c4 = await chart();
  check('the pause menu opens it; Esc closes the chart first (still paused)', c3.open && c3.state === 'paused' && !c4.open && c4.state === 'paused');
  await page.click('#btn-resume'); await frames(2);

  // the autoland goes around at 200 ft: what the PFD's FMA, the MCP and the ND show at each stage
  await start({ scenarioId: 'clear', startId: 'short', mode: 'game', sound: false, seed: 3 });
  await page.evaluate(() => {
    const s = window.__sim, g = s.game; s.autopilot(); s.setTimeScale(10);
    window.__maps = []; clearInterval(window.__mapsIv);
    window.__mapsIv = setInterval(() => {
      const a = g.demoAp, c = s.cockpit, l = c.nd.last; if (!a || !l || g.state !== 'flying') return;
      if (a.phase === 'approach' && !a.goArounds && g.sim.state.agl < 200 * 0.3048) a.goAround('forced for the test');
      const key = a.phase + (a.leg ? ':' + a.leg : '');
      if (!window.__maps.length || window.__maps[window.__maps.length - 1].key !== key) window.__maps.push({ key, n: 0 });
      const r = window.__maps[window.__maps.length - 1]; r.n++;
      if (r.n >= 3) r.last = { fma: c.pfd.fma.slice(), mcp: c._mcpKey, bug: Math.round(l.hdgBug), route: l.route && l.route.active, missed: l.missed && l.missed.active, fix: l.active && l.active.name, range: l.range };
    }, 40);
  });
  await waitFor(() => window.__sim.game.state === 'finished', 600000, 'the landing after the circuit');
  const stages = await page.evaluate(() => { clearInterval(window.__mapsIv); return window.__maps.filter((r) => r.last); });
  const at = (k) => stages.find((r) => r.key === k), ga = at('goaround'), legs = ['climb', 'crosswind', 'downwind', 'base', 'intercept'].map((l) => at('missed:' + l));
  const second = stages.filter((r) => r.key === 'approach').pop(), first = stages.find((r) => r.key === 'approach');
  check('before: LOC and G/S on the FMA, the route active, the bug on 270', first && first.last.fma[1] === 'LOC' && first.last.fma[2] === 'G/S' && first.last.route && first.last.mcp.split('|')[1] === '270', first ? `${first.last.fma.join(' ')}, MCP ${first.last.mcp}` : '');
  check('TO/GA: the FMA reads GA TO/GA TO/GA, the MCP the go-around speed, the ND the missed approach and FI27', ga && ga.last.fma.join(' ') === 'GA TO/GA TO/GA' && ga.last.missed && !ga.last.route && ga.last.fix === 'FI27' && ga.last.range === 20, ga ? `${ga.last.fma.join(' ')}, MCP ${ga.last.mcp}` : '');
  const legOk = legs.map((r, i) => r && r.last.fma[1] === 'HDG SEL' && r.last.mcp === `180|${[270, 180, 90, 360, 300][i]}|3000` && r.last.missed && r.last.fix === 'FI27');
  check('every circuit leg: HDG SEL, the MCP at 180 kt, the leg\'s heading and 3000 ft, the ND on the missed approach', legOk.every(Boolean), legs.map((r) => (r ? `${r.key.slice(7)} ${r.last.mcp} ${r.last.fma[2]} bug ${r.last.bug}°` : 'missing')).join(', '));
  check('the ND\'s heading bug sits at the top by the end of each leg (the heading is flown)', legs.every((r) => r && Math.abs(r.last.bug) <= 10), legs.map((r) => (r ? r.last.bug : '-')).join(' '));
  check('back on the ILS: LOC and G/S, the route active again, the threshold next', second && second !== first && second.last.fma[1] === 'LOC' && second.last.route && !second.last.missed && second.last.fix === 'RW27', second ? `${second.last.fma.join(' ')}, next ${second.last.fix}` : '');
  const res = await page.evaluate(() => {
    const d = window.__sim.presentation.lastDebrief, c = document.getElementById('res-map'), px = window.__pixels(c);
    let blue = 0, amber = 0, green = 0;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i], g = px[i + 1], b = px[i + 2];
      if (b > 200 && r < 120 && g > 130 && g < 200) blue++; else if (r > 200 && g > 140 && g < 210 && b < 80) amber++; else if (g > 180 && r < 110 && b > 90 && b < 150) green++;
    }
    const r = c.getBoundingClientRect();
    return { shown: !document.getElementById('results').classList.contains('hidden') && r.width > 300, ga: d.goArounds, td: d.touchdowns, farNm: d.profile.farNm, blue, amber, green };
  });
  check('the results show the debrief map: the approaches blue, the go-around and circuit amber, the roll-out green', res.shown && res.ga === 1 && res.td === 1 && res.blue > 300 && res.amber > 300 && res.green > 30, `${res.blue} blue, ${res.amber} amber, ${res.green} green px; profile to ${res.farNm} nm`);
  await shot('e2e-debrief-map');

  // a phone: the ND view by touch, and the chart
  const { ctx, mp, mf } = await phonePage();
  await mp.evaluate(pixelsHelper);
  await mp.evaluate(() => { const st = document.documentElement.style; st.setProperty('--sal', '59px'); st.setProperty('--sar', '59px'); st.setProperty('--sab', '21px'); });
  await mp.evaluate(() => window.__sim.start({ scenarioId: 'clear', startId: 'standard', mode: 'game', sound: false, seed: 3 }));
  await mf(3);
  const hgsIls = await mp.evaluate(() => { const c = document.getElementById('hgs').className, i = window.__sim.state().ils; return { loc: /\bloc\b/.test(c), gs: /\bgs\b/.test(c), locValid: i.locValid, gsValid: i.gsValid }; });
  check('phone: the head-up display\'s ILS diamonds show exactly the signals received', hgsIls.loc === hgsIls.locValid && hgsIls.gs === hgsIls.gsValid && hgsIls.loc, JSON.stringify(hgsIls));
  const w0 = await ndv(mp);
  check('phone, cockpit view: no copy of the ND over the view', !w0.on && !w0.shown && w0.map && w0.map.on);
  await mp.tap('#t-map'); await settle(mp); await mf(3);
  const w1 = await ndv(mp);
  const ctl = await mp.evaluate(() => [...document.querySelectorAll('#touch .tbtn, #t-lever-body, #t-rudder')].map((e) => { const q = e.getBoundingClientRect(); return { id: e.id, l: q.left, t: q.top, r: q.right, b: q.bottom, w: q.width }; }).filter((q) => q.w > 0 && q.id !== 't-map'));
  const hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
  const ndBox = { l: w1.r.x, t: w1.r.y, r: w1.r.x + w1.r.w, b: w1.r.y + w1.r.h };
  const clash = [['ND', ndBox], ['speed', w1.spd], ['altitude', w1.alt], ['EFIS buttons', w1.bar]].flatMap(([n, a]) => ctl.filter((c) => hit(a, c)).map((c) => `${n}/${c.id}`));
  check('phone: MAP leans in to the ND: sharp at the phone\'s full resolution, on its 3D screen', w1.settled && aligned(w1) && w1.backing === Math.round(w1.r.w * w1.dpr) && w1.lit > 100 && !w1.map.on, `${Math.round(w1.r.w)} px square (${w1.backing} px backing), MAP hidden`);
  check('phone: MAP shows only the map: an opaque backdrop hides the PFD and the standby instruments around it', w1.shade.visible && w1.shade.colour === 'rgb(6, 10, 15)' && w1.shade.pfd === 'nd-shade' && w1.shade.standby === 'nd-shade', `over the PFD: ${w1.shade.pfd}, right of the ND: ${w1.shade.standby}`);
  const viewLabel = await mp.evaluate(() => document.getElementById('t-view-mode').textContent);
  check('phone: VIEW reads MAP while it is open', viewLabel === 'MAP', viewLabel);
  check('phone: the ND, the speed and altitude beside it, and the EFIS buttons in the bottom row, all clear of the controls', clash.length === 0 && w1.spd.r <= ndBox.l && w1.alt.l >= ndBox.r && w1.bar.t >= ndBox.b && w1.btns.filter((b) => b.on).every((b) => b.w >= 34 && b.h >= 39), clash.join(', ') || `speed ${Math.round(w1.spd.l)}–${Math.round(w1.spd.r)}, ND ${Math.round(ndBox.l)}–${Math.round(ndBox.r)}, altitude ${Math.round(w1.alt.l)}–${Math.round(w1.alt.r)} px`);
  await snap(mp, 'e2e-phone-nd-view');
  await mp.tap('#efis-rng-up'); await mf(6); const e1 = (await ndv(mp)).efis;
  await mp.tap('#efis-mode'); await mf(6); const e2 = (await ndv(mp)).efis;
  await mp.tap('#efis-rng-dn'); await mf(6); const e3 = (await ndv(mp)).efis;
  check('phone: its buttons: + (40 nm), the mode (APP), − (20 nm)', e1.range === 40 && !e1.auto && e2.mode === 'APP' && e3.range === 20, `${e1.range} nm → ${e2.mode} → ${e3.range} nm`);
  await mp.tap('#t-view'); await back(mp); const w2 = await ndv(mp);
  check('phone: VIEW leans back out: the backdrop goes, MAP and the head-up readouts return to their places', !w2.on && !w2.shown && w2.view === 'cockpit' && w2.map.on && w2.hgsStyle === '' && w2.spd.on && !w2.shade.visible && w2.shade.pfd === 'gl');
  await mp.tap('#t-pause'); await mf(2); await mp.tap('#btn-chart'); await mf(3);
  const pc = () => mp.evaluate(() => ({ open: window.__sim.presentation.chart.open, zoom: document.getElementById('chart').classList.contains('zoom'), w: document.getElementById('chart-canvas').getBoundingClientRect().width }));
  const q1 = await pc(); await mp.tap('#chart-canvas'); await mf(2); const q2 = await pc();
  check('phone: the pause menu opens the chart; a tap zooms it to full size', q1.open && !q1.zoom && q1.w < 852 && q2.zoom && q2.w === 1200, `${Math.round(q1.w)} → ${Math.round(q2.w)} px wide`);
  await mp.tap('#chart-close'); await mf(2);
  check('phone: ✕ closes it (the pause menu is still there)', !(await pc()).open && (await mp.evaluate(() => window.__sim.game.state)) === 'paused');
  await ctx.close();
  await page.setViewportSize({ width: VW, height: VH });
}

// --------------------------------------------------------------------------- frame-rate decoupling in the browser
if (want('fps')) {
  section('E8', 'Physics time is decoupled from the render frame rate');
  await start({ scenarioId: 'clear', startId: 'standard', mode: 'game', sound: false });
  await page.waitForTimeout(300);
  // The physics must integrate exactly the frame time the loop hands it, at any frame rate. Sim time
  // and frame time are both counted inside the same frames, so a window edge falling mid-frame cannot
  // skew the ratio; time dropped by the loop's 1 s per-frame cap is reported separately.
  await frames(3);                                        // let the heavy first frames after a restart pass
  const m = await page.evaluate(async () => {
    const st = window.__sim.stats, sim0 = window.__sim.state().time, ft0 = st.frameTime, wt0 = st.wallTime, f0 = st.frames;
    await new Promise((r) => setTimeout(r, 4000));
    return { sim: window.__sim.state().time - sim0, frameTime: st.frameTime - ft0, wall: st.wallTime - wt0, frames: st.frames - f0, fps: st.fps };
  });
  check('sim time tracks the frame time at 1x regardless of fps', m.frames >= 3 && Math.abs(m.sim - m.frameTime) < Math.max(0.05 * m.frameTime, 1 / 60), `sim ${fmt(m.sim, 2)} s for ${fmt(m.frameTime, 2)} s of frame time over ${m.frames} frames at ${fmt(m.fps, 1)} fps; ${fmt(m.wall - m.frameTime, 2)} s dropped by the 1 s frame cap`);
  const m4 = await page.evaluate(async () => {
    window.__sim.setTimeScale(4);
    const st = window.__sim.stats, sim0 = window.__sim.state().time, ft0 = st.frameTime;
    await new Promise((r) => setTimeout(r, 3000));
    const out = { sim: window.__sim.state().time - sim0, frameTime: st.frameTime - ft0 };
    window.__sim.setTimeScale(1);
    return out;
  });
  check('time scale 4x advances the physics 4x the frame time', Math.abs(m4.sim / m4.frameTime - 4) < 0.2, `ratio ${fmt(m4.sim / m4.frameTime, 2)} (${fmt(m4.sim, 2)} s for ${fmt(m4.frameTime, 2)} s)`);
}

// --------------------------------------------------------------------------- mouse-yoke + keyboard landing (human control path, real time)
if (!quick && want('keyboard')) {
  section('E9', 'Landing flown through the mouse yoke and the keyboard (real input events, real time)');
  // without drawing the page runs at 10-40 fps here; a person on a laptop gets 60. Measure the frame rate and, when it is
  // very low, slow the simulation so the pilot still gets a human-like ~10 decisions per simulated second.
  await page.setViewportSize({ width: 800, height: 450 });
  await start({ scenarioId: 'clear', startId: 'short', mode: 'game', sound: false, seed: 5 });
  await page.waitForTimeout(2500);
  const fps = await page.evaluate(() => window.__sim.stats.fps);
  const scale = Math.max(0.35, Math.min(1, fps / 10));
  await page.evaluate((sc) => window.__sim.setTimeScale(sc), scale);
  console.log(`    render rate ${fmt(fps, 1)} fps -> simulation time scale ${fmt(scale, 2)}`);
  const cfg = await I();
  check('the short final starts configured: speedbrake armed, autobrake 2', cfg.speedbrakeArmed && cfg.autobrake === 2, `armed ${cfg.speedbrakeArmed}, autobrake ${cfg.autobrake}`);
  await tap('KeyN');                                                             // autobrake 3
  await page.mouse.click(400, 225); await frames(2);                             // engage the mouse yoke
  check('mouse yoke engaged for the landing', await page.evaluate(() => window.__sim.inputManager.mouseEngaged));
  // The pilot runs inside the page at frame rate and only produces the events a person would:
  // mouse moves for pitch/roll, key presses for throttle, rudder, brakes and reversers. It is the
  // same human-like pilot the playtest harness uses (test/human-pilot.browser.js).
  await page.addScriptTag({ path: path.join(root, 'test', 'human-pilot.browser.js') });
  await page.evaluate(() => window.installHumanPilot({}));
  const done = await waitFor(() => window.__sim.game.state === 'finished', 600000, 'landing to finish');
  await page.evaluate(() => window.__sim.setTimeScale(1));
  const r = await page.evaluate(() => ({ result: window.__sim.result(), rev: { used: !!window.__sim.game.ctx.usedReversers, slow: !!window.__sim.game.ctx.maxReverseSlow }, state: window.__sim.game.state, log: window.__sim.events().filter((e) => e.type === 'input').map((e) => e.text).slice(0, 12), trace: (window.__pilot.trace || []).slice(-24).map((x) => JSON.stringify(x)) }));
  if (!(r.result && r.result.success)) console.log('    trace:\n    ' + r.trace.join('\n    '));
  console.log(`  mouse+keyboard landing: ${r.result ? `${r.result.outcome} ${r.result.score} ${r.result.grade} — ${r.result.headline}` : 'not finished'} | inputs: ${r.log.join(', ')}`);
  check('mouse-yoke + keyboard approach ends with the aircraft stopped on the runway', done && r.result && r.result.success, r.result ? r.result.headline : 'no result');
  check('the roll-out: R held for max reverse, let go at 60 kts for reverse idle (nothing for the debrief)', r.rev.used && !r.rev.slow, JSON.stringify(r.rev));
  await shot('e2e-manual-landing');
  await page.setViewportSize({ width: VW, height: VH });
}

// --------------------------------------------------------------------------- phones: layout and touch controls
// A phone in landscape (iPhone 15 size, 852×393) with touch. Chromium has no notch to emulate, so the
// safe-area insets are set through the CSS variables the layout reads. Touches are real touch
// events sent through the DevTools protocol, which (unlike Playwright's tap) can hold several
// fingers at once.
async function phonePage() {
  // (motion access granted, as a player's phone does after its prompt: recent Chromium asks for it as Safari does)
  const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, permissions: ['accelerometer', 'gyroscope', 'magnetometer'] });
  const mp = await ctx.newPage();await functionalScene(mp);
  const bootLog = [];
  mp.on('console', (m) => { bootLog.push(`[${m.type()}] ${m.text()}`); if (m.type() === 'error' || m.type() === 'warning') consoleErrors.push(`[phone ${m.type()}] ${m.text()}`); });
  mp.on('pageerror', (e) => consoleErrors.push(`[phone pageerror] ${e.message}`));
  // the desktop page stays open for the final error check; shrunk, its software rendering costs little
  // while the phone groups run (late in a full run, a full-size one slowed the phone page's boot past a minute)
  await page.setViewportSize({ width: 320, height: 180 });
  const t0 = Date.now();
  await mp.goto(url + '/');
  try { await mp.waitForFunction(() => window.__sim, null, { timeout: 180000 }); await drawOff(mp); } catch (e) { console.log('    phone page did not boot:\n    ' + bootLog.slice(-10).join('\n    ')); throw e; }
  console.log(`    phone page booted in ${fmt((Date.now() - t0) / 1000, 1)} s`);
  const cdp = await ctx.newCDPSession(mp);
  const pts = new Map();
  // touchStart / touchMove take every finger on the screen; touchEnd takes the fingers lifted
  const list = (m) => [...m.entries()].map(([id, p]) => ({ x: p.x, y: p.y, id }));
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const fingers = {
    down: async (id, x, y) => { pts.set(id, { x, y }); await send('touchStart', list(pts)); },
    move: async (id, x, y) => { pts.set(id, { x, y }); await send('touchMove', list(pts)); },
    up: async (id) => { const p = pts.get(id); pts.delete(id); await send('touchEnd', [{ x: p.x, y: p.y, id }]); },
  };
  const mf = async (n) => { await mp.evaluate((n) => new Promise((res) => { const f0 = window.__sim.stats.frames; const chk = () => (window.__sim.stats.frames - f0 >= n ? res() : requestAnimationFrame(chk)); chk(); }), n); };
  const centreOf = (sel) => mp.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
  return { ctx, mp, fingers, mf, centreOf };
}

if (want('mobile')) {
  section('E10', 'Phone in landscape: layout, touch controls, multi-touch, rotation and pausing');
  const { ctx, mp, fingers, mf, centreOf } = await phonePage();
  const SAFE = { l: 59, r: 59, t: 0, b: 21 };
  await mp.evaluate((s) => { const st = document.documentElement.style; st.setProperty('--sal', s.l + 'px'); st.setProperty('--sar', s.r + 'px'); st.setProperty('--sat', s.t + 'px'); st.setProperty('--sab', s.b + 'px'); }, SAFE);
  const MS = () => mp.evaluate(() => { const s = window.__sim.state(), g = window.__sim.game; return { gameState: g.state, gaMode: g.ctx.gaMode, dist: s.distToThreshold, onGround: s.onGround }; });
  const MI = () => mp.evaluate(() => Object.assign({}, window.__sim.input()));
  await mf(2);
  check('a phone is detected as a touch device', await mp.evaluate(() => document.body.classList.contains('touch') && window.__sim.inputManager.touchMode));
  const menu = await mp.evaluate(() => { const t = document.querySelector('.menu-panel h1').getBoundingClientRect(), b = document.getElementById('btn-start').getBoundingClientRect(); return { titleTop: Math.round(t.top), startBottom: Math.round(b.bottom), vh: innerHeight }; });
  check('menu fits a 393 px tall screen: title and Start both visible without scrolling', menu.titleTop >= 0 && menu.startBottom <= menu.vh, `title at ${menu.titleTop} px, Start ends at ${menu.startBottom} of ${menu.vh}`);
  // the step button with its longest words: clear of the speed, the altitude and every control, in both views
  const stepFit = [];
  for (const [width, height, side, bottom] of [[852, 393, 59, 21], [926, 318, 50, 21], [812, 375, 50, 21], [667, 375, 0, 0], [667, 325, 0, 0]]) for (const mode of ['cockpit', 'hud']) {
    await mp.setViewportSize({ width, height }); await mp.evaluate(([l, b]) => { const st = document.documentElement.style; st.setProperty('--sal', l + 'px'); st.setProperty('--sar', l + 'px'); st.setProperty('--sab', b + 'px'); }, [side, bottom]); await mp.waitForTimeout(300);
    stepFit.push(await mp.evaluate((mode) => { const s = window.__sim; s.start({ scenarioId: 'clear', startId: 'gate', mode: 'game', sound: false, seed: 5 }); s.view.setMode(mode); for (let i = 0; i < 3; i++) s.presentation.frame(1 / 60, 0); s.ui.setStep('RELEASE PARKING BRAKE');
      const r = document.getElementById('btn-step').getBoundingClientRect(), hits = []; for (const e of document.querySelectorAll('#touch .tbtn, #t-lever-body, #t-rudder, #t-stick-zone .tbase, #g-spd, #g-alt, #g-loc, #mode-msg')) { const b = e.getBoundingClientRect(); if (b.width && b.height && b.left < r.right - 1 && b.right > r.left + 1 && b.top < r.bottom - 1 && b.bottom > r.top + 1) hits.push(e.id || e.className); } return { at: `${innerWidth}x${innerHeight} ${mode} ${[r.left, r.top, r.right, r.bottom].map(Math.round).join()}`, h: Math.round(r.height), hits }; }, mode));
  }
  check('the step button covers neither the speed, the altitude nor a control on a phone, in both views', stepFit.every((f) => !f.hits.length && f.h >= 36), JSON.stringify(stepFit.filter((f) => f.hits.length || f.h < 36)));
  const ownShade = await mp.evaluate(async () => { const s = window.__sim, m = s.world.traffic.own, at = async (y) => { s.start({ scenarioId: 'clear', startId: 'short', mode: 'game', sound: false, seed: 5 }); s.game.sim.aircraft.place({ x: 1000, y, z: 0, headingDeg: 270, iasKts: 145, flapIndex: 4, gearDown: true }); s.game.update(0.02); s.view.update(0.02); return { seen: m.visible, off: Math.hypot(m.position.x - 1000, m.position.z), dark: m.material.opacity }; }; return { low: await at(12), high: await at(90), far: await at(400) }; });
  await mp.evaluate(() => { const s = window.__sim; s.ui.setStep(''); s.view.setMode('cockpit'); s.game.quitToMenu(); });
  check('the aircraft has a shadow on the ground: nearer and darker the lower it is, none from high up', ownShade.low.seen && ownShade.high.seen && !ownShade.far.seen && ownShade.low.off < ownShade.high.off / 4 && ownShade.low.dark > ownShade.high.dark, JSON.stringify(ownShade));
  // the radio's words, the longest call, on three screens: clear of every control and of the speed and altitude
  const radioFit = [];
  // (a recent iPhone, the smallest with a notch, an iPhone SE without one, a tablet: size and side insets)
  const insets = (side, bottom) => mp.evaluate(([l, b]) => { const st = document.documentElement.style; st.setProperty('--sal', l + 'px'); st.setProperty('--sar', l + 'px'); st.setProperty('--sab', b + 'px'); }, [side, bottom]);
  for (const [width, height, side, bottom] of [[852, 393, 59, 21], [812, 375, 50, 21], [667, 375, 0, 0], [1180, 820, 0, 20], [1024, 768, 0, 0]]) {
    await mp.setViewportSize({ width, height }); await insets(side, bottom); await mp.waitForTimeout(400);
    radioFit.push(await mp.evaluate(async () => {
      const s = window.__sim, { PHRASES } = await import('./js/atc.js'), long = Object.values(PHRASES).reduce((a, b) => (b.show.length > a.show.length ? b : a)).show;
      s.start({ scenarioId: 'clear', startId: 'standard', mode: 'game', sound: false, seed: 5 }); for (let i = 0; i < 5; i++) s.presentation.frame(1 / 60, 0);
      s.ui.setRadio('APPROACH', long, 'approach');
      const box = (e) => e.getBoundingClientRect(), r = box(document.getElementById('radio')), hits = [];
      for (const e of document.querySelectorAll('#touch .tbtn, #t-lever-body, #t-rudder, #t-stick-zone .tbase, #g-spd, #g-alt')) { const b = box(e); if (b.width && b.height && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top) hits.push(`${e.id || e.className} ${[b.left, b.top, b.right, b.bottom].map(Math.round)}`); }
      const out = { at: [r.left, r.top, r.right, r.bottom].map(Math.round).join(), h: Math.round(r.height), inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, hits, lines: Math.round(r.height / 17) };
      s.ui.setRadio(''); s.game.quitToMenu(); return out;
    }));
  }
  await mp.setViewportSize({ width: 852, height: 393 }); await insets(SAFE.l, SAFE.b); await mp.waitForTimeout(400);
  check('a radio call\'s words fit between the controls on phones and a tablet, clear of the speed and the altitude', radioFit.every((x) => x.inside && !x.hits.length && x.h < 90), JSON.stringify(radioFit));
  await snap(mp, 'e2e-phone-menu');
  await mp.tap('#btn-start'); await mf(4);
  check('tapping Start begins the flight', (await MS()).gameState === 'flying');

  const lay = await mp.evaluate((S) => {
    const ids = ['t-gear', 't-autobrake', 't-flaps-up', 't-flaps-dn', 't-arm', 't-ext', 't-toga', 't-lever-body', 't-rudder', 't-stick-zone', 't-view', 't-pause', 't-help', 't-map', 't-ap'];
    const rects = ids.map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return { id, l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; });
    const W = innerWidth, H = innerHeight;
    const outside = rects.filter((r) => r.w === 0 || r.l < S.l || r.r > W - S.r || r.t < S.t || r.b > H - S.b).map((r) => r.id);
    const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
    const overlaps = [];
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) if (hit(rects[i], rects[j])) overlaps.push(rects[i].id + '/' + rects[j].id);
    const small = rects.filter((r) => r.w < 34 || r.h < 40).map((r) => `${r.id} ${Math.round(r.w)}×${Math.round(r.h)}`);
    const g = document.getElementById('hgs').getBoundingClientRect();
    const hgs = { l: g.left, r: g.right, t: g.top, b: g.bottom };
    const hgsHits = rects.filter((r) => r.id !== 't-stick-zone' && hit(r, hgs)).map((r) => r.id);
    return { outside, overlaps, small, hgsHits, strip: getComputedStyle(document.getElementById('hud-bottom')).display, ias: document.getElementById('g-ias').textContent, alt: document.getElementById('g-altv').textContent };
  }, SAFE);
  check('every touch control sits inside the notch and home-bar safe area', lay.outside.length === 0, lay.outside.join(', ') || '15 controls checked');
  check('no two touch controls overlap', lay.overlaps.length === 0, lay.overlaps.join(', '));
  check('touch targets are at least 34×40 px', lay.small.length === 0, lay.small.join(', '));
  check('the head-up display is clear of the buttons and levers', lay.hgsHits.length === 0, lay.hgsHits.join(', '));
  check('the head-up display replaces the desktop readout strip', lay.strip === 'none' && /^\d+$/.test(lay.ias) && /^\d+$/.test(lay.alt), `IAS ${lay.ias}, ALT ${lay.alt}`);
  await snap(mp, 'e2e-phone-flying');
  // the autopilot's panel takes the stick's place: inside the safe area, clear of every other control and
  // of the speed and altitude, big enough to touch, on every size down to Safari with its bars on an SE
  const panels = [];
  for (const [width, height, side, bottom] of [[852, 393, 59, 21], [812, 375, 50, 21], [667, 375, 0, 0], [640, 360, 0, 0], [852, 283, 59, 21], [812, 265, 50, 21], [667, 265, 0, 0], [1180, 820, 0, 20], [1024, 768, 0, 0]]) {
    await mp.setViewportSize({ width, height }); await insets(side, bottom); await mp.waitForTimeout(350);
    panels.push(await mp.evaluate(([W, H, side, bottom]) => {
      const s = window.__sim, g = s.game; s.start({ scenarioId: 'clear', startId: 'full', mode: 'game', sound: false, seed: 5, atc: true }); for (let i = 0; i < 60; i++) g.update(1 / 30); g.action('autopilot'); for (let i = 0; i < 5; i++) s.presentation.frame(1 / 60, 0);
      const box = (e) => e.getBoundingClientRect(), r = box(document.getElementById('mcp')), hits = [];
      for (const e of document.querySelectorAll('#touch .tbtn, #t-lever-body, #t-rudder, #t-stick-zone, #g-ias, #g-altv, #mode-msg')) { const b = box(e); if (b.width && b.height && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top) hits.push(e.id || e.className); }
      const small = [...document.querySelectorAll('#mcp button')].map(box).filter((b) => b.width && (b.width < 36 || b.height < 30)).length;
      const out = { size: `${W}x${H}`, h: Math.round(r.height), inside: r.right <= W - side && r.bottom <= H - bottom && r.top > 0, hits, small, stick: getComputedStyle(document.getElementById('t-stick-zone')).display, text: [...document.querySelectorAll('#mcp button')].filter((b) => b.scrollWidth > b.clientWidth + 1).length };
      g.quitToMenu(); return out;
    }, [width, height, side, bottom]));
  }
  await mp.setViewportSize({ width: 852, height: 393 }); await insets(SAFE.l, SAFE.b); await mp.waitForTimeout(350);
  check('the autopilot\'s panel stands where the stick was, clear of everything, on nine screens', panels.every((x) => x.inside && !x.hits.length && !x.small && !x.text && x.stick === 'none'), JSON.stringify(panels.filter((x) => !(x.inside && !x.hits.length && !x.small && !x.text && x.stick === 'none'))) || 'nine');
  // worked with real touches: on, a heading, the altitude held, what the controllers asked, off
  await mp.evaluate(() => { const s = window.__sim; s.start({ scenarioId: 'clear', startId: 'full', mode: 'game', sound: false, seed: 5, atc: true }); for (let i = 0; i < 30; i++) s.game.update(1 / 30); });
  const af = () => mp.evaluate(() => { const g = window.__sim.game, a = g.controls.autoflight; return { on: a.engaged, hdg: a.hdg, alt: a.alt, app: a.approach, btn: document.querySelector('#t-ap small').textContent, stick: getComputedStyle(document.getElementById('t-stick-zone')).display, told: document.querySelector('[data-what="alt"] .mcp-win').className }; });
  await mp.tap('#t-ap'); await mf(3); const p1 = await af();
  await mp.tap('[data-what="hdg"] [data-by="1"]'); await mf(2); const p2 = await af();
  const am = await centreOf('[data-what="alt"] [data-by="-1"]'); await fingers.down(1, am.x, am.y); await mp.waitForTimeout(900); await fingers.up(1); await mf(2); const p3 = await af();
  await mp.tap('[data-key="asCleared"]'); await mf(3); const p4 = await af(); await snap(mp, 'e2e-phone-autopilot');
  await mp.tap('#t-ap'); await mf(3); const p5 = await af();
  check('worked by touch: A/P on, a heading, the altitude held down, ATC sets what was asked, A/P off and the stick is back', p1.on && p1.btn === 'CMD' && p1.stick === 'none' && p1.told.includes('told') && p2.hdg === 280 && p3.alt <= 6000 && p3.alt >= 3500 && p4.hdg === 270 && p4.alt === 3000 && p4.app && !p4.told.includes('told') && !p5.on && p5.btn === 'OFF' && p5.stick !== 'none', JSON.stringify([p2.hdg, p3.alt, p4]));
  await mp.evaluate(() => window.__sim.game.quitToMenu()); await mp.tap('#btn-start'); await mf(4);
  // the same rules on other phones, in each state that shows other buttons (BRAKE on the ground,
  // REPOSITION in a go-around, CENTER with tilt): iPhone SE and a 640×360 Android (no notch), the
  // narrowest notched iPhone (13 mini, 812×375 with 50 px side insets), and short screens, where
  // Safari's address and tab bars in landscape leave 265–330 px (the compact layout)
  const setSafe = (s) => mp.evaluate((s) => { const st = document.documentElement.style; st.setProperty('--sal', s.l + 'px'); st.setProperty('--sar', s.r + 'px'); st.setProperty('--sat', s.t + 'px'); st.setProperty('--sab', s.b + 'px'); }, s);
  const N0 = { l: 0, r: 0, t: 0, b: 0 };
  const SIZES = [
    { width: 667, height: 375, safe: N0 }, { width: 640, height: 360, safe: N0 }, { width: 812, height: 375, safe: { l: 50, r: 50, t: 0, b: 21 } },
    { width: 932, height: 320, safe: SAFE, name: 'iPhone Pro Max, Safari with tab bar' }, { width: 852, height: 283, safe: SAFE, name: 'iPhone 15, Safari with tab bar' },
    { width: 812, height: 265, safe: { l: 50, r: 50, t: 0, b: 21 }, name: 'iPhone 13 mini, Safari with tab bar' }, { width: 667, height: 265, safe: N0, name: 'iPhone SE, Safari with tab bar' },
    { width: 640, height: 304, safe: N0, name: 'Android, Chrome' },
  ];
  for (const vp of SIZES) {
    await mp.setViewportSize({ width: vp.width, height: vp.height }); await setSafe(vp.safe); await mf(3);
    const bad = await mp.evaluate((S) => {
      const bad = [];
      for (const state of ['air', 'go-around', 'ground', 'tilt']) {
        const show = (id, on) => document.getElementById(id).classList.toggle('hidden', !on);
        show('t-reposition', state === 'go-around'); show('t-brake', state === 'ground'); document.body.classList.toggle('tilt', state === 'tilt');
        const ids = ['t-gear', 't-autobrake', 't-flaps-up', 't-flaps-dn', 't-arm', 't-ext', 't-toga', 't-lever-body', 't-rudder', 't-stick-zone', 't-view', 't-pause', 't-help', 't-reposition', 't-brake', 't-center', 't-map', 'hgs'];
        const rects = ids.map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return { id, l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }).filter((r) => r.w > 0);
        const hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
        // the head-up display and CENTER may lie over the stick's area (it has no drawn edge)
        const allowed = (a, b) => [a, b].includes('t-stick-zone') && ([a, b].includes('hgs') || [a, b].includes('t-center'));
        for (const r of rects) if (r.id !== 'hgs' && (r.l < S.l - 0.5 || r.t < S.t - 0.5 || r.r > innerWidth - S.r + 0.5 || r.b > innerHeight - S.b + 0.5)) bad.push(`${state}: ${r.id} outside the safe area`);
        for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) if (!allowed(rects[i].id, rects[j].id) && hit(rects[i], rects[j])) bad.push(`${state}: ${rects[i].id}/${rects[j].id}`);
        for (const r of rects) if (!['hgs', 't-stick-zone'].includes(r.id) && (r.w < 34 || r.h < 39)) bad.push(`${state}: ${r.id} ${Math.round(r.w)}×${Math.round(r.h)}`);
        // the thrust lever keeps a usable travel
        const tr = document.querySelector('#t-lever .ttrack').getBoundingClientRect().height;
        if (tr < 80) bad.push(`${state}: lever travel ${Math.round(tr)} px`);
      }
      document.getElementById('t-reposition').classList.add('hidden'); document.getElementById('t-brake').classList.add('hidden'); document.body.classList.remove('tilt');
      return bad;
    }, vp.safe);
    // the ND view (MAP): the display, the speed and altitude beside it and the EFIS buttons, clear of
    // every control and inside the safe area; the display at least 140 px
    await mp.evaluate(() => window.__sim.inputManager.emit('ndView'));
    await mp.waitForFunction(() => window.__sim.view.ndSettled && document.body.classList.contains('nd-ready'), null, { timeout: 60000 });
    await mf(3);
    bad.push(...await mp.evaluate((S) => {
      const out = [], q = (e) => { const r = e.getBoundingClientRect(); return { id: e.id, l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
      const ctl = [...document.querySelectorAll('#touch .tbtn, #t-lever-body, #t-rudder')].map(q).filter((r) => r.w > 0 && r.id !== 't-map');
      const mine = [q(document.getElementById('nd-view')), q(document.getElementById('g-spd')), q(document.getElementById('g-alt')), ...[...document.querySelectorAll('#efis-bar button')].map(q).filter((r) => r.w > 0)];
      const hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
      for (const m of mine) {
        for (const c of ctl) if (hit(m, c)) out.push(`ND view: ${m.id}/${c.id}`);
        if (m.l < S.l - 0.5 || m.t < S.t - 0.5 || m.r > innerWidth - S.r + 0.5 || m.b > innerHeight - S.b + 0.5) out.push(`ND view: ${m.id} outside the safe area`);
        if (m.id.startsWith('efis') && (m.w < 34 || m.h < 39)) out.push(`ND view: ${m.id} ${Math.round(m.w)}×${Math.round(m.h)}`);
      }
      if (mine[0].w < 140) out.push(`ND view: the display only ${Math.round(mine[0].w)} px`);
      return out;
    }, vp.safe));
    const ndPx = await mp.evaluate(() => Math.round(document.getElementById('nd-view').getBoundingClientRect().width));
    await mp.evaluate(() => window.__sim.inputManager.emit('ndView'));
    await mp.waitForFunction(() => window.__sim.cockpit.focus === 0, null, { timeout: 60000 }); await mf(2);
    const compact = await mp.evaluate(() => document.body.classList.contains('compact'));
    check(`${vp.width}×${vp.height}${vp.name ? ` (${vp.name})` : ''}: controls inside the safe area, apart, at least 34×39 px, lever travel ≥ 80 px, in every state and in the ND view`, bad.length === 0, bad.join(', ') || `${compact ? 'compact' : 'full'} layout, ND ${ndPx} px`);
    if (vp.width === 932 && vp.height === 320) await snap(mp, 'e2e-phone-safari-toolbars');
  }
  await mp.setViewportSize({ width: 852, height: 393 }); await setSafe(SAFE); await mf(2);

  // The flight has been flying through the layout checks, which take minutes on a loaded machine.
  // The control checks below need it in the air, not at a point of the approach: put it 7 nm out,
  // level at 2,300 ft in its configuration, and slow the simulation (as E12 does), so a slow
  // renderer cannot land it before they finish. REPOSITION still takes it back to the 10 nm start.
  await mp.evaluate(async () => {
    const { RUNWAY, NM, FT } = await import('./js/config.js'), s = window.__sim, inp = s.input();
    s.game.sim.aircraft.place({ x: RUNWAY.thresholdX + 7 * NM, y: 2300 * FT, z: 0, headingDeg: RUNWAY.headingDeg, iasKts: 175, flapIndex: inp.flapIndex, gearDown: inp.gearDown });
    s.setTimeScale(0.2);
  });

  // buttons: real taps
  const i0 = await MI();
  await mp.tap('#t-gear'); await mp.tap('#t-flaps-dn'); await mp.tap('#t-arm'); await mp.tap('#t-autobrake'); await mp.tap('#t-autobrake'); await mf(2);
  const i1 = await MI();
  check('GEAR, FLAPS +, ARM and A/BRK buttons drive the aircraft', i1.gearDown !== i0.gearDown && i1.flapIndex === i0.flapIndex + 1 && i1.speedbrakeArmed && i1.autobrake === 2, `gear ${i1.gearDown}, flaps ${i0.flapIndex}→${i1.flapIndex}, armed ${i1.speedbrakeArmed}, autobrake ${i1.autobrake}`);
  const btnTxt = await mp.evaluate(() => ({ flaps: document.getElementById('t-flaps-val').textContent, ab: document.querySelector('#t-autobrake b').textContent, armOn: document.getElementById('t-arm').classList.contains('on') }));
  check('the buttons show the new settings', btnTxt.ab === '2' && btnTxt.armOn && Number(btnTxt.flaps) > 0, JSON.stringify(btnTxt));
  const atBtn = () => mp.evaluate(() => ({ on: window.__sim.game.controls.autothrottle.engaged, lit: document.getElementById('t-at').classList.contains('on'), mode: document.querySelector('#t-at small').textContent }));
  await mp.tap('#t-at'); await mf(2); const atOn = await atBtn();
  await mp.tap('#t-at'); await mf(2); const atOff = await atBtn();
  check('A/T beside the lever engages the autothrottle and shows its mode; again, off', atOn.on && atOn.lit && atOn.mode === 'MCP SPD' && !atOff.on && !atOff.lit && atOff.mode === 'OFF', `${JSON.stringify(atOn)} → ${JSON.stringify(atOff)}`);
  await mp.tap('#t-flaps-up'); await mp.tap('#t-ext'); await mf(2);
  const i2 = await MI();
  check('FLAPS − and EXT (speedbrakes out) work', i2.flapIndex === i0.flapIndex && i2.speedbrake === 1 && !i2.speedbrakeArmed, `flaps ${i2.flapIndex}, speedbrake ${i2.speedbrake}`);
  await mp.tap('#t-ext'); await mf(1);

  // the stick, and two thumbs at once
  const base = await centreOf('#t-stick-zone .tbase');
  await fingers.down(1, base.x, base.y); await fingers.move(1, base.x, base.y - 45); await mf(3);
  const s1 = await MI();
  check('stick up = nose up', s1.pitch > 0.3, `pitch input ${fmt(s1.pitch, 2)}`);
  const handle = await centreOf('#t-lever .thandle');
  await fingers.down(2, handle.x, handle.y); await fingers.move(2, handle.x, handle.y + 30); await mf(3);
  const s2 = await MI();
  check('two thumbs at once: the thrust lever moves while the stick is held', s2.throttle < s1.throttle - 0.1 && s2.pitch > 0.3, `throttle ${fmt(s1.throttle, 2)}→${fmt(s2.throttle, 2)}, pitch ${fmt(s2.pitch, 2)}`);
  await fingers.up(2); await mf(3);
  const s3 = await MI();
  check('the thrust lever stays where it was left; the other thumb keeps the stick', Math.abs(s3.throttle - s2.throttle) < 0.01 && s3.pitch > 0.3, `throttle ${fmt(s3.throttle, 2)}, pitch ${fmt(s3.pitch, 2)}`);
  await fingers.move(1, base.x + 45, base.y); await mf(3);
  const s4 = await MI();
  check('stick right = roll right', s4.roll > 0.3 && Math.abs(s4.pitch) < 0.1, `roll ${fmt(s4.roll, 2)}, pitch ${fmt(s4.pitch, 2)}`);
  await fingers.up(1); await mf(2); await simWaitOn(mp, 0.5);   // the spring takes ~0.3 s of flight time
  const s5 = await MI();
  check('released, the stick springs back to centre', Math.abs(s5.pitch) < 0.02 && Math.abs(s5.roll) < 0.02, `pitch ${fmt(s5.pitch, 3)}, roll ${fmt(s5.roll, 3)}`);
  const lv = await centreOf('#t-lever .thandle');
  await fingers.down(3, lv.x, lv.y); await fingers.move(3, lv.x, lv.y + 220); await fingers.up(3); await mf(3);
  const s6 = await MI();
  check('in the air the lever stops at idle: the reverse gate stays shut', s6.throttle === 0 && !s6.reverse, `throttle ${s6.throttle}, reverse ${s6.reverse}`);
  const rd = await centreOf('#t-rudder');
  await fingers.down(4, rd.x, rd.y); await fingers.move(4, rd.x + 50, rd.y); await mf(3);
  const s7 = await MI();
  await fingers.up(4); await mf(2); await simWaitOn(mp, 0.5);
  const s8 = await MI();
  check('rudder strip: right = right rudder, and it springs back', s7.yaw > 0.4 && Math.abs(s8.yaw) < 0.02, `yaw ${fmt(s7.yaw, 2)} → ${fmt(s8.yaw, 3)}`);
  await fingers.down(5, 430, 60); await fingers.move(5, 330, 60); await mf(2);
  const lk = await mp.evaluate(() => window.__sim.inputManager.look.yaw);
  await fingers.up(5); await mf(1);
  const lk2 = await mp.evaluate(() => window.__sim.inputManager.look.yaw);
  check('dragging on the windshield looks around and lets go straight ahead', Math.abs(lk) > 0.3 && lk2 === 0, `look yaw ${fmt(lk, 2)} → ${lk2}`);
  const vstate = () => mp.evaluate(() => ({ down: window.__sim.inputManager.look.down, mode: window.__sim.view.mode, label: document.getElementById('t-view-mode').textContent }));
  await mp.tap('#t-view'); await mf(2); const v1 = await vstate();
  await mp.tap('#t-view'); await mf(2); const v2 = await vstate();
  await mp.tap('#t-view'); await mf(2); const v3 = await vstate();
  check('VIEW cycles cockpit → panel → head-up → cockpit, and says which', v1.down && v1.mode === 'cockpit' && v1.label === 'PANEL' && !v2.down && v2.mode === 'hud' && v2.label === 'HEAD-UP' && !v3.down && v3.mode === 'cockpit' && v3.label === 'COCKPIT', JSON.stringify([v1, v2, v3]));

  // go-around and reposition through the buttons
  await mp.tap('#t-toga'); await mf(2);
  const g1 = await MS(), gi = await MI();
  const repVisible = await mp.evaluate(() => !document.getElementById('t-reposition').classList.contains('hidden'));
  check('TO/GA gives full thrust, starts a go-around and offers REPOSITION', gi.throttle === 1 && g1.gaMode && repVisible);
  const gaDist = g1.dist;
  await mp.tap('#t-reposition'); await mf(2);
  const g2 = await MS();
  const repositioned = await mp.evaluate(() => window.__sim.events().some((e) => e.type === 'reposition'));
  check('REPOSITION puts the aircraft back on final', repositioned && !g2.gaMode && g2.dist <= 10.02 * 1852 && g2.dist > gaDist + 0.2 * 1852 && await mp.evaluate(() => document.getElementById('t-reposition').classList.contains('hidden')), `${fmt(gaDist / 1852)} → ${fmt(g2.dist / 1852)} nm`);
  await mp.evaluate(() => window.__sim.setTimeScale(1));

  // pause, rotation, leaving the app
  await mp.tap('#t-pause'); await mf(1);
  check('the pause button pauses', (await MS()).gameState === 'paused' && await mp.evaluate(() => !document.getElementById('pause').classList.contains('hidden')));
  await mp.tap('#btn-resume'); await mf(1);
  await mp.setViewportSize({ width: 393, height: 852 }); await mf(2);
  const rot = await mp.evaluate(() => ({ shown: !document.getElementById('rotate').classList.contains('hidden'), state: window.__sim.game.state }));
  check('turning the phone upright pauses and asks for landscape', rot.shown && rot.state === 'paused', JSON.stringify(rot));
  await snap(mp, 'e2e-phone-portrait');
  await mp.setViewportSize({ width: 852, height: 393 }); await mf(2);
  check('back in landscape the rotate screen goes and the flight waits for Resume', await mp.evaluate(() => document.getElementById('rotate').classList.contains('hidden') && window.__sim.game.state === 'paused'));
  await mp.tap('#btn-resume'); await mf(1);
  await mp.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.visibilityState; });
  check('switching away from the browser pauses the flight', (await MS()).gameState === 'paused');

  // the autoland demo hands over when the stick is touched
  await mp.evaluate(() => window.__sim.start({ scenarioId: 'clear', startId: 'standard', mode: 'game', sound: false, demo: true })); await mf(2);
  const b2 = await centreOf('#t-stick-zone .tbase');
  await fingers.down(1, b2.x, b2.y); await fingers.move(1, b2.x, b2.y - 10); await mf(3); await fingers.up(1); await mf(1);
  check('touching the stick takes over from the autoland demo', await mp.evaluate(() => window.__sim.game.demoAp === null && window.__sim.events().some((e) => e.type === 'demo' && e.text === 'disengaged')));

  // Flight School on a phone: touch wording and highlights on the touch controls
  await mp.evaluate(() => window.__sim.start({ scenarioId: 'clear', startId: 'short', mode: 'training', sound: false })); await mf(3);
  const total = parseInt((await mp.evaluate(() => document.getElementById('school-step').textContent)).split('/')[1], 10);
  let kbdSeen = 0, chips = 0, framed = 0, domAnchors = 0, cardOk = true;
  for (let k = 0; k < total; k++) {
    await mf(2); await mp.waitForTimeout(400); await mf(1);   // the highlight glides to its target over 0.3 s
    const info = await mp.evaluate((k) => {
      const body = document.getElementById('school-body');
      const h = document.getElementById('school-highlight').getBoundingClientRect();
      const card = document.getElementById('school-card').getBoundingClientRect();
      return { kbd: body.innerHTML.includes('<kbd>'), chips: body.querySelectorAll('.tc').length, h: { l: h.left, t: h.top, r: h.right, b: h.bottom }, card: { l: card.left, t: card.top, r: card.right, b: card.bottom }, W: innerWidth, H: innerHeight };
    }, k);
    const anchor = await mp.evaluate(async (k) => { const m = await import('./js/ui.js'); return m.schoolPage(m.SCHOOL_STEPS[k]).anchor; }, k);
    if (info.kbd) kbdSeen++;
    if (info.chips) chips++;
    if (anchor[0] === '#') {
      domAnchors++;
      const r = await mp.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }, anchor);
      if (info.h.l <= r.l && info.h.t <= r.t && info.h.r >= r.r && info.h.b >= r.b) framed++;
      else console.log(`    step ${k + 1}: highlight does not frame ${anchor}`);
    }
    if (info.card.l < 0 || info.card.t < 0 || info.card.r > info.W || info.card.b > info.H) { cardOk = false; console.log(`    step ${k + 1}: card off screen ${JSON.stringify(info.card)}`); }
    if (k === 6) await snap(mp, 'e2e-phone-school');
    if (k < total - 1) { await mp.tap('#school-next'); }
  }
  check('Flight School on a phone names the touch controls, never keys', kbdSeen === 0 && chips >= 8, `${chips} of ${total} pages show touch controls, ${kbdSeen} show keys`);
  check('each touch page frames its control or display', framed === domAnchors && domAnchors === total, `${framed}/${domAnchors} framed`);
  check('the school card stays on screen', cardOk);
  await mp.tap('#school-next'); await mf(4);
  await mp.waitForTimeout(1500); await mf(2);
  const instr = await mp.evaluate(() => document.getElementById('instructor').innerHTML);
  check('instructor hints use the touch controls', instr.length > 10 && !instr.includes('<kbd>'), instr.replace(/<[^>]+>/g, '').slice(0, 70));
  const perr = await mp.evaluate(() => window.__sim.errors);
  check('no JavaScript errors on the phone', perr.length === 0, perr.slice(0, 3).join(' | '));
  await ctx.close();
}

// --------------------------------------------------------------------------- phones: a landing flown with the touch controls
if (!quick && want('touchland')) {
  section('E11', 'Landing flown through the touch controls (phone, real time)');
  const { ctx, mp, mf } = await phonePage();
  await mp.evaluate(() => window.__sim.start({ scenarioId: 'clear', startId: 'short', mode: 'game', sound: false, seed: 5 }));
  await mp.waitForTimeout(2500); await mf(3); await mp.waitForTimeout(1000);
  const fps = await mp.evaluate(() => window.__sim.stats.fps);
  const scale = Math.max(0.35, Math.min(1, fps / 10));
  await mp.evaluate((sc) => window.__sim.setTimeScale(sc), scale);
  console.log(`    render rate ${fmt(fps, 1)} fps -> simulation time scale ${fmt(scale, 2)}`);
  await mp.tap('#t-autobrake'); await mf(1);   // a real tap: the short final starts armed at autobrake 2, now 3
  // the same human-like pilot, flying through the stick, thrust lever, rudder strip, REV gate and BRAKE button
  await mp.addScriptTag({ path: path.join(root, 'test', 'human-pilot.browser.js') });
  await mp.evaluate(() => window.installHumanPilot({ input: 'touch' }));
  let done = true;
  try { await mp.waitForFunction(() => window.__sim.game.state === 'finished', null, { timeout: 600000 }); } catch (e) { done = false; console.log('    (timeout waiting for the landing to finish)'); }
  await mp.evaluate(() => window.__sim.setTimeScale(1));
  const r = await mp.evaluate(() => ({ result: window.__sim.result(), rev: { used: !!window.__sim.game.ctx.usedReversers, slow: !!window.__sim.game.ctx.maxReverseSlow }, log: window.__sim.events().filter((e) => e.type === 'input').map((e) => e.text), mouse: window.__sim.inputManager.mouseEngaged, trace: (window.__pilot.trace || []).slice(-24).map((x) => JSON.stringify(x)) }));
  if (!(r.result && r.result.success)) console.log('    trace:\n    ' + r.trace.join('\n    '));
  console.log(`  touch landing: ${r.result ? `${r.result.outcome} ${r.result.score} ${r.result.grade} — ${r.result.headline}` : 'not finished'} | inputs: ${r.log.slice(0, 14).join(', ')}`);
  if (r.result) console.log('    ' + r.result.items.map((it) => `${it.label}: ${it.value}`).join(' · '));
  check('a landing flown only with the touch controls ends stopped on the runway', done && r.result && r.result.success, r.result ? r.result.headline : 'no result');
  check('the roll-out used the REV gate on the thrust lever, and no mouse yoke', r.log.includes('reverse on') && r.log.includes('reverse off') && !r.mouse);
  check('held in REV for max reverse, let go at 60 kts for reverse idle (nothing for the debrief)', r.rev.used && !r.rev.slow, JSON.stringify(r.rev));
  await snap(mp, 'e2e-phone-landing');
  await ctx.close();
}

// --------------------------------------------------------------------------- phones: tilt steering, vibration, home-screen app
// The motion sensor is simulated (test/tilt-pose.browser.js): readings a phone held in landscape
// would send, every 16 ms. navigator.vibrate is replaced by a recorder.
async function tiltPhonePage() {
  const P = await phonePage();
  await P.mp.addScriptTag({ path: path.join(root, 'test', 'tilt-pose.browser.js') });
  await P.mp.evaluate(() => { window.__vib = []; Object.defineProperty(navigator, 'vibrate', { value: (p) => { window.__vib.push(p); return true; }, configurable: true }); });
  return P;
}

if (want('tilt')) {
  section('E12', 'Tilt steering, vibration and the home-screen app (phone)');
  const { ctx, mp, mf } = await tiltPhonePage();
  // after the pose changes: 0.3 s of sensor readings (the tilt filter's time constant is 0.06 s),
  // then frames flowing again (see steady) so the controls have followed
  // Each pose is flown from the approach start again: the checks are about the controls, and a
  // pose held while a loaded machine renders slowly could otherwise fly the aircraft into the ground.
  const tiltSettle = async () => {
    await mp.evaluate(() => { const g = window.__sim.game; if (g.state === 'flying') g.sim.reposition(); });
    await mf(3); await mp.waitForTimeout(300); await steady(mp);
  };
  const MI = () => mp.evaluate(() => Object.assign({}, window.__sim.input()));
  const TL = () => mp.evaluate(() => Object.assign({}, window.__sim.inputManager.tilt, { status: window.__sim.tilt.status, flip: window.__sim.tilt.flip, neutral: !!window.__sim.tilt.neutral, body: document.body.classList.contains('tilt'), checked: document.getElementById('opt-tilt').checked, msg: document.getElementById('tilt-msg').textContent }));
  await mf(2);
  const opts = await mp.evaluate(() => ({ tilt: getComputedStyle(document.getElementById('opt-tilt').parentElement).display !== 'none', vib: getComputedStyle(document.getElementById('opt-vib').parentElement).display !== 'none' }));
  check('the menu offers Tilt to fly and Vibration on a phone', opts.tilt && opts.vib, JSON.stringify(opts));

  await mp.tap('#opt-tilt'); await mp.waitForTimeout(1900);
  let t = await TL();
  check('without a motion sensor, tilt switches itself off and says why', !t.checked && !t.body && t.status === 'nosensor' && /No motion sensor/.test(t.msg), t.msg);
  await mp.evaluate(() => { window.__asked = 0; DeviceOrientationEvent.requestPermission = () => { window.__asked++; return Promise.resolve('denied'); }; });
  await mp.tap('#opt-tilt'); await mp.waitForTimeout(300);
  t = await TL();
  check('motion access declined: the stick stays on and the menu says how to be asked again', !t.checked && t.status === 'denied' && /declined/.test(t.msg) && await mp.evaluate(() => window.__asked === 1), t.msg);
  await mp.evaluate(() => { window.__asked = 0; DeviceOrientationEvent.requestPermission = () => { window.__asked++; return Promise.resolve('granted'); }; window.tiltFeed.start({ back: 35 }); });
  await mp.tap('#opt-tilt'); await mp.waitForTimeout(300);
  t = await TL();
  check('motion access asked for from the tap and granted: tilt is on', t.checked && t.body && t.status === 'on' && !t.msg && await mp.evaluate(() => window.__asked === 1), `status ${t.status}`);
  check('the choice is remembered on this device', await mp.evaluate(() => localStorage.getItem('tilt') === '1'));

  await mp.tap('#btn-start'); await mf(4);
  // the checks on this flight are about the controls, not the flight: slow the simulation so the
  // aircraft, flown by the test's tilt poses, cannot reach the ground while a loaded machine
  // renders slowly (the tilt filter and the sensor timeout run on wall-clock time)
  await mp.evaluate(() => window.__sim.setTimeScale(0.2));
  t = await TL();
  const zone = await mp.evaluate(() => ({ label: document.querySelector('#t-stick-zone .tlabel').textContent, pe: getComputedStyle(document.getElementById('t-stick-zone')).pointerEvents, center: getComputedStyle(document.getElementById('t-center')).display }));
  check('the flight starts level with the phone as it is held; the circle shows TILT and CENTER appears', t.active && t.neutral && Math.abs(t.pitch) < 0.03 && Math.abs(t.roll) < 0.03 && zone.label === 'TILT' && zone.pe === 'none' && zone.center !== 'none', `tilt ${fmt(t.pitch, 2)}/${fmt(t.roll, 2)}, ${JSON.stringify(zone)}`);
  await mp.evaluate(() => window.tiltFeed.set({ pull: 10 })); await tiltSettle();
  let i1 = await MI(); t = await TL();
  const knob = await mp.evaluate(() => document.querySelector('#t-stick-zone .tknob').style.transform);
  check('top edge 10° towards you = nose up', t.pitch > 0.4 && i1.pitch > 0.2 && Math.abs(i1.roll) < 0.05, `tilt ${fmt(t.pitch, 2)}, pitch input ${fmt(i1.pitch, 2)}`);
  check('the circle shows the tilt', /translate\(-?[\d.]+px, -[\d.]+px\)/.test(knob), knob);
  await mp.evaluate(() => window.tiltFeed.set({ pull: 0, bank: 10 })); await tiltSettle();
  i1 = await MI();
  check('left side 10° down = bank left', i1.roll < -0.15 && Math.abs(i1.pitch) < 0.05, `roll input ${fmt(i1.roll, 2)}`);
  await mp.evaluate(() => window.tiltFeed.set({ pull: 0, bank: 0 })); await tiltSettle();
  i1 = await MI();
  check('back to how it was held: controls centred', Math.abs(i1.pitch) < 0.02 && Math.abs(i1.roll) < 0.02, `${fmt(i1.pitch, 3)}, ${fmt(i1.roll, 3)}`);
  await mp.evaluate(() => { window.__sim.inputManager.opts.invertPitch = true; window.tiltFeed.set({ pull: 10 }); }); await tiltSettle();
  i1 = await MI();
  check('pilot-style pitch does not reverse tilt: tipping towards you is always nose up', i1.pitch > 0.2, `pitch input ${fmt(i1.pitch, 2)}`);
  await mp.evaluate(() => { window.__sim.inputManager.opts.invertPitch = false; window.tiltFeed.set({ pull: -15 }); }); await tiltSettle();
  const lean = (await MI()).pitch;
  await mp.tap('#t-center'); await mf(3);
  i1 = await MI();
  check('CENTER makes the way the phone is held now level', lean < -0.3 && Math.abs(i1.pitch) < 0.03, `pitch input ${fmt(lean, 2)} → ${fmt(i1.pitch, 3)}`);
  await mp.evaluate(() => window.tiltFeed.set({ pull: -5 })); await tiltSettle();
  const before = (await TL()).pitch;
  await mp.tap('#t-pause'); await mf(1); await mp.tap('#btn-resume'); await mf(4);
  t = await TL();
  check('resuming after a pause takes the phone\'s position as level again', before > 0.3 && Math.abs(t.pitch) < 0.03, `tilt ${fmt(before, 2)} → ${fmt(t.pitch, 3)}`);
  await mp.evaluate(() => window.tiltFeed.stop()); await mp.waitForTimeout(1400); await mf(2);
  t = await TL();
  const lbl = await mp.evaluate(() => document.querySelector('#t-stick-zone .tlabel').textContent);
  check('a sensor that stops reporting lets go of the controls', !t.active && t.pitch === 0 && /hold level/.test(lbl), lbl);
  await mp.evaluate(() => { Object.defineProperty(screen.orientation, 'angle', { get: () => 270, configurable: true }); window.tiltFeed.start({ back: 35, pull: 0, bank: 0 }); });
  await mf(2); await mp.tap('#t-center'); await mf(3);
  await mp.evaluate(() => window.tiltFeed.set({ pull: 10, bank: 10 })); await tiltSettle();
  t = await TL();
  check('a browser that reports the screen angle the other way round is corrected at CENTER', t.flip && t.pitch > 0.4 && t.roll < -0.3, `flip ${t.flip}, tilt ${fmt(t.pitch, 2)}/${fmt(t.roll, 2)}`);
  await mp.evaluate(() => { delete screen.orientation.angle; window.__sim.tilt.flip = false; window.tiltFeed.set({ pull: 0, bank: 0 }); });

  await mp.evaluate(() => window.__sim.start({ scenarioId: 'clear', startId: 'standard', mode: 'game', sound: false, demo: true })); await mf(4);
  await mp.evaluate(() => window.tiltFeed.set({ pull: 12 })); await tiltSettle();
  check('tilting the phone takes over from the autoland demo', await mp.evaluate(() => window.__sim.game.demoAp === null));
  await mp.evaluate(() => window.tiltFeed.set({ pull: 0 }));
  await mp.evaluate(() => window.__sim.start({ scenarioId: 'clear', startId: 'short', mode: 'training', sound: false })); await mf(3);
  const welcome = await mp.evaluate(() => document.getElementById('school-body').textContent);
  await mp.tap('#school-next'); await mf(2); await mp.waitForTimeout(400); await mf(1);
  const s2 = await mp.evaluate(() => ({ title: document.getElementById('school-title').textContent, body: document.getElementById('school-body').innerHTML }));
  check('Flight School explains tilt steering and CENTER', /tilting the phone/.test(welcome) && s2.title === 'Attitude and tilt steering' && s2.body.includes('CENTER') && !s2.body.includes('<kbd>'), s2.title);
  await snap(mp, 'e2e-phone-tilt-school');
  await mp.tap('#school-skip'); await mf(2);

  await mp.evaluate(() => window.__sim.start({ scenarioId: 'clear', startId: 'standard', mode: 'game', sound: false })); await mf(3);   // gear up at 10 nm
  await mp.evaluate(() => { window.__vib.length = 0; });
  await mp.tap('#t-gear'); await mf(1);
  const v1 = await mp.evaluate(() => window.__vib.slice());
  check('pressing a touch control gives a short tick', v1.includes(8), JSON.stringify(v1));
  await mp.waitForFunction(() => window.__sim.state().gearDown, null, { timeout: 120000 }); await mf(2);
  check('the gear locking down gives a thump', await mp.evaluate(() => window.__vib.includes(25)), JSON.stringify(await mp.evaluate(() => window.__vib.slice(0, 8))));
  await snap(mp, 'e2e-phone-tilt');
  await mp.evaluate(() => window.__sim.game.quitToMenu()); await mf(2);
  await mp.tap('#opt-vib'); await mf(1);
  await mp.evaluate(() => { window.__vib.length = 0; });
  await mp.tap('#btn-start'); await mf(3); await mp.tap('#t-gear'); await mf(1);
  check('Vibration switched off: nothing vibrates', await mp.evaluate(() => window.__vib.filter((p) => p !== 0).length === 0 && localStorage.getItem('vibration') === '0'));

  const app = await mp.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]'), apple = document.querySelector('link[rel="apple-touch-icon"]');
    const m = await (await fetch(link.href)).json();
    const size = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res(`${im.naturalWidth}x${im.naturalHeight}`); im.onerror = () => res('missing'); im.src = new URL(src, link.href).href; });
    const icons = [];
    for (const ic of m.icons) icons.push({ want: ic.sizes, got: await size(ic.src), purpose: ic.purpose });
    return { display: m.display, orientation: m.orientation, start: m.start_url, icons, apple: await size(apple.getAttribute('href')), capable: !!document.querySelector('meta[name="apple-mobile-web-app-capable"]') };
  });
  const iconsOk = app.icons.every((i) => (i.want === 'any' ? i.got !== 'missing' : i.got === i.want));
  check('home-screen app: full screen, landscape, and every icon loads at its size', app.display === 'fullscreen' && app.orientation === 'landscape' && app.start === './' && iconsOk && app.icons.some((i) => i.purpose === 'maskable') && app.apple === '180x180' && app.capable, `${app.icons.map((i) => i.got).join(', ')}; apple ${app.apple}`);
  const perr = await mp.evaluate(() => window.__sim.errors);
  check('no JavaScript errors in the tilt session', perr.length === 0, perr.slice(0, 3).join(' | '));
  await ctx.close();

  // sound on an iPhone (its user agent; Chromium has no Audio Session API, like older iOS): tapping
  // Start starts the sound and the silent looping media element that takes it off the silent switch
  const ictx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1' });
  const ip = await ictx.newPage();await functionalScene(ip);
  ip.on('pageerror', (e) => consoleErrors.push(`[iphone pageerror] ${e.message}`));
  await ip.goto(url + '/?quality=low');
  await ip.waitForFunction(() => window.__sim, null, { timeout: 180000 }); await drawOff(ip);
  await ip.tap('#btn-start');
  await ip.waitForFunction(() => window.__sim.audio.ctx && window.__sim.audio.ctx.state === 'running' && window.__sim.audio.keepAlive && !window.__sim.audio.keepAlive.paused, null, { timeout: 30000 }).catch(() => {});
  const snd = await ip.evaluate(() => { const a = window.__sim.audio; return { ios: document.body.classList.contains('ios'), state: a.ctx && a.ctx.state, keep: !!a.keepAlive && !a.keepAlive.paused && a.keepAlive.loop, speech: a.speechPrimed, err: window.__sim.errors.length }; });
  check('iPhone: tapping Start starts the sound, with the silent-switch workaround playing and speech unlocked', snd.ios && snd.state === 'running' && snd.keep && snd.speech && snd.err === 0, JSON.stringify(snd));
  await ictx.close();
}

// --------------------------------------------------------------------------- phones: a landing flown by tilting the phone
if (!quick && want('tiltland')) {
  section('E13', 'Landing flown by tilting the phone (phone, real time)');
  const { ctx, mp, mf } = await tiltPhonePage();
  await mp.evaluate(() => window.tiltFeed.start({ back: 35 }));
  await mp.tap('#opt-tilt'); await mp.waitForTimeout(300);
  await mp.evaluate(() => window.__sim.start({ scenarioId: 'clear', startId: 'short', mode: 'game', sound: false, seed: 5 }));
  await mp.waitForTimeout(2500); await mf(3); await mp.waitForTimeout(1000);
  const fps = await mp.evaluate(() => window.__sim.stats.fps);
  const scale = Math.max(0.35, Math.min(1, fps / 10));
  await mp.evaluate((sc) => window.__sim.setTimeScale(sc), scale);
  console.log(`    render rate ${fmt(fps, 1)} fps -> simulation time scale ${fmt(scale, 2)}`);
  const ready = await mp.evaluate(() => ({ active: window.__sim.inputManager.tilt.active, tilt: document.body.classList.contains('tilt') }));
  check('tilt steering is on and centred for the approach', ready.active && ready.tilt, JSON.stringify(ready));
  await mp.tap('#t-autobrake'); await mf(1);
  // the human-like pilot: pitch and roll by tilting the phone, thrust, rudder, reversers and buttons by touch
  await mp.addScriptTag({ path: path.join(root, 'test', 'human-pilot.browser.js') });
  await mp.evaluate(() => window.installHumanPilot({ input: 'tilt' }));
  let done = true;
  try { await mp.waitForFunction(() => window.__sim.game.state === 'finished', null, { timeout: 600000 }); } catch (e) { done = false; console.log('    (timeout waiting for the landing to finish)'); }
  await mp.evaluate(() => window.__sim.setTimeScale(1));
  const r = await mp.evaluate(() => ({ result: window.__sim.result(), rev: { used: !!window.__sim.game.ctx.usedReversers, slow: !!window.__sim.game.ctx.maxReverseSlow }, log: window.__sim.events().filter((e) => e.type === 'input').map((e) => e.text), vib: window.__vib.slice(), stick: window.__sim.inputManager.touch.stickHeld, trace: (window.__pilot.trace || []).slice(-24).map((x) => JSON.stringify(x)) }));
  if (!(r.result && r.result.success)) console.log('    trace:\n    ' + r.trace.join('\n    '));
  console.log(`  tilt landing: ${r.result ? `${r.result.outcome} ${r.result.score} ${r.result.grade} — ${r.result.headline}` : 'not finished'} | inputs: ${r.log.slice(0, 14).join(', ')}`);
  if (r.result) console.log('    ' + r.result.items.map((it) => `${it.label}: ${it.value}`).join(' · '));
  check('a landing flown by tilting the phone ends stopped on the runway', done && r.result && r.result.success, r.result ? r.result.headline : 'no result');
  const td = r.vib.filter((p) => (typeof p === 'number' && p >= 18 && p <= 60 && p !== 20 && p !== 25) || (Array.isArray(p) && p[0] === 70));
  check('reverse idle from 60 kts (nothing for the debrief)', r.rev.used && !r.rev.slow, JSON.stringify(r.rev));
  check('the roll-out used the REV gate, and the touchdown was felt as a vibration', r.log.includes('reverse on') && r.log.includes('reverse off') && td.length > 0 && !r.stick, `touchdown vibration ${JSON.stringify(td[0])}`);
  await snap(mp, 'e2e-phone-tilt-landing');
  await ctx.close();
}

// --------------------------------------------------------------------------- game controller
// Browsers cannot emulate a controller: test/gamepad-stub.browser.js replaces navigator.getGamepads()
// with a standard-layout controller that the test presses (held until the game has read it).
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';
// iphone: Safari's rules where Chromium differs. No navigator.vibrate, and a screen wake lock
// granted only to a request made during a gesture (then to any; WebKit's WakeLock::request).
// window.__gesture marks the test's stand-in for a gesture; requests and releases go to __locks.
async function padPage({ phone = false, iphone = false } = {}) {
  const ctx = await browser.newContext(phone ? { viewport: { width: 852, height: 393 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, ...(iphone ? { userAgent: IPHONE_UA } : {}) } : { viewport: { width: 1024, height: 576 } });
  if (iphone) await ctx.addInitScript(() => {
    delete Navigator.prototype.vibrate;
    window.__gesture = false; window.__locks = []; let authorized = false;
    const request = (type) => {
      const granted = window.__gesture || authorized;
      if (window.__gesture) authorized = true;
      window.__locks.push({ type, gesture: window.__gesture, granted });
      if (!granted) return Promise.reject(new DOMException('Permission was denied', 'NotAllowedError'));
      const s = new EventTarget();
      s.release = () => { window.__locks.push({ release: true }); s.dispatchEvent(new Event('release')); return Promise.resolve(); };
      return Promise.resolve(s);
    };
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  });
  const pp = await ctx.newPage();await functionalScene(pp);
  pp.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleErrors.push(`[pad ${m.type()}] ${m.text()}`); });
  pp.on('pageerror', (e) => consoleErrors.push(`[pad pageerror] ${e.message}`));
  await page.setViewportSize({ width: 320, height: 180 });     // keep the long-lived desktop page cheap
  await pp.goto(url + '/?quality=low');                         // the fast renderer: E16 covers the other
  await pp.waitForFunction(() => window.__sim, null, { timeout: 180000 }); await drawOff(pp);
  await pp.addScriptTag({ path: path.join(root, 'test', 'gamepad-stub.browser.js') });
  const pf = async (n) => { await pp.evaluate((n) => new Promise((res) => { const f0 = window.__sim.stats.frames; const chk = () => (window.__sim.stats.frames - f0 >= n ? res() : requestAnimationFrame(chk)); chk(); }), n); };
  const tapPad = (name, hold = 0) => pp.evaluate(([n, h]) => window.fakePad.tap(n, h), [name, hold]);
  return { ctx, pp, pf, tapPad };
}

if (want('gamepad')) {
  section('E14', 'Game controller: standard layout, menus, wording, rumble, disconnect');
  const { ctx, pp, pf, tapPad } = await padPage();
  const PI = () => pp.evaluate(() => Object.assign({}, window.__sim.input()));
  const PS = () => pp.evaluate(() => { const g = window.__sim.game; return { state: g.state, ga: g.ctx.gaMode, dist: window.__sim.state().distToThreshold, pad: document.body.classList.contains('pad'), look: Object.assign({}, window.__sim.inputManager.look) }; });
  await pf(2);
  check('no controller: nothing about controllers is shown', await pp.evaluate(() => !document.body.classList.contains('pad') && document.getElementById('pad-msg').textContent === ''));
  await pp.evaluate(() => window.fakePad.connect()); await pf(2);
  const msg = await pp.evaluate(() => document.getElementById('pad-msg').textContent);
  check('a connected controller is announced in the menu with how to start', /Xbox controller connected.*Menu or A starts/.test(msg), msg);
  await tapPad('Menu'); await pf(3);
  let s = await PS();
  const hud = await pp.evaluate(() => ({ cell: document.getElementById('h-mouse').textContent, hint: getComputedStyle(document.getElementById('pad-hint')).display }));
  check('Menu starts the approach, and the controller is the device in use', s.state === 'flying' && s.pad && hud.cell === 'CONTROLLER', JSON.stringify(hud));
  await pp.evaluate(() => window.fakePad.stick('left', 0, -0.8)); await pf(2);
  let i = await PI();
  check('left stick up = nose up (like the up arrow)', i.pitch > 0.3, `pitch ${fmt(i.pitch, 2)}`);
  await pp.evaluate(() => { window.__sim.inputManager.opts.invertPitch = true; }); await pf(2);
  i = await PI();
  check('pilot-style pitch: pushing the stick forward = nose down', i.pitch < -0.3, `pitch ${fmt(i.pitch, 2)}`);
  await pp.evaluate(() => { window.__sim.inputManager.opts.invertPitch = false; window.fakePad.stick('left', 0.8, 0); }); await pf(2);
  i = await PI();
  check('left stick right = roll right; released stick = centred', i.roll > 0.3 && Math.abs(i.pitch) < 0.02, `roll ${fmt(i.roll, 2)}`);
  await pp.evaluate(() => { window.fakePad.stick('left', 0, 0); window.fakePad.set('RT', 0.8); }); await pf(2);
  const yr = (await PI()).yaw;
  await pp.evaluate(() => { window.fakePad.set('RT', 0); window.fakePad.set('LT', 0.8); }); await pf(2);
  const yl = (await PI()).yaw;
  await pp.evaluate(() => window.fakePad.set('LT', 0)); await pf(2);
  check('RT / LT = right / left rudder, analog', yr > 0.5 && yl < -0.5 && Math.abs((await PI()).yaw) < 0.02, `${fmt(yr, 2)} / ${fmt(yl, 2)}`);
  const t0 = (await PI()).throttle;
  await pp.evaluate(() => window.fakePad.press('A')); await pf(2); await simWaitOn(pp, 0.4); await pp.evaluate(() => window.fakePad.release('A')); await pf(1);
  const t1 = (await PI()).throttle;
  await pp.evaluate(() => window.fakePad.press('B')); await pf(2); await simWaitOn(pp, 0.4); await pp.evaluate(() => window.fakePad.release('B')); await pf(1);
  const t2 = (await PI()).throttle;
  check('A held = more thrust, B held = less', t1 > t0 + 0.05 && t2 < t1 - 0.05, `${fmt(t0, 2)} → ${fmt(t1, 2)} → ${fmt(t2, 2)}`);
  const c0 = await PI();
  await tapPad('Y'); await tapPad('RB'); await tapPad('Left'); await tapPad('Right');
  const c1 = await PI();
  check('Y = gear, RB = flaps down, D-pad ← = autobrake, D-pad → = arm speedbrakes', c1.gearDown !== c0.gearDown && c1.flapIndex === c0.flapIndex + 1 && c1.autobrake === (c0.autobrake + 1) % 5 && c1.speedbrakeArmed, `gear ${c1.gearDown}, flaps ${c0.flapIndex}→${c1.flapIndex}, autobrake ${c1.autobrake}, armed ${c1.speedbrakeArmed}`);
  await tapPad('LB'); await tapPad('Right', 1500);
  const c2 = await PI();
  check('LB = flaps up; D-pad → held = speedbrakes out', c2.flapIndex === c0.flapIndex && c2.speedbrake === 1 && !c2.speedbrakeArmed, `flaps ${c2.flapIndex}, speedbrake ${c2.speedbrake}`);
  await tapPad('Right', 1500);
  const trim0 = (await PI()).trim;
  await pp.evaluate(() => { window.fakePad.press('Down'); window.fakePad.press('X'); }); await pf(3);
  const c3 = await PI();
  await pp.evaluate(() => { window.fakePad.release('Down'); window.fakePad.release('X'); }); await pf(1);
  check('held again: speedbrakes in; D-pad ↓ = trim nose up; X = wheel brakes', c3.speedbrake === 0 && c3.trim > trim0 && c3.brake > 0.1, `speedbrake ${c3.speedbrake}, trim ${fmt(trim0, 2)}→${fmt(c3.trim, 2)}, brake ${fmt(c3.brake, 2)}`);
  await pp.evaluate(() => window.fakePad.stick('right', -0.8, 0)); await pf(2);
  const lookOn = (await PS()).look.yaw;
  await pp.evaluate(() => window.fakePad.stick('right', 0, 0)); await pf(2);
  await tapPad('R3');
  s = await PS();
  check('right stick looks around and lets go; pressing it shows the panel', lookOn > 0.5 && s.look.yaw === 0 && s.look.down === true, `look ${fmt(lookOn, 2)} → ${s.look.yaw}, panel ${s.look.down}`);
  await tapPad('R3');
  const padHud = await pp.evaluate(() => window.__sim.view.mode);
  await tapPad('R3');
  check('pressing it again: the head-up view, then the cockpit again', padHud === 'hud' && await pp.evaluate(() => window.__sim.view.mode === 'cockpit' && !window.__sim.inputManager.look.down), padHud);
  // the autopilot: the right stick held; its heading on the triggers, its altitude on the D-pad
  await pp.evaluate(() => window.fakePad.press('R3')); await pp.waitForTimeout(1000); await pp.evaluate(() => window.fakePad.release('R3')); await pf(2);
  const padAf = () => pp.evaluate(() => { const a = window.__sim.game.controls.autoflight; return { on: a.engaged, hdg: a.hdg, alt: a.alt, view: window.__sim.view.mode, brake: window.__sim.input().brake }; });
  const h0 = await padAf(); await tapPad('RT'); await tapPad('Up'); const h1 = await padAf(); await pp.evaluate(() => window.fakePad.stick('left', 0.6, 0)); await pf(3); const h2 = await padAf(); await pp.evaluate(() => window.fakePad.stick('left', 0, 0)); await pf(2);
  check('the right stick held switches the autopilot on (the view stays); a trigger turns the heading, the D-pad the altitude; the left stick takes over', h0.on && h0.view === 'cockpit' && h1.hdg !== h0.hdg && h1.alt > h0.alt && h1.on && !h2.on, JSON.stringify([h0, h1, h2]));
  // the left stick press: the ND's range in the cockpit view; in the head-up view it leans in to the ND first
  const r0 = await pp.evaluate(() => window.__sim.cockpit.nd.last.range);
  await tapPad('L3'); await pf(4);
  const r1 = await pp.evaluate(() => ({ range: window.__sim.game.efis.range, auto: window.__sim.game.efis.auto }));
  await tapPad('R3'); await tapPad('R3'); await pf(2);                      // the panel, then the head-up view
  await tapPad('L3'); await pp.waitForFunction(() => window.__sim.view.ndSettled, null, { timeout: 60000 });
  const r2 = await pp.evaluate(() => ({ range: window.__sim.game.efis.range, shown: window.__sim.view.shown }));
  await tapPad('R3'); await pp.waitForFunction(() => window.__sim.cockpit.focus === 0, null, { timeout: 60000 });
  const r3 = await pp.evaluate(() => window.__sim.view.shown);
  await tapPad('R3'); await pf(2);                                          // back to the cockpit
  check('left stick press: the next ND range in the cockpit view; in the head-up view it leans in to the ND first; the right stick press leans back out',
    !r1.auto && r1.range !== r0 && r2.shown === 'nd' && r2.range === r1.range && r3 === 'hud', `${r0} → ${r1.range} nm; head-up: ${r2.shown}, then ${r3}`);
  // gear up, and once it is moving (both taps between two polls of the pad would be one press), down again
  await pp.evaluate(() => { window.__rumble.length = 0; }); await tapPad('Y');
  await pp.waitForFunction(() => !window.__sim.state().gearDown, null, { timeout: 30000 }); await tapPad('Y');
  await pp.waitForFunction(() => window.__sim.state().gearDown, null, { timeout: 120000 }); await pf(2);
  const rum = await pp.evaluate(() => window.__rumble.slice());
  check('the gear locking down rumbles the controller; the Vibration option is offered', rum.some((r) => r.type === 'dual-rumble' && r.duration === 120) && await pp.evaluate(() => getComputedStyle(document.getElementById('opt-vib').parentElement).display !== 'none'), JSON.stringify(rum.slice(0, 2)));
  await tapPad('View'); await pf(2);
  s = await PS(); i = await PI();
  check('View = TO/GA: full thrust and a go-around', s.ga && i.throttle === 1);
  await pp.waitForFunction(() => window.__sim.game.ctx.gaTimer > 3.5, null, { timeout: 120000 });
  const gaDist = (await PS()).dist;
  await tapPad('View'); await pf(2);
  s = await PS();
  // placed back at the 10 nm start (it flies on while the frames go by, at up to a second per frame here)
  const repositioned = await pp.evaluate(() => window.__sim.events().some((e) => e.type === 'reposition'));
  check('View again during the go-around = back on final', repositioned && !s.ga && s.dist <= 10.02 * 1852 && s.dist > gaDist + 0.2 * 1852, `${fmt(gaDist / 1852)} → ${fmt(s.dist / 1852)} nm`);
  await tapPad('Menu'); s = await PS();
  const paused = s.state === 'paused';
  await tapPad('A'); s = await PS();
  check('Menu pauses, A resumes', paused && s.state === 'flying');
  const beforeHold = (await PI()).throttle;
  await tapPad('Menu'); await pp.evaluate(() => window.fakePad.press('A')); await pf(4);
  const heldResume = await PI();
  await pp.evaluate(() => window.fakePad.release('A')); await pf(2);
  check('the A press that resumes does not also add thrust while it is held', (await PS()).state === 'flying' && Math.abs(heldResume.throttle - beforeHold) < 0.01, `${fmt(beforeHold, 2)} → ${fmt(heldResume.throttle, 2)}`);
  await tapPad('Menu'); await tapPad('B'); await pf(2);
  check('B in the pause menu goes back to the main menu', (await PS()).state === 'menu');

  // Flight School in the controller's words
  await pp.click('#mode-row .choice[data-mode="training"]');
  check('using the mouse hands control back to the keyboard and mouse', !(await PS()).pad);
  await tapPad('Menu'); await pf(3); await pp.waitForTimeout(400);
  const total = parseInt((await pp.evaluate(() => document.getElementById('school-step').textContent)).split('/')[1], 10);
  let padPages = 0, kbdPages = 0;
  for (let k = 0; k < total; k++) {
    const b = await pp.evaluate(() => document.getElementById('school-body').innerHTML);
    if (b.includes('class="gp"')) padPages++;
    if (b.includes('<kbd>') && !/<kbd>H<\/kbd>/.test(b)) kbdPages++;
    if (k === 8) await snap(pp, 'e2e-pad-school');
    if (k < total - 1) await tapPad('A');
  }
  check('Flight School names the controller\'s buttons, and A turns the pages', padPages >= 9 && kbdPages === 0, `${padPages} of ${total} pages with controller buttons, ${kbdPages} with keys`);
  await tapPad('B');
  const back = await pp.evaluate(() => document.getElementById('school-step').textContent);
  check('B goes back a page', back.startsWith(`${total - 1} /`), back);
  await tapPad('Menu'); await pf(3);
  // the live hint depends on the moment; a hint that names controls shows how it is worded now
  const HINT = 'Arm the speedbrakes ([[armSpeedbrake]]) and set autobrake 2 or 3 ([[autobrake]]).';
  const instr = await pp.evaluate((h) => { window.__sim.ui.setInstructor(h); return document.getElementById('instructor').innerHTML; }, HINT);
  check('Menu skips the school; instructor hints name controller buttons', (await PS()).state === 'flying' && instr.includes('class="gp"') && !instr.includes('<kbd>'), instr.replace(/<[^>]+>/g, ''));
  await pp.keyboard.press('KeyF'); await pf(2);
  const instr2 = await pp.evaluate((h) => { window.__sim.ui.setInstructor(h); return document.getElementById('instructor').innerHTML; }, HINT);
  check('a key press switches the wording back to keys', !(await PS()).pad && instr2.includes('<kbd>X</kbd>') && !instr2.includes('class="gp"'), instr2.replace(/<[^>]+>/g, ''));

  // other controller families, a joystick, and unplugging
  await pp.evaluate(() => { window.fakePad.disconnect(); }); await pf(2);   // swapping controllers pauses the flight
  await pp.evaluate(() => { window.fakePad.connect({ id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)' }); }); await pf(1);
  await tapPad('A');                                                          // ✕ resumes
  const psHint = await pp.evaluate(() => document.getElementById('pad-hint').textContent);
  check('a PlayStation controller is worded with its own buttons (✕ ○ □ △, L1 R1, L2 R2)', /△/.test(psHint) && /L2 \/ R2/.test(psHint) && /R1/.test(psHint), psHint.slice(0, 90));
  s = await PS();
  const wasFlying = s.state === 'flying';
  await pp.evaluate(() => window.fakePad.disconnect()); await pf(2);
  const dc = await pp.evaluate(() => ({ state: window.__sim.game.state, msg: document.getElementById('mode-msg').textContent, pad: document.body.classList.contains('pad') }));
  check('unplugging the controller mid-flight pauses and says so', wasFlying && dc.state === 'paused' && /CONTROLLER DISCONNECTED/.test(dc.msg) && !dc.pad, JSON.stringify(dc));
  await pp.evaluate(() => { window.__sim.game.togglePause(); window.fakePad.connect({ id: 'Logitech Extreme 3D pro (Vendor: 046d Product: c215)', mapping: '', rumble: false }); window.fakePad.stick('left', -0.7, 0.7); }); await pf(3);
  i = await PI();
  check('a joystick with its own layout flies roll and pitch with its stick', i.roll < -0.3 && i.pitch < -0.3, `roll ${fmt(i.roll, 2)}, pitch ${fmt(i.pitch, 2)}`);
  const perr = await pp.evaluate(() => window.__sim.errors);
  check('no JavaScript errors in the controller session', perr.length === 0, perr.slice(0, 3).join(' | '));
  await ctx.close();

  // on a phone, a controller in use hides the touch controls; a touch brings them back
  const P2 = await padPage({ phone: true });
  await P2.pp.evaluate(() => window.fakePad.connect()); await P2.pf(2);
  await P2.tapPad('Menu'); await P2.pf(3);
  const hidden = await P2.pp.evaluate(() => getComputedStyle(document.getElementById('touch')).display === 'none' && getComputedStyle(document.getElementById('hgs')).display !== 'none');
  await P2.pp.tap('#hgs', { force: true }).catch(() => {});
  await P2.pp.touchscreen.tap(430, 60); await P2.pf(2);
  const shown = await P2.pp.evaluate(() => getComputedStyle(document.getElementById('touch')).display !== 'none');
  check('phone with a controller: touch controls hidden (head-up display kept); a touch brings them back', hidden && shown);
  await P2.ctx.close();

  // an iPhone with a PS5 controller, as Safari reports it (WebKit's GameController bridge): named
  // "... Extended Gamepad" with no vendor number, no rumble, the PS button as button 16. The page
  // first sees it at a press, in a gamepadconnected event that Safari counts as a gesture: the only
  // one a player who never touches the screen gives
  const P3 = await padPage({ phone: true, iphone: true });
  await P3.pp.evaluate(() => { const a = window.__sim.audio, u = a.unlock.bind(a); window.__unlocks = []; a.unlock = () => { window.__unlocks.push(window.__gesture); return u(); }; });
  await P3.pp.evaluate(() => { window.__gesture = true; window.fakePad.connect({ id: 'DualSense Wireless Controller Extended Gamepad', rumble: false }); window.__gesture = false; });
  await P3.pf(3);
  let ip = await P3.pp.evaluate(() => ({ msg: document.getElementById('pad-msg').textContent, unlocks: window.__unlocks, locks: window.__locks, held: !!window.__sim.platform.wakeLock, sound: window.__sim.audio.running }));
  check('iPhone + PS5 controller: announced with its own buttons ("Options or ✕ starts")', /PlayStation controller connected.*Options or ✕ starts/.test(ip.msg), ip.msg);
  check('iPhone: the controller\'s first press (Safari\'s gesture) starts the sound and keeps the screen awake', ip.unlocks[0] === true && ip.sound && ip.locks.length >= 1 && ip.locks.some((l) => l.gesture && l.granted) && ip.held, JSON.stringify({ unlocks: ip.unlocks, locks: ip.locks }));
  await P3.tapPad('Menu'); await P3.pf(3);
  await P3.tapPad('Home'); await P3.pf(2);
  ip = await P3.pp.evaluate(() => ({ state: window.__sim.game.state, held: !!window.__sim.platform.wakeLock, touch: getComputedStyle(document.getElementById('touch')).display, vib: getComputedStyle(document.getElementById('opt-vib').parentElement).display, hint: document.getElementById('pad-hint').textContent }));
  check('Options starts the flight with the screen still kept awake; the PS button does nothing', ip.state === 'flying' && ip.held, JSON.stringify({ state: ip.state, held: ip.held }));
  check('iPhone: touch controls hidden, controls worded for PlayStation, no Vibration option (no rumble or vibration there)', ip.touch === 'none' && /△/.test(ip.hint) && ip.vib === 'none', JSON.stringify({ touch: ip.touch, vib: ip.vib }));
  // after a phone call iOS interrupts the sound; the controller cannot restart it, so the screen says how
  await P3.pp.evaluate(() => window.__sim.audio.ctx.suspend());
  await P3.pp.evaluate(() => window.fakePad.stick('left', 0.5, 0)); await simWaitOn(P3.pp, 0.3);
  await P3.pp.waitForFunction(() => !document.getElementById('sound-hint').classList.contains('hidden'), null, { timeout: 30000 }).catch(() => {});
  const note = await P3.pp.evaluate(() => ({ text: document.getElementById('sound-hint').textContent, shown: getComputedStyle(document.getElementById('sound-hint')).display !== 'none' }));
  await P3.pp.evaluate(() => window.fakePad.stick('left', 0, 0));
  await P3.pp.touchscreen.tap(430, 200); await P3.pf(3);
  await P3.pp.waitForFunction(() => window.__sim.audio.running, null, { timeout: 10000 }).catch(() => {});
  const after = await P3.pp.evaluate(() => ({ sound: window.__sim.audio.running, shown: !document.getElementById('sound-hint').classList.contains('hidden') }));
  check('sound interrupted while flying with the controller: "Tap the screen for sound", and a tap brings it back', note.shown && /Tap the screen for sound/.test(note.text) && after.sound && !after.shown, JSON.stringify({ note, after }));
  await P3.pp.evaluate(() => { window.fakePad.disconnect(); window.__sim.game.quitToMenu(); }); await P3.pf(3);
  const released = await P3.pp.evaluate(() => ({ held: !!window.__sim.platform.wakeLock, last: window.__locks[window.__locks.length - 1] }));
  check('controller gone and back in the menu: the screen may sleep again', !released.held && released.last.release === true, JSON.stringify(released));
  await P3.ctx.close();
}

// --------------------------------------------------------------------------- a landing flown with the controller
if (!quick && want('padland')) {
  section('E15', 'Landing flown with a game controller (real time)');
  const { ctx, pp, pf, tapPad } = await padPage();
  await pp.setViewportSize({ width: 800, height: 450 });
  await pp.evaluate(() => window.fakePad.connect());
  await pp.evaluate(() => window.__sim.start({ scenarioId: 'clear', startId: 'short', mode: 'game', sound: false, seed: 5 }));
  await pp.waitForTimeout(2500); await pf(3); await pp.waitForTimeout(1000);
  const fps = await pp.evaluate(() => window.__sim.stats.fps);
  const scale = Math.max(0.35, Math.min(1, fps / 10));
  await pp.evaluate((sc) => window.__sim.setTimeScale(sc), scale);
  console.log(`    render rate ${fmt(fps, 1)} fps -> simulation time scale ${fmt(scale, 2)}`);
  await tapPad('X');   // a first press: the controller becomes the device in use (wheel brakes do nothing in the air)
  check('the controller is the device in use', await pp.evaluate(() => window.__sim.inputManager.pad.active));
  await pp.evaluate(() => { window.__rumble.length = 0; });
  // the human-like pilot, on the controller: stick, A/B thrust, triggers, buttons, reverse by holding B
  await pp.addScriptTag({ path: path.join(root, 'test', 'human-pilot.browser.js') });
  await pp.evaluate(() => window.installHumanPilot({ input: 'gamepad' }));
  let done = true;
  try { await pp.waitForFunction(() => window.__sim.game.state === 'finished', null, { timeout: 600000 }); } catch (e) { done = false; console.log('    (timeout waiting for the landing to finish)'); }
  await pp.evaluate(() => window.__sim.setTimeScale(1));
  const r = await pp.evaluate(() => ({ result: window.__sim.result(), rev: { used: !!window.__sim.game.ctx.usedReversers, slow: !!window.__sim.game.ctx.maxReverseSlow }, log: window.__sim.events().filter((e) => e.type === 'input').map((e) => e.text), mouse: window.__sim.inputManager.mouseEngaged, active: window.__sim.inputManager.pad.active, rumble: window.__rumble.slice(), trace: (window.__pilot.trace || []).slice(-24).map((x) => JSON.stringify(x)) }));
  if (!(r.result && r.result.success)) console.log('    trace:\n    ' + r.trace.join('\n    '));
  console.log(`  controller landing: ${r.result ? `${r.result.outcome} ${r.result.score} ${r.result.grade} — ${r.result.headline}` : 'not finished'} | inputs: ${r.log.slice(0, 14).join(', ')}`);
  if (r.result) console.log('    ' + r.result.items.map((it) => `${it.label}: ${it.value}`).join(' · '));
  check('a landing flown with the controller ends stopped on the runway', done && r.result && r.result.success, r.result ? r.result.headline : 'no result');
  const td = r.rumble.filter((x) => x.duration === 200 || x.duration === 450);
  check('B held for max reverse, let go at 60 kts for reverse idle (nothing for the debrief)', r.rev.used && !r.rev.slow, JSON.stringify(r.rev));
  check('reverse by holding B at idle, stowed with A; the touchdown rumbled; no mouse or keys', r.log.includes('reverse on') && r.log.includes('reverse off') && td.length > 0 && !r.mouse && r.active, `touchdown rumble ${JSON.stringify(td[0])}`);
  await snap(pp, 'e2e-pad-landing');
  await ctx.close();
}

// --------------------------------------------------------------------------- the logbook
if (want('logbook')) {
  section('E18', 'The logbook: flights written down, the page, a debrief opened again, copies, the keys and the controller');
  await page.setViewportSize({ width: VW, height: VH });
  await page.evaluate(() => { localStorage.clear(); window.__sim.game.quitToMenu(); });
  const seen = (p, id) => p.evaluate((id) => { const e = document.getElementById(id); return !!e && e.getClientRects().length > 0; }, id);
  // a flight by the autoland as if the player had flown it, as fast as the computer goes
  const flyOn = (p, opts, until = 'finished') => p.evaluate(([opts, until]) => {
    const s = window.__sim, g = s.game; s.start({ startId: 'short', seed: 7, ...opts }); if (!opts.demo) s.autopilot();
    for (let t = 0; t < 1500 && g.state !== 'finished' && !(until === 'taxi' && g.ctx.arrival && g.ctx.arrival.phase === 'taxi'); t += 1 / 30) g.update(1 / 30);
    return { state: g.state, score: g.result && g.result.score, headline: g.result && g.result.headline };
  }, [opts, until]);
  const resLog = () => page.evaluate(() => [...document.querySelectorAll('#res-log div')].map((d) => (d.className === 'best' ? '★ ' : '') + d.textContent).join(' | '));

  await page.click('#btn-logbook');
  check('the menu\'s Logbook button: empty, and it says what will be in it', await seen(page, 'logbook') && /No flights yet/.test(await page.textContent('#log-body')) && !(await seen(page, 'log-erase')));
  await page.keyboard.press('Escape'); check('Escape goes back to the menu', !(await seen(page, 'logbook')) && await seen(page, 'menu') && (await S()).gameState === 'menu');

  const a = await flyOn(page, {});
  check('after a landing the results say it is written down and what there is to beat', (await resLog()) === `★ Your first landing in Clear Weather: ${a.score} to beat | Flight 1 in your logbook`, await resLog());
  await flyOn(page, { mode: 'game', scenarioId: 'crosswind', taxiIn: true, runway: '09', night: true }, 'taxi');
  await page.evaluate(() => window.__sim.game.togglePause()); await page.click('#btn-quit');
  const early = await page.evaluate(() => window.__sim.presentation.logbook.flights.at(-1));
  check('back to the menu on the way to the gate: the landing is in the book', early.early && early.ldOk && early.wx === 'crosswind' && early.rwy === '09' && early.tx === undefined, JSON.stringify(early));
  await flyOn(page, { demo: true }); check('a demo is not logged, and the results say so', /demo is not logged/.test(await resLog()) && await page.evaluate(() => window.__sim.presentation.logbook.flights.length === 2), await resLog());
  const b = await flyOn(page, { scenarioId: 'storm' });
  await shot('e2e-logbook-results');
  // from the results, with the storm's debrief under it
  await page.click('#btn-res-logbook');
  const rows = await page.evaluate(() => [...document.querySelectorAll('.log-flight')].map((r) => [...r.querySelectorAll('b,small')].map((x) => x.textContent).filter(Boolean).join('; ')));
  check('the page lists the flights, the latest first', rows.length === 3 && /^3; .*; Short final; .*Runway 27/.test(rows[0]) && /Runway 09/.test(rows[1]) && /Left early/.test(rows[1]) && /^1;/.test(rows[2]), rows.join(' || '));
  const page1 = await page.evaluate(() => ({ tiles: [...document.querySelectorAll('.log-tile')].map((t) => t.textContent), dots: document.querySelectorAll('.log-chart .dot').length, best: [...document.querySelectorAll('.log-best tr')].slice(1).map((r) => [...r.cells].map((c) => c.textContent).join(' ')), pick: document.querySelectorAll('.log-pick').length }));
  check('the totals, the chart and the best scores', page1.dots === 3 && page1.pick === 0 && /3 of 3/.test(page1.tiles[1]) && page1.best[0].includes(`Clear Weather ${a.score} –`) && page1.best[3].includes(`Severe Storm ${b.score} –`) && page1.best[1].endsWith('– –'), JSON.stringify(page1));
  const box = await page.locator('.log-chart svg').boundingBox(); await page.mouse.move(box.x + 40, box.y + 60);
  check('pointing at the chart names the flight', await page.evaluate((s) => { const t = document.querySelector('.log-tip'); return !t.hidden && t.textContent.startsWith(`${s} Short final`); }, a.score));
  await shot('e2e-logbook');
  // the keys are the page's: Enter opens the flight in focus and starts nothing; the arrows scroll
  await page.focus('.log-flight:nth-of-type(2)'); await page.keyboard.press('Enter'); await frames(2);
  const past = await page.evaluate(() => { const s = window.__sim, c = document.getElementById('res-map'), px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let blue = 0; for (let i = 0; i < px.length; i += 4) if (px[i] < 120 && px[i + 1] > 130 && px[i + 2] > 220) blue++;
    return { state: s.game.state, line: document.getElementById('res-log').textContent, rows: document.getElementById('res-table').rows.length, blue, nine: s.presentation.pastModel.runway.outline[0].x < s.presentation.pastModel.runway.outline[1].x, shown: ['btn-again', 'btn-replay', 'btn-menu', 'btn-past-back', 'past-close'].filter((id) => document.getElementById(id).getClientRects().length).join() }; });
  check('a flight in the list opens its debrief: which it was, its table, its map on runway 09, and only the way back', past.state === 'finished' && /^Flight 2 · .*Heavy Crosswind · runway 09 · night · left early$/.test(past.line) && past.rows > 7 && past.blue > 300 && past.nine && past.shown === 'btn-past-back,past-close', JSON.stringify(past));
  await shot('e2e-logbook-debrief');
  await page.keyboard.press('Escape'); await frames(2); const back = await seen(page, 'logbook');
  await page.keyboard.press('Escape'); await frames(2);
  check('Escape: to the book, then to the results of the flight just flown', back && !(await seen(page, 'logbook')) && await page.evaluate((h) => document.getElementById('res-headline').textContent === h && document.getElementById('btn-again').getClientRects().length > 0 && document.getElementById('btn-past-back').getClientRects().length === 0, b.headline) && /Flight 3 in your logbook/.test(await resLog()), await resLog());
  // the controller: Y opens it, the D-pad scrolls, A starts nothing, B goes back a step
  const pad = await page.evaluate(() => { const P = window.__sim.presentation, on = () => P.book.open, out = [], press = (b) => P.onAction('padButton', b); press('Y'); out.push(on()); press('A'); press('Menu'); out.push(on() && window.__sim.game.state === 'finished'); const e = document.getElementById('log-scroll'); press('Down'); out.push(e.scrollTop > 0); press('Up'); out.push(e.scrollTop === 0); press('B'); out.push(!on() && window.__sim.game.state === 'finished'); press('B'); out.push(window.__sim.game.state === 'menu'); press('Y'); out.push(on()); press('Y'); out.push(!on() && window.__sim.game.state === 'menu'); return out; });
  check('a controller: Y opens it, the D-pad scrolls it, A starts nothing, B or Y goes back', pad.every(Boolean), JSON.stringify(pad));
  // a copy, out as a file and into another browser; then this one's book is erased
  await page.click('#btn-logbook');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#log-save')]);
  const copy = path.join(out, 'e2e-logbook-copy.json'); await file.saveAs(copy);
  await page.click('#log-erase'); await page.click('#log-erase-no'); const kept = await page.locator('.log-flight').count();
  await page.click('#log-erase'); await page.click('#log-erase-yes');
  check('Save a copy gives a file; Erase asks first, then leaves nothing behind', /^737-logbook-\d{4}-\d\d-\d\d\.json$/.test(file.suggestedFilename()) && kept === 3 && await page.evaluate(() => document.querySelectorAll('.log-flight').length === 0 && !Object.keys(localStorage).some((k) => k.startsWith('737.'))), file.suggestedFilename());
  await page.setInputFiles('#log-file', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') }); await page.waitForFunction(() => document.getElementById('log-msg').textContent.includes('not a logbook'));
  await page.setInputFiles('#log-file', copy); await page.waitForFunction(() => document.querySelectorAll('.log-flight').length === 3);
  const books = await page.evaluate(() => localStorage.getItem('737.logbook'));
  await page.reload(); await page.waitForFunction(() => window.__sim); await drawOff(page); await page.click('#btn-logbook');
  check('Load a copy brings the flights back, and they are still there when the page is opened again', await page.locator('.log-flight').count() === 3 && await page.evaluate((b) => localStorage.getItem('737.logbook') === b, books));
  await page.click('#log-close');
  // words from a file are words, not page
  await page.evaluate(() => { const L = window.__sim.presentation.logbook, c = JSON.parse(L.copy()), id = c.flights[0].id + 7, bad = '<img src=x onerror="window.__owned=1">'; c.flights = [{ ...c.flights[0], id, head: bad }]; c.debriefs = { [id]: { ...c.debriefs[id - 7], result: { ...c.debriefs[id - 7].result, headline: bad, notes: [bad], items: [{ label: bad, value: bad, note: bad, points: 1, max: 2, ok: true }] } } }; L.takeIn(JSON.stringify(c)); });
  await page.click('#btn-logbook'); await page.locator('.log-flight', { hasText: 'onerror' }).click(); await page.waitForTimeout(300);
  check('a copy\'s words are shown as words', await page.evaluate(() => !window.__owned && document.querySelectorAll('#results img, #logbook img').length === 0 && document.getElementById('res-headline').textContent.startsWith('<img')));
  await page.click('#past-close'); await page.click('#log-close');

  // on phones and a tablet: everything inside the screen, readable and big enough to touch
  const { ctx, mp } = await phonePage(), text = fs.readFileSync(copy, 'utf8'), fits = [];
  await mp.evaluate((t) => { const L = window.__sim.presentation.logbook; localStorage.clear(); L.load(); L.takeIn(t); const c = JSON.parse(t); for (let k = 1; k < 14; k++) { L.takeIn(JSON.stringify({ ...c, flights: c.flights.map((e) => ({ ...e, id: e.id + k * 86400000, start: 'gate', whole: true, to: 88, toOk: true, tx: 90, ap: true })), debriefs: Object.fromEntries(Object.entries(c.debriefs).map(([id, d]) => [Number(id) + k * 86400000, d])) })); } }, text);
  for (const [width, height, side, bottom] of [[852, 393, 59, 21], [812, 375, 50, 21], [667, 375, 0, 0], [852, 283, 59, 21], [1180, 820, 0, 20]]) {
    await mp.setViewportSize({ width, height });
    await mp.evaluate(([l, b]) => { const st = document.documentElement.style; st.setProperty('--sal', l + 'px'); st.setProperty('--sar', l + 'px'); st.setProperty('--sab', b + 'px'); }, [side, bottom]);
    await mp.waitForTimeout(250); await mp.tap('#btn-logbook'); await mp.waitForTimeout(150);
    fits.push(await mp.evaluate(([W, H, side, bottom]) => {
      const box = (e) => e.getBoundingClientRect(), p = box(document.querySelector('.log-panel')), sc = document.getElementById('log-scroll'), bad = [];
      if (p.left < side || p.right > W - side || p.top < 0 || p.bottom > H - bottom) bad.push(`panel ${[p.left, p.top, p.right, p.bottom].map(Math.round)}`);
      if (sc.scrollWidth > sc.clientWidth + 1) bad.push(`wider than the page by ${sc.scrollWidth - sc.clientWidth}`);
      for (const b of document.querySelectorAll('#logbook button')) { const r = box(b); if (r.height < 32 || r.width < 40) bad.push(`${b.id || b.className || b.textContent} ${Math.round(r.width)}x${Math.round(r.height)}`); if (r.right > p.right || r.left < p.left) bad.push(`${b.className} outside`); }
      for (const e of document.querySelectorAll('.log-tile b, .log-tile small, .wx small, .when small, .down b, .down small, .score b, .log-title h3')) if (e.scrollWidth > e.clientWidth + 1) bad.push(`cut: ${e.textContent}`);
      const h1 = box(document.querySelector('#menu h1 span')), lb = box(document.getElementById('btn-logbook')); if (h1.right > lb.left && h1.bottom > lb.top) bad.push('the menu\'s button on the title');
      return { size: `${W}x${H}`, bad };
    }, [width, height, side, bottom]));
    if (width === 852 && height === 393) await snap(mp, 'e2e-phone-logbook');
    await mp.evaluate(() => { document.getElementById('log-scroll').scrollTop = 200; }); await mp.locator('.log-flight').nth(4).tap(); await mp.waitForTimeout(100);
    const ok = await mp.evaluate(() => { const r = document.getElementById('past-close').getBoundingClientRect(); return r.width >= 40 && r.top >= 0 && r.right <= innerWidth && window.__sim.presentation.past; });
    await mp.tap('#past-close'); await mp.waitForTimeout(100);
    const at = await mp.evaluate(() => ({ open: window.__sim.presentation.book.open, top: document.getElementById('log-scroll').scrollTop })); if (!ok || !at.open || at.top < 150) fits.at(-1).bad.push(`the debrief and back: ${ok} ${JSON.stringify(at)}`);
    await mp.tap('#log-close'); await mp.waitForTimeout(60);
  }
  check('on phones and a tablet: inside the screen, nothing cut, a flight opens at a tap and closes to where the list was', fits.every((f) => !f.bad.length), JSON.stringify(fits));
  await ctx.close(); await page.setViewportSize({ width: VW, height: VH });
  await page.evaluate(() => localStorage.clear());
}

// --------------------------------------------------------------------------- graphics
// The 'high' tier a computer gets (shadows, sky lighting, bloom, MSAA), checked on pixels read back
// from the canvas straight after a frame, and the 'low' tier phones and the other groups use.
if (want('graphics')) {
  section('E16', 'Graphics: sky, haze, sunlight and shadows; quality tiers');
  await page.evaluate(()=>window.__restoreVisualScene());
  const low = await page.evaluate(() => { const w = window.__sim.world; return { q: w.quality, composer: !!w.composer, shadows: w.renderer.shadowMap.enabled }; });
  check('the fast tier (phones, and this page): no HDR composer and no shadow maps', low.q === 'low' && !low.composer && !low.shadows, JSON.stringify(low));
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });   // the pixel checks use thumbnails: a small page draws faster
  const gp = await ctx.newPage();
  gp.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleErrors.push(`[graphics ${m.type()}] ${m.text()}`); });
  gp.on('pageerror', (e) => consoleErrors.push(`[graphics pageerror] ${e.message}`));
  await page.setViewportSize({ width: 320, height: 180 });     // keep the long-lived desktop page cheap
  await gp.goto(url + '/?quality=high');
  await gp.waitForFunction(() => window.__sim, null, { timeout: 180000 }); await drawOff(gp);await completeScenery(gp);
  const gf = async (n) => { await gp.evaluate((n) => new Promise((res) => { const f0 = window.__sim.stats.frames; const chk = () => (window.__sim.stats.frames - f0 >= n ? res() : requestAnimationFrame(chk)); chk(); }), n); };
  const hi = await gp.evaluate(() => {
    const w = window.__sim.world; let casters = 0;
    w.cockpitScene.traverse((o) => { if (o.isMesh && o.castShadow) casters++; });
    return { q: w.quality, composer: !!w.composer, samples: w.composer && w.composer.renderTarget1.samples, bloom: !!w.bloom, shadows: w.renderer.shadowMap.enabled, sun: w.sun.castShadow, cockpitSun: w.cockpitSun.castShadow, casters, env: !!w.scene.environment };
  });
  check('explicit high tier: 4× MSAA floating-point frame, bloom, sun shadows outside and in the flight deck', hi.q === 'high' && hi.composer && hi.samples === 4 && hi.bloom && hi.shadows && hi.sun && hi.cockpitSun && hi.casters > 40, JSON.stringify(hi));
  check('the sky lights every surface (environment map)', hi.env);
  // a phone spends its frame asking for things to be drawn: this many times at most on short final, everything loaded
  const cost = await gp.evaluate(() => { const s = window.__sim, w = s.world, R = w.renderer, out = {}; for (const mode of ['cockpit', 'hud']) { s.start({ scenarioId: 'clear', startId: 'short', mode: 'game', sound: false, seed: 5, traffic: true }); s.setTimeScale(0); s.view.setMode(mode); s.view.update(0.05); s.view.draw(); s.view.update(0.05); R.info.autoReset = false; R.info.reset(); s.view.draw(); out[mode] = R.info.render.calls; } R.info.autoReset = true; s.view.setMode('cockpit'); for (let i = 0; i < 2; i++) { s.view.update(0.016); s.view.draw(); } out.shadow = w.cabinShadow.draws; for (let i = 0; i < 3; i++) { s.view.update(0.016); s.view.draw(); } out.shadow = w.cabinShadow.draws - out.shadow; return out; });
  check('the good graphics ask for fewer than 900 draws a frame, with the flight deck and without', cost.cockpit < 900 && cost.hud < 850 && cost.cockpit > 200, JSON.stringify(cost));
  check('the flight deck\'s shadow is not drawn again while nothing in it moves', cost.shadow === 0);
  // evening and night: the country's lights, the landing lights on the ground, the sky of a sunset
  const lights = await gp.evaluate(() => { const s = window.__sim, w = s.world, out = {}; for (const [k, o] of Object.entries({ day: {}, dusk: { dusk: true }, night: { night: true }, storm: { scenarioId: 'storm', dusk: true } })) { s.start({ scenarioId: 'clear', startId: 'short', mode: 'game', sound: false, seed: 5, ...o }); s.setTimeScale(0); s.game.sim.aircraft.place({ x: 1300, y: 8, z: 0, headingDeg: 270, iasKts: 145, flapIndex: 4, gearDown: true }); s.game.update(0.02); s.view.update(0.05); s.view.update(0.05); const n = w.nightLights; out[k] = { tod: w.tod, evening: w.evening, shown: n.points.visible ? n.lit : 0, glow: n.glow.visible, pool: w.lightPool.mesh.visible, sun: +w.lightDir.y.toFixed(3) }; } out.all = w.nightLights.count; out.near = w.nightLights.near; const L = w.lightPool.mesh.position; out.ahead = Math.round(1300 - L.x); s.start({ scenarioId: 'clear', startId: 'short', mode: 'game', sound: false, seed: 5 }); s.setTimeScale(0); return out; });
  check('at night the houses, streets and towns are lit, at dusk most of them, by day none', lights.day.shown === 0 && lights.dusk.shown > lights.all * 0.5 && lights.night.shown > lights.dusk.shown && lights.near > 6000 && lights.all > 10000 && lights.all < 20000, JSON.stringify(lights));       // (the real houses of 28 by 16 km, js/world/country.js: one draw)
  check('the landing lights fall on the runway ahead at night, not by day', lights.night.pool && !lights.day.pool && lights.ahead > 60 && lights.ahead < 200, `${lights.ahead} m ahead`);
  check('a sunset is a low sun in clear air; the storm keeps its own evening', lights.dusk.evening && lights.dusk.tod === 'dusk' && lights.dusk.sun > 0.08 && lights.dusk.sun < 0.2 && !lights.storm.evening && lights.dusk.glow && !lights.day.glow);
  // the apron: equipment where an aircraft is parked, vehicles that move, lamps that light it at night
  const apron = await gp.evaluate(async () => { const { flood } = await import('/js/world/floodlight.js'), s = window.__sim, w = s.world, R = w.ramp, out = {}; s.start({ scenarioId: 'clear', startId: 'gate', mode: 'game', sound: false, seed: 5, traffic: false }); s.setTimeScale(0); s.view.update(0.05); s.view.update(0.05); const at = () => Array.from(R.meshes.van.instanceMatrix.array.slice(12, 15)), a = at(), W = Array.from(R.meshes.walker.instanceMatrix.array.slice(12, 15)); for (let i = 0; i < 20; i++) s.view.update(0.1); const b = at(), V = Array.from(R.meshes.walker.instanceMatrix.array.slice(12, 15)); out.moved = Math.hypot(b[0] - a[0], b[2] - a[2]); out.walked = Math.hypot(V[0] - W[0], V[2] - W[2]); out.shown = R.group.visible; out.sets = R.sets.map((q, i) => q.near.visible === !w.standTaken(i)); out.mine = R.sets[3].near.visible; out.day = flood.value;
    s.start({ scenarioId: 'clear', startId: 'gate', mode: 'game', sound: false, seed: 5, night: true }); s.view.update(0.05); out.night = flood.value; s.start({ scenarioId: 'clear', startId: 'standard', mode: 'game', sound: false, seed: 5 }); s.setTimeScale(0); s.view.update(0.05); out.far = R.group.visible; s.start({ scenarioId: 'clear', startId: 'short', mode: 'game', sound: false, seed: 5 }); s.setTimeScale(0); return out; });
  check('the apron works: equipment around the parked aircraft only, vehicles and people under way, none of it drawn from far', apron.shown && !apron.far && apron.sets.every(Boolean) && !apron.mine && apron.moved > 8 && apron.moved < 16 && apron.walked > 0.4, JSON.stringify(apron));
  check('its masts light it at night, not by day', apron.day === 0 && apron.night === 1);
  // the opening behind the menu: another picture as it goes round, the light chosen there, nothing left behind
  const opening = await gp.evaluate(async () => { const s = window.__sim, w = s.world, o = s.opening, cam = w.camera, deck = w.drawCockpit, gl = w.renderer.domElement, c = document.createElement('canvas'); c.width = 64; c.height = 36; const x = c.getContext('2d', { willReadFrequently: true }), out = {}; s.game.quitToMenu(); const shot = (t) => { o.time = t; o.draw(0.02); o.draw(0.02); x.drawImage(gl, 0, 0, 64, 36); const d = x.getImageData(0, 0, 64, 36).data; let l = 0; for (let i = 0; i < d.length; i += 4) l += d[i] + d[i + 1] + d[i + 2]; return [l / (64 * 36 * 3), Array.from(d)]; }; const tiles = [...w.groundDetail.cache.keys()].join(); const [la, a] = shot(5), [, b] = shot(60); out.differ = a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 20 ? 1 : 0), 0) / a.length; out.light = la;
    const night = document.getElementById('opt-night'); night.click(); out.tod = w.tod; out.dark = shot(5)[0]; night.click(); out.back = w.tod; out.same = w.camera === cam && w.drawCockpit === deck && !w.opening && tiles === [...w.groundDetail.cache.keys()].join(); s.ui.showLoading('Loading scenery… 40%'); out.bar = document.getElementById('loading').style.getPropertyValue('--done'); out.hidden = document.body.classList.contains('waiting'); s.ui.hideLoading(); out.shown = !document.body.classList.contains('waiting'); return out; });
  check('behind the menu the camera flies round the airport, in the light chosen there, and leaves the world as it was', opening.differ > 0.15 && opening.light > 60 && opening.tod === 'night' && opening.dark < opening.light / 3 && opening.back === 'day' && opening.same, JSON.stringify(opening));
  check('loading is a bar at the foot of that picture', opening.bar === '40%' && opening.hidden && opening.shown);
  // the country: cars under way, their lamps on at night, trees in the gardens
  const country = await gp.evaluate(() => { const s = window.__sim, w = s.world, C = w.cars, out = { cars: C.cars.length, planted: w.westWoods.count }; const run = (o) => { s.start({ scenarioId: 'clear', startId: 'short', mode: 'game', sound: false, seed: 5, ...o }); s.setTimeScale(0); s.game.sim.aircraft.place({ x: 3400, y: 160, z: 0, headingDeg: 270, iasKts: 145, flapIndex: 4, gearDown: true }); s.game.update(0.02); s.view.update(0.05); s.view.update(0.05); }; run({}); const at = () => Array.from(C.meshes.sedan.instanceMatrix.array.slice(12, 15)), a = at(); for (let i = 0; i < 10; i++) s.view.update(0.1); const b = at(); out.moved = Math.hypot(b[0] - a[0], b[2] - a[2]); out.day = C.lamps.visible; out.drawn = C.meshes.sedan.visible; run({ night: true }); out.night = C.lamps.visible; run({}); return out; });
  check('cars drive on the roads, with their lamps on at night; the villages have gardens', country.cars >= 16 && country.moved > 12 && country.moved < 30 && !country.day && country.night && country.drawn && country.planted > 4000, JSON.stringify(country));
  // the wear of the paved ground: a seamless square, neither lighter nor darker than the surface on average
  const wear = await gp.evaluate(async () => { const m = await import('/js/world/pavement.js'), n = 256, p = m.wearPixels(n, (s) => { const c = document.createElement('canvas'); c.width = c.height = s; return c; }), at = (x, y, k) => p[(y * n + x) * 4 + k]; let seam = 0, inner = 0, tone = 0, paint = 0; for (let i = 0; i < n; i++) { seam += Math.abs(at(0, i, 0) - at(n - 1, i, 0)); inner += Math.abs(at(100, i, 0) - at(99, i, 0)); }   // (along the lanes: two lanes differ)
    for (let i = 0; i < p.length; i += 4) { tone += p[i]; paint += p[i + 1]; } return { seam: seam / inner, tone: tone / (n * n), paint: paint / (n * n), used: [window.__sim.world.runwayMat, ...window.__sim.world.pavementMats].every((x) => /pavement-v\d/.test(x.customProgramCacheKey())) }; });
  check('the paved ground has its wear: seamless, as light as the surface, most of the paint left', wear.used && wear.seam < 1.8 && Math.abs(wear.tone - 124) < 9 && wear.paint > 170 && wear.paint < 246, JSON.stringify(wear));
  const pavement = await gp.evaluate(async()=>{
    const T=await import('/vendor/three.module.js'),{TERRAIN}=await import('/js/physics/terrain.js'),w=window.__sim.world;
    w.scene.updateMatrixWorld(true);const ray=new T.Raycaster();let matched=0;
    const sample=(x,z,mat)=>{ray.set(new T.Vector3(x,10,z),new T.Vector3(0,-1,0));
      const meshes=w.scene.children.filter(m=>m.isMesh&&m.material===mat);
      if(ray.intersectObjects(meshes,false).length&&TERRAIN.surfaceAt(x,z)==='taxiway')matched++;
    };
    for(const x of [-1450,-700,0,700,1450])for(const z of [23,45,72,99,121,149])sample(x,z,w.pavementMats[2]);
    for(const x of [699.9,700.1,810,920,979])for(const z of [151,205,260])sample(x,z,w.pavementMats[3]);
    return matched;
  });
  check('five continuous taxiway connectors and hangar access match the wheel surfaces',pavement===45,`${pavement}/45 rendered samples`);
  await gp.evaluate(() => { window.__sim.start({ scenarioId: 'clear', startId: 'short', mode: 'game', sound: false, seed: 5 }); window.__sim.setTimeScale(0); document.getElementById('hud').style.visibility = 'hidden'; });
  await gf(3);
  // read the frame back (a 96×54 thumbnail) right after drawing it, in the same task
  const grab = (setup) => gp.evaluate((setup) => {
    const w = window.__sim.world;
    const restore = new Function('w', setup)(w);
    w.render();
    const cv = document.createElement('canvas'); cv.width = 96; cv.height = 54;
    const g = cv.getContext('2d'); g.drawImage(w.renderer.domElement, 0, 0, 96, 54);
    const d = Array.from(g.getImageData(0, 0, 96, 54).data);
    if (restore) restore();
    return d;
  }, setup);
  const rowMean = (d, y0, y1, x0 = 0, x1 = 96) => { let r = 0, g = 0, b = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * 96 + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; } return [r / n, g / n, b / n]; };
  const L = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  // the view without the flight deck: where is the horizon on screen?
  const hz = await gp.evaluate(() => { const w = window.__sim.world; const v = w.camera.getWorldPosition(w.camera.position.clone()).add(w.camera.position.clone().set(-20000, 0, 0)).project(w.camera); return (1 - v.y) / 2; });
  const view = await grab(`w.cockpitScene.children.forEach((c) => { if (c.isGroup) c.visible = false; }); return () => w.cockpitScene.children.forEach((c) => { c.visible = true; });`);
  const hy = Math.round(hz * 54);
  const top = rowMean(view, 0, 3), nearHz = rowMean(view, Math.max(0, hy - 3), Math.max(1, hy - 1)), below = rowMean(view, Math.min(53, hy + 6), Math.min(54, hy + 9));
  check('clear day: the sky high up is blue', top[2] > top[0] + 40 && top[2] > 120, top.map((x) => x.toFixed(0)).join(','));
  check('towards the horizon it turns paler and brighter (haze)', L(nearHz) > L(top) && nearHz[2] - nearHz[0] < top[2] - top[0], `horizon ${nearHz.map((x) => x.toFixed(0)).join(',')} at row ${hy}`);
  check('the land below the horizon is darker than the sky above it', L(below) < L(nearHz), below.map((x) => x.toFixed(0)).join(','));
  // the flight deck: the sun comes in through the windows only; the shell shades the rest
  const shadePixels = await grab(`return null;`), shade = rowMean(shadePixels, 30, 54);
  const noShadow = rowMean(await grab(`const s = w.cockpitSun.shadow.intensity; w.cockpitSun.shadow.intensity = 0; return () => { w.cockpitSun.shadow.intensity = s; };`), 30, 54);
  const noSunPixels = await grab(`const i = w.cockpitSun.intensity; w.cockpitSun.intensity = 0; return () => { w.cockpitSun.intensity = i; };`);
  // Most of the original cabin's panel is shaded. A whole-panel average hides
  // small sunlit patches; compare those actual pixels with the sun switched off.
  let sunlitPixels=0;
  for(let y=30;y<54;y++)for(let x=0;x<96;x++){
    const i=(y*96+x)*4;
    if(L(shadePixels.slice(i,i+3))-L(noSunPixels.slice(i,i+3))>3)sunlitPixels++;
  }
  check('the flight deck is shaded by its roof and walls (darker with its shadows than without)', L(shade) < 0.9 * L(noShadow), `with ${L(shade).toFixed(1)}, without ${L(noShadow).toFixed(1)}`);
  check('but sunlight falls in through the windows (visible patches disappear with the sun off)', sunlitPixels>=8, `${sunlitPixels} visibly sunlit panel pixels`);
  // a cloud deck: sunshine and a clear sky above it, overcast light below
  await gp.evaluate(() => { window.__sim.start({ scenarioId: 'crosswind', startId: 'standard', mode: 'game', sound: false, seed: 5 }); window.__sim.setTimeScale(0); });
  await gf(2);
  const deck = await gp.evaluate(() => {
    const w = window.__sim.world, st = Object.assign({}, window.__sim.state()), eye = w.camera.getWorldPosition(w.camera.position.clone());
    const at = (alt) => { w.update(0, Object.assign({}, st, { alt }), eye.clone().setY(alt)); return { env: w.envKey, sun: +w.sun.intensity.toFixed(2), overcast: +w.atmo.uniforms.skyOvercast.value.toFixed(2) }; };
    const r = { above: at(w.cloudTop + 200), inside: at((w.cloudBase + w.cloudTop) / 2), below: at(w.cloudBase - 150) };
    w.update(0, st, eye);
    return r;
  });
  check('above a cloud deck: full sunshine, clear-sky light', deck.above.env === 'above' && deck.above.overcast === 0 && deck.above.sun > 3, JSON.stringify(deck.above));
  check('inside and below it: the sun is hidden and the light is the overcast\'s', deck.inside.sun < 0.15 * deck.above.sun && deck.below.env === 'below' && deck.below.sun < 0.15 * deck.above.sun && deck.below.overcast > 0.8, `${JSON.stringify(deck.inside)} ${JSON.stringify(deck.below)}`);
  // every scenario, by day and night, drawn on both tiers: each one's materials compile and draw
  const drawAll = (p) => p.evaluate(async (scenarios) => {
    const out = [];
    for (const sc of scenarios) for (const night of [false, true]) {
      window.__sim.start({ scenarioId: sc, night, startId: 'short', mode: 'game', sound: false, seed: 5 });
      window.__sim.setTimeScale(0);
      await new Promise((r) => requestAnimationFrame(() => r()));
      window.__sim.drawNow();
      const cv = document.createElement('canvas'); cv.width = 48; cv.height = 27;
      const g = cv.getContext('2d'); g.drawImage(window.__sim.world.renderer.domElement, 0, 0, 48, 27);
      const d = g.getImageData(0, 0, 48, 27).data; let lo = 255, hi = 0;
      for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; lo = Math.min(lo, l); hi = Math.max(hi, l); }
      out.push({ sc: sc + (night ? ' night' : ''), range: Math.round(hi - lo), errors: window.__sim.errors.length });
    }
    window.__sim.setTimeScale(1);
    return out;
  }, ['clear', 'tailwind', 'crosswind', 'storm']);
  for (const [tier, p] of [['high', gp], ['low', page]]) {
    const r = await drawAll(p);
    check(`${tier} tier: every scenario draws by day and night without errors`, r.every((x) => x.range > 30 && x.errors === 0), r.map((x) => `${x.sc} ${x.range}`).join(', '));
  }
  // the head-up view: the world without the flight deck, and the head-up display over it
  await gp.evaluate(() => { window.__sim.start({ scenarioId: 'clear', startId: 'short', mode: 'game', sound: false, seed: 5 }); window.__sim.setTimeScale(0); document.getElementById('hud').style.visibility = ''; });
  await gf(2);
  const shot = (mode) => gp.evaluate(async (mode) => {
    const S = window.__sim, w = S.world, info = w.renderer.info;
    S.view.setMode(mode);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));   // the view updates the camera
    info.autoReset = false; info.reset(); S.drawNow(); const calls = info.render.calls; info.autoReset = true;
    const cv = document.createElement('canvas'); cv.width = 96; cv.height = 54;
    const g = cv.getContext('2d',{willReadFrequently:true}); g.drawImage(w.renderer.domElement, 0, 0, 96, 54);
    const d = g.getImageData(0, 36, 96, 18).data;                                     // the lower third
    // Compare against an actual world-only frame at this camera, rather than
    // assuming the panel must be darker than terrain by an arbitrary amount.
    const deck=w.drawCockpit;w.drawCockpit=false;w.render();w.drawCockpit=deck;
    g.drawImage(w.renderer.domElement,0,0,96,54);
    const outside=g.getImageData(0,36,96,18).data;let outsideDifference=0;
    for(let i=0;i<d.length;i++)if(i%4!==3)outsideDifference+=Math.abs(d[i]-outside[i]);
    outsideDifference/=d.length/4*3;
    const hc = document.getElementById('hud-canvas'), hd = hc.width ? hc.getContext('2d').getImageData(0, 0, hc.width, hc.height).data : []; let green = 0;   // hidden: no size
    for (let i = 0; i < hd.length; i += 4) if (hd[i + 3] > 200 && hd[i + 1] > 200 && hd[i] < 190) green++;
    const h = S.view.hud.last;
    return { calls, outsideDifference, green, fpv: h && h.fpv, gs: h && h.gsRef[Math.floor(h.gsRef.length / 2)], runway: h && h.runway, ppd: h && h.pxPerDeg };
  }, mode);
  const ck = await shot('cockpit'), hu = await shot('hud');
  check('head-up view: the flight deck is not drawn (fewer draw calls)', hu.calls < ck.calls * 0.8, `${ck.calls} → ${hu.calls} draw calls`);
  check('the head-up lower third matches the outside-world render, without panel pixels', hu.outsideDifference<1&&ck.outsideDifference>5, `world difference ${fmt(ck.outsideDifference,1)} → ${fmt(hu.outsideDifference,1)}`);
  check('the head-up display is drawn (green symbols), and none in the cockpit view', hu.green > 300 && ck.green === 0, `${ck.green} → ${hu.green} green pixels`);
  // how far the marker is from the runway outline (0 inside it); 4 nm out the runway is a few pixels wide
  const offRwy = (R, p) => {
    let s = 0; for (let i = 0; i < 4; i++) { const a = R[i], b = R[(i + 1) % 4]; s += Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)); }
    if (Math.abs(s) === 4) return 0;
    let d = Infinity;
    for (let i = 0; i < 4; i++) { const a = R[i], b = R[(i + 1) % 4], vx = b.x - a.x, vy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy))); d = Math.min(d, Math.hypot(a.x + t * vx - p.x, a.y + t * vy - p.y)); }
    return d;
  };
  const off = hu.fpv && hu.runway ? offRwy(hu.runway, hu.fpv) / hu.ppd : Infinity;
  check('short final: the flight path marker is on the −3° line and on the runway outline (within 0.5°)', hu.fpv && Math.abs(hu.fpv.y - hu.gs.y) < 0.5 * hu.ppd && off < 0.5, hu.fpv ? `${fmt((hu.fpv.y - hu.gs.y) / hu.ppd, 2)}° off the line, ${fmt(off, 2)}° from the runway` : 'no marker');
  await snap(gp, 'e2e-headup-day');
  const school = await gp.evaluate(async () => {
    const S = window.__sim;
    S.start({ scenarioId: 'clear', startId: 'standard', mode: 'training', sound: false, seed: 5 });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const during = { shown: S.view.shown, deck: S.world.drawCockpit };
    S.game.schoolDone(true);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { during, after: { shown: S.view.shown, deck: S.world.drawCockpit }, stored: localStorage.getItem('view') };
  });
  check('Flight School shows the cockpit (its pages point at the flight deck), then the head-up view again', school.during.shown === 'cockpit' && school.during.deck && school.after.shown === 'hud' && school.after.deck === false, JSON.stringify(school));
  await gp.reload(); await gp.waitForFunction(() => window.__sim, null, { timeout: 180000 }); await drawOff(gp);await completeScenery(gp);
  check('the chosen view is remembered on this device', school.stored === 'hud' && await gp.evaluate(() => window.__sim.view.mode === 'hud'));
  await gp.evaluate(() => window.__sim.view.setMode('cockpit'));
  // night: stars and airfield lights bright enough to glow through the bloom pass
  await gp.evaluate(() => { window.__sim.start({ scenarioId: 'clear', night: true, startId: 'short', mode: 'game', sound: false, seed: 5 }); window.__sim.setTimeScale(0); });
  await gf(2);
  const night = await gp.evaluate(() => { const w = window.__sim.world; return { lights: w.lights.material.uniforms.uIntensity.value, threshold: w.bloom.threshold, sunE: w.atmo.uniforms.skySunE.value, stars: w.skyMat.uniforms.uStars.value, moon: +w.sun.intensity.toFixed(2) }; });
  check('night: no sky glow, stars out, moonlight, and the lights\' cores above the glow threshold', night.sunE === 0 && night.stars > 0 && night.moon > 0 && night.moon < 1 && night.lights * 1.6 > night.threshold, JSON.stringify(night));
  await snap(gp, 'e2e-graphics-night');
  await ctx.close();
  await page.setViewportSize({ width: VW, height: VH });
}

// --------------------------------------------------------------------------- wrap up
const errs = await page.evaluate(() => window.__sim.errors);
// Chromium/SwiftShader reports a synchronous GPU readback when our screenshots
// inspect canvas pixels. This is a driver performance notice, not a shader or JS error.
const screenshotReadbackNotice = /\[warning\]|\[\w+ warning\]/;
const realConsole = consoleErrors.filter((e) => !/favicon|Autoplay|speech/i.test(e)
  && !(screenshotReadbackNotice.test(e) && /GL Driver Message \(OpenGL, Performance, [^)]*\): GPU stall due to ReadPixels/.test(e)));
check('no JavaScript errors during the whole session', errs.length === 0 && realConsole.length === 0, [...errs, ...realConsole].slice(0, 5).join(' | '));
const last = sections[sections.length - 1];
if (last) last.s = (Date.now() - last.t0) / 1000;
console.log('\nTime per group: ' + sections.map((x) => `${x.id} ${fmt(x.s, 0)} s`).join(' · ') + `  (total ${fmt((Date.now() - tStart) / 1000, 0)} s)`);
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) console.log('Failed: ' + failures.join(' | '));
// one line for test/e2e-parallel.mjs
console.log('E2E-RESULT ' + JSON.stringify({ passed, failed, failures, sections: sections.map((x) => ({ id: x.id, s: Math.round(x.s) })) }));
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
