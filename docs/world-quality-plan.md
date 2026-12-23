# Switchback world quality implementation plan

**Decision · Owner override for steps 10–15, 23 December 2026.** The owner extended the step 10 waiver of the joint flagship gate to all subsequent steps in this plan. Steps 10–14 are enabled on their target routes. Step 15 remains scheduled. The step 09 results and issues Q1–Q5 stand.

**Steps 06–08 · Implemented on the two flagships.** Step 5C merged in PR #94 and the owner confirmed completion. The previous report still lacks the final AC two-lap record for `1acb6a041dc9`. Preserve the historical result below.

**Step 09 failed · 5 of 12 checks passed.** The first [step 09 qualification](#step-09-qualification--22-december-2026) on source digest `d21e9cd94965` failed. See the [joint acceptance table](#4-joint-acceptance-gate). [Fixes for Q1, Q3 and Q4](#q1-q3-and-q4-fixes--22-december-2026) await the next attempt.

### Q1, Q3 and Q4 fixes · 22 December 2026

[Evidence folder](../reports/q1-q3-q4) · [Access road](../reports/q1-q3-q4/access.jpg) · [Night](../reports/q1-q3-q4/night.jpg) · [Fog](../reports/q1-q3-q4/fog.jpg) · [Reproduction steps](../scripts/flagship/README.md#joint-qualification-step-09)

**Scope.** Branched from `main` at `f993b10`. Each change follows a flagship feature switch: the buildings follow `features.facilities`, the rail ends `features.circuit`, and night and fog `features.lighting`. The other eleven presets render as before. These stills change no step 09 cell. Only a repeat qualification can.

**Q1 · Access return.** OSM buildings in the Grand Prix grounds now become flat-roofed, light-clad service blocks without shutters, window boxes or gardens. The grounds cover the paddock and medical centre, the blocks behind the grandstands and the hotel and service yard east of the pits. Every grandstand footprint without a modelled stand gets the same treatment, so the two curved stands on the Grand Prix circuit no longer look like brick houses. The Nürburg village north of the grounds keeps its houses. The medical centre keeps its mapped place by the road at 3.52 km. Where the track meets the access road at 2.85 and 4.78 km, the circuit rail now ends at a post and its three bands ramp into the ground over 8 m, flared 1.2 m away from the asphalt. The access road's own generated rail still ends square at about 2.87 km.

**Q3 · Night.** Between sun elevations of −5° and −11°, the ambient fill fades to 25%, the sky fill to 65% and the moonlight to 80%. The unlit painted crowns follow the same light and take a blue moonlit tint. The plastered façade at Stelvio 0.18 km now renders at 26% of its morning brightness, against 52% before. The trees at Nürburgring 9.12 km render at 25%, against 63%. The lamps, road markings and night sky are unchanged.

**Q4 · Fog.** Fog from the weather codes now adds ground mist to the cloud haze. Visibility drops to about 290 m, where rain still shows about 1.2 km. The sky closes to an even grey with the sun hidden. Far ridges take the sky's horizon colour instead of standing out as a darker band.

**Checks.** `npm run typecheck` and all 579 tests pass. New tests cover the paddock plan, the four rail terminals and the fog flag. Weather stills at all nine stations match the attempt 1 stills pixel for pixel in morning, overcast, sunset and rain. Snow differs by 0.1 grey levels from random flakes. At Nürburgring 0.18 km, the only change is the paddock block in place of the barn. Renderer programs and lamp switching match attempt 1. The transition clips flag the same frames as attempt 1 at the sunset and rain onsets, and none at fog or night. Clips that open after the previous station's night brighten more steeply in their first second, because night now starts darker.

### Step 09 qualification · 22 December 2026

[Evidence folder](../reports/qualification/d21e9cd94965) · [Stelvio ride review](../reports/qualification/d21e9cd94965/repeat/stelvio/index.html) · [Nürburgring ride review](../reports/qualification/d21e9cd94965/repeat/nurburgring/index.html) · [Before/after gallery](../reports/qualification/d21e9cd94965/index.html) · [Reproduction steps](../scripts/flagship/README.md#joint-qualification-step-09)

**Candidate.** `1311686`, which is `main` after PR #97, with source digest `d21e9cd94965`. It is the same source as the steps 06–08 evidence. The harness changes in `scripts/flagship` fall outside the digest. The before/after baseline is the original `63b6300`. The timing reference is the 5C merge `edb8d82`, digest `f6a720a94019`. Tested on 22 December 2026 on a MacBookPro15,4 with an Intel Core i5-8257U and Intel Iris Plus 645, running macOS 15.7.9. All runs used 1440 × 847 at 1× with device pixel ratio 2, 4× MSAA and a 2560 shadow map. Timing runs used the native HUD. The endurance fixture rode one lap and returned to 0.81 km at 13.5 m/s. The partner stayed 5 m ahead under 65% cloud, 4 m/s wind and 1.5 mm/h rain. Stelvio changed to snow at 19 km. The Nürburgring added fog at 13 km. Reviewer: Claude Code, using the captured films, clips and stills. The owner has not reviewed them yet.

**Conditions.** The machine was never idle. Attempt 1 ran from 15:06 to 16:23 on AC while the battery charged. macOS limited the CPU to 35–64% during the rides, and Docker's virtual machine, Chrome and Orca were active. From 16:10 the development app in the main checkout rendered continuously and competed for the GPU. The repeat ran from 17:39 to 19:14 with the development app idle. The A/B station runs had 51–100% CPU speed. The two rides settled at 46–61%, mostly 48%. Docker and Orca stayed active, and another agent session ran headless Chrome, Python and an npm install during the rides. No result below qualifies performance on an idle reference machine. The owner accepted these limitations for attempt 1.

| Criterion | Stelvio | Nürburgring |
|---|---|---|
| 1 · Convincing throughout | **Pass.** The film has 12,360 frames, with no missing terrain and a complete restart. 619 marker frames were reviewed. Minor issues: banding in the 13.24 km wall, basins inside the 20.76 and 21.24 km hairpins, a wall-to-rock seam at 23.92 km and a sign back close to the camera at 24.00 km. The 22.08 km house stays flagged. | **Fail.** The access return places generic farmhouses inside the circuit grounds at 2.88–3.72 km. One stands at the road edge beneath a grandstand at 3.52 km. Rails end abruptly at 2.85 and 4.78 km. The Nordschleife is consistent but repetitive. |
| 2 · Consistent 30 fps | **Fail.** Stations: 1 of 4 in attempt 1. In the A/B rerun, the three failed stations passed in both candidate runs at 40.1–43.0 fps and ≤ 29.9 ms p95. Ride: 4 of 62 windows in attempt 1 and 45 of 62 in the repeat. The 17 repeat misses fell between 2.2 and 22.0 km. All of them failed on p95 alone, at 33.3–35.6 ms. | **Fail.** Stations: 1 of 5 in attempt 1. All four failed stations passed in both A/B candidate runs at 39.5–44.6 fps and ≤ 30.6 ms p95. Ride: 24 of 66 windows, then 22 of 66. Repeat misses ran from 2.2 to 24.4 km at up to 40 ms p95. Only the opening Grand Prix circuit, 7.4–9.0 km and most of the return passed. |
| 3 · Stable scenery | **Pass.** 12 clips. | **Pass.** 15 clips. |
| 4 · Light and weather | **Fail.** At night, rock and foliage stay daylight-bright under a navy sky. Fog is hard to tell from rain or overcast. | **Fail.** At night, foliage and façades stay daylight-bright at Fuchsröhre and Pflanzgarten. Fog is hard to tell from rain or overcast. |
| 5 · Sustained stability | **Fail**, because criterion 2 failed. Over 31.5 min there were no errors and no missing tiles. Resources matched the 5C two-lap plateau. Nine gaps over 100 ms never recurred at the same place. | **Fail**, because criterion 2 failed. Over 33.2 min there were no errors and no missing tiles. There were 12 gaps over 100 ms. A single lap cannot show a plateau. |
| 6 · Visual improvement | **Pass.** 12 matched pairs in three repeats, plus approach clips. 8.10 km gains fences, marker posts, verge grass and a cloud sky. 16.14 km gains marker posts and varied verges. At 22.14 km, layered rock replaces loose brown boulders. The 0.18 km street gains a pavement but loses the raised door that 5C suppressed. Median GPU time fell at all four stations. | **Pass.** 15 matched pairs in three repeats, plus approach clips. A country road with a dashed centre line becomes a circuit with rails, catch fencing, kerbs, dark track asphalt and mown verges. The 0.18 km view adds the grandstands. The farmhouse beside the Grand Prix circuit predates the candidate (Q1). Median GPU time fell at four stations and held at 0.18 km. |

**A/B timing.** Four HUD runs at the seven failed stations alternated the 5C merge and the candidate between 17:39 and 18:02. Both candidate runs met every target. The later base run differed from the candidate by at most 0.6 ms p95, and the candidate was never more than 0.3 ms slower. The first base run started during the switch from battery to AC and missed at 8.10 km with 33.9 ms p95. The attempt 1 station failures therefore reflect load and CPU limits rather than a regression from 5C. GPU p50 stayed at 11.7–14.8 ms on the candidate. [Runs](../reports/qualification/d21e9cd94965/hud-ab) · [Attempt 1 stations](../reports/qualification/d21e9cd94965/hud)

**Continuous rides.** The repeat cut gaps over 100 ms from 20 to 9 on Stelvio and from 52 to 12 on the Nürburgring. All 21 lasted 103–136 ms. Twelve spanned the moment the harness saved a 30 s block, three of them alongside the app's automatic ride screenshot at 12 or 22 minutes. Three more followed a save within 1.2 s at 2.44 km on the Nürburgring. One came 3 m after the Stelvio lap crossing. Five were isolated. In both repeat rides, the Prato and Grand Prix stretches passed again after the lap crossing. The crossing took 1.7 ms of terrain work on Stelvio and 2.7 ms on the Nürburgring, and covered the rider and the road 50 m ahead. Snow at 19 km cost 17.8 ms of CPU, and fog at 13 km cost 21.1 ms. Stelvio textures settled at 122 and geometries at 941, as in the 5C two-lap run. Heap ranged from 212 to 364 MB. The Nürburgring reached 68 textures and 612 geometries in both rides, with heap between 177 and 188 MB. After disposal, one geometry and five or six cached textures remained. [Stelvio attempt 1](../reports/qualification/d21e9cd94965/stelvio/index.html) · [Nürburgring attempt 1](../reports/qualification/d21e9cd94965/nurburgring/index.html)

**Motion.** 27 clips of 12 s each cover the nine stations at 3, 8 and 20 m/s. Every in-page record kept identical rock positions after a backward seek and found no missing rider tile. No clip recorded more than three frames over 100 ms. MediaRecorder truncated the 19.76 km clip at 20 m/s and both original 0.18 km approaches. They were recorded again in full. MediaRecorder dropped frames under load, and the encoded clips show gaps of up to 1.7 s. A frame-difference scan flagged 13 abrupt changes. Each traced to a recording gap, a fixed ground shadow at the Karussell, a tree close to the camera or the chase camera turning in a hairpin. The contact sheets show no popping, crawling shadows or tile gaps. Sampled frames cannot rule out fine shimmer. Check foliage and wires in the full app. [3 m/s](../reports/qualification/d21e9cd94965/motion-3) · [8 m/s](../reports/qualification/d21e9cd94965/motion-8) · [20 m/s](../reports/qualification/d21e9cd94965/motion-20)

**Light and weather.** Morning, overcast noon, sunset, rain, fog, snow and night were captured at all nine stations. Each station also has a labelled transition clip at three times real speed. Cloud texture, sky shader version and the 49 renderer programs stayed constant, and the lamps switched on only at night. Sunset, snow on the pass, road readability and the lamps work, and the transitions move without jumps. The night fallback and fog fail as listed above. Sign contrast at night was not assessed separately. [Stills and clips](../reports/qualification/d21e9cd94965/weather)

**Before and after.** The pairs compare the original `63b6300` at identical size, camera, distance, seed 30125 and fixed daylight, three times per station. All 54 records were valid. The original uses a 4096 shadow map and the candidate a 2560 one. The first pairs run closed its page at Stelvio 16.14 km, so the remaining stations were captured again on the same digest. The 8 m/s approaches of both revisions show the same gains in motion. The pairs also time each run without the HUD. The candidate stayed within budget at seven stations. At Stelvio 0.18 km, one run that shared the machine with clip analysis missed. At 16.14 km, one run reached 54 ms p99. These timings do not count toward criterion 2. [Pairs](../reports/qualification/d21e9cd94965/pairs) · [Original approaches](../reports/qualification/d21e9cd94965/approach-base) · [Candidate approaches](../reports/qualification/d21e9cd94965/motion-8)

**Other checks.** The 4 m sweeps covered Stelvio in 6,182 samples and the Nürburgring in 6,527, with no missing tile and a clean return to zero. The Stelvio lifecycle check passed: mesh cleanup, original pixel ratio, export size, restart coverage and hidden snow. It needs the Stelvio road markings, so it does not run on the Nürburgring. [Sweeps](../reports/qualification/d21e9cd94965/sweep) · [Lifecycle](../reports/qualification/d21e9cd94965/lifecycle)

**Open issues.** No tracker issues exist yet. The references below are local.

- **Q1 · Nürburgring access return.** Replace the generic farmhouses at 2.88–3.72 km and ease the rail ends at 2.85 and 4.78 km. Criterion 1. [Fix ready](#q1-q3-and-q4-fixes--22-december-2026).
- **Q2 · Sustained frame time.** Stations show no regression from 5C, but the 5C two-lap ride passed 113 of 125 windows with CPU limits down to 48%. Ride the candidate and `edb8d82` back to back on the continuous Stelvio route with Docker, other agent sessions and the development app closed, on AC, after a cool-down. That separates any cost the cloud field and weather lighting add under rain from machine load. A comparison ride on `edb8d82` started at 19:53. WindowServer, Chrome and Orca became busy at the same time. Blocks fell to 24–34 fps with up to 40 stalls each, so the ride was stopped at 8 km and does not count. Criteria 2 and 5.
- **Q3 · Night fallback.** Darken foliage, façades and rock with the sky. Criterion 4. [Fix ready](#q1-q3-and-q4-fixes--22-december-2026).
- **Q4 · Fog.** Make fog read distinctly from rain and overcast. Criterion 4. [Fix ready](#q1-q3-and-q4-fixes--22-december-2026).
- **Q5 · Nürburgring plateau.** Run two laps to show that geometries stop growing. Criterion 5.

### Circuit and lighting · 22 December 2026

[Local comparison gallery](../reports/circuit-light/index.html) · [Rider and drone views](../reports/circuit-light/review/views) · [Weather matrix](../reports/circuit-light/review/weather) · [Reproduction steps](../scripts/flagship/README.md#circuit-and-lighting-review-steps-0608)

Baseline `edb8d82` (merged 5C), candidate source digest `d21e9cd94965`. The two builds matched on station, camera, seed 30125, 1440 × 847, 4× MSAA and shadow resolution for all nine daylight pairs. Captured on the Intel Iris Plus 645 Mac on battery. Other workloads ran during capture. These are engineering checks. They do not qualify sustained performance.

**06 · Route evidence.** Compared the preset samples with the cached geometry and tags of the [curated OSM ways](../scripts/curated-routes.json) and the [event course description](https://helfer.radamring.de/en/service-en/lap-records/). The 24-hour lap uses the GP circuit and Nordschleife. No ordinary public-road leg was identified. The boundaries below use conservative render limits, rounded inward to the existing width exception. They leave short lengths of track undecorated at both connections.

| Preset metres | Evidence and treatment |
|---|---|
| 0–2850 | GP sprint circuit, including ways 1149161210, 27852990 and 820679450. Edge lines, mown verge, rails and inside kerbs. |
| 2850–4780 | Pit and service access including 30815119, 33006965, 22723643, 965873997, 1079469328, 1079586655, 34433650 and 769107218. The short paddock return uses the event trace. No race kerbs, track fencing or centre dashes. Retain the 6 m width and original tapers. |
| 4780–26099.76 | GP connection 26543901, Nordschleife and return via 27852583. Preserve the concrete run on 414785755. Way 799394519 and the [Pflanzgarten bend description](https://www.nordschleife-erfahren.de/streckenbeschreibung/pflanzgarten/) inform the consecutive bends. |

Track classification comes from those references. Rail heights, spacing, safety strips, marshal booths and kerb extents are illustrative. Side selection uses local curvature of the rounded road. The circuit uses the shared sign and building exclusion index. Turn off `features.circuit` to restore generated barriers, `features.facilities` to restore ordinary buildings or `features.lighting` per flagship to restore the previous sky and light.

**07 · Lap.** The GP package recognises two grandstands and one pit garage by tag and first vertex in the baked OSM building file. The garage uses a smaller rectangle to clear the pit entry. The 0.18 km view shows tiered seating, the 9.12 km forest has an open verge behind the rails, the 16.86 km concrete retains its slab joints and the 17.04 km asphalt resumes with an inside kerb. At 19.76 km the fencing recedes behind the rails. The access return still has generic buildings and the rail transitions at 2.85 and 4.78 km are abrupt. No banking, route, ghost, pacing or surface edits.

**08 · Light.** All nine stations completed morning, overcast noon, sunset, rain, fog, snow and night checks. Each seven-state sequence retained the same cloud texture, sky shader version and renderer program count. One additional program appeared between Prato and the forest. Road markings remained visible at night and the lamps switched on. The fog and rain views look quite similar in the forest. Review the moving transitions in the full app.

**Coverage and motion.** The [4 m sweeps](../reports/circuit-light/review/sweep) covered Stelvio in 6,182 samples and Nürburgring in 6,527 samples, including both endpoints and the return to zero. No sampled rider tile was missing. The Pflanzgarten [3 m/s](../reports/circuit-light/review/motion-3/candidate-nurburgring-19760-1-1.webm), [8 m/s](../reports/circuit-light/review/motion-8/candidate-nurburgring-19760-1-1.webm) and [20 m/s](../reports/circuit-light/review/motion-20/candidate-nurburgring-19760-1-1.webm) recordings also retained terrain. The fast clip covers 19.51–20.01 km. Sampled frames show alternating inside kerbs through successive bends. The clips had 28, 26 and 39 frame gaps over 100 ms respectively while recording alongside a sweep. Do not use these recordings to sign off motion smoothness.

**Isolated replay.** Without encoding or a simultaneous sweep, the [same 500 m at 20 m/s](../reports/circuit-light/review/replay/candidate-nurburgring-19760-1-1.json) averaged 58.8 fps with 21.7 ms p95, 24.8 ms p99 and a 29.4 ms maximum. This was a fixed 25 s world replay without the HUD. The first captures exceeded the 10% load-time review threshold under concurrent tests. A [fresh pair at 180 m](../reports/circuit-light/review/load) measured 5.30 → 5.74 s on Nürburgring and 8.38 → 6.96 s on Stelvio. CPU limits varied. Repeat in isolation on AC before drawing a performance conclusion.

**Regression checks.** TypeScript and 578 unit tests passed with two Vitest workers. The Python suite and both route dry runs passed in the route bake environment. The first parallel Electron run passed 19 of 20. The Stelvio canvas timed out after 20 seconds and the isolated repeat passed unchanged. The new Karussell check confirms the requested distance, active kerbs, panels and marshal posts, one pit and two grandstands.

### Step 5C · 22 December 2026

Final candidate `1acb6a041dc9`. Baseline `cdbd339d8833`, the saved 5B working tree. MacBookPro15,4, Intel Core i5-8257U, Intel Iris Plus 645, macOS 15.7.9. All runs used 1440 × 847 at 1× and 4× MSAA. Reviewer: Claude Code, from the captured rider and drone views. Other applications stayed active and macOS limited CPU speed to 41–64% during the sessions.

[Rider and drone views](../reports/stelvio-5c/1acb6a041dc9/views) · [Matched baseline views](../reports/stelvio-5c/cdbd339d8833/views) · [Continuous daylight film](../reports/stelvio-5c/1acb6a041dc9/visual/climb.webm) · [Two-lap timed ride on `f1173d5efce3`](../reports/stelvio-5c/f1173d5efce3/endurance/run.json)

| Check | Baseline | Candidate | Evidence |
|---|---|---|---|
| Lap restart from 24.4 km | 493 ms gap, 401 ms terrain work | 60 ms gap, 1.5 ms terrain work. Rider and 50 m ahead covered. Ghost, celebration and rain present. | [Replay](../reports/stelvio-5c/1acb6a041dc9/replay-24400/run.json) |
| Rain to snow at 19 km | 79 ms on the first snowy frame, 81 ms gap next | 14.6 ms, no hitch at the change. Load time stayed within run variation at 7.2–7.5 s against 7.4 s. | [Candidate](../reports/stelvio-5c/1acb6a041dc9/replay-18630/run.json) · [Baseline](../reports/stelvio-5c/cdbd339d8833/replay-18630/run.json) |
| Two timed laps | One lap: 58 of 64 recorded 30 s blocks passed | `f1173d5efce3`: 113 of 125 blocks passed. Lap 1 passed all 61. Crossings took 51 and 24 ms. Snow changes took 14 ms. | [Run](../reports/stelvio-5c/f1173d5efce3/endurance/run.json) |
| Isolated GPU cost | Prato 11.8 ms, high pass 12.7 ms median | `8ba8f75a659b`: Prato 11.5 ms, high pass 13.8 ms. Triangles and draw calls unchanged. | [Pairs](../reports/stelvio-5c/8ba8f75a659b/pairs) |
| Film, motion and sweeps | — | 12,360 frames without missing terrain, complete restart frame. Nine motion clips stable. Both sweeps complete. | [Film](../reports/stelvio-5c/1acb6a041dc9/visual) · [Sweeps](../reports/stelvio-5c/1acb6a041dc9/sweep) |
| Previews and lifecycle | — | Stelvio 4 of 4 within targets. Nürburgring 3 of 5 in one throttled run. Four alternating reruns at 16.86 and 17.04 km all passed with unchanged draw counts. Lifecycle passed. | [Previews](../reports/stelvio-5c/1acb6a041dc9/previews) · [Reruns](../reports/stelvio-5c/1acb6a041dc9/nurburgring-ab) · [Lifecycle](../reports/stelvio-5c/1acb6a041dc9/lifecycle) |
| Building access after seeks | — | Views at 1.12, 6.36, 10.52, 10.60 and 24.68 km after backward jumps from the summit match the forward views. Only foliage, grass and the rider pose differ. | [Seek views](../reports/stelvio-5c/1acb6a041dc9/views-seek) |

**Timed ride.** The two-lap run used `f1173d5efce3`. The final candidate adds the gentler hairpin banks and street-side entrances, so the run does not qualify it. The 12 missed windows were 11 in lap 0 between 1.2 and 5.7 km and one at 10.1 km. The same distances passed in lap 1 at 26.8–28.8 ms p95. The misses coincided with the lowest CPU limit of 48%. Isolated pairs showed no added cost in Prato. Six of the 12 gaps over 100 ms began 78–97 ms after the harness saved a 30 s block. A single 123 ms gap 3 m after the first restart did not recur after the second.

**Resources.** Textures settled at 122 during lap 0 and stayed there through lap 1. Heap fell from 364 to about 200 MB, and terrain tiles held at 120–128. After disposal, six textures remained: five road-paint textures that `RoadsideMesh` caches by text and reuses on the next ride, and the sun shadow map. Both predate 5C and are bounded.

**Visual changes.** Wall ends at 8.16, 12.96 and 16.76 km now taper into the bank. The 13.24 km wall breaks up its courses, though the vertical bands read slightly as patches. The 16.04 km parapet and the view to the lower road are unchanged. The inside banks at the 20.76 and 21.24 km hairpins now spread at about 32° where they clear the other road leg, and stay steeper below the largest drops. A sunken terrain basin remains inside both bends. Roadside stones at 22.08 km carry the mineral grain of the shelves. The summit has paved walks from the mapped OSM footways. Stairs that ended on rock beside the summit building were removed.

**Entrances.** A door now needs a level landing and a walk that meets the grade limit, or a pavement within reach. Doors closer to the street open onto a shortened landing. Of 175 Stelvio entrances, 47 qualify. 72 raised doors more than 0.48 m above the ground are suppressed, including the street door at 0.18 km. The 5B stair doors at 6.36, 10.52 and 10.60 km are also gone. Villages therefore show fewer doors than in 5B. Stairs with supported landings would restore them.

**22.08 km house.** OpenStreetMap way 292900736 carries only `building=yes`, version 1 from 2014. The footprint matches the map. Use and access are unknown, so the house stays flagged and unconnected.

### Stelvio before step 06 · 22 December 2026

[Open the distance-indexed review](../reports/stelvio-review/index.html) · [Watch the continuous daylight climb](../reports/stelvio-review/visual/climb.webm) · [Inspect measurements](../reports/stelvio-review/summary.json) · [Reproduce the checks](../scripts/flagship/README.md#continuous-stelvio-review)

The renderer remained at `cdbd339d8833`. The 24.717 km daylight recording contains 12,360 frames, one every 2 m plus the endpoint. The rider advances at a simulated 20 m/s with a 100 ms step. Playback is accelerated to 15 fps. Review combined a frame-change scan with inspection of 619 views at 40 m intervals and additional frames near abrupt changes. This spatial sample can miss brief artifacts. There were no missing rider tiles. The film is unsuitable for frame timing.

| Distance | Visible issue | Correction and retest |
|---|---|---|
| 1.12, 6.36 and 10.52–10.60 km | Similar façades face open ground. Some stairs end on steep grass and pavement climbs a bank. | Give doors a level landing and check maximum path slope. Suppress an implausible entrance if no connection fits. Inspect both sides with late building loads. |
| 8.16–8.28, 12.96, 13.24 and 16.76 km | Blunt wall ends and repetitive courses dominate consecutive bends. | Fit wall ends to the bank, break up long texture repeats and check both road levels. Preserve the low parapet and visibility of the lower road at 16.04 km. |
| 18.64, 20.76 and 21.24 km | Flat shaded roadside stones contrast with textured shelves. The inside shoulder drops vertically at two bends. | Match mineral shading before adding geometry. Blend the shoulder into the cut while checking clearance to the lower road. |
| 22.08 and 24.68–24.717 km | A house behind the guardrail lacks visible access. The summit buildings look isolated on bare rock. | Verify building type and placement before changing the isolated house. Connect summit entrances to the road and preserve the arrival arch. |

**Sustained ride.** The full Electron app ran for 31 min 31 s on AC power with the HUD, a five-metre ghost lead, wind and rain switching to snow at 19 km. The fixture held 13.5 m/s to cover the climb and a further 810 m after restart. World resolution was 1440 × 847 at 1× and 4× MSAA on Intel Iris Plus 645. After 10 s of warm-up, the average was 41.8 fps, p95 was 31.2 ms and p99 was 34.0 ms. Only 54 of 62 consecutive 30 s windows passed. The final overlapping 30 s window passed. All frames retained rider and forward terrain coverage and the partner and weather checks stayed active.

| Missed span | Windows | Worst p95 | Worst p99 | Evidence |
|---|---:|---:|---:|---|
| 3.780–4.590 km | 2 | 39.1 ms | 68.2 ms | Four long gaps, including one after a 92 ms forest update and another after 140 ms in rendering. |
| 7.830–9.450 km | 4 | 36.7 ms | 74.0 ms | Six long gaps. Five clustered at 9.309–9.359 km. Several occurred after short world updates. |
| 20.385–21.195 km | 2 | 34.5 ms | 43.5 ms | The average stayed above 30 fps. Both windows missed p95 without a gap over 100 ms. |

**Targeted repeats.** All eight missed windows passed on fresh starts at the same distances and speed. The two upper intervals each reached 32.9 ms p95, only 0.4 ms inside budget. The main ride had 16 gaps above 100 ms. One occurred 4 m after the switch to snow. A second transition produced an 85 ms hitch near the switch. Warm the snow material before entering the zone and retest. Keep the original continuous result as the acceptance evidence.

**First fix before step 06.** The summit-to-Prato transition stalled for 456.2 ms. The [restart replay](../reports/stelvio-review/replay-24400/run.json) reproduced a 493 ms gap with 401.1 ms spent in terrain work. The original probe recorded only the last terrain call per frame. The restart replay accumulated both calls. [WorldScene.tick](../src/world/WorldScene.ts#L401) allows a synchronous 400 ms rebuild on a backward jump. Prepare a bounded set of start tiles during the last part of the climb, retain them until the lap change and resume normal streaming afterwards. Preserve the fallback for manual seeks. Recheck terrain at the rider and 50 m ahead, the ghost, celebration, weather and the restart frame. Reject a recurring gap over 100 ms. After the visual fixes, repeat the complete timed climb before advancing.

**Session limits.** Other applications remained active. Periodic [macOS power samples](../reports/stelvio-review/endurance/power-samples.txt) began about nine minutes in and showed CPU speed limits between 48% and 71%. The test also wrote timing batches every 30 s, the same cadence as the app's recovery snapshots. Three long gaps followed a batch within 300 ms, including one near the first automatic screenshot. The timings do not establish cause.

**Resource stability.** At about 810 m, the recorded geometry count rose from 252 to 809 and textures from 42 to 122 between the two visits. The terrain tile count held at 120 and reported JS heap fell from 386 to 225 MB. Route signs and other objects can remain resident after their first draw. Compare two complete warmed laps and inspect disposal before calling this stable or diagnosing a leak. Prato at 150–800 m improved from 37.6 to 46.4 fps.

[Compare four Stelvio views and both routes’ frame times](../reports/flagship-5ab/index.html) · [5A and 5B measurements](../reports/flagship-5ab/summary.json) · [Repeat the tests](../scripts/flagship/README.md#repeat-the-5a-and-5b-comparison)

### Steps 5A and 5B · 21 December 2026

The comparison starts from the completed step 5 renderer (`526957e66ff8`). The performance-only build is `96551123a2a9` and the combined build is `cdbd339d8833`. These are source digests. All three builds used Electron on the Intel Iris Plus 645, scripted sensors, fixed daylight, the full HUD, 1440 × 847 at 1× and 4× MSAA. Each sample followed 10 seconds of warm-up and lasted 30 seconds. The screenshots use exact distances with the same seed and camera. The live ride moves during warm-up.

The largest improvement came at the circuit’s wooded bends. In the first combined sample the 95th percentile of forest update time fell from 16.1 to 1.1 ms at Karussell and from 16.3 to 0.8 ms at Hohe Acht. Median GPU time fell from 22.5 to 17.5 ms and from 25.1 to 18.5 ms respectively. The timings overlap. Avoid adding these savings together.

All nine previews were within budget in the 13 combined HUD runs. No measured HUD frame exceeded 100 ms. Prato had the smallest p95 margin at 32.5 ms. The two combined treeline results bracketed the original average. Treat this as a visual gain within budget. The table shows average fps / p95 milliseconds.

| Preview | Step 5 | 5A only | 5A + 5B | 5A + 5B repeat |
|---|---:|---:|---:|---:|
| Treeline | 39.7 / 28.6 | 42.8 / 27.5 | 42.5 / 27.1 | 38.8 / 30.7 |
| Karussell | 33.7 / 33.2 | 41.3 / 28.4 | 41.0 / 28.7 | 38.1 / 30.9 |
| Hohe Acht | 30.5 / 38.8 | 38.1 / 30.3 | 39.1 / 29.5 | 36.6 / 29.6 |
| High pass | 56.5 / 24.2 | — | 38.9 / 30.9 | 53.0 / 25.2 |

The high pass triggered a cost review. Its step 5 and repeat runs were collected back to back after the first combined run. Median GPU time rose from 10.3 to 11.4 ms. Median colour triangles rose from 605k to 741k and shadow triangles from 120k to 172k. The fractured shelves do not cast shadows. Nearby loose stones reuse the scanned mesh and cast shadows within the near cells. Both updated samples met the targets, but GPU time varied substantially between sessions. Keep the current density cap and revisit the loose stones first if a sustained ride misses.

The most visible changes are the street-facing balconies and paved gutter at Prato, clusters of shrubs above the treeline approach and fractured shelves on the uphill side of the pass. The forest floor changes are subtler. Building details and rock placements are illustrative. No elevation data, surveyed landmarks, route geometry or ride physics changed in this pass.

The [Stelvio sweep](../reports/flagship-5ab/sweep/candidate-stelvio-0-1-1.json) and [Nürburgring sweep](../reports/flagship-5ab/sweep/candidate-nurburgring-0-1-1.json) covered 24.72 and 26.10 km respectively, including finish and restart. All 4 m samples had terrain beneath the rider. The [route change check](../reports/flagship-5ab/lifecycle/candidate-stelvio-22140-1-1.json) restored the 4096² shadow map and 2× native resolution on an unconfigured segment. Fixed export size held. Minimum drone clearance above the terrain field was 9.87 m over a 240 m high-pass sample.

All nine approaches reproduced the same ground boulder transforms after seeking backwards. During recording, four gaps above 100 ms occurred at 7.98–8.07 km in the fast forest clip and five occurred at 16.15–16.18 km in the two slower treeline clips. Separate fixed replays at the same speeds and distances without recording had peak frame times of 17.9, 20.8 and 18.7 ms respectively. The warm-up and recording workload differ. Keep these locations in the sustained review. In the 20 m/s forest approach, also inspect the abrupt top edge of the large retaining wall near 8.18 km.

| Stelvio approach | 3 m/s | 8 m/s | 20 m/s |
|---|---|---|---|
| Forest | [Clip](../reports/flagship-5ab/motion-3/candidate-stelvio-8100-1-1.webm) | [Clip](../reports/flagship-5ab/motion-8/candidate-stelvio-8100-1-1.webm) | [Clip](../reports/flagship-5ab/motion/candidate-stelvio-8100-1-1.webm) |
| Treeline | [Clip](../reports/flagship-5ab/motion-3/candidate-stelvio-16140-1-1.webm) | [Clip](../reports/flagship-5ab/motion-8/candidate-stelvio-16140-1-1.webm) | [Clip](../reports/flagship-5ab/motion/candidate-stelvio-16140-1-1.webm) |
| High pass | [Clip](../reports/flagship-5ab/motion-3/candidate-stelvio-22140-1-1.webm) | [Clip](../reports/flagship-5ab/motion-8/candidate-stelvio-22140-1-1.webm) | [Clip](../reports/flagship-5ab/motion/candidate-stelvio-22140-1-1.webm) |

### Earlier evidence

[Review the nine paired screenshots and timing results](../reports/flagship/index.html) · [Raw run index and distance log](../reports/flagship/summary.json) · [Repeat the tests](../scripts/flagship/README.md)

### Steps 01–05 · Engineering results, 21 December 2026

Compared baseline `63b6300` with working-tree source digest `526957e66ff8` on the reference Intel Mac. Three alternating pairs per station used 1440 × 847, fixed daylight, the same camera and seed, 10 seconds of warm-up and 30 seconds at 8 m/s. Eight stations stayed within the frame targets on all three updated runs. These are isolated world measurements. Item 09 still requires sustained rides in the full app.

| Distance | Result | Follow-up |
|---|---|---|
| Stelvio 0.18 km | Corrected a garden fence across a doorway. Peak draw calls rose from 182 to 183 on the moving sample. | Review entrances along the remaining village streets. |
| Stelvio 8.10 km | Worst p95 was 19.3 ms in both builds. Pasture rails, hedges and marker positions are illustrative. | Compare the motion clips with the actual preview at 8.00 km. |
| Stelvio 16.14 km | One original run had ten stalls over 100 ms between 16.326 and 16.375 km. None recurred in the three updated runs. | Include this approach in sustained testing. |
| Stelvio 22.14 km | Median GPU time fell from 19.6 to 10.1 ms. Median colour triangles fell from 2.00 million to 612 thousand and shadows from 1.43 million to 120 thousand. | The 1.25× run missed p99. Keep 1× as the initial full-window setting. |
| Nürburgring 0.18 and 9.12 km | Edge-only paint removes the repeating centreline. The GP buildings and trackside equipment still use the original assets. | Continue with items 06–07 after 5C passes. |
| Nürburgring 16.86 km | Concrete remained in place, worst updated p95 was 28.8 ms. | Preserve the surface boundaries in item 06. |
| Nürburgring 17.04 km | Two updated runs and one original run missed the frame target. Worst updated p95 was 43.6 ms and p99 was 139.7 ms. | Recheck 17.05–17.28 km for long CPU ticks. This remains open. |
| Nürburgring 19.76 km | Worst p95 stayed at 20.4 ms. Median CPU p95 rose by 1.4 ms. | Recheck the CPU cost before increasing asset density. |

In the full app, six of nine initial scripted HUD previews met the same timing targets. All stayed at 1×. Stelvio treeline, Karussell and Hohe Acht recorded p95 values of 36.6, 33.8 and 34.2 ms respectively. The Karussell sample included a 102.9 ms gap at 16.896 km. The restart test restored 2× native resolution on an unconfigured segment and removed the flagship meshes. The high-pass drone sample maintained at least 9.87 m of clearance above the terrain field.

A second HUD run at a fixed 1× brought the treeline within budget at 32.4 ms p95. Karussell and Hohe Acht missed p95 on both builds. At Karussell the original averaged 30.9 fps with a 37.7 ms p95. The update averaged 26.3 fps with a 59.9 ms p95 and 21 gaps over 100 ms between 16.906 and 17.128 km. Treat this as a possible regression. Profile the update and draw phases with the full HUD before adding circuit geometry. At this review the expansion gate remained closed.

Hohe Acht diagnostics did not reproduce the original long stalls. With the new road paint disabled, p95 was 20.9 ms against a 20.8 ms control. Skipping ground detail yielded 20.3 ms. Disabling forest shadow casting lowered median GPU time from 17.7 to 11.6 ms. Keep shadows enabled while investigating individual forest updates and driver waits. The single 0.8× test does not qualify.

Accelerated sweeps sampled each route every 4 m, finished and restarted at zero. No sampled frame lacked terrain beneath the rider. The sweep does not assess every view or qualify frame pacing. The DEM and ridge grid are unchanged. Terrain shading and local placement use existing elevation data. No new surveyed landmarks were available.

The owner override allows route work in steps 10–15. Keep the flagship feature allowlist limited to `stelvio` and `nurburgring`. The regional manifests keep flagship lighting, streaming, resolution and route-specific layers disabled. Existing regression tests may still exercise unchanged presets and imports. Preserve their current rendering defaults, including resolution, shared regional profiles and assets.

| Impact | Improvement | Stelvio | Nürburgring |
|---|---|---|---|
| Very high | Landmarks and infrastructure | Numbered bends, retaining walls and valley approaches | GP complex, barriers, marshal points and fencing |
| Very high | Road surfaces, markings and kerbs | Pass asphalt, wear, drainage and shoulders | Track paint, kerbs, run-off and Karussell concrete |
| High | Grass, hedges and roadside transitions | Meadow to woodland to treeline | Forest edges, mown strips and clear sight lines |
| High | Geology and rock formations | Fractured faces, scree and distant ridges | Grounded banks and cuttings where present |
| High | Light, clouds and atmospheric depth | Ridge separation, forest shade and weather | Open track to woodland, low sun and wire shadows |
| High | Regional architecture | Prato streets, entrances and gardens | Pit buildings and grandstand silhouettes |

The [interactive review](../reports/world-review-2026-12-21/World-review.html), [matched screenshots](../reports/world-review-2026-12-21/Route-comparisons.jpg) and [raw measurements and prototype scripts](../reports/world-review-2026-12-21/Evidence.zip) are local companion files. Baseline revision is `63b6300`. Use the screenshots for art direction. The test scripts place scenery around individual cameras, hide all buildings in one scene and lack full-route streaming. Do not copy those shortcuts into the app.

## 1. Sequence and effort

| Stage | Items | Initial estimate in person-days | Exit evidence |
|---|---|---:|---|
| A · Shared foundations | 01–02 | 4–6 | Nine matched baseline views, timing harness and isolated route settings |
| B · Stelvio | 03–05 | 8–12 | Complete climb from Prato to the pass, plus four station comparisons |
| B · Refinement | 5A–5B | Implemented | Repeat stressed previews, inspect shadow reach and compare four matched Stelvio views |
| B · Final Stelvio refinement | [5C](#5c--final-stelvio-refinement) | To estimate | Restart and weather replays, corrected visual defects, continuous climb and flagship regression checks |
| C · Nürburgring | 06–07 | 7–10 | Complete GP and Nordschleife lap, plus five station comparisons |
| D · Joint refinement and qualification | 08–09 | 4–6 | Both routes pass every row in the joint acceptance table |
| **Original estimate before the refinement passes** | **01–09 excluding 5A–5C** | **23–34** | **Re-estimate remaining effort after 5C** |
| E · Remaining eleven presets | 10–15 | Owner override | Re-estimate using measured authoring time, GPU cost and outstanding data needs |

These estimates assume one engineer familiar with Three.js, procedural assets and the Python pipeline. They cover a focused first iteration with existing assets. Extra source work, optimization and failed checks extend the flagship phase. Keep the existing renderer, offline packages, route geometry, ride simulation and trainer behavior.

### Performance envelope

The reference machine is an Intel i5-8257U MacBook Pro with Iris Plus 645 and 16 GB of RAM. The current Electron app uses up to 2× device pixel ratio, four samples on this machine and a 4096² shadow map. Short HUD runs in fixed daylight gave these results.

| Current scene | 2880 × 1694 | 1800 × 1058 | 1440 × 847 | 1× p95 frame interval |
|---|---:|---:|---:|---:|
| Stelvio forest near 8 km | 20.8 fps | 33.3 fps | 38.4 fps | 28.1 ms |
| Stelvio high road near 22.14 km | 18.8 fps | 28.0 fps | 33.5 fps | 31.3 ms |

At 1×, the high road has about **2 ms** left at the 95th percentile before exceeding 33.3 ms. Treat that margin as contingency. In isolated 1× tests the circuit prototype cost about 1.2 ms more median GPU time and the forest about 3.8 ms more. The latter is a warning against adding grass everywhere. The 1× HUD prototypes reached 38.8 fps in Stelvio forest and 39.4 fps at Pflanzgarten over eight seconds each. They did not cover a full route or the upgraded high pass.

- **Initial shipping target** · 30 fps on the reference Mac at 1440 × 847 world resolution, with native-resolution HUD. For qualification at 1×, require p95 ≤ 33.3 ms and p99 ≤ 50 ms for each warmed test segment. Record every gap over 100 ms and investigate repeatable stalls. A run below 1× cannot qualify.
- **Change budget** · Investigate any individual change above +1 ms median GPU time, +1 ms p95 world tick or +10% time to first ride frame against its matched baseline. These are review triggers. The combined build must pass the frame target. GPU time, tick time and frame interval overlap and cannot be summed.
- **If a segment misses** · Measure with grass, rock shadows, landmark detail and resolution varied one at a time. Cut the expensive layer first. Preserve road clarity, landmark silhouettes, turn visibility and the horizon. If the baseline already misses, fix that bottleneck or leave the new layer disabled there.
- **Faster hardware** · Test the same routes on a base Apple Silicon laptop and a higher-end machine when available. Allow higher resolution or longer detail ranges only after measurements. A 60 fps target requires 16.7 ms. Defer volumetric clouds, screen-space reflections and full-range dense grass.

## 2. Shared foundations

### 01 · Reproduce the baseline and isolate rendering cost · 2–3 days

- Consolidate the useful parts of `docs/alpine/measure.mjs`, `shots.mjs`, `soak.mjs` and the evidence harness into a disposable production build. Use the current flow in `e2e/pilots.spec.ts`. Replace the obsolete “Start demo ride” selector and remove reliance on the retired landscape performance toggle.
- Read `src/world/environment/previews.json` directly. Record requested and actual metres. The Stelvio forest shortcut currently starts at 8,000 m for the 8,100 m station. Use an explicit approach and stop the capture at the exact station.
- Fix camera, cadence, speed, random seed, sun, weather and buffer size for comparisons. Warm the same stretch from the same starting distance. Keep a second run with the actual HUD and scripted sensors. Use temporary profiles, with no trainer, network weather or changes to saved settings.
- Save revision, GPU, visible state, dimensions, AA samples, shadow size, load duration, frame intervals, CPU tick, GPU timer samples where available, calls and triangles including shadows, active tiles and resource counts. Save raw timings as well as mean fps, p50, p95 and p99. Discard disjoint GPU queries.
- Limit captures to the nine stations in section 3. Record an uninterrupted baseline of each route to catch problems outside the previews. Run three alternating baseline and candidate pairs at each station after implementation, with 10 s warm-up and 30 s moving samples. Use the same approach and distance for each pair.

- Add a pure resolution policy consumed by `src/world/WorldScene.ts`. Begin with fixed test scales of 1×, 1.25× and native up to 2×. Keep CSS dimensions, React HUD, mouse coordinates and camera aspect unchanged. Preserve fixed-size flyover rendering and verify screenshot dimensions.
- On the reference Mac, test starting at 1×. For automatic selection, use measured frame intervals and actual pixel count. Avoid permanent hardware-name rules. Prototype a step down after two consecutive 3 s windows over budget and a step up after 20 s with sustained headroom. Allow a 10 s cooldown and skip loading, pause, hidden windows and resize events. Log each decision.
- For geometry-heavy sections, measure rock instance culling, shadow caster distance and simplified distant rock meshes before dropping below 1×. Treat 0.8× as an emergency experiment. Preserve the existing detail path on devices that meet the target.
- Update `e2e/stelvio.spec.ts`, which currently asserts the device ratio exactly. Test native and constrained modes explicitly. Keep checks for anti-aliasing, legacy settings and absence of obsolete controls. Add unit tests for threshold oscillation and reset on route switch.

**Acceptance** · Fixed-size export stays exact. No UI scaling, unexpected camera movement or alternating sharpness. Record the Stelvio forest and high pass plus Pflanzgarten and the GP start at every scale. Confirm the nine baseline captures agree on station, seed and camera on repeat runs. Keep scale fixed for visual A/B comparisons, then test automatic behavior independently.

### 02 · Route-specific placement and materials · 2–3 days

**Depends on** 01. Implement the smallest shared path needed for the two flagships. Use the current streaming and exclusion systems. Extend the schema as real placements require it.

- Add optional versioned per-preset files under `src/route/presets/scenery/` and a typed loader in `src/world/environment/`. Keep files below the top-level preset glob. Validate against the route fingerprint in `Landscape.ts`. Store source identifier, retrieval date, attribution, placement confidence and asset version.
- Define three records. Road sections use start and end metres, road class, paint and shoulder. Linear features use station interval, side, lateral offset, spacing and asset family. Landmarks use a geographic footprint or anchor, heading, elevation rule, exclusions and simplified model. Keep fields separate from ride physics and official surface runs.
- Use half-open station intervals, reject invalid overlaps and test lap wrap. Geographic objects use the existing route projection. Road furniture follows the smoothed and rounded `RoutePath`, with local `roadHalfWidth(d)`. Use actual rendered terrain height for ground contact. Check all nearby road legs at hairpins.
- Add a shared spatial index for building, path, sign, water, vegetation and landmark exclusions. Resolve in order of road and ride-critical signs, verified structures, ordinary footprints, gardens and vegetation. Suppress only the conflicting footprints. Preserve garden and herd exclusions when buildings load late.
- Prepare visible assets in `WorldScene.prepare`, stream later cells in bounded work slices and dispose meshes, textures and cached placements on route change. Use existing spatial batching and seeded placements. Missing, invalid or stale optional files fall back to the current world and emit a diagnostic.

**Acceptance** · Unit tests cover bad hashes, zero/negative lengths, missing assets, width transitions, switchbacks, duplicate placements and deterministic reloads. Test absent data with a fixture. Assert that routes outside the allowlist and imports retain the original renderer settings even when a shared style matches a flagship. All feature groups can be disabled per route.

- Refactor `RoadMesh.ts` and `surfaceTextures.ts`. Today `passAsphalt()` paints a dashed centreline into a 7 m tile. Narrow roads crop the texture and wider roads can repeat it. Give the surface metric UVs and calculate paint from distance along and across the actual road. Use a baked mask or a single shader pass to avoid a second full road draw.
- Support pass markings, edge-only track paint and concrete. Leave cobble and cycle-path treatments for item 10. Keep dash phase continuous across chunks and allow short transitions at width changes. Preserve existing surface boundaries from `src/route/presets.ts`. Keep fan messages and official signs separate.
- Add seeded wheel wear, patched asphalt and restrained edge grit. Preserve aggregate scale at 3, 4.5, 7 and 9 m. Check texture filtering at grazing angles.

**Road checks** · Cover chunk joins, width tapers and paint phase. Verify a 9 m circuit has no repeated edge paint. Preserve road width, grade and official surface boundaries. Keep new shader variants and assets local to opted-in routes and verify that loading an ordinary route after a flagship clears all overrides.

## 3. Flagship implementation

### 03 · Stelvio village and lower climb · 2–3 days

**Depends on** 02. Preserve OSM footprints, roof and height data. Extend the seeded rules in `buildings.ts`, shared textures in `surfaceTextures.ts`, 200 m building batches in `BuildingMesh.ts` and paths in `gardens.ts`. Give Prato varied plaster, timber, plinths, roof edges and entrances. Fit walls, yards and garden paths to the road. Use simpler silhouettes beyond the near cells.

**Acceptance** · At 0.18 km and through the village, adjacent façades vary consistently on reload. Doors meet the ground, gardens clear the lane and late building loads cannot duplicate planting. Confirm road signs, walls and numbered bends remain legible on the climb. Measure draw calls in the densest block.

### 04 · Stelvio forest and treeline · 3–4 days

**Depends on** 03. Reuse `GroundDetail.ts` and its 5 m placement slots, existing 96 m plant range, instancing, wind and fades. First redistribute candidates into irregular patches. Trial detailed blades within 20 m, current crossed cards farther out and ground tint for the far transition. Add shoulder-specific soil, ditches, low hedges, pasture fencing and breaks at driveways. Keep dense plants out of snow, exposed rock, water, foundations and turns with short sight lines.

**Acceptance** · Inspect the continuous approach to 8.10 km and the change in tree density through 16.14 km. Keep the rider visible in shade. Check canopy transitions, wind, planted gaps, tree contact and shadow motion at 3, 8 and 20 m/s. Seek backward and return to the same point. Reject visible tree swaps, grass on the road, uniform rows or shifting rocks. Profile overdraw before increasing instance limits.

### 05 · Stelvio upper pass and geology · 3–5 days

**Depends on** 04. Concentrate on the exposed upper road and 22.14 km high-pass stress case.

- Bake slope, aspect, drainage and broad rock variation into existing relief channels or a compact auxiliary texture. Match material scale and color between `TerrainMesh.ts`, `SkylineMesh.ts` and `alpineMaterials.ts`. Stage a denser ridge grid only where the input data supports better silhouettes. The 24 m near height grid cannot describe individual road cuts.
- Partition placement between `Forest.ts` outcrops and scanned rock, and `GroundDetail.ts` boulders. Share an exclusion map, align clusters to slope, bury rock bases and put finer scree below fractured faces. Reuse the local mineral palette on cuts, loose stone and walls. Reduce distant shadow casters before adding nearby geometry.
- Check every nearby road leg and the drone path when adding cut meshes. Maintain the road and terrain clearance tests through stacked switchbacks. Keep wall ends grounded with drainage and coping variation.

**Acceptance** · Rock should appear to break away from the adjacent slope. Remove regular boulder spacing, visible terrain seams and repetitive walls. Report color and shadow triangles separately. Ride the full climb including all intervening terrain, finish and restart. Log defects by distance before moving to circuit work.

### 5A · Stabilize both flagship rides

Profile the full HUD at the Stelvio treeline, Karussell and Hohe Acht. Recheck all nine previews after combining the changes. Inspect terrain streaming, forest updates, draw submission and GPU time separately.

- Use the two manifests’ `streaming` flag. Cache terrain grid heights, budget terrain and forest work in 0.9 ms slices, and skip rebuilding visible tree buffers for distant preload work. Simplify the tree panels beyond 310 m while retaining their textures, trunk positions and wind.
- Reduce the shadow map from 4096² to 2560² and the coverage width from 224 to 140 m. This preserves 5.47 cm per texel close to the rider. Check shorter shadow reach in motion, especially on descents and at low sun.
- React to repeated p99 misses as well as p95 in automatic resolution. Retain the full-window 1× floor and fixed export size. Verify cleanup on route changes.

**Review** · Apply the frame targets to each sample. Record long stalls and actual route distances. Repeat the three stress runs after the art changes. Keep continuous rides and thermal stability open until item 09.

### 5B · Second Stelvio visual pass

Use the available frame budget for local detail. Add street-facing balconies, entrances, paths and garden gates to the existing village footprints. Vary drainage and verge material along the climb. Add low thickets around woodland edges, slope-aligned rock shelves, downhill fragments and greater separation between distant ridges.

**Review** · Compare Prato, forest, treeline and high pass against step 5. Check lane and path clearance, slope contact, the drone path, backward seeks and route restarts. The [continuous climb review](../reports/stelvio-review/index.html) identified the work in 5C.

### 5C · Final Stelvio refinement

**Ready to start after 5B.** Use the [22 December findings](#stelvio-before-step-06--22-december-2026), [41 annotated views](../reports/stelvio-review/observations.json) and [frame measurements](../reports/stelvio-review/summary.json) from source digest `cdbd339d8833` as the baseline. Work from the shared working tree. The Git revision alone omits the uncommitted flagship work. Keep the original evidence intact and write new runs under `reports/stelvio-5c/<candidate>/`.

**Scope.** Put reusable behavior in the shared renderer behind the existing [scenery switches](../src/world/environment/Scenery.ts). Enable and validate it only where applicable on Stelvio and Nürburgring. Keep local placement decisions in [Stelvio’s manifest](../src/route/presets/scenery/stelvio.json). Preserve defaults for other presets and imports, fixed-size exports, route geometry and ride physics. Avoid distance checks for individual screenshots in shared renderer code.

#### 5C.1 · Shared performance improvements

- [x] **Start with the lap boundary.** Reproduce the [493 ms restart](../reports/stelvio-review/replay-24400/run.json) from 24,400 m. In `WorldScene.tick` and `TerrainMesh`, preload a bounded set of start tiles in small slices near the finish. Keep them through the lap change and release them on route change or disposal. Preserve the manual seek fallback. Verify terrain beneath the rider and 50 m ahead, the partner, weather and finish celebration. Measure both terrain calls in the crossing frame. **Done.** The crossing gap fell from 493 to 60 ms and terrain work from 401 to 1.5 ms. A manual seek still rebuilds synchronously.
- [x] **Prepare weather transitions.** In `WorldScene.prepare` and `Precipitation`, warm the snow material without making precipitation visible early. Replay from 18,630 m through the 19 km change and check the return to rain. Compare the first snowy frame, subsequent gaps and startup cost with the baseline. **Done.** The first snowy frame fell from 79 to 14.6 ms. Snow stays hidden until 19 km and rain returns after the restart.
- [x] **Check resource lifetime and intermittent stalls.** Compare tile, geometry and texture counts, heap and frame times over two warmed laps and after disposal. Separate first-use uploads from persistent growth. Inspect the eight missed windows listed above with CPU, draw, screenshot and power samples. All eight passed on isolated replay. Preserve forest detail until profiling identifies a repeatable cause. **Done.** Two laps on `f1173d5efce3` showed no persistent growth. Lap 1 passed every window that lap 0 missed. Six textures stay after disposal, all bounded caches from before 5C.

#### 5C.2 · Shared visual improvements

- [x] **Retaining walls and shoulders.** In `RoadsideMesh.ts`, `RoadMesh.ts` and `surfaceTextures.ts`, fit ends to the bank, vary stone courses and blend vertical shoulder cuts. Review 8.16–8.28, 12.96, 13.24, 16.76, 20.76 and 21.24 km. Check adjacent road legs, sign clearance and camera movement. Preserve the low parapet and view at 16.04 km. **Done.** Wall ends taper into the bank and courses vary. Hairpin banks spread where they clear the lower leg. Basins remain in the terrain inside 20.76 and 21.24 km.
- [x] **Foundations and access.** In `BuildingMesh.ts`, `buildings.ts` and `gardens.ts`, fit level landings and limit path slopes. Skip unsafe entrance details, preserve mapped footprints and reserve access before planting. Check 1.12, 6.36 and 10.52–10.60 km on first load, late building load and backward seek. **Done.** Landings, walk grades and street-side doors pass at all three places in the first-load [views](../reports/stelvio-5c/1acb6a041dc9/views), the streamed [climb frames](../reports/stelvio-5c/1acb6a041dc9/visual/frames) and the [backward-seek views](../reports/stelvio-5c/1acb6a041dc9/views-seek). Buildings match exactly after the seeks. 72 of 175 entrances stay suppressed because the floor sits more than 0.48 m above the ground.
- [x] **Rocks and terrain.** Match near-stone shading and grain to the uphill shelves in `GroundDetail.ts`, `Forest.ts` and `geology.ts`. Check grounding, road clearance and the transition at 18.64 km and above 20 km. Measure colour and shadow triangles separately before increasing mesh density. **Done.** Near stones use the shelf grain. Triangle counts are unchanged and high-pass GPU time rose by about 1.1 ms.

#### 5C.3 · Stelvio-specific refinement

- [x] Verify the building type, footprint and access at 22.08 km. Record the source and confidence. If access remains uncertain, leave it flagged and avoid inventing a road or relocating the building. **Done.** OSM way 292900736, `building=yes` only. Footprint confirmed, use and access unknown, left flagged.
- [x] Ground the summit buildings at 24.68–24.717 km with connected entrance areas and appropriate local details. Keep the arrival arch, pass sign, finish distance and sight lines intact. **Done.** Eight mapped OSM ways form paved walks. The arch, sign and finish distance are unchanged.
- [x] Inspect each flagged bend from the rider and drone cameras. Use local overrides only for defects that remain after the shared fixes. Record before and after views and any unresolved issues by distance. **Done.** No local overrides were needed. Remaining issues: the 13.24 km wall bands and the 20.76 and 21.24 km basins.

#### 5C exit checks before step 06

Use the [continuous review and replay commands](../scripts/flagship/README.md#continuous-stelvio-review). Record the candidate digest, date, hardware, power state, reviewer and evidence links here. Keep each box open until supported by measurements or reviewed images on the same candidate.

- [x] Run type checking, the world regression tests and both flagship Electron checks. Add coverage for restart versus manual seek, preload cleanup, weather preparation, slope clearance and unchanged fallback routes. **Done.** `1acb6a041dc9`: typecheck clean, 574 tests passed, both Electron checks passed. New tests cover restart reuse and cancellation, weather warm-up, landing clearance and the summit walks.
- [x] Repeat the continuous daylight capture separately from timing. Compare all flagged views, four Stelvio stations and approaches at 3, 8 and 20 m/s. Resolve distracting wall, entrance, rock and summit defects. Verify the finish and restart. **Done.** Film, 21 rider and drone views and nine motion clips on `1acb6a041dc9`. Finish and restart frames complete.
- [ ] Repeat the full Stelvio HUD ride for at least 30 minutes on the reference Mac at fixed 1440 × 847, 4× MSAA, with weather and partner active. After 10 s warm-up, require mean ≥ 30 fps, p95 ≤ 33.3 ms and p99 ≤ 50 ms in every 30 s window and the final overlapping window. Investigate every gap over 100 ms. Reject recurring stalls, missing tiles and persistent resource growth. Preserve the continuous result even if short replays pass. **Open.** Two laps on `f1173d5efce3` passed 113 of 125 blocks. Repeat on `1acb6a041dc9` on AC power with other workloads idle.
- [x] Recheck all nine flagship previews, both route sweeps and the route-switch lifecycle. Record the result here before opening step 06. A 5C pass permits Nürburgring work only. Expansion still requires all twelve checks in item 09. **Done.** Stelvio 4 of 4 previews and four Nürburgring reruns within targets. Both sweeps and the lifecycle passed on `1acb6a041dc9`.

### 06 · Nürburgring road and barriers · 3–4 days

**Depends on** 02 and a documented [5C pass](#5c-exit-checks-before-step-06). Reuse the same road, placement and exclusion systems.

- Verify public-road, event-access and race-track intervals using the curated way sequence and appropriate references. Start around Pflanzgarten at 19.76 km. Extend through the approach, apex and exit.
- Build instanced kerbs, multi-profile rails, posts and a simplified catch fence in `RoadsideMesh.ts`. Derive normals and grade from the same path as the road. Fade fine wires to a filtered pattern with distance. Replace overlapping generated rails using the shared exclusions.
- Audit from 250 m before to 250 m after each changed section where route length allows. Test at climbing speed and 15–20 m/s. Check both rider and drone views. Enable the verified road treatments only in the covered intervals.

**Acceptance** · At Pflanzgarten the track has no ordinary centre dashes, kerbs stay outside the rider line and fencing leaves signs visible. Preserve the existing 6 m width exception and the Karussell concrete interval. Run clips through consecutive bends to expose wire shimmer, duplicate rails and material seams.

### 07 · Nürburgring facilities, forest and full lap · 4–6 days

**Depends on** 06. Extend track-specific paint, kerbs, run-off, barriers, marshal points and fencing to verified sections. Use the existing width exception and concrete surface interval. Place a small set of distinctive pit and grandstand silhouettes near the GP circuit. Preserve the paddock return and lap closure. Reuse the forest layer for shaded approaches, with low cut grass at run-off edges and vegetation excluded from the track and safety zones. Keep banks grounded and grandstands recognizable at distance. Avoid sponsor graphics.

**Acceptance** · Ride the whole lap. Check the GP start, Fuchsröhre, Karussell, Hohe Acht and Pflanzgarten. The concrete trough reads differently from asphalt without changing the riding line. Defer true banking until the road cross-section, wheel contact, ghost, lean, camera and collision clearance can be validated together. Disable any kerb inside the swept rider envelope.

### 08 · Tune both routes under changing light · 2–3 days

**Depends on** 05 and 07. Replace the repeated sky streaks in `SkyDome.ts` with a reusable mipmapped cloud field. Pass cloud cover through `lighting.ts` and interpolate with the existing weather transition in `WorldScene.ts`. Keep fixed daylight deterministic. Avoid allocating textures on weather updates.

- Tune sun and hemisphere balance, shaded road brightness and distance desaturation. Use consistent color space before and after the renderer’s output transform. Preserve the gradient across the near terrain and the far ridge haze.
- Start with one sky pass, baked contact shadows and the existing filtered sun shadow. Inspect wire fencing, walls, dense trees and the rider in grazing light. Keep rain, fog, snow, bike lamps and night visibility functional.

**Acceptance** · Compare fixed morning, overcast noon, low sun, rain, fog, snow and night on both flagships across village, forest, high-pass and open-circuit segments. The sky responds to cover, road edges remain visible and ridges do not bleach out. No abrupt color jumps, cloud seams or repeated shader compilation during transitions. Revisit both entire routes after any shared material or lighting change.

### Mandatory flagship comparisons

| Preset ID | Preview stations in km | Route-specific check before enablement |
|---|---|---|
| stelvio | 0.18, 8.10, 16.14, 22.14 | Village access, soft verges, treeline variation and clustered scree. Stress the high road. |
| nurburgring | 0.18, 9.12, 16.86, 17.04, 19.76 | GP structures and forest circuit read differently. Correct kerb side, concrete and track paint survive the lap join. |

Capture all nine views at baseline and on the same candidate build. Record the approach in motion. Include the stretches between stations, the actual endpoints and the circuit lap join in the continuous review.

## 4. Joint acceptance gate

### 09 · Qualify both complete routes · 2–3 days for the first attempt

**Depends on** 01–08. Use the full Electron app with HUD on the reference Mac for ride and performance checks. Store results by build revision and route. Each cell begins **Pending**. Replace it with **Pass** or **Fail** and link the supporting evidence. Record the candidate revision, settings, test date, reviewer and issue references alongside the table.

| Criterion | Evidence required for each route | Stelvio | Nürburgring |
|---|---|---|---|
| 1 · Convincing throughout | Review a continuous start-to-finish ride, including transitions, approaches and finish or lap closure. Record a distance-indexed review with no unresolved distracting gaps, implausible structures or intrusions into the lane. | **Pass** · [Film review](../reports/qualification/d21e9cd94965/stelvio/index.html) | **Fail** · Q1 · [Film review](../reports/qualification/d21e9cd94965/nurburgring/index.html) |
| 2 · Consistent 30 fps | At fixed 1440 × 847 with native HUD, require mean ≥ 30 fps, p95 ≤ 33.3 ms and p99 ≤ 50 ms in every warmed station run and each 30 s section of the continuous ride. Include the worst-performing sections. No reduced-resolution substitutions. | **Fail** · Q2 · [Ride](../reports/qualification/d21e9cd94965/repeat/stelvio/index.html) · [Stations](../reports/qualification/d21e9cd94965/hud-ab) | **Fail** · Q2 · [Ride](../reports/qualification/d21e9cd94965/repeat/nurburgring/index.html) · [Stations](../reports/qualification/d21e9cd94965/hud-ab) |
| 3 · Stable scenery in motion | Review clips at 3, 8 and 20 m/s around tree transitions, fences, surfaces, steep cuts, adjacent bends and tile boundaries. No distracting popping, shimmer, crawling shadows, gaps or repeated stalls. | **Pass** · [8 m/s clips](../reports/qualification/d21e9cd94965/motion-8) | **Pass** · [8 m/s clips](../reports/qualification/d21e9cd94965/motion-8) |
| 4 · Convincing light and weather | Capture daylight, sunset and adverse weather on each route. Include rain and fog on the circuit, plus snow on the pass. Check transition clips, road readability, sign contrast and the night fallback. | **Fail** · Q3, Q4 · [Weather](../reports/qualification/d21e9cd94965/weather) | **Fail** · Q3, Q4 · [Weather](../reports/qualification/d21e9cd94965/weather) |
| 5 · Sustained stability | Run at least 30 continuous minutes per route with the HUD, weather and partner active. Repeat a stress section after warm-up. Maintain criterion 2, investigate every gap over 100 ms and rule out recurring stalls, progressive slowdown, persistent memory growth and missing tiles. | **Fail** · Q2 · [Ride](../reports/qualification/d21e9cd94965/repeat/stelvio/index.html) | **Fail** · Q2, Q5 · [Ride](../reports/qualification/d21e9cd94965/repeat/nurburgring/index.html) |
| 6 · Demonstrable visual improvement | Supply matched before/after screenshots and approach clips at every listed station. Document the visible gain at each station and confirm no material regression elsewhere. Compare at identical size, camera, route distance, seed and lighting inputs. | **Pass** · [Pairs](../reports/qualification/d21e9cd94965/pairs) · [Approaches](../reports/qualification/d21e9cd94965/approach-base) | **Pass** · [Pairs](../reports/qualification/d21e9cd94965/pairs) · [Approaches](../reports/qualification/d21e9cd94965/approach-base) |

**Attempt 1 · 22 December 2026.** Candidate `1311686`, source digest `d21e9cd94965`. Reviewer: Claude Code. The [step 09 results](#step-09-qualification--22-december-2026) list the settings, conditions and issues Q1–Q5. 5 of 12 cells passed at this attempt.

**Decision rule** · All twelve cells must pass on one revision to qualify the flagships. Keep the individual results and record fixes and repeat measurements on the final candidate. The owner waived step 09 as a rollout prerequisite for every step from 10 onwards.

## 5. Regional rollout

Retain the flagship overrides as reference configurations. Follow the remaining dependencies and record the route checks and regressions in section 6 for each change.

### 10 · Mosel transfer test, then regional road surfaces

**Enabled 23 December 2026 · Mosel, Flanders and Paris–Roubaix.** Final Mosel sign-off still needs the riverbank, vineyard and Cochem checks in 13–14. See step 12 for the Roubaix venue.

**Mosel.** Matched the preset against cached [curated OpenStreetMap ways](../scripts/curated-routes.json) with the distance and heading matcher in `scripts/gen-surface.py`. The [road sections](../src/route/presets/scenery/mosel.json) describe the preset trace. Widths and paint are illustrative. Some primary ways carry separate cycle paths or `bicycle=use_sidepath`, including 156176044 and 572900418. These sections do not establish which side path cyclists use. No route, elevation or official surface data was rebaked.

| Treatment | Station evidence |
|---|---|
| 3 m unmarked path | 8.20 km on way 613401154 and 23.00 km on 31358712. Keep short shared and service links unmarked. |
| Public asphalt | 0.18 km on 158530251 and 31.10 km on 572872592. Use 6 m with dashed centre and edge lines on wider roads, 4.5 m without paint on smaller streets. Fade paint within the 15 m width taper. |
| Town paving | 25,874.355–27,184.212 m on the path and 30,657.830–31,076.443 m through Cochem. The 31.00 km view shows the paving before the 31.10 km asphalt preview. |

**Regional paving.** The preset surface runs determine the material changes. The ribbon splits at the stored metres, including the direct cobbles-to-concrete change in Flanders. One seeded 7 × 8 m colour and height pair per route gives Mosel 62 lighter, close-set rows, Flanders 50 warmer rows and Paris–Roubaix 44 coarser rows with wider dirt joints and stronger wheel wear. Both maps use the same stone boundaries, mipmaps and anisotropic filtering. Relief fades at grazing angles. To roll back, disable `features.setts` in the relevant [manifest](../src/route/presets/scenery) or `features.road` for Mosel widths and paint. The other routes and imports keep their previous defaults.

**Review.** Working tree based on `f993b10`, source digest `4f1b7bd23f52`. [Rider and drone gallery](../reports/road-transfer/final/index.html) at 18 locations, including all 14 preview stations. [Reproduction steps](../scripts/flagship/README.md#step-10-road-transfer). Intel Iris Plus 645, on battery with concurrent work, fixed daylight, seed 30125, 1440 × 847, 4× MSAA, 4096 shadow map. These checks cover road appearance and placement only. They do not qualify sustained performance.

**Motion.** [Cochem at 20 m/s](../reports/road-transfer/final/fixed/candidate-mosel-31100-1-1.webm), [Kwaremont at 3 m/s](../reports/road-transfer/final/fixed/candidate-flanders-1700-1-1.webm) and [Hem at 8 m/s](../reports/road-transfer/final/fixed/candidate-paris-roubaix-8900-1-1.webm). All three live replays retained rider terrain. MediaRecorder truncated the recordings, so the linked clips use fixed 30 Hz steps. The [live Cochem run](../reports/road-transfer/final/motion-20/candidate-mosel-31100-1-1.json) had a 149 ms gap at 31.037 km while tests were running. It did not recur in the [unrecorded 31.02–31.18 km replay](../reports/road-transfer/final/unrecorded/candidate-mosel-31100-1-1.json) after 10 s of warm-up. That eight-second replay without the HUD averaged 60.0 fps, with 17.6 ms p95 and 17.9 ms maximum.

**Grazing angles.** [Frame samples](../reports/road-transfer/final/grazing) at 26.20, 1.70 and 8.90 km covered 60 frames at each of 3, 8 and 20 m/s per route. A 12 × 4 pixel patch followed the paving 18 m ahead, 0.85 m left of centre. The largest frame-to-frame change in mean brightness was 3.35 levels out of 255 on Mosel and 4.97 at Hem. Kwaremont reached 26.47 entering a [building shadow](../reports/road-transfer/final/views/candidate-flanders-1700-drone.jpg) around 1.725 km and stayed darker until 1.735 km. No repeated flashes in those samples. This spot check cannot exclude fine shimmer elsewhere.

**Regression checks.** TypeScript, [590 unit tests](../reports/road-transfer/final/unit.log), [20 Electron tests](../reports/road-transfer/final/e2e.log), three Python tests and dry runs for the three target routes and both flagships passed. Tests cover rails on both sides of each Mosel taper, terrain at the centre and variable edges, texture scale and every rendered surface boundary. The original Flanders indices and route fingerprints are unchanged.

### 11 · Oosterschelde crossing

**Enabled 23 December 2026.** The [N57 layout](../src/world/venues/layout.ts) follows [Hammen](https://www.openstreetmap.org/way/758115485), [Schaar](https://www.openstreetmap.org/way/383122139) and [Roompot](https://www.openstreetmap.org/way/854669601). The 62 mapped gate locations agree with the [barrier design](https://www.vliz.be/imisdocs/publications/ocrd/242069.pdf#page=139) at roughly 45 m intervals. The [parallel service road](https://www.rijkswaterstaat.nl/water/projectenoverzicht/oosterscheldekering-conserveren-schuiven) sits about 9 m to the rider’s right. No lamp spacing could be verified and [the mapped service bridge](https://www.openstreetmap.org/way/758116825) is tagged unlit. Omit street lamps. The 9 m deck level, gate elevations, finishes and rotor motion are illustrative. Height adjustments apply to the display path only.

| Channel | N57 deck (m) | First and last machinery axes (m) | Gates |
|---|---:|---:|---:|
| Hammen | 3,805–4,640 | 3,879.2–4,553.8 | 15 |
| Schaar | 5,400–6,291 | 5,485.5–6,204.5 | 16 |
| Roompot | 10,115–11,681 | 10,200.5–11,594 | 31 |

**Placement and rollback.** [Geometry tests](../tests/world/venues.test.ts) check full polygon containment for 65 machinery houses and five terminal buildings, sea level below the deck, clearance at the island and inland river height. The [22 turbines](../src/world/venues/turbines.ts) use mapped nodes, hub heights and rotor diameters or the difference between tip and hub heights. The [manifest](../src/route/presets/scenery/oosterschelde.json) controls `crossing`, `turbines` and `water` independently. Turning off `crossing` restores the generic buildings, road profile and shoulders. Mosel has a separate `water` switch. The water mask comes from the cover raster with a correction under the open spans.

**Review.** Working tree based on `f993b10`, source digest `3adad74c03f0`. The [rider and drone gallery](../reports/venues/final/index.html) shows seven N57 stations from 3.8 to 11.8 km, each with the sun ahead and behind, plus the Mosel riverbend at 23.00 km. The 4 km and 11 km signs sit above the parapet. [Reproduction steps](../scripts/flagship/README.md#steps-11-and-12).

**Depends on** the Mosel road transfer in 10. Verify barrier spans, service structures, lamp spacing and any turbine locations against available mapping. Use the same pier and tidal-band conventions as `BuildingMesh.ts`. Replace generic buildings only where a verified structure occupies the footprint. Existing packed building records lack stable OSM IDs. Match by checked polygon overlap or extend the bake with stable IDs before relying on them.

- Generate repeating span, gate, deck and parapet modules from surveyed anchors. Retain the current drivable road surface. Keep supports clear of the rider and stop terrain or grass appearing through the deck.
- Pass an explicit water weight from `Landscape.water()` through `TerrainMesh.ts` instead of inferring it from blue vertex color. Add filtered ripples, grazing-angle tint and a distance fade into `SkylineMesh.ts`. Preserve the existing sea-level rule and inland river elevations. Skip extra reflection passes.
- Let validated turbines share a distant mesh and an inexpensive rotor transform. Omit unverified placements. Check the kilometre signs against the parapet and lamp posts.

**Acceptance** · Gate structures appear at the verified spans. The 8 km island retains its unrelated buildings and vegetation. No floating piers, water uphill, rail intersections or hard water seam. Check the 4.2 and 11 km crossings with sun ahead and behind. Repeat the Mosel riverbend test to catch inland regressions.

### 12 · Paris–Roubaix finish

**Enabled 23 December 2026.** The [curated route](../scripts/curated-routes.json) ends its mapped approach at 50.6783542, 3.2047942. Its `finish_points` follow the [race trace](https://www.cyclingstage.com/paris-roubaix-2026/route-pr-2026/) through the first pass. The [track](../src/world/venues/velodrome.ts) shares the rounded rider path from 15,670 m to 15,994.047 m. The other bend closes the oval visually. The existing finish gantry, lap timing, trainer data and cobbled sectors keep their original distances.

**Placement and rollback.** Local coordinates follow the finish straight and the [stadium](https://www.openstreetmap.org/way/996518170), [infield](https://www.openstreetmap.org/way/974060621) and [Tribune Raymond Poulidor](https://www.openstreetmap.org/way/79822888) footprints. Only the matching grandstand is replaced. The concrete track uses a [6 m racing width and up to 15° banking](https://hdfterredevelos.fr/lieux-mythiques/). Seat colours, markings, rail panels and the undriven bend are illustrative. Disable `velodrome` in the [manifest](../src/route/presets/scenery/paris-roubaix.json) to restore the generic road ending and stand while retaining step 10 paving.

**Review.** The [same gallery](../reports/venues/final/index.html#track) covers 12 stations from 15,290 m to the endpoint. The [fixed 30 Hz replay](../reports/venues/final/finish/candidate-paris-roubaix-15280-1-1.webm) runs from 15,280 m to 15,994.047 m with no errors. The last cobbled run, 15,120–15,399 m, matches the mapped setts on Espace Charles Crupelandt. A 19 m cycleway link and asphalt service roads lead from there to the track at 15,670 m.

**Regression checks for 11 and 12.** TypeScript, [595 unit tests](../reports/venues/final/regression.log) and [20 Electron tests](../reports/venues/final/e2e.log) passed with one worker. The three Python tests and dry runs for Oosterschelde, Paris–Roubaix, Mosel and both flagships also passed. Unit tests keep both wheel lines on the banked track and confirm one celebration at the first Roubaix pass and another after a full lap. The Electron previews report 62 gates, 22 turbines and one finish at Oosterschelde, and one track and one finish at Roubaix. The Roubaix preview also runs through the lap restart and the ride summary.

**Depends on** 10. Use the existing curated route ending at the first finish-line pass. Reconcile the final way sequence, drawn bend path and velodrome footprint. Author the approach, track apron, infield, stands, rail and finish markings in local coordinates. Preserve the mapped cobbled sectors and make the transition to the track visible. Coordinate `FinishLine.ts` with the venue so there is one visible finish and one celebration.

**Acceptance** · Replay from before 15.3 km through the actual endpoint. The rider enters the venue, reaches the existing finish distance and transitions to summary correctly. The track is identifiable from the chase view. Check the approach from above, repeated laps where supported and any overlap with generic buildings. If the route and venue disagree, ship the road surface improvements separately and flag the geometry issue for review.

### 13 · Cultivated slopes, farms and lowland verges

**Enabled 23 December 2026 · Mosel, Chianti and Flanders parcels, Richmond Park parkland.** With step 14, this closes the Mosel vineyard, riverbank and Cochem checks left open in step 10.

**Parcels.** [`gen-parcels.py`](../scripts/gen-parcels.py) stages OpenStreetMap polygons within 1.5 km of each route. Only explicit tags assign a type. `landuse=vineyard` is a vineyard. `landuse=orchard` is an olive grove only with `trees=olive_trees` or `crop=olive*`, otherwise a generic orchard. `landuse=farmland` is a field. Everything else keeps the generic landscape. Rows follow the DEM fall line on slopes over 8 %, otherwise the parcel's long axis. Row direction and spacing are illustrative. Each package records the source, retrieval date, confidence and route hash. A stale hash or an invalid package drops only the parcels.

| Route | Parcels | Vineyard (ha) | Olive (ha) | Orchard (ha) | Field (ha) |
|---|---:|---:|---:|---:|---:|
| Mosel | 1,684 | 782.4 | — | 38.3 | 427.5 |
| Chianti | 264 | 615.6 | 37.9 | 173.4 | 12.5 |
| Flanders | 268 | — | — | 5.6 | 1,555.2 |

**Rendering.** `gen-relief.py` writes the parcel tint to a separate `<route>.parcels.jpg`. The landscape packages stay byte-identical. `parcelTint` in [`fields.ts`](../src/world/fields.ts) and `parcel_tint` in `world_inputs.py` share [60 fixture rows](../tests/world/parcel-tints.json). Near terrain draws filtered row stripes from a per-vertex row direction and strength. Stripes fade out as they approach pixel size and with the relief blend at 230–545 m, so the skyline keeps the parcel tint without rows.

Within 110 m, [instanced vine canopies and posts](../src/world/Vineyards.ts) sit on the same row lines and are sheared to the slope. They keep a 2.75 m headland inside the parcel and 3.75 m from the road edge, and avoid water, built-up cells and building footprints. Olive and orchard crowns use the forest instances at row spacing, at least 7 m from the road, out to 450–650 m. Generic trees and crop thinning skip parcel interiors.

**Parkland.** Richmond Park uses no additional data. Noise thins the woodland into clumps. Veteran oaks grow wider in open ground, and bracken tints the grass around them. Oak, chestnut and birch tints vary the canopy.

**Rollback.** Turn off `features.parcels` in the [manifest](../src/route/presets/scenery) to remove the parcel relief, row stripes, vines and groves together. Turn off `features.parkland` to restore Richmond's previous woodland. Imported routes have no manifest and keep their current environment.

**Review.** Baseline digest `3adad74c03f0`, the step 11–12 sources. Candidate digest `375e6cfc852d`. The [baseline and candidate gallery](../reports/cultivated/final/index.html) covers 31 locations in fixed daylight with the same settings as step 10. [Reproduction steps](../scripts/flagship/README.md#steps-13-and-14).

- Mosel 4.5 and 8.2 km and Chianti 15.15 km: near vines continue into the stripes at the 110 m limit. No vines cross the road, river or houses.
- Mosel 11.7 km and Chianti 5.65 km: orchard lattices fill their parcels without blank bands.
- Chianti 12 km: despite the preview's name, the nearest mapped vineyard is 212 m from the road and the nearest olive grove 1.9 km. Only distant parcel tint changes. The woodland there is generic.
- Mosel 23 km: no parcels adjoin the riverbend. Terrain and vegetation match the baseline, and only the riverside house takes the Mosel family.
- Flanders 4.3 and 7 km: field strips follow the parcels. The concrete edge stays clear, as no hedges or ditches were added.
- Richmond Park 4.5 and 6.5 km: clumped woodland, veteran oaks and bracken. The meadows stay open.

At Mosel 8.2 km, the [bench](../reports/cultivated/vines) measured 161 draw calls at p50 for the baseline and 164 for the candidate: the canopy, the posts and the canopy shadow. Both ran at 60 fps.

**Exceptions.** Near vines end at 110 m, and only stripes remain beyond. Grove crowns can appear abruptly at 450–650 m. Row directions are approximations. No hedges, ditches or farm access tracks were added in Flanders.

**Depends on** 10. Add staged agricultural polygons for the Mosel, Chianti and Flanders. The current Chianti package lacks a crop channel. General cropland data alone cannot distinguish vines from other crops. Verify type and boundaries before assigning vineyards, olive groves or orchards. Maintain a source manifest and use generic field tint where confidence is low.

- In `scripts/gen-world.py`, `gen-relief.py` and `world_inputs.py`, stage parcel boundaries and row direction from verified data or a documented slope-based approximation. Keep existing base landscape packages readable. Mirror shared tint rules in `fields.ts` and `landscapeBake.ts`.
- Blend nearby instanced posts, trellis strips and olive crowns into baked rows at distance. Use filtered row textures and vary parcel orientation to avoid shimmer. Clip to field polygons, intersecting roads, riverbanks, gardens and forest exclusions.
- Keep curated polygons optional for imports. Imported routes should retain their current environment when those data are absent.

**Acceptance** · Inspect Chianti at 12 km, Mosel at 8.2 and 23 km and Flanders at 7 km. Rows agree across the terrain and skyline boundary. No vines cross the river, roads or houses. Validate offline and in-app field tint against common fixtures. Check for replacement of nearby trees without blank bands. At Richmond Park 4.50 and 6.50 km vary canopy and grass while preserving open views. At Flanders 4.30 km keep the concrete edge clear of hedges, ditches and grass.

### 14 · Transfer mountain, weather and architectural treatments

**Enabled 23 December 2026 · Geology for Mont Ventoux, Col du Tourmalet and Sa Calobra, walls for Alpe d’Huez and Zoncolan, and building families on seven routes.**

**Geology.** Each style in [`profiles.json`](../src/world/environment/profiles.json) now sets where the Stelvio geology bake starts, the exposure band and the scree line. Alpine values are unchanged at 1,650 m, 1,760–2,450 m and 2,150 m. Pyrenean ridges move the scree line down to 2,000 m. The limestone style for Ventoux exposes rock from 1,150 m, fully at 1,650 m, with scree from 1,550 m. Outcrops, rubble and scree take the style's stone colour, so Ventoux is paler than Stelvio. Sa Calobra moves to a new `gorge` style: the Mediterranean profile with exposure from 40 m to 420 m and scree from 260 m. Chianti keeps the Mediterranean defaults. The gorge bake inputs match the Mediterranean ones, and a relief-only rebake reproduced the published package byte for byte.

**Walls and drainage.** Retaining walls on Alpe d’Huez and Zoncolan are cast in pours of 20–34 m, each with its own coping offset and tone. Drops beyond 2.6–3.2 m continue as a rock-fill embankment down to the toe. Walls taller than 1.8 m have weep holes every 5 m.

**Building families.** [`FAMILIES`](../src/world/buildings.ts) provides three facades and two roofs for each route:

- Flanders: Flemish brick.
- Paris–Roubaix: northern French brick.
- Mosel: render with sandstone dressings and slate.
- Chianti: stone and tile.
- Sa Calobra: Mallorcan render and marès.
- Tourmalet: stone and slate.
- Richmond Park: English brick and stucco.

Each building picks its facade and roof from its seed, so neighbours differ and reloads are stable. Churches and barns keep their regional treatment. Industrial, warehouse, sports, hangar and riding-hall tags get plain cladding without shutters, balconies or flowers, and are not counted as homes. Families reuse the existing doors, steps, garden paths and fences. No new near-rider props were added.

**Rollback.** Turn off `features.geology`, `features.walls` or `features.families` in the route's [manifest](../src/route/presets/scenery). Stelvio's geology inputs are unchanged and tested.

**Review.** The [same gallery](../reports/cultivated/final/index.html#mont-ventoux) covers Ventoux at 15 and 19.5 km, Tourmalet at 7.5 and 17.5 km, Sa Calobra at 2.5 and 6 km, Alpe d’Huez at 2.3 and 7 km, Zoncolan at 6 and 9 km, Grassina, Cochem, the Roubaix approach at 15.2 km and Prato as the reference.

- Ventoux: grey limestone shelves replace the brown boulders at the summit.
- Tourmalet: exposed ridges above the final hairpins, and stone and slate houses in Barèges.
- Sa Calobra: the change is subtle at these stations. Rock shows on the steepest slopes and the 6 km hairpin wall is fitted to the slope. The sea glimpse at 2.5 km is preserved.
- Walls: masonry over rock fill on both climbs.
- Settlements: Cochem has render, sandstone and slate, Grassina has stone with brown shutters, and the Roubaix approach is brick.
- Prato, Stelvio at 16.14 and 22.14 km, and the Nürburgring at 9.12 and 17.04 km: byte-identical to the baseline, so the shared geology, forest and terrain changes leave both flagships unchanged.

At Cochem, the densest family settlement, the [bench](../reports/cultivated/cochem) measured 200 draw calls at p50 for both the baseline and the candidate. Families change materials inside the existing merged cells.

**Exceptions.** One wall on Zoncolan at 6 km still ends in a square block, as in the baseline. The gorge treatment needs a closer review of the upper gorge than the two preview stations allow. Atmospheric depth over water was checked only at Sa Calobra. No summit silhouettes were added at Ventoux, because no verified anchors exist. Late building loads were not replayed separately.

**Regression checks for 13 and 14.** TypeScript, [604 unit tests](../reports/cultivated/final/unit.log) and [20 Electron tests](../reports/cultivated/final/e2e.log) passed with one worker. The [four Python tests](../reports/cultivated/final/python.log) and [dry runs](../reports/cultivated/final/dry-run.log) for Mosel, Flanders, Chianti, Sa Calobra, Mont Ventoux, Tourmalet and both flagships also passed. [Unit tests](../tests/world/cultivated.test.ts) cover:

- parcel validation and the stale-hash fallback
- parcel lookup, edges and holes
- vine placement at Mosel 4.5 km: more than 200 pieces, all on row lines and inside the clearances
- manifest switches
- unchanged Stelvio geology inputs
- the gorge and Mediterranean bake inputs
- deterministic family choices and plain cladding for industrial tags

The debug overlay now reports vine pieces and posts. The Electron previews check that the row appears only on Chianti and Mosel. The first full Electron run failed at Chianti 12 km because it expected vines there. None lie within 110 m, so the check now tests for the row only.

After rebasing onto `5975339` with the Q1, Q3 and Q4 fixes, TypeScript, [605 unit tests](../reports/cultivated/final/unit-rebased.log) and [20 Electron tests](../reports/cultivated/final/e2e-rebased.log) passed again. Mosel 8.2 and 31.1 km and Chianti 15.15 km [rendered again](../reports/cultivated/final/rebased). Under 0.9 % of pixels changed by more than 16 levels, at crown edges and the rider's legs. Parcels, vines and buildings are unchanged.

**Depends on** 10. Apply the tested Stelvio geology model to the pale Ventoux summit, Tourmalet ridges and Sa Calobra limestone gorge. Separate the gorge profile from Chianti’s shared Mediterranean defaults. Adapt walls and drainage to Alpe d’Huez and Zoncolan. Check atmospheric depth over water and the shoreline after 11.

- Prepare small families for Flemish and northern French brick, Mosel riverside houses, Tuscan stone and tile, Mediterranean render and English park buildings. Preserve regional exceptions. Start with two roof and three facade treatments per family and reuse materials across a cell.
- Place thresholds, steps, low walls, paths, downpipes, shutters and planting near the rider only. Use pared-down window, roof and plinth shapes at distance. Ensure paths stop at the street and keep doors clear. Avoid generic houses in confirmed industrial and sporting sites.

**Acceptance** · Use Prato as a reference and compare Barèges, Cochem, Grassina and the Roubaix approach. Adjacent houses vary without changing on reload. Entrances reach ground, paths do not cross water, gardens clear the lane and replacement landmarks survive a late building load. Measure draw calls in the densest settlement.

### 15 · Review the remaining eleven routes

**Depends on** the applicable work in 10–14. Review each route continuously, then compare the 48 additional stations below. Record the revision, source confidence, image and clip locations, p95 and unresolved exceptions per route. Together with the nine flagship views these cover all 57 stations.

| Preset ID | Preview stations in km | Route-specific check before enablement |
|---|---|---|
| mosel | 0.18, 8.20, 23.00, 31.10 | Narrow path, vineyards, river and riverside street remain distinct. Preserve cobbled town sections. |
| oosterschelde | 0.18, 4.20, 8.00, 11.00 | Separate town, gate spans and open water. Check lamps, signs and low horizon. |
| paris-roubaix | 0.18, 2.00, 8.90, 15.30, 15.90 | Worn cobbles, sector exits and velodrome entry connect to the first finish crossing. |
| alpe-dhuez | 0.18, 2.30, 7.00, 10.70, 13.20 | Break long retaining walls into grounded sections. Keep numbered bends and resort approach clear. |
| zoncolan | 0.18, 2.60, 6.00, 9.00 | Preserve narrow road, deep forest shade, the steep cut and outside rail through the tight turn. |
| tourmalet | 0.18, 7.50, 13.00, 17.50 | Differentiate valley buildings, pasture and open pass. Space poles without cluttering bends. |
| mont-ventoux | 0.18, 7.00, 15.00, 19.50 | Transition from village to forest to pale scree. Add summit silhouettes only with verified anchors. |
| sa-calobra | 0.18, 2.50, 6.00, 9.00 | Preserve sea glimpses and distinguish exposed gorge walls from Mediterranean farmland. |
| chianti | 0.18, 6.00, 12.00, 18.50 | Farmhouses, olive crowns and vine rows follow confirmed parcels and the terrain. |
| flanders | 0.18, 1.70, 4.30, 7.00, 8.50 | Verify sett scale, concrete lane seams, hedges, farm access and all width tapers. |
| richmond-park | 0.18, 2.00, 4.50, 6.50, 10.82 | Keep meadows open, vary woodland age, protect animal clearances and avoid a visible lap reset. |

## 6. Verification and rollback

Apply this checklist during flagship qualification. Repeat it for each additional route and rerun the flagships for shared changes. Record outstanding checks separately from the owner override of 09.

| Test | Procedure | Pass condition |
|---|---|---|
| Geometry and data | Extend `tests/world/pilots.test.ts`, `terrainRoad.test.ts`, `roadside.test.ts` and `environment.test.ts`. Sample center, variable edges and join boundaries. | All route hashes, distances, gradients, surface runs, official hairpins, segments, finish and pacing remain intact. No intersections with new assets. |
| Bake and fallback | Use tiny Python fixtures plus TypeScript parity tests. Stage packages only for active routes. Test missing masks, old versions, stale hashes and offline imports. | Optional failure removes only the affected layer. Existing package and imported-route paths still load. Attribution is recorded. |
| Application | Extend `e2e/pilots.spec.ts` beyond asset requests to verify enabled feature counts and actual checkpoint. Exercise demo, practice, ghost, pause, lap, summary, screenshots and flyover. | No shader or context errors, blank world, false start, duplicate finish, hidden grade signs or export-size regressions. |
| Motion | Replay at 3, 8 and 20 m/s. Include a fast descent, adjacent legs of a hairpin, rewind, start near finish and repeated route switches. | No missing tiles, popping fences, boiling foliage, flickering wires or unstable shadows. |
| Sustained performance | Run at least 30 minutes on the reference Mac with HUD, weather and partner. Include Prato, forest and summit on Stelvio, and the GP complex, wooded bends and fast straights on the Nürburgring. Repeat the same loop and record power state, scales, resource counts and memory after warm-up. | Each segment passes the frame targets. No recurring long stalls or persistent growth over identical loops. Report lower-resolution experiments separately. They do not qualify. |

Run these existing checks from the repository root with project dependencies installed. The Python suite also needs the bake dependencies described in [scripts/README.md](../scripts/README.md).

```sh
npm run typecheck
npm test
python3 -m unittest discover -s scripts/tests -p 'test_*.py'
python3 scripts/gen-world.py --route stelvio nurburgring --dry-run
npm run e2e
```

For terrain changes, stage selected routes with `python3 scripts/gen-world.py --route stelvio nurburgring --force` and inspect the generated packages before using the existing publish workflow. The new scenery records need their own validation step in 02. Avoid regenerating elevation or surface data for visual-only work.

**Rollback** · Keep each route’s optional features independently switchable in the build configuration. Retain the previous assets until the new package passes. On a shader, data or placement regression disable that feature, restore the intersecting generic assets and rerun the affected preview, adjacent sections and fallback test. A single faulty landmark must never disable the entire mapped landscape. Store comparison evidence by revision outside the shipping app.
