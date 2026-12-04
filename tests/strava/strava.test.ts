import { describe, expect, it } from 'vitest'
import {
  SCOPE, authorizeUrl, exchangeCode, freshTokens, grantedUpload, startUpload, waitForActivity,
} from '../../electron/strava.mjs'

type Call = { url: string; init?: RequestInit }

/** Fake fetch answering each call with the next queued [status, body]. */
function fakeFetch(...responses: [number, unknown][]) {
  const calls: Call[] = []
  const fn = async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const [status, body] = responses.shift() ?? [500, {}]
    return new Response(JSON.stringify(body), { status })
  }
  return { fn, calls }
}

const creds = { clientId: '12345', clientSecret: 'shh' }
const noSleep = async () => {}

describe('Strava OAuth', () => {
  it('builds the consent URL with upload scope, redirect and state', () => {
    const u = new URL(authorizeUrl('12345', 'http://127.0.0.1:5000/callback', 'xyz'))
    expect(u.origin + u.pathname).toBe('https://www.strava.com/oauth/authorize')
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      client_id: '12345', redirect_uri: 'http://127.0.0.1:5000/callback', response_type: 'code', scope: SCOPE, state: 'xyz',
    })
  })

  it('detects whether the athlete granted uploads', () => {
    expect(grantedUpload('read,activity:write')).toBe(true)
    expect(grantedUpload('read')).toBe(false)
    expect(grantedUpload(null)).toBe(false)
  })

  it('exchanges the code for tokens and the athlete name', async () => {
    const { fn, calls } = fakeFetch([200, {
      access_token: 'a1', refresh_token: 'r1', expires_at: 2000, athlete: { id: 7, firstname: 'Ada', lastname: 'L' },
    }])
    const t = await exchangeCode(fn, creds, 'code123')
    expect(t).toEqual({ accessToken: 'a1', refreshToken: 'r1', expiresAt: 2000, athlete: { id: 7, name: 'Ada L' } })
    const body = new URLSearchParams(calls[0].init!.body as URLSearchParams)
    expect(Object.fromEntries(body)).toEqual({ client_id: '12345', client_secret: 'shh', code: 'code123', grant_type: 'authorization_code' })
  })

  it('keeps a valid token and refreshes one about to expire', async () => {
    const tokens = { accessToken: 'a1', refreshToken: 'r1', expiresAt: 10_000, athlete: { id: 7, name: 'Ada L' } }
    const idle = fakeFetch()
    expect(await freshTokens(idle.fn, creds, tokens, 5_000)).toBe(tokens)
    expect(idle.calls).toHaveLength(0)

    const { fn, calls } = fakeFetch([200, { access_token: 'a2', refresh_token: 'r2', expires_at: 30_000 }])
    const next = await freshTokens(fn, creds, tokens, 9_900)
    expect(next).toEqual({ accessToken: 'a2', refreshToken: 'r2', expiresAt: 30_000, athlete: { id: 7, name: 'Ada L' } })
    expect(new URLSearchParams(calls[0].init!.body as URLSearchParams).get('grant_type')).toBe('refresh_token')
  })

  it('explains a rejected authorization', async () => {
    const { fn } = fakeFetch([401, { message: 'Authorization Error' }])
    await expect(exchangeCode(fn, creds, 'bad')).rejects.toThrow(/Reconnect Strava/)
  })
})

describe('Strava upload', () => {
  it('posts the FIT file as a trainer ride with title and external id', async () => {
    const { fn, calls } = fakeFetch([201, { id: 99, id_str: '99', status: 'Your activity is still being processed.' }])
    const id = await startUpload(fn, 'tok', { bytes: new Uint8Array([1, 2, 3]), name: 'Spinroad - Alpe d’Huez', description: 'Easy', externalId: 'spinroad-1700000000' })
    expect(id).toBe('99')
    expect(calls[0].url).toBe('https://www.strava.com/api/v3/uploads')
    expect((calls[0].init!.headers as Record<string, string>).Authorization).toBe('Bearer tok')
    const form = calls[0].init!.body as FormData
    expect(Object.fromEntries([...form].filter(([k]) => k !== 'file'))).toEqual({
      data_type: 'fit', name: 'Spinroad - Alpe d’Huez', description: 'Easy', trainer: '1', commute: '0', external_id: 'spinroad-1700000000',
    })
    const file = form.get('file') as File
    expect(file.name).toBe('spinroad-1700000000.fit')
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('polls until Strava has created the activity', async () => {
    const { fn, calls } = fakeFetch(
      [200, { id: 99, status: 'Your activity is still being processed.', activity_id: null, error: null }],
      [200, { id: 99, status: 'Your activity is ready.', activity_id: 555, error: null }],
    )
    expect(await waitForActivity(fn, 'tok', '99', { sleep: noSleep })).toEqual({ activityId: '555', duplicate: false })
    expect(calls.map((c) => c.url)).toEqual(['https://www.strava.com/api/v3/uploads/99', 'https://www.strava.com/api/v3/uploads/99'])
  })

  it('treats a duplicate upload as the existing activity', async () => {
    const { fn } = fakeFetch([200, { id: 99, activity_id: null, error: "spinroad-1.fit duplicate of <a href='/activities/4242'>Ride</a>" }])
    expect(await waitForActivity(fn, 'tok', '99', { sleep: noSleep })).toEqual({ activityId: '4242', duplicate: true })
  })

  it('reports a processing error', async () => {
    const { fn } = fakeFetch([200, { id: 99, activity_id: null, error: 'Error parsing file' }])
    await expect(waitForActivity(fn, 'tok', '99', { sleep: noSleep })).rejects.toThrow(/Error parsing file/)
  })
})
