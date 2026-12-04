import { describe, expect, it } from 'vitest'
import { advanceTiming, initialTiming, type Timing } from '../../src/ride/segmentTimer'
import type { RouteSegment } from '../../src/route/segments'

const seg = (id: number, startM: number, endM: number): RouteSegment => ({
  id, name: `S${id}`, startM, endM, distanceM: endM - startM, avgGrade: 5, climbCategory: 0, komS: null, qomS: null, prS: null,
})

/** Rides at a constant 10 m/s in 1 s updates to `toM` (unrolled past `endM` for laps). */
function ride(segments: RouteSegment[], toM: number, endM = 10_000, from: Timing = initialTiming()) {
  let t = from
  for (let s = 1; s * 10 <= toM; s++) t = advanceTiming(t, segments, (s * 10) % endM, s, endM)
  return t
}

describe('advanceTiming', () => {
  it('times a segment from crossing its start to crossing its end', () => {
    const t = ride([seg(1, 1005, 2005)], 3000)
    expect(t.active).toEqual([])
    expect(t.results).toHaveLength(1)
    expect(t.results[0].timeS).toBeCloseTo(100) // 1000 m at 10 m/s, crossings between updates
    expect(t.results[0].finishedAtS).toBeCloseTo(200.5)
  })

  it('reports a segment in progress', () => {
    const t = ride([seg(1, 500, 2000)], 1200)
    expect(t.active.map((a) => [a.segment.id, a.startS])).toEqual([[1, 50]])
    expect(t.results).toEqual([])
  })

  it('starts a segment that begins at the bottom of the route with the first metre', () => {
    const t = ride([seg(1, 0, 300)], 400)
    expect(t.results[0].timeS).toBeCloseTo(30)
  })

  it('times overlapping segments independently', () => {
    const t = ride([seg(1, 100, 5000), seg(2, 1000, 2000)], 6000)
    expect(t.results.map((r) => [r.segment.id, Math.round(r.timeS)])).toEqual([[2, 100], [1, 490]])
  })

  it('times a segment ending at the top, then again on the next lap', () => {
    const t = ride([seg(1, 9000, 10_000)], 21_000)
    expect(t.results.map((r) => Math.round(r.timeS))).toEqual([100, 100])
  })

  it('drops an effort that does not finish before the route starts again', () => {
    // A segment whose end lies beyond the route's end (rounding) never finishes; it is dropped at the wrap.
    const t = ride([seg(1, 9500, 10_200)], 10_500)
    expect(t.active).toEqual([])
    expect(t.results).toEqual([])
  })

  it('does nothing while the rider stands still', () => {
    const t0 = ride([seg(1, 50, 500)], 100)
    const t1 = advanceTiming(t0, [seg(1, 50, 500)], t0.lastM, t0.lastS + 30, 10_000)
    expect(t1.active).toEqual(t0.active)
    expect(t1.lastS).toBe(t0.lastS + 30)
  })
})
