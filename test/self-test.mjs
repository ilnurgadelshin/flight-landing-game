// The device's self-test (?selftest, js/self-test.js): its start page, and its last part to the table.
//   node test/self-test.mjs
import assert from 'node:assert/strict';
import { launchBrowser } from './browser.mjs';
import { startServer } from './server.mjs';
const { server, url } = await startServer(new URL('..', import.meta.url).pathname), browser = await launchBrowser();
try {
  const phone = { viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 };
  const page = await (await browser.newContext(phone)).newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => addEventListener('sim-ready', () => { const w = window.__sim.world, r = w.renderer, set = r.setPixelRatio.bind(r); r.setPixelRatio = (x) => set(x * 0.12); w.setPixelRatio(w.pixelRatio); }));   // software rendering
  await page.goto(url + '/?selftest'); await page.waitForSelector('#self-test button', { timeout: 180000 });
  assert.equal(await page.evaluate(() => window.__sim.scaler.enabled), false, 'The resolution stays put during the test');
  await page.goto(url + '/?selftest=3&quality=high&seconds=0.3'); await page.waitForFunction(() => window.__selfTest, null, { timeout: 240000 });
  const rows = await page.evaluate(() => window.__selfTest), text = await page.textContent('#self-test');
  assert.equal(rows.length, 2); assert.ok(rows.every((r) => r.fps > 0 && r.whole > 0 && r.draws > 200 && r.triangles > 1e5), JSON.stringify(rows));
  assert.match(text, /take a screenshot/); assert.match(text, /better graphics: 4 times the pixels/); assert.deepEqual(errors, []);
  console.log('Self-test: start page and results passed');
} finally { await browser.close(); server.close(); }
