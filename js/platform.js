// Phone and tablet support around the game: which control scheme to show, landscape
// handling, full screen, pausing when the player leaves, keeping the screen awake and
// adapting the rendering resolution to the device.
//
// Browser limits this works within (MDN compatibility data, 2026):
//  - iPhone Safari has no element full screen and no orientation lock, so portrait gets a
//    "rotate your phone" screen and players are told Add to Home Screen gives full screen.
//  - Android Chrome can go full screen and lock landscape from a tap.
//  - Screen Wake Lock works on Android and iOS 18.4+; elsewhere the request just fails. Safari
//    grants it only to a request made during a user gesture, and from then on to any request
//    from the page: its first request must come from a tap, or a game controller's first press
//    (Safari's gamepadconnected event counts as a gesture).
import { setScheme, getScheme } from './controls.js';

const params = new URLSearchParams(location.search);
const mm = (q) => (window.matchMedia ? window.matchMedia(q).matches : false);

export const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const coarse = mm('(pointer: coarse)') && (navigator.maxTouchPoints || 0) > 0;
/** A touch-first device (phone or tablet). */
export const touchFirst = params.has('touch') ? params.get('touch') !== '0' : coarse;
/** A phone-sized touch device: lighter scene detail. */
export const phone = touchFirst && Math.min(screen.width, screen.height) <= 600;

export function isStandalone() {
  return navigator.standalone === true || mm('(display-mode: standalone)') || mm('(display-mode: fullscreen)');
}

export class Platform {
  constructor({ game, input, world }) {
    this.game = game; this.input = input; this.world = world;
    this.forced = params.has('touch');
    this.wakeLock = null;
    this.wantLock = false;
    this.padConnected = false;
    this.rotateEl = document.getElementById('rotate');
    // the scheme follows the pointer the player actually uses (hybrid laptops, iPads with a mouse)
    this.applyScheme(touchFirst ? 'touch' : 'desktop');
    window.addEventListener('pointerdown', (e) => {
      if (this.forced) return;
      if (e.pointerType === 'touch' || e.pointerType === 'pen') this.applyScheme('touch');
      else if (e.pointerType === 'mouse') this.applyScheme('desktop');
    }, true);
    document.body.classList.toggle('ios', isIOS);
    document.body.classList.toggle('standalone', isStandalone());
    // controls scale with the screen (phones are ~390 px tall in landscape); the floor keeps the
    // buttons at least ~40 px tall on the smallest phones, where the layout still fits (640×360)
    const fit = () => {
      const k = Math.max(0.9, Math.min(1.2, Math.min(window.innerHeight / 390, window.innerWidth / 720)));
      document.documentElement.style.setProperty('--k', k.toFixed(3));
      this.checkOrientation();
    };
    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', () => setTimeout(fit, 50));
    fit();
    // leaving the game (app switch, call, lock screen) pauses the flight
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { if (this.game.state === 'flying') this.game.togglePause(); }
      else this.keepAwake();                                             // the lock is dropped while hidden
    });
  }

  applyScheme(s) {
    if (s === getScheme() && document.body.classList.contains(s)) return;
    setScheme(s);
    document.body.classList.toggle('touch', s === 'touch');
    document.body.classList.toggle('desktop', s !== 'touch');
    this.input.setTouchMode(s === 'touch');
    this.checkOrientation();
  }

  /** Portrait on a touch device: ask for landscape and pause the flight. */
  checkOrientation() {
    const portrait = getScheme() === 'touch' && window.innerHeight > window.innerWidth;
    if (this.rotateEl) this.rotateEl.classList.toggle('hidden', !portrait);
    if (portrait && this.game && this.game.state === 'flying') this.game.togglePause();
  }

  /** Called from the tap that starts a flight: full screen and landscape where the browser allows it. */
  enterFullscreen() {
    if (getScheme() !== 'touch' || isIOS || navigator.webdriver || isStandalone()) return;
    const el = document.documentElement;
    if (document.fullscreenElement || !el.requestFullscreen) return;
    el.requestFullscreen({ navigationUI: 'hide' })
      .then(() => (screen.orientation && screen.orientation.lock ? screen.orientation.lock('landscape') : null))
      .catch(() => {});
  }

  /**
   * Keep the screen on while flying (a tilt, controller or hands-off approach has no touches to
   * keep it awake), and while a game controller is connected: its player may never touch the screen.
   */
  keepAwake() { this.setWakeLock(document.visibilityState === 'visible' && (this.game.state === 'flying' || this.padConnected)); }

  async setWakeLock(on) {
    this.wantLock = on;
    try {
      if (on && !this.wakeLock && navigator.wakeLock) {
        // requested at once (not after a pending one): the request made inside a gesture is the one Safari grants
        const lock = await navigator.wakeLock.request('screen');
        if (this.wakeLock || !this.wantLock) { lock.release(); return; }   // another request won, or no longer wanted
        this.wakeLock = lock;
        lock.addEventListener('release', () => { if (this.wakeLock === lock) this.wakeLock = null; });
      } else if (!on && this.wakeLock) {
        const lock = this.wakeLock; this.wakeLock = null; await lock.release();
      }
    } catch (e) { /* not supported or not allowed: the screen may dim, nothing else changes */ }
  }

  /** A game controller connected or disconnected. Called from Safari's gamepadconnected gesture too. */
  setController(connected) { this.padConnected = connected; this.keepAwake(); }

  onGameState() { this.keepAwake(); }
}

