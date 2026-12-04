import { computeSpeed, type PhysicsConfig } from '../physics/SpeedModel'
import type { RoutePoint } from './RouteBuilder'

/** Default effort for the route preview: an endurance pace of 2.5 W/kg, rounded to 10 W. */
export const typicalPowerW = (riderMassKg: number) => Math.round((riderMassKg * 2.5) / 10) * 10

/** Riding time for the whole route at a steady power, from the same speed model the ride uses. */
export function estimateRideTimeS(points: RoutePoint[], powerW: number, config: PhysicsConfig): number {
  let t = 0
  let v = 0
  for (let i = 0; i < points.length - 1; i++) {
    const d = points[i + 1].distanceFromStartM - points[i].distanceFromStartM
    v = computeSpeed(powerW, points[i].gradientPercent, config, v)
    t += d / Math.max(v, 0.5)
  }
  return t
}
