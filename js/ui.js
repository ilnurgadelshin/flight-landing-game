// DOM user interface: main menu, HUD readouts, Flight School onboarding,
// pause and results screens.
import { ALPS, PLACE, choosePlace, menuBefore, placeNote } from './place.js';
import { SCENARIOS, APPROACH_STARTS, RUNWAY, RUNWAYS, scenarioFor, AIRCRAFT as AC, FT, KTS, DEG } from './config.js';
import { fmtOutcome } from './evaluate.js';
import { ndViewLayout } from './nd.js';
import { controlsHtml, controlsText, getScheme, onSchemeChange, tiltWording, padWording } from './controls.js';

const $ = (id) => document.getElementById(id);

// Flight School pages. [[name]] tokens render as the active scheme's controls (js/controls.js);
// `touch` overrides the anchor (a page element instead of a 3D cockpit part), the camera look
// and, where the phone layout differs (head-up display instead of the panel), the text;
// `touch.tiltBody` is the text when steering by tilting the phone.
export const SCHOOL_STEPS = [
  { title: 'Welcome aboard', anchor: 'windshield', touch: { anchor: '#hgs' },
    body: `You are in the captain's seat of a Boeing 737-800 on final approach to runway {RWY}. Your job: fly the ILS down the 3° glideslope at <b>Vref + 5 = 147 kts</b>, flare at 30 ft, touch down in the touchdown zone and stop.<ul><li>[[flyWith]]</li><li>Press [[help]] any time to reopen this school.</li></ul>` },
  { title: 'Artificial horizon (attitude)', anchor: 'attitude',
    body: `The blue/brown ball shows pitch and bank. Keep the wings level and the nose about <b>+2°</b> on approach.<ul><li>[[pitch]]: pitch (nose up/down)</li><li>[[roll]]: roll (bank)</li></ul>The aircraft is heavy: make small, smooth inputs and wait for it to respond.`,
    touch: { title: 'Attitude and the stick', tiltTitle: 'Attitude and tilt steering', anchor: '#t-stick-zone',
      body: `Keep the wings level with the horizon outside and the nose about <b>+2°</b> on approach ([[look]] shows the panel's attitude display).<ul><li>[[pitch]]: pitch (nose up/down)</li><li>[[roll]]: roll (bank)</li></ul>The stick appears where your right thumb touches. Let go and it springs back: the aircraft holds its attitude and trims itself. It is heavy: make small, smooth inputs and wait for it to respond.`,
      tiltBody: `Keep the wings level with the horizon outside and the nose about <b>+2°</b> on approach ([[look]] shows the panel's attitude display).<ul><li>[[pitch]]: pitch (nose up/down)</li><li>[[roll]]: roll (bank)</li></ul>The way you hold the phone when the flight starts is level flight, and the circle shows your tilt from it. [[center]] makes the way you hold it now level. Back at level, the aircraft holds its attitude and trims itself. It is heavy: make small, smooth movements and wait for it to respond.` } },
  { title: 'Airspeed tape', anchor: 'airspeed',
    body: `Speed in knots. The green <b>REF</b> bug is Vref (142 kts with flaps 30). The red barber pole at the bottom is the stall; the red one at the top is the flap limit.<ul><li>[[thrust]]: throttle up / down. Thrust controls your speed on approach — about <b>60 % N1</b> holds Vref+5.</li><li>In gusts the needle jumps: don't chase it. Hold the thrust and correct only a steady trend, with small changes.</li></ul>`,
    touch: { title: 'Airspeed', anchor: '#g-spd',
      body: `Speed in knots, in the left box of the head-up display. Below it: the target <b>REF+5</b> (Vref + 5 = 147 kts with flaps 30) and the engines' N1. With landing flaps the box turns green on target and amber when fast or slow; it turns red at the stall.<ul><li>[[thrust]]: thrust controls your speed on approach — about <b>60 % N1</b> holds Vref+5.</li><li>In gusts the speed jumps: don't chase it. Hold the thrust and correct only a steady trend, with small changes.</li></ul>` } },
  { title: 'Altimeter & vertical speed', anchor: 'altimeter',
    body: `Barometric altitude in feet with the radio altitude below the horizon under 2500 ft. The vertical-speed needle on the right should sit near <b>−750 fpm</b> on the glideslope.<ul><li>Pitch controls the descent rate. High on the glideslope → lower the nose a little; low → raise it.</li></ul>`,
    touch: { anchor: '#g-alt',
      body: `Altitude in feet (right box), the radio altitude (height above the ground) below 2500 ft, and the vertical speed: about <b>−750 fpm</b> on the glideslope.<ul><li>Pitch controls the descent rate. High on the glideslope → lower the nose a little; low → raise it.</li></ul>` } },
  { title: 'ILS: localizer & glideslope', anchor: 'nd',
    body: `The magenta diamonds on the PFD show your position relative to the runway centreline (bottom) and the 3° glideslope (right). Keep both centred.<ul><li>Follow the <b>PAPI</b> lights left of the runway: 2 white + 2 red = on slope, more white = high, more red = low.</li><li>The navigation display next to it shows the route, the next fix and your track: [[ndRange]] changes its range, [[ndMode]] its mode (MAP, APP, PLN), and [[ndView]] leans in to read it. [[chart]] opens the approach chart.</li></ul>`,
    touch: { anchor: '#hgs',
      body: `The magenta diamonds show where the runway centreline (bottom scale) and the 3° glideslope (right scale) are. Steer towards them to centre them: diamond below the middle → you are high, lower the nose a little; diamond left → bank left a little.<ul><li>Follow the <b>PAPI</b> lights left of the runway: 2 white + 2 red = on slope, more white = high, more red = low.</li><li>[[ndView]] leans in to the flight deck's navigation display: the route, the next fix and your track, with buttons for its range and mode. [[chart]] opens the approach chart.</li></ul>` } },
  { title: 'Rudder — essential in a crosswind', anchor: 'rudder', look: 1, touch: { anchor: '#t-rudder' },
    body: `In a crosswind you fly "crabbed" into the wind. Just before touchdown, press the rudder to align the nose with the runway and lower the upwind wing slightly. Touching down still crabbed is allowed, but on a dry runway the aircraft then swings toward the upwind edge as it straightens.<ul><li>[[rudder]]: left / right rudder. On the ground it also steers the nose wheel.</li></ul>` },
  { title: 'Thrust levers', anchor: 'throttle', look: 1,
    body: `Two thrust levers on the pedestal ([[look]] to look down). N1 is shown on the engine display.<ul><li>[[thrust]]: move the levers</li><li>[[toga]]: TOGA — full thrust for a go-around</li><li>[[autothrottle]]: the <b>autothrottle</b>, if you want it: it holds the speed set on the mode control panel (Vref + 5 with flaps 30) and closes the levers in the flare (RETARD from 27 ft). Moving the levers yourself disconnects it.</li><li>Engines take a few seconds to spool up: anticipate!</li></ul>`,
    touch: { title: 'Thrust lever', anchor: '#t-lever',
      body: `The thrust lever on the left edge stays where you leave it: drag it with your left thumb (the number is the thrust in %). N1 is shown under your speed.<ul><li>[[toga]] on top of the lever: full thrust for a go-around</li><li>On the ground, pull it down past idle into <span class="tc">REV</span> for reverse thrust</li><li>[[autothrottle]] beside it: the <b>autothrottle</b>, if you want it, holds the speed and closes the lever in the flare; moving the lever yourself disconnects it</li><li>Engines take a few seconds to spool up: anticipate!</li></ul>` } },
  { title: 'Autopilot', anchor: 'mcp', touch: { anchor: '#t-ap' },
    body: `From <b>400 ft</b> up you can let the autopilot fly: [[autopilot]]. It keeps your heading and altitude, or follows the ILS if you are on it.<ul><li>Speed [[mcpSpeed]], heading [[mcpHeading]], altitude [[mcpAltitude]]. The autothrottle does the speed: the flaps' own until you choose one.</li><li>[[approachMode]]: <b>approach</b>. It takes the localizer, then the glideslope.</li><li>[[asCleared]]: set what the controllers have asked for, all at once.</li></ul>Flaps, gear and the <b>landing</b> stay yours: at 200 ft take over with [[steer]]. At 100 ft it lets go by itself.` },
  { title: 'Flaps', anchor: 'flapLever', look: 1,
    body: `Flaps add lift for slow flight. Extend them step by step as you slow down: flaps 5 by 190 kts, flaps 15 by 170, <b>flaps 30 for landing</b> below 165 kts.<ul><li>[[flapsDown]]: extend one notch · [[flapsUp]]: retract one notch</li><li>The gauge next to the gear lever shows the actual position.</li></ul>`,
    touch: { anchor: '#t-flaps',
      body: `Flaps add lift for slow flight. Extend them step by step as you slow down: flaps 5 by 190 kts, flaps 15 by 170, <b>flaps 30 for landing</b> below 165 kts.<ul><li>[[flapsDown]]: extend one notch · [[flapsUp]]: retract one notch</li><li>The number between them is the setting; it turns amber while the flaps move.</li></ul>` } },
  { title: 'Landing gear', anchor: 'gear', look: 0.45,
    body: `Lower the gear when you intercept the glideslope (about 2000 ft). It takes ~8 s and adds drag — three green lights mean down and locked.<ul><li>[[gear]]: gear up / down</li><li>Landing without gear = belly landing. The warning system will shout at you.</li></ul>`,
    touch: { anchor: '#t-gear',
      body: `Lower the gear when you intercept the glideslope (about 2000 ft). It takes ~8 s and adds drag — the button shows a green <b>DN</b> when it is down and locked.<ul><li>[[gear]]: gear up / down</li><li>Landing without gear = belly landing. The warning system will shout at you.</li></ul>` } },
  { title: 'Speedbrakes / spoilers', anchor: 'speedbrake', look: 1, touch: { anchor: '#t-spd' },
    body: `The speedbrake lever raises spoilers on the wing. In flight they add drag (use them if you are high and fast). On the ground they dump the lift so the brakes can work.<ul><li>[[armSpeedbrake]]: <b>arm</b> them before landing — they deploy automatically at touchdown</li><li>[[speedbrake]]: extend / retract manually</li></ul>` },
  { title: 'Brakes & thrust reversers', anchor: 'lower', look: 0.45, touch: { anchor: '#t-lever' },
    body: `After touchdown: reverse thrust, then brake. Reversers only work on the ground, and stay selected until you stow them.<ul><li>[[reverse]]: max reverse, to <b>60 kts</b> (the thrust levers at idle first: the reverse levers only lift from there)</li><li>[[reverseIdle]]: reverse idle from 60 kts (max reverse at low speed blows the exhaust back into the engines)</li><li>[[reverseStow]]: stow them by taxi speed</li><li>[[brakes]] (hold): wheel brakes; after landing they disarm the autobrake, so let it work to taxi speed first</li><li>[[autobrake]]: autobrake OFF / 1 / 2 / 3 / MAX (set 3 for a wet runway)</li></ul>` },
  { title: 'Trim & go-around', anchor: 'trim', look: 1, touch: { anchor: '#t-toga' },
    body: `The trim wheels relieve the control force so the aircraft holds its attitude hands-off.<ul><li>[[trim]]</li></ul>If the approach is not stable below 500 ft: <b>go around</b>. Press [[toga]] for full thrust, pitch up to +12°, gear up when climbing, flaps 15. Then press [[reposition]] to reposition on final, or follow the vectors to another approach.` },
  { title: 'Landing criteria', anchor: 'pfd', touch: { anchor: '#hgs' },
    body: `You will be graded on:<ul><li><b>Touchdown zone</b>: 150–900 m past the threshold (aim for the big white blocks)</li><li><b>Sink rate</b> under 300 fpm is smooth; over 600 fpm is a hard landing; 900+ collapses the gear</li><li><b>Centreline</b> and <b>alignment</b>: wings level, and the crab kicked off with rudder (up to 5° of crab is fine; 8° on a wet runway)</li><li><b>Speed</b> near Vref, <b>flaps 30</b> and gear down</li><li>Stop before the end of the runway</li></ul>Callouts: "Fifty, forty, thirty, twenty, ten" — start the flare at <b>thirty</b>.<br>[[view]] steps through the views to the <b>head-up view</b>: no flight deck, and a head-up display in the windshield. Keep its flight path marker (the circle with wings) on the touchdown zone. Good luck, Captain.` },
];