/**
 * Dynamic resolution for touch devices and desktop auto mode: lowers resolution when frames get
 * slow (GPUs throttle after a few minutes of sustained load) and slowly recovers, never
 * returning to a level that was too slow.
 *
 * Phones accept 40-55 fps. With `targetMs` (desktop auto mode, 60 fps) a frame rate between
 * that and the target is not accepted: on a 60 Hz screen it alternates 16.7 and 33 ms frames,
 * which judders. Missing the target steps down; on the high tier the effects go before the
 * resolution falls below its starting scale (1×).
 */
export class ResolutionScaler {
  constructor(world, { enabled, start, maxRatio = start, targetMs }) {
    this.world = world; this.enabled = enabled;
    this.ratio = start; this.ceiling = this.maxCeiling = Math.max(start, maxRatio);
    // (a phone's screen has three pixels to each of these: below 1 the picture falls apart)
    this.min = start > 1 ? 1 : Math.min(start, 0.7);
    // 2 s averages: 1.05 × 16.7 ms is about three dropped frames a second
    this.downMs = targetMs ? targetMs * 1.05 : 21;          // phones: below ~48 fps (40 on a screen of 60 is every second frame shown twice)
    this.upMs = targetMs ? targetMs * 1.02 : 18;            // phones: a solid 55+ fps
    this.slowMs = targetMs ? this.downMs : 28;              // still this slow at the floor: drop effects
    this.effectsFloor = targetMs ? Math.min(start, 1) : this.min;
    this.paced = !!targetMs; this.probe = null;
    this.acc = 0; this.n = 0; this.good = 0; this.windows = 0;this.slow=0;this.stalls=0;
    this.trial = null;        // steps down whose effect is still to be seen: { ratio, avg } before them
    this.hold = 0;            // windows left in which the resolution is left alone: fewer pixels did not help
    this.rest = 30;           // how long the next such time is
    this.base = 0;            // the frame time when that was found
    this.free = this.maxCeiling;   // how sharp it may be meanwhile
    this.capped = false;      // the browser shows fewer frames than there could be
  }
  reduceEffects() {
    if (this.world.sharp?.on) this.world.sharp.off(); else this.world.lighten();       // (first the sharp last step alone)
    this.slow = 0; this.probe = null; this.trial = null; this.hold = 0; this.ceiling = this.maxCeiling;   // a cheaper scene may afford more pixels
  }
  /** @param wholeMs how long a frame takes until it is drawn (WholeFrame), 0: not known @param limitMs what the browser itself keeps to (FramePacer.limit) */
  frame(dtMs, active, wholeMs = 0, limitMs = 0) {
    if (!this.enabled || !active) {this.stalls=0;return;}
    const highEffects = this.world.autoQuality && this.world.quality === 'high' && !this.world.wantsLower;       // (lightened already: only its pixels are left)
    const filter = !!this.world.edgeFilter?.enabled && this.world.quality !== 'high';
    if(dtMs>250){
      // Ignore an isolated loading hitch, but don't stay stuck at <4 FPS.
      if((this.world.autoQuality||filter)&&++this.stalls>=8){this.set(this.min);this.world.lighten();this.stalls=0;}
      return;
    }
    this.stalls=0;
    this.acc += dtMs; this.n++;
    if (this.acc < 2000) return;
    const avg = this.acc / this.n; this.acc = 0; this.n = 0;
    if (++this.windows < 2) return;                         // the first seconds compile shaders
    if (this.probe !== null) {                              // the window after a step up decides it
      const p = this.probe; this.probe = null;
      if (p.free) {
        if (avg > this.base * 1.1 || this.share(p, avg) > 0.25) { this.free = p.ratio; this.set(p.ratio); return; }
        this.ceiling = Math.max(this.ceiling, this.ratio);
      } else if (avg >= this.upMs) { this.ceiling = Math.min(this.ceiling, p.ratio); this.set(p.ratio); this.good = 0; return; }
    }
    const floor = highEffects ? this.effectsFloor : this.min;
    // Safari shows 30 frames a second while the phone saves power, however soon they are drawn. That is known from
    // the menu, or by frames that would easily make 60. Fewer pixels change nothing then, and the time left goes
    // to a sharper picture. (22 ms of 33 alone is no proof: a frame that misses a refresh waits for the next.)
    if (avg <= this.downMs) this.capped = false; else if (wholeMs && (wholeMs < 14 || limitMs > 28)) this.capped = true;
    if (this.capped && !this.paced && wholeMs) {
      this.slow = 0; this.good = 0; this.trial = null; this.hold = 0; this.ceiling = this.maxCeiling;
      if (wholeMs > 0.9 * avg && this.ratio > floor) this.set(Math.max(floor, this.ratio * 0.9));
      else if (this.ratio * 1.03 < this.maxCeiling && wholeMs * 1.32 < 0.8 * avg) this.set(Math.min(this.maxCeiling, this.ratio * 1.15));
      return;
    }
    // Did fewer pixels help? Where something else takes the time (our own thread, the browser, the shapes)
    // they only spoil the picture: they come back, and are left alone for a while. A display can hide the gain
    // of one step (a frame waits for its next refresh), so two steps are tried before that is said.
    if (this.trial) {
      const t = this.trial, helped = avg <= (this.paced ? this.downMs : this.upMs) || this.share(t, avg) >= (t.steps < 2 ? 0.5 : 0.3);   // (one step is a small one: frames differ by as much anyway)
      if (helped) { this.trial = null; this.rest = 30; }
      else if (t.steps < 2 && this.ratio > floor * 1.05) { t.steps++; this.set(Math.max(floor, this.ratio * 0.85)); return; }
      else {
        this.trial = null;
        if (this.ratio < t.ratio * 0.92) {
          this.ceiling = Math.max(this.ceiling, t.ratio); this.set(t.ratio); this.good = 0;
          this.hold = this.rest; this.rest = Math.min(240, this.rest * 2); this.base = t.avg; this.free = this.maxCeiling;
          return;
        }
      }
    }
    if (this.hold > 0) {
      this.hold = avg > this.base * 1.3 ? 0 : this.hold - 1;       // (much slower than then: look again)
      // and as pixels cost nothing, more of them: each step is kept while the frames stay as they are
      if (this.hold > 0 && !this.paced && avg >= this.upMs && this.ratio * 1.03 < this.free) {
        this.probe = { ratio: this.ratio, avg, free: true }; this.set(Math.min(this.free, this.ratio * 1.15)); return;
      }
    }
    if (highEffects || filter) {
      this.slow = avg > this.slowMs && ((this.ratio <= floor + .01 && !this.hold) || (highEffects && this.hold > 0)) ? this.slow + 1 : 0;
      if (this.slow >= 3) { this.reduceEffects(); return; }
    }
    if (avg > this.downMs && this.ratio > floor) {          // missing the target: step down
      if (this.hold > 0) { this.good = 0; return; }
      this.trial = { ratio: this.ratio, avg, steps: 1 };
      this.ceiling = Math.min(this.ceiling, this.ratio * 0.95);
      this.set(Math.max(floor, this.ratio * 0.85)); this.good = 0;
    } else if (avg < this.upMs && this.ratio < this.ceiling) {   // fast for 10 s: step back up
      if (++this.good >= 5) {
        if (this.paced) this.probe = { ratio: this.ratio, avg };            // kept only if it still makes the target
        this.set(Math.min(this.ceiling, this.ratio * 1.1)); this.good = 0;
      }
    } else this.good = 0;
  }
  /** How much of a frame goes with its pixels: 1 when it changed by as much as they did since `was`, 0 when it did not. */
  share(was, avg) { return (avg / was.avg - 1) / ((this.ratio / was.ratio) ** 2 - 1); }
  set(r) { this.ratio = r; this.world.setPixelRatio(r); }
}

