// Switchback friends server: shared ghosts and a per-route leaderboard for a small group of
// friends. A Web-standard handler (Request in, Response out) over libSQL: deployed as a Vercel
// function on a Turso database (api/index.mjs), or run locally on a SQLite file (index.mjs).
//
// Auth: joining needs the server's invite code and returns a random bearer token. The server
// keeps only the token's SHA-256, so a leaked database holds no usable credentials.
// Each rider has at most one ghost per route: their fastest full lap. The leaderboard ranks them.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createPhoneRoutes, PHONE_SCHEMA } from './phone.mjs'

const MAX_BODY_BYTES = 512 * 1024 // a 6-hour ride's trace is about 40 KB
const MAX_SPEED_MS = 30 // between two trace entries (108 km/h): faster is not a ride
const LEADERBOARD_SIZE = 50
const MAX_RIDERS = 100 // a group of friends; stops one invite from filling the database
const ROUTE_KEY = /^[a-z0-9-]{1,64}$/
const RIDER_ID = /^[0-9a-f-]{36}$/

/**
 * Whether a trace's declared lap length fits the route key, which carries the length in 100 m
 * (`r138-…`, see `routeKey` in src/ride/ghost.ts). Without this a trace could claim a 1 m lap.
 * Rounding allows 50 m; 1 % more for a best lap ridden on a slightly different import of the route.
 */