// Flight School for a departure (training mode from the gate or the runway). The first two pages
// are the gate's: a take-off from the runway starts at the third (DEPARTURE_FROM_RUNWAY).
export const DEPARTURE_STEPS = [
  { title: 'From the gate', anchor: 'windshield', touch: { anchor: '#hgs' },
    body: `You are parked on stand 4, nose to the terminal, engines off and the parking brake set. One control takes each step: [[departure]]. With air traffic control on (the menu's settings) your first officer asks for each clearance and reads it back; the tug, the taxi and the take-off wait for it.<ul><li><b>Pushback</b>: the tug pushes you back and turns your nose to the {EAST}. Hands off: it takes about 75 seconds.</li><li><b>Engine start</b>, during the push or after it: engine 2, then engine 1, about half a minute each. Watch N1 rise to <b>21 %</b>.</li><li><b>Parking brake</b> released, and you taxi.</li></ul>Press [[help]] any time to reopen this school.` },
  { title: 'Taxi', anchor: 'rudder', look: 1, touch: { anchor: '#t-rudder' },
    body: `Follow the dashed magenta line to runway {RWY}: {LEFT} to the taxiway, {RIGHT} along it to its far end, {LEFT} again to the runway.<ul><li>[[rudder]]: steers the nosewheel. It turns far at walking pace and less as you speed up, so <b>slow down before a turn</b>.</li><li>[[thrust]]: idle thrust keeps you rolling; a little thrust gets you moving, then take it off.</li><li>[[brakes]]: hold about <b>15 kt</b> on the straights and <b>8 kt</b> in the turns (GS in the bottom bar).</li><li>The yellow bars across the last connector are the holding point: you are cleared to line up as you reach them.</li></ul>` },
  { title: 'Before take-off', anchor: 'flapLever', look: 1, touch: { anchor: '#t-flaps' },
    body: `On the runway the message names what is still to set.<ul><li><b>Flaps 5</b> ([[flapsDown]]): 1 and 15 are also allowed.</li><li><b>Trim</b> ([[trim]]) to the value in the message, about 4° nose up.</li><li>Speedbrake down, parking brake released.</li><li>Autobrake <b>RTO</b> ([[autobrake]]): if you close the thrust levers above 90 kt it brakes for you.</li></ul>Thrust with any of it wrong gives <b>TAKEOFF CONFIG</b>.` },
  { title: 'Take-off thrust and the calls', anchor: 'throttle', look: 1, touch: { anchor: '#t-toga' },
    body: `[[toga]] sets take-off thrust. Keep straight with small rudder inputs ([[rudder]]) and listen:<ul><li><b>"Eighty knots"</b>: both speed tapes agree, all is well.</li><li><b>"V one"</b>: from here you go, whatever happens. Before it, closing the thrust levers ([[thrustDown]]) rejects the take-off.</li><li><b>"Rotate"</b>: raise the nose.</li></ul>The three speeds are bugs on the speed tape: V1, R and V2.` },
  { title: 'Rotation', anchor: 'attitude', touch: { anchor: '#t-stick-zone' },
    body: `At "rotate", pull smoothly: about <b>2 to 3° a second</b> towards <b>15°</b> ([[pitch]]). The aircraft lifts off about four seconds later.<ul><li>Too early or too fast and the tail strikes the runway: it touches at about <b>11°</b> with the wheels still on the ground.</li><li>Too late or too slow uses runway: about 80 m every second.</li></ul>` },
  { title: 'The climb', anchor: 'gear', look: 0.45, touch: { anchor: '#t-gear' },
    body: `<ul><li><b>"Positive rate"</b>: gear up ([[gear]]).</li><li>Hold <b>V2 + 10 to 25</b> with pitch: nose up if fast, down if slow. Wings level, straight ahead.</li><li>At <b>1000 ft</b>: lower the nose a little, let the speed build and bring the flaps up one notch at a time ([[flapsUp]]).</li><li>At <b>1500 ft</b>: thrust levers back to 90 % for the climb ([[thrustDown]]).</li><li>From <b>400 ft</b> the autopilot can fly it: [[autopilot]]. Gear and flaps stay yours.</li></ul>The take-off ends at 3000 ft.` },
  { title: 'If an engine fails', anchor: 'rudder', look: 1, touch: { anchor: '#t-rudder' },
    body: `The nose swings towards the failed engine.<ul><li><b>Before V1: stop.</b> Close the thrust levers ([[thrustDown]]); RTO brakes for you, or brake yourself ([[brakes]]); speedbrakes ([[speedbrake]]) and reverse ([[reverse]]).</li><li><b>After V1: go.</b> Rudder at once towards the engine that still runs ([[rudder]]), rotate a little slower and keep the nose below 10° until you are airborne, then climb at V2 to V2 + 20 with the gear up.</li></ul>The menu's <i>Engine failure</i> option lets you practise both.` },
  { title: 'How the take-off is graded', anchor: 'pfd', touch: { anchor: '#hgs' },
    body: `Out of 100:<ul><li><b>Configuration</b> and the <b>centreline</b> on the roll</li><li><b>Rotation</b>: at VR, at 2 to 3° a second, the tail clear</li><li><b>Gear up</b> within 8 s of the positive rate</li><li><b>Climb speed</b> V2 + 10 to 25, straight ahead</li><li><b>After take-off</b>: flaps up on schedule, climb thrust at 1500 ft, under 250 kt</li></ul>A tail strike or leaving the runway fails it.` },
];
export const DEPARTURE_FROM_RUNWAY = 2;
// one more page for a flight that taxis to the gate after its landing
export const TAXI_IN_STEP = { title: 'To the gate', anchor: 'rudder', look: 1, touch: { anchor: '#t-rudder' },
  body: `After the landing you taxi to gate 4.<ul><li>The landing is scored once you have slowed to <b>30 kt</b>. Leave the runway at the exit in the message: about <b>10 kt</b> for the turn. Roll past it and you get the next one.</li><li>Clear of the runway: speedbrake down ([[speedbrake]]), flaps up ([[flapsUp]]). Then follow the line, 15 kt and 8 kt in the turns.</li><li>On the stand the display on the terminal counts down the metres to the mark: walking pace, and brake to a stop ([[brakes]]).</li><li>[[departure]]: the parking brake, then the engines. Stopped anywhere else, it ends the flight there.</li></ul>The taxi in counts for a fifth of the score.` };

