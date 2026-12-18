import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import * as api from '../../electron/friends.mjs'
import { createClient } from '@libsql/client'
import { createHandler, fitsRouteKey, lapTimeS } from '../../server/app.mjs'
import { createNodeServer } from '../../server/node.mjs'
import { compactLapTrace, ghostLapTimeS, LapRecorder, routeKey, type GhostTrace } from '../../src/ride/ghost'
import { buildRoute } from '../../src/route/RouteBuilder'

const INVITE = 'tour-de-sofa'
const ROUTE = 'r10-0a1b2c3d' // a 1 km route, like the traces below
let base = ''
const server = createNodeServer({ dbUrl: ':memory:', inviteCode: INVITE })

beforeAll(() => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => {
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  resolve()
})))
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

/** A steady ride of a 1 km route at `speedMs`, `laps` laps long. */
function trace(speedMs: number, laps = 1): GhostTrace {
  const distanceM = []
  for (let t = 0; t * speedMs <= laps * 1000 + 5 * speedMs; t += 5) distanceM.push(t * speedMs)
  return { routeLengthM: 1000, stepS: 5, distanceM }
}
const ride = (speedMs: number, startedAt = 1_700_000_000) => ({ routeName: 'Test hill', startedAt, trace: trace(speedMs) })

describe('friends server and client', () => {
  it('only lets riders with the invite code join', async () => {
    await expect(api.join(fetch, base, 'Eve', 'wrong')).rejects.toMatchObject({ status: 403, message: 'Wrong invite code' })
    await expect(api.join(fetch, base, '   ', INVITE)).rejects.toMatchObject({ status: 400 })
    const anna = await api.join(fetch, base, '  Anna  ', INVITE)
    expect(anna).toMatchObject({ name: 'Anna' })
    expect(anna.token.length).toBeGreaterThanOrEqual(40)
    expect(await api.me(fetch, base, anna.token)).toEqual({ id: anna.id, name: 'Anna' })
  })

  it('rejects requests without a valid token', async () => {
    await expect(api.leaderboard(fetch, base, 'not-a-real-token-at-all-xx', ROUTE)).rejects.toMatchObject({ status: 401 })
    const res = await fetch(`${base}/v1/routes/${ROUTE}/leaderboard`)
    expect(res.status).toBe(401)
  })

  it('keeps each rider\'s fastest lap and ranks riders by it', async () => {
    const anna = await api.join(fetch, base, 'Anna', INVITE)
    const ben = await api.join(fetch, base, 'Ben', INVITE)

    expect(await api.submitGhost(fetch, base, anna.token, ROUTE, ride(5))).toMatchObject({ kept: true, lapS: 200, rank: 1, of: 1 })
    expect(await api.submitGhost(fetch, base, ben.token, ROUTE, ride(8))).toMatchObject({ kept: true, lapS: 125, rank: 1, of: 2 })
    // A slower lap doesn't replace Anna's ghost; a faster one does.
    expect(await api.submitGhost(fetch, base, anna.token, ROUTE, ride(4))).toMatchObject({ kept: false, lapS: 250, bestS: 200, rank: 2, of: 2 })
    expect(await api.submitGhost(fetch, base, anna.token, ROUTE, ride(10, 1_700_100_000))).toMatchObject({ kept: true, lapS: 100, rank: 1 })

    const board = await api.leaderboard(fetch, base, ben.token, ROUTE)
    expect(board.map((e) => [e.name, e.lapS, e.me])).toEqual([['Anna', 100, false], ['Ben', 125, true]])
    expect(board[0].startedAt).toBe(1_700_100_000)

    const g = await api.ghost(fetch, base, ben.token, ROUTE, anna.id)
    expect(g).toMatchObject({ name: 'Anna', lapS: 100 })
    expect(g.trace).toEqual(trace(10))
    expect(await api.leaderboard(fetch, base, ben.token, 'r1-ffffffff')).toEqual([])
  })

  it('shares and retrieves a finish that lands between the old five-second samples', async () => {
    const { id, token } = await api.join(fetch, base, 'Finish line', INVITE)
    const key = 'r10-00000002'
    const recorder = new LapRecorder(1000)
    recorder.update(102, 0, 997)
    const lap = recorder.update(102.5, 1, 2)!
    const completed = compactLapTrace(lap.trace)
    const response = await api.submitGhost(fetch, base, token, key, { ...ride(10), trace: completed })
    expect(response.lapS).toBeCloseTo(102.3, 8)
    expect((await api.ghost(fetch, base, token, key, id)).trace).toEqual(completed)
  })

  it('refuses rides without a full lap and implausible traces', async () => {
    const { token } = await api.join(fetch, base, 'Cleo', INVITE)
    const short = { ...ride(5), trace: { routeLengthM: 1000, stepS: 5, distanceM: [0, 25, 50] } }
    await expect(api.submitGhost(fetch, base, token, ROUTE, short)).rejects.toMatchObject({ status: 422 })
    const teleport = { ...ride(5), trace: { routeLengthM: 1000, stepS: 5, distanceM: [0, 1200] } }
    await expect(api.submitGhost(fetch, base, token, ROUTE, teleport)).rejects.toMatchObject({ status: 422 })
    const backwards = { ...ride(5), trace: { routeLengthM: 1000, stepS: 5, distanceM: [0, 100, 50, 1100] } }
    await expect(api.submitGhost(fetch, base, token, ROUTE, backwards)).rejects.toMatchObject({ status: 422 })
    await expect(api.submitGhost(fetch, base, token, 'Bad Key!', ride(5))).rejects.toMatchObject({ status: 400 })
  })

  it('refuses a lap whose length does not fit the route', async () => {
    const { token } = await api.join(fetch, base, 'Finn', INVITE)
    // A plausible trace that claims the route is 1 m long: a 0.03 s lap.
    const forged = { ...ride(5), trace: { routeLengthM: 1, stepS: 1, distanceM: [0, 30] } }
    await expect(api.submitGhost(fetch, base, token, ROUTE, forged)).rejects.toMatchObject({ status: 422 })
    await expect(api.submitGhost(fetch, base, token, 'r13-0a1b2c3d', ride(5))).rejects.toMatchObject({ status: 422 })
    await expect(api.submitGhost(fetch, base, token, 'custom-key', ride(5))).rejects.toMatchObject({ status: 422 })
  })

  it('deletes a rider and their ghosts when they leave', async () => {
    const dan = await api.join(fetch, base, 'Dan', INVITE)
    await api.submitGhost(fetch, base, dan.token, 'r10-00000001', ride(6))
    expect(await api.leave(fetch, base, dan.token)).toBeNull()
    await expect(api.me(fetch, base, dan.token)).rejects.toMatchObject({ status: 401 })
    const { token } = await api.join(fetch, base, 'Eva', INVITE)
    expect(await api.leaderboard(fetch, base, token, 'r10-00000001')).toEqual([])
  })

  it('accepts https servers, and plain http only on this computer', () => {
    expect(api.serverUrl(' https://rides.example.com/some/path ')).toBe('https://rides.example.com')
    expect(api.serverUrl('http://localhost:8787')).toBe('http://localhost:8787')
    expect(() => api.serverUrl('http://rides.example.com')).toThrow(/https/)
    expect(() => api.serverUrl('rides')).toThrow(/address/)
  })

  it('reports an unreachable server plainly', async () => {
    await expect(api.me(fetch, 'http://127.0.0.1:1', 'x'.repeat(40))).rejects.toThrow('Could not reach the friends server')
  })
})

