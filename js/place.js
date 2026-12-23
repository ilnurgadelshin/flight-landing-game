// Where the game is flown: Westhaven, or the Inn valley at Innsbruck in the Alps. The aircraft, the airport's layout and
// the rules are the same; the land, its houses and the ways through it are another module's (js/alps/). Only the
// place that is flown is loaded, so the menu's choice (choosePlace) begins the page anew. It is remembered on the
// device; `?place=alps` or `?place=westhaven` in the address goes before that. In Node: PLACE=alps.
const web = typeof location !== 'undefined', KEY = 'place', NOTE = 'place-note', MENU = 'place-menu';
const store = (s) => ({
  get(k) { try { return globalThis[s].getItem(k); } catch (e) { return null; } },
  set(k, v) { try { globalThis[s].setItem(k, v); return globalThis[s].getItem(k) === v; } catch (e) { return false; } },
  remove(k) { try { globalThis[s].removeItem(k); } catch (e) { /* nothing was kept */ } },
});
const kept = store('localStorage'), once = store('sessionStorage'), PLACES = ['westhaven', 'alps'];
const asked = web ? new URLSearchParams(location.search).get('place') : globalThis.process?.env?.PLACE;
const chosen = PLACES.includes(asked) ? asked : web ? kept.get(KEY) : null;
export const PLACE = PLACES.includes(chosen) ? chosen : 'westhaven';
export const ALPS = PLACE === 'alps';

/** Go there: the page begins anew. `menu`: what is chosen in the menu, to find it as it was (menuBefore). */
export function choosePlace(to, menu = null) {
  const url = new URL(location.href), remembered = kept.set(KEY, to);
  if (menu) once.set(MENU, JSON.stringify(menu));
  if (remembered) url.searchParams.delete('place'); else url.searchParams.set('place', to);     // (private browsing: in the address)
  if (url.href === location.href) location.reload(); else location.replace(url.href);
}
/** The menu's choices from before the change of place, once. */
export function menuBefore() {
  const text = web ? once.get(MENU) : null; once.remove(MENU);
  try { return JSON.parse(text) || {}; } catch (e) { return {}; }
}
/** The Alps could not be loaded: back to Westhaven rather than nowhere, with a word on it in the menu. */
export function leaveAlps(error) {
  if (!web) throw error;
  console.error(error); once.set(NOTE, 'The Alps could not be loaded here, so this is Westhaven. Try again with a better connection.');
  choosePlace('westhaven'); return new Promise(() => {});                // (nothing goes on until the page is gone)
}
export function placeNote() { const n = web ? once.get(NOTE) : null; once.remove(NOTE); return n || ''; }
