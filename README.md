# Universe Tour

An endless, art-directed tour of the universe, rendered live in the browser.

![Dawn behind the rings: a dark planet silhouettes against its sun as the camera drifts past its rings](docs/one-shot/dawn.gif)

*Dawn behind the rings · a live capture from Version 1.*

![License: MIT (code)](https://img.shields.io/badge/license-MIT%20(code)-green)
![Raw WebGL2](https://img.shields.io/badge/WebGL2-no%20libraries-990000)
![No build step](https://img.shields.io/badge/build%20step-none-lightgrey)
![Data: NASA / ESA](https://img.shields.io/badge/data-NASA%20%2F%20ESA-0b3d91)

## Version 3, rendered live

![The maw: the camera drifts toward a black hole as light from its disc bends over and under it](docs/v3/maw.gif)

| First light | The frozen moon |
| --- | --- |
| ![Orbital sunrise over Earth, city lights under cloud and a thin blue atmosphere](docs/v3/sunrise.jpg) | ![Enceladus with geysers at its pole, Saturn's rings behind](docs/v3/frozen.jpg) |
| **Two suns** | **The pale giant** |
| ![A canyon world at sunrise with two suns and a ringed planet in the sky](docs/v3/suns.jpg) | ![A ringed giant lit from the side against black space](docs/v3/pale.jpg) |
| **The nursery** | **Insignificance** |
| ![Webb's Cosmic Cliffs given depth, with drifting gas and stars](docs/v3/nursery.jpg) | ![The Whirlpool galaxy seen whole](docs/v3/insignificance.jpg) |

<sub>Real frames from the current version, captured with `tools/shoot.mjs` (stills) and `tools/record.mjs` (the
black hole, 24 fps). The nursery and Insignificance are built from Webb's Cosmic Cliffs and Hubble's Whirlpool
photographs; see [the credits](web/assets/CREDITS.md). The light, atmosphere, motion, black hole, canyon and score
are generated.</sub>

## Why it matters

Most of us will never see Saturn's rings backlit or the light bending around a black hole, but a browser tab can
come surprisingly close. Universe Tour is a slow, wordless ten minutes of awe that runs in Chrome on a reasonably strong graphics card
with nothing to install, and it uses real mission data, so what you see is grounded in what Cassini, Juno, Webb
and Hubble actually saw. It is also an honest record of a question many people are asking: how far can an AI
coding model get on a creative, visual brief, and where does it still fall short?

## Why open source

Real-time rendering techniques are usually hidden inside engines. Here they are in plain JavaScript and GLSL with
no libraries: a black hole integrated through the Schwarzschild metric, ray-traced rings, ray-marched clouds and
terrain, a generative score. Every version is tagged, and the critics' scores are published alongside the code, so
anyone can see what changed and judge for themselves. And the NASA and ESA data it is built on is public; the
tour should be too.

## A look at the original tour

The first build was a **Claude Sonnet 5.5 High one-shot limit test**: twelve places, one brief, no pre-made visuals or recorded soundtrack. These GIFs and screenshots are from the original code-only version.

![The Maw: the camera approaches a black hole that bends the light from its glowing disc](docs/one-shot/maw.gif)

| The nursery | Two suns |
| --- | --- |
| ![Gold-lit dust towers in a blue nebula](docs/one-shot/nursery.jpg) | ![A rocky canyon at sunrise on a world with two suns](docs/one-shot/two-suns.jpg) |

[Read about the experiment and run V1](docs/one-shot/README.md) · [Open the original pamphlet](https://github.com/kaibur02/UniverseTour/blob/Version1_OneShot/pamphlet/universe-tour-pamphlet.png)

## About the current version

**This is Version 3, which changes the rules of the experiment.** The first two
versions were built under a strict constraint: everything visible generated in
code, with no image textures, video or model files. Version 3 deliberately drops
that constraint and puts real NASA and ESA maps, photographs and shape
measurements inside the scenes, and adds a recorder that renders the tour to
video offline. If you want to see what code alone achieved, run
`Version2_Refined`.

## Watch it

Needs Python 3 and a desktop browser with WebGL2 (built and tested in Google
Chrome) on a reasonably strong graphics card. There is nothing to install or
build. Version 3 loads its data as each world approaches, so the first frame
takes a moment longer than before.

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

| Tag | Rules | What it is |
|---|---|---|
| `Version1_OneShot` | strict: code only | first complete build from a single brief |
| `Version2_Refined` | strict: code only | ring debris, planet surface, canyon, nebula motion and galaxy reworked after viewing |
| `Version3_RealData` | **loosened: real data and offline rendering** | NASA/ESA imagery and shapes in the scenes, an offline video recorder, and further rework |

```bash
git checkout Version2_Refined
```

### What Version 3 does that the strict versions do not

| | Versions 1 and 2 | Version 3 |
|---|---|---|
| Planets, rings, moons | cloud bands, rings and ice generated by code | Saturn's ring profile and band colours from Cassini, Jupiter from Cassini and Juno, Enceladus from its Cassini mosaic, Earth from VIIRS and Blue Marble |
| Stars | procedural | NASA's Deep Star Maps behind sharp rendered points |
| Rocks and ice | sculpted by code | measured shapes of real asteroids and Phobos, re-lit and varied |
| The nursery | a simulated 3D dust volume | Webb's Carina Cliffs given relief, drifting gas and stars at depth |
| Galaxies | generated | the Whirlpool from Hubble; Webb's deep field and Hubble galaxies in depth |
| The star | generated granulation | SDO's 304 Å picture of the Sun, with prominences and a tidally drawn shape |
| Video | screen-record the live tour | `tools/record.mjs` renders every frame at full quality |
| Download size | about 2 MB | about 80 MB (the data in `web/assets/`) |

Light, atmosphere, motion, the black hole, the canyon world and the whole score
are still generated. Sources and licences: [web/assets/CREDITS.md](web/assets/CREDITS.md).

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
web/js/engine/   renderer: temporal upsampling, bloom, filmic finish, baking, assets, boulders, ice grains
web/js/scenes/   one file per world, each in its own units
web/js/shots.js  the itinerary, and which files each world needs
web/js/director.js  pacing, fades, loading and baking the next world in the background
web/js/audio/    the generative score
web/assets/      processed NASA / ESA data
tools/           server, launcher, recorder, asset builder, capture, test and review scripts
refs/            15 NASA / ESA photographs used to judge realism
DESIGN.md        art direction
```

- **Black hole** paths are integrated through a Schwarzschild metric, with a disc
  that has volume.
- **Rings** are a measured radial profile ray traced as a sheet; close up, a few
  hundred thousand separate ice grains and bodies hang above it.
- **The planet at first light** has weather and land baked from satellite pictures
  over the ground the camera crosses. Clouds are marched as a layer with real
  tops, so they throw long shadows at the terminator.
- **The canyon** is a ray-marched height field with stepped bedding, plus buttes
  and fallen stones built as real geometry that shares its lighting and air.
- **The nursery** marches a relief made from Webb's picture, with churning gas and
  stars adrift at their own depths.

### URL options

`?res=3840x2160` fixed canvas size · `?scale=0.75` fixed internal resolution ·
`?seed=N` · `?shot=maw&u=0.8` start at a point · `?mute` ·
`?still&shot=maw&u=0.8` converge one frame for capture.

## Recording a video

Needs Node 22 or newer, Google Chrome and ffmpeg with libx265.

```bash
node tools/record.mjs --out tour.mp4
```

The default is the whole twelve-shot cycle (about ten minutes) at 3840×2160 and
60 fps, HEVC ten bit, with the score. Each frame blends three renders at full
internal resolution, so nothing depends on keeping up with the display. On an
RX 9070 XT and Ryzen 5 5600X it runs at a few frames per second, around two
hours for the full cycle.

```bash
node tools/record.mjs --out maw.mp4 --shot maw --only --size 1920x1080
```

`--seconds`, `--seed`, `--samples`, `--crf`, `--preset` and `--silent` are also
accepted.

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

`review.sh` renders every shot beside its reference photograph. `panel.sh` renders
one board per shot and asks outside critics (Codex, and Gemini through the
Antigravity command line) to score them against `review/RUBRIC.md`; `scores.mjs`
tabulates the verdicts. `prepare-assets.py` rebuilds `web/assets/` from the
original downloads. `seq.mjs`, `probe.mjs`, `sheet.sh`, `shoot.mjs`, `bench.mjs`
and `audiotest.mjs` do what their headers say.

## Performance

Measured for Version 3 on an RX 9070 XT with headless Chrome at 2560×1440, live
loop with adaptive resolution: all twelve shots ran at 59 to 60 fps. The canyon
settled at about 0.72 internal resolution; the rest held 1.0. Single stalls of
roughly 65 ms remain during The storm deep and First light while the next world
is prepared. On displays above 60 Hz the heavy shots lock to every second or
third refresh and keep a higher resolution floor.

## Review rounds

Version1_OneShot had three rounds and Version2_Refined two more. Version 3 was
judged by three critics (a Claude agent, Codex and a Gemini model) against one
shared brief and scale, `review/RUBRIC.md`, with a target of every shot at 8 or
more from every critic and no more than 2 points between them.

**That target was not reached.** Four scored rounds were run. Final scores for the
shipped version:

| Shot | Claude | Codex | Gemini | Mean |
|---|---|---|---|---|
| Dawn behind the rings | 6.7 | 7.8 | 6.6 | 7.0 |
| Among the ice | 6.2 | 7.1 | 5.2 | 6.2 |
| The storm deep | 6.4 | 7.5 | 5.4 | 6.4 |
| The frozen moon | 7.4 | 7.7 | 6.0 | 7.0 |
| First light | 7.6 | 8.2 | 7.4 | 7.7 |
| Two suns | 7.0 | 7.8 | 5.1 | 6.6 |
| The furnace | 6.5 | 7.6 | 4.9 | 6.3 |
| The nursery | 8.4 | 8.7 | 5.8 | 7.6 |
| The maw | 7.5 | 8.1 | 6.5 | 7.4 |
| Insignificance | 6.8 | 8.0 | 5.9 | 6.9 |
| Between | 7.2 | 7.5 | 6.1 | 6.9 |
| The pale giant | 7.3 | 8.3 | 7.5 | 7.7 |
| **Average** | **7.1** | **7.9** | **6.0** | **7.0** |

Against Version2_Refined scored with the same brief: Claude went from 5.9 to 7.1
and Codex from 7.5 to 7.9. The Gemini figures (5.8 then, 6.0 now) are not
comparable, because its usage limit forced a change of model partway. Single
scores moved by up to about a point between rounds on shots that had hardly
changed, so small differences mean little. Several shots here are built from the
same photographs as their reference tiles (see `refs/SOURCES.md`).

What the critics agree still looks weakest:

- **Among the ice:** the bodies read as repeated lumps over a flat streaked plane.
- **The furnace:** the star, stream and disc read as an illustration.
- **The storm deep:** close up the clouds lack height and look like a stretched map.
- **Two suns:** the rock reads as game terrain.
- **Dawn:** the globe's shadow on the near rings looks like a cut-out to some eyes,
  although it is where the geometry puts it.

Closing most of these gaps would need different techniques (true volumetric
clouds and plasma, scanned terrain, mutual shadowing among ring bodies) rather
than more tuning.

## What's next

The next version goes after the weakest shots with those new techniques:

- **True volumetric clouds and plasma** for the storm deep and the furnace, so clouds have height and the star's
  stream reads as gas rather than an illustration.
- **Scanned terrain** for the canyon world in Two suns.
- **Mutual shadowing among ring bodies** for Among the ice and the dawn shot.
- **Another scored review round** against the same rubric, with the results published here as before.

Universe Tour is actively maintained and will keep improving with each tagged version. Issues and ideas are
welcome.

## License

The code and the generated score are [MIT](LICENSE). The processed NASA and ESA data in `web/assets/` and the
reference photographs in `refs/` keep their own credits and licences, listed in
[web/assets/CREDITS.md](web/assets/CREDITS.md) and [refs/SOURCES.md](refs/SOURCES.md). One Juno image
(PIA21972) is licensed for non-commercial use with share-alike.
