// The runway as a pilot finds it: from 3 and 1.3 miles on the approach the asphalt of the runway and the taxiway shows,
// not grass drawn over it, and by day its lamps leave it dark. At night they shine. On a phone (plain depth) and a computer.
//   node test/runway-in-sight.mjs
import assert from 'node:assert/strict';
import { launchBrowser, scaledTimeout } from './browser.mjs';
import { startServer } from './server.mjs';
import { completeScenery } from './scene-ready.mjs';

const { server, url } = await startServer(process.env.REVIEW_ROOT || process.cwd()), browser = await launchBrowser(); let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log(`  ${ok ? '✔' : '✘'} ${name}  (${detail})`); };
try {
  await Promise.all([true, false].map(async (phone) => {
    const context = await browser.newContext({ viewport: { width: 926, height: 318 }, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1 }), page = await context.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); await page.goto(url + '/?quality=high&drs=0'); await page.waitForFunction(() => window.__sim, null, { timeout: scaledTimeout(120000) });
    await page.evaluate(() => window.__sim.setDrawing(false)); await completeScenery(page);
    for (const [where, x, z] of [['3 miles', 6600, 0], ['1.3 miles, beside the centreline', 3700, 130]]) {
      const r = await page.evaluate(async ([x, z]) => {
        const T = await import('/vendor/three.module.js'), s = window.__sim, w = s.world, out = { plain: w.plainDepth }, canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true });
        const look = (night, lamps) => {
          s.start({ scenarioId: 'clear', startId: 'short', runway: '27', seed: 5, night, traffic: false }); s.setTimeScale(0); s.view.setMode('hud');
          s.game.sim.aircraft.place({ x, y: 15 + (x - 1500) * Math.tan(Math.PI / 60), z, headingDeg: 270, iasKts: 143, flapIndex: 4, gearDown: true, gammaDeg: -3 }); w.setPixelRatio(1.27); for (let i = 0; i < 12; i++) s.view.update(0.05);
          w.lights.points.visible = lamps; w.render(); const c = w.renderer.domElement; canvas.width = c.width; canvas.height = c.height; g.drawImage(c, 0, 0); w.lights.points.visible = true;
          const sample = (points) => points.map(([px, pz]) => { const p = new T.Vector3(px, 0.03, pz).project(w.camera), d = g.getImageData(Math.round((p.x + 1) / 2 * c.width), Math.round((1 - p.y) / 2 * c.height), 1, 1).data; return [d[0], d[1], d[2]]; }), along = (from, to, zs) => { const list = []; for (let k = from; k >= to; k -= 60) for (const v of zs) list.push([k, v]); return list; };
          return { runway: sample(along(1420, 0, [-6, 6])), taxiway: sample(along(1420, 200, [135])), grass: sample(along(1420, 200, [55, 80])) };
        };
        const green = (list) => list.map(([r, gg, b]) => gg - (r + b) / 2), mid = (list) => [...list].sort((a, b) => a - b)[list.length >> 1], light = (list) => mid(list.map((p) => (p[0] + p[1] + p[2]) / 3));       // (the middle value: the approach lights reach over the runway's first pixels)
        const bare = look(false, false), day = look(false, true), dark = look(true, false), night = look(true, true), limit = mid(green(bare.grass)) / 2;
        const paved = (list) => green(list).filter((v) => v < limit).length / list.length;
        out.grass = mid(green(bare.grass)); out.runway = paved(bare.runway); out.taxiway = paved(bare.taxiway); out.day = light(day.runway) - light(bare.runway); out.dayTaxi = light(day.taxiway) - light(bare.taxiway); out.night = light(night.runway) - light(dark.runway); return out;
      }, [x, z]);
      const on = `${phone ? 'phone' : 'computer'}, ${where}`; assert.equal(r.plain, phone, 'The phone draws with a plain depth buffer');
      check(`${on}: the runway and the taxiway are asphalt`, r.grass > 12 && r.runway > 0.9 && r.taxiway > 0.85, `${(r.runway * 100).toFixed(0)} % and ${(r.taxiway * 100).toFixed(0)} % of the places; grass is greener by ${r.grass.toFixed(0)}`);
      check(`${on}: by day the lamps leave it dark, at night they shine`, r.day < 45 && Math.abs(r.dayTaxi) < 10 && r.night > 60, `brighter by ${r.day.toFixed(0)}, taxiway ${r.dayTaxi.toFixed(0)}; at night ${r.night.toFixed(0)}`);
    }
    assert.deepEqual(errors, []); await context.close();
  }));
} finally { await browser.close(); server.close(); }
console.log(failed ? `${failed} failed` : 'The runway is in sight'); process.exit(failed ? 1 : 0);
