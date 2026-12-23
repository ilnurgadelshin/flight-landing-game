// What a pixel computes, counted in the shaders themselves: noise patterns and texture reads for the land, volume
// reads for the clouds. Frame times in software drawing vary by a tenth from run to run; these numbers do not.
//   node test/pixel-cost.mjs            the limits below
import assert from 'node:assert/strict';
import { launchBrowser, scaledTimeout } from './browser.mjs';
import { startServer } from './server.mjs';
import { completeScenery } from './scene-ready.mjs';

// eye x, height, z (m), heading, runway: the most a pixel of land may take in noises and texture reads, a pixel of a cloud's box in reads
const VIEWS = {
  'short final 09': [-2650, 104, 0, 90, '09', 1.0, 3.6, 22],
  'over the runway': [-1420, 8, 0, 90, '09', 3.6, 10.6, 20],
  '3 miles out 27': [7000, 310, 0, 270, '27', 1.6, 2.7, 19],
  '6 miles out 09': [-12500, 600, 0, 90, '09', 5.4, 1.6, 17],
  'circuit, 3000 ft': [0, 900, -3500, 90, '27', 3.2, 1.7, 18],
};
const { server, url } = await startServer(process.env.REVIEW_ROOT || process.cwd()), browser = await launchBrowser(); let failed = 0;
try {
  const context = await browser.newContext({ viewport: { width: 640, height: 300 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }), page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 500)); });
  await page.addInitScript(() => {                          // once __count is on, the two shaders write their counts instead of a colour
    const P = WebGL2RenderingContext.prototype, original = P.shaderSource; window.__counted = { land: 0, cloud: 0 };
    P.shaderSource = function (shader, src) {
      const end = (s, out) => { const i = s.lastIndexOf('}'); return s.slice(0, i) + out + '\n}'; };
      if (window.__count && src.includes('pc_fragColor')) {
        if (src.includes('uGroundSurface') && src.includes('float airportPatch(')) {
          src = src.replace(/float airportPatch\(vec2 p\)\s*\{/, '$& cN+=1.;').replace(/\btextureGrad\(/g, 'counted(');
          const line = src.lastIndexOf('\nprecision '), at = src.indexOf('\n', line + 1), read = (type, uv) => `vec4 counted(highp ${type} s,${uv} u,vec2 x,vec2 y){cT+=1.;return textureGrad(s,u,x,y);}`;
          src = end(src.slice(0, at) + `\nfloat cN=0.,cT=0.; ${read('sampler2D', 'vec2')} ${read('sampler2DArray', 'vec3')}\n` + src.slice(at), 'pc_fragColor=vec4(cN,cT,1000.,1.);'); window.__counted.land++;
        } else if (src.includes('uDensity')) {               // (rays that find nothing are thrown away at the end, but they cost: count them too)
          src = src.replace('float density(vec3 p) {', 'float cD=0.;\nfloat density(vec3 p) { cD+=1.;').replace('float away =', 'cD+=1.; float away =').replace('if (alpha < 0.01) discard;', '').replace('light/alpha', 'light/max(alpha,.01)');
          src = end(src, 'pc_fragColor=vec4(cD,1.,2000.,1.);'); window.__counted.cloud++;
        }
      }
      return original.call(this, shader, src);
    };
  });
  await page.goto(url + '/?drs=0&quality=high'); await page.waitForFunction(() => window.__sim, null, { timeout: scaledTimeout(120000) });
  await page.evaluate(() => window.__sim.setDrawing(false)); await completeScenery(page);
  const out = await page.evaluate(async (views) => {
    const T = await import('/vendor/three.module.js'), s = window.__sim, w = s.world, R = w.renderer, W = 640, H = 300, rt = new T.WebGLRenderTarget(W, H, { type: T.FloatType }), px = new Float32Array(W * H * 4), rows = {};
    window.__count = true; const materials = new Set(); w.scene.traverse((o) => { for (const m of [].concat(o.material || [])) materials.add(m); });
    for (const m of materials) { const key = m.customProgramCacheKey.call(m); m.customProgramCacheKey = () => key + '|count'; m.needsUpdate = true; }
    for (const [name, [x, y, z, headingDeg, runway]] of Object.entries(views)) {
      s.start({ scenarioId: 'clear', startId: 'short', runway, seed: 5, atc: false, traffic: false }); s.setTimeScale(0); s.view.setMode('hud');
      s.game.sim.aircraft.place({ x, y, z, headingDeg, iasKts: 145, flapIndex: 4, gearDown: true, gammaDeg: -3 }); for (let i = 0; i < 12; i++) s.view.update(0.1);
      await w.groundDetail.settle(w.camera.getWorldPosition(new T.Vector3())); s.view.update(0.05);
      const all = []; w.scene.traverse((o) => { if (o.material) all.push([o, o.visible]); });
      const draw = (shown) => {
        for (const [o, v] of all) o.visible = v && shown(o); const background = w.scene.background, shadows = R.shadowMap.autoUpdate; w.scene.background = null; R.shadowMap.autoUpdate = false;
        R.setRenderTarget(rt); R.setClearColor(0, 0); R.clear(); R.render(w.scene, w.camera); R.readRenderTargetPixels(rt, 0, 0, W, H, px); R.setRenderTarget(null);
        w.scene.background = background; R.shadowMap.autoUpdate = shadows; for (const [o, v] of all) o.visible = v;
      };
      draw((o) => ![].concat(o.material).some((m) => m.transparent)); const r = { land: 0, noises: 0, reads: 0, cloud: 0, steps: 0 };
      for (let i = 0; i < px.length; i += 4) if (px[i + 2] === 1000) { r.land++; r.noises += px[i]; r.reads += px[i + 1]; }
      const clouds = all.map(([o]) => o).filter((o) => o.material.uniforms?.uDensity), m = clouds[0].material, was = [m.blending, m.blendSrc, m.blendDst];
      m.blending = T.CustomBlending; m.blendSrc = m.blendDst = T.OneFactor; draw((o) => clouds.includes(o)); [m.blending, m.blendSrc, m.blendDst] = was;
      for (let i = 0; i < px.length; i += 4) { r.steps += px[i]; r.cloud += px[i + 1]; }
      rows[name] = { land: r.land / W / H, noises: r.noises / r.land, reads: r.reads / r.land, cloud: r.cloud / W / H, steps: r.steps / r.cloud };
    }
    return { rows, counted: window.__counted };
  }, VIEWS);
  assert.deepEqual(errors, []); assert.ok(out.counted.land && out.counted.cloud, 'Both shaders were found and counted');
  for (const [name, r] of Object.entries(out.rows)) {
    const [, , , , , noises, reads, steps] = VIEWS[name], ok = r.land > 0.3 && r.cloud > 0.05 && r.noises <= noises && r.reads <= reads && r.steps <= steps; if (!ok) failed++;
    console.log(`  ${ok ? '✔' : '✘'} ${name}: land ${(r.land * 100).toFixed(0)} % of the picture, ${r.noises.toFixed(2)} noises (at most ${noises}), ${r.reads.toFixed(2)} texture reads (${reads}); clouds' boxes ${(r.cloud * 100).toFixed(0)} %, ${r.steps.toFixed(1)} volume reads (${steps})`);
  }
} finally { await browser.close(); server.close(); }
console.log(failed ? `${failed} views cost more than they may` : 'Every view within its limits'); process.exit(failed ? 1 : 0);