// how far a departure goes (the menu's After take-off), from the runway and from the gate. Only the
// entries a start has are in its list: Safari on an iPhone shows hidden ones.
const AFTER_TAKEOFF = {
  runway: [['takeoff', 'end at 3000 ft'], ['whole', 'circuit and landing'], ['gate', 'land, taxi to the gate']],
  gate: [['takeoff', 'end at 3000 ft'], ['gate', 'land, back to the gate']],
};

/** A lesson's text for the runway in use: {RWY}, and the ways to turn and face, which 09 has the other way round. */
function forRunway(text) {
  const west = RUNWAY.dir > 0, words = { RWY: RUNWAY.ident, LEFT: west ? 'left' : 'right', RIGHT: west ? 'right' : 'left', EAST: west ? 'east' : 'west' };
  return text.replace(/\{([A-Z]+)\}/g, (all, k) => words[k] ?? all);
}

/** A school page as the active control scheme shows it. */
export function schoolPage(s) {
  const touch = getScheme() === 'touch' ? (s.touch || {}) : {};
  if (padWording()) {
    // a controller in use: the standard pages in the controller's words; on a phone the head-up
    // display pages still point at the head-up display (the touch controls are hidden)
    const hud = touch.anchor && /^#(hgs|g-)/.test(touch.anchor);
    return { title: (hud && touch.title) || s.title, anchor: hud ? touch.anchor : s.anchor, look: hud ? 0 : (s.look || 0), body: controlsHtml(forRunway((hud && touch.body) || s.body)) };
  }
  const t = touch;
  const body = (tiltWording() && t.tiltBody) || t.body || s.body;
  return { title: (tiltWording() && t.tiltTitle) || t.title || s.title, anchor: t.anchor || s.anchor, look: t.anchor ? (t.look || 0) : (s.look || 0), body: controlsHtml(forRunway(body)) };
}

export class UI {
  constructor() {
    this.el = {
      menu: $('menu'), hud: $('hud'), school: $('school'), pause: $('pause'), results: $('results'), loading: $('loading'), trouble: $('trouble'),
      modeMsg: $('mode-msg'), instructor: $('instructor'), caption: $('gpws-caption'), checklist: $('checklist'),
      stall: $('alert-stall'), config: $('alert-config'), crashFlash: $('crash-flash'), rain: $('rain-overlay'),
    };
    this.selection = { mode: 'game', scenario: 'clear', start: 'standard', after: 'takeoff' };   // after: a departure's After take-off
    const before = menuBefore();                                       // (from before the change of place)
    if (SCENARIOS[before.scenario]) this.selection.scenario = before.scenario; if (APPROACH_STARTS[before.start]) this.selection.start = before.start;
    if (['game', 'training'].includes(before.mode)) this.selection.mode = before.mode; if (['takeoff', 'whole', 'gate'].includes(before.after)) this.selection.after = before.after;
    this.schoolIndex = 0;
    this.onStart = null; this.onDemo = null; this.onResume = null; this.onQuit = null; this.onAgain = null; this.onSchoolDone = null;
    this.onChart = null;             // (open) => void: the approach chart's buttons
    this.onEfis = null;              // (action, arg) => void: the ND view's EFIS buttons
    this.buildMenu();
    this.bindButtons();
    this.hgs = {}; this.hgsShown = {};
    for (const id of ['hgs', 'g-ias', 'g-tgt', 'g-n1', 'g-altv', 'g-ra', 'g-vs', 'g-wind']) this.hgs[id] = $(id);
    this.hgs.gsDia = document.querySelector('#g-gs .g-dia'); this.hgs.locDia = document.querySelector('#g-loc .g-dia');
    this.hgs.fdh = document.querySelector('#g-fd .g-fdh'); this.hgs.fdv = document.querySelector('#g-fd .g-fdv');
    // a scheme switch (first touch on a hybrid laptop, a mouse on an iPad) re-renders the open page
    onSchemeChange(() => { if (!this.el.school.classList.contains('hidden')) this.renderSchool(); });
  }

