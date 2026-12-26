# Riding with Switchback

The full guide to the app. The [README](../README.md) has the overview and how to run it.

## First launch

A short setup: weight and units, pair your trainer, optionally Strava. Every step can be skipped.

## Home: routes and devices

Choose **Free ride** or **Training** at the top of Home. Pick a route from the library or use
**Import a route…** to bring in a GPX file or an OSM relation. When a GPX contains several tracks
or segments, choose one continuous section to ride. Imported routes can be renamed or removed
from their panel.

**Start ride** is beside the selected route. The panel includes the elevation profile, a calm-air
time estimate and device status. Paired devices are remembered and reconnect on their own. Each
reading expires independently after five seconds. The trainer supplies fresh watts if your
external power meter drops out. Switchback shows a power warning if it has no recent watts from
either device. With no trainer or power meter connected, **Scripted intervals** starts a demo ride
with simulated power. **I set the power** starts a demo with power controlled by the arrow keys
(↑/↓ = ±10 W, Shift = ±50 W). In Training, **Follow the training** starts a demo that follows
the workout targets.

At the top you ride under a finish gantry (ARRIVÉE, ARRIVO or FINISH, after the local
language): confetti, a card with your time, and a call from the race radio. You carry on from the
bottom for another lap; the ride ends when you end it.

Routes with a mapped world list **Preview** buttons (e.g. "Preview lower switchbacks") that start
a demo ride at that point.

### Plan a ride by time

Open **Plan a ride by time** in Free ride. Set your available minutes, steady power and time
in reserve. The route cards show the estimated finish at that power in calm conditions. Choose
a route from the start, plan a shorter approach to its finish, or plan onward from a saved
position. The ride ends at the planned point. Your actual time depends on how you ride, and the
power you enter is used for the estimate. The demo starts at that power.

### Continue a route

After saving a real free ride that ends partway along a route, select the route again and choose
**Continue from**. You start at the saved position and record a new activity. The route preview’s
**Show road covered** map highlights the stretches you’ve ridden across saved activities.
**Start from the beginning** starts a regular ride. A mid-route start counts toward road coverage
and the distance you ride goes into your history and FIT export. Full-lap records require a
continuous ride from the start.

## Trainings

**Training** offers twenty-four trainings (2 × 20 threshold, 4 × 5 VO2max, Seiler 4 × 8s, 30/15s,
over-unders, hard starts, a pyramid, sprints, race openers, 30-minute express sessions, a 2-hour
zone 2 ride, a recovery spin, …) with targets at your FTP (Settings), plus a
**Ramp FTP Test** (1-minute steps, +6 % FTP each; your FTP is 75 % of your best minute; the
result is saved with the ride in History, and one click on the summary or in History makes it
your FTP).

Pick one, then a route. In **ERG mode** (default, `E` toggles in the ride) the trainer holds each
target power; all-out sprints and ERG off ride the road's gradient. During a training, `-` / `+`
make every target 5 % easier / harder and `N` skips to the next step (in the ramp test: ends the
test). The summary and History show each effort's target against what you rode.

If you stop or slow right down in ERG (under 40 rpm for 2 s), the trainer eases off to a flat
road so you can get going again; ERG takes over after 3 s at 60 rpm or more. The HUD shows
**ERG paused** meanwhile.

After a training, **Next time** offers the same training 5 % easier, the same or 5 % harder,
suggested from how your efforts went, and the next one starts there (shown on the training,
with **Back to 100 %**). In ERG the trainer holds every target, so it never suggests harder on
its own: only you know how hard it felt.

## Pace partner

Free rides only (not trainings). It starts on **Past ride** for every route (your fastest lap there),
or pick another before you start.
You race one partner at a time.

- **Past ride**: a see-through **ghost** of one of your past rides on the same route (each ride
  keeps a distance trace and the finish time of its fastest completed lap).
- **Friends**: the route's leaderboard on your friends server, fastest lap per rider. The fastest
  rider is selected; click another row to race that rider's ghost instead. Needs joining a
  friends server first (below).
- **Target time** calculates power targets to reach your chosen lap time. The plan asks for
  more power on steeper sections and shows the estimated finish. With live
  time and weather enabled, the forecast wind at the route start is fixed for the plan and the
  whole ride. The preview says when it uses calm conditions. The HUD shows the power to hold
  and the ghost's gap.

The HUD shows the partner's name and how far ahead or behind you are.

With **None**, or no past ride on the route yet, you race yourself from lap 2 on: a ghost of your previous lap
starts at the line with you each time you go round.

## The ride

The clock starts with your first pedal stroke and pauses itself when you stop; it shows top left
(`T` hides it). Settings → **Ride display** picks what else shows: **Minimal** (power, speed, gradient
and heart rate), **Standard** (everything), or any mix of the single fields.
Move the mouse for the **Controls** button beside the time, or use `Space` pause · `Esc` end ·
`F` fullscreen · `D` debug overlay (raw readings, physics, commanded grade, fps).
Paused, the screen shows a map of the whole route, north up, with the part you've ridden in
orange and the hairpins numbered as on the signs.