describe('rider limit', () => {
  it('stops new riders once the server is full', async () => {
    const handle = createHandler({ db: createClient({ url: ':memory:' }), inviteCode: INVITE, maxRiders: 2 })
    const join = (name: string) => handle(new Request('http://localhost/v1/riders', { method: 'POST', body: JSON.stringify({ name, invite: INVITE }) }))
    expect((await join('A')).status).toBe(201)
    expect((await join('B')).status).toBe(201)
    const full = await join('C')
    expect(full.status).toBe(403)
    expect(await full.json()).toEqual({ error: 'This friends server is full' })
  })
})

describe('on Vercel', () => {
  it('routes by the original path that vercel.json passes in ?path=', async () => {
    const handle = createHandler({ db: createClient({ url: ':memory:' }), inviteCode: INVITE })
    const res = await handle(new Request('https://friends.example.com/api?path=/v1/riders', {
      method: 'POST', body: JSON.stringify({ name: 'Vera', invite: INVITE }),
    }))
    expect(res.status).toBe(201)
    const { token } = await res.json()
    const me = await handle(new Request('https://friends.example.com/api?path=/v1/me', { headers: { Authorization: `Bearer ${token}` } }))
    expect(await me.json()).toMatchObject({ name: 'Vera' })
  })
})

describe('shared lap rules', () => {
  it('times a lap on the server exactly as the app does', () => {
    for (const t of [trace(5), trace(7.3, 2), { routeLengthM: 1000, stepS: 5, distanceM: [0, 30, 90, 200, 340, 480, 620, 760, 900, 999, 1000, 1050] }]) {
      expect(lapTimeS(t)).toBeCloseTo(ghostLapTimeS(t)!, 9)
    }
    expect(lapTimeS({ routeLengthM: 1000, stepS: 5, distanceM: [0, 100] })).toBeNull()
  })

  it('accepts a lap length that rounds to the route key, within 1 %', () => {
    expect(fitsRouteKey('r138-0a1b2c3d', 13_849)).toBe(true) // rounds to 138
    expect(fitsRouteKey('r138-0a1b2c3d', 13_750)).toBe(true)
    expect(fitsRouteKey('r138-0a1b2c3d', 13_900)).toBe(true) // within 1 %
    expect(fitsRouteKey('r138-0a1b2c3d', 14_100)).toBe(false)
    expect(fitsRouteKey('r138-0a1b2c3d', 1)).toBe(false)
    expect(fitsRouteKey('r138-0a1b2c3d', '13800')).toBe(false)
    expect(fitsRouteKey('alpe', 13_800)).toBe(false)
  })

  it('keys a route by its ends and length, not its name', () => {
    const pts = (lat0: number) => buildRoute([{ lat: lat0, lon: 6.06, elevationM: 700 }, { lat: lat0 + 0.05, lon: 6.07, elevationM: 1800 }])
    expect(routeKey(pts(45.05))).toBe(routeKey(pts(45.05)))
    expect(routeKey(pts(45.05))).not.toBe(routeKey(pts(45.06)))
    expect(routeKey(pts(45.05))).toMatch(/^r\d+-[0-9a-f]{8}$/)
  })
})
