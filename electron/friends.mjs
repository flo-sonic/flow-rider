// Client for the friends server (server/app.mjs): shared ghosts and per-route leaderboards.
// Pure functions over an injected fetch, like strava.mjs; main.js keeps the token.

/** The server's base URL, normalised; https only, except on this computer (testing). */
export function serverUrl(input) {
  let u
  try {
    u = new URL(String(input).trim())
  } catch {
    throw new Error('Enter the server address, like https://switchback.example.com')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw new Error('The server address must start with https://')
  return u.origin
}

async function call(fetchFn, base, path, { token, method = 'GET', body } = {}) {
  let res
  try {
    res = await fetchFn(base + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new Error('Could not reach the friends server')
  }
  if (res.status === 204) return null
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data.error || `Friends server error (${res.status})`)
    err.status = res.status
    throw err
  }
  return data
}

/** Creates a rider; returns { id, name, token }. */
export const join = (fetchFn, base, name, invite) => call(fetchFn, base, '/v1/riders', { method: 'POST', body: { name, invite } })

export const me = (fetchFn, base, token) => call(fetchFn, base, '/v1/me', { token })

/** Deletes the rider and all their ghosts from the server. */
export const leave = (fetchFn, base, token) => call(fetchFn, base, '/v1/me', { token, method: 'DELETE' })

/** Offers a ride's ghost; the server keeps it only if it is the rider's fastest lap on the route. */
export const submitGhost = (fetchFn, base, token, routeKey, ride) =>
  call(fetchFn, base, `/v1/routes/${encodeURIComponent(routeKey)}/ghost`, { token, method: 'PUT', body: ride })

export const leaderboard = async (fetchFn, base, token, routeKey) =>
  (await call(fetchFn, base, `/v1/routes/${encodeURIComponent(routeKey)}/leaderboard`, { token })).entries

export const ghost = (fetchFn, base, token, routeKey, riderId) =>
  call(fetchFn, base, `/v1/routes/${encodeURIComponent(routeKey)}/ghosts/${encodeURIComponent(riderId)}`, { token })

export const createPhonePair = (fetchFn, base, token) =>
  call(fetchFn, base, '/v1/companion/pair', { token, method: 'POST' })

export const syncPhoneHistory = (fetchFn, base, token, snapshot) =>
  call(fetchFn, base, '/v1/companion/history', { token, method: 'PUT', body: snapshot })

export const disablePhoneHistory = (fetchFn, base, token) =>
  call(fetchFn, base, '/v1/companion/history', { token, method: 'DELETE' })
