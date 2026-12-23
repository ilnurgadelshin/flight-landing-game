# Making it look modern: the plan

The goal is a game that no longer looks like an early-90s simulator: the quality of
[Ride a bike through New York](https://bikenyc.netlify.app/) in what a pilot sees. That is the airport
from the ground, the runway, the last miles of an approach, and the night.

![Today, and a test with new light, runway and tree colours](visual-plan-test.jpg)

*Left: today. Right: a rough test, not in the game. Only the sun, the colours, the runway surface and
the tint of the trees differ.*

## Progress

| Milestone | What it brings | Rough working time | State |
| --- | --- | --- | --- |
| 0. Smooth first | Even motion on every screen, a readout of the frame rate (`?stats`), a frame's own work cut to a quarter | 3 hours | built, to be confirmed on a laptop and a phone |
| 1. One flight that looks right | Graphics for fast phones, light, runway and grass, the aircraft's shadow, the phone button | 2 to 3 hours | done |
| 2. Night and sunset | Lights on houses, roads and towns; a sunset to choose | 1 to 2 hours | done |
| 3. An airport that is in use | Gate and terminal, vehicles, ground crew, airliners | 2 to 3 hours | done |
| 4. The land and the sky | Woods, runway 09's villages, cars, clouds, sharper ground | 2 to 3 hours | done |
| 5. The frame around it | The flight deck's light, readouts, an opening | 1 to 2 hours | done |

The times are guesses for Claude's own work, 8 to 13 hours in all, without the player's checks in between.
Each milestone is looked at on the player's device before the next one starts.

**Wanted before step 1:** what real devices can draw. The game with `?stats` on a laptop, and with
`?stats&quality=high&drs=1` on a phone (the better graphics, with the resolution still adapting): a *Short
final*, and the line of numbers at the bottom of the screen.

**From the first report** (a MacBook Pro M2, "a tiny bit choppy", December 2026): the aircraft was drawn at whole
physics steps, which made the motion uneven at any frame rate, worst in Safari (40 jerks a second). Fixed. The
picture itself took about 1,200 draw calls and 3 million triangles on short final with the flight deck.

**From an iPhone** (good graphics, adaptive resolution): 25 frames a second, 28 ms of each frame in the game's own
work, and the resolution driven down to 648 × 222 for nothing. In a simulated phone four fifths of that work was
copying the flight deck's displays to the graphics chip, two or three in every frame. Now, in the same simulation:

| Good graphics on a phone, short final, flight deck | Before | After |
| --- | --- | --- |
| Draw calls in a frame | 952 | 433 |
| Triangles | 1.74 M | 1.25 M |
| Displays copied in a second | over 150 | 26 |
| The game's own work in a frame | 25.6 ms | 4.5 ms |
| The same with the phone's usual graphics | 12.1 ms | 4.3 ms |

**The same iPhone after that:** 5 to 7 ms of its own work, and still only 38 to 42 frames a second, with the good
graphics as with the usual ones. So neither the game's own work nor the pixels set its pace; the resolution was at its
lowest (926 × 318 on a screen of 2,778) for nothing once more, and now goes up instead. What does take the time is
hidden in the browser's drawing: `?selftest` measures it on the phone by leaving out one part at a time.

**And after that:** 51 frames a second at 1003 × 344: this time fewer pixels did help, so each one costs far too much.
The causes, and what a pixel costs now (software drawing here, short final to runway 09):

| | Before | After |
| --- | --- | --- |
| Good graphics, flight deck (ms a megapixel) | 4,672 | 2,417 |
| Usual graphics, flight deck | 3,068 | 870 |
| Ground photograph beside the approach | 23 m a pixel | 6.8 m |
| Ground photograph under the approach | 1 m | 0.5 m |
| Memory of the ground photographs | 78 MB | about 40 MB |

The largest part is a plain depth buffer: the logarithmic one kept the chip from leaving out hidden surfaces. Phones now
start with the good graphics. The approach to runway 09 has its woods and hedgerows (they were only in the photograph,
on computers too), and sunlit ground lights the walls that face away from the sun.

**And after that:** 1357 × 466 with the good graphics by itself, at exactly 30 frames a second, and no faster at lower
resolutions. Not Low Power Mode, in which Safari shows no more: the player checked, it is off (the game recognises that
mode now all the same). The phone's battery is marked "Service", and iOS may slow a phone down for a worn battery, so its
numbers can be lower than the model's.

**After the clouds' empty air was skipped** (see below): 50 frames a second, none of them uneven, at 1180 × 405 with the
good graphics; a frame is drawn in 18 ms, 5 of them the game's own work. So nothing holds that phone at 30: a frame that
misses one refresh of the screen waits for the next. The same picture showed the runway as a white streak with a cyan block
beside it: by day over a thousand lamps closed up into a sheet over the asphalt. The taxiways' lamps are off by day now and
the runway's are sparks (`npm run test:runway-in-sight`).

**What the five milestones cost, and what was won back.** Together they made a frame about 8 % dearer (short final to
runway 09, software drawing, against a control of 0 %). Counted inside the shaders, a pixel now computes, with the same
picture to the last few pixels:

| Short final to runway 09 | Before the milestones | After them | Now |
| --- | --- | --- | --- |
| Noise patterns in a pixel of land | 0.1 | 2.2 | 0.5 |
| Volume reads in a pixel of a cloud's box | 35.9 | 37.8 | 17.2 |

The clouds were the larger find: two thirds of those pixels show no cloud, and stepped through the empty box all the
same. A small map of the empty space lets a ray jump over it. The frame is now about 6 % cheaper than before the
milestones. `npm run test:pixel-cost` keeps it so.

On a computer the draw calls went from 1,246 to under 900; most of the rest are the woods, which milestone 4 redoes.

## Why it looks dated

Found by comparing the two games' pictures and ours with single things changed, December 2026.

| # | Cause | What was seen |
| --- | --- | --- |
| 1 | **A phone always got the reduced graphics**, however fast it is (`js/platform.js` `phone`; since changed) | No shadows, no glow, no grading, flat oval clouds, 14,000 trees instead of 70,000. A computer drops to nearly the same after a short speed check at the start, and nothing says so |
| 2 | **Flat light** | The sun is behind the pilot's shoulder, so nothing shows its shaded side. Moving the sun and grading the picture changed more than any other single test |
| 3 | **Surfaces without detail close up** | The runway is one picture over 3 km (37 cm a pixel along it): a third of the fine detail of the other game's street, and half as bright. The apron and the grass are as plain |
| 4 | **An empty airport of plain boxes** | At the gate: untextured blocks for the jet bridge, an empty apron, no vehicles or people. It is the first thing a flight from the gate shows |
| 5 | **Trees all alike** | One yellow-green, evenly scattered; on a phone, dots on a green blanket |
| 6 | **Black nights** | 29 lamps outside the airport. At most 0.1 % of the ground is brighter than a dim glow; 70 to 95 % in the other game's night shots |
| 7 | **Nothing ties the aircraft to the ground** | It casts no shadow on the runway |

What is good and stays: the flight deck, the terrain and its aerial photographs, the runway markings,
the sky model, everything about the flying.

## How each step is judged

- **Eight views,** on phone and computer graphics, before and after: the gate, the taxiway, lined up,
  lift-off, 5 miles out, 1 mile out, touchdown, and 1.5 miles out at night. Both runways where they differ.
- **In motion too:** no shimmer or popping (the runway, label and light stability suites).
- **Speed:** a steady 60 frames a second on a computer, 40 or more on a phone. The start-up download
  stays below 9 MB on a phone and 15 MB on a computer.
- **The player decides,** on their own phone, after each milestone. A step that does not look clearly
  better is changed or dropped, not kept because it was built.

## The steps

### Milestone 0: smooth first

- Even motion: the aircraft and the others drawn between physics steps; an even 60 on 120 Hz screens.
- A readout of the frame rate, for real numbers from real devices.
- Room for more: static scenery that shares a material drawn together, the displays drawn in turn.

### Milestone 1: one flight that looks right

From lined up to lift-off, and the last mile to a stop.

1. **Better graphics for fast phones.** A *Graphics* choice in the menu (automatic, high, low) that says
   which is in use. A phone tier between today's two: shadows, grading, 3D clouds and more trees, each
   measured on a real phone and dropped in order when frames get slow.
2. **Light.** The sun to the side, so hills, trees and buildings have a lit and a shaded side; warm light
   and cool shadows; the grade inside the materials on phones, which have no second pass. Darkening
   where things meet the ground. Checked on both runways and in every weather.
3. **The ground you roll on.** Asphalt with visible stone, joints, cracks, patches, worn paint and a
   lighter grey, for the runway, the taxiways and the apron. Grass with blades and tufts beside them.
4. **The aircraft's own shadow** on the ground, which also shows the height in the flare.
5. **The phone's step button** (*Release parking brake*) no longer covers the speed and the altitude.

### Milestone 2: night and sunset

6. **Lights** on the houses, along the roads and in the towns at their real places (one draw call),
   dimmer and less regular than in the first test. Lit windows on the approach's buildings.
7. **A sunset** beside *Night* in the menu. The sky for it exists; only the storm uses it today.

### Milestone 3: an airport that is in use

8. **The gate and terminal rebuilt:** a real jet bridge, glass with an interior behind it, weathered
   walls, stand markings, oil stains, lamp masts.
9. **Things on the apron:** baggage carts, fuel and catering trucks, cones, chocks, ground crew, and
   vehicles that move.
10. **Better airliners** at the stands and in the air, seen close from the taxiway.

### Milestone 4: the land and the sky

11. **Woods:** several kinds, sizes and colours of tree, in groups with undergrowth and edges, and a
    distant wood that is a surface instead of dots.
12. **Villages and woods for runway 09,** whose side is plain farmland today.
13. **Cars** on the roads, with headlights at night.
14. **Clouds** with softer edges and shaded undersides, on phones too.
15. **Sharper ground** between 2 and 6 miles out, where the photographs blur.

### Milestone 5: the frame around it

16. **The flight deck's light:** the sun moving over the panel, reflections in the glass, worn edges.
17. **The readouts and buttons** in a calmer, modern style. The green blocks and the strip along the
    bottom add to the old look.
18. **An opening:** a flight over the airport while the game loads, instead of a *Loading* box.

## What is not in it

- **Street-level detail and crowds** in the villages: they pass at 150 knots.
- **WebGPU,** which the other game uses. It is new on iPhones and has had serious bugs there. Nothing
  above needs it.
- **A promise of the same picture on a phone.** The other game's authors call it best on a desktop. A
  phone gets the same light, surfaces and lamps with fewer objects.

## Risks

- **Speed on the phone** decides how much of each step it gets, and only a real phone can tell. Step 1
  comes first for that reason.
- **Fine detail can shimmer** in motion, which stills do not show.
- **New models** are built in code or come from sources whose licence allows it, with credit in
  `assets/credits.html`.
