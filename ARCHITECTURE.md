# Architecture

Switchback is a desktop app (Electron) whose renderer is a React + Three.js web app. Everything
runs locally, and every network call is optional: terrain tiles, OpenStreetMap and ESA WorldCover
for imported routes (offline, they ride in a procedural world), Open-Meteo weather, Strava. The
one backend is opt-in: a small friends server (`server/`) that shares ghosts and ranks laps per
route.

```mermaid
flowchart LR
  subgraph Hardware
    T[Smart trainer<br/>FTMS]
    S[Power / cadence /<br/>HR sensors]
  end

  subgraph Renderer["Renderer (React + Three.js)"]
    direction TB
    SRC["SensorSource<br/>BLE or demo"] --> DS[(DeviceStore)]
    DS --> ENG[RideEngine<br/>rAF loop]
    RS[(RouteStore)] --> ENG
    WX[(WeatherStore)] -->|wind| ENG
    ENG -->|speed model| RIDE[(RideStore)]
    ENG -->|1 Hz samples| MB[(MetricsBuffer)]
    ENG -->|1 Hz grade / ERG| SRC
    LAND[Landscape<br/>preset package or<br/>in-app bake] --> W
    ENG --> W[WorldScene<br/>terrain, forest, buildings,<br/>animals, road, rider]
    RIDE --> HUD[HUD, pause map,<br/>finish card]
    RIDE --> RADIO[Race radio<br/>director]
    MB --> SUM[Summary, FIT, history,<br/>flyover video, screenshots]
    SOC[Strava segments,<br/>friends leaderboards + ghosts]
    SUM --> BR[bridge.ts]
    RADIO --> BR
    SOC <--> BR
    LAND <-->|cache, land cover| BR
  end

  subgraph Main["Electron main"]
    IPC[IPC] --> FS[(userData:<br/>settings, rides,<br/>cache)]
    IPC --> STRAVA[Strava OAuth, upload,<br/>segments]
    IPC --> FRIENDS[Friends client<br/>token in Keychain]
    IPC --> TTS[Text-to-speech<br/>macOS say]
    IPC --> BT[Bluetooth<br/>device chooser]
    IPC --> LC[Land cover<br/>WorldCover blocks]
  end

  T <-->|Web Bluetooth| SRC
  S -->|Web Bluetooth| SRC
  BR <-->|preload| IPC
  BT -.->|device list| SRC
  METEO[(Open-Meteo)] -->|HTTPS| WX
  FRIENDS <-->|HTTPS| SRV[(Friends server<br/>Vercel + Turso)]
  TILES[(Terrarium tiles<br/>OpenStreetMap)] -->|HTTPS| LAND
  ESA[(ESA WorldCover<br/>GeoTIFFs)] -->|byte ranges| LC
```

Imported routes reach OpenStreetMap through Overpass for their road and buildings. The renderer
makes those requests itself; the main process only gives them an identifying user agent, which
Overpass requires. WorldCover's bucket sends no CORS headers, so the main process reads it.

## The ride loop

`RideEngine` (`src/ride/RideEngine.ts`) runs on `requestAnimationFrame`, about 60 times a second.
Each tick:

1. Reads power, cadence and heart rate from `DeviceStore`. Each expires independently after
   5 s. A fresh dedicated sensor takes priority, with trainer readings as fallback. Missing power
   contributes zero propulsion and is marked as unavailable in the FIT record.
2. Steps the speed with momentum (`stepSpeed`: `m·dv/dt = P/v − gravity − rolling − air`),
   including the live headwind along the road.
3. Decides whether the rider is moving (`autoPause.ts`). The clock starts with the first
   pedal stroke and stops when the rider stops.
4. Advances the rider along the route and renders the world. At the end of the route the rider
   crosses the finish line and starts the next lap.
5. Once a second: logs a sample to `MetricsBuffer` (summary, FIT, history) and commands the
   trainer: the route's grade 5 s ahead, smoothed, or the training's target power in ERG mode.

Chromium pauses rAF while the window is hidden, so a 250 ms timer ticks the engine whenever
no frame has run; the rider keeps pedalling with the window covered.

## The world

Every route rides in a mapped landscape: terrain heights on a grid along the road (24 m cells,
coarser on long routes), ESA WorldCover land cover (forest, grass, crops, bare rock, water), a
colour relief of the middle distance
and a skyline of real terrain to 35 km. Each route has a regional style
(`src/world/environment/profiles.json`) that picks the trees, rock, ground colours, road width
and building tradition. The world is made from the same public data in two places:

