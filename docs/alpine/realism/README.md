# Natural forest and helmet proportions

[Open the matched comparison viewer](index.html). The source [concept](../concept.jpg)
remains an artistic target. These images come from the production renderer.

The subsequent [Alpe and Flanders rollout](rollout/README.md) applies the shared
canopy system to their regional tree types. Its captures and measurements are separate
from this original Stelvio iteration. That follow-up also simplifies the shared
camera-facing calculation and reduces the canopy envelope from sixteen to eight
triangles while enclosing the same opaque pixels.

## Changes

The fir representation on Stelvio now uses eight views baked from Poly Haven's
CC0 Fir Tree 01 B. Its bark and needle geometry supplies the canopy shapes and
internal shading. The 2.3 million triangle source model stays in the offline cache.
Only a 1024² canopy atlas, a 512² needle image and dimension/envelope metadata ship.
Source authors, licence and reproduction commands are in
[asset credits](../../../src/world/assets/CREDITS.md) and
[the generation guide](../../../scripts/README.md).

Instanced distant firs face the camera and select the view relative to each tree's
seeded yaw. Adjacent views blend across nine degrees. The vertex shader computes
atlas coordinates. Most fragments use one texture lookup. A conservative envelope
across all eight views trims empty space, leaving sixteen triangles per distant
fir. The previous representation used eight triangles on two crossed planes.
Shadow canopies face the light and use one atlas view. Existing shadow-prefix
culling, GPU wind, forest streaming and the near/far dissolve remain in use.

Nearby firs retain the existing lit branch and foliage-card representation, with
photographic needle detail and a crown core from the same source. The branch
envelope starts higher on the trunk to fit the baked canopy. These close trees
remain an approximation. Their geometry does not reproduce every source branch.

The regional `naturalConifers` switch controls the representation. It is currently
enabled for Stelvio's Alpine style. Other regional styles retain their previous
trees. The geographical elevation grid, OSM forest polygons, deterministic tree
placement, route geometry, gradients and cycling physics were not edited in this
iteration. Individual tree shapes are illustrative assets, rather than a survey
of individual trees on Stelvio.

The rider's helmet shell half-extents changed from 104 × 87 × 145 mm to
95 × 83 × 128 mm. Nominal shell width fell 8.7% and fore/aft length fell 11.7%.
Rear flare also fell from 14% to 6%. These dimensions describe the unrotated
base shell, excluding raised ribs. A geometry check verifies width relative to the
anatomical head and shell clearance. Controlled side-camera captures show the
same pose with the previous and current shell dimensions. The helmet change is
shared across routes.

## Performance and validation

Intel Iris Plus Graphics 645 through ANGLE Metal. Both builds use a 2880 × 1694
drawing buffer, pixel ratio 2, no MSAA, a 2048 px shadow map and fixed morning
light. No resolution, shadow-distance or unrelated quality setting was reduced.
The before build is the preceding fidelity pass. Short samples use 4.2 s settling
and 7.5 s sampled riding, followed by separate fixed-station captures. These are
sequential samples rather than a controlled hardware benchmark.

| Start km | Build | FPS | 1% low | p95 ms | CPU tick p50 ms | GPU world p50 ms | Calls | Triangles |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 8.00 | Before | 44.75 | 37.31 | 26.1 | 4.3 | 16.43 | 165 | 441801 |
| 8.00 | Current | 32.98 | 26.76 | 35.9 | 4.5 | 21.87 | 165 | 492811 |
| 16.10 | Before | 47.94 | 38.54 | 25.2 | 4.4 | 14.61 | 214 | 504940 |
| 16.10 | Current | 47.28 | 36.60 | 26.7 | 4.3 | 14.83 | 214 | 527028 |
| 22.10 | Before | 43.93 | 29.74 | 27.1 | 4.5 | 16.07 | 250 | 540308 |
| 22.10 | Current | 43.04 | 28.27 | 27.3 | 4.6 | 16.69 | 250 | 540308 |

