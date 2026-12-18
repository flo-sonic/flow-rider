import type { RoutePoint } from '../route/RouteBuilder'
import { stepSpeed, type PhysicsConfig } from './SpeedModel'
import { bearingDeg, headwindMs } from './wind'

export interface RouteWind {
  windSpeedMs: number
  windFromDeg: number
}

const STEP_S = 0.2
export const MAX_SIMULATION_S = 24 * 3600

export function routeHeadwinds(points: RoutePoint[], wind: RouteWind | null): number[] {
  return wind ? points.slice(0, -1).map((_, i) => headwindMs(wind.windSpeedMs, wind.windFromDeg, bearingDeg(points, i))) : []
}

/** Simulate one lap from rest with the ride's momentum model and interpolate each boundary crossing. */
export function simulateRoute(
  points: RoutePoint[], powerW: number[], config: PhysicsConfig, headwinds: number[], limitS = MAX_SIMULATION_S,
): { timeS: number[]; totalS: number; averageW: number } {
  const timeS = [0]
  const last = points.length - 1
  let index = 0
  let distance = 0
  let speed = 0
  let work = 0
  for (let tick = 0; tick * STEP_S < limitS; tick++) {
    const power = powerW[index]
    speed = stepSpeed(speed, power, points[index].gradientPercent, config, STEP_S, headwinds[index] ?? 0)
    if (speed === 0) break // this power cannot move the rider on the current grade
    const next = distance + speed * STEP_S
    while (index < last && points[index + 1].distanceFromStartM <= next) {
      const elapsed = (points[index + 1].distanceFromStartM - distance) / speed
      const time = tick * STEP_S + elapsed
      timeS.push(time)
      if (++index === last) return { timeS, totalS: time, averageW: (work + power * elapsed) / time }
    }
    work += power * STEP_S
    distance = next
  }
  return { timeS, totalS: Infinity, averageW: 0 }
}
