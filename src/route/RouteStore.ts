import { create } from 'zustand'
import { type RoutePoint, sampleRoute, segmentIndexAt } from './RouteBuilder'

export interface RouteState {
  name: string
  points: RoutePoint[]
  currentIndex: number // start of the segment the rider is on
  currentDistanceM: number // position on the route, within the current lap
  lap: number // laps completed: past the top the rider starts again at the bottom
  totalDistanceM: number // ridden over all laps
  load: (points: RoutePoint[], name: string) => void
  advance: (distanceDeltaM: number) => void
  currentGradient: () => number
  lookAheadGradient: (seconds: number, speedMs: number) => number
}

export const RouteStore = create<RouteState>((set, get) => ({
  name: '',
  points: [],
  currentIndex: 0,
  currentDistanceM: 0,
  lap: 0,
  totalDistanceM: 0,

  load: (points, name) => set({ points, name, currentIndex: 0, currentDistanceM: 0, lap: 0, totalDistanceM: 0 }),

  advance: (distanceDeltaM) => {
    const { points, currentIndex, currentDistanceM, lap, totalDistanceM } = get()
    if (points.length < 2 || distanceDeltaM <= 0) return
    const end = points[points.length - 1].distanceFromStartM
    let d = currentDistanceM + distanceDeltaM
    let laps = lap
    let i = currentIndex
    if (end > 0 && d >= end) {
      const wraps = Math.floor(d / end)
      d -= wraps * end
      laps += wraps
      i = 0
    }
    while (i < points.length - 2 && points[i + 1].distanceFromStartM <= d) i++
    set({ currentDistanceM: d, currentIndex: i, lap: laps, totalDistanceM: totalDistanceM + distanceDeltaM })
  },

  currentGradient: () => {
    const { points, currentIndex } = get()
    return points.length ? points[currentIndex].gradientPercent : 0
  },

  // The trainer motor needs a moment to respond, so it is commanded with the grade a few
  // seconds ahead of the rider.
  lookAheadGradient: (seconds, speedMs) => {
    const { points, currentDistanceM } = get()
    if (!points.length) return 0
    const end = points[points.length - 1].distanceFromStartM
    const ahead = currentDistanceM + seconds * speedMs
    return points[segmentIndexAt(points, end > 0 ? ahead % end : ahead)].gradientPercent
  },
}))

export const currentRouteSample = () => {
  const { points, currentDistanceM } = RouteStore.getState()
  return sampleRoute(points, currentDistanceM)
}
