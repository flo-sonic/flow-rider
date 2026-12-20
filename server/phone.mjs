import { randomBytes } from 'node:crypto'

export const PHONE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS phone_sync (
    rider_id TEXT PRIMARY KEY,
    payload TEXT,
    synced_at INTEGER,
    pair_hash TEXT UNIQUE,
    pair_until INTEGER,
    phone_hash TEXT UNIQUE,
    phone_until INTEGER
  );
`

const PAIR_SECONDS = 10 * 60
const SESSION_SECONDS = 90 * 24 * 60 * 60
const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024
const CODE = /^[A-Za-z0-9_-]{22}$/
const TOKEN = /^[A-Za-z0-9_-]{43}$/
const desktop = '/v1/companion'
const phone = '/v1/phone'
const nowS = () => Math.floor(Date.now() / 1000)
const localHost = new Set(['localhost', '127.0.0.1', '[::1]'])

function cookieName(url) {
  return url.protocol === 'https:' ? '__Host-switchback-phone' : 'switchback-phone-dev'
}

function sessionCookie(url, token = '', age = 0) {
  return `${cookieName(url)}=${token}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Strict${url.protocol === 'https:' ? '; Secure' : ''}`
}

function readCookie(request, url) {
  const name = cookieName(url) + '='
  return request.headers.get('cookie')?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(name))?.slice(name.length) ?? ''
}

// Store only the summary fields the phone uses, even if a newer desktop sends additional data.
const text = (value) => typeof value === 'string' ? value.slice(0, 180) : ''
const number = (value) => Number.isFinite(value) && value >= 0 ? value : null
const list = (value) => Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : []

function goalOf(goal) {
  const target = number(goal?.target)
  return ['distance', 'elevation', 'time'].includes(goal?.metric) && target > 0 ? { metric: goal.metric, target } : null
}

function zonesOf(zones) {
  const valid = (values) => Array.isArray(values) && values.length === 7 && values.every((value) => number(value) !== null)
  return valid(zones?.timeS) && valid(zones?.distanceM) && valid(zones?.gainM)
    ? { timeS: zones.timeS, distanceM: zones.distanceM, gainM: zones.gainM }
    : null
}

function snapshotOf(body) {
  if (body.version !== 1 || !Array.isArray(body.rides) || !Array.isArray(body.routes)) return null
  const rides = list(body.rides).flatMap((ride) => {
    const startedAt = number(ride.startedAt)
    const id = text(ride.id)
    if (!id || startedAt === null || startedAt <= 0 || startedAt > 253402300799) return []
    const tss = number(ride.stress?.tss)
    const intensityFactor = number(ride.stress?.intensityFactor)
    const zones = zonesOf(ride.zones)
    return [{
      id, startedAt, routeName: text(ride.routeName), distanceM: number(ride.distanceM),
      elevationGainM: number(ride.elevationGainM), movingTimeS: number(ride.movingTimeS),
      avgPowerW: number(ride.avgPowerW), normalizedPowerW: number(ride.normalizedPowerW),
      bestLapS: number(ride.bestLapS), ftpW: number(ride.ftpW),
      ...(number(ride.ftpBestMinuteW) !== null && { ftpBestMinuteW: ride.ftpBestMinuteW }),
      ...(tss !== null && intensityFactor !== null && { stress: { tss, intensityFactor } }),
      ...(zones && { zones }),
      ...(ride.training && { training: {
        ...(text(ride.training.id) && { id: text(ride.training.id) }),
        ...(number(ride.training.ftpW) !== null && { ftpW: ride.training.ftpW }),
        name: text(ride.training.name), completed: ride.training.completed === true,
        efforts: list(ride.training.efforts).slice(0, 100).map((effort) => ({
          label: text(effort.label), durationS: number(effort.durationS),
          targetW: number(effort.targetW), avgPowerW: number(effort.avgPowerW),
        })),
      } }),
      ...(ride.practice && { practice: {
        startM: number(ride.practice.startM), endM: number(ride.practice.endM), timeS: number(ride.practice.timeS),
      } }),
      ...(ride.pacing && { pacing: {
        expectedS: number(ride.pacing.expectedS), actualS: number(ride.pacing.actualS),
      } }),
      splits: list(ride.splits).slice(0, 11).map((split) => ({ label: text(split.label), elapsedS: number(split.elapsedS) })),
    }]
  }).sort((a, b) => b.startedAt - a.startedAt)
  const routes = list(body.routes).flatMap((route) => {
    const id = text(route.id)
    const distanceM = number(route.distanceM)
    const profile = Array.isArray(route.profile) ? route.profile.slice(0, 96).filter(Number.isFinite) : []
    if (!id || !distanceM || profile.length < 2) return []
    return [{
      id, name: text(route.name), subtitle: text(route.subtitle), distanceM,
      elevationGainM: number(route.elevationGainM) ?? 0, profile,
    }]
  })
  return {
    version: 1, units: body.units === 'imperial' ? 'imperial' : 'metric',
    ...(body.theme === 'light' || body.theme === 'dark' ? { theme: body.theme } : {}),
    ...(Object.hasOwn(body, 'weeklyGoal') && { weeklyGoal: goalOf(body.weeklyGoal) }),
    rides, routes,
  }
}

export function createPhoneRoutes({ db, one, authenticate, readJson, hash, HttpError }) {
  const execute = (sql, ...args) => db.execute({ sql, args })
  return async (request, url, pattern) => {
    if (pattern === `POST ${desktop}/pair`) {
      const me = await authenticate(request)
      const code = randomBytes(16).toString('base64url')
      const expiresAt = nowS() + PAIR_SECONDS
      const { rowsAffected } = await execute(`
        INSERT INTO phone_sync (rider_id, pair_hash, pair_until)
        SELECT id, ?, ? FROM riders WHERE id = ?
        ON CONFLICT(rider_id) DO UPDATE SET pair_hash = excluded.pair_hash, pair_until = excluded.pair_until
      `, hash(code), expiresAt, me.id)
      if (!rowsAffected) throw new HttpError(401, 'Not signed in')
      return [200, { code, expiresAt }]
    }
    if (pattern === `PUT ${desktop}/history`) {
      const me = await authenticate(request)
      const snapshot = snapshotOf(await readJson(request, MAX_SNAPSHOT_BYTES))
      if (!snapshot) throw new HttpError(400, 'Invalid phone history')
      const syncedAt = nowS()
      const { rowsAffected } = await execute(
        'UPDATE phone_sync SET payload = ?, synced_at = ? WHERE rider_id = ?', JSON.stringify(snapshot), syncedAt, me.id)
      if (!rowsAffected) throw new HttpError(409, 'Enable phone history in Switchback Settings first')
      return [200, { syncedAt }]
    }
    if (pattern === `DELETE ${desktop}/history`) {
      const me = await authenticate(request)
      await execute('DELETE FROM phone_sync WHERE rider_id = ?', me.id)
      return [204, null]
    }

    if (!pattern.split(' ')[1]?.startsWith(phone + '/')) return null
    if (url.protocol !== 'https:' && !localHost.has(url.hostname)) throw new HttpError(400, 'Phone pairing requires HTTPS')
    if (request.method !== 'GET' && request.headers.get('origin') !== url.origin) {
      throw new HttpError(403, 'Open the Switchback companion to pair or sign out')
    }
    if (pattern === `POST ${phone}/pair`) {
      const { code } = await readJson(request, 1024)
      if (typeof code !== 'string' || !CODE.test(code)) throw new HttpError(400, 'Enter the pairing code from your Mac')
      const token = randomBytes(32).toString('base64url')
      const now = nowS()
      const { rowsAffected } = await execute(`
        UPDATE phone_sync SET pair_hash = NULL, pair_until = NULL, phone_hash = ?, phone_until = ?
        WHERE pair_hash = ? AND pair_until > ?
      `, hash(token), now + SESSION_SECONDS, hash(code), now)
      if (!rowsAffected) throw new HttpError(401, 'That code has expired or was used. Create a new code on your Mac.')
      return [204, null, { 'Set-Cookie': sessionCookie(url, token, SESSION_SECONDS) }]
    }
    const token = readCookie(request, url)
    if (pattern === `DELETE ${phone}/session`) {
      if (TOKEN.test(token)) await execute(
        'UPDATE phone_sync SET phone_hash = NULL, phone_until = NULL WHERE phone_hash = ?', hash(token))
      return [204, null, { 'Set-Cookie': sessionCookie(url) }]
    }
    if (pattern === `GET ${phone}/history`) {
      const row = TOKEN.test(token) && await one(
        'SELECT payload, synced_at FROM phone_sync WHERE phone_hash = ? AND phone_until > ?', hash(token), nowS())
      if (!row) throw new HttpError(401, 'Pair this phone from your Mac')
      return [200, { snapshot: row.payload ? JSON.parse(row.payload) : null, syncedAt: row.synced_at }]
    }
    return null
  }
}
