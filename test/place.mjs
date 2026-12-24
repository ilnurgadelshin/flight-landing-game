// The menu's choice of where to fly (js/place.js) in a browser: Westhaven unless asked, the Alps by a tap, remembered,
// with the menu as it was; and if the Alps cannot be loaded, Westhaven with a word on it rather than a dead page.
//   node test/place.mjs
import { launchBrowser, scaledTimeout } from './browser.mjs';
import { startServer } from './server.mjs';

const { server, url } = await startServer(process.cwd()), browser = await launchBrowser(); let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`  ${ok ? '✔' : '✘'} ${name}${detail ? `  (${detail})` : ''}`); };
const open = async (phone) => { const c = await browser.newContext(phone ? { viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { viewport: { width: 1280, height: 800 } }), page = await c.newPage(); page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message)); await page.route(/\.(ktx2|webp|jpg|glb|mp3)(\?|$)/, (r) => r.abort()); return page; };          // (the pictures are other suites': here only the choice)
const ready = async (page) => { await page.waitForFunction(() => window.__sim && document.getElementById('loading').classList.contains('hidden'), null, { timeout: scaledTimeout(120000) }); await page.evaluate(() => window.__sim.setDrawing(false)); };
const now = (page) => page.evaluate(async () => { const { PLACE } = await import('/js/place.js'), s = window.__sim, box = document.querySelector('#place-row').getBoundingClientRect(), buttons = [...document.querySelectorAll('#place-row button')]; return { place: PLACE, picked: buttons.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.place).join(), small: Math.min(...buttons.map((b) => b.getBoundingClientRect().height)), inside: box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight, query: location.search, menu: { ...s.ui.selection }, alps: s.world.ground?.name === 'Inn valley', note: document.getElementById('place-note').textContent }; });
try {
  await Promise.all([(async () => {
    const page = await open(true); await page.goto(url + '/?quality=low&drs=0'); await ready(page); let r = await now(page);
    check('it begins at Westhaven; the choice is in sight on a phone, big enough for a finger', r.place === 'westhaven' && r.picked === 'westhaven' && !r.alps && r.inside && r.small >= 28 && !r.note && await page.evaluate(() => [...document.querySelectorAll('.h2-opt.alps')].length === 2 && [...document.querySelectorAll('.h2-opt.alps')].every((e) => e.classList.contains('hidden'))), `${r.small.toFixed(0)} px high`);
    await page.evaluate(() => { document.querySelector('[data-start="full"]').click(); document.querySelector('[data-scenario="storm"]').click(); window.__old = true; });
    await page.tap('#place-row [data-place="alps"]'); await page.waitForFunction(() => !window.__old, null, { timeout: scaledTimeout(30000) }); await ready(page); r = await now(page);
    check('a tap goes to the Alps, with the menu as it was', r.place === 'alps' && r.picked === 'alps' && r.alps && r.menu.start === 'full' && r.menu.scenario === 'storm' && !/place/.test(r.query), JSON.stringify(r));
    await page.goto(url + '/?quality=low&drs=0'); await ready(page); r = await now(page); check('the next visit is there again', r.place === 'alps' && r.menu.start === 'standard');
    await page.evaluate(() => { window.__old = true; }); await page.tap('#place-row [data-place="westhaven"]'); await page.waitForFunction(() => !window.__old, null, { timeout: scaledTimeout(30000) }); await ready(page); r = await now(page);
    check('and back', r.place === 'westhaven' && !r.alps && page.errors.length === 0, page.errors.join('; ')); await page.context().close();
  })(), (async () => {
    const page = await open(false); await page.route('**/heights.bin.gz', (route) => route.abort()); await page.goto(url + '/?quality=low&drs=0&place=alps'); await ready(page); let r = await now(page);
    check('the Alps out of reach: Westhaven instead, and it says so', r.place === 'westhaven' && !r.alps && /could not be loaded/.test(r.note), r.note);
    await page.unroute('**/heights.bin.gz'); await page.goto(url + '/?quality=low&drs=0&place=alps'); await ready(page); r = await now(page); check('the address goes before what is remembered', r.place === 'alps' && !r.note && r.inside); await page.context().close();
  })()]);
} finally { await browser.close(); server.close(); }
console.log(failed ? `${failed} failed` : 'Both places can be chosen'); process.exit(failed ? 1 : 0);
