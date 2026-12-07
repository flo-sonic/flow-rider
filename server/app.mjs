// Spinroad friends server: shared ghosts and a per-route leaderboard for a small group of
// friends. Plain Node (http + sqlite), no dependencies.
//
// Auth: joining needs the server's invite code and returns a random bearer token. The server
// keeps only the token's SHA-256, so a leaked database holds no usable credentials.
// Each rider has at most one ghost per route: their fastest full lap. The leaderboard ranks them.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'

const MAX_BODY_BYTES = 512 * 1024 // a 6-hour ride's trace is about 40 KB
const MAX_SPEED_MS = 30 // between two trace entries (108 km/h): faster is not a ride
const LEADERBOARD_SIZE = 50
const ROUTE_KEY = /^[a-z0-9-]{1,64}$/
const RIDER_ID = /^[0-9a-f-]{36}$/

const sha256 = (s) => createHash('sha256').update(s).digest('hex')

/** Equal strings, compared in constant time (no timing hint about the invite code). */
function sameSecret(a, b) {
  const x = Buffer.from(sha256(String(a)))
  const y = Buffer.from(sha256(String(b)))
  return timingSafeEqual(x, y)
}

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

function openDb(path) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS riders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ghosts (
      route_key TEXT NOT NULL,
      rider_id TEXT NOT NULL REFERENCES riders(id) ON DELETE CASCADE,
      route_name TEXT NOT NULL,
      lap_s REAL NOT NULL,
      started_at INTEGER NOT NULL,
      trace TEXT NOT NULL,
      PRIMARY KEY (route_key, rider_id)
    );
    CREATE INDEX IF NOT EXISTS ghosts_by_lap ON ghosts (route_key, lap_s);
  `)
  return db
}

/** The HTTP server (not yet listening). `dbPath` ':memory:' for tests. */
export function createApp({ dbPath, inviteCode }) {
  if (!inviteCode) throw new Error('An invite code is required (SPINROAD_INVITE)')
  const db = openDb(dbPath)
  const q = {
    insertRider: db.prepare('INSERT INTO riders (id, name, token_hash, created_at) VALUES (?, ?, ?, ?)'),
    riderByToken: db.prepare('SELECT id, name FROM riders WHERE token_hash = ?'),
    deleteRider: db.prepare('DELETE FROM riders WHERE id = ?'),
    ghost: db.prepare('SELECT g.lap_s, g.started_at, g.trace, r.name FROM ghosts g JOIN riders r ON r.id = g.rider_id WHERE route_key = ? AND rider_id = ?'),
    myLap: db.prepare('SELECT lap_s FROM ghosts WHERE route_key = ? AND rider_id = ?'),
    upsertGhost: db.prepare(`
      INSERT INTO ghosts (route_key, rider_id, route_name, lap_s, started_at, trace) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (route_key, rider_id) DO UPDATE SET
        route_name = excluded.route_name, lap_s = excluded.lap_s, started_at = excluded.started_at, trace = excluded.trace`),
    leaderboard: db.prepare(`
      SELECT g.rider_id, r.name, g.lap_s, g.started_at FROM ghosts g JOIN riders r ON r.id = g.rider_id
      WHERE route_key = ? ORDER BY g.lap_s, g.started_at LIMIT ${LEADERBOARD_SIZE}`),
    rank: db.prepare('SELECT COUNT(*) + 1 AS rank FROM ghosts WHERE route_key = ? AND lap_s < ?'),
    count: db.prepare('SELECT COUNT(*) AS n FROM ghosts WHERE route_key = ?'),
  }

  const authenticate = (req) => {
    const m = /^Bearer ([A-Za-z0-9_-]{20,})$/.exec(req.headers.authorization ?? '')
    const rider = m && q.riderByToken.get(sha256(m[1]))
    if (!rider) throw new HttpError(401, 'Not signed in')
    return rider
  }

  const standing = (routeKey, lapS) => ({ rank: q.rank.get(routeKey, lapS).rank, of: q.count.get(routeKey).n })

  async function handle(req) {
    const url = new URL(req.url, 'http://localhost')
    const parts = url.pathname.split('/').filter(Boolean)
    const route = `${req.method} /${parts.map((p, i) => (i === 2 && parts[1] === 'routes' ? ':key' : i === 4 ? ':id' : p)).join('/')}`
    const routeKey = parts[1] === 'routes' ? parts[2] : null
    if (routeKey !== null && !ROUTE_KEY.test(routeKey)) throw new HttpError(400, 'Bad route key')

    switch (route) {
      case 'GET /health':
        return [200, { ok: true }]

      case 'POST /v1/riders': {
        const body = await readJson(req)
        if (!sameSecret(body.invite ?? '', inviteCode)) throw new HttpError(403, 'Wrong invite code')
        const name = String(body.name ?? '').trim().replace(/\s+/g, ' ')
        if (name.length < 1 || name.length > 40) throw new HttpError(400, 'Choose a name of 1 to 40 characters')
        const id = randomUUID()
        const token = randomBytes(32).toString('base64url')
        q.insertRider.run(id, name, sha256(token), Math.floor(Date.now() / 1000))
        return [201, { id, name, token }]
      }

      case 'GET /v1/me':
        return [200, authenticate(req)]

      case 'DELETE /v1/me': // leaving deletes the rider and all their ghosts
        q.deleteRider.run(authenticate(req).id)
        return [204, null]

      case 'GET /v1/routes/:key/leaderboard': {
        const me = authenticate(req)
        const entries = q.leaderboard.all(routeKey).map((r) => ({
          riderId: r.rider_id, name: r.name, lapS: r.lap_s, startedAt: r.started_at, me: r.rider_id === me.id,
        }))
        return [200, { entries }]
      }

      case 'PUT /v1/routes/:key/ghost': {
        const me = authenticate(req)
        const body = await readJson(req)
        const routeName = String(body.routeName ?? '').trim().slice(0, 120)
        const startedAt = Number(body.startedAt)
        if (!routeName || !Number.isInteger(startedAt) || startedAt <= 0) throw new HttpError(400, 'routeName and startedAt are required')
        const lapS = lapTimeS(body.trace)
        if (lapS === null) throw new HttpError(422, 'The ride has no full lap of the route')
        const previous = q.myLap.get(routeKey, me.id)
        const kept = !previous || lapS < previous.lap_s // only a faster lap replaces your ghost
        if (kept) {
          const { routeLengthM, stepS, distanceM } = body.trace
          q.upsertGhost.run(routeKey, me.id, routeName, lapS, startedAt, JSON.stringify({ routeLengthM, stepS, distanceM }))
        }
        const bestS = kept ? lapS : previous.lap_s
        return [200, { kept, lapS, bestS, ...standing(routeKey, bestS) }]
      }

      case 'GET /v1/routes/:key/ghosts/:id': {
        authenticate(req)
        const row = RIDER_ID.test(parts[4]) && q.ghost.get(routeKey, parts[4])
        if (!row) throw new HttpError(404, 'No ghost for that rider on this route')
        return [200, { name: row.name, lapS: row.lap_s, startedAt: row.started_at, trace: JSON.parse(row.trace) }]
      }

      default:
        throw new HttpError(404, 'Not found')
    }
  }

  const server = http.createServer((req, res) => {
    handle(req).then(
      ([status, body]) => send(res, status, body),
      (e) => {
        if (!(e instanceof HttpError)) console.error(e)
        send(res, e instanceof HttpError ? e.status : 500, { error: e instanceof HttpError ? e.message : 'Server error' })
      },
    )
  })
  server.on('close', () => db.close())
  return server
}

function send(res, status, body) {
  if (body === null) return res.writeHead(status).end()
  const text = JSON.stringify(body)
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(text)
}

async function readJson(req) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Request too large')
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (body && typeof body === 'object') return body
  } catch {}
  throw new HttpError(400, 'Expected a JSON object')
}
