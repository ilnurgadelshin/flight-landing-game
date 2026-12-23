// The Alps in a browser, on a phone and a computer: it loads without errors and within the start-up budget,
// offers what can be flown there, and what a pilot sees is the valley: houses, trees, the river, its lamps at night.
//   node test/alps.mjs
import assert from 'node:assert/strict';
import { launchBrowser, scaledTimeout } from './browser.mjs';
import { startServer } from './server.mjs';
import { completeScenery } from './scene-ready.mjs';

const { server, url } = await startServer(process.cwd()), browser = await launchBrowser(); let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`  ${ok ? '✔' : '✘'} ${name}${detail ? `  (${detail})` : ''}`); };
try {
  for (const phone of [true, false]) {
    const who = phone ? 'phone' : 'computer', context = await browser.newContext({ viewport: { width: 852, height: 393 }, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1 }), page = await context.newPage(), errors = [], files = []; let ready = false;
    page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); }); page.on('response', (r) => { const f = [r.url(), ready, 0]; files.push(f); r.body().then((b) => { f[2] = b.length; }, () => {}); });
    await page.goto(url + '/?place=alps&quality=high&drs=0'); await page.waitForFunction(() => window.__sim, null, { timeout: scaledTimeout(120000) }); await page.waitForTimeout(300); ready = true; await page.evaluate(() => window.__sim.setDrawing(false)); await completeScenery(page);
    const r = await page.evaluate(async () => {
      const T = await import('/vendor/three.module.js'), s = window.__sim, w = s.world, ui = s.ui, seen = (e) => !!e && !e.closest('.hidden'), out = { assetErrors: w.assetErrors, houses: w.alps.city.count, trees: w.alps.forest.count, lamps: w.nightLights.lamps, cars: w.cars.cars.length };
      ui.selection.start = 'standard'; out.arrival = ui.runway; ui.selection.start = 'runway'; ui.refreshMenu(); out.departure = ui.runway; out.fails = seen(document.getElementById('opt-failure')); out.after = document.getElementById('opt-flight').options.length; ui.selection.after = 'whole'; ui.refreshMenu(); out.whole = ui.runway; out.wholeFails = seen(document.getElementById('opt-failure')); ui.selection.after = 'takeoff'; ui.selection.start = 'standard'; ui.refreshMenu(); out.sub = document.querySelector('#menu .sub').textContent;
      out.full = seen(document.querySelector('#start-row [data-start="full"]')); out.choice = seen(document.getElementById('opt-runway'));
      const c = document.createElement('canvas'); c.width = 213; c.height = 98; const g = c.getContext('2d', { willReadFrequently: true }), grab = () => { w.render(); g.drawImage(w.renderer.domElement, 0, 0, 213, 98); return Array.from(g.getImageData(0, 0, 213, 98).data); }, differ = (a, b) => a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 14 ? 1 : 0), 0) / a.length;
      const place = async (night) => { s.start({ scenarioId: 'clear', startId: 'short', seed: 5, runway: '27', night, traffic: false }); s.setTimeScale(0); s.view.setMode('hud'); s.game.sim.aircraft.place({ x: 5200, y: 209, z: 0, headingDeg: 270, iasKts: 145, flapIndex: 4, gearDown: true, gammaDeg: -3 }); for (let i = 0; i < 12; i++) s.view.update(0.05); await new Promise((q) => setTimeout(q, 100)); s.view.update(0.01); };
      await place(false); const all = grab(), without = (o) => { o.visible = false; const p = grab(); o.visible = true; return differ(all, p); }; out.city = without(w.alps.city.group); out.woods = without(w.alps.forest.group);
      { const c = w.alps.city, g = w.groundUniforms; out.parts = c.trims.count; out.partsShown = c.trims.parts.filter((p) => p.mesh.visible).length; out.partsAll = c.trims.parts.length; out.trims = without(c.trims.group); g.uShades.value = 0; const bare = grab(); g.uShades.value = 1; out.shade = differ(all, bare); }
      w.renderer.info.autoReset = false; w.renderer.info.reset(); w.render(); out.draws = w.renderer.info.render.calls; out.tris = w.renderer.info.render.triangles / 1e6;
      // the Inn beside the approach: what changes when the water is taken away, and that it is blue
      const eye = new T.PerspectiveCamera(30, 852 / 393, 0.5, 60000), pass = w.composer?.passes[0], keep = w.camera; eye.position.set(2900, 330, 900); eye.lookAt(2380, 0, 180); eye.updateMatrixWorld(); w.camera = eye; if (pass) pass.camera = eye; w.update(0.01, s.game.sim.state, eye.position); const river = grab(), cover = w.groundUniforms.uCover, map = cover.value, dry = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dry.needsUpdate = true; cover.value = dry; const bed = grab(); cover.value = map; w.camera = keep; if (pass) pass.camera = keep; let wet = 0, blue = 0; for (let i = 0; i < river.length; i += 4) if (Math.abs(river[i] - bed[i]) + Math.abs(river[i + 1] - bed[i + 1]) + Math.abs(river[i + 2] - bed[i + 2]) > 24) { wet++; if (river[i + 2] >= river[i]) blue++; } out.river = wet / (river.length / 4); out.blue = blue / Math.max(1, wet);
      // down the valley, where the long approach begins: its own photograph, not the region's blur
      s.start({ scenarioId: 'clear', startId: 'full', seed: 5, runway: '27', traffic: false }); s.setTimeScale(0); for (let i = 0; i < 12; i++) w.update(0.02, s.game.sim.state, w.camera.position); const st = s.game.sim.state; out.begin = [Math.round(st.x), Math.round(st.z), Math.round(st.alt / 0.3048), s.game.ctx.circuit && s.game.ctx.circuit.leg]; const with5 = grab(), P = w.groundUniforms.uPhoto.value; w.groundUniforms.uPhoto.value = P.map((t, i) => (i === 3 ? P[4] : t)); out.far = differ(with5, grab()); w.groundUniforms.uPhoto.value = P;
      await place(true); const lit = grab(); w.nightLights.points.visible = false; const dark = grab(); out.night = differ(lit, dark); return out;
    });
    const start = files.filter(([, late]) => !late).reduce((n, [, , b]) => n + b, 0) / 1e6, strangers = files.filter(([u]) => !u.startsWith(url) && !/^(data|blob):/.test(u)), westhaven = files.filter(([u]) => /scenery\/(elevation|region|approach|airport|final-approach|valley|farm|detail)/.test(u));
    check(`${who}: loads without an error`, errors.length === 0 && r.assetErrors.length === 0, [...errors, ...r.assetErrors].slice(0, 3).join('; '));
    check(`${who}: the start-up stays within its budget; no map service is asked, nothing of Westhaven's land is loaded`, start < (phone ? 9 : 15) && strangers.length === 0 && westhaven.length === 0, `${start.toFixed(1)} MB; ${westhaven.map(([u]) => u.split('/').pop()).join(' ')}`);
    check(`${who}: houses, trees, lamps, cars`, r.houses > (phone ? 30000 : 44000) && r.trees >= (phone ? 13000 : 46000) && r.lamps > 9000 && r.cars > 50, `${r.houses}, ${r.trees}, ${r.lamps}, ${r.cars}`);
    check(`${who}: one lands from the east and leaves to the east, or, to come back, to the west (then no engine fails)`, r.arrival === '27' && r.departure === '09' && r.fails && r.whole === '27' && !r.wholeFails && r.after === 3 && r.full && !r.choice && /Innsbruck/.test(r.sub), JSON.stringify([r.arrival, r.departure, r.whole, r.after]));
    check(`${who}: on final the city and the woods are in the picture, the Inn is water, the streets are lit at night`, r.city > 0.05 && r.woods > 0.01 && r.river > 0.02 && r.blue > 0.8 && r.night > 0.01, `city ${(r.city * 100).toFixed(0)} %, woods ${(r.woods * 100).toFixed(0)} %, river ${(r.river * 100).toFixed(0)} % of it (${(r.blue * 100).toFixed(0)} % blue), lamps ${(r.night * 100).toFixed(1)} %`);
    check(`${who}: beside the approach the houses have their small parts, near the eye only, and throw shadows on the ground`, r.parts > 20000 && r.partsShown > 3 && r.partsShown < r.partsAll * 0.7 && r.trims > 0.002 && r.shade > 0.02, `${r.parts} parts, ${r.partsShown} of ${r.partsAll} squares; ${(r.trims * 100).toFixed(1)} % and ${(r.shade * 100).toFixed(1)} % of the picture`);
    check(`${who}: the long approach begins in the valley to the north-east, over its own photograph`, r.begin[0] > 38000 && r.begin[1] < -9000 && r.begin[2] > 5500 && r.begin[3] === 'arrival' && r.far > 0.05, `${r.begin}; ${(r.far * 100).toFixed(0)} % of the picture`);
    check(`${who}: a frame's work`, r.draws < 420 && r.tris < (phone ? 1.6 : 3.2), `${r.draws} draws, ${r.tris.toFixed(2)} M triangles without the flight deck`);
    await context.close();
  }
} finally { await browser.close(); server.close(); }
console.log(failed ? `${failed} failed` : 'The valley is there'); process.exit(failed ? 1 : 0);
