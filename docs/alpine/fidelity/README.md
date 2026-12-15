# Stelvio fidelity pass

This pass uses the existing geographical generation pipeline and freezes the stored route, cycling inputs and camera behaviour. The visual reference is the original [concept](../concept.jpg). The concept remains an artistic target. The captures and motion clip come from the production renderer.

[Open the comparison viewer](index.html).

**Rider appearance**

The existing IK, cadence, seated and standing animation, hand movements, drinking and cornering remain in place. The body now has smooth UV seams, subtle cloth folds, raised rear pockets and stitching, knit surface response, differentiated skin and fabric roughness, darker bib shorts, a compact vented helmet, a shaped face and ears, and shoes with sole and closure detail. Rigid geometry is combined by material, preserving animated wheels, crank, pedals, shoes and bottle. Renderable rider parts fell from 76 to 38. A static low-resolution sky/ground probe supplies soft PBR material lighting. Its intensity follows live lighting, and the same setup is used for flyovers. This probe approximates the environment and does not capture nearby objects.

**Landscape and generation**

Stelvio's ridge sampling changed from 90 m to 60 m. The existing elevation source supplies the samples, with crest offsets kept inside their cells. The geographic route and near-terrain source grid are unchanged. The colour bake changed from 2048² to 3072². The ridge mesh still shares vertex buffers and is culled in blocks. Blocks cover roughly the former physical area, which limits the extra draw submissions from denser sampling. No runtime LOD switch was added.

Two checksummed [Poly Haven CC0 scans](../../../src/world/assets/CREDITS.md) supply turf and stone brightness variation in a packed 512² texture. The route's palette and land cover supply colour. Side projection on cuts is retained. The renderer derives small surface-normal changes from filtered albedo derivatives using the existing lookup. Terrain still uses Lambert shading. Measured normal and roughness maps would require further shader and performance work.

The small roadside flowers now have petal heads, stems and leaves, with colour tint restricted to petals. They retain the existing instancing, wind and streaming systems. This is a shared component. The high-resolution ridge and colour settings are enabled only on Stelvio. The rider and flower improvements are shared by all routes. Scanned surface settings are regional and currently apply to the enabled Stelvio environment.

**Performance samples**

Intel Iris Plus Graphics 645 through ANGLE Metal, 2880 × 1694 drawing buffer, pixel ratio 2, no MSAA, 2048 px shadow map and fixed morning light. Each station has about 4.2 s settling and 7.5 s sampled riding, followed by separate fixed-station captures. These are sequential short samples. Background load and GPU clocks vary, so small changes require longer alternating trials before attributing a cause.

| Station km | Build | FPS | 1% low | p95 ms | CPU tick p50 ms | GPU world p50 ms | Calls | Triangles |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 0.18 | Before | 44.73 | 7.63 | 27.0 | 3.2 | 14.97 | 151 | 465076 |
| 0.18 | Current | 44.72 | 34.45 | 26.5 | 4.0 | 16.00 | 148 | 620510 |
| 8.10 | Before | 39.29 | 27.96 | 29.5 | 4.0 | 18.59 | 165 | 333788 |
| 8.10 | Current | 40.95 | 34.90 | 28.3 | 4.4 | 18.36 | 164 | 453048 |
| 16.20 | Before | 46.28 | 33.56 | 26.9 | 4.0 | 15.24 | 215 | 364143 |
| 16.20 | Current | 47.03 | 38.31 | 25.3 | 4.4 | 15.16 | 214 | 504955 |
| 22.20 | Before | 43.25 | 35.06 | 27.0 | 4.3 | 16.52 | 248 | 380299 |
| 22.20 | Current | 43.35 | 35.49 | 27.1 | 4.7 | 16.55 | 250 | 545135 |

The unweighted station average was 43.39 → 44.01 FPS (+1.4%). Neither build sustained 60 FPS. Raw before and current JSON records are included. Intermediate runs, including one overlapping visual capture work, are excluded from this table. One percent low uses the mean duration of the slowest 1% of frames. GPU and CPU timings overlap and should not be added.

The regional colour map occupies about 48 MiB with RGBA8 mipmaps, up from about 21.3 MiB. This is a GPU format estimate, excluding driver overhead. The packed detail map adds about 1.33 MiB, and the rider's small knit and light-probe textures add a small further allocation. The larger image is decoded at ride loading. Only the active landscape is loaded. Extended-session memory and hardware diversity remain unverified.

**Coverage and limitations**

The full-route sweep checked 249 positions. Missing rider tiles were 0 and context losses were 0. The separate 45 s synthetic run at 20 m/s recorded 0 missing terrain tiles 50 m ahead. The sweep completes terrain loading at each sample. The speed run uses normal loading budgets, without altering cycling physics. Neither test represents a prolonged trainer session.

The result remains visibly stylised. Close trees still use textured foliage cards, mountains inherit the limitations of their source DEM, cliff cuts can look regular, and the rider's anatomy remains a procedural approximation. Region-specific hero assets and additional vegetation forms remain the largest artistic gaps. The baked scan detail is illustrative material, rather than imagery surveyed at Stelvio. The original source route, elevations, distance and surface intervals were not edited.

The viewer includes matched route stations at 0.18, 8.10, 16.20 and 22.20 km, plus a controlled rider pose. The motion clip is encoded offline at 30 FPS to show animation and scenery. Its playback rate does not measure live rendering performance.

**Final checks**

TypeScript checking, 416 unit tests across 58 files, four production end-to-end ride tests and three offline source-generation tests passed. The terrain-shader gate was then checked with the three landscape end-to-end tests, which also passed. The near-terrain payload and full route hash match the prior package exactly. Rebuilding the packed surface texture reproduced identical bytes. All five before/after image pairs loaded at full size in the comparison viewer, and its keyboard slider worked. The six-second H.264 clip was decoded and inspected in the browser.
