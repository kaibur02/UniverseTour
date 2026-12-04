# Art direction

No `world-taste` skill is installed here; the `frontend-design` skill's two-pass
method (plan, check it against the brief, then build) was used instead.

## One idea

Photographs taken by someone who is very small. Every discovery is lit by one
motivated source, framed with at least half the picture in darkness, and moves
slower than feels natural.

## Rules

1. **Darkness is the material.** Black is black. Nothing glows without a reason.
2. **One light, one story** per shot. Fill light only where physics gives it
   (ringshine, planetshine, scattered gas).
3. **Scale needs a witness**: a tiny moon, a boulder, a ridge, a star that turns
   out to be one of millions.
4. **Move like mass.** Eased, long, almost no rotation. Distances change
   logarithmically so pull-backs keep revealing.
5. **Restraint in optics.** Soft bloom, no flare sprites, fine grain, dither.

## Itinerary (director order)

| Key | Shot | Palette | Feeling |
|---|---|---|---|
| 1 | Dawn behind the rings | ember gold on ink | arrival |
| 3 | Among the ice | cold silver, one warm sun | intimacy |
| 4 | The storm deep | steel blue, bone, a little rust | pressure, then size |
| 9 | The frozen moon | bone white, black, faint cyan | hush |
| 5 | First light | cobalt limb, orange dawn | hope |
| 6 | Two suns | rust, violet shadow | solitude |
| 8 | The furnace | deep orange, one blue companion | terror |
| 7 | The nursery | amber dust, teal gas | wonder |
| 0 | The maw | white-hot to blood orange | dread |
| - | Insignificance | warm core, blue arms | vertigo |
| = | Between | near black | silence |
| 2 | The pale giant | pale gold out of nothing | return |

Then the cycle repeats with new seeds: other palettes, other camera sides.

## Technique

Raw WebGL2, no libraries, no build step, tuned on a desktop RX 9070 XT. Each
discovery is its own fragment-shader world in its own units; heavy structure
(cloud flow, terrain, dust volumes, galaxy arms) is generated once on the GPU,
then ray traced live. Temporal reconstruction upsamples an internal resolution
that adapts to hold the frame rate.

Solid things that move or must stay crisp (ring boulders, galaxy stars) are
drawn after temporal reconstruction so they never smear.
