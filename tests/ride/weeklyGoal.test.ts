import { describe, expect, it } from 'vitest'
import { parseRides, toRecord, type RideRecord } from '../../src/ride/history'
import type { RideSample } from '../../src/ride/MetricsBuffer'
import { weekStartS, weeklyProgress, zoneSplit } from '../../src/ride/weeklyGoal'

// 10 s at 100 W (Z1 at 250 W FTP), then 10 s at 250 W (Z4); 10 m and 1 m up per second.
const samples = (start: number): RideSample[] =>
  Array.from({ length: 20 }, (_, i) => ({
    timestampS: start + i, power: i < 10 ? 100 : 250, speedKmh: 36, cadence: 90, heartRate: 0,
    distanceM: (i + 1) * 10, elevationM: i, gradient: 10, lat: 0, lon: 0,
  }))

// Wednesday 2026-12-02 12:00 local; its week starts Monday 2026-11-30 00:00.
const NOW = new Date(2026, 11, 2, 12).getTime()
const MONDAY = new Date(2026, 10, 30).getTime() / 1000

describe('weekly goal', () => {
  it('starts the week on Monday at midnight', () => {
    expect(weekStartS(NOW)).toBe(MONDAY)
    expect(weekStartS(new Date(2026, 10, 30, 0, 0, 1).getTime())).toBe(MONDAY)
    expect(weekStartS(new Date(2026, 11, 6, 23, 59).getTime())).toBe(MONDAY) // Sunday
  })

  it('splits time, distance and climbing by power zone, adding up to the ride totals', () => {
    const z = zoneSplit(samples(0), 250)
    expect(z.timeS).toEqual([10, 0, 0, 10, 0, 0, 0])
    expect(z.distanceM).toEqual([100, 0, 0, 100, 0, 0, 0])
    expect(z.gainM[0] + z.gainM[3]).toBe(19)
    const r = toRecord(samples(0), 'x', undefined, undefined, null, 250)!
    expect(z.distanceM.reduce((a, b) => a + b)).toBe(r.summary.distanceM)
    expect(r.zones).toEqual(z)
  })

  it('uses the summary’s climbing threshold and preserves the total for older rides', () => {
    const heights = [0, 1, 0, 2, 0, 1, 3, 5, 6, 5, 6, 1]
    const profile = samples(MONDAY).slice(0, heights.length).map((s, i) => ({ ...s, elevationM: heights[i] }))
    const ride = toRecord(profile, 'Hills', undefined, undefined, null, 250)!
    const goal = { metric: 'elevation', target: 20 } as const
    expect(ride.summary.elevationGainM).toBe(6)
    expect(weeklyProgress([ride], goal, NOW)).toMatchObject({ done: 6, unzoned: 0 })
    const legacy = { ...ride, zones: { ...ride.zones!, gainM: [8, 0, 0, 2, 0, 0, 0] } }
    expect(weeklyProgress([legacy], goal, NOW)).toMatchObject({ done: 6, unzoned: 6 })
  })

  it('counts only this week\'s rides, and older rides without a split as unzoned', () => {
    const thisWeek = toRecord(samples(MONDAY + 3600), 'a', undefined, undefined, null, 250)!
    const legacy = { ...toRecord(samples(MONDAY + 7200), 'b')!, id: 'legacy' }
    const lastWeek = toRecord(samples(MONDAY - 3600), 'c', undefined, undefined, null, 250)!
    const p = weeklyProgress([thisWeek, legacy, lastWeek], { metric: 'distance', target: 800 }, NOW)
    expect(p.perZone).toEqual([100, 0, 0, 100, 0, 0, 0])
    expect(p.unzoned).toBe(200)
    expect(p.done).toBe(400)
    expect(p.fraction).toBe(0.5)
    expect(weeklyProgress([thisWeek], { metric: 'time', target: 40 }, NOW).fraction).toBe(0.5)
  })

  it('drops a malformed zone split on load, keeping the ride', () => {
    const r = toRecord(samples(MONDAY), 'a', undefined, undefined, null, 250)!
    const [loaded] = parseRides([{ ...r, zones: { timeS: [1] } } as unknown as RideRecord])
    expect(loaded).not.toHaveProperty('zones')
    expect(loaded.summary.distanceM).toBe(200)
  })
})
