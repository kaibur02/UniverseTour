# Universe Tour

An endless, art-directed tour of the universe, generated entirely in code and
rendered live in the browser. No image textures, video or model files: every
planet, ring, cloud, star and sound is made at run time.

## Watch it

Needs Google Chrome and Python 3.

| Goal | How |
|---|---|
| Full screen with sound from the first second | `tools/tour.sh` |
| A true 4K canvas for screen recording | `tools/tour.sh 4k` |
| In a browser tab (click once for sound) | `python3 tools/serve.py`, then http://127.0.0.1:8102/ |

`tour.sh` starts the local server by itself and stops it when the window closes.
The server only listens on this computer.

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

Black hole paths are integrated through a Schwarzschild metric; the nebula is a
256³ volume with baked starlight shadows and live erosion; cloud flow is
advected on the GPU; ring and asteroid boulders are instanced and placed in the
vertex shader.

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

`review.sh` renders every shot beside its reference photograph; `sheet.sh`,
`shoot.mjs`, `bench.mjs` and `audiotest.mjs` do what their
headers say.

## Performance

Measured on the RX 9070 XT with headless Chrome at 2560×1440: all twelve shots
held 60 fps in the live loop, eleven at full internal resolution and the canyon
at 0.94. Internal resolution adapts when the frame budget is exceeded. On a
display faster than 118 Hz the tour draws every second refresh (82 fps at
165 Hz) and lowers resolution further in the canyon and nebula.

Not measured: frame rate in a visible window (the test window reported itself
hidden, and the 1440p monitor was disconnected).

## Review rounds

Three rounds against the references: an outside critic (Codex), a second
independent critic (a separate Claude agent), then a self-review. What still
looks weakest:

- Close over the gas giant, clouds read more like flowing marble than stacked,
  shadowing cloud layers.
- Ring boulders look like rock more than rough ice.
- Canyon terrain repeats one scale of roughness in places.
- Midway through the galaxy pull-back, the disc shows some directional smearing.