  buildMenu() {
    const sc = $('scenario-row');
    sc.innerHTML = '';
    for (const s of Object.values(SCENARIOS)) {
      const b = document.createElement('button');
      b.className = 'choice' + (s.id === this.selection.scenario ? ' selected' : '');
      b.dataset.scenario = s.id;
      b.innerHTML = `<b><span class="icon">${s.icon}</span>${s.name}</b><small><span class="tagline">${s.tagline}</span><br><span class="wind"></span><span class="vis"> · Visibility ${s.visibility >= 10000 ? (s.visibility / 1000) + ' km' : s.visibility + ' m'}${s.wet ? ' · Wet' : ''}</span></small>`;
      b.addEventListener('click', () => { this.selection.scenario = s.id; this.refreshMenu(); });
      sc.appendChild(b);
    }
    // what to fly, in two groups: the departures (from the ground) and the arrivals (already airborne)
    const st = $('start-row');
    st.innerHTML = '';
    for (const [title, ground] of [['Departure', true], ['Arrival', false]]) {
      const g = document.createElement('div');
      g.className = 'start-group';
      g.innerHTML = `<h3>${title}</h3><div class="choice-row"></div>`;
      for (const s of Object.values(APPROACH_STARTS).filter((x) => !!x.ground === ground)) {
        const b = document.createElement('button');
        b.className = 'choice' + (s.id === this.selection.start ? ' selected' : '');
        b.dataset.start = s.id;
        b.innerHTML = `<b>${s.name}</b><small>${s.desc}</small>`;
        b.addEventListener('click', () => { this.selection.start = s.id; this.refreshMenu(); });
        g.lastChild.appendChild(b);
      }
      st.appendChild(g);
    }
    document.querySelectorAll('#mode-row .choice').forEach((b) => b.addEventListener('click', () => { this.selection.mode = b.dataset.mode; this.refreshMenu(); }));
    $('opt-flight').addEventListener('change', (e) => { this.selection.after = e.target.value; if (ALPS) this.refreshMenu(); });
    $('opt-runway').addEventListener('change', () => this.refreshMenu());
    this.buildPlaces();
    this.drawDay();
  }
  /** Where to fly: the other place begins the page anew (js/place.js), with the menu as it is now. */
  buildPlaces() {
    for (const b of document.querySelectorAll('#place-row button')) {
      b.classList.toggle('selected', b.dataset.place === PLACE); b.setAttribute('aria-pressed', String(b.dataset.place === PLACE));
      b.addEventListener('click', () => {
        if (b.dataset.place === PLACE) return;
        document.getElementById('loading-msg').textContent = b.dataset.place === 'alps' ? 'To the Alps' : 'To Westhaven'; document.getElementById('loading').classList.remove('hidden');
        choosePlace(b.dataset.place, this.selection);
      });
    }
    const note = placeNote(); $('place-note').textContent = note; $('place-note').classList.toggle('hidden', !note);
    if (!ALPS) return;
    $('opt-runway').closest('label').classList.add('hidden');              // (the valley decides it: see runway)
    document.querySelector('#menu .sub').textContent = 'Innsbruck, in the valley of the Inn: the real mountains, the real city. Take off, fly the approach up the valley and land.';
  }

  /** Today's wind: from the west (runway 27) or the east (09), as it happens; `?runway=` in the address fixes it. */
  drawDay() {
    const fixed = new URLSearchParams(location.search).get('runway');
    this.day = RUNWAYS[fixed] ? fixed : Math.random() < 0.5 ? '27' : '09';
    this.refreshMenu();
  }
  /** The runway in use: by today's wind, or the one chosen (and a day with the wind for it). */
  get runway() {
    // between the mountains one lands from the east and takes off to the east; a flight that comes back to land
    // takes off to the west and turns over the city (js/alps/route.js)
    if (ALPS) return APPROACH_STARTS[this.selection.start].ground && this.selection.after === 'takeoff' ? '09' : '27';
    const v = $('opt-runway').value; return v === 'wind' ? this.day : v;
  }

  refreshMenu() {
    document.querySelectorAll('#mode-row .choice').forEach((b) => b.classList.toggle('selected', b.dataset.mode === this.selection.mode));
    document.querySelectorAll('#scenario-row .choice').forEach((b) => b.classList.toggle('selected', b.dataset.scenario === this.selection.scenario));
    document.querySelectorAll('#start-row .choice').forEach((b) => b.classList.toggle('selected', b.dataset.start === this.selection.start));
    $('scenario-section').style.opacity = this.selection.mode === 'training' ? 0.45 : 1;
    const ground = !!APPROACH_STARTS[this.selection.start].ground;
    // what the weather means for the flight chosen: a take-off or a landing
    document.querySelectorAll('#scenario-row .choice').forEach((b) => { const s = SCENARIOS[b.dataset.scenario]; b.querySelector('.tagline').textContent = ground ? s.departure : s.tagline;
      const w = scenarioFor(s.id, this.runway);   // its wind today, and the runway in use with it
      b.querySelector('.wind').innerHTML = `Wind ${String(w.windDirDeg).padStart(3, '0')}° / ${w.windKts} kt${w.gustKts ? ` gusting ${w.windKts + w.gustKts}` : ''} · <span class="rwy">Runway ${this.runway}</span>`; });
    if (this.onRunway) this.onRunway(this.runway);
    $('opt-weight-label').classList.toggle('hidden', !ground); $('opt-failure-label').classList.toggle('hidden', !ground || (ALPS && this.runway === '27')); $('opt-flight-label').classList.toggle('hidden', !ground);   // a departure's own choice
    $('opt-proc-label').classList.toggle('hidden', !APPROACH_STARTS[this.selection.start].stand);   // from the gate only
    $('opt-after-label').classList.toggle('hidden', ground);                                     // an arrival's own choice
    this.fillAfterTakeoff(APPROACH_STARTS[this.selection.start].stand ? 'gate' : 'runway');
    $('btn-demo').textContent = ground ? 'Watch a departure demo' : 'Watch an autoland demo';
    $('btn-start').textContent = APPROACH_STARTS[this.selection.start].stand ? 'Start at the gate' : ground ? 'Start take-off' : 'Start approach';
  }

  /** The After take-off list for a start, with the pilot's choice kept from one start to the other. */
  fillAfterTakeoff(from) {
    const e = $('opt-flight'), list = AFTER_TAKEOFF[from], want = this.selection.after;
    if (e.dataset.from !== from) { e.dataset.from = from; e.replaceChildren(...list.map(([value, text]) => new Option(text, value))); }
    // (a circuit from the gate always comes back to it)
    e.value = list.some(([v]) => v === want) ? want : list[list.length - 1][0];
  }

  getOptions() {
    const start = APPROACH_STARTS[this.selection.start], after = $('opt-flight').value;
    return {
      mode: this.selection.mode,
      scenarioId: this.selection.mode === 'training' ? 'clear' : this.selection.scenario,
      startId: this.selection.start,
      runway: this.runway,
      invertPitch: $('opt-invert').checked,
      night: $('opt-night').checked, dusk: $('opt-dusk').checked, morning: ALPS && $('opt-morning').checked, winter: ALPS && $('opt-winter').checked,
      weightKg: parseInt($('opt-weight').value, 10),
      failure: $('opt-failure').value,
      wholeFlight: after !== 'takeoff',
      taxiIn: (start.ground ? after : $('opt-after').value) === 'gate',
      procedures: $('opt-procedures').value === 'full' ? 'full' : 'simple',
      sound: $('opt-sound').checked,
      atc: $('opt-atc').checked,
      traffic: $('opt-traffic').checked,
      mouseSensitivity: parseFloat($('opt-mouse').value),
    };
  }

