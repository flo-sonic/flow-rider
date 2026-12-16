# Regional rollout: Alpe, Flemish Ardennes and Richmond Park

2026-12-16. Builds on the Stelvio acceptance assets and focused hardening pass.
Open [the fixed-camera comparison](index.html) to review captured views.

## Regional choices

| Route | Applied appearance | Geographic treatment |
| --- | --- | --- |
| Alpe d’Huez | Detailed near fir (36 m / 12 m dissolve), baked broadleaf views, scanned rock, packed ground/colour, 0.028 m material relief, 0.82 shoulder blend | Existing mapped elevations, ridge package, forest/settlement footprints and Alpine climate retained |
| Flemish Ardennes | Existing baked broadleaf views plus packed ground/colour, 0.018 m material relief, softer 0.45 verge blend | Existing farmland parcel colours, cobbles/concrete, narrow road intervals and low horizon retained |
| Richmond Park | Baked broadleaf views, packed ground/colour, 0.018 m material relief and 0.45 verge blend; mapped terrain, vegetation, building detail, roads and atmosphere | New offline package generated from the existing OSM route, Terrarium elevation and ESA WorldCover 2021 v200 |

Lowlands/English styles keep scattered rocks disabled and load neither Alpine fir
models nor rock scans. Broadleaf trees still use the existing near branch/leaf
geometry and baked distant crown; this is not a new fully modelled broadleaf asset.
The shared complementary foliage dissolves and optional-asset failure handling
apply to every mapped world. No new runtime framework or rendering effect was added.
Other preset routes remain disabled for mapped rendering. Imported routes keep
their existing fallback. The rider implementation is shared and was not changed
by this rollout.

Richmond’s package uses the N51W003 WorldCover source. Grid: 320 × 350 at 24 m;
regional image: 2048². The signed-height payload, monotonic ridge axes, image
size and full route fingerprint passed staging validation before installation.
`richmond-manifest.json` records its generator-input and output checksums.
All original source route files remain byte-identical, including gradients,
elevation profiles, surfaces and lap closure.

## Testing and use

Richmond is enabled with the same Enhanced scenery (preview) rollback checkbox as
Alpe/Flanders. A previously saved rollback preference is respected. Start a fresh
ride after reloading the application to construct the updated landscape.
Richmond demo checkpoints are at 0.18, 2.00, 4.50, 6.50 and 10.82 km.

TypeScript passes. The full unit suite passes 428 tests across 60 files, including
regional selection, immutable route fingerprints and Richmond package/lap checks.
App tests verify checkpoint entry, persistent scenery rollback, required asset
loads and absence of geographic fallback or shader errors.

Before/after images use the same offline camera replay and fixed daylight, at
native 2880 × 1694 / DPR 2, AA off and 2048 shadows. The before assets for Alpe
and Flanders reproduce their earlier mapped profiles in a disposable build.
Richmond before uses its former procedural world. Thus Richmond’s comparison
includes activating geographical rendering, not only surface changes.
`--asset-baseline` affects audit builds only; production settings are untouched.

The 60 FPS target and long-session stability remain hardware-specific validation
gates. Test captures are not a claim that the original visual concept is fully
achieved. Alpha foliage, generic architecture and source-data resolution retain
the limitations documented in the previous acceptance report.

## Measured validation

- All five Electron app smoke tests passed, including asset-request checks for
  each region, Richmond checkpoint entry and rollback, and retained Stelvio mode.
- Fresh Alpe/Richmond foliage checks: 10,224 samples, four quality/camera cases,
  zero failed handovers. Alpe's detailed fir minimum was 88.46% of its distant
  crown coverage (85% floor). The same leaf shader/geometry used by Flanders was
  covered by the preceding hardening matrix and is unchanged by its ground update.
- Richmond full-lap offline sweep: 110 stations, no missing current tile,
  no lost context and nonzero rendered geometry at every station.
- Richmond finish/start stress: 15 seconds at 72 km/h from 10.82 km,
  714 submitted frames, distance wrapped as in the riding engine, and zero
  missing-terrain frames 50 m ahead. This is a render-only stress test; it is
  not a trainer-response or long-session test.

The short native-resolution timing samples below used the same route starts,
fixed daylight and quality settings, collected sequentially on the Iris 645.
Each sample lasts about 7.5 seconds after warmup. They use the actual demo's
movement; they are not alternating fixed-speed matched replays. Background
load was not controlled. Treat differences as observations requiring longer,
controlled confirmation, not proof of parity, regression size or a speedup.

| Route / position | FPS before → after | 1% low before → after | Frame p95 ms before → after | GPU mean ms before → after |
| --- | ---: | ---: | ---: | ---: |
| Alpe / 7.0 km | 45.44 → 43.60 | 33.98 → 33.61 | 27.80 → 27.70 | 15.04 → 16.02 |
| Flemish Ardennes / 7.0 km | 51.81 → 49.89 | 36.73 → 36.60 | 25.90 → 26.50 | 11.84 → 12.60 |
| Richmond / 4.5 km | 36.05 → 45.54 | 31.78 → 34.60 | 30.40 → 28.10 | 22.34 → 14.81 |

Native buffer, DPR, AA, shadow resolution and fixed-lighting state match within
each comparison. No adaptive resolution or visibility reduction was applied.
Alpe's detailed near trees increased mean triangle count from about 462k to
518k; Flanders remained about 301k. Richmond's mapped vegetation/LOD architecture
submitted about 392k triangles versus 769k for its former procedural world in
this sample. Richmond's comparison includes activating the existing mapped-environment path.

**60 FPS is not achieved in these samples.** Alpe and Flanders showed small FPS
reductions in this run; a performance-neutral rollout is not established.
The preview rollback remains available. Use the existing longer matched soak
and 5% regression budgets on quiet target hardware before production acceptance.
All raw frames, GPU timings, draw calls, triangle counts and memory snapshots
are retained alongside `performance-summary.json`. Five-minute checks from
Stelvio do not establish extended-session stability on these three worlds.
