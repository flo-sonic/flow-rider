# Stelvio • The forest approach

[Compare the scene with the first prototype, performance mode, concept or original](index.html) · [Watch the 7-second replay](approach.mp4) · [Earlier audit](../README.md)

Use **Free ride → Passo dello Stelvio**. For the light in these images, disable **Live time and weather**. The comparison point is at 8.10 km on the Prato ascent. The reference stretch spans 8.0–8.4 km. The new materials, tree system and lighting are shared throughout this mapped route. There is no change in rendering technique at either end of the stretch. Other presets and imports still use the original scenery.

## What changed

- **Sharpness.** Standard mode keeps the original pixel ratio (device ratio capped at 2), 4× MSAA on the test Mac and a 4096² shadow map. **Settings → Stelvio performance mode** now keeps the same pixel ratio, disables multisample anti-aliasing and uses 2048² shadows. Start a new ride to apply. This replaces the earlier 1× option. At high pixel density this is my first choice on the test Mac. Standard mode gives smoother thin edges where GPU time permits. At lower densities, check aliasing and foliage shimmer in motion.
- **Forest continuity.** [Forest](../../../src/world/Forest.ts) removes the switch between distant cones and nearby meshes. Spruce, larch and broadleaf trees keep the same two crossed, tapered planes throughout the approach. [Seeded textures](../../../src/world/surfaceTextures.ts) describe branch structure, individual sprays, trunk and internal shading. Wind and the sun shadow still move. The shader fades the distant silhouette by scaling from 305 to 410 m on each frame. Ground cover remains a shorter-range system. Fine branches can alias and the flat construction can show through at close range. Crowns use baked shading with a live brightness adjustment and cast shadows, but do not receive dynamic shadows.
- **Geography.** The previous OSM route, elevation profile and footprint database are untouched. The [offline bake](../../../scripts/gen-relief.py) projects terrain and tree fractions onto a 2048² texture spanning the central 22.1 × 21.3 km of the ridge grid. It adds inferred scree, relief shading and aspect-dependent snow. One local JPEG is decoded before setting up the scene. The shader feathers its perimeter into existing mountain colours. The original vertex colours remain available if the image fails. The bake only affects colour. It adds no peaks or extra triangles.
- **Roadside.** Mottled grass, denser blades, scattered flowers, weathered markings, coping and closed ends on stone barriers, warmer morning light and lighter distant haze. The scene uses the same camera as the first pass. Mesh clearance is reused for ground shading. Plant matrices upload just the active range. The existing daylight shader patch skips lighting calculations for inactive spotlights. Retest the patch after Three.js upgrades.
- **References.** The [Trafoi, SS38 and pass photographs](../board.html) guided the palette, road edge and relationship between woodland and rocky slopes. They do not document the exact viewpoint. The [generated study](../concept.jpg) guided composition and value contrast. The simulation preserves the surveyed route alignment used by the app. It has no new street-level survey. The actual meadow openings, individual trees, grass, masonry, snowline and timings of shadows are interpretations. The single 110 m core ridge grid still smooths rock silhouettes.

