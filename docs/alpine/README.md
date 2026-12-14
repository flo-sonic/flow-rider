# Switchback · Stelvio review

**Latest Stelvio pass** · [Compare the forest approach](forest/index.html) · [Updated rendering settings and measurements](forest/README.md). The earlier settings below describe the archived prototype.

[Open the implemented Stelvio prototype and measurements](prototype/README.md) · [Compare rider views](prototype/index.html)

**Phases 1 and 2 • 14 December 2026 • baseline ad67b62**

[Open the offline photo board and inspect four rider views](board.html) · [Current view](live/8000.jpg) · [AI art target](concept.jpg)

**Recommendation for review** — Use the existing Prato → Passo dello Stelvio preset. Start with a performance investigation and a single road-to-verge material study near 8.1 km. Only expand to the village and upper pass once there is measured headroom. Keep the existing renderer and preserve the route and ride loop.

The preset covers 24,717.46 m with about 1,856 m of climbing. Its 2,485 route samples span roughly 910 to 2,751 m after smoothing. It has a declared count of 48 hairpins, 698 source building records before clearance filtering, and a baked skyline. That combination exercises the main systems within one continuous place. The upper bends put several sections of road in view at once. A hill with fewer elevation bands would leave the treeline and rock distribution untested.

## 1 · What is running

| Area | Existing implementation | Decision |
|---|---|---|
| Host and timing | Electron 45.6.1, Vite, React 18, Zustand, Three.js r163 WebGL. [RideEngine](../../src/ride/RideEngine.ts) advances physics and calls the world on the renderer thread each animation frame. A 250 ms fallback handles obscured windows. Trainer commands and samples run at 1 Hz. | Keep these contracts. Long synchronous scene work competes with the ride and HUD. Test under real trainer load later. |
| Route | [Offline scripts](../../scripts/README.md) bake OSM geometry and Terrarium elevation at about 10 m route spacing. [RouteBuilder](../../src/route/RouteBuilder.ts) computes haversine distance, smoothed elevation, grade and local projection. [RoutePath](../../src/world/RoutePath.ts) smooths horizontal coordinates twice and interpolates with cubic Hermite curves. | Freeze all source points, profiles, lane positions, distance mapping and gradient calculations. Use the existing curve for every new edge. |
| View | [WorldScene](../../src/world/WorldScene.ts) translates the world around the rider. 60° vertical field, 4.5 m back, 2 m up, 10 m look-ahead, 1.4 m right, 35% slope response, 0.35 s lag and 20% roll. Flyover uses a separate camera and terrain budget. | Judge from the moving chase view with HUD. Preserve flyovers, rider, ghosts and camera damping. |
| Road | [RoadMesh](../../src/world/RoadMesh.ts) builds a 7 m ribbon at 2.5 m spacing with 1 m verges and shared boundary tangents. Rough standard material, 256 × 512 canvas asphalt, 8× anisotropy, paint and aggregate repeat together every 8 m. Separate cobble/concrete runs. [Roadside](../../src/world/roadside.ts) derives walls, rails, signs and paint. | Keep the ribbon and surface runs. Replace unseeded grain, flat shoulders and uniform edge treatment. A 500 m road chunk uses its centre for the 600 m cutoff, so extremities can outlive terrain coverage or disappear early. Test bounds before changing culling. |
| Local terrain | [TerrainField](../../src/world/TerrainMesh.ts) combines spatially indexed road heights out to 150 m, coarse route weighting and fractal noise. It caps height against multiple segments. Tiles are 200 m with 5 m spacing, load/unload at 700/900 m by centre. Main-thread rows target 4 ms per update and up to 400 ms at start or lap wrap. Lambert vertex colours use forest, height, noise and slope. | Keep the clearance cap and hysteresis. Surrounding relief is inferred from road elevations. Independent tile normals risk lighting seams, and field samples for props can differ from rendered triangles. Verify both before adding detail. |
| Distance | [Skyline](../../src/world/skyline.ts) uses 400 m samples with 35 km margin. [Mesh](../../src/world/SkylineMesh.ts) sinks near the route by up to 80 m. One always-submitted 203 × 201 grid on Stelvio costs 80,800 triangles. Sky and range render at 20–120,000 m, then depth clears for the 0.1–5,000 m scene. | Keep precision and georeferencing. The transition from invented slopes to coarse real ridges loses the valley shape. Check overlap and match haze before increasing resolution. |
| Plants | [Scenery](../../src/world/ScenerySpawner.ts) uses seeded 10 m slots, altitude bands, shared forest noise, exclusions and wind. Six instanced kinds with a 500 m window and 100 m scale fade. [Ground](../../src/world/GroundDetail.ts) adds three types at 5 m slots within 250 m, fading over 60 m. | Preserve stable placement. Each slot change scans route slots, sorts by proximity, rewrites active instance arrays and rebuilds bounds. One sphere per kind limits camera and shadow rejection. Stacked cones and repeated blobs remain visible at every range. |
| Buildings and loading | Eager preset paths, lazy skyline and OSM footprints. Imported skyline uses cache/download with haze fallback. [Buildings](../../src/world/BuildingMesh.ts) filter for clearance and slope, merge into 200 m cells, use regional roofs and windows. [Ride screen](../../src/ui/RideScreen.tsx) starts asynchronous loads. Mesh construction and vegetation invalidation still execute on the renderer thread. | Keep local assets, footprint tests and merged batches. Add surface variation and street contact first. Budget decode, mesh construction and upload separately. |
| Light | Directional sun, hemisphere and ambient, 4096² PCF soft shadow over 160 m centred 45 m ahead, updated in the near pass. ACES, gradient dome with sun glow, near exponential fog and custom far haze. [Live lighting](../../src/world/lighting.ts) responds to time and weather. | Keep these controls. Clouds currently affect colour without supplying visible cloud shapes. Check matching of tone-mapped ground, sky and haze. Measure receiver cost separately from map generation. |

