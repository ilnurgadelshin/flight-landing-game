// The picture is not pale: measured through the pilot's window in the Alps, with a phone's simple graphics and with the
// better ones, by day, under a cloud deck and at night. (What made it pale: too much haze in clear air, a colour step that
// only the better graphics had, and a sky that filled every shadow.)
import { launchBrowser, scaledTimeout } from './browser.mjs';
import { startServer } from './server.mjs';
import { completeScenery } from './scene-ready.mjs';

const { server, url } = await startServer(process.cwd()), browser = await launchBrowser(); let failed = 0; const all = {};
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`  ${ok ? '✔' : '✘'} ${name}${more ? `  (${more})` : ''}`); };
try {
  await Promise.all(['low', 'high'].map(async (quality) => {
    const context = await browser.newContext({ viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }), page = await context.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
    await page.goto(url + `/?place=alps&quality=${quality}&drs=0`); await page.waitForFunction(() => window.__sim, null, { timeout: scaledTimeout(120000) }); await page.evaluate(() => window.__sim.setDrawing(false)); await completeScenery(page);
    all[quality] = await page.evaluate(async () => {
      const s = window.__sim, w = s.world, e = w.renderer.domElement, cv = document.createElement('canvas'); cv.width = 426; cv.height = 197; const g = cv.getContext('2d', { willReadFrequently: true }), out = {};
      const shot = (deck) => { w.drawCockpit = deck; w.render(); w.drawCockpit = true; g.drawImage(e, 0, 0, 426, 197); return g.getImageData(0, 0, 426, 197).data; };
      const measure = (d) => { const L = [], Q = []; for (let i = 71 * 426 * 4; i < 193 * 426 * 4; i += 4) { const a = d[i] / 255, b = d[i + 1] / 255, c = d[i + 2] / 255, m = Math.max(a, b, c); L.push(0.2126 * a + 0.7152 * b + 0.0722 * c); Q.push(m > 0.02 ? (m - Math.min(a, b, c)) / m : 0); } L.sort((x, y) => x - y); return { dark: L[Math.floor(L.length * 0.02)], middle: L[L.length >> 1], light: L[Math.floor(L.length * 0.98)], colour: Q.reduce((x, y) => x + y, 0) / Q.length }; };
      for (const [name, at, o] of [['city', [4300, 160, 0, 270], {}], ['valley', [30500, 1070, -6600, 239], {}], ['deck', [4300, 160, 0, 270], { scenarioId: 'crosswind' }], ['night', [4300, 160, 0, 270], { night: true }]]) {
        s.start({ scenarioId: 'clear', startId: 'short', seed: 5, runway: '27', traffic: false, ...o }); s.setTimeScale(0); s.view.setMode('cockpit'); s.game.sim.aircraft.place({ x: at[0], y: at[1], z: at[2], headingDeg: at[3], iasKts: 145, flapIndex: 4, gearDown: true, gammaDeg: -3 }); for (let i = 0; i < 40; i++) s.view.update(0.1); out[name] = measure(shot(false)); out[name].sky = w.scene.environmentIntensity;
        if (name === 'city') { // the colour step is the world's alone: the flight deck has the same pixels without it
          const grade = w.atmo.uniforms.worldGrade.value, keep = grade.clone(), a = shot(true).slice(); grade.set(0, 1); const b = shot(true).slice(); out.plain = measure(shot(false)); grade.copy(keep); let deck = 0, outside = 0; for (let y = 0; y < 197; y++) for (let x = 0; x < 426; x++) { const i = (y * 426 + x) * 4, d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); if (y > 140 && x > 130) { if (d > 2) deck++; } else if (d > 4) outside++; } out.step = { deck, outside }; } }
      return out; });
    all[quality].errors = errors; await context.close();
  }));
  const { low, high } = all, f = (q) => [q.dark, q.middle, q.light, q.colour].map((v) => v.toFixed(2)).join(' ');
  check('no errors', !low.errors.length && !high.errors.length, [...low.errors, ...high.errors].slice(0, 2).join('; '));
  for (const [who, r] of [['a phone', low], ['the better graphics', high]]) {
    check(`${who}: the city and the valley have dark shadows, light walls and their colours`, r.city.dark < 0.10 && r.city.light > 0.75 && r.city.colour > 0.28 && r.valley.dark < 0.20 && r.valley.colour > 0.24, `darkest, middle, lightest, colour: ${f(r.city)}; ${f(r.valley)}`);
    check(`${who}: under a cloud deck and at night it is not darker for it`, r.deck.middle > 0.33 && r.deck.sky > 1 && r.night.middle > 0.035, `${f(r.deck)}; ${f(r.night)}`);
    check(`${who}: the colour step is the world's, not the flight deck's`, r.step.deck < 20 && r.step.outside > 4000 && r.city.colour > r.plain.colour + 0.03, `${r.step.deck} pixels of the flight deck, ${r.step.outside} outside`);
  }
  check('a phone shows the same colours as the better graphics', ['city', 'valley', 'deck'].every((n) => Math.abs(low[n].colour - high[n].colour) < 0.04 && Math.abs(low[n].middle - high[n].middle) < 0.05), ['city', 'valley', 'deck'].map((n) => `${low[n].colour.toFixed(2)}/${high[n].colour.toFixed(2)}`).join(', '));
  // Westhaven's open land towards the sun: a mile off it is the same green as before the wheels, not a pale beige (its fields, woods and houses taken away)
  const land = {}; await Promise.all(['low', 'high'].map(async (quality) => {
    const context = await browser.newContext({ viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }), page = await context.newPage(); await page.goto(url + `/?place=westhaven&quality=${quality}&drs=0`); await page.waitForFunction(() => window.__sim, null, { timeout: scaledTimeout(120000) }); await page.evaluate(() => window.__sim.setDrawing(false)); await completeScenery(page);
    land[quality] = await page.evaluate(async () => {
      const T = await import('/vendor/three.module.js'), s = window.__sim, w = s.world, cv = document.createElement('canvas'); cv.width = 426; cv.height = 197; const g = cv.getContext('2d', { willReadFrequently: true }), cam = new T.PerspectiveCamera(50, 852 / 393, 0.5, 60000), out = {};
      for (const tod of ['day']) {
        s.start({ scenarioId: 'clear', startId: 'short', seed: 5, traffic: false }); s.setTimeScale(0); w.drawCockpit = false; w.opening = true; cam.position.set(5400, 225, 0); cam.lookAt(4500, 40, -500); cam.updateMatrixWorld(); w.camera = cam; if (w.composer) w.composer.passes[0].camera = cam; w.update(0.02, s.game.sim.state, cam.position);
        const hide = [w.fields?.group, w.woodland, w.hillWoods?.group, w.leafyTrees?.group, w.country?.town.group, w.country?.floor, w.approachBuildings?.group].filter(Boolean), was = hide.map((o) => o.visible); hide.forEach((o) => { o.visible = false; }); w.render(); hide.forEach((o, i) => { o.visible = was[i]; }); g.drawImage(w.renderer.domElement, 0, 0, 426, 197);
        const mean = (x, y, a, b) => { const d = g.getImageData(x, y, a, b).data, t = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) t[k] += d[i + k] / (d.length / 4); return t.map(Math.round); }; out[tod] = { near: mean(60, 118, 50, 14), far: mean(370, 78, 45, 14) };
      } return out; }); await context.close();
  }));
  for (const [who, r] of [['a phone', land.low], ['the better graphics', land.high]]) { const l = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], { near, far } = r.day; check(`${who}: the land a mile off is as green as the land near by, towards the sun too`, l(far) < l(near) * 1.25 && far[1] > far[0] * 0.88 && far[2] < far[1] * 0.62, `near ${near}, far ${far}`); }
} finally { await browser.close(); server.close(); }
console.log(failed ? `${failed} failed` : 'Not pale'); process.exit(failed ? 1 : 0);