```mermaid
flowchart LR
  OSM[(OpenStreetMap<br/>Overpass)]
  DEM[(Terrarium<br/>terrain tiles)]
  WC[(ESA WorldCover)]

  subgraph Offline["Presets: baked offline (scripts/)"]
    GE[gen-elevation.py<br/>gen-surface.py]
    GW[gen-world.py<br/>landscape + relief]
    GB[gen-buildings.py]
    GS[gen-skyline.py]
  end

  subgraph InApp["Imported routes: made on the first ride"]
    LB[landscapeBake.ts]
    OB[osmBuildings.ts]
    SK[skyline.ts]
  end

  OSM --> GE & GB & OB
  DEM --> GE & GW & GS & LB & SK
  WC --> GW & LB
  GE & GW & GB & GS --> PKG[(src/route/presets/<br/>committed)]
  LB & OB & SK --> CACHE[(userData cache)]
  PKG & CACHE --> L[Landscape] --> WS[WorldScene]
```

`landscapeBake.ts` and `osmBuildings.ts` are ports of the Python scripts (same queries, grids
and footprint rules), so an imported route looks like a preset. Imported
routes wait up to 45 s for their buildings; if OpenStreetMap is slower, the ride starts without
them and they are kept for the next ride. Offline on a first ride, an imported route falls back
to the procedural world, as does any preset whose "Enhanced scenery" is switched off.

On top of the landscape, `WorldScene` places, by distance from the rider: forests (fir and
broadleaf impostors far off, 3D firs near), scanned rocks, buildings merged per 200 m cell,
grazing herds, birds, and the roadside (guard rails, walls, signs, kilometre posts, the finish
gantry). Vegetation sways on the GPU with the real wind.

## Layers

| Layer | Where | Responsibility |
|---|---|---|
| Sensors | `src/sensors/`, `src/ble/` | `SensorSource` interface with a BLE and a demo implementation. Pure parsers for FTMS, Cycling Power, CSC and Heart Rate. Remembered devices reconnect in the background. |
| Physics | `src/physics/` | Speed from power (Newton-Raphson on the power balance), momentum, wind, grade smoothing. |
| Route | `src/route/` | Presets baked offline (with their landscape, buildings and skyline), GPX import, OSM relation import, resampling, climbs and segments. |
| Ride | `src/ride/` | Engine, stores, auto-pause, summary (NP, power curve, zones), history, ghosts and lap ghosts, pacing, the pause screen's route map, crash recovery. |
| Training | `src/workout/` | Interval definitions, ERG targets, intensity nudges, results per effort, ramp FTP test. |
| World | `src/world/` | Three.js scene. Mapped landscapes (`Landscape.ts`, regional styles in `environment/`, the in-app bake in `landscapeBake.ts`), streamed terrain and skyline, forests and scanned rock, real buildings in regional styles (`buildings.ts`, `osmBuildings.ts`), grazing herds (deer, cows, sheep), birds, wind sway, sky and weather. The road: rounded tight bends (`roadBends.ts`), surfaces, roadside objects, the finish gantry and confetti. The rider: a sculpted head and hands (signed distance fields), cornering, lane pacing (`lanePacing.ts`) and the chase camera. |
| Output | `src/fit/`, `src/flyover/` | FIT encoder; 15 s portrait MP4 of the ride (WebCodecs + `mp4-muxer`). |
| Race radio | `src/radio/` | The team director: what to say and when, from the route, wind, pace partner and power; spoken with the main process's text-to-speech. |
| Weather | `src/weather/` | Current weather at the route from Open-Meteo: wind for the physics, rain and cloud for the world. |
| Strava, friends | `src/strava/`, `src/friends/` | Renderer side of the integrations: connection status, Strava segments along the route, friends leaderboards and ghosts. Everything goes through the main process. |
| Settings, support | `src/settings/`, `src/support/` | Rider and app settings; an in-memory diagnostics log the rider can copy into a bug report. |
| Main process | `electron/` | Window, Bluetooth chooser, file I/O and the response cache, Strava OAuth and upload, friends server client, text-to-speech, WorldCover block reads (`landcover.mjs`), the user agent on Overpass requests. |
| Friends server | `server/` | One Web-standard handler on libSQL: a Vercel function on Turso, or a local Node server on SQLite. Invite-code sign-up, hashed bearer tokens, best lap per rider and route. |

State lives in small `zustand` stores. Modules that hold logic are pure functions over plain
data, so they're unit-tested without a browser: 65 test files cover the parsers, physics,
routes, FIT, summary, training, radio, world placement, the landscape bake and the rider's
geometry.

## Decisions

### 1. Web Bluetooth inside Electron, not a native BLE library
One stack (TypeScript in the renderer) talks to the trainer, and the same code runs in Chrome.
The cost is that Electron has no device chooser: `main.js` intercepts `select-bluetooth-device`
and streams the device list to a React picker over IPC. On macOS the dev script starts
Electron through `open`. Otherwise macOS holds the terminal responsible for Bluetooth and
kills the app on its first scan.