## 2 · Measured baseline

MacBook Pro, Intel i5-8257U, Iris Plus 645 via ANGLE Metal, 16 GiB system memory. Default window on this machine, 1440 × 847 CSS pixels, DPR 2, **2880 × 1694 drawing buffer**, four samples. No resolution override. Production renderer with temporary observation hooks, Electron demo, HUD visible, fresh profile. The existing smoke test checks for more than 10 frames in one second. It cannot certify smooth pacing.

### Default live world

Each row is one approximately 25 s moving window after 8 s settling. Intervals are in ms. Calls and submitted triangles are per-frame medians across both colour passes and shadow work. Tick is elapsed main-thread time inside WorldScene, including any driver waits.

| Section and captured view | Intervals | FPS | 1% low | Mean ms | p50 / p95 / p99 | Calls | Triangles | Tick p50 / p95 |
|---|---:|---:|---:|---:|---|---:|---:|---|
| [Prato](live/0.jpg) | 494 | 19.77 | 12.49 | 50.58 | 49.6 / 55.1 / 79.3 | 198 | 495,194 | 4.8 / 7.5 |
| [Forest approach](live/8000.jpg) | 531 | 21.28 | 15.60 | 47.00 | 44.1 / 60.9 / 62.5 | 212 | 694,644 | 4.9 / 5.8 |
| [Treeline climb](live/16100.jpg) | 461 | 18.48 | 13.73 | 54.11 | 50.9 / 69.1 / 70.3 | 229 | 1,178,194 | 5.2 / 5.7 |
| [High road](live/22100.jpg) | 453 | 18.14 | 16.50 | 55.12 | 54.9 / 58.2 / 59.8 | 243 | 932,191 | 5.6 / 9.3 |

The last live window overlapped another benchmark launch. Its [excluded trace](live/22100-overlap.excluded.json) averaged 15.92 FPS. The table uses an isolated repeat with a fresh profile and direct jump to 22,100 m. That repeat started with 33 loaded tiles and ended with 41. It lacks the previous sections’ cache history. The fixed run started as the first process finished, so treat its first row cautiously.

### Fixed morning diagnostic

