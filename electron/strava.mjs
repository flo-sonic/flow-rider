// Strava API client for the main process: OAuth 2.0 (authorization code), token refresh,
// activity upload and segment lookup. Pure functions over an injected `fetch`, so tests can
// run them offline.
// Docs: https://developers.strava.com/docs/authentication/, /docs/uploads/ and /docs/reference/#api-Segments

const AUTHORIZE_URL = 'https://www.strava.com/oauth/authorize'
const TOKEN_URL = 'https://www.strava.com/oauth/token'
const DEAUTHORIZE_URL = 'https://www.strava.com/oauth/deauthorize'
const API = 'https://www.strava.com/api/v3'
const UPLOAD_SCOPE = 'activity:write'
const READ_SCOPE = 'read' // public segments
export const SCOPE = `${READ_SCOPE},${UPLOAD_SCOPE}`
const REFRESH_MARGIN_S = 300 // refresh a token that expires within 5 minutes

/** Strava's consent page. `redirectUri` must be on localhost/127.0.0.1 or the app's callback domain. */
export function authorizeUrl(clientId, redirectUri, state) {
  const params = new URLSearchParams({
    client_id: String(clientId),
    redirect_uri: redirectUri,
    response_type: 'code',
    approval_prompt: 'auto',
    scope: SCOPE,
    state,
  })
  return `${AUTHORIZE_URL}?${params}`
}

/** Strava echoes the scopes the athlete actually granted; they can untick uploads. */
export function grantedUpload(scopeParam) {
  return String(scopeParam ?? '').split(',').includes(UPLOAD_SCOPE)
}

/** Whether the athlete granted reading public segments (connections made before segments lack it). */
export function grantedRead(scopeParam) {
  return String(scopeParam ?? '').split(',').includes(READ_SCOPE)
}

function errorMessage(status, body) {
  const details = Array.isArray(body?.errors) ? body.errors.map((e) => [e.resource, e.field, e.code].filter(Boolean).join(' ')).join('; ') : ''
  // Strava's reason (e.g. "access_token invalid", a missing scope) tells a bad token from a missing permission.
  if (status === 401) return `Strava rejected the authorization${details ? ` (${details})` : ''}. Reconnect Strava in Settings.`
  if (status === 429) return 'Strava rate limit reached. Try again in 15 minutes.'
  return `Strava error ${status}${body?.message ? `: ${body.message}` : ''}${details ? ` (${details})` : ''}`
}

async function json(res) {
  try {
    return await res.json()
  } catch {
    return {}
  }
}

async function tokenRequest(fetchFn, params) {
  const res = await fetchFn(TOKEN_URL, { method: 'POST', body: new URLSearchParams(params) })
  const body = await json(res)
  if (!res.ok) throw new Error(errorMessage(res.status, body))
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: body.expires_at,
    ...(body.athlete ? { athlete: { id: body.athlete.id, name: [body.athlete.firstname, body.athlete.lastname].filter(Boolean).join(' ') } } : {}),
  }
}

export function exchangeCode(fetchFn, { clientId, clientSecret }, code) {
  return tokenRequest(fetchFn, { client_id: String(clientId), client_secret: clientSecret, code, grant_type: 'authorization_code' })
}

/** Returns `tokens` unchanged while valid, otherwise refreshed tokens (Strava may rotate the refresh token). */
export async function freshTokens(fetchFn, { clientId, clientSecret }, tokens, nowS = Date.now() / 1000) {
  if (tokens.expiresAt - REFRESH_MARGIN_S > nowS) return tokens
  const next = await tokenRequest(fetchFn, {
    client_id: String(clientId), client_secret: clientSecret, refresh_token: tokens.refreshToken, grant_type: 'refresh_token',
  })
  return { ...tokens, ...next }
}

export async function deauthorize(fetchFn, accessToken) {
  await fetchFn(DEAUTHORIZE_URL, { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` } })
}

/**
 * Starts an upload. Like Zwift, the FIT file carries the activity (virtual ride, GPS track,
 * power/HR/cadence/speed/elevation streams, lap and session totals) and the upload marks it
 * as a trainer ride with a title.
 */
export async function startUpload(fetchFn, accessToken, { bytes, name, description, externalId }) {
  const form = new FormData()
  form.append('file', new Blob([bytes], { type: 'application/octet-stream' }), `${externalId}.fit`)
  form.append('data_type', 'fit')
  form.append('name', name)
  if (description) form.append('description', description)
  form.append('trainer', '1')
  form.append('commute', '0')
  form.append('external_id', externalId)
  const res = await fetchFn(`${API}/uploads`, { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` }, body: form })
  const body = await json(res)
  if (!res.ok) throw new Error(errorMessage(res.status, body))
  return body.id_str ?? String(body.id)
}