### 2. Every input goes through `SensorSource`
Physics, HUD, FIT and history only read `DeviceStore`; none of them knows whether a trainer
or the demo source is active. That makes demo mode, the end-to-end test and the web demo
possible without hardware, and keeps the BLE code at the edge.

### 3. Grade control is a slew filter, not a closed loop
FTMS trainers don't report the grade they applied, so there's no measured value to close a
loop on. `PIDController` limits how fast the command changes (the "measured" value is our own
last command), aims at the grade 5 s ahead so the resistance arrives with the visual ramp,
and adds the wind's drag as equivalent grade. `TUNING.md` covers how to tune it on a trainer.

### 4. The rider stays at the origin; the world moves
Routes are tens of kilometres long, and float32 positions far from the origin make the road
and the rider jitter. The world group is translated under a rider fixed at (0, 0, 0). The
35 km skyline is drawn in its own pass with its own clipping planes, so depth precision
near the road isn't spent on mountains far away.

### 5. Streaming within a frame budget
Terrain tiles are built nearest-first within 4 ms per frame, and the road comes in 500 m
chunks. Forests, buildings and herds come and go in cells around the rider, with distant ones
faded in rather than popping. Roadside objects are placed by straight-line distance, not distance
along the route:
on a climb, the hairpins above are a kilometre ahead on the road but only a hundred metres
away on the hillside you can see.

### 6. A hand-written FIT encoder, checked by an independent decoder
The FIT file is what Strava and every training tool import, so it has to be right. The
encoder (`src/fit/`) writes only the messages a virtual ride needs. Tests decode its output
with `fit-file-parser`, a separate implementation, and check the CRCs.

### 7. Local-first data, written safely
Settings, history and caches are JSON files in `userData`, written to a temp file and renamed
over the old one; a damaged history file is moved aside, never overwritten. During a ride a
snapshot is saved every 30 s, so a crash costs at most 30 s of riding (`src/ride/recovery.ts`).

### 8. Secrets stay in the main process
Strava's client secret and tokens are encrypted with the macOS Keychain (`safeStorage`) and
never reach the renderer, which only sees connection status. OAuth uses a one-shot
`127.0.0.1` callback server. The friends server token is kept the same way; the server itself
stores only its SHA-256.

### 9. Preset routes are baked offline
`scripts/gen-elevation.py` turns OSM ways and terrain tiles into cleaned elevation profiles
(DEM noise on hairpins is otherwise ±50 %). `gen-world.py` (landscape and relief),
`gen-buildings.py`, `gen-surface.py` and `gen-skyline.py` add the world around them. All of it
is committed, so presets work offline and load instantly; only imported routes need the
network, and only on their first ride.

### 10. Imported routes get the presets' world, made in the app
Rather than a second, simpler world for imported routes, the bake scripts are ported to
TypeScript and run on the first ride (heights from Terrarium tiles, WorldCover blocks read by
byte range, buildings from Overpass in ~15 km stretches), then cached. The style follows the
route's region and altitude. The cost is a wait on the first ride: up to 45 s for buildings,
after which the ride starts without them rather than having them appear mid-ride.

### 11. The rider is paced along the lane, not the route
The drawn road rounds tight bends (on every route, presets and imports) and the rider rides a
lane off its centre, so in a hairpin the lane is much shorter than the route distance it
covers. Drawn at route distance, the rider crawled round every bend while the HUD showed full
speed. `LanePacing` maps route distance to lane position over an 80 m window, so the rider and
the ghost move at the ridden pace, and the chase camera swings round the rider on the same lane
and turns back towards them if they would leave the middle of the view.

## Testing

| Level | Command | What |
|---|---|---|
| Unit | `npm test` | Pure modules: parsers, physics, routes, FIT round-trip, summary, training, radio, recovery; world placement, the landscape bake, buildings, animals, road bends, lane pacing and the rider's geometry. |
| Types | `npm run typecheck` | Strict TypeScript over the app, tests and end-to-end tests. |
| End-to-end | `npm run e2e` | Builds the renderer and drives the real Electron app with Playwright: first launch, demo ride in the 3D world, summary; the Stelvio's landscape; and a ride from a preview checkpoint in each preset's mapped world, with its regional assets and the switch back to the procedural world. |
| Hardware | manual | Pairing, grade feel and reconnects on a Wahoo KICKR Core; Strava upload with a real account (see README). |

CI (`.github/workflows/ci.yml`) runs typecheck, unit and end-to-end tests on macOS for every
pull request.
