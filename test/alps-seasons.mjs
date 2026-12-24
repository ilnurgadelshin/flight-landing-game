// The Alps' winter and their foggy morning in a browser, on a phone: chosen in the menu, seen behind it and in flight; snow
// where snow lies, mist on the valley's floor and not on the mountains, snowfall in a winter storm, and summer again after it.
import { launchBrowser, scaledTimeout } from './browser.mjs';
import { startServer } from './server.mjs';
import { completeScenery } from './scene-ready.mjs';

const { server, url } = await startServer(process.cwd()), browser = await launchBrowser(); let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`  ${ok ? '✔' : '✘'} ${name}${more ? `  (${more})` : ''}`); };
try {
  const context = await browser.newContext({ viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }), page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  await page.goto(url + '/?place=alps&quality=high&drs=0&winter'); await page.waitForFunction(() => window.__sim, null, { timeout: scaledTimeout(120000) }); await page.evaluate(() => window.__sim.setDrawing(false)); await completeScenery(page);
  const menu = await page.evaluate(async () => {
    const s = window.__sim, w = s.world, $ = (id) => document.getElementById(id), tick = (id) => { $(id).click(); }, state = () => [w.winter, w.morning, w.evening, $('opt-winter').checked, $('opt-morning').checked, $('opt-dusk').checked, $('opt-night').checked].map(Number).join(''), out = { asked: state() };
    const boxes = ['opt-winter', 'opt-morning', 'opt-dusk', 'opt-night'].map((id) => $(id).closest('label').getBoundingClientRect()); out.seen = boxes.every((b) => b.width > 20 && b.left >= 0 && b.right <= innerWidth); out.apart = boxes.every((b, i) => !i || b.left >= boxes[i - 1].right - 1 || b.top >= boxes[i - 1].bottom - 1);
    tick('opt-dusk'); out.dusk = state(); tick('opt-morning'); out.morning = state(); tick('opt-winter'); out.summer = state(); tick('opt-morning'); out.none = state(); return out;
  });
  check('the menu has winter and the foggy morning, one light at a time; the address can ask for them', menu.asked === '1001000' && menu.seen && menu.apart && menu.dusk === '1011010' && menu.morning === '1101100' && menu.summer === '0100100' && menu.none === '0000000', JSON.stringify(menu));
  const r = await page.evaluate(async () => {
    const T = await import('/vendor/three.module.js'), { snow } = await import('/js/alps/season.js'), s = window.__sim, w = s.world, c = document.createElement('canvas'); c.width = 213; c.height = 98; const g = c.getContext('2d', { willReadFrequently: true });
    const fly = async (o) => { s.start({ scenarioId: 'clear', startId: 'short', seed: 5, runway: '27', traffic: false, ...o }); s.setTimeScale(0); await new Promise((q) => setTimeout(q, 60)); };
    const look = (e, a, fov = 50) => { const cam = new T.PerspectiveCamera(fov, 852 / 393, 0.5, 60000); cam.position.set(...e); cam.lookAt(...a); cam.updateMatrixWorld(); const keep = w.camera, pass = w.composer?.passes[0]; w.camera = cam; if (pass) pass.camera = cam; for (let i = 0; i < 3; i++) w.update(1, s.game.sim.state, cam.position); w.drawCockpit = false; w.opening = true; w.render(); g.drawImage(w.renderer.domElement, 0, 0, 213, 98); w.opening = false; w.drawCockpit = true; w.camera = keep; if (pass) pass.camera = keep; return g.getImageData(0, 0, 213, 98).data; };
    const part = (d, x0, x1, y0, y1) => { let r = 0, gr = 0, b = 0, n = 0; for (let y = Math.floor(y0 * 98); y < y1 * 98; y++) for (let x = Math.floor(x0 * 213); x < x1 * 213; x++) { const i = (y * 213 + x) * 4; r += d[i]; gr += d[i + 1]; b += d[i + 2]; n++; } return [r / n, gr / n, b / n].map(Math.round); }, differ = (a, b) => a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 14 ? 1 : 0), 0) / a.length;
    const meadow = [[1000, 70, -190], [700, 0, -190], 24], slope = [[5400, 480, -1300], [5000, 150, -2150], 24], runway = [[900, 60, 0], [500, 0, 0], 30], mountain = [[2600, 420, 0], [700, 1100, -5600], 26], floor = [[4300, 160, 0], [2300, 0, 0], 40], out = {}, mid = (d) => part(d, 0.4, 0.6, 0.4, 0.6);
    // the colour of the trees on the mountainsides alone: of what changes when they are taken away
    const trees = () => { const at = [[2600, 75, 0], [2300, 200, -900], 30], a = look(...at); w.alps.woods.group.visible = false; const b = look(...at); w.alps.woods.group.visible = true; const sum = [0, 0, 0]; let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i + 1] - b[i + 1]) > 10) { n++; for (let k = 0; k < 3; k++) sum[k] += a[i + k]; } return [...sum.map((v) => Math.round(v / Math.max(1, n))), n]; };
    await fly({}); out.green = trees(); const before = look(...floor); out.summer = { snow: snow.value, field: mid(look(...meadow)), slope: mid(look(...slope)), runway: mid(look(...runway)), mountain: mid(look(...mountain)), floor: part(before, 0.2, 0.8, 0.45, 0.6), banks: w.alps.banks.shown };
    await fly({ winter: true }); out.white = trees(); out.winter = { snow: snow.value, field: mid(look(...meadow)), slope: mid(look(...slope)), runway: mid(look(...runway)), mountain: mid(look(...mountain)) };
    w.renderer.info.autoReset = false; w.renderer.info.reset(); look(...floor); out.tris = w.renderer.info.render.triangles / 1e6;
    await fly({ winter: true, scenarioId: 'storm' }); look(...floor); out.flakes = [w.rain.visible, w.rainMat.uniforms.uFlakes.value, w.precipitation.field.details[0]];
    await fly({ scenarioId: 'storm', morning: true }); look(...floor); out.rain = [w.rainMat.uniforms.uFlakes.value, w.precipitation.field.details[0], w.morning, s.game.morning];
    await fly({ morning: true }); const misty = look(...floor); out.morning = { floor: part(misty, 0.2, 0.8, 0.45, 0.6), thick: w.atmo.uniforms.mist.value.x, banks: w.alps.banks.shown, lamps: w.lights.material.uniforms.uDaylight.value, book: null }; w.atmo.uniforms.mist.value.x = 0; const clear = look(...floor), top = look(...mountain); out.veil = differ(misty, clear); w.atmo.uniforms.mist.value.x = 0.0019; out.summits = differ(look(...mountain), top);
    const { entryOf, flightTags } = await import('/js/logbook.js'); out.tags = flightTags({ at: 'alps', winter: true, morning: true }); out.entry = typeof entryOf;
    await fly({}); out.back = differ(before, look(...floor)); out.after = [snow.value, w.atmo.uniforms.mist.value.x, w.winter, w.morning]; return out;
  });
  const white = (q) => Math.min(...q) > 150 && Math.max(...q) - Math.min(...q) < 45, bright = (q) => (q[0] + q[1] + q[2]) / 3;
  check('in winter snow lies on the fields and the mountains, not on the runway; none in summer', r.summer.snow === 0 && r.winter.snow === 1 && !white(r.summer.field) && white(r.winter.field) && bright(r.winter.slope) > bright(r.summer.slope) + 30 && bright(r.winter.mountain) > bright(r.summer.mountain) + 25 && bright(r.winter.runway) < bright(r.winter.field) - 50, JSON.stringify([r.summer, r.winter]));
  check('the woods on the mountainsides are a warm green in summer, neither blue nor yellow, and in winter without a hue', r.green[3] > 300 && r.green[1] > r.green[0] + 4 && r.green[0] > r.green[2] && r.white[3] > 300 && Math.abs(r.white[0] - r.white[1]) < 9 && r.white[2] - r.white[0] < 30, `${r.green.slice(0, 3)}; ${r.white.slice(0, 3)}`);
  check('a storm in winter brings snow, falling slower than rain; a storm has no foggy morning', r.flakes[0] && r.flakes[1] === 1 && r.flakes[2] < 2.1 && r.rain[0] === 0 && r.rain[1] >= 6 && !r.rain[2] && !r.rain[3], JSON.stringify([r.flakes, r.rain]));
  check('in the morning mist lies on the valley\'s floor, not on the summits, with more banks on the slopes and the lamps turned up', r.morning.thick > 0 && r.veil > 0.15 && r.summits < 0.02 && r.morning.banks > r.summer.banks && r.summer.banks > 5 && r.morning.lamps < 0.5, `${(r.veil * 100).toFixed(0)} % of the picture, ${(r.summits * 100).toFixed(1)} % of the summits; ${r.summer.banks} and ${r.morning.banks} banks`);
  check('the logbook says so', r.tags.includes('winter') && r.tags.includes('morning fog'), r.tags.join(', '));
  check('and summer is as it was', r.back < 0.02 && r.after.every((v) => !v), `${(r.back * 100).toFixed(1)} % differs`);
  check('without an error, for no more work', errors.length === 0 && r.tris < 1.6, [`${r.tris.toFixed(2)} M triangles`, ...errors.slice(0, 2)].join('; '));
  // a device that proves too slow gives up its bodies of cloud, before a flight or in one: every flight still begins, and the banks hang there as sprites
  const slower = await page.evaluate(() => { const s = window.__sim, w = s.world, out = [w.alps.banks.solid]; w.reduceQuality(); out.push(w.quality, w.alps.banks.solid, w.alps.banks.shown); for (const o of [{}, { winter: true }, { morning: true }, { winter: true, scenarioId: 'storm' }, { night: true }]) { s.start({ scenarioId: 'clear', startId: 'short', seed: 5, runway: '27', ...o }); w.render(); out.push(w.alps.banks.shown); } return out; }).catch((e) => [String(e.message).slice(0, 200)]);
  check('graphics made simpler on the way: every flight begins, the banks stay', slower[0] === true && slower[1] === 'low' && slower[2] === false && slower[3] > 5 && slower[4] > 5 && slower[6] > slower[4] && slower[7] === 0 && errors.length === 0, slower.join(', '));
  const plain = await context.newPage(), wrong = []; plain.on('pageerror', (e) => wrong.push(e.message)); await plain.goto(url + '/?place=alps'); await plain.waitForFunction(() => window.__sim && document.getElementById('loading').classList.contains('hidden'), null, { timeout: scaledTimeout(120000) });
  const began = await plain.evaluate(() => { const s = window.__sim, out = [s.world.quality]; s.setDrawing(false); for (const o of [{}, { winter: true }, { morning: true }]) { s.start({ scenarioId: 'clear', startId: 'short', seed: 5, runway: '27', ...o }); out.push(s.game.state); } return out; }).catch((e) => [String(e.message).slice(0, 200)]);
  check('and with the graphics a phone chooses for itself', began.length === 4 && began.slice(1).every((q) => q === 'flying') && wrong.length === 0, [...began, ...wrong].join(', '));
  await context.close();
} finally { await browser.close(); server.close(); }
console.log(failed ? `${failed} failed` : 'Winter, fog and summer again'); process.exit(failed ? 1 : 0);
