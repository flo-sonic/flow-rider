# Stelvio / Geology and village detail

[Compare the simulator captures](index.html). Drag across a view or use the keyboard slider. The four pairs use the same fixed morning light and rider positions. The three supplementary images show only the revised build. All images come from Electron.

## What changed

- The regional map uses the original Terrarium elevation samples and WorldCover forest fractions. The bake in `scripts/gen-relief.py` now emphasises local recesses, rock beds, slope, aspect and snow retention. Large-scale sunlight comes from the ride lighting. The haze colour is converted to the output colour space before blending with the distant ranges. This removes a source of green-blue tint in the previous view.
- The 5 m grid acquires fractured ledges on steep exposed ground above 1,760 m, fading in from 13 to 35 m away from the route. Terrain, rock and planting queries share the same height field. The recorded route, distance, elevation and road mesh are unchanged.
- Near terrain samples the shared 2,048 px colour map per vertex between 230 and 545 m. Both meshes use the same world coordinates for a mipmapped 256 px single-channel detail texture. Terrain owns both textures and releases them on disposal. An earlier trial used per-pixel regional colour, an extra strata texture and separate detail. The current version removes that additional texture from terrain.
- Building details use the existing village batches and texture atlas. Look for downpipes, roof trim, balcony rails, sill planters, the shadow under eaves, reflections, curtains and timber shutters. Garden rails terminate at gateposts. Gravel paths are limited to doors with a clear, gently sloping approach towards the road. The orchards and hedges use the existing instancing system.
- Mapped footprints and route data remain the geographic anchors. The planting, façade treatments, mineral bands and snow are deterministic interpretations. They have no survey-level correspondence to individual trees, houses or geological formations.

## Frame measurements

Performance mode on Intel Iris Plus Graphics 645 via ANGLE Metal. Both runs use 2880 × 1694 pixels, device pixel ratio 2, 2048 px shadow map and no MSAA. The baseline includes the existing village work. Timings are from a moving demo with a 4.2 s lead-in and about 7.5 s sampled per station. Fixed photographs are taken separately, a little farther up the road. The camera images do not measure throughput.

| Start km | Build | FPS | 1% low | p50 ms | p95 ms | p99 ms | CPU tick p50 ms | GPU world p50 ms | Calls | Triangles |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | base | 49.76 | 35.65 | 20.2 | 24.3 | 25.6 | 3.9 | 14.29 | 238 | 435667 |
| 0 | final | 42.60 | 33.64 | 23.6 | 27.9 | 28.6 | 4.4 | 16.73 | 238 | 443387 |
| 8 | base | 45.71 | 36.23 | 22.1 | 26.7 | 27.4 | 4.3 | 15.29 | 239 | 302102 |
| 8 | final | 42.23 | 34.72 | 23.8 | 27.8 | 28.7 | 4.7 | 16.86 | 239 | 302094 |
| 16.1 | base | 53.61 | 39.62 | 19.0 | 23.6 | 25.0 | 4.3 | 8.86 | 286 | 339383 |
| 16.1 | final | 49.50 | 38.80 | 20.5 | 25.1 | 25.6 | 4.7 | 13.95 | 286 | 339383 |
| 22.1 | base | 48.71 | 37.31 | 20.6 | 25.6 | 26.5 | 4.4 | 10.26 | 319 | 372699 |
| 22.1 | final | 46.17 | 37.66 | 22.1 | 26.1 | 26.4 | 5.0 | 14.92 | 319 | 375941 |

Calls and triangles are medians. CPU tick is elapsed JavaScript time including submission. GPU queries sample every sixth frame and include the world draw. The two timings overlap. One percent low uses the mean duration of the slowest 1% of frames. Short runs are sensitive to background load and GPU clocks. The last baseline station may overlap another capture starting. A separate intermediate run overlapping browser tests was excluded. These measurements do not certify sustained frame pacing, memory stability, other lighting or other GPUs. Neither build sustained 60 FPS here.

Reproduce from the project root using an unused output path.

```sh
QUICK=1 node docs/alpine/measure.mjs /tmp/stelvio-repeat --performance --diagnostic
node docs/alpine/stats.mjs docs/alpine/geology/base /tmp/stelvio-repeat
```

The remaining visual limitations include a soft band on the slope above Prato, rounded peaks inherited from elevation sampling, repetitive window spacing and simplified foliage. Prioritise sustained, alternating GPU profiles before adding geometry or widening the rollout.

## Validation

Type checking, 404 unit tests and two Playwright ride tests passed. The [route sweep](check/sweep.json) sampled 249 positions every 100 m and at the finish. Every sample had a loaded rider tile, submitted geometry and a live WebGL context. This sweep explicitly finishes terrain loading before drawing each sample. It cannot verify continuous streaming or exclude visible popping. All four before/after image pairs loaded at full width in the comparison viewer.

Across the four measured clips, the unweighted average of station FPS fell from 49.45 to 45.13. The village had the largest decrease, with median triangle count up 1.8% and unchanged median draw calls. The comparison does not isolate a single cause. Treat this as a performance regression pending a longer controlled comparison.
