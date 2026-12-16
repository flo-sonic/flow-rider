# Focused hardening before further rollout

This pass preserves the current Stelvio art direction. It does not enable its
near fir model, scanned boulders or coloured ground scan on Alpe or Flanders.
Route inputs, mapped geography, cycling physics and native rendering resolution
are unchanged.

## Independent appearance settings

`src/world/environment/profiles.json` now contains an `assets` object per regional
style. The controls are `coniferViews`, `broadleafViews`, `closeConiferM`,
`closeConiferFadeM`, `scannedRocks`, `groundDetail`, `groundColour` and
`shoulderBlend`. Climate, land cover and geographic generation remain separate.

`AssetPlan.ts` validates finite, non-negative ranges and resolves two real
requirements: near conifers need their canopy atlas, and ground colour uses the
packed ground material. Rocks and shoulder blending can be enabled without trees
or colour scans. Shoulder strength is a separate shader uniform.

`loadLandscapeAssets()` loads optional assets independently, before scene
preparation. A failed image or model retains the validated geographic raster and
successful assets, using existing geometry/materials for missing assets.
The fir and rock loader modules are imported only when selected, keeping their
parsers/mesh payloads out of the other routes' initial module load. Fir
loader cleanup handles malformed assets; rock images finish decoding before any
textures are allocated. Cancelled ride loading releases assets when it resolves.

Terrain cleanup releases GPU resources but retains source images and geometry in
the Landscape object. Reusing the object for a scene remount reuploads the same
assets instead of silently losing ground detail. Derived face/relief textures are
rebuilt on demand. A five-case regression suite covers independent selection,
real dependencies, failure isolation, rollout boundaries and retained sources.

## Foliage verification

Run from the repository root:

```sh
node docs/alpine/tree-transition.mjs /tmp/foliage-matrix --matrix --assert
```

The fixture renders production Forest shaders in Electron/WebGL. It isolates
spruce, larch and broadleaf at a fixed projected size, without ground or other
trees masking a crown loss. Seven cases cover Stelvio, Alpe and Flanders, both
near-detail distances (54/72 m), eye heights 5.5/1.65/1.2 m, orthographic and
perspective cameras, and unequal X/Z instance scaling in perspective cases.
Each case checks 71 one-metre distances (80–10 m) at 12 azimuths, including angles
inside the eight-view blending band. This totals 17,892 rendered samples.

The assertions require at least 85% of the smaller stable near/far crown coverage
through the handover, and no greater than 12% coverage change in one metre.
Stelvio's authored fir also retains its stricter 85% distant-crown floor.
Different legacy near/far silhouettes are deliberately distinguished from a hole
in their transition. This does not claim that their shapes are identical or that
alpha foliage is free of pixel shimmer. The PNGs contain selected distances;
`coverage.json` retains every sample. Renderer/shader errors fail the check.

## Performance and memory procedure

```sh
node docs/alpine/measure.mjs /tmp/stelvio-soak --diagnostic --performance --soak
node docs/alpine/compare-soak.mjs /tmp/baseline/soak-summary.json /tmp/candidate/soak-summary.json
```

Default soak: six 45-second moving intervals plus five stationary settling seconds
before each. The same renderer runs village, forest, rocky terrain, high mountain
view, then forest and village revisits. Speeds are 36 km/h in the village and
72 km/h elsewhere. This is a render-only stress test; it does not change trainer
input, telemetry or production route progression. Teleports are excluded from
frame timings. There is no tunnel in this fixture's itinerary; tunnel validation
still needs a suitable route. Five minutes is a bounded soak, not proof of
hour-long stability.

Raw frames include frame timestamps, CPU submission time, route distance, draw
calls and triangles. GPU world times use asynchronous timer queries where the
extension is supported; disjoint results are discarded. Natural heap/resource
samples are recorded every second, with Electron process memory around each
phase. Explicit GC occurs between phases only. Post-GC memory uses CDP's
`Runtime.getHeapUsage`; natural Chromium `performance.memory` can be rounded.
The camera is held between phases so snapshots refer to the end of the measured
section. GPU memory and utilization percentages are not inferred from JS heap.

The soak fails on missing terrain 50 m ahead, a lost context, hidden frames, an
unexpected missing asset or a change to drawing-buffer size, DPR, AA, shadow size
or forest detail range. Resolution and unrelated quality are never reduced to
obtain a pass. GPU checks should run sequentially with external workloads idle.

The hardware-specific comparison requires matching GPU, route, buffer size, DPR,
AA, shadows, forest range, live lighting, phase positions, speed and duration.
Review budgets: no greater than 5% regression in frame p95/p99 or CPU submission
p95, no greater than 5% loss in 1% lows, and at most 8 MiB extra post-GC heap or backing storage per
matched phase, with no more than four extra geometries or two extra textures.
Intentional asset increases require an explicit budget review. These are regression gates, not evidence that 60 FPS is achieved.
The absolute ambition remains frame p95 <=16.67 ms and 1% low >=55 FPS. A failed
comparison needs investigation/retest under controlled load, not a lower-quality
preset. Initial archives characterize this machine; a clean matched baseline is
required before claiming a performance improvement.

