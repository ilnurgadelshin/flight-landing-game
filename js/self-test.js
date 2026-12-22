// ?selftest: what each part of the picture costs on this very device, measured by leaving it out. Some of a
// frame's cost can be seen nowhere else: a phone's browser hands the drawing to another process, and says
// nothing about how long that takes. The same view every time, everything standing still; the page loads itself
// again for what cannot be changed on the way (the depth buffer, smooth edges, the other graphics tier).
// The results are shown on the screen, for a screenshot. Nothing is sent anywhere.
const PARTS = [{ quality: 'low' }, { quality: 'low', depth: 'log' }, { quality: 'low', msaa: '1' }, { quality: 'high' }];
const NAMES = ['', 'the old depth buffer', 'smooth edges, 4 samples', 'better graphics'];
const KEY = 'self-test';
const nextFrame = () => new Promise((r) => requestAnimationFrame(r));

export async function selfTest({ world, view, cockpit, game, stats, params, ready }) {
  const part = Math.min(PARTS.length - 1, Math.max(0, Number(params.get('selftest')) || 0));
  let rows = [];
  try { if (part) rows = JSON.parse(sessionStorage.getItem(KEY)) || []; } catch (e) { /* private browsing: this part only */ }
  const box = document.createElement('div'); box.id = 'self-test';
  box.style.cssText = 'position:fixed;inset:0;z-index:1000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:rgba(8,12,17,.94);color:#e8eef4;font:15px/1.45 -apple-system,"Segoe UI",sans-serif;text-align:center;padding:12px';
  document.body.appendChild(box);
  const shield = document.createElement('div'), strip = document.createElement('div'); shield.appendChild(strip);
  shield.style.cssText = 'position:fixed;inset:0;z-index:1000;touch-action:none';       // a tap keeps the screen on and presses nothing
  strip.style.cssText = 'position:fixed;left:50%;top:6px;transform:translateX(-50%);padding:4px 12px;border-radius:8px;background:rgba(8,12,17,.85);color:#ffb020;font:600 14px/1.4 -apple-system,"Segoe UI",sans-serif;white-space:nowrap';
  if (!part) {
    box.innerHTML = '<div style="font-size:20px;font-weight:700">Self-test</div><div>The game draws one view again and again and leaves a part out each time. It takes about two minutes<br>and loads the page three more times. Leave the phone alone, but tap the screen if it dims.</div>';
    const b = document.createElement('button'); b.className = 'primary'; b.textContent = 'Start the test'; box.appendChild(b);
    await new Promise((r) => { b.onclick = r; });
  }
  box.innerHTML = `<div>Loading… (part ${part + 1} of ${PARTS.length})</div>`;
  await ready();

  // short final to runway 27 in the flight deck, 1.2 nautical miles out, standing still
  game.start({ scenarioId: 'clear', startId: 'short', mode: 'game', runway: '27', seed: 5, atc: false, traffic: true, sound: false });
  game.sim.aircraft.place({ x: 1500 + 1.2 * 1852, y: 122, z: 0, headingDeg: 270, iasKts: 145, flapIndex: 4, gearDown: true, gammaDeg: -3 });
  game.sim.timeScale = 0; view.setMode('cockpit');
  box.style.display = 'none'; document.body.appendChild(shield);

  const gl = world.renderer.getContext(), info = world.renderer.info, pixel = new Uint8Array(4); info.autoReset = false;
  // a frame drawn to its end: reading a pixel back waits until the graphics chip has finished
  let whole = null; const render = world.render.bind(world);
  let draw = render;
  world.render = () => {
    if (!whole) return draw();
    const t = performance.now(); draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); whole.push(performance.now() - t);
  };
  const seconds = Number(params.get('seconds')) || 1.5;
  async function measure(name) {
    strip.textContent = `Self-test, part ${part + 1} of ${PARTS.length}: ${name}`;
    for (;;) {
      const until = (ms) => new Promise((r) => { const t = performance.now(); (function again() { if (performance.now() - t >= ms) r(); else requestAnimationFrame(again); })(); });
      let hidden = false; const hide = () => { hidden = true; }; document.addEventListener('visibilitychange', hide);
      await until(700); await nextFrame(); await nextFrame();
      const ms = [], code = []; info.reset(); stats.onFrame = (t, c) => { ms.push(t); code.push(c); };
      await until(seconds * 1000); stats.onFrame = null; const draws = info.render.calls / Math.max(1, ms.length), triangles = info.render.triangles / Math.max(1, ms.length);
      whole = []; await until(seconds * 600); while (whole.length < 3) await nextFrame();
      const w = whole.sort((a, b) => a - b); whole = null; document.removeEventListener('visibilitychange', hide);
      if (hidden || !ms.length) continue;                     // the screen was off for a moment: once more
      const mean = ms.reduce((a, b) => a + b, 0) / ms.length; code.sort((a, b) => a - b);
      rows.push({ name, fps: 1000 / mean, code: code[code.length >> 1], whole: w[w.length >> 1], draws, triangles }); return;
    }
  }
  const hud = document.getElementById('hud'), hide = (...list) => { const was = list.filter(Boolean).map((o) => [o, o.visible]); for (const [o] of was) o.visible = false; return () => { for (const [o, v] of was) o.visible = v; }; };
  const ratio = (r) => { const was = world.pixelRatio; world.setPixelRatio(r); return () => world.setPixelRatio(was); };
  const all = [
    ['as it is', () => () => {}],
    ['no buttons or readouts', () => { hud.style.display = 'none'; return () => { hud.style.display = ''; }; }],
    ['flight deck displays standing still', () => { const T = cockpit.turns, next = T.next; T.next = () => null; return () => { T.next = next; }; }],
    ['no flight deck', () => hide(cockpit.root)],
    ['nothing outside', () => hide(world.scene)],
    ['no ground', () => hide(world.ground)],
    ['no trees', () => hide(world.woodland, world.woodlandShadows?.group, world.nearWoodland?.group)],
    ['no farms and houses', () => hide(world.approachBuildings?.group)],
    ['no edge filter', () => { const f = world.edgeFilter; if (f) f.enabled = false; return () => { if (f) f.enabled = true; }; }],
    ['half the pixels', () => ratio(world.pixelRatio * Math.SQRT1_2)],
    ['4 times the pixels', () => ratio(world.pixelRatio * 2)],
    ['nothing drawn at all', () => { draw = () => {}; return () => { draw = render; }; }],
    ['as it is, once more', () => () => {}],
  ];
  const some = { 0: all, 1: [all[0], all[10]], 2: [all[0], all[10]], 3: [all[0], all[10]] }[part];
  for (const [name, leaveOut] of some) { const back = leaveOut(); try { await measure(NAMES[part] ? `${NAMES[part]}: ${name}` : name); } finally { back(); } }

  if (part < PARTS.length - 1) {
    let kept = false; try { sessionStorage.setItem(KEY, JSON.stringify(rows)); kept = true; } catch (e) { /* shown now, without the other parts */ }
    if (kept) {
      const q = new URLSearchParams(location.search); for (const k of ['depth', 'msaa', 'quality']) q.delete(k);
      q.set('selftest', part + 1); for (const [k, v] of Object.entries(PARTS[part + 1])) q.set(k, v);
      location.replace(`${location.pathname}?${q}`); return;
    }
  }
  try { sessionStorage.removeItem(KEY); } catch (e) { /* nothing kept */ }
  game.quitToMenu(); shield.remove(); world.render = () => {};
  const dbg = gl.getExtension('WEBGL_debug_renderer_info'), chip = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), os = (navigator.userAgent.match(/OS (\d+[_.]\d+)|Mac OS X (\d+[_.]\d+)|Android (\d+)/) || [''])[0].replace('_', '.');
  const line = (r) => `<tr><td style="text-align:left;padding-right:10px">${r.name}</td><td>${r.fps.toFixed(0)}</td><td>${r.code.toFixed(1)}</td><td>${r.whole.toFixed(1)}</td><td>${r.draws.toFixed(0)}</td><td>${(r.triangles / 1e6).toFixed(2)}</td></tr>`;
  const table = (list) => `<table style="border-spacing:7px 0;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap"><tr style="color:#9fb0c0"><td></td><td>fps</td><td>ours</td><td>whole</td><td>draws</td><td>M tri</td></tr>${list.map(line).join('')}</table>`;
  const half = Math.ceil(rows.length / 2) + 1;
  box.style.cssText += ';font-size:min(12px,3.5vh);gap:6px;background:#0b0f14;overflow:auto'; box.style.display = 'flex';
  box.innerHTML = `<div style="font-weight:700;color:#ffb020">Self-test finished: please take a screenshot</div><div style="display:flex;gap:18px;flex-wrap:wrap;justify-content:center;align-items:flex-start">${table(rows.slice(0, half))}${table(rows.slice(half))}</div>`
    + `<div style="color:#9fb0c0">${innerWidth}×${innerHeight} (${devicePixelRatio}×) · ${os} · ${chip}<br>ours: the game’s own work in a frame, whole: a frame drawn to its end, both in ms</div>`;
  window.__selfTest = rows;
}
