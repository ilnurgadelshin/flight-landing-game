// Westhaven's houses in a browser: their surfaces and the light by where they stand (js/world/house-light.js), on a phone
// and with the better graphics; the ground drawn last without a change in the picture; no material with too many textures.
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './browser.mjs';
import { startServer } from './server.mjs';
import { completeScenery } from './scene-ready.mjs';

let failed = 0; const check = (name, ok, info = '') => { console.log(`  ${ok ? '✔' : '✘'} ${name}  (${info})`); if (!ok) failed++; };
const { server, url } = await startServer(fileURLToPath(new URL('..', import.meta.url))), browser = await launchBrowser();
try {
  for (const [who, quality, phone] of [['a phone', 'low', true], ['a computer', 'high', false]]) {
    const context = await browser.newContext({ viewport: { width: 640, height: 300 }, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1 }), page = await context.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
    await page.goto(`${url}/?place=westhaven&quality=${quality}&drs=0`); await page.waitForFunction(() => window.__sim, null, { timeout: 90000 }); await page.evaluate(() => window.__sim.setDrawing(false)); await completeScenery(page);
    const r = await page.evaluate(async () => {
      // (read from the graphics memory itself: by way of a 2D canvas the trees' half-clear rims come out bright)
      const T = await import('/vendor/three.module.js'), { sceneryGroundHeight } = await import('/js/world/scenery-ground.js'), { surface } = await import('/js/alps/surfaces.js'), s = window.__sim, w = s.world, L = w.houseLight.light; s.start({ scenarioId: 'clear', startId: 'short', seed: 5, runway: '27', traffic: false }); s.setTimeScale(0); w.drawCockpit = false; w.opening = true;
      const gl = w.renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, grab = () => { w.render(); const d = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, d); return d; }, differ = (a, b, least) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > least) n++; return n / (a.length / 4); };
      const look = (x, z, a, r, h) => { const y = sceneryGroundHeight(x, z, w.groundLowDetail), cam = new T.PerspectiveCamera(42, 640 / 300, 0.5, 60000), pass = w.composer?.passes[0]; cam.position.set(x + Math.cos(a) * r, y + h, z + Math.sin(a) * r); cam.lookAt(x, y + 2, z); cam.updateMatrixWorld(); w.camera = cam; if (pass) pass.camera = cam; w.update(0.02, s.game.sim.state, cam.position); };
      const out = { on: [surface.uSurfOn.value, L.uLayOn.value, L.uShades.value * 2], errors: w.assetErrors }; let scans = 0; for (const q of [[4654, 23, 0.6, 42, 15], [3601, -46, 0.4, 46, 17]]) { look(...q); const all = grab(); surface.uSurfOn.value = 0; scans = Math.max(scans, differ(all, grab(), 4)); surface.uSurfOn.value = 1; } out.scans = scans;
      look(2542, 732, 0.63, 37, 26); { const all = grab(); L.uLayOn.value = 0; out.shade = differ(all, grab(), 3); L.uLayOn.value = 1; }       // (a barn under trees)
      { const cam = new T.PerspectiveCamera(34, 640 / 300, 0.5, 60000), pass = w.composer?.passes[0]; cam.position.set(2750, 81, 0); cam.lookAt(500, 150, 2400); cam.updateMatrixWorld(); w.camera = cam; if (pass) pass.camera = cam; w.update(0.02, s.game.sim.state, cam.position); const all = grab(); w.hillWoods.group.visible = false; out.hills = [w.hillWoods.count, differ(all, grab(), 6), w.groundUniforms.uWeave.value]; w.hillWoods.group.visible = true; look(2542, 732, 0.63, 37, 26); }
      { const last = grab(), kids = w.ground.children; kids.forEach((m) => { m.renderOrder = 0; }); out.order = differ(last, grab(), 2); kids.forEach((m) => { m.renderOrder = 9; }); }
      const kinds = new Set([gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_CUBE_SHADOW, gl.SAMPLER_3D]); out.reads = w.renderer.info.programs.reduce((m, q) => { let k = 0; for (let i = 0, n = gl.getProgramParameter(q.program, gl.ACTIVE_UNIFORMS); i < n; i++) { const u = gl.getActiveUniform(q.program, i); if (kinds.has(u.type)) k += u.size; } return Math.max(m, k); }, 0);
      s.start({ scenarioId: 'clear', startId: 'short', seed: 5, night: true }); out.night = L.uShades.value; return out;
    });
    check(`${who}: the houses have their surfaces and their light, nothing failed to load`, r.on.every((v) => v === 1) && !r.errors.length && !errors.length, [...r.errors, ...errors].join('; ').slice(0, 400));
    check(`${who}: boards, tiles and rain on their walls and roofs`, r.scans > 0.02, `${(r.scans * 100).toFixed(1)} % of the picture`);
    check(`${who}: darker where trees stand between them and the sun; no sun's shadow at night`, r.shade > 0.01 && r.night === 0, `${(r.shade * 100).toFixed(1)} %`);
    check(`${who}: the ridges are forest`, r.hills[0] > 300000 && r.hills[1] > 0.01 && r.hills[2] === 1, `${r.hills[0]} trees, ${(r.hills[1] * 100).toFixed(1)} % of the picture`);
    check(`${who}: the ground drawn last makes the same picture`, r.order < 0.002, `${(r.order * 100).toFixed(2)} % changed`);
    check(`${who}: no material reads more than sixteen textures`, r.reads > 6 && r.reads <= 16, `${r.reads} at the most`);
    await context.close();
  }
} finally { await browser.close(); server.close(); }
process.exit(failed ? 1 : 0);
