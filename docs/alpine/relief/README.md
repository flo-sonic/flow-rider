# Stelvio • Terrain and woodland

[Compare before and after at four stations](index.html) · [Watch the 9-second replay](ride.mp4) · [Previous pass: the forest approach](../forest/README.md)

Use **Free ride → Passo dello Stelvio** with **Settings → Stelvio performance mode** on and **Live time and weather** off to match these images. **Preview forest from km 8.0** starts at the first station. The changes apply along the whole mapped climb; other presets and imports keep the original scenery.

## What changed

- **Mountain silhouettes.** [gen-landscape.py](../../../scripts/gen-landscape.py) now samples the central ridge grid every 90 m instead of 110 m. Each cell also stores the offset of the highest-curvature sample near it. [SkylineMesh](../../../src/world/SkylineMesh.ts) moves vertices onto those crests and gullies, so the far ridges keep their measured shape instead of averaging it away. A unit test checks that the offsets stay inside their cells and never fold a ridge face.
- **Geology.** Exposed cuts above the treeline get tilted, jointed outcrops aligned to the slope ([alpineGeometry](../../../src/world/alpineGeometry.ts), `strata` texture). Scree fans sit below them. Outcrops cast no shadows; the first version put distracting stripes across the road.
- **Nearby trees.** Trees within close range gain solid trunks and radial branches inside the existing crowns (`treeFrame`, at most 512 instances per species). The crowns stay as they are, so nothing switches shape as you approach. The crowns are still textured planes.
- **Undergrowth.** Low scrub grows in forest gaps and along forest edges beside the road, up to about 2,360 m.
- **Shadows and culling.** Only trees within 176 m are drawn into the shadow map; farther forests are still drawn but cast no live shadows. Objects behind the rider are skipped beyond 176 m, or beyond 95 m for low stones, scrub and outcrops.

Route distance, elevation profile, gradients and cycling physics are unchanged.

## Performance

Performance mode, 2880 × 1694, Intel Iris Plus 645. Each station records 7.5 s of real frames. The stress run replays km 8.0–8.4 at 10 m/s.

| Station | Before FPS | After FPS | Before GPU ms (median) | After GPU ms (median) |
|---|---:|---:|---:|---:|
| Prato 0 km | 50.1 | 50.7 | 14.2 | 13.8 |
| Forest 8.0 km | 49.3 | 48.8 | 14.2 | 13.8 |
| Treeline 16.1 km | 53.7 | 52.1 | 8.3 | 8.9 |
| High pass 22.1 km | 49.9 | 47.8 | 9.5 | 13.8 |
| Stress replay, average | 46.5 | 49.4 | — | — |
| Stress replay, 1% low | 28.4 | 24.3 | — | — |

"Before" is [base](base/), the road-fix build. "After" is [final2](final2/), the final code with no other GPU work running. The [final](final/) run overlapped with a separate route sweep and its timings are not valid. Its still images were rendered offline and are unaffected.

How to read this:

- **The scene is roughly as fast as before overall, but not faster.** The new detail used about what the shadow cuts saved.
- **km 22.1 costs about 1 ms more per frame.** The extra crest geometry and outcrops are the likely cause. The GPU median rose by 4 ms, but most of that is still hidden behind the frame rate limit.
- **The 1% low is not a reliable comparison on this laptop.** Across four runs of nearly identical code, the average frame time for the same 50 m section varied by up to 40%. The slowest section was in a different place in each run. The slowest frames spent only 3–11 ms of CPU time in the render tick, which points to GPU or system stalls rather than a fixed scene hotspot.
- **60 FPS is still not reached** in performance mode. Most stations land around 50 FPS.

## Coverage

A sweep of the whole climb at 100 m intervals ([check](check/sweep.json), 249 stations) found no missing terrain tiles and no lost GL context. The largest instance batch reached 3,267 of its 10,000 slots. The fullest trunk-and-branch batch used 185 of 512. The test suite ran 400 unit tests and both Electron ride tests, with TypeScript checks: all passed.

## What remains

- **Nearby crowns** are still crossed planes. The new trunks make that less obvious, but a properly 3D near crown is the next visible step. It is also the most expensive one.
- **Forest density** is better at the edges but still regular in the interior. Clearings and age groups need another pass.
- **Rock faces** are convincing from a distance but simple up close. The rock texture has no normal detail.
- **Frame pacing.** A repeatable, longer benchmark (several runs, cooled machine) is needed before tuning for the 1% low.