The HUD shows W/kg, your power zone (from FTP), the ride's average power, calories (estimated
from your work, ~1 kcal per kJ), the share of the route's distance and climbing done and, with a
max heart rate set in Settings, your heart-rate zone. In a training, a compact interval panel
at the top shows the step's target, your power, the time left in the step and a gauge of your
power against the target, so the road ahead stays in view. The next steps are listed down the left,
with how many more follow and the training's time left in total. A 5 s countdown runs into and out of every effort,
and each finished effort's average power is shown (as bars once there
are several; the summary and History chart them too). The Mac's display stays awake during a ride.

## Summary and history

Totals, NP, training stress (TSS and IF at your FTP), power curve and time in heart-rate zones.
When 95 % of your best 20 minutes beats your FTP, the summary offers to raise it (never to lower
it). History charts **fitness** (your load over about six weeks), **fatigue** (the last week)
and **form** (fitness minus fatigue) from the TSS of your rides in Switchback. Upload to Strava (title and description
editable) or save the FIT file; nothing uploads to Strava on its own. Real rides are saved to
**History**, where you can also set and track a weekly goal. **Create video** renders a 15 s
portrait (1080×1920) flyover of the ride with your numbers as an MP4, on demand, in about half a minute. Strava's API only takes activity files, so
add the video to the activity yourself in the Strava app.

## Friends leaderboard

Race your friends' fastest laps, still solo: nobody rides live with you. One friend runs the
server ([server/README.md](../server/README.md)) and hands out its address and invite code.

- **Join** under Settings → Friends leaderboard: the server address (`https://…`), the name to
  show on the leaderboard, and the invite code. Joining needs the desktop app; the browser demo
  can't join. **Leave** deletes your name and ghosts from the server.
- **What's shared**: for each route, your fastest lap's time, date and distance over time. No
  power, heart rate or location.
- **When**: after each real ride (trainer or power meter, not demo mode) that covers a full lap of
  the route; the summary shows your rank, e.g. "2nd of 4". Opening a route's Friends leaderboard
  also shares your fastest earlier lap there, so rides from before you joined count.
- **Routes** are matched by start, finish and length, not name: a renamed route keeps its board,
  and friends who import the same GPX share one.

## Live time and weather

Settings, on by default. Sky and light follow the real sun at the route's location (dusk and a
moonlit night included), and the current weather there from Open-Meteo (route start rounded to
~1 km; no key) brings clouds, rain, snow, fog and wind. The wind along the road (half the 10 m
forecast speed, at rider height) changes your speed and is added to the trainer's gradient as the
equivalent drag. Offline or off: a clear morning, no wind.

## The world around the road

Every route is a **mapped landscape**: the real terrain and ESA WorldCover land cover put forests,
meadows, fields, bare rock and water where they are, in the region's style (firs and scanned rock
in the Alps, Mediterranean woods and limestone on Mallorca and in Provence, farmland in Flanders
and Zeeland). The **buildings** within 220 m of the road come from OpenStreetMap and are built in
the local tradition: chalets, Flemish brick, ochre and terracotta, London stock brick. Herds graze
in the open meadows (red deer in Richmond Park, cows on Alpine pastures, sheep in Provence, Tuscany
and Mallorca) and look up as you pass; birds cross the road; trees and grass bend in the live wind.
Imported routes get the same world on their first ride in the desktop app (downloading heights,
land cover and buildings, then cached); offline, they ride in the procedural world.

Roadside detail is derived from the route itself: guard rails on the outside of hairpins and
tight bends, low stone walls where the ground drops away, kilometre posts (on climbs, cyclist
signs with the distance to the summit and the next kilometre's gradient), numbered hairpin signs
("Virage 21" … "1" on Alpe d'Huez, "Tornante 48" on the Stelvio; French or Italian from the
location), a summit sign, town signs from the route's subtitle, painted cheers on the steep
parts, and grass, flowers and boulders within 20 m of the road.

Beyond the streamed terrain, a **skyline** of real terrain reaches 35 km past the route
(AWS Open Data terrain tiles, 400 m grid), drawn in its own pass behind the near world and hazed
with distance. Presets ship with it baked ([scripts/README.md](../scripts/README.md)); imported
routes download it once and keep it in the cache, or ride without it offline.

## Calibration

Devices → Smart trainer → **Calibrate (spin-down)** runs an FTMS spin-down (op `0x13`, progress
from Fitness Machine Status `0x2ADA`). Offered when the trainer's feature flags allow it; mainly
useful for wheel-on trainers.

## Support

Settings → **Copy diagnostics** copies a plain-text report (versions, settings, device states,
the last 300 events: connections, warnings, errors, messages) for bug reports. Settings →
**About, privacy and licences** lists supported devices, what goes over the network, a health
notice and third-party licences.
