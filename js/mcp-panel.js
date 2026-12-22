// The autopilot's panel on the screen (js/autoflight.js), while it is on: the modes it flies, the three windows
// with their − and + (held, they repeat), APP, and ATC, which sets what the controllers asked for. On a phone it takes the
// stick's place, which has nothing to do meanwhile; on a computer it stands above the readouts.
// A window whose value is not what the controllers asked for says so; a tap on it sets that.
const pad3 = (n) => String(n).padStart(3, '0');
const REPEAT = { first: 420, then: 130 };       // ms

export class McpPanel {
  /** @param emit (action, arg): as a key or a button would */
  constructor(parent, emit, buzz = () => {}) {
    this.root = document.createElement('div'); this.root.id = 'mcp'; this.root.className = 'hidden';
    const row = (what, name) => `<div class="mcp-row" data-what="${what}"><button type="button" class="mcp-btn" data-by="-1" aria-label="${name} down">−</button>`
      + `<button type="button" class="mcp-win" aria-label="${name}"><small></small><b></b></button><button type="button" class="mcp-btn" data-by="1" aria-label="${name} up">+</button></div>`;
    this.root.innerHTML = '<div class="mcp-fma"><span></span><span></span><span></span></div>' + row('spd', 'Speed') + row('hdg', 'Heading') + row('alt', 'Altitude')
      + '<div class="mcp-row"><button type="button" class="mcp-key" data-key="approach"><b>APP</b><small>ILS</small></button><button type="button" class="mcp-key" data-key="asCleared"><b>ATC</b><small>set all</small></button>'
      + '<button type="button" class="mcp-key" data-key="autopilot"><b>OFF</b><small>A/P</small></button></div>';
    parent.appendChild(this.root);
    // on a computer: the button that switches it on (a touch screen has its own, js/touch.js)
    this.on = document.createElement('button'); this.on.type = 'button'; this.on.id = 'mcp-on'; this.on.className = 'hidden'; this.on.innerHTML = 'A/P <kbd>Z</kbd>'; parent.appendChild(this.on);
    this.press(this.on, () => emit('autopilot'), buzz);
    this.fma = [...this.root.querySelectorAll('.mcp-fma span')]; this.shown = {};
    this.win = {}; for (const r of this.root.querySelectorAll('[data-what]')) this.win[r.dataset.what] = { box: r.querySelector('.mcp-win'), label: r.querySelector('small'), value: r.querySelector('b') };
    this.keys = {}; for (const k of this.root.querySelectorAll('[data-key]')) this.keys[k.dataset.key] = k;
    for (const b of this.root.querySelectorAll('.mcp-btn')) this.press(b, () => emit('mcp', { what: b.parentNode.dataset.what, by: +b.dataset.by }), buzz, true);
    for (const [what, w] of Object.entries(this.win)) this.press(w.box, () => emit('mcp', { what, to: 'advice' }), buzz);
    for (const [name, k] of Object.entries(this.keys)) this.press(k, () => emit(name), buzz);
  }

  /** Fires as it is pressed; `repeat`: again and again while held. */
  press(el, fn, buzz, repeat = false) {
    let id = null, timer = 0;
    const again = () => { fn(); timer = setTimeout(again, REPEAT.then); };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); if (id !== null) return;
      id = e.pointerId; try { el.setPointerCapture(id); } catch (err) { /* synthetic pointer */ }
      el.classList.add('down'); buzz(); fn(); if (repeat) timer = setTimeout(again, REPEAT.first);
    });
    const end = (e) => { if (e.pointerId !== id) return; id = null; clearTimeout(timer); el.classList.remove('down'); };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, end);
    // (the keyboard's Enter and Space on a focused button)
    el.addEventListener('click', (e) => { if (e.detail === 0) fn(); });
  }

  /** @param m null (off: hidden) or { fma, mcp, spdAuto, approach, advice }; `offered`: it could be switched on */
  sync(m, offered = false) {
    const S = this.shown, cls = (el, key, c) => { if (S[key] !== c) { S[key] = c; el.className = c; } }, text = (el, key, t) => { if (S[key] !== t) { S[key] = t; el.textContent = t; } };
    cls(this.root, 'root', m ? '' : 'hidden'); cls(this.on, 'on', !m && offered ? '' : 'hidden'); if (!m) return;
    const f = m.fma, a = m.advice, armed = (i) => (f.armed[i] ? ` · ${f.armed[i]}` : '');
    [f.at || 'A/T OFF', f.roll + armed(0), f.pitch + armed(1)].forEach((t, i) => text(this.fma[i], `fma${i}`, t));
    const window = (what, name, value, told, show = (v) => String(v)) => {
      const differs = told !== null && told !== undefined && told !== value;
      text(this.win[what].label, `${what}l`, differs ? `ATC ${show(told)}` : name); text(this.win[what].value, `${what}v`, show(value)); cls(this.win[what].box, `${what}c`, differs ? 'mcp-win told' : 'mcp-win');
      return differs;
    };
    // (on the ILS the heading and the altitude wait for a go-around: nothing is asked of them)
    const loc = f.roll === 'LOC', gs = f.pitch === 'G/S';
    const d = [window('spd', m.spdAuto ? 'SPD · FLAPS' : 'SPD', m.mcp.spd, a.spd), window('hdg', 'HDG', m.mcp.hdg, loc ? null : a.hdg, pad3), window('alt', 'ALT', m.mcp.alt, gs || (a.app && m.mcp.alt < a.alt) ? null : a.alt)];
    cls(this.keys.approach, 'app', `mcp-key${m.approach ? (loc && gs ? ' on' : ' armed') : ''}`);
    cls(this.keys.asCleared, 'atc', `mcp-key${d.some(Boolean) || (a.app && !m.approach) ? ' told' : ''}`);
  }
}
