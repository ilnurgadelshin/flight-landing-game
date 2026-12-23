// Where the game is flown: Westhaven, or as a trial the Inn valley at Innsbruck (`?place=alps`). The airport, the
// aircraft and the rules are the same; the land, its heights and its houses are another module's (js/alps/).
const asked = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('place') : globalThis.process?.env?.PLACE;
export const PLACE = asked === 'alps' ? 'alps' : 'westhaven';
export const ALPS = PLACE === 'alps';
