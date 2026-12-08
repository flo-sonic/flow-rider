import { describe, expect, it } from 'vitest'
import type { RideRecord } from '../../src/ride/history'
import { addWeeks, change, historyItems, lastWeeks, weeklyAverage } from '../../src/ride/weeks'

// Local-time dates, so the tests hold in any time zone (and cover DST where the zone has it).
const at = (...a: [number, number, number, number?, number?]) => new Date(a[0], a[1], a[2], a[3] ?? 0, a[4] ?? 0).getTime() / 1000
const ride = (startedAt: number, movingTimeS = 3600, distanceM = 30000, elevationGainM = 300): RideRecord => ({
  id: String(startedAt), startedAt, routeName: 'Test',
  summary: { movingTimeS, distanceM, elevationGainM } as RideRecord['summary'],
})

const NOW = new Date(2026, 11, 9, 12).getTime() // Wednesday 9 Dec 2026, noon
const THIS_MONDAY = at(2026, 11, 7)

describe('weeks', () => {
  it('steps whole calendar weeks, also across a DST change', () => {
    expect(addWeeks(THIS_MONDAY, -1)).toBe(at(2026, 10, 30))
    expect(addWeeks(at(2026, 2, 23), 1)).toBe(at(2026, 2, 30)) // EU clocks go forward on 29 Mar
    expect(addWeeks(at(2026, 9, 26), -1)).toBe(at(2026, 9, 19)) // ...and back on 25 Oct
  })

  it('puts Sunday 23:59 in the old week and Monday 00:00 in the new one', () => {
    const items = historyItems([ride(at(2026, 11, 6, 23, 59)), ride(at(2026, 11, 7))], NOW)
    expect(items.map((i) => i.kind === 'week' && [i.week.startS, i.week.rides.length])).toEqual([
      [THIS_MONDAY, 1], [at(2026, 10, 30), 1],
    ])
  })

  it('lists weeks newest first, keeps the current week, folds empty weeks into a gap', () => {
    const items = historyItems([ride(at(2026, 10, 25)), ride(at(2026, 10, 3)), ride(at(2026, 10, 4))], NOW)
    expect(items.map((i) => (i.kind === 'week' ? `week ${i.week.rides.length}${i.current ? ' current' : ''}` : `gap ${i.weeks}`)))
      .toEqual(['week 0 current', 'gap 1', 'week 1', 'gap 2', 'week 2'])
    const gap = items[3]
    expect(gap).toMatchObject({ kind: 'gap', fromS: at(2026, 10, 9), toS: at(2026, 10, 23) })
  })

  it('compares the current week with last week up to the same point, other weeks with the whole week before', () => {
    const rides = [
      ride(at(2026, 11, 8, 9)), // this Tuesday
      ride(at(2026, 11, 1, 9), 1800), // last Tuesday: counts
      ride(at(2026, 11, 3, 9), 7200), // last Thursday: still ahead of "now" last week
      ride(at(2026, 10, 24, 9), 600), // the week before
    ]
    const [cur, last, before] = historyItems(rides, NOW)
    expect(cur).toMatchObject({ current: true, prev: { count: 1, movingTimeS: 1800 } })
    expect(last).toMatchObject({ current: false, prev: { count: 1, movingTimeS: 600 } })
    expect(before).toMatchObject({ prev: null }) // nothing to compare with before the first ride
  })

  it('adds up time per weekday', () => {
    const [w] = historyItems([ride(at(2026, 11, 7, 7), 600), ride(at(2026, 11, 7, 19), 900), ride(at(2026, 11, 9, 8), 1200)], NOW)
    expect(w.kind === 'week' && w.week.dayTimeS).toEqual([1500, 0, 1200, 0, 0, 0, 0])
  })

  it('gives the last weeks oldest first, empty ones included', () => {
    const weeks = lastWeeks([ride(at(2026, 11, 8)), ride(at(2026, 10, 18))], NOW, 4)
    expect(weeks.map((w) => [w.startS, w.totals.count])).toEqual([
      [at(2026, 10, 16), 1], [at(2026, 10, 23), 0], [at(2026, 10, 30), 0], [THIS_MONDAY, 1],
    ])
  })

  it('averages finished weeks since the first ride', () => {
    const rides = [ride(at(2026, 11, 8), 9999), ride(at(2026, 10, 24), 3600), ride(at(2026, 10, 25), 3600)]
    const weeks = lastWeeks(rides, NOW, 6)
    // Weeks of 23 Nov (2 h) and 30 Nov (0 h); the current week and those before the first ride don't count.
    expect(weeklyAverage(weeks, NOW, at(2026, 10, 24), 'time')).toEqual({ value: 3600, weeks: 2 })
    expect(weeklyAverage(lastWeeks(rides, NOW, 1), NOW, at(2026, 10, 24), 'time')).toBeNull()
  })

  it('reports change, or "new" when there was nothing before', () => {
    expect(change(150, 100)).toBeCloseTo(0.5)
    expect(change(50, 100)).toBeCloseTo(-0.5)
    expect(change(10, 0)).toBe('new')
    expect(change(0, 0)).toBeNull()
  })

  it('is empty without rides', () => {
    expect(historyItems([], NOW)).toEqual([])
  })
})
