<h1 align="center">Switchback</h1>

<p align="center">
  <b>Indoor cycling on real mountain roads.</b><br>
  Pair a smart trainer and climb the Stelvio, Alpe d'Huez or Sa Calobra, rebuilt in 3D from<br>
  OpenStreetMap, terrain and land-cover data. A desktop app for macOS, with a browser demo that needs no hardware.
</p>

<p align="center">
  <a href="https://flo-sonic.github.io/flow-rider/">
    <picture>
      <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/media/hero-dark-small.webp">
      <source media="(max-width: 600px)" srcset="docs/media/hero-light-small.webp">
      <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.webp">
      <img src="docs/media/hero-light.webp" width="880" alt="Switchback: forest and meadows on the Stelvio, the cobbles and brick houses of the Oude Kwaremont, racing a ghost on Alpe d'Huez, an ERG training on Sa Calobra, the finish line at Alpe d'Huez and snow at dusk on Mont Ventoux">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://flo-sonic.github.io/flow-rider/"><b>Try it in your browser</b></a>
  &nbsp;·&nbsp;
  <a href="ARCHITECTURE.md">Architecture</a>
  <br><br>
  <a href="https://github.com/flo-sonic/flow-rider/actions/workflows/ci.yml"><img src="https://github.com/flo-sonic/flow-rider/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

## What it does

**Riding**
- **Real routes in 3D**: thirteen presets, including Alpine climbs, the Nürburgring, the Mosel
  Cycle Path and the Paris–Roubaix finale. You can also import any GPX file or OSM relation.
- **Smart-trainer control** over Bluetooth (FTMS): resistance follows the gradient 5 s ahead,
  plus power meters, cadence sensors and heart-rate straps that reconnect on their own.
- **A speed model**: your watts, weight, position, the slope and the live wind decide your speed,
  with momentum when you stop pedalling.
- **Structured trainings**: twenty-four sessions, from a recovery spin and 30-minute express
  sessions to Seiler 4 × 8s, hard starts and over-unders, plus a ramp FTP test. ERG mode, an
  compact interval panel with your power against the target, the next steps down the side, 5 s countdowns into
  every effort, and an easier/harder nudge mid-session. ERG eases off when you stall or stop, so
  you can get going again.
- **Pace partner**: race a see-through ghost of your fastest past ride on the route (the default),
  a friend's, or a plan for a target time. On a loop, from lap 2 on, a ghost of your last lap
  rides with you.
- **A finish line**: a gantry at the top (ARRIVÉE, ARRIVO or FINISH), confetti as you cross it and
  a card with your time; the ride carries on into the next lap.
- **A map on the pause screen**: the whole route, north up, with the part you've ridden in orange
  and the hairpins numbered as on the signs.
