# Alpe and Flanders canopy rollout

[Open the matched comparison viewer](index.html).

Alpe d'Huez now enables Stelvio's fir canopy atlas and photographed needle detail.
Its lower-elevation broadleaf trees retain their previous representation, matching
Stelvio's species coverage. Flanders enables
the broadleaf version. Its elevation/species rules select deciduous vegetation,
so loading the fir textures there would add memory without improving the scene.
The upgraded helmet was already shared across all routes and has not been
resized again.

The broadleaf atlas is baked offline from the existing deterministic branch,
foliage-card and procedural leaf-texture model. It is an adaptation of the same
rendering method, rather than a new scanned tree asset. Its outward canopy normals
and softer baked lighting match the nearby representation. Both variants use the
shared camera-facing shader, seeded view selection, a nine-degree angular blend,
GPU wind, light-facing shadow canopies, conservative geometry envelopes and the
existing near/far dissolve. Only an eight-triangle canopy is submitted per distant
tree. Nearby branch and leaf geometry retains its prior triangle count.

The system accounts for the unequal X/Z scales used to vary broadleaf crowns.
Atlas view selection uses the tree's rotation, while the billboard normal is
transformed separately to keep the surface facing the active camera or light.

`naturalConifers` and `naturalBroadleaf` remain regional configuration flags.
The French Alpine style enables fir only; the lowland style enables broadleaf only.
Stelvio retains its fir selection. Other enabled systems, road surfaces, gradients,
terrain, mapped forest boundaries, deterministic placement, regional species mix,
buildings, weather, camera behaviour and cycling physics were not changed.

No route files or geographical payloads were regenerated. This rollout applies
the canopy iteration, rather than Stelvio's route-specific ridge sampling or colour
map resolution. Fir assets are the same CC0 sources credited in
[asset credits](../../../../src/world/assets/CREDITS.md). The broadleaf bake requires
no external downloads. Reproduce it with `node scripts/bake-broadleaf.mjs`.

## Validation and performance

TypeScript checking, 418 unit tests across 59 files and all four production
end-to-end ride tests passed. The Alpe and Flanders ride tests assert that the
expected canopy asset loads and that the unused type does not. They also cover
enhanced-scenery rollback, checkpoint rides and shader/fallback errors. Route
fingerprint and terrain-clearance checks remain part of the unit suite.

Both atlas envelopes were checked against their actual alpha pixels. No pixel
with alpha above 30/255 fell outside the final eight-triangle envelope, including
the shader's UV inset. The larger bands enclose the finer baked contour. They
reduce vertex work while retaining the opaque silhouette. Camera-facing rotation
now uses a direction vector and requires one angle calculation for atlas selection,
instead of three angle calculations plus sine/cosine for rotation.

Final paired trials replayed the same 80 m at 10 m/s twice per configuration in
one app session. Both forests were loaded and drawn before timing. Hardware was
Intel Iris Plus Graphics 645 through ANGLE Metal, a 2880 × 1694 drawing buffer,
pixel ratio 2, no MSAA, 2048 px shadow maps and fixed morning lighting. No
resolution, visibility distance or unrelated quality setting was reduced.

| Route / round | Painted frame mean ms | Upgraded frame mean ms | Painted render GPU p50 ms | Upgraded render GPU p50 ms |
|---|---:|---:|---:|---:|
| Alpe, 2.3 km / 1 | 40.69 | 40.64 | 17.31 | 17.96 |
| Alpe, 2.3 km / 2 | 39.58 | 40.18 | 14.91 | 15.48 |
| Flanders, 8.5 km / 1 | 40.59 | 41.45 | 14.67 | 17.36 |
| Flanders, 8.5 km / 2 | 41.86 | 41.44 | 14.76 | 14.25 |

Mean frame times across the two rounds rose 40.13 → 40.41 ms on Alpe and
41.23 → 41.45 ms on Flanders. The corresponding rates were approximately
24.9 → 24.7 FPS and 24.3 → 24.1 FPS. These short trials do not certify performance
parity. GPU time increased in both Alpe pairs and varied substantially on Flanders.
Neither build sustained 60 FPS. More GPU headroom and longer testing on target
hardware remain necessary. CPU and GPU timings overlap and should not be added.

Full final trial logs are [Alpe](alpe-ab-final.log) and
[Flanders](flanders-ab-final.log). Earlier standalone and paired diagnostic runs
are retained in the other data directories/logs. They used intermediate shaders
and an additional broadleaf extension on Alpe. That extension was excluded from
the final Alpe configuration after it added GPU cost in the lower forest.
The standalone samples include frame percentiles, 1% lows, draw calls, triangle
counts and GPU queries. Final paired logs report frame means and GPU medians;
they do not provide a complete final frame-pacing or memory-stability assessment.

Each new canopy atlas replaces a 512 × 1024 RGBA sprite with a 1024² RGBA atlas.
Estimated mipmapped GPU storage rises from 2.67 to 5.33 MiB per species, excluding
driver overhead. This adds approximately 2.67 MiB on Alpe for one species and
2.67 MiB on Flanders for one. The near atlas size is unchanged. Decoded source
images also consume CPU memory. No high-polygon model is loaded at runtime.

Matched final captures cover Alpe at 2.4 and 7.1 km and Flanders at 0.28 and 8.6 km.
The rider's animation phase and birds may differ between captures. The motion
clip is encoded offline at 30 FPS and does not measure live rendering performance.
All four final image pairs loaded at full resolution in the comparison viewer,
the keyboard slider worked, and the six-second 1440 × 848 motion clip decoded
and played successfully in Chromium.

Broadleaf forms still use procedural assets, and larch rendering is unchanged.
Nearby foliage cards, baked sun
direction, angular double outlines during blending and incomplete matching of
small branches remain limitations. Multi-hour memory stability, all weather
conditions and performance on other hardware remain unverified.
