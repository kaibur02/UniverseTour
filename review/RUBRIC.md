# Shared brief and scoring rubric for every critic

Every critic, whichever model, gets this same text, so scores mean the same thing.

## What the work is meant to be (from the original brief)

An endless cinematic tour of the universe in the browser. It should feel like
travelling through the universe and witnessing it with your own eyes: the
cinematic beauty of Interstellar combined with a billion-dollar space
documentary. Profoundly beautiful, mysterious, peaceful and occasionally
terrifying. It should make the viewer feel incredibly small, and every frame
should be worthy of a desktop wallpaper. Space should feel photographic, not
like a video game. Avoid oversaturation, cheap particles, obvious mathematical
patterns, generic starfields, artificial lens flares and flat transparent
clouds. Darkness is as important as light. The goal is not technical
competence: it is something astonishing that makes a person stop, sit back and
stare.

From the third version on, real NASA/ESA data (surface maps, imagery, shape
models) may be used inside the scenes. Judge only what you see.

## What you are given

One board per shot: the first tile is a real reference photograph, the other
three are renders at 15%, 50% and 85% through a 45 to 60 second shot with a slow
camera. The reference sets the bar for realism and texture; the shot is not meant
to copy its composition. Motion cannot be seen in stills, so do not guess at it.

## The shots and what each is for

| id | intent |
|---|---|
| dawn | arrival: a ringed giant backlit as the sun breaks past its limb |
| ice | intimacy: skimming just above a ring plane among ice bodies |
| storm | pressure then size: low over a gas giant's weather, then falling away |
| frozen | hush: an icy moon venting polar geysers |
| sunrise | hope: orbital sunrise over a living planet, night giving way to day |
| suns | solitude: a canyon world as two suns come up |
| furnace | terror: a giant star feeding a small companion |
| nursery | wonder: dust towers lit by newborn stars |
| maw | dread: approaching a supermassive black hole |
| insignificance | vertigo: from one star system out to the whole spiral galaxy |
| between | silence: islands of light in intergalactic night |
| pale | return: a ringed world emerging from darkness |

## The scale (use it exactly)

| score | meaning |
|---|---|
| 10 | indistinguishable from the finest film still or space photograph; nothing to fix |
| 9 | exceptional; only a specialist would find flaws |
| 8 | astonishing: a typical viewer would stop and stare, it works as a wallpaper, flaws show only on inspection |
| 7 | very good, but one element clearly reads as synthetic or weak |
| 6 | good computer graphics; several things give it away |
| 5 | mixed: flaws compete with the strengths |
| 3-4 | flaws dominate |
| 1-2 | broken |

Score each shot as a whole, letting its weakest of the three frames count.
Weigh: photographic realism 30, composition and sense of scale 25, light and
colour 20, detail free of noise, repetition and artifacts 15, emotional force
against the shot's intent 10. Darkness that serves the composition is not a
fault; a frame that is merely empty or unreadable is.

## How to answer

For each of the twelve shots give the score (one decimal), the single biggest
thing holding it below 9, and a concrete rendering or camera fix. Name any
outright artifact (seams, outlines, aliasing, floating or interpenetrating
objects, repeated patterns) with where it is in the frame. Do not praise.
End with a fenced `json` block of exactly this form:

```json
[{"shot": "dawn", "score": 7.5, "problem": "...", "fix": "..."}]
```
