// The picture must not stand still while the sound goes on (seen on an iPhone in the Alps). One frame that goes wrong is not
// the last; if all do, or if the device takes the graphics back, the flight waits and the page says so, and after a reload it
// goes on from there; and graphics that are too slow get lighter in flight without a single shader being built.
import assert from 'node:assert/strict';
import { launchBrowser } from './browser.mjs';
import { startServer } from './server.mjs';
import { completeScenery } from './scene-ready.mjs';

const { server, url } = await startServer(process.argv[2] || new URL('..', import.meta.url).pathname), browser = await launchBrowser();
const phone = { viewport: { width: 426, height: 197 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const open = async (address, before) => {
  const context = await browser.newContext(phone), page = await context.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message)); if (before) await page.addInitScript(before);
  await page.goto(url + address); await page.waitForFunction(() => window.__sim, null, { timeout: 120000 }); return { page, errors, context };
};
const shown = (page, id) => page.evaluate((i) => !document.getElementById(i).classList.contains('hidden'), id);

async function faults() {
  const { page, errors, context } = await open('/?quality=low&lowdetail&drs=0');
  await page.evaluate(() => { const s = window.__sim; s.setDrawing(false); s.start({ startId: 'short', seed: 5, atc: false }); const was = s.view.update.bind(s.view); window.__fail = 1; s.view.update = (dt) => { if (window.__fail-- > 0) throw new Error('one frame goes wrong'); was(dt); }; });
  const frames = () => page.evaluate(() => window.__sim.stats.frames); await page.waitForTimeout(300); const a = await frames(); await page.waitForFunction((n) => window.__sim.stats.frames > n + 20, a, { timeout: 30000 });
  assert.deepEqual(errors, ['one frame goes wrong'], 'The fault is reported, once'); assert.equal(await shown(page, 'trouble'), false);
  await page.evaluate(() => { window.__fail = 1e9; }); await page.waitForFunction(() => window.__sim.trouble.kind === 'fault', null, { timeout: 60000 });
  assert.equal(await page.evaluate(() => window.__sim.game.state), 'paused', 'With every frame wrong the flight waits'); assert.equal(await shown(page, 'btn-reload'), true); assert.equal(errors.length, 1, 'The same fault is not reported again and again');
  await context.close(); return 'one frame that goes wrong is not the last; if all do, the page says so';
}

async function lost() {
  const { page, errors, context } = await open('/?quality=low&lowdetail&drs=0');
  await page.evaluate(() => { const s = window.__sim; s.setDrawing(false); s.start({ startId: 'short', seed: 5, atc: false, scenarioId: 'crosswind' }); s.game.sim.aircraft.place({ x: 5200, y: 260, z: 40, headingDeg: 268, iasKts: 150, flapIndex: 4, gearDown: true, gammaDeg: -3 }); });
  await page.waitForTimeout(600); await page.evaluate(() => window.__sim.world.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
  await page.waitForFunction(() => window.__sim.trouble.kind === 'lost', null, { timeout: 20000 });
  const was = await page.evaluate(() => ({ state: window.__sim.game.state, x: window.__sim.game.sim.aircraft.body.position.x })); assert.equal(was.state, 'paused'); assert.equal(await shown(page, 'trouble'), true);
  await Promise.all([page.waitForNavigation({ timeout: 60000 }), page.click('#btn-reload')]); await page.waitForFunction(() => window.__sim, null, { timeout: 120000 });
  assert.equal(await shown(page, 'btn-continue'), true, 'After the reload the flight is offered'); await page.evaluate(() => window.__sim.setDrawing(false)); await page.click('#btn-continue'); await page.waitForFunction(() => window.__sim.game.state === 'flying', null, { timeout: 120000 });
  const now = await page.evaluate(() => { const g = window.__sim.game, b = g.sim.aircraft; return { x: b.body.position.x, y: b.body.position.y, scenario: g.opts.scenarioId, flaps: b.input.flapIndex, gear: b.input.gearDown }; });
  assert.ok(Math.abs(now.x - was.x) < 400 && now.y > 150, `It goes on from there: ${was.x} → ${JSON.stringify(now)}`); assert.equal(now.scenario, 'crosswind'); assert.equal(now.flaps, 4); assert.ok(now.gear);
  await page.reload(); await page.waitForFunction(() => window.__sim, null, { timeout: 120000 }); assert.equal(await shown(page, 'trouble'), false, 'And is offered once'); assert.deepEqual(errors, []);
  await context.close(); return `graphics taken back at ${Math.round(was.x)} m: after the reload the flight goes on at ${Math.round(now.x)} m`;
}

async function lighter() {
  const { page, errors, context } = await open('/?quality=high&drs=0', () => { const P = WebGL2RenderingContext.prototype, was = P.linkProgram; window.__linked = 0; P.linkProgram = function (p) { window.__linked++; return was.call(this, p); }; });
  await page.evaluate(() => window.__sim.setDrawing(false)); await completeScenery(page);
  const built = await page.evaluate(() => {
    const s = window.__sim, w = s.world, out = []; w.autoQuality = true; s.start({ startId: 'short', seed: 5, atc: false }); s.setTimeScale(0); s.view.setMode('cockpit');
    const step = (work) => { const n = window.__linked; work(); for (let i = 0; i < 2; i++) { s.view.update(1 / 60); s.view.draw(); } out.push(window.__linked - n); }; step(() => {}); step(() => s.scaler.reduceEffects()); step(() => s.scaler.reduceEffects()); return { out, quality: w.quality, wants: w.wantsLower, sharp: !!w.sharp?.on, bloom: w.bloom.enabled };
  });
  assert.ok(built.out[1] <= 2 && built.out[2] === 0, `Shaders built in flight: ${built.out}`); assert.deepEqual([built.quality, built.wants, built.sharp, built.bloom], ['high', true, false, false]);
  await page.evaluate(() => window.__sim.game.quitToMenu()); await page.waitForFunction(() => window.__sim.world.quality === 'low', null, { timeout: 60000 }); await page.waitForFunction(() => document.getElementById('loading').classList.contains('hidden'), null, { timeout: 180000 });
  const after = await page.evaluate(() => { const s = window.__sim, n = window.__linked; s.start({ startId: 'short', seed: 5, atc: false }); s.setTimeScale(0); for (let i = 0; i < 2; i++) { s.view.update(1 / 60); s.view.draw(); } return { built: window.__linked - n, error: s.world.renderer.getContext().getError(), wants: s.world.wantsLower }; });
  assert.equal(after.error, 0); assert.equal(after.wants, false); assert.ok(after.built <= 6, `Shaders left for the next flight: ${after.built}`); assert.deepEqual(errors, []);
  await context.close(); return `slow graphics: shaders built in flight ${built.out.slice(1).join(' and ')}, the simple graphics in the menu, ${after.built} left for the next flight's first frame (first flight: ${built.out[0]})`;
}

try { for (const line of await Promise.all([faults().then(async (a) => `${a}\n✔ ${await lost()}`), lighter()])) console.log('✔ ' + line); } finally { await browser.close(); server.close(); }
