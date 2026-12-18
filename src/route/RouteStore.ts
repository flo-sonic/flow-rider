import { practiceEntryM, type PracticeSection } from '../ride/sectionPractice'
import { create } from 'zustand'
import { type RoutePoint, sampleRoute, segmentIndexAt } from './RouteBuilder'

/** What the 3D world needs to know about the route besides its points. */
export interface RouteMeta {
  practice?: PracticeSection
  id?: string // preset or imported route id
  subtitle?: string // "Start → End (ref)": town signs at either end
  hairpins?: number // official count of numbered hairpins (famous climbs)
  surfaces?: SurfaceRun[] // stretches that aren't asphalt (preset routes, from OpenStreetMap)
}

export type Surface = 'asphalt' | 'cobbles' | 'concrete'
export interface SurfaceRun { fromM: number; toM: number; surface: Surface }

export interface RouteState {
  name: string
  meta: RouteMeta
  points: RoutePoint[]
  currentIndex: number // start of the segment the rider is on
  currentDistanceM: number // position on the route, within the current lap
  lap: number // laps completed: past the top the rider starts again at the bottom
  totalDistanceM: number // ridden over all laps
  load: (points: RoutePoint[], name: string, meta?: RouteMeta, startM?: number) => void
  advance: (distanceDeltaM: number) => void
  currentGradient: () => number
  lookAheadGradient: (seconds: number, speedMs: number) => number
}

export const RouteStore = create<RouteState>((set, get) => ({
  name: '',
  meta: {},
  points: [],
  currentIndex: 0,
  currentDistanceM: 0,
  lap: 0,
  totalDistanceM: 0,

  load: (points, name, meta = {}, startM = 0) => {
    // A demo preview starts partway along the route with zero distance ridden.
    const currentDistanceM = startM > 0 && startM < (points.at(-1)?.distanceFromStartM ?? 0) ? startM : 0
    set({ points, name, meta, currentIndex: segmentIndexAt(points, currentDistanceM), currentDistanceM, lap: 0, totalDistanceM: 0 })
  },

  advance: (distanceDeltaM) => {
    const { points, currentIndex, currentDistanceM, lap, totalDistanceM, meta } = get()
    if (points.length < 2 || distanceDeltaM <= 0) return
    const end = points[points.length - 1].distanceFromStartM
    let d = currentDistanceM + distanceDeltaM
    let laps = lap
    let i = currentIndex
    if (meta.practice) d = Math.min(d, meta.practice.endM)
    else if (end > 0 && d >= end) {
      const wraps = Math.floor(d / end)
      d -= wraps * end
      laps += wraps
      i = 0
    }
    while (i < points.length - 2 && points[i + 1].distanceFromStartM <= d) i++
    set({ currentDistanceM: d, currentIndex: i, lap: laps, totalDistanceM: meta.practice ? d - practiceEntryM(meta.practice) : totalDistanceM + distanceDeltaM })
  },

  currentGradient: () => {
    const { points, currentIndex } = get()
    return points.length ? points[currentIndex].gradientPercent : 0
  },

  // The trainer motor needs a moment to respond, so it is commanded with the grade a few
  // seconds ahead of the rider.
  lookAheadGradient: (seconds, speedMs) => {
    const { points, currentDistanceM, meta } = get()
    if (!points.length) return 0
    const end = points[points.length - 1].distanceFromStartM
    const ahead = currentDistanceM + seconds * speedMs
    const at = meta.practice ? Math.min(ahead, meta.practice.endM) : end > 0 ? ahead % end : ahead
    return points[segmentIndexAt(points, at)].gradientPercent
  },
}))

export const currentRouteSample = () => {
  const { points, currentDistanceM } = RouteStore.getState()
  return sampleRoute(points, currentDistanceM)
}