- **Friends leaderboard**: race your friends' fastest laps on each route. Still solo, nothing is
  live: a tiny server shares ghosts and ranks them ([Friends server](#friends-server)).
- **Strava segments** timed on the route: built-in segments on the big climbs and your starred
  segments, with your PR and the KOM / QOM to beat.

**The world**
- **Mapped landscapes on every route**: real terrain heights and ESA WorldCover land cover put the
  forests, meadows, fields, rock and water where they really are, with retaining walls and earth
  banks along the road, a baked colour relief of the middle distance and a 35 km skyline of real
  terrain. Each region has its own look: firs and scanned rock in the Alps, Mediterranean woods
  and limestone on Mallorca, farmland in Flanders. The presets ship theirs; an imported route
  gets its own, buildings included, on its first ride in the desktop app.
- **Real buildings** within 220 m of the road from OpenStreetMap, in the region's tradition:
  chalets in the Alps, Flemish brick, ochre and terracotta in Provence, Tuscany and Mallorca,
  London stock brick in Richmond.
- **A living landscape**: trees and grass bend in the real wind, birds cross the road, and the
  animals of the place graze beside it: red deer in Richmond Park, cows on Alpine pastures,
  sheep in Provence.
- **Live sun and weather** at the route's real location: dusk, night, rain, snow, fog and wind.
- **Real road surfaces** from OpenStreetMap: the cobbles of the Oude Kwaremont, Paterberg and
  Koppenberg, and concrete slabs where the road has them.
- **Roadside detail generated from the route**: guard rails on hairpins, numbered hairpin signs,
  kilometre posts and town signs.
- **A rider that looks and moves like one**: a sculpted face, muscles, road shoes and hands that
  grip the hoods, the drops and the bottle. The rider leans and eases through bends, gets out of
  the saddle on hard surges, and the bike pitches with the slope. Ghosts corner the same way.
- **Race radio**: a team director calls out climbs, gaps, wind and when to eat.

**After the ride**
- **Summary** with normalized power, TSS, power curve, heart-rate zones and per-effort results;
  it offers a higher FTP when your best 20 minutes show one, and after a training, how hard to
  make it next time.
- **Training load**: fitness, fatigue and form in History, from each ride's TSS.
- **FIT export and Strava upload** (OAuth; secrets kept in the macOS Keychain).
- **Ride screenshots and a 15 s portrait flyover video** for the Strava activity: six screenshots
  are taken as you ride (S takes more), the video is rendered on demand.
- **History by week**: a 12-week chart in time, distance or climbing, and each week's totals with
  the change from the week before.
- **Weekly goals** by distance, climbing or time, with the progress coloured by power zone.
- **Crash recovery**: an unfinished ride is saved every 30 s and offered back on the next launch.
- **Dark and light themes**; rides stay dark, since the HUD is glass over the 3D world.

## How it's built

Electron + React + Three.js + Web Bluetooth, in strict TypeScript. Riding runs locally and every
network call is optional; the one backend is the opt-in friends server (a Vercel function on Turso).

- **Every input goes through one `SensorSource` interface**: the physics, HUD and FIT export never
  know whether a trainer or the demo is riding. That's why the browser demo and the end-to-end
  test need no hardware.
- **A 60 fps ride loop** with a once-a-second control path to the trainer (a slew-limited grade
  command, since trainers don't report the grade they applied).
- **A world that streams**: the rider stays at the origin to keep float precision, terrain builds
  within a 4 ms per-frame budget, and the far skyline is drawn in its own depth pass.
- **One world pipeline, run twice**: Python scripts bake each preset's landscape, relief,
  buildings and skyline offline from public data (Terrarium heights, ESA WorldCover,
  OpenStreetMap), and the app makes an imported route's on its first ride with TypeScript ports
  of the same scripts, then caches it.
- **A hand-written FIT encoder**, checked against an independent decoder.
- **Tests**: 480+ unit tests on the pure modules (BLE parsers, physics, routes, FIT, training,
  radio, world placement and the landscape bake), Playwright end-to-end tests in the real
  Electron app (a demo ride, and a ride in each preset's mapped world), and CI on macOS for
  every pull request.

[ARCHITECTURE.md](ARCHITECTURE.md) has the data-flow diagram and the design decisions behind it.

## Browser demo

`npx vite build` produces a static site (`dist/`) that runs the same renderer without Electron.
GitHub Pages publishes it from `main` (`.github/workflows/pages.yml`). Demo rides, trainings,
the 3D world and the summary all work; settings and history stay in the browser's storage. In
Chrome you can also try pairing a trainer over Web Bluetooth. Strava upload, saving files, the
race radio's macOS voices and the mapped world of an imported route (its land cover is read by
the main process) need the desktop app.

## Run

```bash
npm install
npm run dev        # Vite + Electron window
npm test           # vitest: parsers, physics, routes, FIT, training, world
npm run typecheck
npm run e2e        # Playwright drives the Electron app: a demo ride, every mapped world
npx vite build     # the web demo alone (dist/, any static host)
npm run build      # vite build + electron-builder (.dmg in release/)
```

Requires Node 22.12+ and macOS 13+. Demo mode needs no hardware.

**Bluetooth in development.** `npm run dev` starts Electron through `open` (see
`scripts/dev-electron.mjs`), not as a child of your terminal: macOS would otherwise hold the
terminal responsible for Electron's Bluetooth use and kill the app on the first scan. The first
time you pair, macOS asks whether **Electron** may use Bluetooth (the packaged app asks for
**Switchback**). If you declined, re-enable it in System Settings → Privacy & Security → Bluetooth.
If `npm run dev` reports that Electron failed to install, run `node node_modules/electron/install.js`.

## Riding

1. **First launch**: a short setup (weight, units, trainer, optionally Strava); every step can be skipped.
2. **Home**: pick a free ride or one of the trainings, then a route (a preset, or import a GPX file
   or OSM relation). Free rides have a **pace partner**: by default a ghost of your fastest past
   ride on the route, or a friend's ghost from the leaderboard, or a target time, or none.
3. **Ride**: the clock starts with your first pedal stroke. `Space` pause (with the route map) ·
   `Esc` end · `F` fullscreen · `T` hides the clock. At the top you cross the finish line and
   carry on into the next lap.
4. **Summary**: power curve, zones and efforts; upload to Strava, save the FIT file or render a
   flyover video. Real rides go to **History**.

The full guide, with trainings, the HUD, weather, calibration and the friends leaderboard:
[docs/RIDING.md](docs/RIDING.md).

## Strava

Switchback uses Strava's standard OAuth 2.0 sign-in (the same flow Zwift uses) with **your own**
Strava API application: create one at <https://www.strava.com/settings/api> (any name and
website, Authorization Callback Domain `localhost`), then enter its Client ID and Client Secret
under Settings → Strava (or in the prompt after a ride) and approve uploads in the browser.
The secret and tokens are kept in the main process, encrypted with the macOS Keychain
(`safeStorage`); access tokens refresh automatically.

Each upload is what Zwift sends: the ride's FIT file (virtual ride, GPS track, power, heart
rate, cadence, speed, elevation, lap and session totals), flagged as a trainer ride and titled
"Switchback - <route>", with an `external_id` so the same ride cannot be uploaded twice.

## Phone companion

The friends server's homepage lets you browse all preset routes and workouts from a phone.
Pair from **Settings → Phone companion** on the Mac to see private ride history, workout results,
and section efforts. [Setup and deployment](server/README.md#phone-companion).

## Friends server

The one backend, and opt-in: friends race each other's ghosts on a leaderboard per route. A
Web-standard handler on libSQL in `server/`, deployed as a Vercel function on a Turso database
(both free at this scale), with invite-code sign-up and hashed bearer tokens. Deploying it and how
it works: [server/README.md](server/README.md).

## Preset routes

Built once, offline, from OpenStreetMap roads and buildings, terrain elevation and ESA WorldCover
land cover, and committed with their landscape, buildings and skyline
(how: [scripts/README.md](scripts/README.md)).

| Preset | Distance | Gain | Real-world reference |
|---|---|---|---|
| Alpe d'Huez (D211) | 13.9 km | ~1110 m | 13.8 km, ~1120 m |
| Mont Ventoux from Bédoin (D974) | 21.3 km | ~1585 m | 21.5 km, ~1610 m |
| Stelvio from Prato (SS38) | 24.7 km | ~1875 m | 24.3 km, ~1840 m |
| Oosterscheldekering (N57), flat | 16.5 km | ~55 m | storm-surge barrier, sea level |
| Chiantigiana (SR222), rolling | 20.2 km | ~360 m | Grassina → Greve in Chianti |
| Sa Calobra (Ma-2141), Mallorca | 10.0 km | ~750 m | Strava "Sa Calobra": 10.2 km |
| Col du Tourmalet from Luz (D918) | 18.7 km | ~1390 m | Strava: 18.8 km, 1388 m |
| Monte Zoncolan from Ovaro | 9.8 km | ~1195 m | 10.1 km, ~1210 m, ramps over 20 % |
| Flemish Ardennes: Oude Kwaremont, Paterberg, Koppenberg | 9.0 km | ~180 m | Tour of Flanders cobbles |
| Richmond Park, anticlockwise lap | 10.9 km | ~90 m | Strava lap: 10.9 km |
| Nürburgring, Rad am Ring lap | 26.1 km | ~520 m | [GP circuit and Nordschleife](https://www.outdooractive.com/en/route/road-cycling/eifel/rad-am-ring-24h-bike-race/32031356/) |
| Mosel Cycle Path, Bullay → Cochem | 31.5 km | ~185 m | [Mosel Cycle Path, stage 8](https://www.visitmosel.de/en/tour/mosel-cycle-path-section-8-from-bullay-to-cochem) |
| Paris–Roubaix Finale | 16.0 km | ~40 m | [Carrefour de l’Arbre → André-Pétrieux velodrome](https://www.cyclingstage.com/paris-roubaix-2026/route-pr-2026/) |

Roads and buildings © OpenStreetMap contributors (ODbL). Elevation: AWS Open Data terrain tiles.
Land cover: © ESA WorldCover project 2021, contains modified Copernicus Sentinel data (2021)
processed by the ESA WorldCover consortium (CC BY 4.0). Rock and fir models: Poly Haven (CC0).

## Manual checks (not automated)

- **Strava upload** with a real account (OAuth consent, upload, activity page). Automated
  gates: the FIT decode round-trip and CRC tests in `tests/fit/`, and the OAuth/upload client
  against a fake Strava API in `tests/strava/`.
- **KICKR Core**: pairing, FTMS power/cadence, grade changes felt on a climb, reconnect after
  power-cycling the trainer mid-ride (30 s window). Tune the PID per `TUNING.md`.
