# Universe Tour

An endless, art-directed tour of the universe, generated entirely in code and
rendered live in the browser. No image textures, video or model files: every
planet, ring, cloud, star and sound is made at run time.

## Watch it

Needs Python 3 and a desktop browser with WebGL2 (built and tested in Google
Chrome) on a reasonably strong graphics card. There is nothing to install or
build.

| Goal | How |
|---|---|
| Full screen with sound from the first second | `tools/tour.sh` |
| A true 4K canvas for screen recording | `tools/tour.sh 4k` |
| In a browser tab (click once for sound) | `python3 tools/serve.py`, then http://127.0.0.1:8102/ |

`tour.sh` starts the local server by itself and stops it when the window closes.
The server only listens on this computer. On Windows, run
`python tools/serve.py` and open the address above.

## Versions

Each version is tagged and runs on its own.

| Tag | What it is |
|---|---|
| `Version1_OneShot` | first complete build from a single brief; everything generated in code |
| `Version2_Refined` | same strict rules; ring debris, planet surface, canyon, nebula motion and galaxy reworked after viewing |

```bash
git checkout Version2_Refined
```

## Controls

Director mode is on at start and shows nothing on screen.

| Key | Action |
|---|---|
| `C` | director mode on / off |
| `1`–`9`, `0`, `-`, `=` | pick a camera (switches to manual) |
| mouse | look around (click to capture the pointer) |
| `W` / `S` | travel faster / slower, down through zero into reverse |
| space | pause the journey |
| `F` | full screen |
| `H` | hide the controls hint |
| → or `N` | next discovery |

## The journey

| Key | Discovery | Camera |
|---|---|---|
| 1 | Dawn behind the rings | the sun breaks past a ringed giant's limb |
| 3 | Among the ice | a passage just above the ring plane |
| 4 | The storm deep | low over a cyclone, then falling away; a moon casts its shadow |
| 9 | The frozen moon | polar geysers, a giant waiting behind |
| 5 | First light | orbital sunrise, city lights giving way to cloud tops |
| 6 | Two suns | a canyon world as both stars rise |
| 8 | The furnace | a giant star feeding its companion |
| 7 | The nursery | descent past dust towers lit by newborn stars |
| 0 | The maw | approach to a black hole, light bent around it |
| - | Insignificance | from one star system out to the whole spiral |
| = | Between | islands of light in intergalactic night |
| 2 | The pale giant | a ringed world out of darkness, then left behind |

After the twelfth the cycle repeats with a new seed: other palettes, mirrored
camera sides, new weather, terrain, dust and galaxies. `?seed=3` starts there.

## How it is built

Raw WebGL2 and Web Audio, no libraries and no build step.

```
web/js/engine/   renderer: temporal upsampling, bloom, filmic finish, baking, boulders
web/js/scenes/   one file per world, each ray traced in its own units
web/js/shots.js  the itinerary
web/js/director.js  pacing, fades, background baking of the next world
web/js/audio/    the generative score
tools/           server, launcher, capture and test scripts
refs/            15 NASA / ESA / JWST / Cassini photographs, for judging only
shots/           captures from the review rounds (safe to delete)
DESIGN.md        art direction
```

Black hole paths are integrated through a Schwarzschild metric. The nebula is a
256³ volume with baked starlight shadows; its dust churns and its gas streams
away from the key star as the shot runs.

- **Boulders** are sculpted in code, placed one per cell of an endless field (so a
  body never changes shape as the camera moves) and drawn after temporal
  reconstruction at full resolution, multisampled, with a sun shadow map.
- **The planet at first light** has weather and land baked at high resolution over
  the ground the camera crosses. Clouds are marched as a layer with real tops, so
  they and the mountains throw long shadows at the terminator.
- **The canyon** is a ray-marched height field with stepped bedding, plus buttes
  and fallen stones built as real geometry that shares its lighting and air.
- **Galaxies** are a thin sheet met exactly where the ray crosses it, with detail
  finer than the baked map, and star points drawn sharp on top.

### URL options

`?res=3840x2160` fixed canvas size · `?scale=0.75` fixed internal resolution ·
`?seed=N` · `?shot=maw&u=0.8` start at a point · `?mute` ·
`?still&shot=maw&u=0.8` converge one frame for capture.

## Tools

Run from the project root with `python3 tools/serve.py` running.

```bash
tools/review.sh round4
```

```bash
node tools/livetest.mjs
```

```bash
node tools/perftest.mjs
```

`review.sh` renders every shot beside its reference photograph; `seq.mjs`
records a moving sequence, `probe.mjs` renders one frame after running an
expression in the page; `sheet.sh`,
`shoot.mjs`, `bench.mjs` and `audiotest.mjs` do what their
headers say.

## Performance

Measured on an RX 9070 XT with headless Chrome at 2560×1440, live loop with
adaptive resolution: all twelve shots ran at about 60 fps (59 in the opening and
First light). The canyon settled at 0.82 internal resolution and the nebula at
0.9; the rest held 1.0. Two single stalls remain while the next world is
prepared: about 80 to 100 ms during First light and 40 to 55 ms during the
opening shot. On displays above 60 Hz the tour aims higher than 60 fps and
lowers resolution further in heavy shots.

## Review rounds

Version1_OneShot had three rounds. The refinement that followed had two more,
each by a separate critic given the renders beside the reference photographs:
Codex, then a separate Claude agent that also compared against the previous
stills. Fixes were made after each; the final state has not been re-scored.

What still looks weakest:

- The gas giant (The storm deep) still reads like flowing marble up close. A
  rebuild with cloud depth looked like desert terrain, so it was taken out.
- First light is mostly dark for its first half.
- The opening of Insignificance is sparse before the disc comes into view.
- The red giant's surface reads as marbling more than convection.
- The frozen moon ends on a largely dark disc.
