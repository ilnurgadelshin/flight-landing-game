// When there is no picture any more. A phone short of memory takes the graphics back from a page (a "lost context"):
// the engines go on sounding and the picture stands still. The flight waits then, and the page says what happened.
// Much of the picture is drawn once into the graphics' own memory and gone with it, so the page is loaded again; the
// flight is remembered and goes on where it was. The same if every frame goes wrong.
const KEY = 'interrupted', FRESH = 20 * 60e3;
const TEXT = {
  lost: ['The picture stopped', 'Your device took the graphics back, usually because memory ran short. Reload the game, and the flight goes on from here. Closing other tabs or apps helps.'],
  fault: ['Something went wrong', 'The game cannot draw the picture any more. Reload it, and the flight goes on from here.'],
  back: ['Welcome back', 'Your flight was interrupted. It can go on from where it was.'],
};

const keep = (storage, value) => { try { if (value) storage.setItem(KEY, JSON.stringify(value)); else storage.removeItem(KEY); } catch (e) { /* private browsing: the flight is not remembered */ } };
/** What the last visit of this tab broke off, if that is not long ago: { count, flight }. */
export function interrupted(storage = sessionStorage, now = Date.now()) {
  try { const v = JSON.parse(storage.getItem(KEY)); return v && now - v.at < FRESH ? v : null; } catch (e) { return null; }
}
/** The flight as it is, to be taken up later: an approach from its place in the air, anything else from its start. */
export function snapshot(game) {
  if (!['flying', 'paused'].includes(game.state) || !game.opts) return null;
  const a = game.sim.aircraft, s = game.sim.state, { x, y, z } = a.body.position, opts = { ...game.opts, skipSchool: true, seed: game.seed };
  const airborne = !game.sim.start.ground && !s.onGround && s.agl > 20;
  return { opts, at: airborne ? { x, y, z, headingDeg: s.heading, iasKts: Math.max(s.ias, 125), flapIndex: a.input.flapIndex, gearDown: a.input.gearDown, gammaDeg: Math.max(-4, Math.min(3, Math.atan2(s.vs, 0.5144 * Math.max(s.ias, 100)) * 180 / Math.PI)) } : null };
}
export function takeUp(game, { opts, at }) { game.start(opts); if (at) game.sim.aircraft.place(at); }

export class Trouble {
  constructor({ canvas, game, ui, storage = sessionStorage, reload = () => location.reload(), resume = () => {} }) {
    Object.assign(this, { game, ui, storage }); this.kind = null; this.before = interrupted(storage); keep(storage, null);
    ui.onReload = reload; ui.onContinue = () => { const f = this.before?.flight; this.kind = this.before = null; if (f) resume(f); };
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.show('lost'); });
  }
  /** After a reload: offer the flight that was broken off. */
  offer() { if (this.before?.flight) { this.kind = 'back'; this.ui.setTrouble(...TEXT.back, false); } }
  show(kind) {
    if (this.kind === 'lost' || this.kind === 'fault') return;
    this.kind = kind; let flight = null; try { flight = snapshot(this.game); } catch (e) { /* the flight itself is what is broken */ }
    keep(this.storage, { at: Date.now(), count: (this.before?.count || 0) + 1, flight });
    if (this.game.state === 'flying') this.game.togglePause();      // (the sound rests with it)
    this.ui.setTrouble(...TEXT[kind], true);
  }
}
