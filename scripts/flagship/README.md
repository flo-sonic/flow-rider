# Flagship ride checks

Run from the repository root with the app dependencies installed. The runner builds a temporary Vite app, launches Electron with a separate profile for each run and removes that profile on close. It uses no trainer. The fixed replay renders the real world, rider and camera directly. The HUD mode follows the existing preview flow and uses the app's scripted sensors, with live weather and race radio disabled.

Keep other GPU workloads idle. Use a fresh output directory for each candidate. The original source comes from git revision `63b6300` by default. Override with `BASELINE` if needed. The candidate comes from the working tree, including new files. Each capture records the revision and a digest of the copied renderer, main process and package sources. That digest excludes the harness and dependencies.

## Collect evidence

```sh
out=reports/flagship
BUILD=base node scripts/flagship/run.mjs "$out/sweep" sweep
node scripts/flagship/run.mjs "$out/sweep" sweep
node scripts/flagship/run.mjs "$out/pairs" pairs
ROUTE=stelvio STATIONS=8100,22140 SCALES=1.25,2 node scripts/flagship/run.mjs "$out/scales" bench
ROUTE=nurburgring STATIONS=180,19760 SCALES=1.25,2 node scripts/flagship/run.mjs "$out/scales" bench
ROUTE=stelvio STATIONS=180,8100,16140,22140 AUTO=1 node scripts/flagship/run.mjs "$out/hud" hud
ROUTE=nurburgring STATIONS=180,9120,16860,17040,19760 AUTO=1 node scripts/flagship/run.mjs "$out/hud" hud
for build in base candidate; do
  BUILD="$build" STATIONS=16140,16860,17040 node scripts/flagship/run.mjs "$out/hud-check" hud
done
for speed in 3 8 20; do
  ROUTE=stelvio STATIONS=8100,16140 SPEED="$speed" SECONDS_TEST=12 node scripts/flagship/run.mjs "$out/motion-$speed" motion
done
node scripts/flagship/report.mjs "$out"
```

