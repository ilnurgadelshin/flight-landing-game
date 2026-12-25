// The last step in a phone's own pixels (js/world/sharp-screen.js): the canvas has the screen's resolution while the 3D picture
// keeps its own; the picture fills it in every view; the flight deck's lettering is sharp, behind what stands before it, and
// not printed twice; and all of it goes away with ?sharp=0, or when the phone cannot keep up.
//   node test/sharp-screen.mjs
import { launchBrowser, scaledTimeout } from './browser.mjs';
import { startServer } from './server.mjs';
import { completeScenery } from './scene-ready.mjs';
import fs from 'node:fs/promises';

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) passed++; else failed++; console.log(`  ${cond ? '✔' : '✘'} ${name}${detail ? '  (' + detail + ')' : ''}`); };
const { server, url } = await startServer(process.cwd()), browser = await launchBrowser(); await fs.mkdir('test/output', { recursive: true });

async function phone(query) {
  const context = await browser.newContext({ viewport: { width: 640, height: 296 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 }), page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  await page.goto(`${url}/?place=westhaven&quality=high&drs=0${query}`); await page.waitForFunction(() => window.__sim, null, { timeout: scaledTimeout(120000) });
  await page.evaluate(() => window.__sim.setDrawing(false)); await completeScenery(page);
  await page.evaluate(() => {
    const s = window.__sim, w = s.world, r = w.renderer; s.start({ scenarioId: 'clear', startId: 'short', seed: 5, runway: '27', traffic: false }); s.setTimeScale(0);
    // a picture of the whole canvas, as numbers: 0..255 grey, by a quarter of its size, or a part of it as it is
    window.look = (mode, part = null, stretch = 1) => {
      s.view.setMode(mode); for (let i = 0; i < 6; i++) s.view.update(0.05); s.view.draw(); const c = r.domElement, k = document.createElement('canvas'), [x, y, a, b] = part ? [part[0] * c.width, part[1] * c.height, part[2] * c.width, part[3] * c.height].map(Math.round) : [0, 0, c.width, c.height];
      k.width = part ? a * stretch : 320; k.height = part ? b * stretch : 148; const g = k.getContext('2d', { willReadFrequently: true }); g.drawImage(c, x, y, a, b, 0, 0, k.width, k.height); const d = g.getImageData(0, 0, k.width, k.height).data, out = new Float32Array(k.width * k.height); for (let i = 0; i < out.length; i++) out[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11; return { w: k.width, h: k.height, d: out };
    };
    // how steep the steps are between one pixel and the next, where they are steepest
    window.crisp = ({ w, h, d }) => { const s = []; for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) s.push(Math.abs(d[y * w + x] - d[y * w + x - 1])); s.sort((a, b) => b - a); const n = Math.floor(s.length * 0.02); return s.slice(0, n).reduce((a, b) => a + b, 0) / n; };
  });
  return { page, errors };
}
const PANEL = [0.53, 0.55, 0.42, 0.16];                    // the autopilot's panel in the pilot's view
try {
  const on = await phone(''), off = await phone('&sharp=0');
  const size = (q) => q.page.evaluate(() => { const c = window.__sim.world.renderer.domElement, w = window.__sim.world; return { canvas: [c.width, c.height], ratio: w.pixelRatio, on: !!w.sharp?.on, text: w.sharp?.text.length || 0 }; });
  const a = await size(on), b = await size(off);
  check('the canvas has the screen\'s pixels, the 3D picture its own', a.canvas.join() === '1920,888' && a.ratio === 1.5 && a.on, JSON.stringify(a));
  check('with ?sharp=0 it is as it was', b.canvas.join() === '960,444' && !b.on, JSON.stringify(b.canvas));

  // the same picture, whole, in every view (a corner left over would be far off)
  for (const mode of ['cockpit', 'hud']) {
    const [p, q] = await Promise.all([on, off].map((x) => x.page.evaluate((m) => [...look(m).d], mode))), d = p.reduce((s, v, i) => s + Math.abs(v - q[i]), 0) / p.length;
    check(`the whole picture in the ${mode === 'hud' ? 'head-up' : 'flight deck'} view`, d < 3, `differs by ${d.toFixed(2)} of 255`);
  }
  const [c1, c2] = await Promise.all([on, off].map((x, i) => x.page.evaluate(([part, stretch]) => crisp(look('cockpit', part, stretch)), [PANEL, i + 1])));      // (without it: stretched over the screen, as the browser does)
  check('the autopilot panel\'s lettering is sharp', c1 > c2 * 1.35, `steps of ${c1.toFixed(0)} from one screen pixel to the next, ${c2.toFixed(0)} when stretched`);
  const text = await on.page.evaluate(() => { const w = window.__sim.world, s = w.sharp; look('cockpit'); return { n: s.text.length, draws: s.draws, twice: s.text.filter((o) => [].concat(o.material)[0].transparent && (o.layers.mask & 1)).length, displays: s.text.filter((o) => o.material.map?.isCanvasTexture).length, layers: w.camera.layers.mask, override: !!w.cockpitScene.overrideMaterial }; });
  check('lettering, number windows and displays are drawn there, see-through ones only there', text.n > 20 && text.displays > 8 && text.twice === 0 && text.draws < 90, JSON.stringify(text));
  check('nothing is left changed for the next frame', text.layers === 1 && !text.override);

  // what stands before a label hides it: a plate held before the panel
  const hidden = await on.page.evaluate(async (part) => {
    const T = await import('/vendor/three.module.js'), w = window.__sim.world, cam = w.camera, plate = new T.Mesh(new T.PlaneGeometry(3, 3), new T.MeshBasicMaterial({ color: 0x808080, side: T.DoubleSide, toneMapped: false })); look('cockpit', part);
    const at = new T.Vector3(0, 0, -0.35).applyMatrix4(cam.matrixWorld); plate.position.copy(at); plate.quaternion.setFromRotationMatrix(cam.matrixWorld); w.cockpitScene.add(plate); plate.updateMatrixWorld(true); w.sharp.sort(); w.render();
    const c = w.renderer.domElement, k = document.createElement('canvas'); k.width = 200; k.height = 60; const g = k.getContext('2d'); g.drawImage(c, part[0] * c.width, part[1] * c.height, part[2] * c.width, part[3] * c.height, 0, 0, 200, 60); const d = g.getImageData(0, 0, 200, 60).data; let lo = 255, hi = 0; for (let i = 0; i < d.length; i += 4) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); }
    w.cockpitScene.remove(plate); w.sharp.sort(); w.render(); return [lo, hi];
  }, PANEL);
  check('and hidden by what stands before it', hidden[1] - hidden[0] < 6, hidden.join('..'));

  await on.page.screenshot({ path: 'test/output/sharp-screen.png' });
  // a phone that cannot keep up: first this goes, then the good graphics
  const back = await on.page.evaluate(() => { const s = window.__sim, w = s.world, c = w.renderer.domElement, out = []; s.scaler.reduceEffects(); look('cockpit'); out.push([c.width, w.quality, !!w.sharp?.on, w.sharp?.text.filter((o) => !(o.layers.mask & 1)).length]); s.scaler.reduceEffects(); look('cockpit'); out.push([c.width, w.quality, !!w.sharp]); return out; });
  check('when a phone cannot keep up it goes first, then the good graphics', JSON.stringify(back) === JSON.stringify([[960, 'high', false, 0], [960, 'low', false]]), JSON.stringify(back));
  check('no errors', !on.errors.length && !off.errors.length, [...on.errors, ...off.errors].slice(0, 2).join(' | '));
} finally { await browser.close(); server.close(); }
console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
