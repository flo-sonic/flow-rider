# Switchback friends server

A tiny backend for a group of friends: shared ghosts and a leaderboard per route. Still solo
riding: nothing is live. `app.mjs` is one Web-standard handler (`Request` → `Response`) on libSQL:
deployed as a **Vercel** function on a **Turso** database, or run locally on a SQLite file.
How riders use it: [docs/RIDING.md](../docs/RIDING.md#friends-leaderboard).

## Run locally

```bash
cd server && npm install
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
   Directory** to `server` and the **Framework Preset** to **Other**; leave the build settings
   empty. (The `server` folder only shows up once it's on the branch Vercel imports, normally `main`.)
3. **Environment variables**, before you click Deploy:

   | Name | Value |
   |---|---|
   | `TURSO_DATABASE_URL` | the database URL (`libsql://…`) |
   | `TURSO_AUTH_TOKEN` | the token |
   | `SPINROAD_INVITE` | a code you make up and give your friends: anyone with it can join, so make it hard to guess (a few random words) |

   Variables only reach new deployments: added or changed later, **Redeploy** the latest
   deployment (Deployments → ⋯ → Redeploy). Without them the function stops on start and every
   request fails.
4. **Check** `https://<project>.vercel.app/health` answers `{"ok":true}`.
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
- **Files**: `app.mjs` (handler), `api/index.mjs` + `vercel.json` (Vercel: every path is rewritten
  to the one function), `node.mjs` + `index.mjs` (local Node server). Tests: `tests/friends/`
  runs the app's client against a real in-memory server.

| Endpoint | |
|---|---|
| `GET /health` | `{"ok":true}` |
| `POST /v1/riders` `{name, invite}` | join; returns `{id, name, token}` |
| `GET` / `DELETE /v1/me` | who am I / leave (deletes your ghosts) |
| `PUT /v1/routes/:key/ghost` `{routeName, startedAt, trace}` | offer a lap; `{kept, lapS, bestS, rank, of}` |
| `GET /v1/routes/:key/leaderboard` | top 50, fastest first |
| `GET /v1/routes/:key/ghosts/:riderId` | a rider's ghost trace to race |