- `shots` saves exact station JPEGs without a timed run. The default queue in `src/world/environment/previews.json` covers the two flagships. Explicit `ROUTE` values also allow the [step 10 presets](#step-10-road-transfer) and Oosterschelde in shots, motion and bench modes. Use `ROUTE` and `STATIONS` to select a subset. Without `ROUTE`, 180 m selects a station on both routes.
- `pairs` alternates three original and three candidate runs at each station. Default replay uses seed 30125, fixed daylight, 85 rpm, a 16 m approach, a stationary 10 s warm-up and 30 s at 8 m/s. The full queue takes roughly 45 minutes on the reference laptop. Set `BUILD=base` for individual baseline checks. Set `WARM`, `SPEED` and `SECONDS_TEST` only for exploratory runs.
- `bench` runs one build at fixed resolution. The 1× result comes from the paired runs. The 1.25× buffer rounds down to 1800 × 1058 and the 2× buffer is 2880 × 1694. These use the fixed-size renderer so scaling never changes during the timed run.
- `hud` measures live rendering from the app's preview shortcut. Use `AUTO=1` for the actual resolution policy or `SCALES=1` for a controlled run. Check actual start and end metres and pixel dimensions in the JSON. Scripted sensor speed and start distance differ from the fixed replay. HUD load duration includes UI navigation. Compare it only to other HUD runs.
- `motion` records WebM clips through each requested station and compares boulder transforms after a backwards seek. Inspect transitions in these clips. Encoding adds work so these clips do not provide frame-rate evidence.
- `sweep` submits a frame every 4 m by default, then the finish and restart. Missing tiles are logged at the rider's position. Use the records for coverage, draw counts and resource checks. Frame intervals from this mode are unsuitable for qualification.
- `report.mjs` validates the six cameras, seeds, dimensions and timed distances per station and embeds the JPEG comparisons in `index.html`. It also writes `summary.json` with run paths, review triggers and stalls above 100 ms. Full raw timing rows stay in their individual files. Counters separate shadow-map triangles from other draws. GPU samples are asynchronous and sparse. A missing GPU value means no usable timing sample. Disjoint queries are discarded.

The owner waived the rollout gate for steps 10–15. Flagship qualification still requires every check in [the plan](../../docs/world-quality-plan.md) on one candidate. A good isolated run does not qualify the live ride.

## Investigate a slow section

```sh
ROUTE=stelvio STATIONS=22140 node scripts/flagship/run.mjs "$out/lifecycle" lifecycle
for layer in control road grass treeShadows; do
  off="$layer"
  if [ "$layer" = control ]; then off=''; fi
  BREAKDOWN=1 OFF="$off" ROUTE=nurburgring STATIONS=17040 node scripts/flagship/run.mjs "$out/diagnose-$layer" bench
done
BREAKDOWN=1 ROUTE=nurburgring STATIONS=17040 SCALES=0.8 node scripts/flagship/run.mjs "$out/diagnose-reduced" bench
```

The lifecycle check uses the high pass for the drone and switches to an unconfigured segment in the same scene. It checks mesh cleanup, the original pixel ratio on a live route and unchanged export dimensions. The breakdown records CPU wall time in terrain, forest, ground detail and rendering. The grass diagnostic skips the entire ground-detail batch. The tree shadow diagnostic disables casting on the forest group. The road diagnostic restores the original asphalt and its markings. There are no new landmarks or scattered rocks enabled on this circuit. Only diagnostic runs can request 0.8×. They cannot qualify.

## Repeat the 5A and 5B comparison

The step 5 starting point includes uncommitted changes. A Git revision alone cannot select that build. Save `src`, `electron`, `index.html` and `package.json` together before tuning. Set `BASELINE_DIR` to that snapshot for the `base` run. This takes precedence over `BASELINE`. The old screenshots below come from the first candidate in the step 5 paired replay. Their source digest must match the new baseline HUD records.

Run the following from the repository root. Keep the workstation idle and the full ride window visible during timed tests. Use the same dependencies throughout.

```sh
out=reports/flagship-5ab-new
stress=16140,16860,17040
mkdir -p "$out"
for m in 180 8100 16140 22140; do
  for ext in jpg json; do
    file=candidate-stelvio-$m-1-1.$ext
    cp "reports/flagship/pairs/$file" "$out/before-$file"
  done
done
BASELINE_DIR=/path/to/step-5 BUILD=base BREAKDOWN=1 STATIONS="$stress,22140" node scripts/flagship/run.mjs "$out/before" hud
# Run this line on the performance-only source tree, before the Stelvio art changes.
BREAKDOWN=1 STATIONS="$stress" node scripts/flagship/run.mjs "$out/phase-a" hud
# Run all remaining lines on the same combined build.
BREAKDOWN=1 node scripts/flagship/run.mjs "$out/final" hud
BREAKDOWN=1 STATIONS="$stress,22140" node scripts/flagship/run.mjs "$out/repeat" hud
ROUTE=stelvio node scripts/flagship/run.mjs "$out/visual" shots
ROUTE=stelvio STATIONS=22140 node scripts/flagship/run.mjs "$out/lifecycle" lifecycle
node scripts/flagship/run.mjs "$out/sweep" sweep
for speed in 3 8 20; do
  folder=motion-$speed
  if [ "$speed" = 20 ]; then folder=motion; fi
  ROUTE=stelvio STATIONS=8100,16140,22140 SPEED="$speed" SECONDS_TEST=12 node scripts/flagship/run.mjs "$out/$folder" motion
done
node scripts/flagship/refinement.mjs "$out"
```

To rebuild the existing review from the archived measurements, run `node scripts/flagship/refinement.mjs` with no arguments. The HTML embeds all four image pairs. The JSON includes the actual distance ranges, timing and draw counts, long frame gaps, source digests, sweep results and motion clip keys. The live samples use fixed 1× resolution and the real HUD. The stress table compares all four runs individually. The nine-station table uses the worst value of each metric across combined runs. A gap above 100 ms is listed separately for investigation. The high-pass drone sample measures terrain height along the camera path, so check individual nearby meshes visually as well.

Use these diagnostics for the three recordings with gaps above 100 ms. `CENTERED=1` starts the timed bench replay half a clip before the station. This yields 7,980–8,220 m with a stationary warm-up and no video encoder. The treeline replays likewise cover the exact clip distances. These fixed replays do not contribute to the live HUD table. Rebuild the review after collecting them.

```sh
ROUTE=stelvio STATIONS=8100 SPEED=20 SECONDS_TEST=12 CENTERED=1 BREAKDOWN=1 node scripts/flagship/run.mjs "$out/forest-control" bench
for speed in 3 8; do
  ROUTE=stelvio STATIONS=16140 SPEED="$speed" SECONDS_TEST=12 CENTERED=1 BREAKDOWN=1 node scripts/flagship/run.mjs "$out/treeline-control-$speed" bench
done
node scripts/flagship/refinement.mjs "$out"
```

## Continuous Stelvio review

Keep the film separate from the timed HUD session. The film captures the entire route every 2 m, including the last fractional interval. The fixed chase camera advances at 20 m/s in 100 ms simulation steps. The encoder receives 960 × 564 frames from the 1440 × 847 renderer and plays them at 15 fps. To seek to a distance in metres divide by 30. The JPEG beside each 40 m marker is from the same uninterrupted run. Keep the WebM beside the HTML in its original subfolder.

```sh
out=reports/stelvio-review
ROUTE=stelvio FFMPEG=/path/to/ffmpeg node scripts/flagship/run.mjs "$out/visual" traverse
ROUTE=stelvio node scripts/flagship/run.mjs "$out/endurance" endurance
node scripts/flagship/review.mjs "$out"
```

### Stelvio step 5C

Put each candidate under `reports/stelvio-5c/<source digest>` and retain the original review. Run captures and other Electron workloads separately from live timing. Set `LAPS=2` for two full timed laps and the next 810 m. Keep the canvas visible on AC power and allow about 63 minutes. The run records weather transitions, rider and forward coverage, finish celebrations, lap boundaries and renderer resource counts after disposal. Set `TRACE_RESTART=1` on a short diagnostic only to attribute slow individual submissions on the crossing frame.

```sh
ROUTE=stelvio LAPS=2 node scripts/flagship/run.mjs "$out/endurance" endurance
ROUTE=stelvio FFMPEG=/path/to/ffmpeg node scripts/flagship/run.mjs "$out/visual" traverse
ROUTE=stelvio VIEWS=180,1120,6360,8100,8160,8200,8280,10520,10600,12960,13240,16040,16140,16760,18640,20760,21240,22080,22140,24680,24717 node scripts/flagship/run.mjs "$out/views" shots
ROUTE=stelvio STATIONS=22140 node scripts/flagship/run.mjs "$out/lifecycle" lifecycle
```

The explicit views save rider and drone images at the same metres. Set `BUILD=base` and `BASELINE_DIR` to the saved step 5C working-tree snapshot for matched views, previews or weather replays.

The film needs an FFmpeg build with MJPEG input and VP8 output. The ffmpeg-mac in Playwright's `ffmpeg-1011` cache works on the reference laptop. The `ffmpeg-1013` build has no VP8 encoder. Keep the app visible on AC power and other GPU workloads idle for the endurance session. Allow about 32 minutes after loading. The timing harness instruments a disposable Vite build. It starts the app's scripted demo and fixes forward speed to 13.5 m/s to exercise every kilometre. A synthetic ghost trace stays 5 m ahead. The normal weather pipeline receives 65% cloud cover, 4 m/s wind from 210°, and precipitation of 1.5 mm/h under a fixed summer sun. Rain changes to snow at 19 km and back to rain after the summit. The app handles route progression, snapshots, screenshots and crossing the lap boundary. Its profile lives in a temporary directory. No real trainer, weather lookup, user ride or upload is required.

The runner persists frame data in 30 s chunks from engine start. The review discards the first 10 s for timing, uses consecutive 30 s windows and separately evaluates the last 30 s to cover any partial tail. The repeat compares 150–800 m in Prato on each lap. Inspect every long gap and check for hidden windows, unavailable terrain, context loss and absent weather or partner. Use the same source digest for both runs. A short trial with `SMOKE_SECONDS=8` tests the fixture in a different directory and cannot qualify. The report generator also requires distance-indexed review notes in `observations.json` for the measured source. Each view is a triple of marker distance, title and observation. Retain the old review and regenerate the notes after a renderer change.

These tests cover the Stelvio development pass. Complete joint acceptance still requires all evidence in item 09 of the plan.

In the original 22 December traverse JSON, the top-level bench defaults for speed, period, step and warm-up were unused. Use the nested video fields and the fixed 100 ms tick in `traverse.mjs`. Later runs mirror the effective values at the top level.

For the recorded 22 December development check, the lower problem sections, rain-to-snow transition, high pass and lap boundary were repeated on the same renderer. These commands start a new isolated profile and exercise the real HUD, weather and partner at the same speed. The report compares the same distances within the runs. It keeps all misses in the original ride.

```sh
ROUTE=stelvio SMOKE_SECONDS=71 REPLAY_M=3645 node scripts/flagship/run.mjs "$out/replay-3645" endurance
ROUTE=stelvio SMOKE_SECONDS=161 REPLAY_M=7290 node scripts/flagship/run.mjs "$out/replay-7290" endurance
ROUTE=stelvio SMOKE_SECONDS=42 REPLAY_M=18630 node scripts/flagship/run.mjs "$out/replay-18630" endurance
ROUTE=stelvio SMOKE_SECONDS=71 REPLAY_M=20250 node scripts/flagship/run.mjs "$out/replay-20250" endurance
ROUTE=stelvio SMOKE_SECONDS=42 REPLAY_M=24400 node scripts/flagship/run.mjs "$out/replay-24400" endurance
node scripts/flagship/review.mjs "$out"
```

## Circuit and lighting review (steps 06–08)

Collect the daylight pairs with the same dependencies, then capture the seven lighting states at each station. Use separate directories for a new revision. The baseline below is the merged 5C commit. All images and logs stay outside the app.

```sh
out=reports/circuit-light
BASELINE=edb8d82 BUILD=base node scripts/flagship/run.mjs "$out/base" shots
node scripts/flagship/run.mjs "$out/review/after" shots
ROUTE=nurburgring WEATHER=1 VIEWS=180,9120,16860,17040,19760 node scripts/flagship/run.mjs "$out/review/weather" shots
ROUTE=stelvio WEATHER=1 VIEWS=180,8100,16140,22140 node scripts/flagship/run.mjs "$out/review/weather" shots
ROUTE=nurburgring VIEWS=0,180,2600,2840,2860,3100,3800,4040,4530,4770,4790,5030,9120,16860,17040,19510,19760,19860,20010,20260,20400,20650,25850,26099 node scripts/flagship/run.mjs "$out/review/views" shots
for speed in 3 8 20; do
  duration=12
  if [ "$speed" = 20 ]; then duration=25; fi
  ROUTE=nurburgring STATIONS=19760 SPEED="$speed" SECONDS_TEST="$duration" node scripts/flagship/run.mjs "$out/review/motion-$speed" motion
done
node scripts/flagship/run.mjs "$out/review/sweep" sweep
```

The weather fixture holds the rider at each station, advances the actual lighting interpolation in 100 ms increments and draws selected frames. It records cover, light inputs, precipitation, lamp level and program counts. It checks the cloud texture identity and sky material version at every increment. Check the image files for road readability, ridge separation and visibility of the rider and signs. Stationary comparisons and encoded clips cannot qualify frame pacing.

For the continuous film, the same `traverse` command now accepts `ROUTE=nurburgring`. Use a separate output directory per route. The endpoint and restart checks run for both.

## Joint qualification (step 09)

Run every command on the same source digest, one Electron workload at a time. Close the development app and other GPU workloads first, and note the power state. Store the results under the first 12 characters of the `sourceHash` that every record carries.

```sh
out=reports/qualification/<digest>
SCALES=1 node scripts/flagship/run.mjs "$out/hud" hud
for route in stelvio nurburgring; do
  ROUTE=$route LAPS=1 node scripts/flagship/run.mjs "$out/$route/endurance" endurance
  ROUTE=$route FFMPEG=/path/to/ffmpeg node scripts/flagship/run.mjs "$out/$route/visual" traverse
  node scripts/flagship/review.mjs "$out/$route"
done
for speed in 3 8 20; do
  SPEED=$speed SECONDS_TEST=12 node scripts/flagship/run.mjs "$out/motion-$speed" motion
done
BUILD=base BASELINE=63b6300 SPEED=8 SECONDS_TEST=12 node scripts/flagship/run.mjs "$out/approach-base" motion
ROUTE=stelvio WEATHER=1 FFMPEG=/path/to/ffmpeg VIEWS=180,8100,16140,22140 node scripts/flagship/run.mjs "$out/weather" shots
ROUTE=nurburgring WEATHER=1 FFMPEG=/path/to/ffmpeg VIEWS=180,9120,16860,17040,19760 node scripts/flagship/run.mjs "$out/weather" shots
BASELINE=63b6300 node scripts/flagship/run.mjs "$out/pairs" pairs
node scripts/flagship/run.mjs "$out/sweep" sweep
ROUTE=stelvio STATIONS=22140 node scripts/flagship/run.mjs "$out/lifecycle" lifecycle
node scripts/flagship/report.mjs "$out"
```

The lifecycle check needs the Stelvio road markings and furniture, so it runs on Stelvio only. The endurance fixture runs on either route. Stelvio changes rain to snow at 19 km. The Nürburgring keeps rain and adds fog from 13 km. `review.mjs` builds the timing page for either route. It reads the endurance record and the film from the route folder. With `FFMPEG` set, `WEATHER=1` also encodes each station's seven transitions as a labelled WebM at 10 fps, three times faster than real time.

MediaRecorder skips frames under load. Approach clips can show gaps of several hundred milliseconds that the in-page frame record does not show. Use the JSON record for tile gaps and stalls, and use the clip only to judge what is visible. Check each clip's duration before review, and record any truncated clip again.

## Step 10 road transfer

Use the same fixed-size renderer on a single transfer route. The standard qualification queue remains limited to the two flagships. The extra Mosel views cover the width change at 1,072 m and both paved stretches before the final asphalt preview. Flanders adds the approach to the concrete lane.

```sh
out=reports/road-transfer/review
ROUTE=mosel VIEWS=180,1072,8200,23000,26200,31000,31100 node scripts/flagship/run.mjs "$out/views" shots
ROUTE=flanders VIEWS=180,1700,3535,4300,7000,8500 node scripts/flagship/run.mjs "$out/views" shots
ROUTE=paris-roubaix VIEWS=180,2000,8900,15300,15900 node scripts/flagship/run.mjs "$out/views" shots
ROUTE=mosel STATIONS=31100 SPEED=20 SECONDS_TEST=8 node scripts/flagship/run.mjs "$out/live" motion
ROUTE=flanders STATIONS=1700 SPEED=3 SECONDS_TEST=6 node scripts/flagship/run.mjs "$out/live" motion
ROUTE=paris-roubaix STATIONS=8900 SPEED=8 SECONDS_TEST=6 node scripts/flagship/run.mjs "$out/live" motion
ROUTE=mosel STATIONS=31100 SPEED=20 CENTERED=1 SECONDS_TEST=8 BREAKDOWN=1 node scripts/flagship/run.mjs "$out/unrecorded" bench
```

For short clips with skipped frames, repeat the motion commands with `FIXED_MOTION=1` and a fresh output directory. Set `FFMPEG` to the encoder path if it isn't on PATH. This captures every 30 Hz simulation tick and encodes the frames offline. The JSON uses `fixedMotion` in place of live measurements. Use the original run to investigate stalls. Check relief and distant joints on the fixed recording.

## Steps 11 and 12

The two sun settings use 14° elevation and the local rider heading. Use separate directories for the two sets. The fixed replay renders every tick at 30 Hz, including a final sample clamped to the exact route endpoint. Set `FFMPEG` if the encoder is outside PATH.

```sh
out=reports/venues/final
for sun in ahead behind; do
  ROUTE=oosterschelde SUN=$sun VIEWS=3800,3995,4200,5800,8000,11000,11800 node scripts/flagship/run.mjs "$out/$sun" shots
done
ROUTE=mosel VIEWS=23000 node scripts/flagship/run.mjs "$out/mosel" shots
ROUTE=paris-roubaix VIEWS=15290,15300,15650,15670,15695,15720,15770,15820,15880,15900,15975,15994 node scripts/flagship/run.mjs "$out/track" shots
ROUTE=paris-roubaix FIXED_MOTION=1 FINISH_FROM_M=15280 SPEED=20 node scripts/flagship/run.mjs "$out/finish" motion
```

The preview tests in `e2e/pilots.spec.ts` exercise the app’s actual lap crossing and summary. The offline replay checks terrain coverage and context loss and does not measure live frame pacing.

## Steps 13 and 14

`shots` accepts any preset with explicit `VIEWS` and loads its scenery manifest. Render each set from the working tree and again with `BUILD=base BASELINE_DIR=<copy of the sources before the change>`, then compare the two directories.

```sh
out=reports/cultivated/cand
for spec in chianti:180,5650,6000,12000,15150,18500 mosel:4500,8200,11700,23000,31100 flanders:4300,7000 \
    richmond-park:4500,6500 mont-ventoux:15000,19500 tourmalet:7500,17500 sa-calobra:2500,6000 \
    alpe-dhuez:2300,7000 zoncolan:6000,9000 paris-roubaix:15200 stelvio:180; do
  ROUTE=${spec%%:*} VIEWS=${spec#*:} node scripts/flagship/run.mjs "$out/${spec%%:*}" shots
done
for build in base candidate; do
  BUILD=$build BASELINE_DIR="$baseline" ROUTE=mosel STATIONS=31100 SCALES=1 node scripts/flagship/run.mjs reports/cultivated/cochem bench
  BUILD=$build BASELINE_DIR="$baseline" ROUTE=mosel STATIONS=8200 SCALES=1 node scripts/flagship/run.mjs reports/cultivated/vines bench
done
```

Mosel 4.5 and 11.7 km and Chianti 5.65 and 15.15 km are where vineyards and orchards reach the road. The Cochem bench reports draw calls in the densest family settlement, the 8.2 km bench those of the near vines. `STATIONS` selects preview stations only. Any other distance runs nothing.
