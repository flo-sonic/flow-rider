import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { readRides, writeRides } from '../../electron/rides.mjs'
import { linkStrava, parseRides, removeRide, toRecord, totals, upsertRide, type RideRecord } from '../../src/ride/history'
import type { RideSample } from '../../src/ride/MetricsBuffer'

const samples = (start: number, n: number): RideSample[] =>
  Array.from({ length: n }, (_, i) => ({
    timestampS: start + i, power: 200, speedKmh: 30, cadence: 90, heartRate: 0,
    distanceM: i * 8, elevationM: i * 0.5, gradient: 5, lat: 0, lon: 0,
  }))

const rec = (start: number) => toRecord(samples(start, 60), 'Test climb')!

describe('ride history records', () => {
  it('builds a record with a stable id from the ride', () => {
    const r = rec(1000)
    expect(r).toMatchObject({ id: '1000', startedAt: 1000, routeName: 'Test climb' })
    expect(r.summary).toMatchObject({ movingTimeS: 60, avgPower: 200, distanceM: 59 * 8 })
    expect(rec(1000)).toEqual(r)
  })

  it('keeps the training result with the ride, and drops a malformed one on load', () => {
    const training = { id: 'threshold-2x20', name: '2 × 20 min Threshold', ftpW: 250, completed: false, efforts: [] }
    const r = toRecord(samples(1000, 60), 'Test climb', training)!
    expect(r.training).toEqual(training)
    expect(toRecord(samples(1000, 60), 'Test climb')).not.toHaveProperty('training')
    const [ok, bad] = parseRides([r, { ...rec(2000), training: { name: 42 } }]).sort((a, b) => a.startedAt - b.startedAt)
    expect(ok.training).toEqual(training)
    expect(bad).not.toHaveProperty('training')
  })

  it('keeps a ramp test result with the ride, and drops a malformed one on load', () => {
    const ftpTest = { bestMinuteW: 327, ftpW: 245 }
    const r = toRecord(samples(1000, 60), 'Test climb', undefined, ftpTest)!
    expect(r.ftpTest).toEqual(ftpTest)
    expect(rec(1000)).not.toHaveProperty('ftpTest')
    const [ok, bad] = parseRides([r, { ...rec(2000), ftpTest: { ftpW: 'x' } }]).sort((a, b) => a.startedAt - b.startedAt)
    expect(ok.ftpTest).toEqual(ftpTest)
    expect(bad).not.toHaveProperty('ftpTest')
    expect(bad.summary.movingTimeS).toBe(60)
  })

  it("keeps the rider's FTP with the ride, and drops a malformed one on load", () => {
    const r = toRecord(samples(1000, 60), 'Test climb', undefined, undefined, null, 260)!
    expect(r.ftpW).toBe(260)
    expect(rec(1000)).not.toHaveProperty('ftpW')
    const [ok, bad] = parseRides([r, { ...rec(2000), ftpW: -5 }]).sort((a, b) => a.startedAt - b.startedAt)
    expect(ok.ftpW).toBe(260)
    expect(bad).not.toHaveProperty('ftpW')
  })

  it('skips a ride without data', () => {
    expect(toRecord([], 'x')).toBeNull()
  })

  it('skips a test ride shorter than 100 m', () => {
    expect(toRecord(samples(1000, 12), 'x')).toBeNull() // 88 m
    expect(toRecord(samples(1000, 14), 'x')).not.toBeNull() // 104 m
  })

  it('keeps one copy per ride, newest first, and keeps the Strava link on re-save', () => {
    let rides: RideRecord[] = []
    rides = upsertRide(rides, rec(1000))
    rides = upsertRide(rides, rec(5000))
    rides = linkStrava(rides, '1000', '42')
    rides = upsertRide(rides, rec(1000))
    expect(rides.map((r) => r.id)).toEqual(['5000', '1000'])
    expect(rides[1].stravaActivityId).toBe('42')
    expect(removeRide(rides, '5000').map((r) => r.id)).toEqual(['1000'])
  })

  it('adds up totals', () => {
    expect(totals([rec(1000), rec(5000)])).toMatchObject({ count: 2, movingTimeS: 120, distanceM: 2 * 59 * 8 })
  })

  it('drops malformed stored entries', () => {
    expect(parseRides({})).toEqual([])
    expect(parseRides([rec(1000), { id: 1 }, null]).map((r) => r.id)).toEqual(['1000'])
  })
})

describe('ride history file', () => {
  it('round-trips, and reads a missing file as empty', async () => {
    const file = path.join(await mkdtemp(path.join(tmpdir(), 'rides-')), 'rides.json')
    expect(await readRides(file)).toEqual([])
    await writeRides(file, [rec(1000)])
    expect(await readRides(file)).toEqual([rec(1000)])
    expect((await readdir(path.dirname(file))).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })

  it('moves a damaged file aside instead of losing it', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'rides-'))
    const file = path.join(dir, 'rides.json')
    await writeFile(file, '{not json')
    expect(await readRides(file)).toEqual([])
    const kept = (await readdir(dir)).find((f) => f.startsWith('rides.json.corrupt-'))!
    expect(await readFile(path.join(dir, kept), 'utf8')).toBe('{not json')
  })
})