export function fitsRouteKey(routeKey, routeLengthM) {
  const m = /^r(\d+)-/.exec(routeKey)
  if (!m || typeof routeLengthM !== 'number') return false
  const keyM = Number(m[1]) * 100
  return Math.abs(routeLengthM - keyM) <= 50 + keyM * 0.01
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS riders (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ghosts (
    route_key TEXT NOT NULL,
    rider_id TEXT NOT NULL,
    route_name TEXT NOT NULL,
    lap_s REAL NOT NULL,
    started_at INTEGER NOT NULL,
    trace TEXT NOT NULL,
    PRIMARY KEY (route_key, rider_id)
  );
  CREATE INDEX IF NOT EXISTS ghosts_by_lap ON ghosts (route_key, lap_s);
  ${PHONE_SCHEMA}
`

const sha256 = (s) => createHash('sha256').update(s).digest('hex')

/** Equal strings, compared in constant time (no timing hint about the invite code). */
const sameSecret = (a, b) => timingSafeEqual(Buffer.from(sha256(String(a))), Buffer.from(sha256(String(b))))

/**
 * A ghost trace's first-lap time in seconds of moving time, or null when the trace is malformed,
 * implausible or never finishes a lap. Same rule as `ghostLapTimeS` in src/ride/ghost.ts.
 */
export function lapTimeS(trace) {
  const t = trace
  if (!t || typeof t.routeLengthM !== 'number' || !(t.routeLengthM > 0) || typeof t.stepS !== 'number' || !(t.stepS > 0)) return null
  const d = t.distanceM
  if (!Array.isArray(d) || d.length < 2 || d.length > 20_000) return null
  for (let i = 0; i < d.length; i++) {
    if (typeof d[i] !== 'number' || !Number.isFinite(d[i])) return null
    if (i > 0 && (d[i] < d[i - 1] || d[i] - d[i - 1] > MAX_SPEED_MS * t.stepS)) return null
  }
  const lap = t.routeLengthM
  if (lap > d[d.length - 1]) return null
  let i = 1
  while (d[i] < lap) i++
  const span = d[i] - d[i - 1]
  return (i - 1 + (span > 0 ? (lap - d[i - 1]) / span : 1)) * t.stepS
}

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

/**
 * The request handler: `(request: Request) => Promise<Response>`. `db` is a libSQL client
 * (`@libsql/client`); the tables are created on the first request.
 */
export function createHandler({ db, inviteCode, maxRiders = MAX_RIDERS }) {
  if (!inviteCode) throw new Error('An invite code is required (SPINROAD_INVITE)')
  let ready = null
  const one = async (sql, ...args) => (await db.execute({ sql, args })).rows[0]
  const all = async (sql, ...args) => (await db.execute({ sql, args })).rows

  const authenticate = async (request) => {
    const m = /^Bearer ([A-Za-z0-9_-]{20,})$/.exec(request.headers.get('authorization') ?? '')
    const rider = m && await one('SELECT id, name FROM riders WHERE token_hash = ?', sha256(m[1]))
    if (!rider) throw new HttpError(401, 'Not signed in')
    return { id: rider.id, name: rider.name }
  }

  const phoneRoutes = createPhoneRoutes({ db, one, authenticate, readJson, hash: sha256, HttpError })

  const standing = async (routeKey, lapS) => ({
    rank: (await one('SELECT COUNT(*) + 1 AS rank FROM ghosts WHERE route_key = ? AND lap_s < ?', routeKey, lapS)).rank,
    of: (await one('SELECT COUNT(*) AS n FROM ghosts WHERE route_key = ?', routeKey)).n,
  })

  async function route(request) {
    ready ??= db.executeMultiple(SCHEMA).catch((e) => { ready = null; throw e })
    await ready
    const url = new URL(request.url)
    // On Vercel API requests reach one function, with the original path in `path`.
    const parts = (url.searchParams.get('path') ?? url.pathname).split('/').filter(Boolean)
    const pattern = `${request.method} /${parts.map((p, i) => (i === 2 && parts[1] === 'routes' ? ':key' : i === 4 ? ':id' : p)).join('/')}`
    const routeKey = parts[1] === 'routes' ? parts[2] : null
    if (routeKey !== null && !ROUTE_KEY.test(routeKey)) throw new HttpError(400, 'Bad route key')

    const companion = await phoneRoutes(request, url, pattern)
    if (companion) return companion

    switch (pattern) {
      case 'GET /health':
        return [200, { ok: true }]

      case 'POST /v1/riders': {
        const body = await readJson(request)
        if (!sameSecret(body.invite ?? '', inviteCode)) throw new HttpError(403, 'Wrong invite code')
        const name = String(body.name ?? '').trim().replace(/\s+/g, ' ')
        if (name.length < 1 || name.length > 40) throw new HttpError(400, 'Choose a name of 1 to 40 characters')
        const id = randomUUID()
        const token = randomBytes(32).toString('base64url')
        // The cap is checked in the same statement, so concurrent joins can't overshoot it.
        const { rowsAffected } = await db.execute({
          sql: 'INSERT INTO riders (id, name, token_hash, created_at) SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM riders) < ?',
          args: [id, name, sha256(token), Math.floor(Date.now() / 1000), maxRiders],
        })
        if (!rowsAffected) throw new HttpError(403, 'This friends server is full')
        return [201, { id, name, token }]
      }

      case 'GET /v1/me':
        return [200, await authenticate(request)]

      case 'DELETE /v1/me': { // leaving deletes the rider and all their ghosts
        const { id } = await authenticate(request)
        await db.batch([
          { sql: 'DELETE FROM ghosts WHERE rider_id = ?', args: [id] },
          { sql: 'DELETE FROM phone_sync WHERE rider_id = ?', args: [id] },
          { sql: 'DELETE FROM riders WHERE id = ?', args: [id] },
        ], 'write')
        return [204, null]
      }

      case 'GET /v1/routes/:key/leaderboard': {
        const me = await authenticate(request)
        const rows = await all(`
          SELECT g.rider_id, r.name, g.lap_s, g.started_at FROM ghosts g JOIN riders r ON r.id = g.rider_id
          WHERE route_key = ? ORDER BY g.lap_s, g.started_at LIMIT ${LEADERBOARD_SIZE}`, routeKey)
        const entries = rows.map((r) => ({ riderId: r.rider_id, name: r.name, lapS: r.lap_s, startedAt: r.started_at, me: r.rider_id === me.id }))
        return [200, { entries }]
      }

      case 'PUT /v1/routes/:key/ghost': {
        const me = await authenticate(request)
        const body = await readJson(request)
        const routeName = String(body.routeName ?? '').trim().slice(0, 120)
        const startedAt = Number(body.startedAt)
        if (!routeName || !Number.isInteger(startedAt) || startedAt <= 0) throw new HttpError(400, 'routeName and startedAt are required')
        const lapS = lapTimeS(body.trace)
        if (lapS === null) throw new HttpError(422, 'The ride has no full lap of the route')
        const { routeLengthM, stepS, distanceM } = body.trace
        if (!fitsRouteKey(routeKey, routeLengthM)) throw new HttpError(422, 'The ride is not the length of this route')
        // Only a faster lap replaces the rider's ghost (decided in SQL, so concurrent uploads can't undo it).
        await db.execute({
          sql: `INSERT INTO ghosts (route_key, rider_id, route_name, lap_s, started_at, trace) VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT (route_key, rider_id) DO UPDATE SET
                  route_name = excluded.route_name, lap_s = excluded.lap_s, started_at = excluded.started_at, trace = excluded.trace
                WHERE excluded.lap_s < ghosts.lap_s`,
          args: [routeKey, me.id, routeName, lapS, startedAt, JSON.stringify({ routeLengthM, stepS, distanceM })],
        })
        const best = await one('SELECT lap_s, started_at FROM ghosts WHERE route_key = ? AND rider_id = ?', routeKey, me.id)
        const kept = best.lap_s === lapS && best.started_at === startedAt
        return [200, { kept, lapS, bestS: best.lap_s, ...(await standing(routeKey, best.lap_s)) }]
      }

      case 'GET /v1/routes/:key/ghosts/:id': {
        await authenticate(request)
        const row = RIDER_ID.test(parts[4]) && await one(
          'SELECT g.lap_s, g.started_at, g.trace, r.name FROM ghosts g JOIN riders r ON r.id = g.rider_id WHERE route_key = ? AND rider_id = ?',
          routeKey, parts[4])
        if (!row) throw new HttpError(404, 'No ghost for that rider on this route')
        return [200, { name: row.name, lapS: row.lap_s, startedAt: row.started_at, trace: JSON.parse(row.trace) }]
      }

      default:
        throw new HttpError(404, 'Not found')
    }
  }

  return async (request) => {
    try {
      const [status, body, headers] = await route(request)
      return respond(status, body, headers)
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e)
      return respond(e instanceof HttpError ? e.status : 500, { error: e instanceof HttpError ? e.message : 'Server error' })
    }
  }
}

const respond = (status, body, extraHeaders) => {
  const headers = { 'Cache-Control': 'no-store', ...extraHeaders }
  return body === null ? new Response(null, { status, headers }) : Response.json(body, { status, headers })
}

async function readJson(request, maxBytes = MAX_BODY_BYTES) {
  if (Number(request.headers.get('content-length')) > maxBytes) throw new HttpError(413, 'Request too large')
  const reader = request.body?.getReader()
  const chunks = []
  let length = 0
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new HttpError(413, 'Request too large')
    }
    chunks.push(value)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  try {
    const body = JSON.parse(text)
    if (body && typeof body === 'object') return body
  } catch {}
  throw new HttpError(400, 'Expected a JSON object')
}