Separate run with the app’s Live World option off, same buffer and AA. Asynchronous disjoint timer queries on alternating sampled frames. Values in ms. The world query includes shadow rendering. The isolated shadow query measures map generation only. Sampling the resulting shadow texture during shading remains part of the full scene. Never add these columns or CPU and GPU times together.

| Section | FPS | 1% low | Interval p95 / p99 | GPU world p50 / p95 | GPU shadow p50 | Samples world / shadow |
|---|---:|---:|---|---|---:|---|
| [Prato](fixed/0.jpg) | 16.03 | 11.60 | 79.4 / 84.4 | 44.78 / 64.33 | 3.80 | 66 / 66 |
| [Forest](fixed/8000.jpg) | 21.45 | 18.87 | 48.9 / 50.0 | 35.48 / 37.28 | 2.16 | 88 / 89 |
| [Treeline](fixed/16100.jpg) | 18.18 | 15.40 | 57.5 / 62.3 | 43.51 / 45.47 | 1.74 | 75 / 75 |
| [High road](fixed/22100.jpg) | 17.86 | 15.50 | 58.8 / 61.5 | 44.16 / 46.82 | 3.32 | 74 / 74 |

**Interpretation.** Even the fastest median GPU sample group exceeds twice the 16.67 ms target. Generating the shadow map alone cannot explain this gap. The scene is GPU constrained here. Full-screen shading, shadow reception, four-sample coverage, overdraw and coarse instance bounds deserve separate controlled tests. Their individual contributions are unknown. The high road starts with 2,953 scenery rock instances and 39 shrubs. Additional boulders come from a second system. The treeline submits more triangles than the forest despite fewer trees. Profile grass, flower heads, distant terrain and shadow casters separately before investing in denser models.

**Memory.** The fixed run’s coarse Chromium JS heap readings stayed at 68 MB. Its Three.js counts went from 118 geometries / 9 textures to 232 / 30 as new sections became visible. These are counts of renderer resources, not resident bytes. More route assets becoming visible can account for growth. No conclusion on leaks, GPU memory, utilization percentage or long-session stability. As a scale estimate, one 4096² four-byte surface alone is 64 MiB, excluding other attachments.

**Scope.** The harness advances the existing RouteStore between windows, then lets the demo pedal normally. This samples the actual application but skips most of the route. These runs do not establish device-wide performance, end-to-end input latency, presented-frame timing, sustained downhill speed, rapid hairpin traversal, tunnel transitions, cold load or thermal stability. No active tunnel system was found. Live time and weather, power progression and unseeded asphalt prevent pixel-identical repeats. The diagnostic changes lighting and adds query overhead, so it cannot isolate the cost of weather.

### Reproduce

From the repository root with installed project dependencies, use new output directories and run serially. Keep the demo visible and let each process close. The script builds into a temporary directory, copies Electron’s main process and uses a disposable profile. No BLE trainer required. The normal live run can fetch weather.

```sh
node docs/alpine/measure.mjs /tmp/stelvio-live
node docs/alpine/measure.mjs /tmp/stelvio-fixed --diagnostic
node docs/alpine/measure.mjs /tmp/stelvio-upper --upper-only
node docs/alpine/stats.mjs docs/alpine/live docs/alpine/fixed
```

[Recorder](measure.mjs) · [Statistics](stats.mjs) · [Live setup](live/setup.json) · [Fixed setup](fixed/setup.json)

Raw frame arrays contain tick start in ms, tick elapsed ms, position in m, calls and triangles. Counters reset once per world tick. FPS equals 1000 divided by mean start-to-start interval. The 1% low uses the mean of the slowest 1% of intervals rounded up in count. Percentiles use nearest rank. Each low here depends on only five or six intervals. GPU rows hold query label and ms. No blocking GPU readback or screenshot inside the sample window.

## 3 · Budget and decision gates

The following are proposed gates, **not measured capabilities**. On this Intel Mac the first budget for new visual work is zero net cost. A 60 FPS claim would require roughly 2.8–3.3× the present throughput in live scenes. No setting tested here achieves it.