## Validation results (2026-12-16)

- TypeScript passes; full unit suite: 427 tests across 60 files.
- After deferring optional loader modules, the focused assets/geography rerun:
  22 tests across two files passed.
- The three pilot route smoke tests passed. The general demo smoke timed out on
  its clock assertion during concurrent foliage rendering; its subsequent
  standalone rerun passed in 22.3 seconds. No timeout or FPS assertion was relaxed.
- Foliage matrix: all 17,892 samples passed with no renderer/shader errors.
  Minimum handover coverage relative to the smaller stable endpoint: spruce
  98.16%, larch 99.37%, broadleaf 97.54%. Maximum one-metre changes: 4.33%,
  2.37%, 2.74%, respectively. Stelvio's authored fir minimum relative to its
  distant crown was 88.46% across the tested cases.
- Legacy models can still change silhouette, density and shade. For example,
  the most reduced Flanders perspective crown has about 67.7% of its distant
  coverage at close range. The handover stays smooth; that endpoint difference
  remains an art-quality limitation. This pass does not replace those trees.

## Measured soak results

Capture: Intel Iris Plus Graphics 645 through ANGLE Metal, native 2880 × 1694,
DPR 2, AA off, 2048-pixel shadows, 54 m legacy detail range, detailed fir range
36 m, live lighting disabled for repeatability. All selected assets loaded.
Six moving intervals totalled about 270 seconds, plus 30 settling seconds.
The original development ride and other desktop graphics applications were also
running. **This was not an exclusive-GPU benchmark or a before/after comparison.**
The timings below cannot establish a regression or parity with older captures.

| Start / section | FPS | 1% low | Frame p95 ms | Frame p99 ms | Post-GC heap MiB | Geometries / textures |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0.18 km / village | 15.25 | 3.40 | 89.90 | 105.10 | 39.31 | 195 / 32 |
| 8.00 km / forest | 15.07 | 8.46 | 94.90 | 107.70 | 47.63 | 277 / 40 |
| 16.10 km / rocky terrain | 15.44 | 6.88 | 99.00 | 138.10 | 35.24 | 387 / 58 |
| 22.10 km / mountain view | 14.80 | 9.36 | 95.30 | 104.70 | 24.29 | 503 / 79 |
| 8.00 km / forest revisit | 15.21 | 8.05 | 93.30 | 119.10 | 48.14 | 485 / 79 |
| 0.18 km / village revisit | 16.00 | 9.42 | 89.40 | 95.80 | 39.72 | 450 / 79 |

No terrain was missing 50 m ahead in any sampled frame. No context was lost,
no sampled frame was hidden, and buffer/DPR/AA/shadows/forest range stayed fixed.
The absolute performance target **was not met**. Average FPS, 1% lows, p95/p99,
CPU submission, GPU world timings, draw calls, triangles, natural memory and
process memory are archived in `performance/soak-summary.json` and `soak-*.json`.
The largest observed frame had 333 draw calls and 1,415,711 triangles.

Forest heap rose 0.51 MiB on revisit; village heap rose 0.41 MiB. Backing storage
stayed between 113.32 and 113.95 MiB. Terrain retained 122–124 tiles at phase ends.
Renderer texture counts rose on the initial tour from 32 to 79, then remained 79;
geometry counts peaked at 503 and fell to 485 and 450 on revisits. This is
consistent with initial GPU residency of prebuilt scenery followed by bounded
terrain streaming; it is not proof of hour-long stability or a complete GPU
allocation audit. Post-GC heap alone is not total renderer/process/VRAM usage.

## Remaining gates and budgets

- Run a matched single-application baseline/candidate capture on the intended
  target hardware, with other graphical workloads idle. The current shared-load
  capture is useful for streaming/memory checks but not performance certification.
- Keep the 16.67 ms frame-p95 / 55 FPS 1%-low ambition. Proposed engineering
  allocations are <=8 ms CPU world submission and <=12 ms GPU world p95,
  including <=2 ms shadows, with the existing 1.5 ms terrain update budget.
  These are **targets**, not measurements achieved here. Physics/UI timings
  outside the world tick still need separate CPU profiling.
- For incremental rollout, apply the matched relative gates documented above.
  Record draw-call/triangle peaks alongside timing; geometry counts alone cannot
  predict cost. New assets need an explicit memory/draw budget before enabling.
- Repeat full-route and 30-minute sessions, plus a suitable tunnel route, before
  calling extended-session memory and tunnel transitions validated.
- Match legacy larch/broadleaf/conifer near and far silhouettes more closely as
  a separate visual pass. Their current transitions preserve coverage but their
  endpoint shapes still differ. The new Stelvio fir remains a projected canopy
  volume, rather than individually modelled needles.

The hardening and test infrastructure are in place. The latest visual assets
remain Stelvio-only; the current evidence does not justify claiming stable 60
FPS or enabling an unmeasured blanket rollout.