/**
 * Even frames on a fast display. The game is made for a steady 60 frames a second; on a 120 Hz screen a
 * frame that takes 10 ms is shown now for one refresh and now for two, which judders although the average
 * is above 60. So such a screen gets every second refresh (a 144 Hz one too: 72), and the time in between
 * goes to a sharper picture. skip(now): leave this animation frame out.
 */
export class FramePacer {
  /** The time since a frame in which nothing was drawn (a phone's menu draws 15 a second): what the browser itself keeps to. */
  idle(ms) {
    if (!(ms > 4 && ms < 100)) return;
    (this.quiet ??= []).push(ms); if (this.quiet.length < 24) return;
    const s = this.quiet.sort((a, b) => a - b); this.limit = s[s.length >> 1]; this.quiet = [];
  }

  constructor() { this.raw = []; this.last = null; this.drawn = null; this.every = 1; this.period = null; }
  skip(now) {
    if (this.last !== null && now > this.last && now - this.last < 100) {
      this.raw.push(now - this.last);
      if (this.raw.length >= 120) {
        // the refresh: what the quickest frames keep to (a slow scene misses some of them)
        const s = this.raw.sort((a, b) => a - b); this.period = s[12]; this.raw = [];
        this.every = this.period < 11 ? Math.max(1, Math.floor(1000 / 60 / this.period + 0.15)) : 1;
      }
    }
    this.last = now;
    // (half a refresh of tolerance: the clocks are not exact)
    if (this.every > 1 && this.drawn !== null && now - this.drawn < (this.every - 0.5) * this.period) return true;
    this.drawn = now;
    return false;
  }
}

