import { create } from 'zustand'
import { type RoutePoint, sampleRoute, segmentIndexAt } from './RouteBuilder'

export interface RouteState {
  name: string
  points: RoutePoint[]
  currentIndex: number // start of the segment the rider is on
  currentDistanceM: number
  finished: boolean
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
  finished: false,

  load: (points, name) => set({ points, name, currentIndex: 0, currentDistanceM: 0, finished: false }),

  advance: (distanceDeltaM) => {
    const { points, currentIndex, currentDistanceM, finished } = get()
    if (finished || points.length < 2 || distanceDeltaM <= 0) return
    const end = points[points.length - 1].distanceFromStartM
    const d = Math.min(end, currentDistanceM + distanceDeltaM)
    let i = currentIndex
    while (i < points.length - 2 && points[i + 1].distanceFromStartM <= d) i++
    set({ currentDistanceM: d, currentIndex: i, finished: d >= end })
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
    return points[segmentIndexAt(points, currentDistanceM + seconds * speedMs)].gradientPercent
  },
}))

export const currentRouteSample = () => {
  const { points, currentDistanceM } = RouteStore.getState()
  return sampleRoute(points, currentDistanceM)
}
