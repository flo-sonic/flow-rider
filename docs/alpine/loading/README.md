# Ride start, doors and forest reach

## Loading screen

`RideScreen` shows a full-screen loading card with the route name, a progress bar and the current step. It replaces the small "Loading terrain…" text. The ride (its clock and the race radio) starts only after `WorldScene.prepare()` has finished these steps, in order:

1. far mountains (skyline)
2. villages (buildings and gardens)
3. every terrain tile within 700 m of the start
4. the forest, ground detail and herds around the camera
5. shader compilation (`renderer.compileAsync`)

The card then fades out over 450 ms.

In `docs/alpine/streaming.mjs` (start.json), skyline, buildings and terrain are all present before the overlay goes. Nothing is added afterwards. On the test machine the overlay leaves after about 5.5 s; before, the ride started at 0.7 s and the mountains and villages appeared at 4.9 s.

![Loading screen](loading-screen.jpg)

## Doors

Doors are now real doorways, reaching from the ground to 2.1 m:

- stone steps where the ground falls away
- a dark frame
- a canopy on 60% of houses
- a door texture with a panelled leaf, a glazed light, a handle and a kick plate

## Forest reach

Before, trees ended at 410 m and grew from nothing between 305 and 410 m. Slopes across the valley looked bare, and trees seemed to sprout as you rode towards them.

Now:

- **Reach.** Trees reach 650 m.
- **Fade.** Each tree has its own hashed horizon between 520 and 650 m, so the forest thins with distance instead of growing in as one band.
- **Cell generation.** Cells nearer than 240 m are generated at once. Farther cells, and cells behind the rider, are generated in 2 ms slices per frame, so turning through a hairpin finds them ready.
- **Prepare.** `prepare()` generates all of them before the ride starts.

The forest update takes 2.9 ms (median) at Prato with 6,685 trees in view, and runs every 5 m.

| before (7650 m) | after (7650 m) |
| --- | --- |
| ![](forest-before-7650.jpg) | ![](forest-after-7650.jpg) |

The ground colour also differs between the two captures because of a concurrent terrain change, not this one.

![After, 12640 m](forest-after-12640.jpg)

**Performance:** the paired A/B (`ab.mjs`, configs `window.forestRadius = 410` vs `650`) could not be measured cleanly. Another session was running benchmarks on the same GPU at the same time (load average 15–77). Both variants ranged from 45 to 170 ms per frame, with 650 m about 2–9% slower, which is within that noise. Repeat on an idle machine:

    CONFIGS='{"r410":"window.forestRadius = 410; f.last = NaN","r650":"window.forestRadius = 650; f.last = NaN"}' node docs/alpine/ab.mjs --diagnostic
