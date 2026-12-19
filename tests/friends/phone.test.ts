import { createClient } from '@libsql/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHandler } from '../../server/app.mjs'

const origin = 'https://switchback.example'
const companion = '/v1/companion'
const phone = '/v1/phone'
const snapshot = {
  version: 1, units: 'metric', routes: [],
  rides: [{ id: 'my-ride', startedAt: 1766130000, routeName: 'Alpe d’Huez', distanceM: 12300, movingTimeS: 3560, samples: [{ lat: 45, lon: 6 }] }],
}

let db: ReturnType<typeof createClient>
let handle: ReturnType<typeof createHandler>
const send = (path: string, method = 'GET', body?: unknown, headers?: Record<string, string>) =>
  handle(new Request(origin + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }))
const login = async (name: string) => {
  const response = await send('/v1/riders', 'POST', { name, invite: 'test invite' })
  return { Authorization: 'Bearer ' + (await response.json()).token }
}
const pair = async (account: Record<string, string>) =>
  (await (await send(companion + '/pair', 'POST', undefined, account)).json()).code as string
const redeem = (code: string, requestOrigin = origin) => send(phone + '/pair', 'POST', { code }, { Origin: requestOrigin })
const cookie = (response: Response) => ({ Cookie: response.headers.get('set-cookie')!.split(';')[0] })

describe('phone companion', () => {
  beforeEach(() => {
    db = createClient({ url: ':memory:' })
    handle = createHandler({ db, inviteCode: 'test invite' })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    db.close()
  })

  it('requires opt-in and lets each phone read only its paired rider', async () => {
    const first = await login('First')
    const second = await login('Second')
    expect((await send(phone + '/history')).status).toBe(401)
    expect((await send(companion + '/history', 'PUT', snapshot, first)).status).toBe(409)
    const firstCode = await pair(first)
    const secondCode = await pair(second)
    expect((await send(companion + '/history', 'PUT', snapshot, first)).status).toBe(200)
    expect((await redeem(firstCode, 'https://unrelated.example')).status).toBe(403)
    const firstPhone = await redeem(firstCode)
    expect(firstPhone.status).toBe(204)
    expect(firstPhone.headers.get('set-cookie')).toMatch(/^__Host-switchback-phone=.*HttpOnly; SameSite=Strict; Secure$/)
    expect((await redeem(firstCode)).status).toBe(401)
    const secondPhone = await redeem(secondCode)
    const a = await send(phone + '/history', 'GET', undefined, cookie(firstPhone))
    expect(a.headers.get('cache-control')).toBe('no-store')
    expect((await a.json()).snapshot.rides[0]).toMatchObject({ routeName: 'Alpe d’Huez', distanceM: 12300 })
    const b = await send(phone + '/history', 'GET', undefined, cookie(secondPhone))
    expect((await b.json()).snapshot).toBeNull()
    expect((await send(companion + '/history', 'PUT', snapshot, cookie(firstPhone))).status).toBe(401)

    const result = await send(phone + '/history', 'GET', undefined, cookie(firstPhone))
    expect((await result.json()).snapshot.rides[0]).not.toHaveProperty('samples')
    await send(companion + '/history', 'PUT', { ...snapshot, rides: [] }, first)
    expect((await (await send(phone + '/history', 'GET', undefined, cookie(firstPhone))).json()).snapshot.rides).toEqual([])
  })

  it('expires pairing codes, consumes a code once across concurrent requests, and revokes sessions', async () => {
    const first = await login('First')
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1766130000000)
    const expired = await pair(first)
    clock.mockReturnValue(1766130600001)
    expect((await redeem(expired)).status).toBe(401)
    const next = await pair(first)
    const responses = await Promise.all([redeem(next), redeem(next)])
    expect(responses.map((response) => response.status).sort()).toEqual([204, 401])
    const firstPhone = cookie(responses.find((response) => response.ok)!)
    const newPhone = cookie(await redeem(await pair(first)))
    expect((await send(phone + '/history', 'GET', undefined, firstPhone)).status).toBe(401)
    expect((await send(phone + '/history', 'GET', undefined, newPhone)).status).toBe(200)
    const signOut = await send(phone + '/session', 'DELETE', undefined, { ...newPhone, Origin: origin })
    expect(signOut.headers.get('set-cookie')).toContain('Max-Age=0')
    expect((await send(phone + '/history', 'GET', undefined, newPhone)).status).toBe(401)

    const reconnected = cookie(await redeem(await pair(first)))
    await send(companion + '/history', 'PUT', snapshot, first)
    await send(companion + '/history', 'DELETE', undefined, first)
    expect((await send(phone + '/history', 'GET', undefined, reconnected)).status).toBe(401)
    expect((await send(companion + '/history', 'PUT', snapshot, first)).status).toBe(409)
    const finalPhone = cookie(await redeem(await pair(first)))
    const reset = await send(phone + '/history', 'GET', undefined, finalPhone)
    expect((await reset.json()).snapshot).toBeNull()
    await send('/v1/me', 'DELETE', undefined, first)
    expect((await send(phone + '/history', 'GET', undefined, finalPhone)).status).toBe(401)
  })
})