  bindButtons() {
    $('btn-start').addEventListener('click', () => this.onStart && this.onStart(this.getOptions()));
    $('btn-demo').addEventListener('click', () => this.onDemo && this.onDemo(this.getOptions()));
    $('btn-resume').addEventListener('click', () => this.onResume && this.onResume());
    $('btn-quit').addEventListener('click', () => this.onQuit && this.onQuit());
    $('btn-continue').addEventListener('click', () => { this.show('trouble', false); this.onContinue?.(); });
    $('btn-dismiss').addEventListener('click', () => this.show('trouble', false));
    $('btn-reload').addEventListener('click', () => this.onReload?.());
    $('btn-chart').addEventListener('click', () => this.onChart && this.onChart(true));
    // the ND view's EFIS buttons (mouse and touch)
    const efis = (id, what, arg) => $(id).addEventListener('click', (e) => { e.preventDefault(); if (this.onEfis) this.onEfis(what, arg); });
    efis('efis-rng-dn', 'ndRange', -1); efis('efis-rng-up', 'ndRange', 1); efis('efis-mode', 'ndMode'); efis('efis-close', 'ndView');
    $('chart-close').addEventListener('click', () => this.onChart && this.onChart(false));
    $('chart-canvas').addEventListener('click', () => $('chart').classList.toggle('zoom'));
    $('btn-again').addEventListener('click', () => this.onAgain && this.onAgain());
    $('btn-replay').addEventListener('click', () => this.onReplay && this.onReplay());
    // one light or another; the season goes with any of them. In the Alps there is more to choose, by the address too (?winter, ?morning)
    const lights = ['opt-night', 'opt-dusk', 'opt-morning'], asked = ALPS ? new URLSearchParams(location.search) : null;
    for (const id of lights) $(id).addEventListener('change', () => { if ($(id).checked) for (const other of lights) if (other !== id) $(other).checked = false; this.onLight?.(this.getOptions()); });
    $('opt-winter').addEventListener('change', () => this.onLight?.(this.getOptions()));
    for (const e of document.querySelectorAll('.h2-opt.alps')) e.classList.toggle('hidden', !ALPS);
    if (asked) { $('opt-winter').checked = asked.has('winter'); $('opt-morning').checked = asked.has('morning'); }
    $('btn-step').addEventListener('click', (e) => { e.target.blur(); if (this.onStep) this.onStep(); });
    $('btn-panel').addEventListener('click', (e) => { e.target.blur(); if (this.onPanel) this.onPanel(true); });
    $('sys-close').addEventListener('click', () => this.onPanel && this.onPanel(false));
    $('systems').addEventListener('click', (e) => { if (e.target.id === 'systems' && this.onPanel) this.onPanel(false); });
    $('btn-menu').addEventListener('click', () => this.onQuit && this.onQuit());
    for (const id of ['btn-logbook', 'btn-res-logbook']) $(id).addEventListener('click', () => this.onLogbook && this.onLogbook(true));
    for (const id of ['btn-past-back', 'past-close']) $(id).addEventListener('click', () => this.onLogbook && this.onLogbook(false));
    $('btn-help').addEventListener('click', () => this.onHelp && this.onHelp());
    $('school-next').addEventListener('click', () => this.schoolStep(1));
    $('school-back').addEventListener('click', () => this.schoolStep(-1));
    $('school-skip').addEventListener('click', () => this.hideSchool(true));
  }

  show(name, on = true) { const e = this.el[name]; if (e) e.classList.toggle('hidden', !on); }
  showMenu() { this.show('menu', true); this.show('hud', false); this.show('results', false); this.show('pause', false); this.show('school', false); }
  hideLoading(msg) { if (msg) $('loading-msg').textContent = msg; else { this.show('loading', false); document.body.classList.remove('waiting'); } }
  /** @param msg a percentage in it fills the bar */
  showLoading(msg) { $('loading-msg').textContent = msg; const p = /(\d+) ?%/.exec(msg); $('loading').style.setProperty('--done', p ? `${p[1]}%` : '0%'); this.show('loading', true); document.body.classList.add('waiting'); }

  /** The picture is gone, or a flight was broken off by that (js/trouble.js). @param reload the page must be loaded again; else the flight can go on */
  setTrouble(title, text, reload) {
    $('trouble-title').textContent = title; $('trouble-text').textContent = text;
    this.show('trouble', true); $('btn-reload').classList.toggle('hidden', !reload); for (const id of ['btn-continue', 'btn-dismiss']) $(id).classList.toggle('hidden', reload);
  }

  // ---- HUD ------------------------------------------------------------------
  updateHUD(st, extra = {}) {
    const set = (id, v, cls) => { const e = $(id); if (e.textContent !== String(v)) e.textContent = v; e.className = cls || ''; };
    set('h-ias', Math.round(st.ias), st.stallWarning ? 'bad' : (extra.target ? !st.onGround && st.ias >= extra.target.lo && st.ias <= extra.target.hi : Math.abs(st.ias - st.vref - 5) < 6 && st.flapIndex >= 4) ? 'good' : '');
    set('h-alt', Math.round(st.alt / FT));
    set('h-ra', st.agl / FT < 2500 ? Math.round(st.agl / FT) : '---', st.agl / FT < 100 ? 'warn' : '');
    const vs = Math.round(st.vs / 0.00508 / 10) * 10;
    set('h-vs', (vs > 0 ? '+' : '') + vs, vs < -1000 ? 'bad' : '');
    set('h-hdg', String(Math.round(st.heading / DEG) % 360).padStart(3, '0'));
    set('h-gs', Math.round(st.groundSpeed / KTS));
    set('h-n1', `${Math.round(st.n1[0] * 100)}/${Math.round(st.n1[1] * 100)}` + (st.reverser > 0.5 ? ' REV' : ''), st.reverser > 0.5 ? 'warn' : '');
    set('h-thr', Math.round(st.throttle * 100));
    const flapMoving = Math.abs(st.flapDeg - AC.flapDetents[st.flapIndex]) > 0.3;
    set('h-flap', flapMoving ? `${st.flapDeg.toFixed(0)}→${AC.flapDetents[st.flapIndex]}` : AC.flapDetents[st.flapIndex], flapMoving ? 'warn' : '');
    const gearFail = !!st.gearCollapsed;
    set('h-gear', gearFail ? 'FAIL' : (st.gearDown ? 'DOWN' : (st.gearInTransit ? 'TRANSIT' : 'UP')), gearFail ? 'bad' : (st.gearDown ? 'good' : (st.gearInTransit ? 'warn' : (st.agl / FT < 1500 && st.vs < -1 ? 'bad' : ''))));   // gear up is only a warning when descending low (not in a go-around climb)
    set('h-sb', st.speedbrake > 0.05 ? (st.onGround ? 'UP' : 'FLT') : (st.speedbrakeArmed ? 'ARMED' : 'DOWN'), st.speedbrakeArmed || st.speedbrake > 0.05 ? 'good' : '');
    set('h-brk', st.parkingBrake ? 'PARK' : st.brake > 0.05 ? `${Math.round(st.brake * 100)}%` : ['OFF', 'AB1', 'AB2', 'AB3', 'MAX', 'RTO'][st.autobrake], st.parkingBrake || st.brake > 0.05 ? 'warn' : '');
    set('h-trim', `${st.trim >= 0 ? 'NU' : 'ND'} ${Math.abs(st.trim).toFixed(1)}`);
    set('h-wind', `${String(Math.round(st.windDirDeg)).padStart(3, '0')}°/${Math.round(st.windKts)}kt`, '');
    set('h-xwind', `${Math.round(Math.abs(st.crosswind))}${st.crosswind > 0.5 ? 'R' : (st.crosswind < -0.5 ? 'L' : '')}`, Math.abs(st.crosswind) > 20 ? 'warn' : '');
    set('h-mouse', extra.pad ? 'CONTROLLER' : (extra.mouse ? 'YOKE ON (Esc)' : 'click to engage'), extra.pad || extra.mouse ? 'good' : '');
    this.el.stall.classList.toggle('hidden', !st.stallWarning);
    this.el.config.classList.toggle('hidden', !extra.configWarning);
    if (extra.configWarning) this.el.config.textContent = extra.configWarning;
    if (getScheme() === 'touch' || extra.headUp) this.updateHGS(st, extra);
  }

  /** The view shown: head-up readouts on every device, hidden when looking down at the panel. */
  setView(view, panel = false) {
    if (view === this._view && panel === this._panel) return;
    this._view = view; this._panel = panel;
    document.body.classList.toggle('view-hud', view === 'hud');
    document.body.classList.toggle('view-panel', panel);
  }

