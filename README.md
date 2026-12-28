# Boeing 737-800 Flight Simulator

**Play it in the browser: https://ilnurgadelshin.github.io/flight-landing-game/**

A browser-based flight simulator for the Boeing 737-800, from the gate to the
take-off and from the final approach to the landing,
built with plain HTML/CSS/JavaScript, [Three.js](https://threejs.org) for the
3D world and cockpit, and [cannon-es](https://github.com/pmndrs/cannon-es) as
the rigid-body physics engine. No build step, no server-side code.

You sit in the captain's seat at a fictional airport, Westhaven International,
or in the Alps, between the real mountains and over the real city of Innsbruck.
A departure starts at the gate (pushback, engine start, taxi) or lined up on
the runway, and the take-off is graded; it can carry on round the circuit to a
landing, and from the gate back to the gate. An arrival starts on final
approach to runway 27 or 09, whichever the wind gives: you fly the ILS down a 3° glideslope, flare, touch down
in the touchdown zone and stop the aircraft, and the landing is graded; you can
go on and taxi to the gate. Both are flown in clear weather, a strong tailwind,
a heavy crosswind or a severe storm with 900 m visibility, and mistakes have
consequences: tail strikes, hard landings, gear collapse, belly landings,
runway excursions and overruns are all simulated.

## Two places to fly

The menu's switch beside "What to fly" chooses the place: **Westhaven**, an invented airport in open country, or **the
Alps**, the same runway in the valley of the Inn at Innsbruck. The page begins anew with the other land (only one is ever
loaded) and remembers the choice on the device; `?place=alps` or `?place=westhaven` in the address goes before it
(`js/place.js`). If the Alps cannot be loaded, it is Westhaven, with a word on it in the menu.

In the Alps the menu has two choices more: **Winter**, with any weather (snow on the land, the roofs and the woods, the
runway and the streets cleared, a low sun; the storm brings snowfall), and **Morning fog** beside Sunset and Night (the sun
low in the east, mist on the valley's floor that the mountains stand out of, the airfield's lamps turned up). The address can
ask for them: `?place=alps&winter`, `&morning`. They change what is seen, not how the aircraft flies; the logbook notes them.

Between mountains the ways are the valley's own (`js/alps/route.js`), worked out on its real heights:

- **One lands to the west**, on runway 27. North and west of the airport are walls of 6,000 ft.
- **The long approach** comes up the valley from the north-east, from 23 nm and 6,000 ft, round its bend and on to the final.
- **A go-around** turns left over the city at 1,000 ft, goes back down the valley at 4,000 ft and turns right on to another
  approach 13 nm out. The turns are flown with 30° of bank and the first climb with full thrust, 160 kt held with the nose.
  The controllers' headings allow for the wind.
- **A take-off that comes back to land** leaves to the west and flies the same way round. **One that does not** leaves to
  the east, down the valley, and only there an engine can be made to fail: on one there is no way out to the west.
- **The autopilot** switched on during a climb takes the heading that has just been given: straight on is a mountain.

The chart shows the land by its height, the map display the way round, and the radio says Innsbruck, with a recording for
every heading a wind may ask for. Heights are over the airport (the real one lies 1,900 ft up). The land and the houses are
real; the airport's layout and all procedures are invented: not for navigation.

`test/alps-ways.test.mjs` flies all of it in every weather, by the autoland and by the player's autopilot on the controllers'
headings (at least 500 ft over the highest land within 700 m, 400 ft in a heavy aircraft, and never a word from the ground proximity warning; `SEED=n` for
other gusts); `test/alps.test.mjs` checks the land, the charts and the radio, `test/alps.mjs` and `test/alps-seasons.mjs` the picture and `test/place.mjs`
the menu's choice, in a browser.

## Project goal

The aim is a realistic, interactive simulator of the parts of an airliner
flight that its pilots fly by hand, the departure and the arrival, playable on
an ordinary laptop, phone or tablet:

- **Realistic heavy-airliner handling.** A 62-tonne aircraft with the 737-800's
  mass, inertia, flap schedule and engines: slow to respond, energy that has to
  be managed with thrust and pitch, a rotation that can strike the tail, a real
  flare, and ground handling from the tiller's tight turns to a roll-out that
  weathervanes in a crosswind.
- **Real procedures.** Pushback, engine start, taxi and take-off as a crew does
  them, cleared by controllers on the radio, from one control for each step to a cold and dark aircraft and its
  overhead panel; V-speeds, calls, a rejected take-off and an engine failure.
- **Conditions that change the physics, not just the scenery.** Each scenario
  sets the wind, gusts, turbulence, visibility, cloud, rain and runway friction
  that the flight model and the tyres actually use.
- **Consequences.** On a take-off the configuration, centreline, rotation, climb
  and clean-up are graded; on a landing the touchdown point, sink rate,
  centreline, speed, alignment, configuration and stopping. Getting it wrong
  ends in a tail strike, a hard landing, a collapsed gear, a belly landing, an
  excursion, an overrun or a crash.
- **A believable flight deck.** A first-person 737 cockpit with working
  displays, levers and warnings, a runway with ICAO markings, approach lights
  and a PAPI computed from the pilot's eye, weather and night lighting.
- **Accessible.** Laptop keyboard and mouse controls, game controllers, on-screen
  touch controls, tilt steering and a head-up display on phones and tablets, a
  skippable Flight School that
  walks through every instrument and control, instructor hints and a flight
  director.
- **Verified by playing it.** Frame-rate-independent physics, automated test
  suites, and scripted playtests that fly every scenario the way a new player
  would, with the findings fixed and replayed (see
  [Testing](#testing) and `test/PLAYTEST-FINDINGS.md`).

The graphics are being brought up to date step by step: [the plan](docs/VISUAL-PLAN.md).

## Running it

The game uses ES modules, so it must be served over HTTP (browsers block
module imports from `file://`). Any static server works:

```bash
npm start                      # http-server on http://localhost:8080
# or
python3 -m http.server 8080
```

Then open `http://localhost:8080` in a current Chrome, Edge, Firefox or Safari.
On a phone or tablet, open the same address (or the live link) and hold the
device in landscape; see [Phones and tablets](#controls-phones-and-tablets-landscape).
Everything (Three.js, cannon-es) is vendored in `vendor/`, so it also works
offline and can be hosted on any static host.

### GitHub Pages

The live site is served from the `gh-pages` branch, which holds only the game
files (`index.html`, `manifest.webmanifest`, `assets/`, `audio/`, `css/`, `icons/`, `js/`, `vendor/`) and an empty `.nojekyll` so
GitHub serves them as-is. All asset paths are relative, so the game runs from
the `/flight-landing-game/` sub-path unchanged. To publish the current `main`:

```bash
git fetch origin gh-pages
git worktree add ../flight-landing-game-site gh-pages
rm -rf ../flight-landing-game-site/assets ../flight-landing-game-site/audio ../flight-landing-game-site/css ../flight-landing-game-site/icons ../flight-landing-game-site/js ../flight-landing-game-site/vendor
cp -R index.html manifest.webmanifest assets audio css icons js vendor ../flight-landing-game-site/
git -C ../flight-landing-game-site add -A
git -C ../flight-landing-game-site commit -m "Publish main $(git rev-parse --short HEAD)"
git -C ../flight-landing-game-site push origin gh-pages
git worktree remove ../flight-landing-game-site
```

GitHub rebuilds the site within a minute or two of the push ("pages build and
deployment" in the Actions tab).

## How to play

1. Pick **what to fly**: a departure (at the gate, or lined up on the runway)
   or an arrival (4 nm short final fully configured, 10 nm standard final, or
   a 26 nm full approach). A departure has its own choices beside it: the
   procedures, whether to fly the circuit and land, the weight and an engine
   failure. An arrival has one: stop on the runway, or taxi to the gate.
2. Pick the **weather**, and how to fly it: a **check ride** (no hints,
   graded) or **Flight School** (guided onboarding, instructor hints and a
   flight director, clear weather). Or watch it flown first: **Watch a
   departure demo** or **Watch an autoland demo**, whichever you picked. Any
   flight control takes over from a demo.

**A departure**

1. At the gate one control takes each step (`U`, or the button on the screen):
   the pushback, the engines, the parking brake. Then taxi along the magenta
   line, 15 kt on the straights and 8 kt in the turns.
2. On the runway, set what the message names: flaps 5, the trim, the autobrake
   at RTO. Take-off thrust (`T`), straight down the centreline with the rudder.
3. At "rotate" pull smoothly, 2 to 3° a second towards 15°. Positive rate: gear
   up. Hold V2 + 10 to 25 with pitch.
4. At 1,000 ft lower the nose and bring the flaps up as the speed builds; at
   1,500 ft set climb thrust. The take-off ends at 3,000 ft, or goes on round
   the circuit to the approach, and from the gate back to it: leave the runway
   at the exit given, follow the line, stop as the display on the terminal
   counts down to zero, parking brake, engines off.
5. An engine fails? Before V1 close the levers and stop. After it, rudder
   towards the live engine, and go.

**An arrival**

1. Fly the ILS: keep the magenta localizer and glideslope diamonds centred,
   the airspeed at Vref + 5 (147 kts with flaps 30), and the PAPI showing two
   white and two red lights. In strong or gusty wind, add half the steady
   headwind plus the full gust, up to Vref + 20. Keep the gust part to
   touchdown. In turbulence, don't chase the airspeed: set the thrust and
   correct only the speed trend.
2. Configure on the way down: flaps 5 → 15 → 30, gear down at glideslope
   intercept, arm the speedbrakes, set the autobrake.
3. Below 100 ft, hold the approach attitude: the glideslope is too sensitive
   to chase that low, and in gusts the nose should not chase the vertical
   speed either. At "thirty" raise the nose 2–3°, close the throttles, touch
   down in the touchdown zone, max reverse, brakes; at 60 kts reverse idle,
   stow by taxi speed, stop. If a gust balloons
   you in the flare, hold the attitude and add a little thrust. Never push
   the nose down to regain the runway.
4. Not stable below 500 ft? **Go around**: TOGA, pitch up, gear up, flaps 15,
   then follow the vectors round to another approach, or reposition on final.

### Views

Both views are first-person, from the captain's eye point, with different
framing for the cockpit and head-up display. The choice is remembered on the device.

- **Cockpit**: the 737 flight deck around you, with its displays and levers.
  With a keyboard or controller the view looks out over the glareshield (6° down,
  a 50° lens), so the world fills most of the screen. The captain's primary flight
  and navigation displays are docked along the bottom, drawn from the same live
  instruments. Hold `L` to tilt down to the full panel and the pedestal with the
  original framing; Flight School keeps that framing too.
  The panel look tilts down to the displays and the pedestal on a tablet.
  On a short landscape touch screen, the forward view uses a closer lens and higher
  gaze for landing. Tap **VIEW** once for **PANEL**: it enlarges the captain's primary
  flight display between the touch controls, drawing its live instruments at the
  screen's resolution. Tap again for head-up, then again to return to the cockpit.
  The radio-altitude readout is emphasized in the forward phone view. Views never
  change automatically during the flare.
- **Head-up** (`C`, **VIEW**, or the controller's right stick press): the
  flight deck is hidden and a head-up display is drawn over the outside world,
  like X-Plane's "forward with HUD" or a 737 flown on its head-up guidance
  system (HGS). It suits phones, where the flight deck takes half the screen,
  and it is lighter to draw.

After a flight, **Watch the landing** on the results screen replays the last
minute from a camera on the grass beside the touchdown point: the recorded
position and attitude (ten samples a second) flown by the apron's 737 model. The engines,
the roll and the touchdown are heard from the camera, quieter with distance, and the main
wheels leave a puff of tyre smoke. Any
key, click or tap returns to the results. It needs the scenery's airliner model, so
the button is hidden if that has not loaded. The flight is also written down in
[the logbook](#the-logbook), where its debrief can be opened again.

The head-up display's symbols are conformal: each is drawn where it lies in
the world.

- **Horizon line**, with heading marks, and a **pitch ladder** every 5°
  (dashed below the horizon).
- **Aircraft reference** (the small gull wing): where the nose points.
- **Flight path marker** (the circle with wings): where the aircraft is
  actually going, including the wind's drift. To land, put it on the
  touchdown zone and keep it there.
- **−3° line**: on a normal approach the flight path marker sits on it.
- **Speed error tape** on the marker's left wing, in the landing
  configuration. It rises when fast and hangs below when slow; full length is
  15 kt. The **acceleration caret** beside it sits level with the wing when
  the speed is steady.
- **Runway outline** on the approach, useful in fog or rain.
- **Guidance cue** (Flight School's flight director): fly the marker into the
  circle.
- **FLARE** below 50 ft.

The speed, altitude, radio altitude, vertical speed, wind and ILS scales are
shown at the sides, as on a phone. The display leaves the view when you look
away. Flight School always shows the cockpit, because its pages point at the
flight deck.

### Controls (laptop keyboard + mouse)

| Control | Keys |
| --- | --- |
| Pitch | `↑` / `↓` (or mouse yoke: click the window to engage, `Esc` to release) |
| Roll | `←` / `→` (or mouse yoke) |
| Rudder / nose-wheel steering | `A` / `D` — essential for crosswind landings |
| Throttle | `W` up / `S` down · `T` = TOGA (go-around thrust) |
| Autothrottle (optional) | `Q` engages / disconnects it; moving the thrust levers also disconnects it |
| Autopilot (optional, from 400 ft) | `Z` or the **A/P** button switches it on and off · `1` `2` speed · `3` `4` heading · `5` `6` altitude · `7` approach (follow the ILS) · `8` set what the controllers asked for. An arrow key or the mouse yoke takes over |
| Flaps | `F` extend one notch · `V` retract one notch |
| Landing gear | `G` |
| Speedbrakes / spoilers | `Space` extend/retract · `X` arm for automatic deployment at touchdown |
| Wheel brakes | `B` (hold) · `N` cycles the autobrake OFF/1/2/3/MAX. Braking with `B` after touchdown disarms the autobrake |
| Thrust reversers | `R` on the ground, with the thrust levers at idle, selects reverse: held, max reverse; let go, reverse idle (it stays selected). `W` stows it (that press adds no thrust). In the air the reverse levers are locked |
| Trim | `[` / `]` or `PageUp` / `PageDown` (a trim follow-up also runs the stabiliser after a sustained input) |
| Look down at the pedestal | `L` (hold) · right-mouse drag to look around |
| View: cockpit / head-up | `C` |
| Navigation display: range, mode | `,` / `.` shorter / longer range · `K` MAP → APP → PLN |
| ND view: lean in to the navigation display (from either view) | `J` · its buttons (or `,` `.` `K`) set the range and mode · `J`, ✕ or `C` goes back |
| Approach chart | `E` (also in the pause menu) · `Esc` closes it |
| Reposition on final (after a go-around) | `Backspace` |
| From the gate: the next step (pushback, engine start, release the parking brake) | `U`, or the button under the message |
| Parking brake (on the ground) | `Y` |
| Overhead panel page (the full procedures) | `O` |
| Take-off thrust (on the ground) / rating TO, TO-1, TO-2 (before the roll) | `T` / `Q` |
| Autobrake RTO (on the ground before a flight) | `N` |
| Pause / Flight School / menu | `P` / `H` / `Esc` |

The pitch axis defaults to "game style" (up arrow / mouse up = nose up). Tick
*Pilot-style pitch* in the menu for the yoke convention (push forward = nose
down).

### Controls (game controller)

Xbox, PlayStation, Switch Pro and most Bluetooth controllers are read through
the browser's Gamepad API, which Chrome, Edge, Firefox and Safari provide on
desktop and on phones (the automated tests run in Chromium with a simulated
controller). Connect one and press any of its buttons: browsers only reveal a
controller once it has been used. The
layout follows Microsoft Flight Simulator's default controller scheme. The
table uses Xbox names; PlayStation and Switch controllers are worded with their
own buttons throughout the game.

| Control | Controller |
| --- | --- |
| Pitch and roll | Left stick (stick up = nose up; tick *Pilot-style pitch* for push forward = nose down) |
| Rudder / nose-wheel steering | LT / RT, analog |
| Thrust | A (more) / B (less), held |
| Thrust reversers | On the ground at idle, keep holding B: reverse is selected, max reverse while B is held, reverse idle once it is let go. It stays until A |
| Wheel brakes | X (hold) |
| Landing gear | Y |
| Flaps | LB up / RB down |
| Speedbrakes | D-pad →: tap to arm, hold to extend / retract |
| Autobrake | D-pad ← (tap) cycles OFF/1/2/3/MAX |
| Autothrottle (optional) | D-pad ← held 0.6 s engages / disconnects it; A or B (thrust) also disconnects it |
| Autopilot (optional, from 400 ft) | Right stick pressed for 0.6 s switches it on and off. While it is on: LT / RT heading, D-pad ↑ / ↓ altitude, X sets what the controllers asked for (the approach too), and the left stick takes over |
| Trim | D-pad ↑ nose down / ↓ nose up |
| TO/GA | View; pressed again during the go-around, it puts you back on final |
| Look around / views | Right stick (lets go straight ahead) · tap its press for the next view: cockpit → panel → head-up |
| Navigation display | Left stick press: tap for the next range, hold for the next mode (MAP → APP → PLN). In the head-up view it first leans in to the ND (the ND view); the right stick press goes back |
| Approach chart | Y in the pause menu; A, B or Y closes it |
| Pause, menus | Menu: start the approach from the menu, pause and resume, skip Flight School, fly again. In menus A confirms and B goes back; in Flight School A / B turn the pages |

- **Switching devices.** The controller is in use from its first press until a
  key, the mouse or a touch is used; the hints and Flight School follow the
  device in use.
- **Held buttons.** A button still held from the press that starts or resumes a
  flight does nothing until it is released, so the A that resumes does not also
  add thrust.
- **Unplugging.** Unplugging the controller mid-flight pauses the game.
- **Rumble** (Chrome and Edge, and Safari on a Mac): the controller rumbles for
  the gear locking down, the touchdown (harder for a harder landing), a crash and
  the stick shaker. *Vibration* in the menu turns it off.
- **Phones.** With a controller in use, the touch controls are hidden and the
  head-up display stays. Tilt steering, if it is on, waits while the controller
  is in use, so a phone tilted in a controller clip does not fly the aircraft.
- **iPhone and iPad** (a PS5 DualSense, PS4, Xbox, Switch Pro or MFi controller
  paired in Bluetooth settings). Safari reports these controllers in the
  standard layout, and the PlayStation ones are worded with their own buttons
  (✕ ○ □ △, Options, Create). The controller's first press counts as a tap in
  Safari. It starts the sound and keeps the screen awake while a controller is
  connected, so the game can be played without touching the screen. After a
  phone call or a trip to another app, the sound needs a tap on the screen,
  and the game says so. There is no rumble: Safari supports it only on a Mac.
  Safari keeps the PS button from iOS, and the game gives it nothing to do.
  Controllers do not work in Lockdown Mode.
- **Joysticks with their own layout.** They fly pitch and roll with their stick;
  use the keyboard for the rest.

### Controls (phones and tablets, landscape)

On a touch screen the game shows on-screen controls and a head-up display
instead of the keyboard hints and the readout strip. The layout follows mobile
flight simulators and RC transmitters: a self-centring stick for one thumb, a
thrust lever that stays where it is left for the other.

| Control | Touch |
| --- | --- |
| Pitch and roll | **Stick** (right thumb): it appears where the thumb lands in the lower right and springs back to centre when released. The aircraft then holds its attitude and trims itself. Stick up = nose up (tick *Pilot-style pitch* for stick up = nose down). Or tick **Tilt to fly** (below) |
| Thrust | **Thrust lever** at the left edge: drag it, and it stays where you leave it. **TO/GA** on top (beside it on short screens) gives go-around thrust. **A/T** beside the lever, above the rudder strip, engages the autothrottle and shows its mode; dragging the lever disconnects it |
| Thrust reversers | On the ground, pull the lever down past idle into **REV**: max reverse while you hold it, reverse idle once you let go (the handle reads IDLE). It stays there until you push it back up |
| Autopilot | **A/P** above the rudder strip, once you are in the air. While it flies, its panel stands where the stick was: **−** and **+** for speed, heading and altitude (hold to go on), **APP** to follow the ILS, **ATC** to set what the controllers asked for. **A/P** again gives you the stick back |
| Rudder / nose-wheel steering | **RUDDER** strip next to the lever; springs back to centre |
| Gear, flaps, speedbrakes, autobrake | **GEAR**, **FLAPS − / +**, **ARM** and **EXT** (speedbrakes), **A/BRK** buttons at the top left. Each shows its current setting |
| Wheel brakes | **BRAKE** (hold): appears on the ground, above the stick's area |
| Reposition on final | **REPOSITION**: appears during a go-around |
| Look around / views | Drag on the windshield (lets go straight ahead) · **VIEW** steps cockpit → panel → head-up, and names the one shown |
| Navigation display | **MAP** (above the rudder on short screens) leans in to the flight deck's ND, from the cockpit or the head-up view: the ND fills the space between the controls, the speed and the altitude beside it. **−** / **+** set its range and the mode button (MAP, APP, PLN) its mode, in the bottom row. **✕** or **VIEW** (it reads MAP) goes back |
| Approach chart | **❚❚**, then **Approach chart**. A tap zooms it to full size (then drag to move it); **✕** closes it |
| Pause / Flight School | **❚❚** / **?** at the top right |

The head-up display in the windshield shows what is needed to land: speed
against Vref + 5, N1, altitude, radio altitude, vertical speed, wind, the
localizer and glideslope diamonds, and the flight director in Flight School.
Flight School and the instructor hints name the touch controls instead of keys,
and highlight them.

On short landscape touch screens, the cockpit uses a closer lens so the windshield
and instruments are larger. Its speed and altitude readouts sit above the autopilot
panel. **VIEW → PANEL** centers the flight instruments and pedestal and hides the
floating readouts. **MAP** moves above the rudder to clear the primary displays;
the map and head-up views keep their dedicated framing and readout layouts.

**Short screens.** In landscape, Safari's address and tab bars leave an
iPhone's page only 265–330 px tall (Chrome on Android about 300). When the
full layout does not fit, a compact one takes over. The gear, autobrake,
flaps and speedbrake buttons sit in two rows of three, and TO/GA moves beside
the thrust lever, above the rudder strip, with A/T above it. The lever takes the height that is
left. Added to the Home Screen, the game has the whole screen. On short
screens the menu and results scroll.

### Tilt to fly

Tick **Tilt to fly** in the menu to steer by tilting the phone, as in mobile
flight simulators. Both thumbs are then free for the thrust lever, the rudder
and the buttons, which helps in a crosswind flare.

- **Pitch.** Tip the top edge towards you to raise the nose (like pulling a
  yoke), away to lower it. The pilot-style option does not reverse this.
- **Roll.** Lower the left or right side to bank that way.
- **Level.** The way you hold the phone when a flight starts or resumes counts
  as level. **CENTER**, where the stick was, makes the way you hold it now
  level. The stick's circle shows your tilt from level.
- **Sensitivity.** 20° of tilt is full nose up or down; 25° is full bank.
- **Permission and fallback.** iPhones (and recent Chrome) ask for motion access
  when you tick the option or tap Start. If access is declined or the device has
  no motion sensor, the option switches itself off, says why, and the stick
  stays on. If the sensor stops reporting mid-flight, tilt lets go of the
  controls.
- **Implementation.** Tilt uses only the direction of gravity from the
  `deviceorientation` event, so turning on the spot never steers.
  Browsers report the screen angle in different directions; since the picture
  is always upright in your hands, centring checks which way gravity points and
  corrects the angle if needed.

### Vibration and the home-screen app

- **Vibration** (Android; iPhone Safari has no vibration API): a tick when a
  touch control is pressed, a click through the reverse gate, a thump when the
  gear locks down, a jolt at touchdown that grows with the sink rate, a long
  shake for a crash, and stick-shaker pulses during a stall warning. Untick
  **Vibration** in the menu to turn it off.
- **Home-screen app.** `manifest.webmanifest` and the icons in `icons/` let the
  game be added to the home screen. It then opens full screen in landscape on
  Android, and without the browser bars on iPhone. `node tools/make-icons.mjs`
  renders the PNG icons from `icons/icon.svg`.
- **Remembered.** The Tilt and Vibration choices are remembered on the device.

- **Orientation and full screen.** On Android, starting a flight goes full
  screen and locks landscape. iPhone Safari cannot do either, so holding the
  phone upright shows a "rotate to landscape" screen, and the menu suggests
  *Share → Add to Home Screen*, which opens the game without the browser bars.
- **Sound on iPhone and iPad.** Sound starts with the first tap and, like a
  video's, plays even with the ring/silent switch set to silent. On older iOS
  versions a silent media element is kept playing for that. After a phone call
  or a trip to the app switcher, the next tap brings the sound back. Untick
  **Sound & voice callouts** to leave other apps' audio (music) alone. The
  voice callouts and warnings are recordings played the same way as the engine,
  so whenever the engine is heard, so are they. Engine rumble is low-pitched and
  phone speakers barely reproduce it (headphones do), so touchdowns and impacts
  also carry a tyre chirp, crunch and scrape pitched where a phone speaker
  plays them.
- **Interruptions.** Turning the phone upright or switching away from the
  browser pauses the flight. While flying, the screen is kept awake where the
  browser supports it.
- **Performance.** Phones get the lighter scene detail, the rendering
  resolution adapts to the frame rate, and still screens (menu, pause, results)
  are drawn at about 15 fps.
- **Detection.** The touch layout appears on touch-first devices and switches
  with the pointer in use (a touch on a laptop, a mouse on an iPad). Add
  `?touch=1` or `?touch=0` to the address to force it, and `?drs=1` or `?drs=0`
  to force the adaptive resolution on or off.

## What is simulated

**Flight dynamics** (`js/physics/aircraft.js`): a 6-DOF rigid body in
cannon-es with realistic 737-800 mass and inertia. Its lift, profile drag and
pitching moment come from tables by angle of attack and flap angle
(`js/physics/aero-tables.js`, written by `tools/prepare-aero-tables.mjs`): each flap
setting's maximum lift puts VREF at 1.23 times its 1-g stall speed (CS 25.125), the lift
curve rounds into a gentle stall, the stick shaker comes 7 % above it, and past the
stall the lift falls, the separated flow's drag rises and the nose drops. Added to them:
induced drag, gear and spoilers, ground effect, pitch/roll/yaw stability and control
derivatives and a yaw damper. Two CFM56-7B26s (ICAO data: 116.99 kN, bypass ratio 5.1) spool
up and down, and their thrust lapses with Mach number and altitude as Bartel & Young's
(2008) model gives it (`js/physics/engines.js`): about 80 % of the static thrust at
approach speed. Each engine pushes on its own thrust line, 4.9 m from the centreline, so
one failed engine (`aircraft.setEngineFailed(i)`, which leaves its fan windmilling) yaws
the aircraft towards it until the rudder holds it. Reverse thrust runs from reverse idle
to max reverse (about 88 % N1). A progressive oleo landing gear with tyre
cornering and braking friction (dry / wet / grass), nose-wheel steering from
the rudder pedals (±7° at any speed, as on a 737: at speed the rudder does most
of the work),
anti-skid, an autobrake (settings 1/2/3 hold 1.1/1.7/2.3 m/s²; MAX holds Boeing's 12 ft/s² above
80 kts and full braking below, about 4 m/s²; after landing it disarms, with "AUTOBRAKE DISARM", on
manual braking, the thrust levers advanced after the first 3 s, or the speedbrake lever stowed),
reverse levers that lift only on the ground with the thrust levers at idle, and a collision hull for tail, wing, nacelle and belly
strikes. The physics runs at a fixed 120 Hz through a frame-time accumulator,
so it is independent of the rendering frame rate.

**Atmosphere** (`js/physics/atmosphere.js`): ISA density, a wind boundary
layer, and continuous turbulence from the Dryden model of MIL-F-8785C /
MIL-HDBK-1797. That model is the standard that flight simulators are
qualified against.

- The gusts are a frozen field the aircraft flies through. Along the track
  they have a first-order spectrum; across it and vertically they have
  second-order spectra. Each has a time scale of L / V (length scale over
  airspeed).
- Below 1000 ft the length scales and intensities follow the low-altitude
  formulas. The vertical scale L_w is the height itself;
  L_u = L_v = h / (0.177 + 0.000823 h)^1.2 (in ft). σ_w is 0.1 × W20, the
  wind at 20 ft, and σ_u = σ_v = σ_w / (0.177 + 0.000823 h)^0.4. Between
  1000 and 2000 ft they blend into the medium-altitude values.
- Close to the ground, the gusts along the track are therefore stronger and
  quicker. At 50 ft in the storm they are about 6 kt rms and last about 1.3 s;
  at 500 ft, about 4 kt and 4 s. The vertical gusts get quicker towards the
  ground too, and the wingspan averages much of them out there: about 1.3 kt
  rms at 50 ft, against 2.6 kt at 500 ft.
- The wingspan averages out the smallest lateral and vertical gusts
  (MIL-F-8785C's gust penetration lag, 4 b / (π V)). The fuselage averages
  out along-track eddies shorter than about 10 m.
- The turbulence is what makes a scenario's reported gusts; there is no
  separate gust model. W20 is raised where the report needs more: a wind
  gusting G kt above its mean needs W20 ≈ 2.4 G for the peak 3-second gusts
  at a 20 ft anemometer to reach G. This gives light turbulence in the
  tailwind (W20 12 kt), light to moderate in the crosswind (19 kt), and
  moderate to severe in the storm (34 kt, from "22 kt gusting 36"). Clear
  weather has smooth air.

**Autothrottle** (`js/autothrottle.js`): modelled on a 737's in speed mode.
The autoland demo and the test pilot (`js/autopilot.js`) fly it, and the
player can engage the same one for a manual landing (below).

- The autoland's approach speed is Vref plus the wind additive: half the steady
  headwind plus the full gust, between 5 and 20 kt.
- The speed it controls is the airspeed blended with the aircraft's inertial
  acceleration (a 5 s complementary filter). Gusts barely reach the thrust
  levers, while a real change of speed shows at once.
- A servo moves the levers at up to 8 % of their travel per second when
  adding thrust, and 4 % when taking it off: Boeing's gust protection, which
  keeps the average thrust a little high in gusts.
- From 27 ft, RETARD brings the levers to idle over about 2 s. Above 27 ft
  the speed mode stays on, so a gust that balloons the aircraft back up in
  the flare gets thrust again as the speed decays. If the speed has decayed
  below Vref − 5, the thrust stays in to the ground.
- The flight mode annunciator on the flight deck's primary flight display
  shows MCP SPD, RETARD and ARM, and GA in a go-around.

In the storm the levers move a few percent at a time, as a real 737's do,
between about 45 and 70 %. Before this model they swung between idle and full
several times a second, chasing every gust.

**The player's autothrottle** (`js/autothrottle.js`, optional): a manual
landing with the autothrottle engaged, as many 737 crews fly one. `Q`, the
**A/T** touch button or holding D-pad ← engages it in flight.

- **MCP SPD:** it holds the speed on the mode control panel: the flap speeds
  on the way in (210, 175, 165 kt), then Vref + 5 with flaps 30 or 40. Boeing's
  training manual says to set Vref + 5 with the autothrottle and add no wind
  additive: thrust that comes in fast and goes out slowly is the gust
  protection. The speed bug and the MCP window show that speed.
- **RETARD:** from 27 ft radio altitude with flaps 15 or more, the levers come
  back to idle and reach it about as the wheels touch. You fly the flare with
  pitch alone. If a balloon takes the aircraft back above 37 ft, it returns to
  MCP SPD and adds thrust as the speed decays, then RETARD comes again below
  27 ft. Without this it held idle all the way up and down: in a test balloon
  to 62 ft the speed fell 21 kts. Real autothrottle software differs on
  whether RETARD reverts; the game reverts, as the autoland's flare here does.
  In a big balloon, going around is still the answer.
- **Disengaging:** it disengages 2 s after touchdown. Moving the thrust levers
  yourself (`W`/`S`, the touch lever, the controller's A/B) disconnects it,
  as the disconnect switch under a pilot's thumb does, and the game shows
  "A/T DISCONNECT". Selecting reverse after touchdown disengages it without a
  warning.
- **TO/GA:** in a go-around it holds the go-around thrust (GA) until you take
  the levers. After a reposition it is back in MCP SPD.
- **FMA:** the primary flight display's first column shows the mode.
- **Debrief:** a touchdown flown on the autothrottle is judged against Vref
  with no gust additive.

On a short final in clear air it holds 147 kt (Vref + 5) to within about
±3 kt down the glideslope. In the storm, with gusts of 14 kt, the average stays
at Vref + 5.

**Go-around** (`js/autopilot.js`, the autoland demo and the test pilot): when
an approach or a landing goes bad, the autoland goes around, as Boeing's
stabilised-approach criteria and rejected-landing guidance ask. Each limit must
hold for a moment, so a single gust does not trigger it:

| Goes around when | Limit |
| --- | --- |
| off the glideslope, 1000–200 ft | more than 0.7° (about 2 dots), for 3 s |
| off the localizer, 1000–200 ft | more than 1.25° (about 1 dot), for 3 s |
| sinking fast, 1000–100 ft | more than 1400 fpm, for 3 s |
| slow or fast, below 1000 ft | the gust-filtered speed 5 kt below Vref for 3 s, or 15 kt above the approach speed for 5 s below 500 ft |
| banked, below 300 ft | more than 15°, for 1 s |
| not lined up, 150–40 ft | more than 10 m off the centreline, for 1 s |
| a balloon in the flare | climbing back more than 12 ft above the flare's lowest height |
| the speed decaying in the flare | 10 kt below Vref above 15 ft, for 1 s |
| a long landing | still airborne 1000 m past the threshold, beyond the touchdown zone |

Once the wheels are on the runway the landing is committed. The go-around:

- **TO/GA:** the game announces it with the reason ("Go around, flaps fifteen").
  The levers go full forward until the aircraft climbs at 1500 fpm, then back to
  a reduced go-around thrust, as a 737's autothrottle does in GA mode. Flaps go
  to 15, and the speedbrakes and autobrake are disarmed.
- **Pitch:** the nose comes up at about 3°/s towards 15° (8° until clear of the
  runway, where more would strike the tail). Once climbing, the pitch flies
  Vref + 15, never letting the speed fall below the approach's Vref.
- **Gear:** up with a positive rate of climb.
- **At 1000 ft:** flaps 5, then a climb at up to 2000 fpm and 180 kt to 3000 ft.
- **The circuit:** radar vectors round a left-hand circuit: a left turn at
  2000 ft onto the crosswind leg (heading 180), downwind (090) 4 nm abeam,
  base (360) 13 nm out, and a 30° intercept (300) onto the localizer. Then a
  normal approach: flaps 15, gear and flaps 30 on the usual schedule.
- **Touch-and-go:** if the wheels touch during the go-around, that touch is
  not the landing the debrief grades. The debrief counts the go-arounds.

Each turn of the circuit starts early by the distance the turn covers, as
radar vectors are given, so the legs lie where the approach chart and the
navigation display draw them: the downwind 4 nm abeam, and the localizer joined
about 11 nm out, 2 nm before the final approach fix.

The go-around from 200 ft loses about 30 ft before climbing. The circuit and
the second approach take about 13 minutes; REPOSITION puts the aircraft back
on final at once, and the autoland flies that approach. After two go-arounds a
crew would divert; the autoland then lands. The Flight School flight director
never goes around by itself: that is the pilot's decision.

**The player's autopilot** (`js/autoflight.js`, its panel `js/mcp-panel.js`, optional). It is worked as a
737's is on the mode control panel, and flies with the autoland's own laws through the controls you have.

- **On and off:** in flight from 400 ft, with the wings within 35° of level. It keeps the heading and the
  altitude it finds, goes on climbing to the 3,000 ft you are cleared to after a take-off or a go-around, and takes
  the ILS if you are on it already. It brings the autothrottle with it. The stick (or A/P) takes over at once:
  the elevator it was holding goes to the trim, so the nose stays where it was.
- **Heading:** `HDG SEL`, up to 25° of bank.
- **Altitude:** `LVL CHG` for more than 1,100 ft: climb thrust or idle, and the nose holds the speed, so it
  cannot climb itself into a stall. Smaller changes are a `V/S` of 1,000 fpm. Then `ALT ACQ` and `ALT HOLD`.
- **Speed:** the flaps' own (as the autothrottle's), or the take-off's while you climb out, until you set one.
  Moving the flaps goes back to theirs. It never goes past the flaps' limit or near the stall.
- **Approach:** APP arms `LOC` and `G/S`, shown in white until they are captured: the localizer from up to
  100° off its course, the glideslope from below in level flight or from above in a descent. Level above the glideslope it
  says so.
- **ATC:** a window whose value differs from what the controllers asked for shows theirs in blue. A tap on it
  sets that one, the ATC button all of them, with the approach once you are cleared for it. Beside
  the localizer it asks for a 30° cut back to it.
- **Go-around:** TO/GA with it on flies the climb. Gear and flaps are yours.
- **The landing is yours:** at 200 ft it says so, and at 100 ft it lets go with the warning if you have
  not taken over. (A 737 lands itself only with both autopilots.) It also lets go without electrical power, near the
  stall, and on the ground.
- **Displays:** its modes and CMD on the flight mode annunciator, the windows on the mode control panel, the
  heading on the navigation display.

A go-around flown by you, with it or without, is now given radar vectors round the circuit to
another approach, as a take-off's circuit is; before, only the autoland's was.

`test/autoflight.test.mjs` (in `npm test`) flies it in every weather. It holds an altitude within 25 ft, levels
off without passing it, turns 90° without swinging past, and in a long descent keeps the speed within 5 kt in calm
air and 11 kt in the storm (a climb runs up to 17 kt fast as it levels off). On the ILS it stays within 0.05° of the localizer and 0.25° of the glideslope
down to 200 ft on both runways, and a pilot lands from there. It flies a whole circuit as the controllers ask, a go-around
and a climb on one engine.

Simplifications: one autopilot, no VNAV or LNAV, no vertical speed wheel, and it uses the rudder
after an engine failure, which on a 737 is the pilot's.

**Navigation** (`js/nav.js`, `js/nd.js`, `js/chart.js`, `js/debrief.js`). One
set of navigation data for the (fictional) Westhaven International, WHV (in the Alps, for
Innsbruck, INN: `js/alps/route.js`), feeds
the navigation display, the approach chart, the debrief map and the autoland's
missed approach, so they always agree:

- **ILS 27** (IWH 110.30, course 270°, glideslope 3°, decision altitude 200 ft; runway 09 has
  its own, turned round: see [The runway in use](#the-runway-in-use))
  with the coverage ICAO Annex 10 gives it. The localizer is received within
  ±10° out to 25 nm and ±35° out to 17 nm, measured from its antenna 300 m
  beyond the far end, and not behind it. The glideslope is received within ±8°
  out to 10 nm. Outside that, the PFD, the head-up display and the ND show no
  pointer at all, as a real receiver does. The DME reads the slant distance to
  the threshold.
- **The approach**: HAVEN (26 nm, 7000 ft) → WESTY (13 nm, 3000 ft) → FI27, the
  final approach fix, where the glideslope meets 3000 ft (9.2 nm). Then the
  threshold. The minimum sector altitude (4500 ft) is the highest ground within
  25 nm plus 1000 ft, rounded up.
- **The mode control panel and the FMA**: the autoland shows what it has
  selected: its speed, the heading of each circuit leg and 3000 ft. The flight
  mode annunciator reads LOC and G/S on the approach, then FLARE and ROLLOUT.
  Where the ILS is not received yet (the full approach's first miles), it
  reads LNAV and VNAV PTH instead. The PFD's selected speed and its bug show
  the MCP speed.
  In a go-around it reads GA, TO/GA, TO/GA. In the circuit it reads HDG SEL with
  V/S, ALT ACQ and ALT HOLD.

The **navigation display** is a 737's, set from the EFIS panel on the
glareshield, whose knobs turn:

- **MAP**, track up: the route in magenta with the next fix and its distance.
  It also shows the missed approach (dashed cyan until a go-around makes it
  the active leg), the runway, the selected heading's bug (with a dashed line
  while HDG SEL flies it), the ground speed, true airspeed and wind, and the
  offset from the centreline on final.
- **APP**, heading up: the ILS course through the runway, the course
  deviation bar (1° a dot) and the glideslope pointer (0.35° a dot), with the
  ILS's ident, course and DME.
- **PLN**, north up round the airport: the whole approach and circuit.
- **Ranges 5–160 nm.** Until the pilot turns the knob, the range is the one a
  crew would pick: 40 nm beyond 12 nm, 20 nm inside that and in a go-around's
  circuit, 10 nm inside 4 nm.

**Where the map is shown.** There is one navigation display, the flight deck's,
and nothing copies it over the view. Simulators handle this the same way.
Microsoft Flight Simulator reads a cockpit display through *instrument views*:
camera positions that frame one display. It keeps its moving map on a separate
page, the tablet's Map page in MSFS 2024. X-Plane Mobile opens its map from the
head-up view. So:

- **The cockpit view** shows the ND where it is, on the panel.
- **The ND view** (`J`, **MAP**, or the controller's left stick press in the
  head-up view) is this game's instrument view. The camera leans in over
  0.45 s until it looks square at the captain's ND, which then fills most of
  the screen, and the EFIS range and mode buttons appear beside it. It works
  from the head-up view too: the flight deck comes back while you look at it,
  and the head-up view returns when you lean back out.
- **Sharp on phones.** A phone renders the 3D view at 1.5 times its pixels or
  fewer (less when it is busy), too soft for the ND's small print. Once the
  camera is there, the ND is drawn again at the screen's full resolution,
  exactly over its 3D screen.
- **Phone layout.** The display takes the largest square the touch controls
  leave free. A dark backdrop fades in over the rest of the flight deck while the
  camera leans in, so MAP shows only the map: the PFD and the standby
  instruments beside it do not show through. The speed and the altitude sit
  either side (the head-up readouts), and the buttons use the gap between the
  rudder strip and the stick, where MAP is. VIEW reads MAP while it is open. On
  the smallest screens the ✕ is left out and VIEW goes back.
- **On a computer** (`J`) there is no backdrop: the flight deck stays around the
  display, as in Microsoft Flight Simulator's instrument views.
- **The approach chart** is the separate page (the electronic flight bag's),
  and the **debrief map** is on the results screen.

The **approach chart** is the ILS plate, for the runway in use, an electronic flight bag shows. It
has the aircraft's own position on its plan view, and its height against the
glidepath on the profile. It also carries the glideslope check heights (D7
2280 ft … D2 690 ft), the descent rates (740 fpm at 140 kt), the minimums, the
missed approach and the typical radar vectors. The flight goes on under it, as
it would for a pilot reading it.

The **debrief map** on the results screen replays the recorded flight (a
sample every half second) in three views:

- the **track**, north up at one scale, showing any go-around and circuit;
- the **profile**, the height against the glidepath and the decision altitude
  on the final approaches and the climb-out;
- the **runway**, drawn with its width stretched: the touchdown zone, each
  touchdown and where the aircraft stopped.

The approaches are blue, a go-around and its circuit amber, the roll-out
green.

The live PFD, navigation, engine and systems displays use mipmapped filtering when
projected smaller than their 512 px canvases. A half-level detail bias keeps small
digits clearer than ordinary trilinear filtering while reducing sampling shimmer.
Native phone PANEL/MAP redraws are separate. Four mip chains add about 1.33 MiB of
GPU texture storage and regeneration on upload, with no new asset downloads. This
does not restore simplified model lettering or stabilize other thin geometry.

**World** (`js/world/`): terrain, an airport with a 3000 m × 45 m runway with
ICAO markings, ALSF-2 approach lights with sequenced flashers, threshold,
edge, centreline and touchdown-zone lights, a PAPI computed from the pilot's
eye position, taxiways, terminal buildings, photographed countryside, woodland, clouds, rain, fog and
lightning.

Airfield lights use a small, opacity-weighted pixel footprint so distant steady
lamps remain visible between pixels as the camera moves. The four PAPI lamps
blend from red to white across a narrow elevation band and fade as the aircraft
leaves the beam sideways. Their lower night intensity keeps the two colours
distinct through tone mapping. All airfield lights share one point draw.

The runway filters its paint at four positions within each screen pixel and blends
partial coverage at its outer boundary. This reduces grazing-angle shimmer on both
tiers, including low without whole-scene MSAA. Extra raster support is transparent
outside the original 3000 × 45 m pavement; it does not extend the physical runway.
The existing paint, rubber deposits, scanned aggregate, wetness and atmospheric
lighting remain. There are no new assets, textures or draw calls; the additional
texture reads, 16 margin triangles and discarded fringe pixels require GPU time.

On short final, yellow chevrons mark the 60 m of paved overrun before each end.
A white bar crosses the runway at the threshold, followed by the longitudinal
stripes and the tall painted 27 or 09. Both pads share one locally generated texture.

Five 30 m-wide taxiway connectors now join the runway and parallel taxiway, matching
the wheel-surface query. The hangars have a 280 × 190 m forecourt adjoining the
existing apron, classified as pavement for rolling/braking. This adds one draw and
two triangles within the existing airport. Turf variation follows the pavement
union, with restrained worn margins instead of uniform mowing stripes everywhere.
Taxiway centerlines use filtered 0.30 m coverage in world space, following the upper
width in [FAA AIM 2-3-4](https://www.faa.gov/air_traffic/publications/atpubs/aim_html/chap2_section_3.html).
They remain sampled when narrower than a pixel and join across overlapping slabs.
No new assets are downloaded. Airport shadow maps are unchanged; finer contact
shading and more complete taxiway markings remain separate improvements.

The airport's original architecture (`js/world/airport-architecture.js`) connects five
stepped departure halls with glazed galleries, recessed fronts and structural braces.
Pitched hangars and an eight-sided control cab replace the basic boxes/cylinders.
Small generated glass and sign atlases provide restrained day/night detail on both
quality tiers; there are no additional model or image downloads. This remains a
simplified airport, with opaque glazing and sparse apron equipment.

**Light and atmosphere** (`js/world/sky.js`, `js/world/scene.js`): one
scattering model of the sky (Preetham, as in three.js' Sky) gives the sky dome,
the haze over the land (it takes the colour of the horizon sky in each
direction: warm and bright towards the sun, blue away from it), the colour of
the sunlight and the light the sky sheds. The sky is captured into an
environment map that lights, and is reflected by, every surface outside and
inside the cockpit, so metal reflects the sky and a wet runway shines. The sun
casts shadows: over the airport, and through the flight-deck windows, whose
frames throw moving shadows across the glareshield and panel. Under a cloud
deck the sun is hidden and the light turns flat and grey; above it, sunshine
and a clear sky return. At night there are stars, moonlight, and runway and
airport and perimeter-road lights that glow.

Computers use **automatic quality** at an initial 1× render scale. A brief rendered-frame
check retains high quality only when at least 90% of sampled frames take no more than
22.5 ms. During flight, adaptive resolution targets **60 fps**: 40–55 fps is not
accepted, because on a 60 Hz screen it alternates 16.7 and 33 ms frames and judders. When the
average of 2 s of frames misses 60 fps (above 17.5 ms) the resolution steps down; ten seconds
of clean 60 fps try a step up (toward the screen's native pixel ratio, capped at 1.5×), which is
kept only if the next two seconds are clean again, and otherwise becomes the ceiling. On the high
tier the expensive effects (shadows, bloom, 3D clouds) switch off, without restarting, before
the resolution goes below 1×. Phones keep accepting 40 fps and above.
The aircraft is drawn **between its last two physics steps** (`js/sim.js` `shown()`), at the moment the frame is
for. Shown at the last whole step it moved two steps in most frames and one or three in others: up to half as
far again, 40 times a second in Safari, whose clock ticks in whole milliseconds. The other aircraft move the same
way. On a **fast display** (120 Hz and up) the game draws every second refresh (`FramePacer`): an even 60 frames a
second, instead of one refresh for one frame and two for the next. Add `?stats` to the address for the frame rate,
the share of late frames, the longest one, the time until a frame is drawn to its end (`WholeFrame`) and the game's own
work in it, the draw calls, the graphics tier, the resolution and the display's rate. A fixed tier (`?quality=high`) also switches the adaptive resolution off, so it is no
measure of how the game normally runs.
**What a frame costs.** On a phone the limit was the game's own thread: preparing the drawing, not the pixels. So
the flight deck's displays are drawn in turn, one in a frame at most, each at its own rate (12 to 2 Hz on a phone, 30
to 4 Hz on a computer; `DisplayTurns` in `js/cockpit/cockpit.js`): every redraw is copied to the graphics chip, and
all of them in every frame took most of it. Meshes that never move are drawn as one for each material
(`js/world/static-batch.js`), the farms' small parts only within 900 m, and the flight deck's shadow map only when the
sun has moved in the cabin or a control has (`CabinShadow`; about 3 % of the frames, 14 % in the storm's gusts). The
resolution goes down only where that helps (`ResolutionScaler`): when two steps down leave the frames as slow as they
were, something else takes the time, and the pixels come back; as they cost nothing then, the picture gets sharper
step by step for as long as the frames stay the same. It looks again after a minute, then ever less often, and at once
when the frames get much slower. A phone never gets fewer pixels than its layout has, and up to two and a half times as many each way.
A phone aims at 48 frames a second or more: at 40, every second frame is shown twice.

**The picture must never stand still while the sound goes on** (`test/frozen.mjs`). In flight the game may give up only
what needs no new shader (`World.lighten`: the sharp lettering, the glow, the leaves and grass about the eye). The simple
graphics have other shaders for almost every material: built in the middle of an approach they stopped an iPhone's
picture and readouts while the engines went on sounding. They come after the flight, behind a message, and are ready
before the next one. The sky's light keeps its size then, as every material's shader knows it. One frame that goes wrong
is reported and is not the last; if two seconds of them do, or if the device takes the graphics back (a phone short
of memory does), the flight is paused, the page says so, and after a reload it goes on from where it was
(`js/trouble.js`). On a phone each pixel is cheap as well. Its **depth buffer is a plain one**: a logarithmic one makes every shader write
the depth, and then the chip cannot leave out what is hidden behind something else. A plain one is fine only near its
near plane, so that is put as far out as nothing can be closer, by the eye's height (`World.renderPlain`). What the
flight deck covers, over half of the picture, is not shaded at all, and the ground reads only the photographs that
show at a spot. The **ground photographs are compressed** ones the chip reads as they are (KTX2,
`js/world/compressed-photos.js`, `tools/compress-ground.mjs`): the full ones in half the memory of the small ones it had.
**Safari shows only 30 frames a second while an iPhone saves power** (Low Power Mode), however soon they are drawn. The
game knows it from the menu, where most frames are empty (`FramePacer.limit`), or by frames drawn far too soon for that
rate; then it leaves the resolution alone, or raises it for as long as 30 frames allow. `?stats` says so.
Add `?selftest` to the address to see what each part of the picture costs on a device: the game draws one view with a
part left out each time, then loads itself again with another depth buffer, multisampling and the better graphics, and
shows a table (`js/self-test.js`; about two minutes, nothing is sent anywhere).
Calibration waits while the tab is hidden and restarts its sample after an interruption.
The **high** graphics tier uses sun shadows, and the outside view
drawn into a floating-point frame with 4× multisampling and a bloom pass (the
sun, glints, the lights at night) before tone mapping. A phone starts
with it too, with fewer trees and lighter models, unless a short check at the start finds it slower than 30 ms a frame;
it drops to the **low** tier when it cannot keep up at its lowest resolution: the same sky, haze and lighting, without
shadows or bloom. A tablet starts with it as well.
By day the sun is 25° up and square to the runway: hills, woods and buildings have a lit and
a shaded side on either approach. The outside world and the flight deck have
separate exposures per time of day (the world's opens up by a quarter under a cloud
deck, eased on the way down through it): the flight deck is darker than the windows by
day and a little darker at night, and its displays keep their exact colours. The outside
picture is finished with a contrast and saturation grade on both tiers (see Colours), and the
high tier uses less bloom at night. These are set values, not a metered auto-exposure.
The compact low-detail view adds a lightweight display-space edge filter to soften
stair-step silhouettes. Live screens and MCP readouts preserve their existing pixels;
focused PANEL/MAP views bypass it. It uses one reusable framebuffer copy and one
fullscreen draw, and is released if frames remain slow at minimum resolution.
It reduces some edge crawl but is not temporal anti-aliasing and cannot recover
missing fine detail. Desktop retains its multisampling. Add `?quality=high` or `?quality=low` to the address
to choose a fixed tier and bypass automatic selection. `?drs=0` disables adaptive
resolution; `?drs=1` enables it even with a fixed tier. Automatic selection is a local
measurement, not a guarantee of performance on every scene or device.

Startup loads the flight deck, small terrain previews and, on high, the compressed cloud
density: the menu appears after those. The detailed scenery then **loads behind the menu**:
the full aerial photographs, every ground detail tile (only four are on the
graphics card at a time; the others wait in memory, so a flight decodes them rather than
downloading them), buildings, roads, woodland, parked aircraft and, on high, the nearby 3D
trees. The current scene is then warmed with shader compilation and texture/buffer uploads
(tiny off-screen frames, one material at a time between menu frames). A flight starts once
that preparation is done; pressing Start earlier shows progress (a very slow
connection still gets its flight after a minute, and the rest streams in). Asset failures
retain the existing fallback surfaces and do not prevent flight. Preloading reduces visible
arrivals and first-use work. During a flight a new ground detail tile (one per kilometre of
final) is decoded off the main thread and copied to the graphics card one sixteenth per frame,
then appears complete, about 0.3 s later and far ahead; the tiles on screen stay until then.
The tiles prepared behind the menu are the short final's (the one start inside them), and the
menu brings them back after a flight; a jump of more than a kilometre (a new flight elsewhere,
a reposition) copies its tiles at once, as the view changes anyway.
Scenario changes and the first cabin reflection capture can still stall.

Shadows are drawn only when they change. The airport's large sun shadow map is static; it is
redrawn when scenery arrives.
The flight deck's shadow map follows the aircraft every frame, so it holds only what casts a
visible shadow: modeled lettering (flush with the panels, but half the deck's triangles) and
parts under 3 cm receive shadows without casting them.

The visual assets are bundled locally and need no map service, account or API key:

- An authored **737-800 flight deck** replaces the primitive cockpit. Modeled switches,
  lettering, bezels, seats, overhead and yokes have baked contact shading. The simulator's
  live flight, navigation and engine displays occupy the model's instrument windows;
  the yokes and flight controls animate from the simulation. A fitted headliner closes
  the source model's open roof. Glazing follows the source window rails, with faint reflections,
  moving water in rain and synchronized wiper clearing. High quality refracts the exterior
  through drops; low uses a cheaper water highlight. Part-fitted surface masks give the
  painted panels subtle edge wear, the glareshield a matte padded finish, and the yoke
  grips smoother contact areas. Molded side consoles share the liner finish; refined
  baked contacts add depth around panel joints, the pedestal and column bases. The
  pedestal and overhead have geometry-fitted coating variation and shallow edge wear;
  the upper liner has molded grain and restrained joins. These are material
  interpretations rather than photographic aircraft textures. The old cockpit remains
  available if the model cannot load.
  The compact phone cockpit restores 1,490 forward-panel marks that its optimized
  model omitted. Their original shapes are baked into a filtered coverage atlas,
  carried by 834 triangles in four batches. The 108 KB derivative is credited to
  the same cockpit author. Desktop retains its source geometry. Tiny printed labels
  still cannot all be read at normal phone framing; the native PANEL/PFD supplies
  the primary flight information.
  The parts shade the panels about them (`relief.js`): once, as soon as the deck stands in its scene, the game looks at it from
  in front, from below and from above, takes how far each part stands out, and works out how much of the cabin each place on
  the main panel, the overhead panel and the pedestal sees. One picture, read once a pixel: it costs next to nothing. The panels
  have the lighter, slightly brown grey of the real ones; the selected values stand in the mode control panel's own six windows;
  the screens have glass and a bezel's shade; seals and screws hold the panes; at night, at dusk and in a storm the lettering is
  lit from behind (while there is power). The simple graphics leave out the fine grain of the surfaces, not the shade.
- Outside rain uses fresh, individually recycled drops with soft streaks aligned to wind and
  aircraft velocity. Looking sideways no longer rotates the rain toward the pilot. Pane drops
  also change position and shape on each arrival instead of replaying the same short pattern.
- Four **USDA NAIP aerial photographs** cover the 80 km region, 24 km approach and
  8 km airport, plus an 8 km final-approach layer at 2 m/px. They blend across rolling
  terrain that remains level under the airport and approach safety strip;
  the scenery uses Pennsylvania imagery repositioned around fictional Westhaven,
  rather than reproducing a real airport. Eighteen local detail tiles sharpen the last
  8 km of the approach and the kilometre around the threshold, sampled at 0.5 m/px on high
  and 1 m/px on low, with four loaded at a time. Those four centre 650 m ahead of the eye
  along the view, where the ground is seen, not beneath the aircraft. The tiles are
  sharpened when encoded (an unsharp mask of about a pixel), since they are magnified on
  short final. The underlying NAIP survey is generally 0.6 m. Close woodland uses nine
  authored forms from three broadleaf sources plus pine and fir, baked into 216 canopy views
  from CC0 models. Spatial grouping varies the mature crown silhouettes.
  On high quality the trees near the eye are leafy ones, on computers as on phones: a core and clumps of leaves about it, 260 to 420 m
  out (`js/world/leafy-trees.js`); bushes stand with their leaves in the ground. Distant and low-quality trees
  use camera-facing quads blending eight azimuths and side/oblique/overhead elevations,
  so crowns retain their area when viewed from above. A lower foliage cutoff retains fine leaves
  after those views are blended and minified.
  (Until December 2026 the 48 nearest on computers were the models these views are baked from, 15.6 MB to fetch, thin, and the firs bare.)
  Reviewed ground extends along 6.9 km of final. **91 close field/woodland boundaries**,
  both hillside maps, the upper approach slopes and airport countryside guide ground
  materials and planting across about **3087 hectares** on high quality. Meadow,
  stubble and woodland-floor treatments reduce photographic blur; mapped fields,
  roads, gardens and the protected airport stay open. Land-cover PNGs and manifests
  total about **454 KB**. These are interpretations of bundled public-domain imagery,
  not surveyed land-use data.

  High quality has a hard **70,000-tree** ceiling; low remains **14,000**. The high
  ceiling grew from 52,000 during the hillside/upper-slope/airport coverage passes.
  The current correction adds no trees. High uses a common 9.5 m candidate spacing,
  then thins to the existing allocation with density blended over 350 m on either side
  of map boundaries. Tile quotas are density targets, not abrupt count cutoffs. This
  selection runs once during scenery preparation, in yielding batches that let menu
  tasks run between work slices. Initial shadow construction is sliced too; native
  photo readback and later sun-direction rebuilds can still stall. Low retains its
  previous planting method and 160 m fade where the high-only hill map is absent.
  The corrected close woodland follows the photographed margin around the hillside
  lane's gardens, replacing a missing strip without filling those gardens with trees.
  `npm run test:corridor` includes all eight density joins on SwiftShader by default
  (`VISUAL_GPU=metal` selects hardware). It also protects at least 95% of the former
  close-corridor allocation; blending currently retains 39,180 of its 40,700 trees.
  `npm run test:woodland-preparation` checks yielding during actual planting.

  Runtime-edited land-cover maps are retained as lossless decoded images for GPU
  re-upload; temporary canvases are released. This removes persistent canvas backing
  stores, not the decoded-image or GPU texture memory. Open fields retain photographed
  soil and crop variation, including the upper valley's curved crop strips. Unmapped
  countryside retains photographic surfaces and planting.

- **2,160 individual approach buildings** follow openly licensed Microsoft footprints. They are raised by the tool that made the new town
  (`older` in `tools/prepare-country.py`: houses, barns and sheds with their wings, eaves and pitched roofs) and drawn as its houses are
  (`js/world/approach-buildings.js` with `buildHouses` of `country.js`): boards and brick, windows that light up at night, chimneys and porches.
  Until December 2026 they had walls from an atlas of twelve facades and, near by, from two imported kits; without those a frame takes a
  hundred draws less, and 2.5 MB (high) or 0.7 MB (low) need not be fetched. Projected ground shadows have feathered edges.
  Six additional roofs traced from the public-domain imagery fill prominent gaps
  in the source footprints, with interpreted corrugated roofs and agricultural facades.
  Eighty-four building placements across eleven sites use complete original models: timber
  barns, clapboard homes, working sheds and three domed silos. The upper-valley dairy has
  separate pitched wings; silo groups replace two incorrectly inferred windowed blocks.
  Recessed openings, roof details, gutters and foundations add depth. Matching lawns,
  gravel yards, connected drives, local lanes, fences and 77 eligible placed trees replace the
  photographic ground at these sites. The approach crossing connects 27 of those buildings
  through three adjacent groups of grounds, with wooded parcels and open pasture following
  the same land-cover map. Nineteen more buildings complete the valley lane farm and nearby
  homes, with separate roof wings around the barn and garden-house courtyards. Projected
  silo shadows follow their rounded outlines. Three ridge-farm buildings gain separate
  roof wings, recessed openings and a connected pond lane; surrounding fields and the
  photographed pond remain intact.
  Fine clapboard and roof seams use filtered normal maps to avoid bright subpixel strips.
  Timber and gravel use CC0 scans. Footprints are retained; architecture, grounds and some
  estimated heights are interpreted. The previous buildings remain as a fallback if the
  site assets fail to load.
  Two imagery-checked valley roads use public-domain Census centerlines, terrain-following
  pavement and roadside markers. Woodland crowns leave clearance around buildings and roads.
- **The Alps** (`js/alps/`; chosen in the menu, see "Two places to fly"): the Inn valley at Innsbruck, over real land.
  Heights from Tyrol's laser survey (50 m grid, 25 m on the lower slopes beside the approach; 100 m down the valley where the long approach begins, 200 m beyond),
  basemap.at's photograph from the air, 44,000 houses with OpenStreetMap's outlines, their heights and roof ridges from the
  survey and their roof colours from the photograph, 780,000 trees where the survey found them, the Inn,
  28,000 street lamps along the real streets. The data's tools are in `tools/alps/`. Nothing of it is loaded at Westhaven.
  Each house has a style (`houses.js`) from its kind in OpenStreetMap, its size and where it stands: alpine houses with wooden
  gables and wide eaves, blocks of the 1900s with shop fronts and hipped roofs, the coloured old town, flats, offices, works.
  Windows, shutters and tiles are drawn by the material, laid out from the middle of each wall. Beside the approach 100,000
  chimneys, dormers, balconies and bay windows (`trims.js`) appear as the eye comes near. The shadows of the city lie in one
  map drawn from above when the sun has moved (`shade.js`), so that a phone has them too. It holds where a shadow falls and
  how high it reaches, so houses shade the walls and roofs of other houses, small parts, towers and garden trees as well as
  the streets. A second, coarse map holds how much is built around a place: the foot of a wall and a narrow street see less
  of the sky. What the sun does not reach is lit by the sky's blue.
  Plaster, tiles, slate, bitumen, boards and asphalt have scanned surfaces (`surfaces.js`): layers of one texture that bring no
  colour of their own but only what they add to one, read at two or three sizes: the grain close to, and from farther off
  patches, moss and what the rain has left. Where a pixel covers more than they could show they are not read. They matter
  from about 150 m on; from higher up the shadows and the colours make the picture. An iPhone and a Mac allow a material
  sixteen textures: `test/alps.mjs` counts them (now 14).
  The roofs under the approach (7,000 houses) are the real ones, from the photographs the ground has already (`ROOF_PHOTO` in
  `close.js`). `tools/alps/roofs.py` finds where the sun stood that day from the two slopes of 4,700 gabled roofs, and each
  roof's own colour without that light; the material takes only what differs from it, as the photograph itself is pale.
  The ground is drawn last: it is the dearest, and a quarter of a frame went into what houses hide of it.
  The Inn (`river.js`) has a map of its own (`tools/alps/river.py`, 30 KB): every 10 m the way of the current and how far the
  bank is, from OpenStreetMap's water. Streaks and ripples drift with it round the bends; the middle is dark green, the shoals
  are stony with a little white. Seen as flat as from an aeroplane water shows what stands behind it, so it mirrors the
  mountains and banks (by the direction, no second picture is drawn) and the sky only above them.
  Its streets, lanes and car parks (`roads.js`, `tools/alps/roads.py`, 165 KB: 456 km of them from OpenStreetMap) are asphalt
  with an edge that stays sharp however near: how far it is to the kerb lies in the shadows' map (blue; `shade.js`), so it costs
  no further texture. The main ones have dashes, car parks lines between their bays, and 25,000 parked cars stand there and at
  the kerbs of the small streets, drawn within 700 m, none in a wall. What the photograph has between them is calmed: it was
  blurred and as light as at noon. Where the houses under the approach lights were left out (they would stand in the lights'
  way) there is now grass instead of the photograph of their roofs.
  What is less than some two pixels only blinks as the view moves: chimneys and dormers sink into their houses before
  that and grow out of them again (balconies last to some 1,000 m: they give the houses their colour), the edges of the trees'
  pictures are smoothed like all others where a pixel has four samples (`cut` in `leaves.js`), and far off the light (not the colour) of a house's wall and roof draws together.
  Walls are painted as after some winters, each house by its own years: fresh white sends back so much sun that a whole hillside
  of it was a pale patch. The airfield's grass has lush and thin patches and the mower's swaths, seen from the last mile on.
  Under the approach the ground is photographed at 0.4 m a pixel, seven pictures in the layers of one texture (`close.js`), and
  every garden's, avenue's and river bank's tree is its own, 38,000 of them, found in the survey with its height and the width
  of its crown. From far each is one picture of a whole tree, turned to the eye (`forest.js`): that is what a pilot sees most,
  as the nose hides the ground for some 400 m. Within 400 m of the eye (560 m on a computer) it is a stem, a dark core and
  some 26 clumps of leaves, which grow over the picture before it goes: a tree never shrinks or falls apart on the way. All from one small picture that the game draws itself (`leaves.js`: leaves, a spruce's boughs, bare
  twigs for the winter, whole trees). Cars drive on 55 city streets.
  The mountainsides (`woods.js`, `wild.js`) have a tree for every 14 m of wood, 740,000, each where the survey found a crown.
  Each is one of the pictures of whole trees (two triangles, turned to the eye); from some 15 pixels down such a picture is a
  blur, so its outline is drawn instead, narrow for a spruce and round for a broad crown, with the light of the slope.
  Every square of them is one draw, its trees in the order of a lottery: with the distance fewer are drawn, each a little
  wider, and the vertex shader lets a tree grow as the eye comes near, so that none appears at once. The ground between and
  beyond them looks like the roof of a wood, not like the photograph's shade; meadows and rock have a grain of their own; and
  the light falls on the shapes of the survey in 12 m steps (`relief.webp`), not on those of the coarser grid that is drawn.
  On rails and ropes (`rails.js`): trains on the two main lines through Innsbruck, over its viaduct, 366 wagons in the yards,
  four tram lines, the Hungerburg funicular, the two cable cars up the Nordkette and four gondolas, all on their real routes
  from OpenStreetMap. Where each is depends on the time alone; the timetable is made so that none meets another on its own
  track (`test/alps.test.mjs`). The railway makes a bend round our airport, which is longer than the real one, with a
  tunnel of its own through the shoulder of a hill; one tram line ends before it, and the line to Seefeld is left out: it would cross the runway.
  Winter is one uniform (`season.js`): each material asks for snow on what faces up. The morning's mist is a density that
  halves every thirty metres; its depth along a ray is a difference of two exponentials (`js/world/cloud-layer.js`), the same
  for land, sky and lamps, so it costs next to nothing. Banks of cloud hang before the mountainsides in fair weather, more of
  them in the morning (`banks.js`). `test/alps-seasons.mjs` looks at all three.
  Maps that only say what is where are read once for a pixel (anisotropy 1), the photographs four times on a phone: that saved
  more than the woods cost.
  `landmarks.js` puts up what one knows the city by: 117 church towers up and down the valley, each where the survey found it
  and as high (the cathedral's two and its dome, Wilten, St. Nikolaus), the City Tower and the Golden Roof 340 m beside the
  approach, the triumphal arch, twelve bridges over the Inn, which carry their cars, and the ski jump of Bergisel after its
  own profile. They are floodlit at night. The towers' helmets are the real ones' kind in the city, elsewhere a likely one.
  Down the valley, 18 to 45 km out, where the long approach begins, `far.js` adds 22,000 more houses, 41 church towers, 34,000
  trees (20,000 on a phone), the street lamps and the motorway's cars. The survey used here does not reach there, so the
  heights of these houses and towers are likely ones by their kind and size, their roofs run along their long side, and the
  trees stand where the photograph is dark and green: along the woods' edges, on the river's banks, between the houses. The
  river has its water's colour in the photograph itself. From 3 km on a street lamp is as much weaker as its light spreads,
  and of the cars only those within 1,800 m are drawn. Every material of the valley must call the haze's own set-up
  (`THREE.Material.prototype.onBeforeCompile`), or it fades to black instead of into the haze; `test/alps.mjs` checks it.
- **Colours** (`js/world/sky.js`, `TOD` in `js/world/scene.js`): the last step on the finished picture is an S-curve and more
  colour (`worldGrade`, by the time of day). With the better graphics it is a pass; drawn straight to the screen, as on most
  phones, every material of the world does it itself, so both show the same picture. The flight deck keeps its exact
  colours. In clear air the haze reaches farther out than the reported visibility, and by day a fifth of the sky's light is
  held back, or it would fill every shadow; under a cloud deck it is the only light, and all of it is there.
  `test/colours.mjs` measures the picture through the window: how dark, how light, how colourful.
- **The opening** (`js/opening.js`): behind the menu, and while a flight's scenery loads, the camera flies round the
  airport in the light chosen in the menu (24 frames a second on a phone for the first minute, then 15; a still picture
  for someone who asks the system for less motion). It leaves the world as it found it.
- **Westhaven's houses** (`js/world/house-light.js`): the Alps' scans on their boards, tiles and sheet metal, and the shadows of
  the trees about them from the same kind of map (`js/alps/shade.js`, half as fine; trees let half of the sun through). Fields
  and lawns read the grass in two larger sizes laid across each other from a hundred metres on: the small one alone showed as
  a weave. `test/house-light.mjs` checks both tiers. (Pictures of the trees must be taken from the page or read from the
  graphics memory: through a 2D canvas their half-clear rims turn white, which no player sees.)
- **The country**: the ridges are forest from the foot up (`js/world/west-hills.js`; the photographs were taken without
  leaves), with clearings on the level tops. One rule says where a wood stands, for the ground's colour (an attribute of the
  land's corners) and for its trees: a tree for every 17 m, 1.3 million on a computer, those about the ways in and out on a
  phone, drawn as the Alps' are (`js/alps/woods.js`), all 30 m and more below a glide path. The ground between and beyond them
  is the roof of a wood; its picture shares one with the grass, as the ground reads sixteen already. That roof is lit as the round crowns
  it stands for, each a little lighter or darker than the next, and as bright as the trees on it, so that a ridge 4 km off is one forest and
  not a dark slope with trees on it; how far its crowns are drawn goes by the width of a pixel on the slope, not its length. Distant fields keep trees and patches where the photographs blur, each size fading before it is smaller than
  a pixel; the villages' houses stand among garden trees (`js/world/west-woods.js`); cars drive the roads with their
  lamps on from dusk (`js/world/cars.js`), one of them fitted to the photograph west of the airport.
- **The fields** (`js/world/fields.js`): seen as flat as from an approach, a photograph of a field is a blur, however fine it is. So 2,388
  fields, over 28 by 16 km about the airport and both approaches, are laid on the land as surfaces of their own, cut along the land's own triangles, with
  sharp edges and a verge, a headland, and rows, swaths and wheel tracks worked out for every pixel, each fading before it is finer than
  one; the narrow strips along the slopes follow their curves. Their outlines are traced from the photographs, farther out from finer
  ones of the same survey that are not bundled, their crops are those of
  the USDA's crop map there (`tools/prepare-fields.py` → `assets/scenery/fields.json`, 360 KB on the way). Those seen only from a
  kilometre and more go without verge and headland. Round bales lie on some,
  hedges stand along others. What looked like brown scrub between them are woods photographed without leaves: they are planted where
  the photographs show them, and the rough land keeps the photographs' light and dark under grass that is sharp (with the simple
  graphics only over the fine photographs). The houses are drawn by
  squares of 3 km instead of 1: 540 draws a frame on short final instead of 840, which more than pays for all this.
- **The town west of the airport** (`js/world/country.js`): where one takes off to the west or comes in from there lay a town as a blurred
  photograph. Now its 1,277 real buildings stand there, with streets, driveways, yards and gardens (`tools/prepare-country.py` →
  `assets/scenery/country.json`). They are drawn as Innsbruck's: walls and roofs with measures of their own, whose
  boards, bricks, windows and shingles are worked out in the material (a style of its own there, `js/alps/houses.js`). Footprints that are
  not one rectangle become a main house and its wings, each with a gable. Streets and lawns are cut along the land's triangles like the
  fields; houses and trees cast their shade into a map of their own (`js/alps/shade.js` for any stretch). At night the lamps stand along
  the real streets. It costs nothing that could be measured.
- **Roads, villages and farms** (the same file, 390 KB on the way): over 28 by 16 km the public roads of the census run where the photographs
  show them, cut off at the airport's fence, with lanes to the farms, and beside them stand 9,700 houses, barns, silos and sheds, by squares
  of 5 km, the largest first, so that far off only those are drawn. Driveways, lawns and sheds are there only in the towns and where one
  flies low. A house outside the town has a plain shade on the ground, laid anew for each sun. Cars drive the main roads, lamps burn at the
  houses. About 2 % of a frame on an approach.
- **The final approach to runway 27** has the oldest scenery, and was the poorest beside all that. Its houses now have the same lawns, driveways
  and lanes (the same tool; farms with grounds of their own keep them), what is paved in the photographs is no pale smear any more, the
  farms' gravel is grey and not red earth, and the photographed trees have the hue of those that stand for whole woods
  (`TREE_HUE_GLSL` in `js/world/near-trees.js`): two woods side by side are one.
- **The airport's grass** (`airportTurf` in `js/world/airport-ground.js`, for both places) is mown in stripes of 7.5 m along the runway as far
  as 46 m from the pavement (`MOWN`), light looking the way the mower drove and dark against it, and stands long and dry beyond. Damp hollows and dry crowns some
  car lengths wide are what the ground is seen to rush past by; along the pavement it is worn, and the service track has its two ruts. Each of these fades
  out before it is finer than a pixel. The tufts near the eye (computers, `ground-cover.js`) take the colour of the turf they stand in and its height.
- **The land farther out** is as green as the land near by. Seen flat towards the sun, the reflection of a dull surface laid half as much light again over
  it, all of it white: a beige country round a green one. Grass, stubble and earth do not shine like that by day (`DULL_GLSL` in `js/world/airport-ground.js`; at sunset
  the meadows do light up), and where a pixel is longer than a tussock the land has the mean colour of the grass near by, not the April photograph's. `test/colours.mjs` compares the two.
- **Each road is there once** (`once` in `tools/prepare-country.py`). The Census has 404 of its 1,148 km of streets twice or three times, under each of their names, and again
  the valley roads and farm lanes that are laid by hand (`approach-roads.json`, the sites' own): what runs along a road already there goes, the rest is led on to it. The older
  woods keep out of the streets and creeks too.
- **The creeks lie in beds** below the grass: the ribbon stays on the land, whose squares are far too large for a ditch, and each of its pixels follows the line of
  sight down into the cross-section (`bed` in `js/world/country.js`; steep banks, 0.8 to 1.7 m), to the water or to a bank, lit as it stands. From a kilometre on they lie flat,
  as nobody could tell. A creek ends at the edge of the one it flows into (`mouths`).
- **Bridges** where roads cross the creeks, 218 of them (`bridges` in the same file, found by the tool; `buildBridge` in `js/world/country.js`):
  a wall and a steel rail on the main roads, a wall of concrete, stone or brick with its coping on the streets, two low walls on the lanes, each over the water alone and clear of
  side roads and driveways (`test/country.test.mjs`). They are parts like the chimneys (`js/alps/trims.js`), drawn with them.
- **Pastures** are the rough grass of the land round them, greener the farther in (`roughGrass` in `js/world/airport-ground.js`, the same for `landscape.js` and
  `fields.js`), so no line shows where one becomes the other; one of them lies right under the last stretch of the approach to runway 27. Young grain,
  nearly black in the April photographs, is never darker than the meadows (`lookOf` in `js/world/fields.js`).
- **Creeks, ponds and the river** (the same file): 215 km of water where the census has it and the photographs show it, each named creek as wide
  as it is. The water lies level whatever the land under it does, drifts slowly, is lighter and stony by its banks, and mirrors the trees
  on them as far up as they stand over it, so that a creek is dark and a lake holds the sky. Banks lie beside it, not under it: two such
  surfaces at one height are not to be told apart from afar. Trees stand along the creeks, none in them.
- **Trees near the eye** (`js/world/leafy-trees.js`): within 420 m on a computer and 260 m on a phone a tree is no picture any
  more but a stem, a core and clumps of leaves, as in the Alps (`js/alps/forest.js`, shared); its picture shrinks away where the leafy one
  has grown, and in a dense wood they reach less far rather than leave gaps. Light goes through leaves (`js/alps/leaves.js`): against the
  sun a crown glows at its edge instead of turning black under a pale sheen, in both places. The woods' shade lies on the land as one
  sheet, drawn from above for each sun (`js/alps/shade.js`), and dense woods are darker at the foot.
- **The last step to a fine screen** (`js/world/sharp-screen.js`): the 3D picture is drawn with about half of a phone's pixels each way, as every one
  of them is dear, and the browser stretched it over the screen; the panels' lettering, five pixels high, could not be read. Now the
  canvas has the screen's full resolution: the picture is enlarged with a filter that keeps it crisp (Catmull-Rom, without rims),
  and what is text (lettering, number windows, displays) is drawn once more over it in the screen's own pixels, behind the
  knobs and levers that hide it. A device that cannot keep up loses this first, then the good graphics. `?sharp=0` switches it off.
  A computer with a Retina screen has it too. There the picture has four samples to a pixel and is drawn into a frame of its own,
  so that the canvas needs none, and the forward panels' 211,000 triangles of solid letters give way to the phone's picture of them.
- **The other airliners** (`js/world/airliner-paint.js`): the models had good shapes and a small picture of plain colours. Now every
  triangle knows what it is a part of (body, wing, tail, fin, engine) and where it lies on the airframe in metres, and is painted
  from that for each pixel, sharp at any distance: cabin windows with some blinds down, doors, holds and overwing exits, flight deck
  windows with their posts, slats, flaps and spoilers, bright leading edges, fans, spinners and exhausts. They wear the colours of the
  airlines heard on the radio (Osprey, Merlin, Falcon, Heron) and of the airport's own; all exist in this game only. At night
  the cabins are lit.
- **The apron** (`js/world/ramp.js`): jet bridges at the forward left door, belt loaders, baggage carts, catering and
  fuel trucks, crew, cones and chocks around each parked aircraft, vehicles driving the service road and people walking,
  all of painted shapes in one material: a mesh for a stand, one draw for a kind of vehicle. Its masts light everything
  near them at night by a few terms in the materials (`js/world/floodlight.js`) instead of lights of three.js.
- **Night and evening** (`js/world/night-lights.js`): lamps at the real houses, farms and streets of the valley and in
  18 towns of the region at their real places (8,000 points in one draw call, most of them on at dusk), the glow of the
  larger towns, and the landing lights, which brighten what lies on the ground ahead instead of painting over it (good
  graphics only). **Sunset** in the menu puts the sun 7° up in the west in any weather but the storm, which has its
  own evening.
- **Paved ground** (`js/world/pavement.js`) has the grain of a scan, paving joints, sealed cracks, repairs, worn
  paint and oil, and the aprons are concrete slabs, all in metres and from one seamless map drawn at the start.
  The scans of asphalt and grass give only their grain: their own colours (purple, and more red than green) are
  taken out.
- **Scanned grass and asphalt materials** add surface detail around the runway,
  taxiways and apron. Runway shoulders share the asphalt scans and feather through a soil
  margin into the turf; subtle resurfacing, repairs and tyre deposits replace the repeating
  pavement grid. Nearby fields and soil gain finer scanned colour, normal and roughness
  detail while retaining the aerial imagery's boundaries. Five glazed gate halls with curved
  metal roofs and recessed structural bays replace the long terminal slab, joined by a low
  concourse. Jet bridges and vehicles remain, with authored **B737 and A320** models on the stands.
  What the airport's walls are made of is drawn in their own material, by where they stand (`js/world/airport-surfaces.js`, no
  pictures to load): cladding with its joints, ribbed sheet, door leaves, concrete with the marks of its formwork, slats, and
  what rain does to them. The hangars have doors of ten leaves on rails, numbers and lettering; the middle one stands open, with
  an airliner, docking and its own lamps, which shine out on to the apron at night. The terminal has sun blades, the baggage
  hall's roller doors, coated glass and boards at its stands. The shade of a clear sky is calmed for the whole airport: as walls
  and hills send light back too, it is not as blue as the sky (it was navy on the apron of Innsbruck).
- **Near-ground grass** adds photographed blades to runway margins and mapped pasture on
  the high tier. Short turf and taller field patches blend into the ground within 40 m,
  leaving pavement, roads, buildings and complete-site grounds clear. The CC0 grass atlas
  adds 154 KB and prepares behind the menu. A fixed instance pool limits memory and updates;
  missing imagery retains the existing ground. The effect is strongest near the surface;
  sampled straight-ahead cockpit views show no visible change, so the low tier (phones) goes
  without it, and automatic quality reduction releases it. Crossed patch planes and simple
  distant fields remain visible at some angles.

The desktop cockpit has about 1.04 million triangles and an 8.3 MB download. The lighter
phone model has about 430,000 triangles and a 3.6 MB download, omits tiny molded labels,
and retains the live instruments. Phones also use smaller aerial images (2048 px for the airport and final approach,
3.9 m a pixel; 1024 px for the wider region) and fewer trees.
The captain’s desktop view uses a 58° vertical field of view and an eye position fitted
to the original cabin. The GLBs preserve the authored shell proportions and material values.
Verified panels, trim, seats and yokes receive distinct runtime finishes. High quality adds
CC0 scanned liner grain and upholstery, plus broad side-window lighting. A cached reflection
capture of the actual cabin gives materials interior reflections; baked cabin shading shapes
indirect and window light while retaining direct sunlight. Runway lights use smaller
daytime cores and fade with visibility in fog. Cloud boundary surfaces blend away during
entry and are hidden deep inside the deck, avoiding a false floor or ceiling. The ranked visual audit
and remaining limits are in [`test/VISUAL-AUDIT.md`](test/VISUAL-AUDIT.md).

Bundled public-domain USGS 3DEP heights now follow the same registration as the aerial imagery,
giving the approach real ridges and valleys. The fictional airport is locally graded, and a
rising clearance envelope protects the approach and climb-out. Physics, radar altitude and
rendering share the height data, including valleys below the airport datum.
Airport buildings are still synthetic. The approach footprints are geographically aligned with the photos;
roof styles, facades, road widths and fixtures are interpretations, not surveyed reproductions.
Scenery buildings are visual objects and do not add collision bodies. Hardware frame rates
depend on the device and graphics tier.

At night the flight deck's flood and dome lights are turned well down, as crews fly, so the
panel is dimmer than by day and the displays stand out. The high tier also draws fair-weather
cumulus as ray-marched 3D density volumes with self-shadowing. Six original 80³ fields
use a 3.07 MB volume (209 KB compressed), replacing repeated per-pixel noise calculations.
A map of the volume's empty space, 6,000 blocks made when it loads, lets a ray jump over the air around a cloud and
take the same samples inside it: under half the reads, the same picture.
Low banks, leaning towers and paired turrets have smaller connected billows, flatter bases
and directional shading. Fixed midpoint integration avoids screen-locked speckling; a failed density
download retains the analytic shader. Both tiers render overcast boundaries with a bounded,
reduced-resolution density pass: soft billows above and shaded pockets below. Shared
ray-dependent extinction obscures the sky, scenery and lights inside the layer. A generated
256² field adds no texture download. High uses at most 560,000 pixels
and 28 steps; low uses 160,000 pixels and 14 steps. Clear weather and the deep interior skip
the pass. A 32 m density ramp stays inside each boundary: the view away from cloud remains
clear outside it, short paths out through an edge retain some visibility, and long paths
inside still become opaque. Billows blend into the interior during entry, including at
grazing angles. Seen from above, the cloud takes its sunlit tops' colour through the haze;
from below, the overcast grey; inside, a blend from one to the other with depth. This remains a simplified continuous deck with a vertical density profile
and approximate cloud depth, not a fully volumetric weather system. The low tier uses lighter
sprites for fair-weather cumulus. Cloud-deck visibility and storm physics are shared. All imported assets
are public domain, CC0, CC BY 4.0 or CDLA Permissive 2.0; licenses, attribution and reproducible asset preparation
commands are in [`assets/README.md`](assets/README.md). Players can open the credits from the menu.

`npm run test:airport` checks the terminal/tower/hangar geometry, operational clearance,
material lighting and size budgets, and captures ten full-game views on both tiers.
Use `VISUAL_GPU=metal` on the local Mac; the default browser backend is SwiftShader.

`npm run test:cumulus` checks the baked fields, rendered sunlight/night/interior behaviour
and matched cockpit/exterior views. Set `VISUAL_GPU=metal` on macOS to use the hardware
renderer. The low tier retains its existing sprite clouds.

`node test/overcast-review.mjs` captures both cloud boundaries, normal cockpit views, night
and storm on both tiers. It checks rendered cloud opacity, obscured runway lights, resource
reuse across resizing, quality reduction and renderer-state restoration.
`node test/cloud-boundary.mjs` also checks clear rays outside the deck, short exits, nearby
foreground, smooth entry, no grey band where the deck meets the horizon from above,
deep-cloud light occlusion and GPU/CPU optical-depth agreement.
`node test/cloud-boundary-motion.mjs` records both-tier exterior and captain descents.
`node test/cloud-boundary-review.mjs` builds the local before/after page from the captures.

`node test/ground-cover.mjs` checks high-tier grass visibility, terrain contact, bounded
updates, stable buffers, its release on quality reduction, no grass or atlas on the low
tier and missing-atlas fallback. It captures close views and ordinary landing attitudes.
`node test/ground-cover-motion.mjs` records slow pasture movement and runway-side motion
at 55 m/s using the normal tile update budget.

The grass-motion, cloud-boundary-motion, valley-site and tree-transition videos are recorded
only on a GPU (`RECORD_VIDEO=1` or `0` overrides): software rendering draws a frame every
several seconds. Without one, every check still runs; the grass, cloud and tree paths are
stepped at fixed updates, without reporting those updates as a measured frame rate.

`node test/vegetation-weather.mjs` checks rendered canopy coverage from side, oblique and
overhead views, unchanged buffers for settled trees and the corrupt-volume fallback. It
also captures matched vegetation, cumulus and overcast views. Fixed-resolution measurements
for each improvement stage are recorded in [`test/RENDER-PERFORMANCE.md`](test/RENDER-PERFORMANCE.md).
`npm run test:runway-in-sight` looks for the runway from 3 and 1.3 miles, on a phone and a computer: asphalt where the
runway and the taxiway are, left dark by its lamps by day, lit by them at night.
`npm run test:pixel-cost` counts, inside the shaders, the noise patterns and texture reads of a pixel of land and
the volume reads of a pixel of cloud, in five views, and fails when one costs more than its limit. Frame times in
software drawing vary by a tenth from run to run, too much to see a change of a few per cent; these numbers do not vary.
`node test/valley-site.mjs` checks complete roadside buildings, terrain contact, tree clearance
and visible site surfaces, with matched cockpit descent recordings and high/low screenshots.
`node test/approach-sites.mjs` checks the two opposite-side sites, all sixteen roofs,
access-lane connections, ground contact and planting, plus missing/invalid extension-data fallback.
`node test/tree-transitions.mjs` did so for the tree models that were delivered until December 2026 (`REVIEW_ROOT`).
`npm run test:corridor` checks land-cover registration, transfer and planting budgets,
field/building/road clearance, rendered surface changes on both sides and quality tiers,
normal cockpit views and missing-mask fallback.
`node test/cockpit-surfaces.mjs` checks both cockpit finish tiers in day/night/weather;
`node test/cabin-depth-motion.mjs` records a matched pilot look around. The offline
contact-shading fixture is included in `npm test`; `node test/cockpit-lighting.mjs`
checks finite reflections, readable panels and fallback behavior.

**Head-up view** (`js/hud.js`, `js/view.js`): the flight deck hidden and a
conformal head-up display modelled on the 737's HGS (see *Views* above).

**Cockpit** (`js/cockpit/`): a first-person 737 flight deck with a PFD
(attitude, airspeed and altitude tapes, vertical speed, ILS deviation,
heading, flight director), navigation display, engine display (N1, EGT, flap
gauge, gear lights, speedbrake and autobrake annunciations), a systems page,
animated thrust / reverse / speedbrake / flap levers, gear lever, trim wheels,
yokes and windshield wipers.

**Warnings and callouts** (`js/gpws.js`, `js/audio.js`): synthesised engine,
wind, rain and rolling sounds; altitude callouts (2500 … 10), "approaching
minimums", "minimums", "sink rate", "pull up", "too low gear / flaps /
terrain", "glideslope", "bank angle", "terrain", stall warning with a stick
shaker, gear configuration horn, flap overspeed. Touchdowns, hard landings and
crashes have their own impact sounds (tyre chirp, thump, crunch, metal and
scrape), and thunder follows lightning. The warnings and impacts are pitched
and set so that a phone speaker, which plays almost nothing below 400 Hz, still
plays them well above the engines.

The flight deck's voice is a set of short recordings in `audio/voice/` (31 phrases, about
180 KB), played through Web Audio like every other sound. Browsers' built-in
speech sounds different on each device and often stays silent on iPhone, so it
is used only for a phrase whose recording failed to load. The phrase list is
`audio/voice/phrases.json`. `tools/make-voice.py` renders the clips with the
open Kokoro text-to-speech model (Apache-2.0; its docstring has the setup;
`--missing` renders only a new phrase and leaves the others as they are), and
band-limits them like a flight-deck speaker. After changing a phrase in the
code, add it to the list and run the tool; `test/game.test.mjs` fails while a
spoken phrase has no recording.

**Evaluation** (`js/evaluate.js`): touchdown point, vertical speed, centreline,
speed (in gusts, Vref plus the gust increment carried to touchdown; on the
autothrottle, Vref), alignment (crab and bank), configuration and stopping are
scored; failures produce the matching outcome (crash, gear collapse, belly
landing, runway excursion, overrun, landed short, missed the runway).

- **Crab at touchdown.** Boeing permits touching down in a crab, and on a dry
  runway recommends de-crabbing: there the aircraft tracks toward the upwind
  edge as it straightens, the further the larger the crab. Boeing gives no
  limits in degrees, so the bands here are the game's own tuning. With the
  wings level, a crab up to 5° (8° on a wet runway) scores full marks. Up to 8°
  scores 10 of 15, with that note. Up to 15° scores 4. Past 15° the simulated
  main gear fails from the side load. That threshold is also tuning, not a
  structural figure: it sits above the ~13° of a full crab at the demonstrated
  33 kt crosswind, so a crab touchdown Boeing permits does not break the gear.
  In the simulation a 7–8° crab touchdown in the crosswind moves the aircraft
  1.5–3 m upwind in the first two seconds.
- **Stopping.** Max reverse to 60 kts, then reverse idle, as Boeing has it: at
  low speed max reverse can blow the exhaust back into the engines and throw
  up debris. On every roll-out the pilot monitoring calls "sixty knots" once
  (gusts can take the airspeed through 60 kts more than once), in the recorded
  voice and as "60 KNOTS" on screen. Max reverse still held 2 s after the call
  costs 2 of the 5 stopping points, with a note in the debrief, as does landing
  without the speedbrakes.

## Scenarios and starting points

Every scenario changes the physics: the wind and gusts drive the flight model,
the visibility and cloud drive what you can see, and a wet runway lowers the
tyre friction.

| Landing conditions | Wind (on [a day with runway 27](#the-runway-in-use)) | Visibility and cloud | Runway |
| --- | --- | --- | --- |
| Clear Weather | 260° / 6 kts | 40 km, scattered cumulus, day | dry |
| Strong Tailwind | 090° / 18 kts, gusts +4 | 25 km, deck 2500–4000 ft | dry |
| Heavy Crosswind | 350° / 28 kts, gusts +8 | 20 km, deck 1500–2600 ft | dry |
| Severe Storm | 320° / 22 kts, gusts +14 | 900 m in heavy rain, base 260 ft, dusk, lightning | wet |

| Starting point | Distance and height | Configuration | Duration |
| --- | --- | --- | --- |
| Short final | 4 nm, 1300 ft, 145 kts | flaps 30, gear down, speedbrake armed, autobrake 2 (3 on a wet runway) | about 2 min |
| Standard final | 10 nm, 3000 ft, 175 kts | flaps 5, gear up | about 5 min |
| Full approach | 26 nm, 7000 ft, 210 kts | flaps 1, gear up | about 12 min |

| Take-off | lined up on the runway in use | engines at idle, flaps 5, trim set, autobrake RTO, parking brake set | about 3 min |
| From the gate | stand 4, on the ground | engines off, parking brake set, flaps up | as long as you take |

The **Night** option in the menu flies any of these after dark.

### From the gate

The first stage of a departure (the plan is below). The flight starts parked on stand 4, nose to
the terminal, engines off. One control takes each step: `U`, the button under the message, or a
controller's View button.

1. **Pushback.** The parking brake is released and the tug pushes the aircraft back 45 m, turns
   its tail along the apron and stops with the nose to the east, about 75 s in all. The parking
   brake is set again.
2. **Engine start**, during the push or after it. Simplified to one action: the starter motors
   engine 2 for 14 s, it lights off and runs up to idle at 21 % N1, about 32 s; engine 1 follows
   by itself.
3. **Parking brake released**, and the aircraft taxis. Idle thrust alone gets it rolling
   (10 kt after about 70 s; a little thrust is quicker) and keeps accelerating it, so the brakes
   (`B`) hold the speed. The rudder control works the tiller during a departure: the nosewheel
   turns up to 65° at walking pace and less as the speed rises, a 90° turn in about 12 s at 8 kt.
   The route to runway 27: left to the parallel taxiway, right along it to its east end, and
   onto the runway. (To 09 it is right, left along it to its west end, and right.)

On the runway the take-off below begins: the crew is told what is still to set (flaps, trim), then
the speeds.

The route is drawn on the pavement while taxiing: a dashed magenta line from where the pushback
ends to the runway (`js/taxi-route.js`; a training aid, not a real marking). A scripted pilot
drives it in a test: 1,690 m in about 290 s at 15 kt on the straights and 8 kt in the turns, never
off the pavement and within 6 m of the line. Each connector has a runway holding position marking
76 m from the centreline (two solid lines on the holding side, two dashed on the runway's);
the clearance to line up comes as the aircraft reaches it, unless another aircraft is in the way. The parallel
taxiway is A and its connectors A1 (west) to A5 (by the 27 threshold); lit signs give the
location and the runway at each holding point ("A5 | 27") and the direction to each connector
along taxiway A ("← A5 | A"), and the clearance reads "via A, A5". The tug is
seen once it has disconnected, driving clear of the nose to the left. An engine start plays the
air starter and the light-off. Once stopped while taxiing, the step control sets the parking
brake and releases it again, so a phone has a control for it. With the brakes held, the rudder
control is also the toe brakes: the brake comes off the outside wheel, which tightens a slow turn
(11 m of radius against 15 m in a test). On a phone the rudder strip reads TILLER while taxiing.

### The full procedures (cold and dark)

From the gate, the menu's **Procedures: full** starts with a cold and dark aircraft and the crew's
work on the overhead panel (`js/systems.js`). The 3D flight deck's switches are one merged model,
so the panel is a page over the flight, like the chart: `O`, the OVERHEAD PANEL button or a click
on the flight deck's overhead opens it, a click moves a switch, and the flight goes on beneath. It shows 31 switches with their
lights (LOW PRESSURE, GEN OFF BUS, START VALVE OPEN and so on), the engine, APU, duct and
hydraulic gauges, and five checklists that tick themselves, the next item marked.

What is modelled, in outline as on the aircraft (the times and pressures are typical values
recalled from operating practice, not Boeing's):

- **Electrical:** nothing works without the battery. The AC buses come from ground power (until
  the pushback unplugs it), the APU's generator or the engines' generators. Without AC power the
  displays are dark, and the electric hydraulic pumps and the fuel pumps stop.
- **APU:** START takes 45 s to on speed; its generator and its bleed are separate switches.
- **Hydraulics:** system A (engine 1's pump, electric pump 2) works the nosewheel steering and
  the gear's retraction; system B (engine 2's pump, electric pump 1) the flaps. Without pressure
  they do not move.
- **Bleed air:** the APU's bleed gives 40 psi in the duct, 28 with a pack running. The starters
  need it: with a pack left on the engine motors only to 22 % N2, and with no bleed not at all.
- **Engine start:** the start switch to GRD and the starter motors the engine to about 30 % N2
  in 20 s; at 25 % the start lever to IDLE gives fuel and ignition; the starter cuts out at 56 %
  and the engine settles at idle, some 45 s in all. The lever moved below 20 % N2, with the fuel
  pumps off or with no starter aborts the start: START ABORTED, and the lever must be at CUTOFF
  for 20 s before another try. A start lever to CUTOFF shuts an engine down.
- **IRS:** aligns in 90 s (a real alignment takes 7 to 10 minutes).
- **Fire warning test:** the switch held at TEST gives the bell and the lights for 3 s.
- **The cabin:** with a pack running on bleed air it is held at a quarter of the aircraft's height
  (8,000 ft at most), climbing at 500 ft/min; with the packs off it follows the aircraft, and
  CABIN ALTITUDE warns above 10,000 ft. The page shows the cabin altitude and the pressure
  difference. (This game's flights stay below 10,000 ft unless you climb there.)
- **Exterior lights:** position, anti-collision, strobe, taxi and landing lights. They are seen on
  the aircraft in the replay, as their switches are (all on where the systems are not modelled).
- **Without power** the displays, the mode control panel's windows, the standby instruments and
  the gear lights are dark; the standby instruments come back with the battery.
- **The tug** comes only with the battery on, the APU on the bus and the anti-collision light on.
- **The take-off briefing** adds what the systems still need: generators, hydraulics, the IRS,
  the yaw damper, probe heat, the anti-collision light.

The checklists: POWER UP (battery, ground power, IRS, fire warning test, position lights), BEFORE START (APU and its
generator, fuel pumps, electric hydraulic pumps, APU bleed with the packs off, anti-collision
light, the pushback), ENGINE START (2, then 1), AFTER START (generators, probe and window heat,
packs on and APU bleed off, APU off, yaw damper, IRS aligned) and BEFORE TAKE-OFF (flaps, trim,
autobrake RTO, parking brake, strobe and landing lights on the runway). A crew that knows the flow is ready to taxi in about four minutes.

Not modelled: the many switches that do not change how this flight goes (the overhead has
several hundred), and the lights' beams on the ground.

### Take-off

The second stage (`js/takeoff.js`). The **Take-off** start is lined up on the runway with the
engines at idle, flaps 5 and the trim set, held on the parking brake; from the gate the same rules
start when the aircraft is on the runway.

- **Speeds** come from this flight model, not Boeing's tables: V2 is 1.2 times the stall speed with
  the take-off flaps, VR 10 kt below it, V1 3 kt below VR (8 kt on a wet runway). At 62 t: 145 /
  148 / 158 kt with flaps 1, 140 / 143 / 153 with flaps 5, 135 / 138 / 148 with flaps 15, a few
  knots above a real 737-800's. They are bugs on the speed tape (V1, R, V2) and in the message.
- **Configuration:** flaps 1, 5 or 15, the trim within 1.5° of the take-off setting (4.0° nose up
  with flaps 1 and 5, 5.0° with flaps 15), speedbrake down, parking brake released. On the runway
  the message names what is not set; take-off thrust with any of it wrong gives TAKEOFF CONFIG
  and a caution tone.
- **Calls** by the pilot monitoring, recorded in the flight deck's voice: "eighty knots", "V one",
  "rotate", "positive rate".
- **Rotation:** pull at VR at 2 to 3° a second towards 15°. The aircraft lifts off about 4 s later
  near V2 + 8 at about 10° of pitch, some 1,200 m down the runway, and passes 35 ft near V2 + 15.
  The tail touches at about 11° with the wheels on the ground.
- **Thrust:** `T` (TO/GA) on the ground sets the take-off thrust selected. Before the roll the
  autothrottle switch (`Q`) steps through the ratings: TO (full), TO-1 (thrust levers at 90 %,
  about 92 % N1) and TO-2 (80 %, about 84 % N1). VR and V2 go with the weight and the flaps, not
  the thrust; V1 comes down where the runway becomes the limit (below). At 62 t TO-2 lifts off
  after about 1,930 m against 1,220 m.
- **V1 and the runway:** V1 is 3 kt below VR (8 kt when wet) unless a rejected take-off from
  that speed would not stop on the runway: then it is the highest speed that does, for the
  thrust selected, the weight and the surface, and the briefing says so. At 78 t and TO-2 it is
  143 kt against 159 at full thrust; rejected there in a test the aircraft stops 400 m before
  the end, and 15 kt later it leaves it. An estimate from the model's own figures.
- **Fuel:** a departure carries 6 t at 62 t, 10 t at 70 t and 14 t at 78 t, and burns it: 0.11 kg/s
  an engine at idle, 1.22 at take-off thrust (a CFM56-7B26's, in outline). The weight falls with
  it, the speeds follow, and the engines stop if it runs out. The overhead panel page shows it.
- **Weight:** the menu offers 62 t, 70 t and 78 t for a departure. The speeds, the trim and Vref
  follow the weight; at 78 t the speeds are 159 / 162 / 172 kt and the lift-off comes after about
  1,900 m at full thrust. Approach starts keep the 62 t landing weight.
- **Rejected:** closing the thrust levers on the roll rejects the take-off; it ends when the
  aircraft has stopped. The autobrake's RTO position (`N` on the ground before a flight; set at the
  line-up start) gives maximum braking by itself when the levers are closed above 90 kt, and does
  nothing below it, as on the aircraft. Lift-off puts the selector to OFF.
- **Engine failure** (the menu's option for a departure): an engine fails 20 kt before V1, where
  the answer is to stop, or just after V1, where it is to go; "surprise me" draws one of those or
  none. The failed engine runs down in about a second and the nose swings towards it at up to
  5° a second: rudder at once towards the engine still running holds the runway (a scripted pilot
  who leads with 60 % rudder stays within 3 m of the centreline; one who only reacts to the heading
  reaches 17 m of the runway's 22.5). On one engine, rotate a little slower and keep the nose
  below 10° until airborne: the aircraft lifts off near V2 after about 1,360 m at 62 t and
  climbs at about 1,000 ft/min at V2 + 10. That take-off ends at 1,500 ft and is graded on the
  decision too. At 78 t the climb on one engine is only about 200 ft/min, and with reduced
  thrust the levers must go to full after the failure.
- **After take-off:** at 1,000 ft the crew is told to lower the nose, accelerate and retract the
  flaps; at 1,500 ft to set climb thrust (the levers at 90 % or less). A flap setting may be
  selected above 1.3 times its stall speed and not below 400 ft; 250 kt is the limit.
- **The end:** 3,000 ft above the runway, with a debrief out of 100: configuration 10, centreline
  on the roll 15, rotation speed 15, rotation rate 15, lift-off attitude 10, gear up within 8 s of
  the positive rate 5, climb speed (V2 + 10 to 25 between 35 and 1,000 ft) 15, track 5, and the
  clean-up after take-off 10. A tail
  strike, leaving the runway or damage fails it. A rejected take-off is judged on the decision
  (before V1) and on stopping on the runway.

The landing warnings stay quiet during a take-off ("too low, gear" as the gear comes up), and the
terrain warning now looks along a climbing flight path, so rising ground that the climb clears
is no threat (this also applies to go-arounds).

### The whole flight

With **After take-off** set in the menu to **circuit and landing** or **land, taxi to the gate** (from
the gate there is one choice, **land, back to the gate**), the flight
does not end at 3,000 ft. The take-off is scored there and kept, and a controller's vectors
lead round the left-hand circuit the chart draws for the missed approach (`js/circuit.js`):
heading 180 climbing to 3,000 ft, heading 090 on the downwind 4 nm south of the runway, heading
360 on the base leg 13 nm out, heading 300 to intercept, then "established, cleared to land" and
the ILS as on any approach. Each vector is given as its leg begins, with the turn's own radius
allowed for; the navigation display shows the circuit and its heading bug follows the vectors.
From the runway the flight takes about 19 minutes. The debrief is the landing's, headed by one
line each for the take-off and the landing, and the score is the average of the two
(back at the gate the taxi in counts too, below); a landing
that fails fails the flight, and a rejected take-off ends it on the runway.

The flight burns about 0.9 t of fuel on the way round, so it lands that much lighter and Vref
follows. From 70 t and 78 t the landing is still above the aircraft's maximum landing weight
(66.4 t): the debrief notes it as an overweight landing (a 737 cannot dump fuel; a crew would
hold to burn it off or land and have the aircraft inspected).

**Flight School** (training mode) has a departure's own pages: eight from the gate (pushback and
engine start, taxi, the configuration, thrust and the calls, the rotation, the climb, an engine
failure, the grading), the last six from the runway. During the flight the instructor prompts
the taxi speed, the rotation, the gear, the climb speed, the flaps and climb thrust.

On one engine the approach is flown and landed with flaps 15, as a 737 does (less drag, and a
go-around still possible); the debrief takes that as the right setting.

### To the gate after landing

A whole flight that started at the gate ends there (`js/taxi-in.js`). One from the runway does with
**After take-off: land, taxi to the gate** chosen in the menu, and an arrival with **After landing:
taxi to the gate**. Otherwise a flight ends where it stops on the runway.

- **The landing is scored at 30 kt**, as the roll-out ends; the replay stops there too. From here
  the rudder control works the tiller, as on the way out. A landing that failed ends where it stops.
- **The exit** is the next connector the aircraft can slow down for (1 m/s²); the message names it
  and the line on the pavement shows the way to stand 4: by taxiway A from A1, A2 and A4, straight
  across it from A3. Rolled past, the next one is given; another connector taken, the line starts
  again from it; with none left, it leads round a turn on the runway (15 m radius, at walking pace).
- **After landing,** clear of the runway: speedbrake down, flaps up.
- **The stand:** the display on the terminal in front of stand 4, as airports have them, counts the
  metres down to the mark with an arrow towards the line, then STOP, and OK once parked. The step
  control sets the parking brake and then stops the engines; the jet bridge comes out as they run
  down. (It is there when the flight begins, and pulls back for the pushback.) Stopped anywhere
  else, the step control offers to end the flight there instead.
- **With the full procedures** the overhead panel has two more checklists, AFTER LANDING and
  SHUTDOWN: the lights and probe heat, the APU or the stand's power, the start levers to CUTOFF, then
  the beacon, the pumps and the window heat. The flight ends when you say so.
- **Graded out of 100:** the exit made 10, taxi speed 25 (about 15 kt, 8 in the turns), every wheel
  on the pavement 20, the after-landing items 10, the parking 25 (full marks within 0.6 m of the mark
  and the line, none from 3 m), the shutdown 10. It counts a fifth of the flight's score; the rest is
  the landing's, or the take-off's and the landing's in equal parts. Overrunning the stand into the terminal fails the flight. Ended
  before the stand, it is not counted at all.

The demo flies it too (`js/arrival-pilot.js`). In 25 flights over the four weathers, light and heavy,
on two engines and one, with both sets of procedures, it parked within 0.3 m of the mark every time,
and so did the autoland demo in 24 arrivals from the three finals. From gate to gate takes about 27
minutes, four to eight of them taxiing in.

### The runway in use

The wind decides it. Each weather has a westerly day, with runway 27 in use, and an easterly one, with
the same wind from the other side of north and runway 09. Which day it is is drawn as the menu opens; every
weather card shows its wind and its runway. **Runway** next to Weather chooses it instead: 27 or 09,
each with a wind that suits it. Strong Tailwind is the exception it is there for: the wind is behind you on
either runway. `?runway=09` in the address fixes the day.

| Weather | Westerly day: 27 | Easterly day: 09 |
|---|---|---|
| Clear | 260° / 6 kt | 100° / 6 kt |
| Strong Tailwind | 090° / 18 kt | 270° / 18 kt |
| Heavy Crosswind | 350° / 28 kt | 010° / 28 kt |
| Severe Storm | 320° / 22 kt | 040° / 22 kt |

The wind is as strong along the runway and across it on both, so neither is the harder one. The crosswind
comes from the right on 27 and from the left on 09.

Everything follows: an ILS of its own (IWV 108.90, course 090°) with its approach chart, fixes and missed
approach; the approach lights, PAPI and touchdown zone lights at the west end; the pushback with the nose
to the west, taxiway A to A1, the exits A2 to A5 on the right and the way back to the stand; the vectors, round
a left-hand circuit to the north; the controllers' clearances and winds; the other aircraft; the demos, the
lessons, the debrief's maps and the replay.

**How it works.** `RUNWAY` (`js/config.js`) is the runway in use, set by `useRunway()` as a flight begins. The
procedures of 09 are those of 27 turned by 180° about the middle of the runway: a rule written for 27 holds
for 09 with x and z multiplied by `RUNWAY.dir`, and what is worked out once (headings, names, the chart's
frame, the last connector) is worked out again when the runway changes (`onRunway()`). The airport
itself does not turn: the terminal and the taxiway are south of both. What the controllers say differently
has a recording of its own, `<id>-09`; a flight loads the ones for its runway.

**The land under it.** The west side has the same survey and photographs as the east, with sharp 0.5 m tiles
along its last 8 km too (`tools/fetch-ground-detail.mjs`; a flight loads those of its own approach). It is
farmland, without the hand-made villages and woods of the approach to 27. The survey ends 12 nm west of the
threshold: beyond that the ground goes on as its own mirror image, which only the start of the full
approach flies over.

`test/runway.test.mjs` (in `npm test`) checks that the wind and the runway agree, that every procedure is
the turned one, that every wheel stays on the pavement, and that nothing on a flight to 09 says 27; it flies
the take-off with and without an engine failure, the three arrivals, a go-around and the whole flight, in every
weather.

### Air traffic control

The controllers are heard on the radio, and the first officer calls them and reads their clearances
back (`js/atc.js`). Your callsign is Kestrel 421. **Air traffic control** in the menu's settings turns
it off; then nothing is said and nothing is waited for. The words are on the screen as they are
spoken, so it works without sound.

- **At the gate** the pushback step asks for the pushback; the tug comes with the approval, about
  ten seconds later. With both engines running the first officer asks for the taxi, and the step to
  release the parking brake comes with the clearance.
- **On the taxi** you are passed to the tower along taxiway A, and told to line up and wait before you
  reach the holding point.
- **On the runway,** lined up, you are cleared for take-off with the wind. Going on to the runway or
  setting take-off thrust before the clearance is told at once and noted in the debrief; it costs no
  points.
- **In the air** you are passed to departure at 1,200 ft. A whole flight has its vectors round the
  circuit, and the ILS clearance with the last one. An arrival is cleared for the ILS, from the full
  approach first down to 3,000 ft, and the tower clears you to land with the wind inside 7 nm.
- **After the landing,** when you taxi in, the tower gives the exit (another, if you roll past it)
  and ground the way to the stand.
- **When things go wrong:** a go-around takes the landing clearance with it, and there is a new one on
  the next approach; a rejected take-off is reported; an engine failure after V1 is a mayday once
  the aircraft is climbing.

There are four voices for your own flight: ground, tower, the approach and departure controller, and the first officer,
whose voice is the one of the flight deck's callouts. The other aircraft's crews have four more. Nobody speaks between 80 knots and 500 ft on a
take-off that waited for its clearance. The radio has a channel of its own: a callout or a warning is
never held up by it, and turns it down while it is spoken.

All that can be said is 203 phrases (63 of them for the Alps), whole sentences recorded one by one (`audio/radio/`, 3 MB, of
which a flight loads the 1.2 MB for its runway after the callouts on the first tap). The winds and headings in them come from the scenarios'
and the circuit's own data. After changing a phrase, run `node tools/radio-phrases.mjs`, delete its
clip and run `tools/make-voice.py --radio --missing`; `test/atc.test.mjs` fails while the list, the
recordings and the code differ. As a check that they can be understood, a speech recogniser (Whisper
small.en) was given every clip with its radio effect: it heard 98.8 % of the words of a flight
on runway 27, and most of the rest were its spellings of Westhaven and Merlin; of 09's own phrases 95.5 %, for it
writes "runway zero niner" as 09R.

### Other aircraft

The airport is not yours alone (`js/traffic.js`). Up to four airliners push back, taxi, take off, land
and park while you fly. **Other aircraft** in the menu's settings turns them off.

- **From the gate,** Falcon 88 leaves the stand next to yours as you push back, taxis ahead and takes
  off first. As you taxi up behind it, Osprey 315 comes down the approach: you hold short of the
  runway, it lands about 90 m in front of you, and once it has passed you line up behind it. The
  take-off clearance comes when it has turned off.
- **On an approach** Osprey 315 lands about 6 nm ahead of you. You are number two, and cleared to land when it
  has left the runway. Heron 62 waits at the holding point and takes off once you have vacated.
- **On a whole flight** both happen: Merlin 74 is the one ahead of you after the circuit.
- **From the runway** Osprey 315 is just turning off as you wait for the take-off clearance.

What starts each of them is something you do, not a clock, so you meet them whether you are quick or
slow. They follow the taxiways, the glidepath and the runway on rails, at an airliner's speeds, keep
their distance on the taxiways and use the runway one at a time. If you are on it when one is on
short final, it goes around.

**Not waiting has consequences.** Taxiing up too close behind one gives a warning, and a collision ends the
flight. With an aircraft still on the runway on your short final you are told to go around; landing all the same is
noted in the debrief. The demos wait and go around as you should.

They are the two airliner models that stand at the terminal, with a shadow on the ground and their
navigation, strobe, beacon and landing lights, which are what you see of them at night. The
navigation display shows those in the air as a diamond with the height above or below you in hundreds
of feet. You hear one passing close, and their calls to the tower while you are on its frequency. The
replay shows them too. Without air traffic control in the settings they fly just the same, and the message
line says when to hold short.

`test/traffic.test.mjs` (in `npm test`) flies with them from every start and in every weather: nobody
comes within 45 m of anybody else, nobody rolls on a runway with someone on it, no approach has to
be broken off, and the scores are what they are without them. It also does what it should not: enters the runway early, runs into one, lands
behind one that has stopped on the runway.

Simplifications: they do not react to the wind, they always use the same stands and exit (A2), and
one that goes around flies away and does not come back.

### The logbook

Every flight you finish is written down (`js/logbook.js`), and **Logbook** in the menu and on the results
screen opens it (`Y` on a controller; `Escape`, `B` or ✕ goes back).

- **The results screen** says what the flight means for it: your best landing or take-off in that
  weather and what it was before, your smoothest touchdown, or the score that is still to beat.
- **The page** has your flight time, how many landings were safe, the best in each weather, the scores
  one flight after another with the average of the last five, and the list of flights: when, what was
  flown, the weather and the runway, the touchdown, the score.
- **A flight in the list opens its debrief again,** with its table and its map. So does a best score.
- **Best scores are the check rides'.** Flight School's flights are logged and count for the time and the
  landings, but its instructor and flight director help. A demo is not logged, nor is one you took over.
  A rejected take-off is logged, and is no best take-off.
- **Going back to the menu early** keeps what was scored by then: the take-off if you leave on the circuit,
  the landing if you leave on the way to the gate. Before that nothing is written down.

It is kept on the device, in that browser's storage for the site; nothing is sent anywhere. The
flights take about 300 bytes each and all stay. The debriefs of the last 100 are kept too, and those of
the best scores: up to 8 KB each, because the path keeps only the points that bend it (the map stays
within a pixel or two of the recorded one). When the storage is full the oldest debriefs make room.
A browser that keeps nothing (some private windows) has the logbook until the page closes, and says so.

**Save a copy** writes the whole book to a file, and **Load a copy** adds a file's flights to the book, each
once: that moves it to another browser or phone. It matters on an iPhone. Safari may clear a site's storage
after a week without a visit, and the game on the Home Screen has a storage, and so a logbook, of its own.
**Erase** asks first.

`test/logbook.test.mjs` (in `npm test`) writes down real flights: a landing, gate to gate on 09, an engine
failure, a crash, flights left early. It checks the totals and bests, the kept maps against the recorded
ones, two tabs at once, storage that is full or refuses, and copies, hostile ones included. E18 of the
browser suite uses the page with the mouse, the keys, a controller's buttons and touch, at five phone and
tablet sizes.

### The departure demo

**Watch a departure demo** in the menu flies the departure that is selected there, with its
weather, weight, procedures and engine failure (`js/departure-pilot.js`). It works the aircraft
through what a player has: the step control, the overhead panel's switches, and the same tiller,
thrust, brake, flap, gear, trim and column inputs.

- **From the gate:** the pushback, both engines, flaps 5, the trim and RTO, then the taxi line at
  15 kt and 8 kt in the turns, and a stop lined up on the runway: about eight minutes to 3,000 ft.
- **With the full procedures** it works the panel from cold and dark, one switch at a time in the
  checklists' order. Open the panel (`O`) to watch; it stays a demo until you move a switch.
- **The take-off:** both engines spool up together before take-off thrust is set, the nosewheel is
  held down to VR, 2.5° a second to 9° until the wheels are off (the tail touches at about 11°),
  then V2 + 17 with pitch, the flaps on schedule and climb thrust.
- **An engine failure:** stopped before V1 with RTO, speedbrakes and reverse; after V1 flown away
  on one engine at V2 to V2 + 20.
- **A whole flight** goes on with the autoland round the circuit to the landing, on one engine too,
  and from the gate back to it.
- **Taking over:** any flight control, or the parking brake, a step or a panel switch. The step
  control then offers the step the departure is at.

In 72 flights over the four weathers and three weights it never struck the tail or left the runway,
and scored 94 or more in all but two, 80 and 84 at 78 t in the storm's gusts. In Flight School the instructor says
what to watch for. The same climb law drives Flight School's flight director after a hand-flown
lift-off, until the take-off is complete.

During a take-off the displays show its numbers, not the landing's: the target speed (VR on the
runway, V2 + 15 in the climb, then the clean speed), V2 on the mode control panel, the take-off
configuration on the lower display, and in training the before- and after-take-off checklists.

## Departure: plan and research

The game began on final approach. This is the plan by which the other half of a flight was added:
from the gate, through pushback, engine start and taxi, to the take-off and climb. It records
what was measured on the flight model at the time, what was missing and the order of work. All of
its stages are done.

### What the flight model already does

Measured with the unchanged physics (`js/physics/aircraft.js`), clear weather, 62 t, flaps 5,
full rated thrust from a standstill on runway 27:

| | Measured |
|---|---|
| 80 kt | 14.6 s |
| 145 kt (rotation started) | 26.4 s |
| Lift-off | about 3 s after rotation, 1,130 m from the start of the roll |
| 35 ft | 1,300 m |
| Climb, gear up, 15° pitch | about 3,600 ft/min at 180 kt |

That is in the range of a 737-800 at this weight and thrust (figures recalled from typical
performance, not checked against Boeing's documents). The sprung gear, tyre grip, brakes, wet and
grass surfaces, tail and engine strikes, gear retraction, engine spool-up and an engine failure
with windmilling drag are all modelled already. The airport has a parallel taxiway, five
connectors, an apron and five gates, and the physics tells taxiway from grass.

### What was missing

| Area | Gap | Size |
|---|---|---|
| Taxi physics | Idle thrust is almost nothing (the aircraft does not move at idle; 1 kt after 30 s at 15 % lever). The pedals steer the nosewheel ±7°, a 118 m turn radius: taxi turns need the tiller's 78°. Differential braking, a parking brake. | Medium |
| Take-off physics | The weight is fixed at a landing weight; take-off trim; rotation tuned so a normal pull keeps the tail clear (a crude full pull struck it). | Medium |
| Speeds and thrust | V1, VR and V2 from weight, flaps and wind; reduced-thrust take-off; speed bugs on the tape. | Medium |
| Procedures and warnings | Take-off configuration warning; the "80 knots", "V1", "rotate" and "positive rate" calls; a rejected take-off with RTO autobrake; the flap retraction schedule; thrust reduction at altitude. | Medium |
| Controls | Tiller, parking brake and differential brakes on keyboard, touch and controller. The phone layout is the hard part: it is already full. | Medium to hard |
| Airport for taxiing | A free gate, stand lead-in lines, hold-short lines and signs, taxiway names, a route to follow. | Medium to hard |
| Pushback and engine start | A tug, an engine start sequence, the before-taxi flow. | Hard if done in full |
| Game flow and grading | Scenarios, starts, the debrief, the scoring, Flight School and the chart are written around landing. A take-off needs its own scoring (centreline, rotation rate, tail clearance, speed, flap schedule) and lessons. | Hard, by volume |
| Autoland's counterpart | A demonstration departure needs its own controller. **Done** (see *The departure demo*). | Medium |
| After take-off | A departure route, then an end at a set altitude or a circuit back to land. The detailed scenery is built for the eastern approach. | Medium |

### Reference procedure (737-800, simplified)

Recalled from standard operating practice, to be checked against a flight crew operations manual
before each stage is graded:

- **Pushback:** parking brake released on the tug's call, the tug pushes the aircraft back and
  turns its tail onto the taxi lane, parking brake set, tug disconnected. The engines are usually
  started during the push or once it stops.
- **Engine start:** engine 2 first, then engine 1: starter engaged, fuel at about 25 % N2, light-off,
  the starter cuts out near 56 % N2, and the engine settles at idle (about 21 % N1) some 40 s after
  the start.
- **Taxi:** idle thrust keeps a light aircraft rolling; about 30–35 % N1 breaks it away. Around
  20 kt on straights and 10 kt or less in turns. The tiller turns the nosewheel up to 78°, the
  pedals 7°.
- **Before take-off:** flaps (1, 5, 10, 15 or 25), stabiliser trim for the centre of gravity,
  speedbrake down, autobrake RTO.
- **Take-off:** about 40 % N1 to let the engines stabilise, then take-off thrust; "80 knots";
  "V1" (the stop decision is made by then); "rotate" at VR, 2–3° a second to about 15°; the tail
  strikes at about 11° with the wheels on the ground; "positive rate", gear up; climb at V2 + 15
  to 20 kt.
- **After take-off:** thrust reduced to climb power at about 1,500 ft above the field, then
  acceleration and the flaps retracted on schedule; 250 kt below 10,000 ft.
- **Rejected take-off:** below V1: thrust levers closed, RTO autobrake (maximum braking, armed
  above 90 kt), speedbrakes up, reverse thrust.

### Stages

1. **Gate, pushback and a simplified engine start**, then taxi basics (idle thrust, tiller, parking
   brake). **Done** (see *From the gate* above).
2. **Take-off from the runway:** flaps and trim set, the calls, rotation, climb to a set altitude,
   graded. **Done** (see *Take-off* above).
3. **Taxi to the runway:** a route to follow, hold-short line, line-up, signs and markings. **Done**:
   the route, the holding position markings, the clearance, the taxiway names and the signs.
4. **Failures and depth:** rejected take-off, an engine failure at V1, reduced thrust, a choice of
   weight. **Done**: the rejected take-off with RTO autobrake, the engine failure before and
   at V1, reduced thrust and the weights.
5. **The whole flight:** take off, fly the circuit and land. **Done** (see *The whole flight*).
6. **Full gate procedures:** a cold and dark flight deck, APU, electrical, hydraulic and fuel
   panels, the complete engine start and the checklists. **Done** as an overhead panel page (see
   *The full procedures*); the 3D flight deck's own switches are still not interactive.

## Architecture

The game is layered so that each part can change, or be tested, on its own. Arrows point from
a module to what it uses; nothing points back up.

```
                          main.js  (builds and wires everything, runs the frame loop)
        ┌──────────────────┬───────────┴───────┬──────────────────────┐
  Presentation         GameView            Game (rules)          player's devices
  sound, vibration,    aircraft, flight    state machine,        InputManager + touch,
  screens              deck, world         actions, go-around,   tilt, gamepad
  (listens to the      (reads the          finish, grading,      (send actions; move
   game's events)       game's state)      instructor            the controls when asked)
                                               │
                        ┌──────────────────────┼─────────────┐
                  FlightControls           Simulation      GPWS
                  one owner of the         fixed 120 Hz    callouts and
                  aircraft's controls      steps           warnings
                  (player or autoland)         │
                                   physics/  +  avionics.js
                                   flight model   runway geometry, ILS, Vref
```

- **Physics** (`js/physics/`) knows only the aircraft, the air and the ground. It publishes its
  state after every step; the Simulation adds the approach geometry through a hook
  (`js/avionics.js`), so the flight model knows nothing about runways.
- **The rules** (`js/game.js`) have no DOM, Three.js or sound, and run in Node
  (`test/game.test.mjs`). They say what happened through events (`state`, `control`,
  `touchdown`, `damage`, `finish`, `message`, …). They never call the screen or the speakers.
- **The controls** of the aircraft have one owner (`js/flightcontrols.js`). Either the player's
  devices or a demo's pilot has command, and grabbing a control takes it back. Gear, flaps and
  the other switches are applied in one place. The Flight School flight director flies a copy.
- **Presentation** (`js/presentation.js`) turns the events into sound, vibration and screens, and
  looks after the devices around a flight (they only fly while flying; the mouse yoke comes back
  after a pause).
- **The view** (`js/view.js`) places the aircraft from the published state and draws the flight
  deck and the world; it never changes the game.

## Project structure

| Path | Contents |
| --- | --- |
| `index.html`, `css/style.css` | Page, menu, HUD, Flight School and results overlays |
| `js/main.js` | Boot, wiring, frame loop, test hooks (`window.__sim`) |
| `js/game.js` | The rules: state machine, actions, go-around detection, finish and grading, instructor hints; emits events |
| `js/flightcontrols.js` | The one owner of the aircraft's controls: player or autoland in command, discrete actions, the flight director's copy |
| `js/avionics.js` | Runway-relative geometry, ILS deviations, Vref, terrain ahead |
| `js/presentation.js`, `js/view.js` | Sound, vibration and screens from the game's events; the 3D view from the game's state, and the cockpit and head-up views |
| `js/hud.js` | The head-up view's display: conformal geometry (tested in Node) and its drawing |
| `js/nav.js` | Navigation data (the airport, the ILS of the runway in use and its coverage, the fixes, the missed approach, the MSA) and the ILS signals |
| `js/nd.js`, `js/chart.js`, `js/debrief.js` | The navigation display, the approach chart and the debrief map: each a pure model (tested in Node) and its drawing |
| `js/sim.js` | Fixed 120 Hz simulation loop and approach placement |
| `js/config.js` | Aircraft data, runway, scenarios and starting points |
| `js/physics/` | Flight model and landing gear (`aircraft.js`), atmosphere and wind, terrain |
| `js/world/` | Terrain, airport, runway textures, airfield lights and PAPI, weather; the sky and haze model (`sky.js`); lighting, shadows and post-processing (`scene.js`) |
| `js/cockpit/` | 3D flight deck and the canvas-drawn displays |
| `js/input.js`, `js/audio.js`, `js/gpws.js` | Keyboard, mouse yoke and touch input, synthesised sound and the recorded voice, warning system |
| `audio/voice/`, `audio/radio/`, `tools/make-voice.py`, `tools/radio-phrases.mjs` | The voice callouts and warnings, and the radio (MP3 clips and their phrase lists), and the scripts that record them |
| `js/atc.js` | Air traffic control: the phrases, who says what when, the clearances |
| `js/logbook.js`, `js/logbook-view.js` | The logbook: the flights, the best scores, the kept debriefs, copies; its page |
| `js/traffic.js`, `js/world/traffic-view.js` | The other aircraft: where they are and what they leave free; how they are drawn, lit and heard |
| `js/touch.js`, `js/platform.js`, `js/controls.js` | On-screen touch controls; phone support (orientation, full screen, pausing, wake lock, adaptive resolution); the control glossary that words hints for keys, touch or tilt |
| `js/tilt.js`, `js/haptics.js`, `js/gamepad.js` | Tilt steering from the motion sensor; vibration and controller rumble; game controllers |
| `manifest.webmanifest`, `icons/`, `tools/make-icons.mjs` | Home-screen app: manifest, icons, and the script that renders the icons |
| `js/evaluate.js` | Landing grading and outcomes |
| `js/place.js`, `js/alps/` | Where the game is flown and the menu's choice of it; the Alps: heights, land, city, woods, streets, and the ways through the valley (`route.js`) |
| `js/takeoff.js`, `js/pushback.js`, `js/taxi-route.js`, `js/circuit.js` | A departure: speeds, calls and grading of the take-off; the tug; the taxi route; the vectors round the circuit |
| `js/systems.js` | The aircraft's systems for the full procedures: electrics, APU, fuel, hydraulics, air, engine start, checklists |
| `js/taxi-in.js` | The taxi back to the gate: exits, routes, docking and grading |
| `js/departure-pilot.js`, `js/arrival-pilot.js`, `js/demo-crew.js` | The demos' crews on a departure (also Flight School's flight director in the climb) and on the taxi in, and what they share |
| `js/autopilot.js`, `js/autothrottle.js` | Test pilot used by the tests and the autoland demo; the autothrottle it flies, and the player's optional one |
| `js/autoflight.js`, `js/mcp-panel.js` | The player's autopilot: its modes and how it flies them; its panel on the screen |
| `vendor/`, `tools/minify-vendor.mjs` | Three.js, its post-processing add-ons (`vendor/addons/`) and cannon-es (no install needed to play); the tool writes the first and the last from their npm packages, minified |
| `test/` | Test suites, playtest harness and findings (below) |

## Testing

### Setup

The physics suite needs only Node.js 18 or newer. The browser tests use
Playwright with headless Chromium:

```bash
npm install
npx playwright install chromium
```

The browser tests start their own local web server and force software
rendering (SwiftShader), so they run the same on any machine, with or without a
GPU. Software rendering is about 95% of each frame's cost: 0.6–3 drawn frames per
second, against 30–50 when the 3D scene is not drawn. So the pages run with the
3D drawing switched off (`window.__sim.setDrawing(false)`). The game loop, physics,
rules, displays and interface all run as usual. A frame is drawn for every
screenshot (`window.__sim.drawNow()`). E1 and E16 check drawn pixels, and E16
draws every scenario by day and night on both graphics tiers.

Every browser script launches Chromium through `test/browser.mjs`, which reads these
environment variables:

| Variable | Effect |
| --- | --- |
| `VISUAL_GPU` | The ANGLE backend: `swiftshader` (default) or `metal` on macOS hardware |
| `TEST_TIMEOUT_SCALE` | How much explicit waits and page timeouts stretch (default 3 under SwiftShader, 1 on hardware); a single software-rendered frame of the full scenery can take over 30 s on a busy machine |
| `RENDER_SCALE` | Under SwiftShader, the share of its pixel ratio at which the scenery suites that opt in draw the 3D view: placement, joins, approach sites/scenery, authored scenery and tree shade (default 0.5; `1` for full resolution). Their image checks keep wide margins at 0.5. Page size and screenshot dimensions are unchanged |
| `TEST_PROFILE=1` | Logs every page call taking a second or more, to find slow steps |

Missing- and invalid-data fallback checks load only the scenery data
(`loadSceneryData` in `test/scene-ready.mjs`), not the near-tree models or the shader
warm-up.

### Automated suites

`npm run test:instruments` compares the live cockpit displays against a supersampled
reference during subpixel motion, then exercises the native phone PANEL/MAP controls.
The sampling regression also runs in `test:all` and defaults to SwiftShader.
`test/instrument-benchmark.mjs` separately measures the actual application RAF and live
display uploads on hardware; the scenery-only benchmark does not include that work.

`npm run test:phone-cockpit` checks full-scene phone/tablet/desktop framing and
instrument-view interactions, including native-resolution PFD rendering, control
clearance and transitions through MAP and Flight School. `npm run test:landing-experience`
flies the full-scene phone autoland through flare and rollout; `RECORD=1` also records
the visible controls and instruments (requires Playwright's ffmpeg download). These
are browser emulations, not physical-phone usability or performance measurements.

`npm run test:landing-lights` checks steady-lamp brightness and position during
subpixel motion, depth/cloud occlusion and PAPI colours, then captures full-scene
final/flare/night/storm views on both tiers. `RECORD_VIDEO=1` records their matched
camera paths. These checks default to SwiftShader; hardware pacing is measured
separately by `test/render-benchmark.mjs`.
The isolated light-sampling regression also runs in `npm run test:all`.
The landing-light suite checks the displayed PAPI colours in the daytime and
night cockpit. Run `node test/papi-approach.mjs papi-after` to capture the
six-second descent for `test/papi-review.html`. For the comparison, run the
same command with `papi-before` and set `REVIEW_ROOT` to a checkout of `fec8d0c`.

`npm run test:runway` checks the actual runway shader against a supersampled
reference at approach/flare/rollout angles and checks its depth/coverage boundary,
then exercises full-scene runway surfaces and the missing-scan fallback. The
sampling regression is also in `test:all`. `RECORD_VIDEO=1 node test/runway-motion.mjs`
records identical fixed-step autoland paths on desktop and phone framing, starting
about 34 seconds before touchdown and continuing to a stop. Capture pacing is not
performance evidence. `BENCHMARK_MODES=forward,flare,storm,rollout` selects landing
views in `test/instrument-benchmark.mjs`, including live cockpit updates.

`npm run test:airport-ground` checks metric taxiway paint during subpixel motion,
then captures pilot and airport views on both tiers and ray-checks 45 pavement joins
against the wheel surfaces. `AIRPORT_VIEWS=flare,junction` limits the full-scene
captures for slower renderers. The paint probe runs in `test:all`; the graphics
group also guards the pavement joins without adding a second scenery load. Use
`RECORD_VIDEO=1 node test/runway-motion.mjs airport-ground-motion-after` for a matched
landing recording and `node test/airport-ground-review.mjs --verify` to assemble and
verify the local review once its before/after captures and benchmarks are available.

`npm run test:labels` verifies the source-derived forward-label asset, compares its
subpixel motion with supersampled source geometry, and checks desktop/phone views
and asset-failure fallback. The asset check is in `npm test`; the sampling probe is
in `test:all`. Rebuild the derivative with `node tools/prepare-cockpit-labels.mjs`
whenever the high-detail cockpit asset changes.

`npm run test:edges` checks phone edge filtering, display/colour preservation and
resource release, then compares full landing views with a supersampled reference.
The small software-renderer probe is also included in `test:all`. Use
`node test/landing-edge-motion.mjs` for paired camera pans and
`node test/landing-edge-review.mjs --verify` for the local review, after captures
and benchmarks have been collected. Recorded motion is not an FPS measurement.

| Command | What it checks | Time |
| --- | --- | --- |
| `npm test` | Node, no browser: physics (71 checks in 13 groups), the flight model against published data (22 checks in 7 groups), phone features (59 checks in 7 groups), game controllers (40 checks in 6 groups), the sky model (12 checks in 3 groups), the head-up display (23 checks in 5 groups), navigation (57 checks in 4 groups) and the game's rules (99 checks in 10 groups), below | ~10 s |
| `npm run test:e2e` | The real page in Chromium: 270 checks in 17 groups (below), run in 3 parallel processes (`test/e2e-parallel.mjs`) | ~13–17 min |
| `npm run test:e2e:quick` | The same without the four landings flown in real time (E9, E11, E13, E15) | ~6 min |
| `node test/e2e.mjs only=<groups>` | E1 plus the groups listed, in one process, comma-separated: `menu`, `keys`, `school`, `land`, `fail`, `ga`, `maps`, `fps`, `keyboard`, `mobile`, `touchland`, `tilt`, `tiltland`, `gamepad`, `padland`, `graphics` (e.g. `only=tilt,tiltland`) | 10 s – 3 min each |
| `npm run test:e2e:serial` | All browser groups in one process | ~25 min |
| `npm run test:all` | The Node suites, light-sampling regression, then the browser suite in parallel | ~13–17 min |
| `node test/robustness.mjs` | 18 short-final autolands, crosswind and storm with 9 gust seeds each; prints each result as a report, not pass/fail | under a minute |

**What to run when.** After any change, run `npm test` (seconds). While working on one area,
run its browser groups with `only=`. Before merging to `main` or publishing, run
`npm run test:all`.

The 2026-09-30 review-fix run completed all 270 checks in 352 seconds on an Apple M2 Pro
using ANGLE Metal and three processes. The table above records the earlier software-renderer
reference; these are different machines/backends and are not a controlled speedup measurement.

**Timing.** Each browser run ends with the time each group took. The parallel runner shares the
groups out by the durations in `test/e2e-parallel.mjs` (`GROUP_SECONDS`), so update those when a
group changes a lot (they are measured with 3 processes running, so they include the slow-down
from sharing the CPU). It uses 3 processes by default (`workers=N` to change). On 4 cores, 3
processes already keep the CPU busy, so groups take 1.5–2× longer than alone. A fourth process made
the whole run slower: the real-time landings could no longer keep up with real time. How long a
run takes depends on which groups overlap: a real-time landing next to the graphics group (the only
one that draws a lot) slows down, which is why E16 uses a small page.

**Real time.** E9, E11, E13 and E15 fly a whole approach with the human-like pilot sending real
input events. They run at real time (1×) when the frame rate allows about 10 of the pilot's
decisions per simulated second, and slower otherwise. Faster than real time, a simulated touch or
button press takes longer in simulated time and the flare comes late, so these landings are never
sped up. The autolands (E5, E6) have no such input delay and run at 16×.

**Waiting in the tests.** Waits are for simulated time (`simWait`, `simWaitOn`) or a number of
frames, not fixed sleeps, so they hold at any frame rate. Tilt checks also let the sensor readings
settle, then wait for frames to flow steadily (`steady`). In software rendering, the graphics work
queued when a flight starts can hold frames back for up to a second some time later.

`test/physics.test.mjs` flies the aircraft in Node and checks:

1. trimmed hands-off flight is stable;
2. the physics gives the same result at 30 and 144 frames per second;
3. pitch, roll and rudder inputs move the aircraft the right way;
4. idle thrust with full back stick stalls it (at 100–126 kts where the stall is
   identified, with flaps 30) and the nose drops;
5. an uncorrected crosswind drifts it off the centreline;
6. an autoland succeeds in every scenario;
7. the short-final and full-approach starts are flyable;
8. gear up, no flare, a push into the runway, no brakes, landing beside the
   runway, no decrab and landing too fast each produce the right outcome. The
   crab touchdown without decrab lands with the gear intact, scoring 10 of 15
   for alignment with the note about the upwind edge. A crab up to 5° (8° on a
   wet runway) scores full, 13° scores 4, past the 15° gear threshold scores 0;
9. a go-around climbs away and the reposition works;
10. leaving the runway at speed collapses the gear;
11. reverse idle deploys the reversers with the engines at idle N1 and no forward
    thrust, and max reverse reaches about 88 % N1 and slows the aircraft more;
    autobrake MAX holds 3.66 m/s² above 80 kts and full braking below; manual
    braking, the thrust levers advanced and the speedbrake lever stowed each
    disarm the autobrake, with the selector back to OFF;
12. hands off in a crosswind the aircraft weathervanes into the wind, and pedal
    inputs hold the roll-out within 2° of the runway heading; full pedal turns
    the nosewheel 7° at 20 kts and at 100 kts;
13. the Flight School flight director computes its guidance on its own copy of
    the controls and never moves the aircraft's, from the approach to the stop;
14. the turbulence follows the Dryden model. At 50 and 500 ft it checks the
    along-track and lateral intensities and the along-track gusts' time scale
    L_u / V against the specification, and the vertical intensity at 500 ft.
    It checks that near the ground the vertical gusts are quicker and
    averaged out by the wingspan, and the along-track ones stronger and
    shorter. It checks that the storm's peak 3-second gusts at a 20 ft
    anemometer come within 5 kt of its reported 14, and that clear weather is
    smooth.

`test/flight-model.test.mjs` checks the aerodynamic tables and the engines against what is
published about the 737-800 and what certification (CS-25, as FAR 25) requires of it:

1. 1.23 times each flap setting's 1-g stall speed is its VREF (CS 25.125), and the stick
   shaker comes at least 5 kt and 5 % before the stall (CS 25.207);
2. at every flap setting the lift rises steadily to the stall and falls past it, the
   separated flow's drag rises and the pitching moment breaks nose-down;
3. on a 3° glidepath at VREF + 5 flaps 30 flies 0.5–3.5° nose up and flaps 40 lower;
4. the thrust lapses with Mach number and altitude, about 80 % of the static thrust at
   145 kts, and the N1 for a thrust inverts the thrust at an N1;
5. the landing climb with all engines (at least 3.2 %, CS 25.119), the approach climb with
   one engine out (at least 2.1 %, CS 25.121(d)) and a go-around's climb rate;
6. one failed engine yaws the aircraft towards it, and at VREF with flaps 30 the rudder holds
   the heading within 3° with at most 5° of bank and rudder to spare (VMCL ≤ VREF);
7. the starts are trimmed: hands off on the glidepath the airspeed holds within 1 kt.

The autolands are flown by a test pilot (`js/autopilot.js`) that uses only the
controls a player has. It flies as a pilot does:

- From 150 ft down it gradually stops chasing the glideslope (it has stopped
  by 50 ft). Below 100 ft it holds the approach's average attitude, with only
  a small correction for the sink rate.
- It removes the crab with rudder between 25 and 5 ft. It holds the
  centreline with a wing-low sideslip into the steady crosswind, with the
  bank limited to 6° and brought back towards 4° at the ground.
- In a balloon it holds the attitude and never pushes the nose down through
  it. In the last 6 ft it holds the attitude it has reached.
- On the roll-out it uses max reverse to 60 kts, then reverse idle, and stows
  the reversers at 30 kts ground speed. It sets its own autobrake with flaps
  30 (on a short final, which starts at the runway's setting, too) and lets it
  brake to 30 kts, then the pedals (which disarm it) bring it to a stop. That
  is about 1,100 m of roll-out in still air, in line with the about 1,600 m
  from 50 ft quoted for autobrake 3 on a dry runway (some 500 m of which is in
  the air: our estimate). It used to brake hard by hand from touchdown and
  stop in about 600 m. It stays at reverse idle once through 60 kts, even if a
  gust lifts the airspeed back above it.

Over 80 autolands (the four windy and clear scenarios, both final starts,
10 turbulence seeds each), every one lands on the runway. The average
touchdown is about 100 fpm in clear weather, 250 fpm in the tailwind, 330 fpm
in the crosswind and 400 fpm in the storm. The storm's firmest touchdowns are
about 600 fpm. Only one of the 80 goes around (a float past the touchdown zone
in the storm), and it lands from the next approach.

Over 80 more storm approaches (seeds 11–50):

- **Go-arounds:** the autoland goes around 7 times: 2 balloons and 5 floats
  past the touchdown zone. Each lands from the next approach, at 200–430 fpm;
  one needs two go-arounds.
- **Hard landings:** the go-around cannot help when a downdraft sets in below
  about 60 ft, too late for one. The firmest touchdowns are then 670–840 fpm,
  and in one approach of the 80 (short final, seed 32) the gear collapses at
  940 fpm.

`test/e2e.mjs` drives the real page:

- **E1** loads the page with a working WebGL renderer and no errors, and draws a frame.
- **E2** chooses the mode, conditions and start with the mouse and starts the approach.
- **E3** presses every mapped key and checks the control it drives, and `C` switching to the head-up view and back.
- **E4** walks through every Flight School step.
- **E5** autolands in every scenario by day and night and checks the callouts and sounds. The
  voice recordings load after the first key press, and in one landing with sound on every callout
  plays its recording, with none left to the browser's speech.
- **E6** provokes the failures and checks the warnings and outcomes. It also renders sounds offline
  and checks that, between 400 Hz and 8 kHz (what a phone speaker plays), a touchdown, a hard
  landing, a crash, a voice warning and the stick shaker are clearly louder than the engines.
- **E7** flies a keyboard-only go-around from 500 ft and repositions, in a check ride and in Flight School.
- **E8** checks that simulated time matches the frame time the game loop hands the physics, at any frame rate, and that the 4× time scale runs the physics 4× as fast.
- **E9** lands with real mouse-yoke and keyboard events.
- **E10** runs on a phone-sized landscape screen (852×393, touch, simulated notch
  insets). It checks:
  - the menu fits the screen;
  - every touch control sits inside the safe area, with no overlaps and targets
    of at least 34×40 px, also on an iPhone SE, an iPhone 13 mini and a 640×360
    Android;
  - the same on short screens (iPhones with Safari's toolbars at 265–320 px, and
    Android Chrome at 304 px), where the compact layout is used. Each size is
    checked with BRAKE, REPOSITION and tilt's CENTER shown, and in the ND view
    (the display, the speed and altitude beside it, and the EFIS buttons clear of
    every control, the display at least 140 px). The thrust lever must keep at
    least 80 px of travel;
  - the head-up display replaces the readout strip;
  - each button drives its control;
  - two thumbs work at once, the stick and rudder spring back and the lever
    stays put;
  - the reverse gate stays shut in the air;
  - look-around, VIEW (cockpit → panel → head-up), TO/GA and REPOSITION work;
  - rotating the phone or leaving the browser pauses the flight;
  - touching the stick takes over from the autoland demo;
  - Flight School and the instructor name the touch controls and highlight them.

  Touches are real multi-finger touch events sent through the DevTools protocol.
- **E11** lands on the phone screen using only the touch controls: stick,
  thrust lever, rudder strip and buttons. The roll-out uses the REV gate.
- **E12** checks tilt steering, vibration and the home-screen app on the phone
  screen, with a simulated motion sensor (`test/tilt-pose.browser.js`). It
  covers:
  - the fallbacks: no sensor, and motion access declined;
  - access asked for from the tap, and the choice remembered;
  - centring at the start, on resume and with CENTER;
  - pitch and bank directions, including with the pilot-style option;
  - a sensor that stops reporting;
  - a browser with a reversed screen angle;
  - tilting to take over from the demo;
  - Flight School's tilt wording;
  - vibration on a tap and at gear lock, and none when switched off;
  - the manifest and every icon;
  - sound on an iPhone (its user agent): tapping Start starts the sound, the
    silent-switch workaround plays, and speech is unlocked.
- **E13** lands by tilting the phone, with the thrust lever, rudder, REV gate and
  buttons by touch, and checks the touchdown is felt as a vibration.
- **E14** uses a simulated controller (`test/gamepad-stub.browser.js`; browsers
  cannot emulate one). It checks:
  - the connection message, and Menu starting the approach;
  - the stick with and without pilot-style pitch;
  - the triggers, thrust, gear, flaps, autobrake, speedbrakes (tap and hold),
    trim, brakes and look-around, and the right stick press stepping through the views;
  - the left stick press: the ND's range, and in the head-up view the ND view, left with the
    right stick press;
  - rumble at gear lock;
  - View for TO/GA, then back on final;
  - pause and resume, and a resume that adds no thrust;
  - B back to the menu;
  - Flight School and the instructor in controller words;
  - switching back to keys;
  - PlayStation button names;
  - unplugging mid-flight;
  - a joystick with its own layout;
  - the touch controls hiding on a phone;
  - an iPhone with a PS5 controller, as Safari reports it ("… Extended
    Gamepad", no rumble, the PS button as button 16) and with Safari's wake
    lock rule (granted only to a request made in a gesture). Its first press
    (Safari's gamepadconnected gesture) starts the sound and keeps the screen
    awake; Options starts the flight; there is no Vibration option. After the
    sound is interrupted, "Tap the screen for sound" shows until a tap brings
    it back. Without the controller, the screen may sleep again.
- **E15** lands with the controller only: stick, A/B thrust, triggers, buttons,
  reverse by holding B, stowed with A. It checks the touchdown rumble.
- **E16** checks the graphics tiers, and draws every scenario by day and night on both tiers
  (each one's materials compile and draw without errors). The high tier (a computer) must have 4×
  MSAA, bloom, sun shadows and sky lighting; the low tier (phones and the other
  groups) must have neither post-processing nor shadow maps. On pixels read
  back from the canvas it checks:
  - the sky is blue up high, paler and brighter at the horizon, and the land is
    darker;
  - the flight deck is darker with its shadows than without, but brighter than
    with the sun off, because sunlight comes in through the windows.

  It also checks sunshine above a cloud deck and overcast light inside and
  below it, and stars, moonlight and glowing lights at night. In the head-up
  view it checks:
  - the flight deck is not drawn (fewer draw calls) and the land shows where
    the panel was;
  - the head-up display is drawn;
  - on short final the flight path marker is on the −3° line and the runway;
  - Flight School switches to the cockpit and back;
  - the choice survives a reload.

- **E18** checks the logbook (see [The logbook](#the-logbook)).
- **E17** checks the maps in the page:
  - the flight deck's ND and its knobs with `,` `.` and `K`;
  - that the cockpit view shows only the flight deck's ND, and the ND view with `J`. Once leaning
    in, the sharp copy lies exactly on the 3D screen at the screen's resolution, and its buttons
    set the range and the mode. ✕ goes back. From the head-up view, the range key leans in first,
    and `J` returns to the head-up view;
  - the chart with `E`, its moving own-ship, and the pause menu's button with `Esc`;
  - an autoland go-around at 200 ft flown round the circuit to a landing, with the PFD's FMA, the
    MCP and the ND read at each stage: before it, in TO/GA, on each of the five legs and back on
    the ILS;
  - the debrief map on the results screen, drawn in its colours;
  - on a phone: the head-up display's ILS diamonds for exactly the signals received; no copy of
    the ND in the cockpit view; MAP leaning in, with the ND at the phone's full resolution on its
    3D screen, the backdrop hiding the other displays (VIEW reading MAP), and the display, the speed, the altitude and the buttons clear
    of the controls; the buttons; VIEW leaning back out; and the chart from the pause menu,
    zoomed by a tap and closed with ✕.

The other browser groups run on the fast low tier with the 3D drawing off. They load the
real lightweight authored cockpit and all working instruments/controls, but suppress optional
scenery streaming and reflection rebakes through a test helper. The graphics group restores
the complete scene; separate scenery/lighting checks cover asset loading and renderer pixels.
`VISUAL_GPU=metal` selects the Mac hardware renderer for the browser suite when SwiftShader
is unavailable. Compare test timings only with the renderer and worker count recorded.

`test/phone.test.mjs` checks the phone features in Node:

1. the W3C orientation angles give the right gravity in every holding position;
2. tipping the top edge, lowering a side or turning like a steering wheel gives
   the right pitch and roll, for both landscape directions and holding angles
   of 10°, 35° and 60°;
3. centring corrects a browser that reports the screen angle the other way round;
4. deflection scales to full at the tilt range and centres when held as at the start;
5. the browser tests' simulated sensor matches the rotation-matrix phone model;
6. each vibration pattern and controller rumble, and silence when switched off
   or on an iPhone;
7. sound on iPhone and iPad, with fake Safari audio: a tap starts it, playing a
   silent sample inside the gesture. The page asks to play through the silent
   switch (the Audio Session API, or a silent looping media element on older
   iOS). Speech is unlocked with an empty utterance. The next tap brings the
   sound back after an interruption. Switching sound off releases other apps'
   audio. The voice recordings load after the first tap. A callout plays its
   recording rather than the browser's speech, one at a time, and an urgent
   warning cuts in. A phrase without a recording falls back to speech.

`test/sky.test.mjs` checks the atmosphere model in Node:

1. by day, the sky is blue overhead and paler and brighter at the horizon. It
   glows towards the sun, and its light on the ground is bluish. The sunlight
   is yellowish white;
2. under a low sun the light is orange and weaker. At night there is no
   sunlight and the sky is dark. Under an overcast the sky and its light are
   one grey;
3. colours given as they should look on screen tone-map back to themselves.

`test/hud.test.mjs` checks the head-up display's geometry in Node, against the exact projection of
a camera placed like the game's:

1. the horizon is 6° above the middle in level flight and drops as the nose rises; the ladder
   rungs are at their angles, dashed below the horizon; the heading marks put "27" ahead;
2. in a 20° bank the horizon and the rungs tilt 20°;
3. on a 3° path the flight path marker is on the −3° line and on the aiming point it heads for,
   inside the runway outline. It is 5° left of the nose when crabbed 5° into a crosswind. There
   is no outline on the ground and no marker when stopped;
4. the speed error tape, the acceleration caret, the guidance cue and the FLARE cue;
5. the field of view is about 100° across on a computer screen and on a wide phone.

`test/game.test.mjs` runs the game's rules in Node, with no browser, recording their events:

1. a flight starts and the physics advances;
2. every action: the control moves, it is announced and logged; flaps stop at the ends; the
   short final starts with the speedbrake armed and autobrake 2 (3 on a wet runway); R with
   thrust set is refused with a message; TO/GA starts a go-around; repositioning; pause stops
   time and actions;
3. the autoland demo has command, the devices only keep time, and grabbing a control or a
   configuration action takes over;
4. a whole landing by the test pilot: touchdown, spoilers, the finish and grade, the GPWS
   callouts through its voice output; the autobrake braking to taxi speed, then the pedals
   disarming it ("AUTOBRAKE DISARM"), about 1,100–1,250 m of roll-out; in 12 crosswind and storm
   landings, "sixty knots" called once each however often gusts cross 60 kts, and no max
   reverse after it; "60 KNOTS" (shown and called once, for the voice) on the
   roll-out and reverse idle from there,
   with nothing in the debrief, while the same landing with max reverse held below 60 kts
   loses 2 stopping points with a note;
5. training: Flight School before and during the flight, the flight director, the checklist, the
   instructor;
6. one owner of the controls: actions report what changed; the flight director never moves the
   aircraft's controls;
7. every phrase the game speaks is in the voice phrase list, the list has nothing else, and each
   phrase has its MP3 file;
8. the autoland's autothrottle in the storm:
   - the approach speed is Vref plus the wind additive;
   - the levers move no faster than the servo's 8 %/s up and 4 %/s down, reverse fewer than 15
     times a minute, and never reach idle or full on the approach;
   - the controlled speed changes at under half the airspeed's rate (gusts filtered), with
     Vref + 20 held on average;
   - the flight mode annunciator shows MCP SPD → RETARD → ARM, and the landing succeeds;
9. the autoland goes around when an approach or a landing goes bad:
   - each limit on made-up states: the sink rate (not before 3 s), the glideslope, the localizer,
     a low speed, the bank, the lateral offset, a balloon of more than 12 ft (not a smaller one)
     and a long landing; never once the wheels have touched, and never for the flight director,
     the failure tests or after two go-arounds;
   - a go-around forced at 200 ft, through the game:
     - announced with its reason;
     - go-around thrust within 3 s and the pitch at most 17°, losing under 60 ft;
     - gear up with a positive climb, and GA on the mode annunciator;
     - the circuit's legs in order, downwind level at 3000 ft, and no "too low" warnings;
     - the second approach lands, and the debrief grades that landing and counts the go-around;
   - in the storm, a balloon and a float past the touchdown zone each go around and land from the
     next approach; the float's touch-and-go is not the landing graded; an approach within the
     limits does not go around;
   - repositioned on final during the go-around, the autoland flies the new approach and lands.
10. what the navigation display, the FMA and the MCP show, through that go-around and its circuit:
   - the EFIS panel: the range knob steps from the range shown and stops at 5 and 160 nm (the
     controller's tap goes round), the mode selector goes MAP → APP → PLN, the knobs do nothing
     while paused, and a new flight resets them; the pilot's own TO/GA shows the circuit;
   - on the approach: LOC and G/S, the route active and the bug on 270;
   - in TO/GA: GA, TO/GA, TO/GA, the go-around speed, the missed approach as the active leg and
     FI27 next;
   - on every circuit leg: HDG SEL with the leg's heading on the MCP and the ND (and its line),
     180 kt and 3000 ft, V/S, ALT ACQ and ALT HOLD at the right heights, and the bug at the top
     of the track-up map once the heading is flown;
   - the range the crew would pick, all the way; back on the localizer, the route again, with
     FI27 then the threshold next;
   - the ILS only where it is received: none climbing out past the localizer antenna, only the
     localizer's wide sector on the downwind, both on the final approach again;
   - the circuit where the chart draws it (the downwind 4 nm abeam, the localizer joined 2 nm
     outside FI27);
   - the recorded path (approach, go-around and circuit, approach, roll-out) and its marks, and
     the debrief map's counts and touchdown, which match the grading's;
   - repositioned on final from the circuit: the ND back on the route and the path on a new line;
   - the full approach from 26 nm: LNAV then LOC as the localizer comes into coverage, VNAV PTH
     then G/S with the glideslope, the range 40 → 20 → 10 nm and the next fix WESTY → FI27 → RW27;
   - in the tailwind, the crosswind and the storm (whose approach goes around), at every moment:
     the automatic range, the APP pointers only with their signals, LOC and G/S only with them,
     the route or the missed approach active as the phase says, the bug on the MCP heading, and
     the path's colour.
11. the player's autothrottle on a manual landing, the pitch flown by the flight director's law:
   - engaged in MCP SPD at Vref + 5 and announced; the speed held within a few knots down the
     glideslope; RETARD from 27 ft with the levers at idle by touchdown; off 2 s later; the
     debrief judges the speed against Vref; the log records it;
   - in the storm over six seeds: the average speed at Vref + 5, never below Vref − 12, and the
     landings made;
   - a balloon in RETARD back above 37 ft returns it to MCP SPD, adding thrust, and RETARD comes
     again below 27 ft;
   - moving the levers disconnects it, with "A/T DISCONNECT"; selecting reverse disengages it
     without a warning; TO/GA gives GA with the go-around
     thrust; a reposition returns it to MCP SPD; the autoland's own autothrottle replaces it; it
     does not engage on the ground.

`test/nav.test.mjs` checks the navigation in Node, each figure against the geometry it should
show:

1. the ILS: zero deviations on the centreline and the glidepath, 1° off the course and 0.35°
   above the glidepath read as such, the slant DME, the localizer's two coverage sectors from its
   antenna and nothing behind it, the glideslope's; the final approach fix where the glideslope
   meets 3000 ft; the MSA clear of the ground within 25 nm by 1000 ft;
2. the navigation display: in MAP the threshold ahead at its distance on the range's scale and
   the next fix stepping down the route; the circuit's active leg; the automatic and the pilot's
   range; MAP track up and APP heading up in a crosswind drift; the heading bug and its line;
   APP's deviation bar and glideslope pointer, and nothing outside the coverage; PLN north up;
   the wind, the speeds and the centreline offset;
3. the approach chart: one scale both ways on the plan, the fixes where the data puts them, the
   glideslope check heights and descent rates, the missed approach's shape and words (the same
   path the ND draws, and the radar vectors' legs), the
   minimums, and the aircraft on the plan and exactly on the profile's glidepath (or off the
   chart, and saying so);
4. the debrief map on a made-up flight with a go-around: its runs by colour, the whole circuit on
   the plan, the profile without the downwind leg but with the climb-out, the touchdown in the
   touchdown zone on the runway strip, on the correct side of the centreline, a reposition breaking
   the line, and an empty flight.

`test/gamepad.test.mjs` checks the controller module against a fake
`navigator.getGamepads()`, and InputManager's controller thrust:

1. controller families and dead zones;
2. the standard layout: announced but not in use until used; sticks, triggers,
   buttons once per press; D-pad → tap versus hold, even across a slow frame;
   handing back to other devices; rumble only while in use; unplugging;
3. joysticks with their own layout: stick only;
4. thrust at the keyboard's rate; the hold-off after a start; reverse only on
   the ground after 0.4 s of B at idle, max reverse while B is held and reverse
   idle once it is let go; stowing with A without added thrust; the keyboard's
   R locked in the air and with thrust set (said once), held for max reverse
   and let go for reverse idle on the ground at idle, and W stowing it without
   added thrust;
   pilot-style pitch; a controller not in use drives nothing;
5. controllers as Safari on iPhone and iPad reports them: each family by its name, a PS5 controller's
   Options and Create, the PS button doing nothing, no rumble;
6. tilt steering does not take over from the autoland demo while a controller is in use.

Screenshots go to `test/output/`.

### Playtesting all 12 scenarios

`test/playtest.mjs` plays the game the way a new player would and records
everything a reviewer needs to judge the visuals, the physics and the gameplay
at every step. For each scenario it:

1. clicks the mode, conditions, start point and night option in the menu, and in
   Flight School reads all 13 pages;
2. clicks the window to engage the mouse yoke and hands control to a human-like
   pilot (`test/human-pilot.browser.js`). The pilot runs inside the page and only
   produces mouse moves and key presses. It configures on schedule, flies the
   glideslope and localizer, flares, steers the roll-out, and makes the scenario's
   deliberate mistake, if any;
3. slows the simulation to match the software frame rate, typically 0.3×, so the
   pilot still reacts about 10 times per simulated second;
4. stops at every checkpoint to take a screenshot of the live view, then pauses
   with `P` and records the full state.

The checkpoints are:

- flaps 15 selected, gear down and flaps 30 (10 nm and 26 nm starts only);
- 1000 ft, 500 ft, 200 ft (minimums) and 50 ft;
- the flare, the touchdown and the roll-out through 80 kts;
- the stop and the results screen.

The go-around scenario adds three more: go-around initiated, climbing and
repositioned. At 1000 ft and at minimums the harness also captures the left
window, and at 500 ft and gear-down the view down at the pedestal.

Run all 12, or any comma-separated subset:

```bash
node test/playtest.mjs                            # all 12, about 3 hours on 4 CPU cores
node test/playtest.mjs clear,crosswind,gearup     # a subset, in this order
```

A short-final run takes 10–15 minutes, a 10 nm run 20–25 minutes and the
26 nm approach about an hour.

| # | Run | Mode, conditions, start | What the pilot does | What to check / expected outcome |
| --- | --- | --- | --- | --- |
| 1 | `training` | Flight School, clear, 10 nm | Reads all 13 school pages, then flies the approach with the instructor and flight director | Highlights point at the right controls; hints match the phase ("Nicely stable", "Flare!", "Rolling out"); the landing checklist ticks off. Lands, grade B or better |
| 2 | `clear` | Game, clear, 10 nm | Flaps 5 → 15 → gear → 30, arms the speedbrakes, autobrake 3, flies the ILS | Starts in trim; no flap overspeed; the yoke stays engaged after each pause; the MCP follows the flap setting. Lands and stops near the centreline |
| 3 | `tailwind` | Game, 18 kt tailwind, 4 nm | Flies the ILS with the tailwind | Ground speed about 15 kts above the airspeed; longer float and roll-out (about 1.3–1.5 km); airspeed reads 0 when stopped. Lands |
| 4 | `crosswind` | Game, 28 kt crosswind, 10 nm | Crabs down the approach, kicks it straight in the flare, holds the roll-out with the pedals | Starts above the sunlit cloud tops and breaks out below the base; crab about 8–10°; the runway sits to the side of the nose until the decrab. Lands and stops on the runway |
| 5 | `storm` | Game, severe storm, 10 nm | Flies the ILS in cloud and rain to minimums | Uniform murk inside the cloud with no false horizon; approach and runway lights emerge at minimums through the rain; wet runway. Lands |
| 6 | `night` | Game, clear, night, 4 nm | Flies the approach by the lights | Approach-light ladder, green threshold, edge and centreline lights, PAPI, town lights, stars and a lit panel. Lands |
| 7 | `goaround` | Game, clear, 4 nm | Calls a go-around at 300 ft: TOGA, pitch up, gear up, flaps 15, repositions above 1500 ft, lands on the second approach | "Go around, flaps fifteen" callout and mode message; climb at about 2500–3000 fpm; the debrief counts the go-around. Lands |
| 8 | `gearup` | Game, clear, 4 nm, gear left up | Never lowers the gear | "Too low, gear" from 500 ft and the configuration horn; belly landing with an engine strike, a slide of about 1 km, spoilers not deployed. Belly landing, 15/100 |
| 9 | `noflare` | Game, clear, 4 nm | Flies the 3° path into the runway without flaring | Arrives mains-first at about 650–700 fpm; the ground spoilers deploy when reverse is selected. Hard landing, grade D |
| 10 | `overrun` | Game, tailwind, 4 nm | Floats past the touchdown zone, no brakes, no reversers, no autobrake | The aircraft tracks straight but cannot stop in the tailwind. Runway overrun at about 80 kts |
| 11 | `stall` | Game, clear, 4 nm | Below 250 ft: thrust to idle and full back pressure | Stick shaker, "Stall, stall" and the red STALL banner; "Sink rate" and "Pull up". Impact short of the runway, 0/100 |
| 12 | `full` | Game, clear, 26 nm from 7000 ft | Descends, slows and configures from flaps 1, then flies the ILS | Starts at 210 kts indicated; reaches the glideslope by about 8 nm; the configuration schedule runs on time. Lands |

Each run writes to `test/output/playtest/<run>/`:

- `diary.md`: at every checkpoint the speeds, heights, attitude, engines,
  configuration, ILS and PAPI, wind and crosswind, instructor and warning
  captions, the voice callouts and the game events since the last checkpoint,
  then the debrief and the pilot's actions;
- numbered screenshots of the live view, the side window and the pedestal, and
  the results screen;
- `pfd-*.png` and `eng-*.png`: full-resolution dumps of the primary flight
  display and the engine display at the start, 500 ft, the flare and the stop;
- `trace.json`: the pilot's inputs and the aircraft state once per simulated
  second.

To review a run, read the diary top to bottom and open each checkpoint's
screenshot beside it. Ask at each step whether the picture, the numbers, the
callouts and the instructor agree with each other and with what a real
approach looks like at that point.

The human-like pilot flares a little late, so its touchdowns are usually firm,
about 450–700 fpm. The autoland tests and E9 flare earlier and land softly. The
results of two full playtest rounds, every issue found and how it was fixed,
are in [`test/PLAYTEST-FINDINGS.md`](test/PLAYTEST-FINDINGS.md).

### Visual review

`node test/approach-scenery.mjs` checks approach geometry, protected-area clearance,
woodland separation from buildings/roads, both graphics tiers and missing-data fallback.
It saves captain, village, close-building, ground-level and night views in `test/output/approach-*.png`.

`npm run test:scenery` checks the raised houses and the farms with models of their own on both tiers, their budgets
and what is left without either's data, and captures airport, building and woodland views. The Node asset
suite checks wall bounds/recess depth, payload budgets and leaf alpha masks in all five tree GLBs.
`node test/streaming-flight.mjs current` runs a real-time autoland with normal scenery streaming
and a cold browser resource cache through the real Start handler, recording the preparation
wait separately from in-flight frame stalls and resource timing. `BENCHMARK_AUTO=1` also
checks desktop automatic quality with a 2× device pixel ratio. These two
review scripts use macOS Metal; local transfer timing is not an Internet download benchmark.

`node test/render-benchmark.mjs current` measures the renderer on macOS Metal, rejects
software rendering, and saves frame-time percentiles and draw counts. The measured M2 Pro
comparison and its limits are in [`test/RENDER-PERFORMANCE.md`](test/RENDER-PERFORMANCE.md).

`node test/visual-review.mjs` verifies that the authored cockpit, both yokes, all four aerial
images and five parked aircraft load, checks that the PFD and focused ND are unobstructed,
verifies the fallback for a missing cockpit model, and checks rendered pixels for a continuous
fog horizon and obscured distant lights on both graphics tiers. It saves desktop cockpit,
head-up, navigation, pedestal, overhead, night, airport and close-approach weather screenshots
in `test/output/rebuild-*.png`.
It uses the actual game renderer and requires Playwright Chromium, like the browser suite.

`node test/performance-integration.mjs` checks warm-up cancellation and the UI Start gate (duplicate presses and timeout
fallback). It uses the same renderer backend selection as the other graphics checks.

`npm run test:lighting` checks rendered panel readability through repeated day/night/weather
changes, finite cabin-reflection pixels, capture reuse across cloud layers, resource disposal
and missing-scan fallback on both graphics tiers. A rendered shader check covers zero and
near-zero surface derivatives, preserving the normal without losing ordinary bump detail.
It also injects invalid reflection pixels
and a failed capture, checking that the cockpit stays lit and the failure is not retried
every frame. `node test/delivery.mjs` checks actual startup requests, the scenery prepared behind the menu (then no further scenery downloads in the tested flight) and
foreground quality selection after a hidden-tab startup under deliberately slow frame pacing.
`node test/ground-tiles.mjs` checks, on both tiers, that a flight copies one strip of a new
ground tile per animation frame, shows only complete tiles (keeping the old ones until then),
copies at once after a jump, holds four tiles and that the copy has exactly the image's pixels.
Node checks cover interrupted calibration, Retina resolution recovery/backoff and the steady
60 fps target (a modelled GPU: no 40–55 fps judder, effects before resolution, probed step-ups).
The visual, scenery and lighting checks
default to SwiftShader; `VISUAL_GPU=metal` runs them on macOS hardware. A backend that cannot
create WebGL is a test-environment failure, not a successful graphics check.

`npm run test:assets` also checks that both delivered cockpit models preserve the source
windshield-frame dimensions, material colours/roughness and animated-control bindings.

`test/visual-tour.mjs` captures the view at every stage of an autoland in each
scenario, by day and night: 10 nm, 4 nm with the left, right and pedestal
views, 1.5 nm, 200 ft, 50 ft, the roll-out, the stop and the results. The
frames go to `test/output/visual/`.

```bash
node test/visual-tour.mjs                  # all scenarios, day and night
node test/visual-tour.mjs storm night      # one scenario at night
```

`test/screenshot.mjs <scenario> <start> [seconds]` takes a single screenshot
after flying with the autopilot for the given time.