Neither build sustains 60 FPS on this machine. The final dense-forest sample is
substantially slower than the previous run of the same trimmed geometry, which
recorded 42.91 FPS and 17.02 ms median GPU time. The cause of the variation is
unverified. Do not interpret that earlier result as proof of unchanged performance.
Raw final samples, including the slow run, are retained in `before/` and `current/`.
GPU and CPU timings overlap and should not be added.

An initial alternating trial in one session averaged 26.07 ms with painted firs
and 26.71 ms with natural firs, a 0.64 ms increase. Its first painted round was
still streaming the newly created comparison forest. Subsequent rounds were
27.39/26.59, 26.50/27.15 and 26.88/26.97 ms, painted/natural respectively.
[The full log](alternating.log) includes every round. A second trial explicitly
preloaded both forests before timing and reversed the order. The three rounds
were 24.79/26.78, 25.58/25.91 and 25.87/25.63 ms, natural/painted respectively.
That trial averaged 25.41 ms natural versus 26.11 ms painted. The later two pairs
were within 0.33 ms. [The preloaded log](alternating-preloaded.log) includes all
rounds. Opposite signs between trials and the large variation in standalone
samples prevent a reliable performance-improvement claim. These short tests
do not establish a performance acceptance result or certify the 60 FPS target.

The fir canopy atlas replaces a 512 × 1024 RGBA texture with a 1024² texture.
RGBA8 mipmapped GPU storage rises from roughly 2.67 to 5.33 MiB, an estimated
2.67 MiB increase excluding driver overhead. Near foliage retains its existing
1024² atlas size. Source image decoding also uses CPU memory. The app does not
load the high-polygon source model. This pass does not establish a total-memory
budget or prove long-session stability.

TypeScript checking, 418 unit tests across 59 files, four production end-to-end
ride tests and the checksummed source preparation/bake passed. A full-route sweep
on the preceding canopy iteration checked 249 positions, with zero missing rider
tiles and zero context losses. A separate 45 s synthetic run at 20 m/s recorded
zero missing tiles fifty metres ahead. These coverage runs preceded the final
atlas trimming and shader optimisation. They do not constitute an extended
trainer session. The source route files remain identical to HEAD.
All four image pairs loaded at full resolution in the comparison viewer, its
keyboard slider worked, and the six-second 1440 × 848 motion clip decoded and
played successfully in Chromium.

To repeat the current short samples from the repository root:

```sh
QUICK=1 node docs/alpine/measure.mjs docs/alpine/realism/repeat --route stelvio --world current --stations 8000,16100,22100 --diagnostic --performance
node docs/alpine/stats.mjs docs/alpine/realism/repeat
```

## Remaining gap to the concept

The limiting factors are asset and terrain-source fidelity and the available GPU
budget. The current Three.js architecture can accommodate better authored assets.
An engine migration would not resolve the gaps visible here.

The largest remaining gaps are the hand-built close tree geometry, the painted
larch and broadleaf species, regular cliff cuts, distant DEM silhouettes and the
rider's procedural anatomy. Baked canopy lighting approximates a morning sky and
follows live lighting through intensity alone. It cannot reproduce directional
needle lighting for every sun angle. Angular blending can create a brief double
outline. Mip filtering and the twenty-metre near transition reduce abrupt changes
but do not guarantee that all transitions are invisible.

Further progress should use an authored regional vegetation set with matching
close geometry and impostors, and finer licensed terrain data or surveyed rock
assets where available. Prioritise the trees and rock faces seen within the rider
camera's foreground. Preserve the actual geographic skyline and mapped forest
boundaries. Budget each addition against measured frame time before extending it
to other regional profiles. More trees, larger textures and extra shadow passes
require measured headroom.

The six-second motion clip is encoded offline at 30 FPS. Its playback rate does
not measure live rendering performance. Multi-hour sessions, hardware diversity
and every live-weather condition remain unverified.