The new baked image derives from [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) and [ESA WorldCover v200](https://esa-worldcover.org/en/data-access) with resampling, classification and colour adjustments. © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [full data credits](../prototype/README.md#data-credits) for terrain and OpenStreetMap attribution.

## Playback and measurements

Intel Iris Plus 645, Electron 45.6.1, ANGLE Metal. Each benchmark used a separate production build and isolated demo profile. The earlier reference used the world sources saved immediately before this pass. The benchmark fixes morning light, disables online weather and keeps the HUD active. The first 7.5-second diagnostic follows a direct seek and 4.2 seconds of settling. A separate offline screenshot uses the same 50-frame lead-in and camera as the original comparison. The following 40-second test drives the camera and rider at 10 m/s from 8.0 to 8.4 km. Demo physics continue independently. All buffers are 2880 × 1694.

The figures measure intervals between scene ticks. The 1% low is 1000 divided by the mean of the slowest 1% of intervals. The GPU query samples one in six ticks in the short test. The longer replay checks that the tile 50 m ahead is available each tick. The film is a separate offline render of 175 frames at 8 m/s with a fixed 40 ms step. It cannot demonstrate live pacing.

### 400 m replay at 36 km/h

| Setting | FPS | 1% low | Mean ms | p95 / p99 ms | Worst ms | Calls p50 | Triangles p50 | CPU tick p95 ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| [First prototype](previous/stress.json) | 25.54 | 22.37 | 39.15 | 41.8 / 43.6 | 47.8 | 233 | 350,892 | 7.3 |
| [New standard](standard/stress.json) | 23.45 | 16.83 | 42.64 | 52.8 / 55.4 | 80.8 | 231 | 257,062 | 8.2 |
| [New performance](performance/stress.json) | 47.21 | 32.18 | 21.18 | 27.9 / 29.5 | 32.6 | 232 | 257,165 | 6.0 |

The 50 m check recorded zero missing tiles in all three runs. Active tile counts ranged from 41 to 46. CPU tick includes time waiting on the driver. This test is specific to the approach. One replay per mode cannot establish repeatability or cover cold starts, the whole climb, a real descent, live weather, physical trainer input or a long-session memory plateau.

### Short demo sample with GPU queries

| Setting | FPS | 1% low | GPU world p50 / p95 ms | Shadow generation p50 ms |
|---|---:|---:|---:|---:|
| [First prototype](previous/8000.json) | 24.97 | 20.10 | 27.83 / 32.77 | 2.20 |
| [New standard](standard/8000.json) | 25.05 | 20.55 | 29.17 / 31.85 | 3.76 |
| [New performance](performance/8000.json) | 55.77 | 45.00 | 8.97 / 13.21 | 0.66 |

The short sample missed the regression in the longer standard run. Fewer triangles left more GPU time going to textured foliage shadows. Shadow time is included in world time. The performance option was the fastest setting in these measurements. Neither setting met the 60 FPS gate. Repeat paired tests and profile the busier approach to 8.30 km before extending this treatment to another route.

### Reproduce
From the repository root, use separate output folders. For a standard-quality capture, omit the performance flag. To include all four earlier viewpoints, omit the forest flag. The 400 m replay and the older 72 km/h stress run are separate modes.

```sh
QUICK=1 node docs/alpine/measure.mjs /tmp/forest-run --diagnostic --forest --corridor --performance
QUICK=1 MOVIE=1 CLIP_FRAMES=175 node docs/alpine/measure.mjs /tmp/forest-movie --diagnostic --forest --performance
node docs/alpine/stats.mjs docs/alpine/forest/{previous,standard,performance}
```

[Development samples](iterations/) retain the short traces. Pass 0 was the previous prototype. Pass 1 tried three branch planes. Pass 2 reduced overlap, adjusted colour and added multiscale terrain grain. Pass 3 added geographic ridge colour and meadow blades. Pass 4 tuned vegetation and daytime lighting cost. Pass 4p used the new full-density performance mode. Short samples are directional and each includes several changes.

A [rejected experiment](iterations/thinned/) tapered the panels around trunks and removed 30% of candidates in dense stands beyond 26 m from the road. It averaged 24.46 FPS over the same corridor with an 18.86 FPS low and 50.3 ms p95. It opened gaps in the canopy and lost some shade across the road. Its short sample recorded one 442 ms interval of unknown origin. I retained the denser version.

### Validation

Type checking, 394 unit tests and both Electron smoke tests passed. A new [continuity test](../../../tests/world/landscape.test.ts) checks that trees passing from beyond 110 m to within 74 m retain their mesh and transform. This does not measure pixel-level flicker. The [Stelvio smoke test](../../../e2e/stelvio.spec.ts) checks full drawing-buffer dimensions and disabled multisampling in performance mode. The comparison viewer was exercised in Chrome at 390 and 1340 px widths. The film was captured in the revised performance mode.