  /**
   * Where the ND view puts the ND ({ h, cx, cy }: its size and centre as fractions of the screen).
   * On a computer: centred, below the mode line, above the EFIS buttons and the readout strip. On a
   * phone: the largest square the touch controls leave free below the mode line (js/nd.js
   * ndViewLayout), with the speed and the altitude beside it and the EFIS buttons in the gap between
   * the rudder strip and the stick, where MAP is.
   */
  ndFrame(touch) {
    const W = window.innerWidth || 1, H = window.innerHeight || 1;
    const BAR = 48;
    if (!touch) {
      const top = 58, bottom = H - 64 - BAR - 10, size = Math.max(80, Math.min(bottom - top, 0.8 * H));
      this._ndBarAt = null;
      return { h: size / H, cx: 0.5, cy: (top + size / 2) / H };
    }
    const css = getComputedStyle(document.documentElement), px = (v) => parseFloat(css.getPropertyValue(v)) || 0;
    const obstacles = this.touchObstacles();
    // the EFIS buttons: in the bottom row, between the controls either side of the screen's middle
    const barT = H - px('--sab') - 8 - BAR, row = obstacles.filter((o) => o.t < barT + BAR && o.b > barT);
    const lo = Math.max(px('--sal') + 14, ...row.filter((o) => (o.l + o.r) / 2 < W / 2).map((o) => o.r + 6));
    const hi = Math.min(W - px('--sar') - 14, ...row.filter((o) => (o.l + o.r) / 2 >= W / 2).map((o) => o.l - 6), ...this.stickLeft(barT, BAR));
    this._ndBarAt = { x: (lo + hi) / 2, y: barT, room: hi - lo };
    // the speed and altitude columns' width, measured while they show (they are hidden during the move)
    const seen = Math.max($('g-spd').offsetWidth || 0, $('g-alt').offsetWidth || 0);
    if (seen) this._colW = seen;
    const col = this._colW || 80;
    // (8 px of room around the display for its bezel)
    const L = ndViewLayout({ W, top: px('--sat') + 34, bottom: barT - 12, maxSize: 0.8 * H, obstacles, cols: { w: col, h: 70, at: 0.38 }, gap: 12, left: px('--sal') + 22, right: W - px('--sar') - 22 })
      || { x: W / 2 - 60, y: px('--sat') + 34, size: 120 };
    return { h: L.size / H, cx: (L.x + L.size / 2) / W, cy: (L.y + L.size / 2) / H };
  }
  /** Fit the phone's PFD between the controls, including the active stick area. */
  pfdFrame() {
    const W=innerWidth,H=innerHeight,css=getComputedStyle(document.documentElement);
    const px=v=>parseFloat(css.getPropertyValue(v))||0,obstacles=this.touchObstacles(true);
    const stick=$('t-stick-zone').getBoundingClientRect();
    obstacles.push({l:stick.left,t:stick.top,r:stick.right,b:stick.bottom});
    const L=ndViewLayout({W,top:px('--sat')+42,bottom:H-px('--sab')-18,maxSize:.82*H,
      obstacles,gap:10,left:px('--sal')+22,right:W-px('--sar')-22})
      || {x:W/2-60,y:px('--sat')+42,size:120};
    return {h:L.size/H,cx:(L.x+L.size/2)/W,cy:(L.y+L.size/2)/H};
  }

  setPfdView(on,rect) {
    if(on!==this._pfdOn){this._pfdOn=on;document.body.classList.toggle('pfd-view',on);}
    if(!!rect!==this._pfdReady){this._pfdReady=!!rect;document.body.classList.toggle('pfd-ready',!!rect);}
    if(!rect){this._pfdKey='';return null;}
    const c=$('pfd-view'),dpr=Math.min(window.devicePixelRatio||1,3);
    const key=[rect.x,rect.y,rect.w,rect.h,dpr].map(v=>v.toFixed(2)).join(',');
    if(key!==this._pfdKey){
      this._pfdKey=key;
      Object.assign(c.style,{left:`${rect.x}px`,top:`${rect.y}px`,width:`${rect.w}px`,height:`${rect.h}px`});
      const w=Math.round(rect.w*dpr),h=Math.round(rect.h*dpr);
      if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
    }
    return {g:c.getContext('2d'),scale:c.width/512};
  }

