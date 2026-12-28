// The same last step on a computer with a fine screen (js/world/sharp-screen.js: `smooth`): the picture is drawn into a frame of its
// own with four samples. It must be the picture of ?sharp=0 in every view and weather, but for the sharper lettering.
//   node test/sharp-screen-computer.mjs
import { launchBrowser, scaledTimeout } from './browser.mjs';
import { startServer } from './server.mjs';
import { completeScenery } from './scene-ready.mjs';
import { lookingGlass } from './sharp-look.mjs';
import fs from 'node:fs/promises';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) passed++; else failed++; console.log(`  ${cond ? '✔' : '✘'} ${name}${detail ? '  (' + detail + ')' : ''}`); };
const { server, url } = await startServer(process.cwd()), browser = await launchBrowser(); await fs.mkdir('test/output', { recursive: true });
async function computer(query) {
  const context = await browser.newContext({ viewport: { width: 800, height: 450 }, deviceScaleFactor: 2 }), page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID/.test(m.text())) errors.push(m.text().slice(0, 300)); });
  await page.goto(`${url}/?place=westhaven&quality=high&drs=0${query}`); await page.waitForFunction(() => window.__sim, null, { timeout: scaledTimeout(120000) });
  await page.evaluate(() => window.__sim.setDrawing(false)); await completeScenery(page); await page.evaluate(lookingGlass);
  return { page, errors };
}
const fly = (opts) => { const s = window.__sim; s.start({ scenarioId: 'clear', startId: 'short', seed: 5, runway: '27', traffic: false, ...opts }); s.setTimeScale(0); };
const PANEL = [0.60, 0.55, 0.38, 0.14];
try {
  const [on, off] = [await computer(''), await computer('&sharp=0')], both = (f, arg) => Promise.all([on, off].map((x) => x.page.evaluate(f, arg)));
  await both(fly, {}); await both(() => { look('cockpit'); });
  const size = (q) => q.page.evaluate(() => { const c = window.__sim.world.renderer.domElement, w = window.__sim.world; return { canvas: [c.width, c.height], ratio: w.pixelRatio, smooth: !!w.sharp?.smooth, on: !!w.sharp?.on, text: w.sharp?.text.length || 0, draws: w.sharp?.draws, letters: window.__sim.cockpit.authoredModel?.userData.forwardLabels?.replaced || 0, samples: w.renderer.getContext().getContextAttributes().antialias }; });
  const a = await size(on), b = await size(off);
  check('the canvas has the screen\'s pixels, without four samples each; the 3D picture its own', a.canvas.join() === '1600,900' && a.ratio === 1.5 && a.on && a.smooth && !a.samples, JSON.stringify(a));
  check('with ?sharp=0 it is as it was', b.canvas.join() === '1200,675' && !b.smooth && b.samples && b.letters === 0, JSON.stringify(b));
  check('the forward panels\' solid letters give way to their picture', a.letters > 150000, `${a.letters} triangles`);
  const same = async (name, opts, mode, most = 3) => { await both(fly, opts); const [p, q] = await both((m) => { const w = window.__sim.world; w.time = 0; for (let i = 0; i < 12; i++) window.__sim.view.update(0.05); return [...look(m).d]; }, mode), d = p.reduce((s, v, i) => s + Math.abs(v - q[i]), 0) / p.length; check(`the same picture ${name}`, d < most, `differs by ${d.toFixed(2)} of 255`); };
  await same('in the flight deck', {}, 'cockpit'); await same('in the head-up view', {}, 'hud'); await same('at night', { night: true }, 'cockpit'); await same('through rain on the windows', { scenarioId: 'storm' }, 'cockpit', 4);
  await both(fly, {});
  const [c1, c2] = await Promise.all([on, off].map((x, i) => x.page.evaluate(([part, stretch]) => crisp(look('cockpit', part, stretch)), [PANEL, i ? 4 / 3 : 1])));
  check('the autopilot panel\'s lettering is sharper', c1 > c2 * 1.1, `steps of ${c1.toFixed(0)} from one screen pixel to the next, ${c2.toFixed(0)} when stretched`);
  // the average passes over small faults: where the knobs' white caps (parts of the model's lettering) stand before the panel's lines,
  // which is where the picture changes when they hide nothing, it must be the old one
  const KNOBS = [0.52, 0.56, 0.46, 0.13], row = (x, i) => x.page.evaluate(([part, stretch]) => { const { w, h, d } = look('cockpit', part, stretch), out = []; for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { let a = 0; for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) a += d[(y + j) * w + x + k]; out.push(a / 9); } return out; }, [KNOBS, i ? 4 / 3 : 1]);
  const [now, old] = await Promise.all([row(on, 0), row(off, 1)]); await on.page.evaluate(() => window.__sim.world.cockpitScene.traverse((o) => { if (o.isMesh && /^Text/.test(o.name)) o.layers.disable(5); }));
  const bare = await row(on, 0), caps = now.map((v, i) => i).filter((i) => Math.abs(now[i] - bare[i]) > 6), from_ = (q) => caps.reduce((a, i) => a + Math.abs(q[i] - old[i]), 0) / caps.length; await on.page.evaluate(() => window.__sim.world.sharp.sort());
  check('the knobs hide the lines behind them', now.length === old.length && caps.length > 40 && from_(now) < 5 && from_(now) < from_(bare) * 0.4, `at ${caps.length} spots ${from_(now).toFixed(1)} from the old picture; ${from_(bare).toFixed(1)} when their caps hide nothing`);
  await on.page.screenshot({ path: 'test/output/sharp-screen-computer.png' });
  const back = await on.page.evaluate(() => { const s = window.__sim, w = s.world, c = w.renderer.domElement, out = []; s.scaler.reduceEffects(); look('cockpit'); out.push([c.width, w.quality, !!w.sharp.on, w.sharp.text.filter((o) => !(o.layers.mask & 1)).length]); s.scaler.reduceEffects(); look('cockpit'); out.push([w.quality, w.wantsLower]); w.reduceQuality(); look('cockpit'); out.push([c.width, w.quality, !!w.sharp.on]); return out; });
  check('when a computer cannot keep up it goes first, then what needs no new shader, and the good graphics after the flight', JSON.stringify(back) === JSON.stringify([[1200, 'high', false, 0], ['high', true], [1200, 'low', false]]), JSON.stringify(back));
  await off.page.evaluate(() => window.__sim.world.reduceQuality());
  await same('with the simple graphics', {}, 'cockpit');
  // (the old canvas is see-through at the edges of leaves, one pixel in fifty: the screen does not show that, a copy of the canvas does)
  await same('and in their head-up view', {}, 'hud', 4.5);
  check('no errors', !on.errors.length && !off.errors.length, [...on.errors, ...off.errors].slice(0, 2).join(' | '));
} finally { await browser.close(); server.close(); }
console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