| Gate | Iris Plus 645 at the measured buffer | Target for hardware capable of 60 Hz |
|---|---|---|
| First milestone | Bring the worst section below 33.3 ms p95, then pursue 16.67 ms. 30 FPS is an interim diagnostic milestone only. | Aim for 16.67 ms cadence, p95 ≤ 17 ms, p99 ≤ 20 ms, 1% low ≥ 55 FPS. |
| GPU | Target ≤ 27 ms p95 for the world at the interim milestone. Measure shade and visibility costs first. | ≤ 13 ms p95 world including shadows, allowing compositor headroom. |
| CPU | World tick ≤ 7 ms p95, terrain work ≤ 2 ms p95 with no missed tiles. | World tick ≤ 5 ms p95, terrain included ≤ 1 ms. Check HUD, physics and trainer timing separately. |
| Geometry and memory | Hold each section to its current median submissions until profiling justifies a trade. Verify bounded tile count and a plateau when revisiting warmed sections. | Same checks. Require a 45-minute ride and repeated lap and route disposal tests before release. |

Keep existing settings as the comparison preset. Do not silently change DPR, AA, fog or draw distance. Only offer a separately named, opt-in performance profile after measuring its tradeoffs. Defer a four-tier menu until a second hardware class has been tested. Repeat each significant change at least three times per section in alternating control/candidate order at identical settings. Track run-to-run spread, frame spikes and 1% lows. If the result is within noise, collect more data. Reject consistent pacing or responsiveness regressions even if the average improves.

## 4 · Art direction for review

![Generated direction study based on the chase view. This is concept art.](concept.jpg)

**Early summer on the SS38.** Keep the rider and the road’s next change of direction as the strongest shapes. In the first 20 m, let worn paint, gravel and a drainage lip carry the sense of speed. Between 20 and 150 m, alternate groups of trees with gaps that reveal the uphill cut or a roof. Beyond that, separate wooded spurs from the far ridge with progressively cooler, softer values. Follow the actual terrain grid for peak positions. The concept illustrates depth and lighting and makes no claim about peak visibility or achievable texture detail.

