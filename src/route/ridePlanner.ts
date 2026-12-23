import { simulateRoute } from '../physics/RouteSimulation'
import type { PhysicsConfig } from '../physics/SpeedModel'
import { findHairpins } from '../world/roadside'
import { sampleRoute, segmentIndexAt, type RoutePoint } from './RouteBuilder'

export interface RideOuting {
  startM: number
  endM: number
  bend?: number
  powerW?: number
}

export interface RidePlan extends RideOuting {
  powerW: number
  timeS: number
}

export type PlanStart = 'bottom' | 'finish'

const MIN_PLANNED_M = 100
const BEND_PREFERENCE_S = 180

/** Simulates a fresh start at the actual road position, including on an uphill. */
function simulateFrom(points: RoutePoint[], startM: number, powerW: number, config: PhysicsConfig, limitS?: number) {
  let road = points
  if (startM > 0) {
    const start = sampleRoute(points, startM)
    road = [{ ...start, distanceFromStartM: 0 }, ...points.slice(start.index + 1).map((point) => ({
      ...point, distanceFromStartM: point.distanceFromStartM - startM,
    }))]
  }
  return { road, ...simulateRoute(road, Array<number>(road.length - 1).fill(powerW), config, [], limitS) }
}

/** Find a fixed finish within the budget or a start that leaves time to reach the route finish. */
export function planRide(
  points: RoutePoint[], hairpins: number | undefined, powerW: number, config: PhysicsConfig,
  budgetS: number, start: PlanStart | number, markerSpacingM = 1000,
): RidePlan | null {
  const endM = points.at(-1)?.distanceFromStartM ?? 0
  if (points.length < 2 || !Number.isFinite(powerW) || powerW <= 0 ||
    !Number.isFinite(budgetS) || budgetS <= 0 || !Number.isFinite(markerSpacingM) || markerSpacingM <= 0) return null
  const startM = typeof start === 'number' ? start : 0
  if (!Number.isFinite(startM) || startM < 0 || startM >= endM) return null

  // Keep the whole ride whenever it fits. The extra step accommodates an exact budget boundary.
  const trip = simulateFrom(points, startM, powerW, config, budgetS + 0.2)
  if (trip.totalS <= budgetS) return { startM, endM, timeS: trip.totalS, powerW }

  if (start === 'finish') {
    // Find a start near the longest remaining stretch that fits. Every candidate starts from rest.
    let lo = 0
    let hi = endM - MIN_PLANNED_M
    if (hi <= 0) return null
    let timeS = simulateFrom(points, hi, powerW, config, budgetS + 0.2).totalS
    if (timeS > budgetS) return null
    while (hi - lo > 10) {
      const mid = (lo + hi) / 2
      const time = simulateFrom(points, mid, powerW, config, budgetS + 0.2).totalS
      if (time <= budgetS) { hi = mid; timeS = time }
      else lo = mid
    }
    return { startM: hi, endM, timeS, powerW }
  }

  const timeAt = (stationM: number): number => {
    const distanceM = stationM - startM
    const i = segmentIndexAt(trip.road, distanceM)
    const a = trip.road[i].distanceFromStartM
    const b = trip.road[i + 1].distanceFromStartM
    const from = trip.timeS[i]
    const to = trip.timeS[i + 1]
    return to === undefined ? Infinity : b > a ? from + ((distanceM - a) / (b - a)) * (to - from) : from
  }
  const lastReach = trip.road[trip.timeS.length - 1].distanceFromStartM + startM
  const eligible = (stationM: number) => stationM - startM >= MIN_PLANNED_M && stationM < endM
  let marker = Math.floor(lastReach / markerSpacingM) * markerSpacingM
  if (timeAt(marker) > budgetS || marker >= endM) marker -= markerSpacingM
  const markerTime = eligible(marker) ? timeAt(marker) : -Infinity
  const bend = hairpins && findHairpins(points, hairpins).reverse().find((h) => {
    if (!h.number || !eligible(h.distanceM)) return false
    const time = timeAt(h.distanceM)
    return time <= budgetS && time >= markerTime - BEND_PREFERENCE_S
  })
  if (bend) return { startM, endM: bend.distanceM, timeS: timeAt(bend.distanceM), bend: bend.number, powerW }
  if (markerTime > 0) return { startM, endM: marker, timeS: markerTime, powerW }
  // An especially short window or steep road can fall between the start and the first marker.
  const i = trip.timeS.findIndex((time) => time > budgetS)
  const first = i === -1 ? trip.timeS.length - 1 : i - 1
  const availableM = startM + trip.road[first].distanceFromStartM
  const stationM = Math.floor(availableM / (markerSpacingM / 10)) * (markerSpacingM / 10)
  return eligible(stationM) ? { startM, endM: stationM, timeS: timeAt(stationM), powerW } : null
}
