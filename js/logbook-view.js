// The logbook's page (js/logbook.js is the book itself): what the flights add up to, the scores one
// flight after another, the best in each weather, and the list. A flight opens its debrief again.
// Everything that comes from the book is put on the page as text: a copy read back in is a file.
import { SCENARIOS } from './config.js';
import { flightName, flightTags, bests, summary, trend } from './logbook.js';

const PAGE = 30;                      // flights listed at first, and more with each press
const CHART_FLIGHTS = 40;             // the last flights the chart shows
const $ = (id) => document.getElementById(id);
/** An element with a class, text or children. */
function el(tag, cls = '', ...inside) { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...inside.filter((x) => x !== null && x !== undefined && x !== '')); return e; }
const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, at = {}, words = '') { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); if (words) e.textContent = words; return e; }

/** When it was: the day and the time; of another year, the year instead of the time (there is no room for both in the list). */
export function flightDate(id, long = false, now = new Date()) {
  const d = new Date(id), other = d.getFullYear() !== now.getFullYear(), day = { day: 'numeric', month: 'short', ...(long || other ? { year: 'numeric' } : {}) };
  return d.toLocaleDateString('en-GB', day) + (long || !other ? `, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : '');
}
export function flightTime(secs) { const m = Math.round(secs / 60), h = Math.floor(m / 60); return h ? `${h} h ${m % 60} min` : `${m} min`; }
/** A flight in one line, for its debrief: number, date, what was flown and in what. */
export const flightLine = (e, n) => [`Flight ${n}`, flightDate(e.id, true), flightName(e), SCENARIOS[e.wx].name, `runway ${e.rwy}`, e.night && 'night', e.dusk && 'sunset', ...flightTags(e)].filter(Boolean).join(' · ');

export class LogbookView {
  /** @param onOpen (entry, number) a flight chosen; onClose () the ✕ */
  constructor(book, { onOpen, onClose }) {
    this.book = book; this.onOpen = onOpen;
    this.root = $('logbook'); this.scroller = $('log-scroll'); this.body = $('log-body');
    this.part = 'landing'; this.shown = PAGE; this.at = 0;
    $('log-close').addEventListener('click', onClose);
    $('log-file').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) this.takeIn(f); });
    this.scroller.addEventListener('pointerdown', (e) => { if (this.hideTip && this.chart && !this.chart.contains(e.target)) this.hideTip(e); });
    window.addEventListener('resize', () => { if (this.open) this.drawChart(); });
  }
  get open() { return !this.root.classList.contains('hidden'); }

  /** Show the book, from the top or where it was left (back from a flight's debrief). */
  show(again = false) {
    if (!again) { if (this.book.kept) this.book.load(); this.shown = PAGE; this.at = 0; this.tell(''); }
    this.root.classList.remove('hidden');
    this.draw();
    this.scroller.scrollTop = this.at;
    this.scroller.focus({ preventScroll: true });
  }
  hide() { this.at = this.scroller.scrollTop; this.root.classList.add('hidden'); }
  scroll(by) { this.scroller.scrollBy(0, by); }

  draw() {
    const F = this.book.flights, B = this.body; B.replaceChildren();
    $('log-count').textContent = F.length ? `${F.length} flight${F.length === 1 ? '' : 's'}` : '';
    if (F.length) B.append(this.tiles(F), this.middle(F), this.list(F));
    else B.append(el('p', 'log-empty', 'No flights yet. Every flight you finish is written down here with its scores: take-offs, landings, and whole flights to the gate. Demos are not logged.'));
    B.append(this.foot(F));
    this.drawChart();
  }

  tiles(F) {
    const S = summary(F), tile = (label, value, note = '') => el('div', 'log-tile', el('small', '', label), el('b', '', value), note && el('span', '', note));
    return el('div', 'log-tiles',
      tile('Flight time', flightTime(S.secs)),
      tile('Safe landings', S.landings ? `${S.safe} of ${S.landings}` : '–'),
      tile('Best landing', S.bestLanding ? `${S.bestLanding.ld}` : '–', S.bestLanding ? SCENARIOS[S.bestLanding.wx].name : 'on a check ride'),
      tile('Smoothest touchdown', S.smoothest ? `${S.smoothest.sink} fpm` : '–', S.smoothest ? SCENARIOS[S.smoothest.wx].name : 'on a check ride'));
  }

  middle(F) {
    // the scores in order: landings or take-offs, when there are both
    const has = { landing: trend(F, 'landing').length, takeoff: trend(F, 'takeoff').length };
    if (!has[this.part]) this.part = has.landing ? 'landing' : 'takeoff';
    const title = el('div', 'log-title', el('h3', '', this.part === 'landing' ? 'Landing scores' : 'Take-off scores'));
    if (has.landing && has.takeoff) {
      const pick = el('div', 'log-pick'); title.append(pick);
      for (const [part, name] of [['landing', 'Landings'], ['takeoff', 'Take-offs']]) {
        const b = el('button', part === this.part ? 'on' : '', name); b.type = 'button'; b.setAttribute('aria-pressed', part === this.part);
        b.addEventListener('click', () => { this.part = part; this.at = this.scroller.scrollTop; this.draw(); this.scroller.scrollTop = this.at; this.scroller.focus({ preventScroll: true }); });
        pick.append(b);
      }
    }
    this.chart = el('div', 'log-chart');
    const key = el('div', 'log-key'), dot = (cls, words) => el('span', '', el('i', cls), words);
    key.append(dot('k-dot', 'each flight'), dot('k-line', 'average of the last five'));
    if (trend(F, this.part).slice(-CHART_FLIGHTS).some((p) => !p.ok)) key.append(dot('k-fail', 'failed'));
    return el('div', 'log-middle', el('section', '', title, this.chart, key), this.bestTable(F));
  }

  bestTable(F) {
    const B = bests(F), t = el('table', 'log-best'), row = el('tr', '', el('th', '', ''), el('th', '', 'Landing'), el('th', '', 'Take-off'));
    t.append(row);
    for (const s of Object.values(SCENARIOS)) {
      const cell = (e, score) => { const td = el('td'); if (!e) { td.append(el('span', 'none', '–')); return td; } const b = el('button', '', String(score)); b.type = 'button'; b.title = flightLine(e, F.indexOf(e) + 1); b.setAttribute('aria-label', `${score}: ${b.title}`); b.disabled = !e.deb; b.addEventListener('click', () => this.onOpen(e, F.indexOf(e) + 1)); td.append(b); return td; };
      const l = B.landing[s.id], o = B.takeoff[s.id];
      t.append(el('tr', '', el('th', '', el('span', 'icon', s.icon), s.name), cell(l, l && l.ld), cell(o, o && o.to)));
    }
    return el('section', '', el('div', 'log-title', el('h3', '', 'Best scores'), el('small', '', 'check rides')), t);
  }

  list(F) {
    const box = el('section', 'log-list', el('div', 'log-title', el('h3', '', 'Flights')));
    for (let i = F.length - 1; i >= Math.max(0, F.length - this.shown); i--) {
      const e = F[i], s = SCENARIOS[e.wx], tags = flightTags(e);
      // the line under the name: what went wrong; or the scores of its parts, or how it went, after what was particular
      const parts = [e.to !== undefined && `take-off ${e.to}`, e.ld !== undefined && `landing ${e.ld}`, e.tx !== undefined && `taxi in ${e.tx}`].filter(Boolean);
      const line = (!e.ok ? [e.head, ...tags] : [...tags, parts.length > 1 ? parts.join(', ') : e.head]).filter(Boolean).join(' · '), down = e.sink !== undefined;
      const b = el('button', `log-flight${e.ok ? '' : ' fail'}`,
        el('span', 'when', el('b', '', String(i + 1)), el('small', '', flightDate(e.id))),
        el('span', 'what', el('b', '', flightName(e)), el('small', '', line[0] ? line[0].toUpperCase() + line.slice(1) : '')),
        el('span', 'wx', el('b', '', `${s.icon}${e.night ? ' 🌙' : e.dusk ? ' 🌇' : ''}`), el('small', '', `Runway ${e.rwy}`)),
        el('span', 'down', down ? el('b', '', `${e.sink} fpm`) : '', down && Number.isFinite(e.dist) ? el('small', '', e.dist < 0 ? `${-e.dist} m short` : `touchdown at ${e.dist} m`) : ''),
        el('span', 'score', el('b', '', String(e.score)), el('small', '', e.grade)));
      b.type = 'button'; b.disabled = !e.deb;
      if (!e.deb) b.title = 'This debrief is no longer kept';
      b.addEventListener('click', () => this.onOpen(e, i + 1));
      box.append(b);
    }
    if (F.length > this.shown) { const more = el('button', 'log-more', `Show older flights (${F.length - this.shown})`); more.type = 'button'; more.addEventListener('click', () => { this.shown += 3 * PAGE; this.at = this.scroller.scrollTop; this.draw(); this.scroller.scrollTop = this.at; this.scroller.focus({ preventScroll: true }); }); box.append(more); }
    return box;
  }

  foot(F) {
    const btn = (id, words, fn) => { const b = el('button', '', words); b.type = 'button'; b.id = id; b.addEventListener('click', fn); return b; };
    const row = el('div', 'log-actions');
    if (F.length) row.append(btn('log-save', 'Save a copy', () => this.saveCopy()));
    row.append(btn('log-load', 'Load a copy', () => $('log-file').click()));
    if (F.length) row.append(btn('log-erase', 'Erase', () => {
      row.replaceChildren(el('span', 'log-ask', `Erase all ${F.length} flight${F.length === 1 ? '' : 's'}? This cannot be undone.`),
        btn('log-erase-yes', 'Erase', () => { this.book.erase(); this.tell('The logbook is empty.'); this.draw(); }), btn('log-erase-no', 'Keep them', () => { this.at = this.scroller.scrollTop; this.draw(); this.scroller.scrollTop = this.at; }));
      this.scroller.scrollTop = 1e6; $('log-erase-no').focus();
    }));
    return el('div', 'log-foot', el('p', '', this.book.kept ? 'Kept on this device, in this browser only.' : 'This browser is not keeping the logbook (a private window, or no room left): it lasts until the page closes. Save a copy.',
      this.book.kept ? el('span', 'ios-only', ' Safari may clear it after a week without a visit, and the Home Screen app has a logbook of its own: a copy moves it there.') : ''), row);
  }
  tell(words) { $('log-msg').textContent = words; }

  /** The book as a file: the share sheet on a phone that offers it (a home-screen app has no downloads), else a download. */
  async saveCopy() {
    const now = new Date(), name = `737-logbook-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.json`;
    const file = new File([this.book.copy()], name, { type: 'application/json' });
    if (document.body.classList.contains('touch') && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }   // (refused another way: download it)
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    this.tell(`Saved as ${name}.`);
  }
  async takeIn(file) {
    try {
      const { added, known } = this.book.takeIn(await file.text());
      this.tell(added ? `${added} flight${added === 1 ? '' : 's'} added${known ? `, ${known} already here` : ''}.` : known ? 'Every flight in that copy is already here.' : 'That copy has no flights in it.');
    } catch (e) { this.tell(e.message); }
    this.shown = PAGE; this.draw(); this.scroller.scrollTop = 0;
  }

  /** The scores one flight after another: a dot each, and the average of the last five as a line. */
  drawChart() {
    const box = this.chart; if (!box || !box.isConnected) return;
    const P = trend(this.book.flights, this.part).slice(-CHART_FLIGHTS), W = Math.max(200, box.clientWidth), H = Math.max(90, box.clientHeight), L = 26, R = 34, T = 8, B = 8;
    const x = (i) => (P.length === 1 ? (L + W - R) / 2 : L + 8 + i * (W - L - R - 8) / (P.length - 1)), y = (v) => T + (H - T - B) * (1 - v / 100);
    const s = svg('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${this.part === 'landing' ? 'Landing' : 'Take-off'} scores of the last ${P.length} flights; the latest ${P.length ? P[P.length - 1].score : 'none'}. Every flight is in the list below.` });
    for (const v of [0, 25, 50, 75, 100]) { s.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' })); if (v % 50 === 0) s.append(svg('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, String(v))); }
    if (P.length > 1) s.append(svg('path', { d: P.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.mean).toFixed(1)}`).join(''), class: 'mean' }));
    P.forEach((p, i) => {
      const X = x(i), Y = y(p.score), g = svg('g', { class: 'pt' });
      if (p.ok) g.append(svg('circle', { cx: X, cy: Y, r: 4, class: 'dot' })); else g.append(svg('path', { d: `M${X - 4} ${Y - 4}l8 8m0 -8l-8 8`, class: 'fail' }));
      s.append(g);
    });
    if (P.length) { const p = P[P.length - 1]; s.append(svg('text', { x: x(P.length - 1) + 9, y: y(p.score) + 4, class: 'last' }, String(p.score))); }
    const line = svg('line', { y1: T, y2: H - B, class: 'hair', visibility: 'hidden' }); s.append(line);
    const tip = el('div', 'log-tip'); tip.hidden = true;
    const point = (e) => {
      if (!P.length) return;
      const r = s.getBoundingClientRect(), i = P.reduce((b, p, k) => (Math.abs(x(k) - (e.clientX - r.left)) < Math.abs(x(b) - (e.clientX - r.left)) ? k : b), 0), p = P[i];
      line.setAttribute('x1', x(i)); line.setAttribute('x2', x(i)); line.setAttribute('visibility', 'visible');
      tip.replaceChildren(el('b', '', String(p.score)), ` ${flightName(p.e)}`, el('br'), el('small', '', `${SCENARIOS[p.e.wx].name} · ${flightDate(p.e.id)} · average ${Math.round(p.mean)}`));
      tip.hidden = false; tip.style.top = `${p.score > 50 ? y(50) + 6 : 0}px`; tip.style.left = `${Math.min(Math.max(0, x(i) - tip.offsetWidth / 2), W - tip.offsetWidth)}px`;
    };
    const off = (e) => { if (e.type === 'pointerleave' && e.pointerType === 'touch') return; tip.hidden = true; line.setAttribute('visibility', 'hidden'); };   // (a tap's stays when the finger lifts)
    this.hideTip = off;
    s.addEventListener('pointermove', point); s.addEventListener('pointerdown', point); s.addEventListener('pointerleave', off);
    box.replaceChildren(s, tip);
  }
}