/**
 * How long a frame takes from its start until the graphics chip has drawn it. The time between frames does not
 * tell: a browser shows one at a refresh or not at all, and Safari only every second one while the phone saves
 * power. Reading a pixel back waits for the end; that costs a little, so it is done now and then.
 */
export class WholeFrame {
  constructor(renderer) { this.renderer = renderer; this.gl = renderer.getContext(); this.pixel = new Uint8Array(4); this.next = 0; this.list = []; this.ms = 0; }
  /** After a frame was drawn. @param start when its work began @param often the frames come slowly: find out why */
  check(start, often) {
    if (start < this.next) return;
    const gl = this.gl; this.next = start + (often ? 450 : 2500);
    this.renderer.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.pixel);
    this.list.push(performance.now() - start); if (this.list.length > 5) this.list.shift();
    this.ms = [...this.list].sort((a, b) => a - b)[this.list.length >> 1];
  }
  /** Another resolution: another cost. */
  forget() { this.list = []; this.ms = 0; }
}

/** The numbers behind the picture, in a corner (`?stats` in the address): for finding out what a device can do. */
export class FrameStats {
  constructor(world, pacer, whole) {
    this.world = world; this.pacer = pacer; this.whole = whole; this.t = 0; this.ms = []; this.code = []; this.draws = 0;
    world.renderer.info.autoReset = false;      // (a frame is several renderings: they are counted together)
    this.el = document.createElement('div'); this.el.id = 'frame-stats'; document.body.append(this.el);
  }
  /** @param ms the frame's length; @param code what the game's own work took of it (ms) */
  frame(ms, code) {
    this.ms.push(ms); this.code.push(code); this.t += ms;
    const info = this.world.renderer.info; this.draws += info.render.calls; info.reset();
    if (this.t < 2000) return;
    const s = [...this.ms].sort((a, b) => a - b), mid = s[s.length >> 1], c = [...this.code].sort((a, b) => a - b), w = this.world;
    const late = this.ms.filter((x) => x > mid * 1.4).length / this.ms.length;
    const limit = this.pacer.limit, avg = this.t / this.ms.length, saving = avg > 31 && avg < 36 && (limit > 28 || (this.whole?.ms && this.whole.ms < 14));
    const screen = saving ? '30 Hz (held back)' : this.pacer.period && this.pacer.period < 20 ? `${Math.round(1000 / this.pacer.period)} Hz` : '? Hz';   // (a slow picture hides it)
    this.el.textContent = `${Math.round(1000 * this.ms.length / this.t)} fps · uneven ${(100 * late).toFixed(0)} % · longest ${Math.round(s[s.length - 1])} ms · drawn in ${this.whole?.ms ? this.whole.ms.toFixed(0) : '?'} ms, our work ${c[c.length >> 1].toFixed(0)} · ${Math.round(this.draws / this.ms.length)} draws · `
      + `${w.quality} · ${Math.floor(innerWidth * w.pixelRatio)}×${Math.floor(innerHeight * w.pixelRatio)} (${w.pixelRatio.toFixed(2)}×) on ${w.renderer.domElement.width}×${w.renderer.domElement.height} · screen ${screen}`;
    this.t = 0; this.ms = []; this.code = []; this.draws = 0;
  }
}
