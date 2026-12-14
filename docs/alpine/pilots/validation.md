# Pilot validation

The two mapped environments are enabled as previews with a saved route-level rollback. These results come from production Electron builds and the existing rider camera. Measurements are specific to this machine and these scenes.

## Rendering samples

Performance mode, fixed morning light, Intel Iris Plus Graphics 645 via ANGLE Metal. Both builds use a 2880 × 1694 drawing buffer, pixel ratio 2, no MSAA and a 2048 px shadow map. Each scene has about 4.2 s warm-up and 7.5 s sampled riding. Image captures follow separately at fixed rider positions. Background load varied across the sequential runs, so these results are indicative. They are not alternating controlled trials or a hardware certification.

| Route / station km | Build | FPS | 1% low | p95 ms | Calls | Triangles | CPU tick p50 ms | GPU world p50 ms |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| alpe-dhuez / 0.18 | base | 9.2 | 0.8 | 135.9 | 202 | 666118 | 7.2 | 36.32 |
| alpe-dhuez / 0.18 | final | 40.9 | 23.4 | 30.6 | 223 | 298754 | 4.5 | 15.61 |
| alpe-dhuez / 2.30 | base | 8.6 | 4.9 | 162.1 | 278 | 1662902 | 12.7 | 55.33 |
| alpe-dhuez / 2.30 | final | 34.2 | 24.1 | 36.0 | 293 | 294856 | 5.9 | 18.52 |
| alpe-dhuez / 7.00 | base | 10.8 | 6.1 | 126.7 | 247 | 1898043 | 11.1 | 47.28 |
| alpe-dhuez / 7.00 | final | 29.2 | 20.9 | 42.0 | 272 | 309582 | 6.4 | 22.46 |
| alpe-dhuez / 10.70 | base | 12.1 | 4.7 | 142.4 | 219 | 1033568 | 13.1 | 31.86 |
| alpe-dhuez / 10.70 | final | 33.7 | 21.3 | 37.4 | 248 | 226674 | 5.8 | 18.14 |
| alpe-dhuez / 13.20 | base | 12.4 | 6.6 | 118.4 | 213 | 849306 | 10.4 | 34.68 |
| alpe-dhuez / 13.20 | final | 33.5 | 25.1 | 37.0 | 227 | 283631 | 5.0 | 19.03 |
| flanders / 0.18 | base | 17.9 | 2.0 | 62.8 | 194 | 640776 | 6.5 | 35.32 |
| flanders / 0.18 | final | 46.0 | 29.3 | 30.4 | 206 | 232934 | 3.9 | 13.39 |
| flanders / 1.70 | base | 19.6 | 11.1 | 57.6 | 194 | 704262 | 9.6 | 37.97 |
| flanders / 1.70 | final | 29.3 | 20.7 | 44.6 | 214 | 254864 | 5.0 | 21.19 |
| flanders / 4.30 | base | 17.8 | 14.7 | 63.5 | 182 | 1271799 | 10.7 | 41.89 |
| flanders / 4.30 | final | 32.3 | 23.2 | 37.7 | 195 | 228696 | 5.0 | 19.46 |
| flanders / 7.00 | base | 23.2 | 12.7 | 49.8 | 199 | 681289 | 9.5 | 30.83 |
| flanders / 7.00 | final | 32.3 | 12.6 | 38.3 | 213 | 224267 | 5.1 | 17.15 |
| flanders / 8.50 | base | 17.3 | 10.3 | 67.4 | 216 | 677363 | 14.6 | 42.36 |
| flanders / 8.50 | final | 28.7 | 20.9 | 43.6 | 232 | 290256 | 5.1 | 21.71 |

Calls and triangles are median frame counts. CPU tick includes submission, and overlaps GPU execution. GPU queries sample every sixth frame. One percent low uses the average of the slowest 1% of frame durations. Initial shader, telemetry and OS stalls remain visible in the tails. The mapped scenes reduce submitted geometry substantially, but neither route meets a stable 60 FPS target on this test machine.

## Full-route and continuous coverage

| Route | Fully loaded positions | Missing rider tiles | Context losses | 45 s at 20 m/s · missing tiles 50 m ahead | FPS in synthetic run | Resident tiles |
|---|---:|---:|---:|---:|---:|---|
| alpe-dhuez | 140 | 0 | 0 | 0 | 39.5 | 43–50 |
| flanders | 91 | 0 | 0 | 0 | 39.1 | 39–50 |

The route sweep checks every 100 m and the finish after completing terrain loading. The stress run covers a separate 900 m corridor with normal loading budgets at a synthetic 72 km/h. It does not simulate descending physics, extended sessions, village occlusion or every weather condition. Finite tile counts demonstrate bounded residency during this corridor, and do not establish memory stability over a full training session.

## Functional verification

- Full-route fingerprints match the original stored geometry and smoothed elevation profiles for both routes.
- Alpe retains distance and height at every bend-treatment anchor. Additional interpolation stays within 5 mm of the original rendered height. The 21 numbered bends remain ordered, with two extra resort turns unnumbered.
- Terrain clearance was checked at 1.25 m intervals at the centre and both road edges over both complete routes. No terrain exceeded the asphalt.
- Flanders retains the exact stored surface intervals. They cover cobbles at approximately 1.019–1.838, 3.206–3.572 and 8.410–8.978 km, plus concrete at 3.572–4.431 and 4.488–4.866 km. These positions come from the existing route package.
- Regional cropping and architectural treatments are deterministic. Other unconverted routes retain their previous rendering.

## Final verification (14 Dec 2026, final build)

- TypeScript check passed.
- 411 unit tests passed across 56 files.
- All 4 end-to-end tests passed on the production build: first launch with demo ride and summary, Stelvio landscape with the explicit performance setting (including leaving during preparation), and both pilot worlds with enhanced scenery, rollback and a checkpoint ride.
