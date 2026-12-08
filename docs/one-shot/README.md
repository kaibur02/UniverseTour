# Universe Tour: the Sonnet 5.5 High one-shot test

![A dark ringed planet silhouetted against its sun, captured from Version 1](dawn.jpg)

How much of a cinematic space tour could Claude Sonnet 5.5 at **High** effort build from a single brief, without pre-made assets? **Version 1** is the first complete result: twelve places to visit, a director that flies the camera for you, manual camera controls, and a score generated as you watch. A circuit takes about ten minutes before a new seed changes the palettes, terrain, weather and camera angles.

## The constraints

- **One shot.** The first complete build came from one brief. The later refinements are separate snapshots, not part of the result shown here.
- **Generate what plays.** No photographs, image textures, video, 3D model files or prerecorded audio are loaded into the tour. The reference photos in the repository were for comparison, not runtime assets.
- **Browser graphics only.** The brief was remembered as “Three.js only.” The tagged implementation actually uses **raw WebGL2 and GLSL**, with **Web Audio** for sound. It has no Three.js or other runtime libraries and no bundling step. That makes it an asset-free browser build, not a successful demonstration of literal Three.js compliance.

GPU shaders generate worlds and light them live. The director moves between scenes and prepares the next one in the background. At the black hole, the shader bends light around the disc so you can see what looks like its far side above and below the centre.

## Short demos

### Dawn behind the rings

![A short silent Version 1 loop approaching the sunlit rings of a dark planet](dawn.gif)

### The maw

![A short silent Version 1 loop approaching a black hole with a glowing, distorted accretion disc](maw.gif)

### Two more stops

| The nursery | Two suns |
| --- | --- |
| ![Gold-lit dust towers in a blue nebula](nursery.jpg) | ![A rocky canyon at sunrise on a world with two suns](two-suns.jpg) |

The loops and stills were captured from the original Version 1 renderer. The loops are silent; the running tour has its own generated score.

## Run the original

Use a desktop browser with WebGL2 and Python 3. Start from the tagged snapshot, not the default branch:

```sh
git clone --branch Version1_OneShot --single-branch https://github.com/kaibur02/UniverseTour.git
cd UniverseTour
python3 tools/serve.py
```

Open <http://127.0.0.1:8102/>. The tour starts automatically; click once for audio. Press **C** for manual mode, **N** to jump to the next stop, or **1–9**, **0**, **-**, **=** to pick a camera.

## The original pamphlet

This is the pamphlet from the code-only snapshot, not the later real-data edition. It shows all twelve stops and the keyboard controls.

[![Preview of the original Universe Tour pamphlet](pamphlet-preview.jpg)](https://github.com/kaibur02/UniverseTour/blob/Version1_OneShot/pamphlet/universe-tour-pamphlet.png)

[Full-size pamphlet](https://github.com/kaibur02/UniverseTour/blob/Version1_OneShot/pamphlet/universe-tour-pamphlet.png) · [Original HTML and images](https://github.com/kaibur02/UniverseTour/tree/Version1_OneShot/pamphlet) · [Original source](https://github.com/kaibur02/UniverseTour/tree/Version1_OneShot)
