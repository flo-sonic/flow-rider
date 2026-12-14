import { create } from 'zustand'
import type { RouteSegment } from '../route/segments'

/** A segment the rider is on: when they crossed its start (ride moving time). */
export interface ActiveEffort { segment: RouteSegment; startS: number }
export interface SegmentResult { segment: RouteSegment; timeS: number; finishedAtS: number }

export interface Timing {
  active: ActiveEffort[]
  results: SegmentResult[]
  lastM: number // route position at the previous update
  lastS: number // moving time at the previous update
}

export const initialTiming = (): Timing => ({ active: [], results: [], lastM: 0, lastS: 0 })

/**
 * Advances segment timing from the previous route position to `routeM` at moving time
 * `nowS`. A segment starts when the rider crosses its start and finishes when they cross its
 * end; crossing times are interpolated between updates. Past the end of the route the rider
 * starts again at the bottom (`routeM` drops), which can start the same segments again.
 */
export function advanceTiming(t: Timing, segments: RouteSegment[], routeM: number, nowS: number, routeEndM: number): Timing {
  const wrapped = routeM < t.lastM
  // The distance covered since the last update, unrolled past the end of the route.
  const covered = wrapped ? routeEndM - t.lastM + routeM : routeM - t.lastM
  if (covered <= 0) return { ...t, lastS: nowS }
  const timeAt = (unrolledM: number) => t.lastS + ((unrolledM - t.lastM) / covered) * (nowS - t.lastS)

  let active = t.active
  const results = [...t.results]
  // Each stretch: [from, to) in route metres, with the offset that unrolls it.
  const stretches = wrapped ? [[t.lastM, routeEndM, 0], [0, routeM, routeEndM]] : [[t.lastM, routeM, 0]]
  for (const [from, to, offset] of stretches) {
    const crossed = (m: number) => from < m && m <= to
    const finished = active.filter((a) => crossed(a.segment.endM))
    for (const a of finished) {
      const finishedAtS = timeAt(a.segment.endM + offset)
      results.push({ segment: a.segment, timeS: finishedAtS - a.startS, finishedAtS })
    }
    active = active.filter((a) => !finished.includes(a))
    // `from <= start` so a segment that starts right at the bottom starts with the first metre.
    for (const segment of segments) {
      if (from <= segment.startM && segment.startM < to && !active.some((a) => a.segment.id === segment.id)) {
        active = [...active, { segment, startS: timeAt(segment.startM + offset) }]
      }
    }
    // Anything still running when the route wraps did not reach its end on this lap.
    if (wrapped && offset === 0) active = []
  }
  return { active, results, lastM: routeM, lastS: nowS }
}

/** Live segment timing for the ride in progress. */
interface SegmentTimerState extends Timing {
  segments: RouteSegment[]
  setSegments: (segments: RouteSegment[]) => void
  reset: (startM?: number) => void
  update: (routeM: number, nowS: number, routeEndM: number) => void
}

export const SegmentTimer = create<SegmentTimerState>((set, get) => ({
  segments: [],
  ...initialTiming(),
  setSegments: (segments) => set({ segments, ...initialTiming() }),
  reset: (startM = 0) => set({ ...initialTiming(), lastM: startM }),
  update: (routeM, nowS, routeEndM) => {
    const { segments, ...timing } = get()
    if (segments.length) set(advanceTiming(timing, segments, routeM, nowS, routeEndM))
  },
}))
