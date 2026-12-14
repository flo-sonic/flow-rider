# Alpe d’Huez and Flanders pilot worlds

The next two geographical environments reuse the mapped renderer introduced on Stelvio. Both are enabled as previews. Choose a route on Home, leave **Enhanced scenery (preview)** checked and start a ride or choose a checkpoint. Uncheck it to restore that route's previous rendering. This preference also applies to flyover exports. Other unconverted routes retain their current scenery.

## Checkpoints and comparisons

- [Alpe d’Huez comparison](alpe-dhuez/compare.html)
- [Flanders comparison](flanders/compare.html)
- [Review against the visual target (step 8)](review/README.md)
- [Shared fixes after the review](fixes/README.md)

The comparison pages use the same route stations, camera settings and fixed morning sun direction. Bend smoothing can slightly shift the camera in world coordinates on Alpe. They include before/after rider captures and short timing samples. They display the recorded resolution, shadow settings and GPU, and flag mismatched settings. Raw JSON measurements remain next to the images. Final timings, coverage and test results are in [validation.md](validation.md).

## Geographical foundation

Both packages use the original route points, existing OSM building footprints, Terrarium elevation samples and WorldCover land classification. Alpe's surrounding relief crosses two WorldCover source tiles. The original source route files, elevation samples and cobble/concrete intervals were retained.

Alpe uses a French Alpine building palette with plaster, stone bases and slate roofs. Its stored road line is corrected only for rendering tight bends, using the existing distance-preserving treatment. Twenty-one bends carry descending official numbers. Further detected resort turns remain unnumbered. Snow and forest limits follow the regional profile. Existing detailed tree, rock, building and garden components are reused.

Flanders uses a lowland profile, broadleaf trees, steep brick roofs and a new running-bond brick layer in the existing building texture array. Most timber shutters and chalet balconies are removed from its brick houses. Added cropland coverage follows WorldCover classification. It shares the same terrain package format with optional additional land-cover channels. Lowland face detail is subdued and random Alpine boulders are disabled. The original three cobble intervals and two concrete intervals remain intact.

Mapped hedge extraction was attempted but the external Overpass service was unavailable to this environment. No mapped hedge geometry was added. Garden hedges and fences are deterministic additions around mapped houses. Cropland classification cannot supply individual field ownership boundaries, crop species or row orientation. These remain gaps in geographical detail.

## Reusable tools

Run from the repository root with an unused output directory.

```sh
QUICK=1 node docs/alpine/measure.mjs /tmp/alpe-baseline --route alpe-dhuez --world legacy --diagnostic --performance
QUICK=1 node docs/alpine/measure.mjs /tmp/alpe-updated --route alpe-dhuez --world candidate --diagnostic --performance
node docs/alpine/compare.mjs /tmp/alpe-baseline /tmp/alpe-updated /tmp/alpe-review.html --route alpe-dhuez
node docs/alpine/shots.mjs /tmp/flanders-views --route flanders --world current --stations 1700,3400,8500
node docs/alpine/measure.mjs /tmp/flanders-streaming --route flanders --world current --diagnostic --performance --sweep --stress
node docs/alpine/stats.mjs /tmp/alpe-baseline /tmp/alpe-updated
```

Route selection and mode also work in `ab.mjs`. `--world legacy` and `--world candidate` affect only the temporary audit build. The tool matches anti-aliasing and shadow settings in Performance mode even when the legacy route lacks a landscape. `current` follows the application's release configuration. `--stations` sets metre positions. Default checkpoints come from the same registry used by Home. Other presets get fractional checkpoints until a curated set exists.

The terrain sweep loads each position fully and checks coverage every 100 m. It does not measure continuous loading. The separate 45 s stress run drives rendering at 20 m/s without changing the engine, power or cycling physics. It records frame times and missing terrain tiles 50 m ahead. A short run cannot certify long-session memory stability or all camera and weather conditions.

## Visual references and remaining work

[Alpe d’Huez tourism](https://www.alpedhuez.com/en/activities/summer-activities/bike/the-21-bends/) describes the numbered climb. [Oisans tourism](https://en.oisans.com/incontournables/la-montee-de-lalpe-dhuez/) provides geographical context for La Garde and Huez. The [Tour of Flanders organiser's map](https://www.rondevanvlaanderen.be/en/files/26614e74-0beb-11f0-9a9e-0050569301fd/1743176503) identifies the landmark climbs. [Routen's Koppenberg walk](https://www.routen.be/en/along-inclines-tour-flanders-hiking-route) supplies further landscape reference. These references guide composition and validation. Their photography is not bundled as a game asset.

Remaining gaps include mapped side streets and farm access, region-specific landmark models, field hedges, narrow-road cross sections, large terrain cuttings and additional building shapes. These previews retain some procedural repetition. Neither is a survey-level digital twin. The recent Stelvio performance regression remains a separate unresolved issue.

The exit-path tests also exposed a shader-preparation cleanup race. World preparation now checks disposal between stages, and GPU resources are released after a pending compilation finishes. This avoids invalidating materials while Three.js polls them.
