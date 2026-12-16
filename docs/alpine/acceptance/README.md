# Stelvio acceptance pass and foliage continuity fix

[Open the comparison viewer](index.html).

This pass uses the existing 8.0–8.4 km Stelvio section. The current pipeline and
the newer roof/visibility fixes are retained. New content includes authored fir
trunks and branches, scanned boulders with diffuse/normal detail, restrained
ground colour variation and gravel-to-meadow transitions. Terrain shading skips
detail samples that the existing distant-colour blend would discard. Route
geometry, elevations, distance, gradients and cycling physics are unchanged.

The close fir source is Poly Haven's CC0 Fir Tree 01 B. Its wood is reduced
offline to 1,599 triangles and combined into one instanced draw. A 96-triangle
foliage envelope uses the same authored eight-view canopy atlas as distant firs.
It supplies a three-dimensional surface with stable crown coverage. The complete
high-polygon source remains offline. Boulders use a 360-triangle reduction of the
CC0 Boulder 01 scan. [Credits and source details](../../../src/world/assets/CREDITS.md).

## Why foliage disappeared

The first close-tree prototype reduced the original needle geometry directly.
Although its vertices and indices were valid, that process destroyed its visible
coverage. At the close-range handoff the crown retained only 6.7–7.8% of its
distant foliage coverage. The trunk and branches remained, producing a bare tree.
The old object-space dissolve also used different noise values on the two
representations, leaving additional holes during their overlap.

The corrected representation preserves the full-source canopy images on a curved
envelope. It keeps the actual 3D wood and avoids an expensive high-polygon needle
mesh. The near and distant representations now test the same pixel mask, with
opposite rejection conditions. This maintains coverage throughout their 12 m
transition instead of letting both discard the same pixel.

## Validation

The dedicated GPU regression fixture renders spruce, larch and broadleaf trees
at eleven distances from 70 to 10 m and nine azimuths. A second sweep uses a
cyclist eye height of 1.65 m. Projected crown coverage is measured in the upper
part of the frame, excluding the lower trunk. The fixture fails on renderer
errors or fir coverage below 85% of its distant value.

- Before: close fir coverage 6.7–7.8% in the original three-angle sweep.
- After: minimum 93.4% across all distances and nine angles in the level fixture.
- Cyclist eye height: minimum 88.5%, including the changing projected shape as the
  camera approaches below the crown.
- TypeScript checking, 422 unit tests across 59 files and all four production
  end-to-end ride tests passed.
- The motion capture spans 12 seconds at a synthetic 16 m/s (57.6 km/h), starting
  at 8.0 km. It is encoded offline at 30 FPS and does not measure live frame rate.
- All three before/after image pairs loaded at their original dimensions, the
  keyboard comparison slider worked, and the complete 12-second 1440 × 848 clip
  played in Chromium without decoding errors. Frames during the pass were
  inspected with foliage remaining present.

The two fixed-world captures use matched route stations, camera lead-in,
resolution and morning light. Rider proportion changes made by another session
are present in the final captures. The isolated tree fixture separates the
foliage result from those rider changes.

Reproduce the foliage checks:

```sh
node docs/alpine/tree-transition.mjs /tmp/foliage-check --assert
node docs/alpine/tree-transition.mjs /tmp/foliage-eye-check --rider-eye --assert
```

## Performance and remaining limits

Measurements use Intel Iris Plus Graphics 645 through ANGLE Metal, a 2880 × 1694
drawing buffer, DPR 2, no MSAA, 2048 px shadow maps and fixed morning light. No
resolution, visibility distance or unrelated quality setting was reduced.

Short standalone samples are retained in `before/` and `final/`. They varied
substantially: initial values were about 47–48 FPS, while the final standalone
run was about 37–38 FPS. This is not evidence that the whole pass is free of a
performance regression. Concurrent test/graphics workloads occurred during
development, and the cause of the variation is not fully isolated.

The subsequent same-session tree-detail comparison held terrain, boulders, rider
and lighting fixed. Three preloaded 80 m replays averaged 28.15 ms with the corrected
detail versus 29.46 ms with the previous near-tree cards. The full log is in
[tree-detail-ab.log](tree-detail-ab.log). This short trial does not establish a
general performance improvement or meet the 60 FPS target.

The full-scene paired comparison is recorded in
[full-scene-ab.log](full-scene-ab.log). It switches the near-tree implementation,
ground colour/shoulder shading and boulder geometry/materials in the same scene.
Both configurations retain the newer visibility fixes and the terrain lookup
optimisation. Two preloaded replays averaged 29.30 ms for the current pass versus
29.61 ms for the baseline. Render GPU medians were 22.68/22.86 ms current and
22.69/22.68 ms baseline. This supports a similar rendering cost in that short
comparison, rather than a general frame-rate improvement. Extended sessions and
other hardware remain unverified.

This is a validated foliage-continuity correction and a content-quality step.
The original concept is still an artistic target. Nearby foliage uses an
image-textured envelope, lighting in those images is baked, distant terrain still
inherits its existing DEM limitations, and the rider remains partly procedural.

The subsequent [focused hardening pass](hardening/README.md) records independent asset settings, failure isolation, the expanded foliage matrix and longer streaming/memory checks.

The later [regional rollout](regional-rollout/README.md) applies regional variants to Alpe d’Huez, Flemish Ardennes and Richmond Park, including Richmond’s new geographical package.