/**
 * Strava processes uploads asynchronously: poll until the activity exists. A duplicate
 * (the same ride uploaded twice) resolves to the existing activity.
 */
export async function waitForActivity(fetchFn, accessToken, uploadId, { intervalMs = 2000, timeoutMs = 90_000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const res = await fetchFn(`${API}/uploads/${uploadId}`, { headers: { Authorization: `Bearer ${accessToken}` } })
    const body = await json(res)
    if (!res.ok) throw new Error(errorMessage(res.status, body))
    if (body.activity_id) return { activityId: String(body.activity_id), duplicate: false }
    if (body.error) {
      const dup = /duplicate of .*?(\d+)/i.exec(body.error)
      if (dup) return { activityId: dup[1], duplicate: true }
      throw new Error(`Strava could not process the ride: ${body.error}`)
    }
    if (Date.now() + intervalMs > deadline) throw new Error('Strava is still processing the ride. Check your Strava feed in a few minutes.')
    await sleep(intervalMs)
  }
}

async function getJson(fetchFn, accessToken, url) {
  const res = await fetchFn(url, { headers: { Authorization: `Bearer ${accessToken}` } })
  const body = await json(res)
  if (!res.ok) throw Object.assign(new Error(errorMessage(res.status, body)), { status: res.status })
  return body
}

/**
 * Popular cycling segments in a box (`[south, west, north, east]`). Strava returns at most
 * 10 per call, so callers query small boxes along a route.
 */
export async function exploreSegments(fetchFn, accessToken, [south, west, north, east]) {
  const params = new URLSearchParams({ bounds: [south, west, north, east].join(','), activity_type: 'riding' })
  const body = await getJson(fetchFn, accessToken, `${API}/segments/explore?${params}`)
  return (Array.isArray(body.segments) ? body.segments : [])
    .filter((s) => s && Number.isFinite(s.id) && typeof s.points === 'string')
    .map((s) => ({
      id: s.id,
      name: String(s.name ?? 'Segment'),
      distanceM: Number(s.distance) || 0,
      avgGrade: Number(s.avg_grade) || 0,
      climbCategory: Number(s.climb_category) || 0,
      polyline: s.points,
    }))
}

function recordsOf(body) {
  const pr = body.athlete_segment_stats?.pr_elapsed_time
  return {
    id: body.id,
    kom: typeof body.xoms?.kom === 'string' ? body.xoms.kom : null,
    qom: typeof body.xoms?.qom === 'string' ? body.xoms.qom : null,
    prS: Number.isFinite(pr) ? pr : null,
  }
}

/** KOM / QOM times as Strava formats them ("5:56", "1:02:03", "45s"), and the athlete's PR when Strava shares it. */
export async function segmentRecords(fetchFn, accessToken, id) {
  return recordsOf(await getJson(fetchFn, accessToken, `${API}/segments/${encodeURIComponent(id)}`))
}

/** One segment's shape (null without a polyline) and its records, from a single call. */
export async function segmentDetails(fetchFn, accessToken, id) {
  const body = await getJson(fetchFn, accessToken, `${API}/segments/${encodeURIComponent(id)}`)
  const polyline = body.map?.polyline
  return {
    candidate: typeof polyline === 'string' && polyline
      ? {
          id: body.id,
          name: String(body.name ?? 'Segment'),
          distanceM: Number(body.distance) || 0,
          avgGrade: Number(body.average_grade) || 0,
          climbCategory: Number(body.climb_category) || 0,
          polyline,
        }
      : null,
    records: recordsOf(body),
  }
}

const latLng = (v) => (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) ? v : null)

/**
 * The athlete's starred ride segments (all pages). Summaries only: start and end, no shape.
 * Works where segment explore is refused, which Strava does for some API applications.
 */
export async function starredSegments(fetchFn, accessToken, { perPage = 200, maxPages = 5 } = {}) {
  const out = []
  for (let page = 1; page <= maxPages; page++) {
    const params = new URLSearchParams({ per_page: String(perPage), page: String(page) })
    const body = await getJson(fetchFn, accessToken, `${API}/segments/starred?${params}`)
    const list = Array.isArray(body) ? body : []
    for (const s of list) {
      const start = latLng(s?.start_latlng)
      const end = latLng(s?.end_latlng)
      if (s?.activity_type === 'Ride' && Number.isFinite(s.id) && start && end) out.push({ id: s.id, start, end })
    }
    if (list.length < perPage) break
  }
  return out
}
