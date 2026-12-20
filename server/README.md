# Switchback friends server

The friends server hosts the phone companion, shared ghosts and per-route leaderboards.
`app.mjs` is a Web-standard handler (`Request` → `Response`) on libSQL. Deploy it as a
**Vercel** function on a **Turso** database, or run it locally on a SQLite file.
How riders use it: [docs/RIDING.md](../docs/RIDING.md#friends-leaderboard).

## Run locally

```bash
cd server && npm ci
npm run build                   # phone companion at /
SPINROAD_INVITE=<code> npm start   # http://localhost:8787, database ./spinroad.db (PORT, SPINROAD_DB)
```

The app accepts plain `http` only for `localhost`; anywhere else the server must be `https`.

## Deploy (Vercel + Turso, both free at this scale)

1. **Database.** Sign up at [app.turso.tech](https://app.turso.tech) and create a database
   `spinroad-friends` (empty; the server creates its tables on the first request). On its page,
   copy the URL (`libsql://…`) and create a read-write token. (Or with the CLI:
   `curl -sSfL https://get.tur.so/install.sh | bash`, then `turso db create`, `turso db show --url`,
   `turso db tokens create`.)
2. **Project.** On vercel.com: **Add New → Project**, import this repository, set **Root
   Directory** to `server` and the **Framework Preset** to **Other**. Enable **Include source files
   outside of the Root Directory** so the build can read the shared desktop route and workout
   catalogues. `server/vercel.json` sets the build command and output directory. Existing projects
   with a dashboard override that skips the build should clear that override.
3. **Environment variables**, before you click Deploy:

   | Name | Value |
   |---|---|
   | `TURSO_DATABASE_URL` | the database URL (`libsql://…`) |
   | `TURSO_AUTH_TOKEN` | the token |
   | `SPINROAD_INVITE` | a code you make up and give your friends: anyone with it can join, so make it hard to guess (a few random words) |

   Variables only reach new deployments: added or changed later, **Redeploy** the latest
   deployment (Deployments → ⋯ → Redeploy). Without them the function stops on start and every
   request fails.
4. **Check** `/` opens the companion and `/health` answers `{"ok":true}` on the production domain.
5. **Share** the **production domain** (`https://<project>.vercel.app`, shown under Domains) and
   the invite code. Not a single deployment's address (`<project>-a1b2c3-<you>.vercel.app`):
   Vercel puts those behind a login, so the app can't reach them. Friends join under
   Settings → Friends leaderboard in the desktop app.

Changing the invite code only affects new riders; riders who joined keep their own token.
Rotating the Turso token: create a new one, update it in Vercel, redeploy, then
`turso db tokens invalidate spinroad-friends`.

## How it works

- **Auth**: joining needs the invite code and returns a random 256-bit bearer token. The server
  stores only its SHA-256; the app keeps it in the main process, encrypted with the Keychain
  (`safeStorage`), like the Strava tokens. Leaving deletes the rider and all their ghosts.
- **Sync**: after each real ride with a full lap, the app offers the fastest completed lap's ghost
  trace. The distance samples are at most 5 s apart and include the point at the finish.
  The trace carries distance and timing. Opening a route's leaderboard also offers
  your fastest local lap, so rides from before joining count. The server computes the lap time
  itself, rejects implausible traces (backwards, over 30 m/s), and keeps only each rider's fastest
  lap (decided in SQL, so concurrent uploads can't undo it).
- **Routes** are keyed by their start, finish and length (`routeKey` in `src/ride/ghost.ts`), not
  their name: renames keep the leaderboard, and friends importing the same GPX share one.
- **Files** include `app.mjs` (handler), `api/index.mjs` and `vercel.json` (Vercel routing),
  and `node.mjs` and `index.mjs` (local Node server). The tests in `tests/friends/` exercise an
  in-memory database.

| Endpoint | |
|---|---|
| `GET /health` | `{"ok":true}` |
| `POST /v1/riders` `{name, invite}` | join; returns `{id, name, token}` |
| `GET` / `DELETE /v1/me` | who am I / leave (deletes your ghosts) |
| `PUT /v1/routes/:key/ghost` `{routeName, startedAt, trace}` | offer a lap; `{kept, lapS, bestS, rank, of}` |
| `GET /v1/routes/:key/leaderboard` | top 50, fastest first |
| `GET /v1/routes/:key/ghosts/:riderId` | a rider's ghost trace to race |

## Phone companion

The production domain opens the public Routes and Training catalogues. The build reuses the
desktop presets and workouts and publishes compact elevation profiles and preview photos.

To see private History, join the friends server from Switchback on the Mac. Open
**Settings → Phone companion** and choose **Enable sync and pair phone**. Copy the pairing link
or enter the code on the companion's History tab. The one-time code expires after ten minutes.
Pairing a new phone replaces the previous phone session.

The Mac syncs saved ride summaries, workout results, checkpoint times and section results while
Switchback is open. **Include my imported routes** also syncs their names, distances and elevation
profiles. The phone copy excludes route coordinates, per-second sensor samples and ghost traces.
**Stop sync and remove phone history** deletes the server copy and revokes pairing. Leaving the
friends server also removes the synced history. The Mac keeps its local history.

The existing desktop bearer token authorizes history uploads. The phone uses a separate read-only
session cookie. History responses use `Cache-Control: no-store`. The current snapshot limit is
2 MiB. If a sync fails, the Mac retains its local data and shows an error with the **Sync now** action.