Use the [eight-photo reference board](board.html) for the palette and local proportions. The [Trafoi view by Kuebi](https://commons.wikimedia.org/wiki/File:Trafoi_01.jpg) informs the dark forest edge around pale architecture. [Tosinban’s road photo](https://commons.wikimedia.org/wiki/File:Radspur_Stilfserjoch.jpg) informs asphalt wear. [Horemu’s hairpins](https://commons.wikimedia.org/wiki/File:Kehrengruppe_am_Stilfserjoch.jpg) show how stonework supports the road. [Kassie’s morning view](https://commons.wikimedia.org/wiki/File:Passo_dello_Stelvio_in_the_direction_of_Trafoi_at_7_AM_in_July.jpg) guides distance contrast. Credits, source pages and licenses for all resized photographs are on the board. Keep these out of runtime assets. Use original authored materials and document provenance for any future terrain or texture sources.

### Three connected sections

1. **Prato, first 500 m.** Preserve real footprint clusters. Break up black window grids with recessed frames, painted shutters, first-floor doors and eave shading baked into a shared façade atlas. Step stone plinths into the ground. Replace meadow tufts at the threshold with a compacted apron. Leave a glimpse of the dark valley between buildings.
2. **Forest opening, 8.0–8.4 km.** First art test. The captured road points directly at an exposed bend. Use the existing wall as a focal point with stone courses and a grounded toe. Set irregular spruce groups behind lighter larch edges. Preserve open meadow on one side and concentrate flowers in small patches. Let the road lead into shade before the first numbered turn.
3. **Treeline to high road, 16.1 and 22.1 km studies.** Break the smooth cut with tilted strata and thin grass. Let dwarf pine survive in sheltered pockets. Connect angular outcrops to fans of smaller stones below them. Hold back snow on sunlit slopes. Show walls and stretches of the existing road across the valley where supported by terrain. Verify any named landmark against coordinates before placement.

Distances are review anchors. Production transitions should derive from elevation, aspect, slope, settlement proximity and land cover with overlapping weights. Avoid hard biome switches at those distances. Keep real geographic character on Stelvio and reserve distinctly Dolomite formations for appropriate routes.

## 5 · Proposed implementation order after approval

| Priority | Change | Rider impact | Cost hypothesis and reuse |
|---|---|---|---|
| 0 | Build a replay of the same approach, speed, cadence, sun, wind, seeds, HUD state and camera history. Split GPU measurements by sky, material groups and shadow reception. Compare single-variable diagnostic toggles. | Makes every later comparison credible. | Test tooling only. Reusable on all routes. |
| 1 | Partition the biggest plant and ground batches into spatial cells with conservative wind bounds. Test cheaper distant opaque silhouettes, stable LOD thresholds with hysteresis and shadow-frustum rejection. Tune cell size against draw count. | Removes hidden work before adding crown detail. | Potential GPU saving, more draws possible. Compare against unchanged batches. Avoid transparent foliage overdraw until measured. |
| 2 | At 8.1 km, seed the existing asphalt, vary wheel tracks over long distances, isolate the dash cycle, soften paint edges with mipmaps and extend gravel into a fitted verge. Use distance-based UVs and shared edge vertices. | Very high. Visible throughout the ride. | Bake detail into existing material inputs first. No additional full-screen pass. Reuse across asphalt routes. |
| 3 | Bake local elevation samples for the corridor offline after checking redistribution rights. Blend from the road clearance field into real relief and then the existing skyline. Use shared border samples for normals and match props to rendered heights. | High. Restores valley walls, slope direction and depth. | Keep current tile density initially. Prefer precomputed slope, aspect, drainage and biome weights. Retain procedural fallback on imports. |
| 4 | Improve near crowns using asymmetric branching, grouped age and species, lower trunk gaps and variation by exposure. Combine rock and ground scatter rules, embed stones into slopes, add wall caps and village thresholds. | High at climbing speed. | Reinvest measured savings only. Share opaque geometry, atlas and instance colours. Validate clearance, clipping and contact in both directions. |
| 5 | Tune haze, exposure and sky together, with a restrained cloud layer in the existing dome if affordable. Evaluate compressed atlases if texture residency becomes material. | High for long views. | Uniform changes first. Defer cascades, volumetrics, universal triplanar shading, screen-space effects and a general occlusion system. No evidence yet to justify them. |

**Proposed boundaries.** Resolve one optional environment profile per route with palette, material scale, species weights, seed and geographic layers. Use a shared terrain sampler for height, normal, moisture proxy and clearances. Let road, vegetation and building builders consume the same data. Keep rendering and resource disposal in WorldScene. Seed by stable route, cell and feature identifiers so that streaming order cannot change placement. Opt in only Stelvio. Retain current defaults when layers are absent. Move tile sampling to a worker with bounded uploads and cancellation only if measured row or completion spikes warrant it.

**Validation before rollout.** Save identical-position screenshots and short motion clips with pre-roll for camera lag. Inspect lane visibility, moving paint aliasing, vegetation changes, silhouette continuity, shadow crawl and cross-tile cracks. Exercise the village, canopy, upper view, rapid bends, a recorded high-speed descent on a suitable route, repeated tile boundaries and lap reset. Add a tunnel entry/exit fixture when tunnels exist. Verify weather changes, ride telemetry, trainer commands, screenshots, FIT and flyover, run typecheck, unit and Electron smoke tests, then run the endurance check. Keep stock geometry and profile hashes unchanged.

**Expansion if accepted.** Test Tourmalet and Alpe d’Huez for shared alpine rules, Ventoux for exposed limestone and Zoncolan for woodland. Validate Sa Calobra separately for coastal cliffs. Calibrate Chianti, Flanders, Richmond Park and Oosterschelde with local vegetation, surface and settlement profiles. Protect cobbles and low coastal elevations. Keep GPX/OSM imports on the fallback until data availability, performance and attribution are verified.

No runtime change, after-image, improvement claim or rollout is part of this review.