  /** The flight deck's primary and navigation displays, docked along the bottom of the outside view. */
  setDock(on, pfd, nd) {
    if (on !== this._dockOn) { this._dockOn = on; this._dock = {}; document.body.classList.toggle('dock', on); }
    if (!on) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const [id, display] of [['dock-pfd', pfd], ['dock-nd', nd]]) {
      // (only when it has been drawn again, or the window has another size)
      const key = `${display.tex.version} ${window.innerWidth} ${window.innerHeight} ${dpr}`; if (this._dock[id] === key) continue; this._dock[id] = key;
      const source = display.canvas, c = $(id), size = Math.round(c.clientWidth * dpr);
      if (!size) continue;
      if (c.width !== size) c.width = c.height = size;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
      g.drawImage(source, 0, 0, size, size);
    }
  }

  /** The controls that an instrument view must leave accessible. */
  touchObstacles(includeMap = false) {
    const out = [];
    for (const e of document.querySelectorAll('#touch .tbtn, #t-lever-body, #t-rudder')) {
      if (e.id === 't-map' && !includeMap) continue;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push({ l: r.left, t: r.top, r: r.right, b: r.bottom });
    }
    return out;
  }
  /** The stick's area, if the EFIS buttons' row reaches it: its left edge. */
  stickLeft(y, h) {
    const z = document.getElementById('t-stick-zone'), r = z && z.getBoundingClientRect();
    return r && r.width > 0 && r.top < y + h && r.bottom > y ? [r.left - 6] : [];
  }

  /**
   * The ND view on the page: body.nd-view while the camera leans in (the head-up readouts wait),
   * body.nd-ready once it is there, with the sharp copy of the display over its 3D screen (`rect`,
   * CSS px), the EFIS buttons next to it and, on a phone, the speed and altitude either side.
   * Returns { g, scale, resized } to draw with, or null.
   */
  setNdView(on, rect, touch) {
    const b = document.body, ready = !!(on && rect);
    if (on !== this._ndOn) { this._ndOn = on; b.classList.toggle('nd-view', on); }
    if (ready !== this._ndReady) {
      this._ndReady = ready; b.classList.toggle('nd-ready', ready);
      if (!ready) { this._ndKey = ''; $('hgs').style.cssText = ''; }
    }
    if (!ready) return null;
    const c = $('nd-view'), dpr = window.devicePixelRatio || 1;
    const key = `${rect.x.toFixed(1)},${rect.y.toFixed(1)},${rect.w.toFixed(1)},${rect.h.toFixed(1)},${touch}`;
    let resized = false;
    if (key !== this._ndKey) {
      this._ndKey = key;
      Object.assign(c.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` });
      const bw = Math.round(rect.w * dpr), bh = Math.round(rect.h * dpr);
      if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh; }
      resized = true;
      const bar = $('efis-bar'), at = this._ndBarAt;
      // a narrow gap (the smallest phones) leaves out ✕: VIEW, which reads MAP, goes back too
      bar.classList.toggle('narrow', !!(touch && at && at.room < 190));
      if (touch && at) Object.assign(bar.style, { left: `${at.x}px`, top: `${at.y}px` });
      else Object.assign(bar.style, { left: `${rect.x + rect.w / 2}px`, top: `${rect.y + rect.h + 8}px` });
      if (touch) {
        // the speed on the left of the display, the altitude on its right, level with its centre
        const g = $('hgs'), col = Math.max($('g-spd').offsetWidth, $('g-alt').offsetWidth, 60) + 10;
        g.style.cssText = `left:${rect.x - col}px;top:${rect.y + rect.h * 0.38}px;width:${rect.w + 2 * col}px;height:${rect.h * 0.4}px;transform:none`;
      }
    }
    return { g: c.getContext('2d'), scale: c.width / 512, resized };
  }
  /** The EFIS buttons' readouts: the range shown and the mode. */
  setEfisBar(range, mode) {
    const t = `${range} NM`;
    if (this._efisR !== t) { this._efisR = t; $('efis-rng').textContent = t; }
    if (this._efisM !== mode) { this._efisM = mode; $('efis-mode').textContent = mode; }
  }

  /** The approach chart: shown or hidden. Returns its canvas when shown. */
  showChart(on) {
    const c = $('chart');
    if (!on) c.classList.remove('zoom');
    c.classList.toggle('hidden', !on);
    return on ? $('chart-canvas') : null;
  }

  /**
   * Touch devices: the head-up display (DOM writes only on change). The speed's target is a
   * take-off's while there is one (extra.target, js/game.js speedTarget), otherwise Vref + 5.
   */
  updateHGS(st, extra = {}) {
    const g = this.hgs, shown = this.hgsShown;
    const set = (id, txt, cls = '') => { const k = txt + '|' + cls; if (shown[id] === k) return; shown[id] = k; g[id].textContent = txt; g[id].className = (id === 'g-altv' || id === 'g-ias' ? 'g-box ' : '') + cls; };
    const pos = (key, el, prop, v) => { const txt = v.toFixed(1) + '%'; if (shown[key] !== txt) { shown[key] = txt; el.style[prop] = txt; } };
    const airborne = !st.onGround;
    const to = extra.target, target = st.vref + 5, dv = st.ias - target;
    const speed = !airborne ? '' : to ? (st.ias < to.lo || st.ias > to.hi ? 'warn' : 'good') : st.flapIndex >= 4 ? (Math.abs(dv) < 6 ? 'good' : (dv > 12 || dv < -6 ? 'warn' : '')) : '';
    set('g-ias', String(Math.round(st.ias)), st.stallWarning ? 'bad' : speed);
    set('g-tgt', to ? to.text : airborne ? `REF+5 ${Math.round(target)}` : '');
    set('g-n1', `N1 ${Math.round(st.n1[0] * 100)}${st.reverser > 0.5 ? ' REV' : ''}`, st.reverser > 0.5 ? 'warn' : '');
    set('g-altv', String(Math.round(st.alt / FT / 10) * 10));
    set('g-ra', st.agl / FT < 2500 ? `RA ${Math.round(st.agl / FT)}` : '', st.agl / FT < 100 ? 'warn' : '');
    const vs = Math.round(st.vs / 0.00508 / 10) * 10;
    set('g-vs', `V/S ${vs > 0 ? '+' : ''}${vs}`, vs < -1000 ? 'bad' : '');
    set('g-wind', `W ${String(Math.round(st.windDirDeg)).padStart(3, '0')}/${Math.round(st.windKts)}`);
    // ILS 27 (js/nav.js): diamonds on the same scales as the PFD (1° localizer, 0.35° glideslope per
    // dot), each only where its signal is received
    const R = st.ils || {}, loc = airborne && R.locValid, gsOk = airborne && R.gsValid;
    const cls = (loc ? 'loc ' : '') + (gsOk ? 'gs ' : '') + (extra.fd ? 'fd' : '');
    if (shown.hgsCls !== cls) { shown.hgsCls = cls; g.hgs.className = cls; }
    const dots = (dev, full) => Math.max(-2.5, Math.min(2.5, dev / full));
    if (gsOk) pos('gs', g.gsDia, 'top', 50 + dots(R.gsDev, 0.35) * 20);        // above the glideslope: diamond low
    if (loc) pos('loc', g.locDia, 'left', 50 + dots(-R.locDev, 1.0) * 20);    // right of the centreline: diamond left
    if (extra.fd) {
      const fp = Math.max(-40, Math.min(40, (extra.fd.pitch - st.pitch) / DEG * 5));
      const fr = Math.max(-40, Math.min(40, (extra.fd.roll - st.roll) / DEG * 2));
      const tp = `translateY(${(-fp).toFixed(1)}px)`, tr = `translateX(${fr.toFixed(1)}px)`;
      if (shown.fdh !== tp) { shown.fdh = tp; g.fdh.style.transform = tp; }
      if (shown.fdv !== tr) { shown.fdv = tr; g.fdv.style.transform = tr; }
    }
  }

  /** The overhead panel page: built once from the panel's description (js/systems.js PANEL). */
  buildSystems(panel) {
    const root = $('sys-groups'); root.innerHTML = ''; this.sysButtons = {};
    for (const group of panel) {
      const box = document.createElement('div'); box.className = 'sys-group'; box.innerHTML = `<h4>${group.group}</h4>`;
      const row = document.createElement('div'); row.className = 'sys-row';
      for (const sw of group.switches) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'sys-sw'; b.dataset.sw = sw.id;
        b.innerHTML = `<b>${sw.label}</b><i></i><small></small>`;
        b.addEventListener('click', () => { b.blur(); if (this.onSystemSwitch) this.onSystemSwitch(sw.id); });
        row.appendChild(b); this.sysButtons[sw.id] = b;
      }
      box.appendChild(row); root.appendChild(box);
    }
  }
  showSystems(on) { $('systems').classList.toggle('hidden', !on); }
  setPanelButton(on) { $('btn-panel').classList.toggle('hidden', !on); }
  /** @param m Game.panelModel(): positions, lights, gauges, checklists */
  updateSystems(m) {
    if (!m || !this.sysButtons) return;
    for (const [id, b] of Object.entries(this.sysButtons)) {
      const pos = m.positions[id], light = m.lights[id], on = pos !== 'OFF' && pos !== 'CUTOFF';
      const key = `${pos}|${light ? light.text + light.kind : ''}`;
      if (b.dataset.k === key) continue; b.dataset.k = key;
      b.classList.toggle('on', on); b.children[1].textContent = pos; b.children[2].textContent = light ? light.text : ''; b.children[2].className = light ? light.kind : '';
    }
    const g = m.gauges, e = g.engines, n = (v, d = 0) => v.toFixed(d).padStart(5);
    $('sys-source').textContent = `AC: ${g.source}`;
    const text = `          ENG 1   ENG 2\nN1 %     ${n(e[0].n1, 1)}   ${n(e[1].n1, 1)}\nN2 %     ${n(e[0].n2, 1)}   ${n(e[1].n2, 1)}\nEGT °C   ${n(e[0].egt)}   ${n(e[1].egt)}\n\nAPU      ${n(g.apuRpm)} %  EGT ${n(g.apuEgt)}\nDUCT     ${n(g.duct)} psi\nHYD A    ${n(g.hydA)} psi\nHYD B    ${n(g.hydB)} psi\nCABIN    ${n(g.cabinFt)} ft  ${g.cabinDiff.toFixed(1)} psi${g.fuel === null || g.fuel === undefined ? '' : `\nFUEL     ${n(g.fuel)} kg  ${(g.fuelFlow * 3600 / 1000).toFixed(1)} t/h`}`;
    if ($('sys-gauges').textContent !== text) $('sys-gauges').textContent = text;
    const html = m.lists.map((l, k) => `<div class="sys-list${k === m.current ? ' current' : ''}"><h4>${l.title}</h4>${l.items.map((i, j) => `<div class="${i.done ? 'done' : 'todo' + (k === m.current && j === l.items.findIndex((x) => !x.done) ? ' first' : '')}">${i.done ? '✔' : '○'} ${i.text}</div>`).join('')}</div>`).join('');
    if (this._sysLists !== html) { this._sysLists = html; $('sys-lists').innerHTML = html; }
  }

  /** The departure's next step as a button (js/game.js departureStep), or none. */
  setStep(label) { const e = $('btn-step'); e.textContent = label ? `▸ ${label}` : ''; e.classList.toggle('hidden', !label); }
  /** What is being said on the radio: who, and the words ('' to clear). */
  setRadio(who, text = '', kind = '') {
    const e = $('radio'); e.classList.toggle('hidden', !who); document.body.classList.toggle('on-air', !!who);
    if (!who) return;
    e.className = kind; e.firstElementChild.textContent = who; e.lastElementChild.textContent = text;
  }
  setModeMessage(text, cls = '') { const e = this.el.modeMsg; const t = controlsText(text); if (e.textContent !== t) e.textContent = t; e.className = cls; }
  /** Checklist overlay (training mode; js/game.js checklist): [{ text, done }] or null to hide. */
  setChecklist(items) { const e = this.el.checklist; if (!items) { e.classList.add('hidden'); return; } e.classList.remove('hidden'); const html = items.map((c) => `<div class="${c.done ? 'done' : 'todo'}">${c.done ? '✓' : '□'} ${c.text}</div>`).join(''); if (e.innerHTML !== html) e.innerHTML = html; }
  setInstructor(text) { const e = this.el.instructor; if (!text) { e.classList.add('hidden'); this._instr = ''; return; } e.classList.remove('hidden'); const h = controlsHtml(text); if (this._instr !== h) { this._instr = h; e.innerHTML = h; } }
  /** The sound waits for a tap, click or key (a controller in use cannot start it). */
  setSoundHint(on) { const e = document.getElementById('sound-hint'); e.textContent = on ? (getScheme() === 'touch' ? '🔇 Tap the screen for sound' : '🔇 Click or press a key for sound') : ''; e.classList.toggle('hidden', !on); }
  setCaption(text, kind) { const e = this.el.caption; if (!text) { e.classList.remove('show'); return; } e.textContent = text; e.className = 'show ' + (kind === 'warning' ? 'warning' : (kind === 'caution' ? 'caution' : 'info')); }
  flash(strength = 1) { const e = this.el.crashFlash; e.style.transition = 'none'; e.style.opacity = String(Math.min(1, strength)); requestAnimationFrame(() => { e.style.transition = 'opacity 1.2s'; e.style.opacity = '0'; }); }
  setRain(on) { this.el.rain.style.opacity = '0'; void on; }

  // ---- Flight School ----------------------------------------------------------
  /** @param steps the pages to show (the approach's by default; a departure's from the gate or the runway) */
  showSchool(getAnchor, onLook, steps = SCHOOL_STEPS) {
    this.schoolSteps = steps;
    this.getAnchor = getAnchor;
    this.onLook = onLook;
    this.schoolIndex = 0;
    this.show('school', true);
    this.renderSchool();
  }
  schoolStep(d) {
    this.schoolIndex += d;
    if (this.schoolIndex >= this.schoolSteps.length) { this.hideSchool(false); return; }
    if (this.schoolIndex < 0) this.schoolIndex = 0;
    this.renderSchool();
  }
  renderSchool() {
    const s = schoolPage(this.schoolSteps[this.schoolIndex]);
    $('school-step').textContent = `${this.schoolIndex + 1} / ${this.schoolSteps.length}`;
    $('school-title').textContent = s.title;
    $('school-body').innerHTML = s.body;
    $('school-back').disabled = this.schoolIndex === 0;
    $('school-next').textContent = this.schoolIndex === this.schoolSteps.length - 1 ? 'Start flying' : 'Next';
    if (this.onLook) this.onLook(s.look || 0);
    this.updateSchoolHighlight();
  }
  updateSchoolHighlight() {
    if (this.el.school.classList.contains('hidden') || !this.getAnchor) return;
    const s = schoolPage(this.schoolSteps[this.schoolIndex]);
    const h = $('school-highlight');
    let box = null;
    if (s.anchor[0] === '#') {
      // a page element (touch controls, head-up display): frame it with a little margin
      const el = document.querySelector(s.anchor), r = el && el.getBoundingClientRect();
      if (r && r.width > 0) box = { x: r.left - 6, y: r.top - 6, w: r.width + 12, h: r.height + 12 };
    } else {
      const a = this.getAnchor(s.anchor);
      if (a) { const size = a.size || 150; box = { x: a.x - size / 2, y: a.y - size / 2, w: size, h: size * (a.aspect || 1) }; }
    }
    if (!box) { h.style.display = 'none'; return; }
    h.style.display = 'block';
    h.style.left = `${box.x}px`; h.style.top = `${box.y}px`; h.style.width = `${box.w}px`; h.style.height = `${box.h}px`;
    // keep the card away from the highlight
    $('school-card').classList.toggle('left', box.x + box.w / 2 > window.innerWidth * 0.55);
  }
  hideSchool(skipped) { this.show('school', false); this.onSchoolDone && this.onSchoolDone(skipped); }

  // ---- results ---------------------------------------------------------------
  /** The results screen; drawMap(ctx) paints the debrief map on its canvas. */
  /** The replay is playing: the results give way to it, with a note on how to return. */
  setReplay(on, available = true) {
    document.body.classList.toggle('replay', on);
    $('btn-replay').hidden = !available;
  }

  /**
   * @param log what the logbook says of the flight just flown ({ n, lines, kept }, js/logbook.js; null: a demo)
   * @param past a flight of the logbook looked at again: the line that says which
   */
  showResults(res, drawMap = null, { log = null, past = '' } = {}) {
    $('results').classList.toggle('past', !!past);
    const L = $('res-log'), line = (text, cls = '') => { const d = document.createElement('div'); d.className = cls; d.textContent = text; return d; };
    if (past) L.replaceChildren(line(past));
    else if (log) L.replaceChildren(...log.lines.map((l) => line(l.text, l.best ? 'best' : '')), line(`Flight ${log.n} in your logbook${log.kept ? '' : ', which this browser is not keeping: save a copy'}`));
    else L.replaceChildren(line('A flight that began as a demo is not logged.'));
    const o = $('res-outcome'); o.textContent = fmtOutcome(res.outcome); o.className = res.success ? 'ok' : 'fail';
    $('res-headline').textContent = res.headline;
    $('res-score').innerHTML = `${res.score} <small>/ 100 — grade ${res.grade}</small>`;
    const t = $('res-table'); t.innerHTML = '';
    for (const it of res.items) {
      const tr = document.createElement('tr'); tr.className = it.ok ? '' : 'bad';
      tr.innerHTML = '<td><b></b><br><span class="note"></span></td><td class="note"></td><td class="pts"></td>';
      tr.querySelector('b').textContent = it.label; tr.querySelector('span').textContent = it.value;   // (as text: a kept debrief may come from a file)
      tr.cells[1].textContent = it.note; tr.cells[2].textContent = it.max ? `${it.points} / ${it.max}` : '';
      t.appendChild(tr);
    }
    if (drawMap) drawMap($('res-map').getContext('2d'));
    // a take-off's debrief: its own legend, and the replay is of the take-off
    const to = !!res.takeoff;
    $('lg-air').textContent = to ? 'in the air' : res.wholeFlight ? 'take-off and approach' : 'approach'; $('lg-ga').style.display = to ? 'none' : ''; $('lg-ga').textContent = res.wholeFlight ? 'circuit' : 'go-around and circuit';
    const end = res.taxiIn && res.taxiIn.score !== null ? 'gate' : 'stop';
    $('lg-marks').textContent = to ? '■ lift-off, end' : res.wholeFlight ? `■ lift-off, ${end} · ▲ go-around · ● touchdown` : `▲ go-around · ● touchdown · ■ ${end}`;
    $('btn-replay').textContent = to ? 'Watch the take-off' : 'Watch the landing';
    const n = $('res-notes'); n.innerHTML = '';
    for (const note of res.notes) { const d = document.createElement('div'); d.textContent = note; n.appendChild(d); }
    this.show('results', true);
  }
}
