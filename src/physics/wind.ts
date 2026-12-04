import type { RoutePoint } from '../route/RouteBuilder'
import { AIR_DENSITY, type PhysicsConfig } from './SpeedModel'

/**
 * Forecast wind is measured 10 m above open ground; a rider's body is at ~1 m, where the log
 * wind profile (roughness ~0.1 m) gives roughly half of it.
 */
export const RIDER_HEIGHT_WIND_FACTOR = 0.5

/** Compass bearing (0 = north, 90 = east) of the route segment starting at point i. */
export function bearingDeg(points: RoutePoint[], i: number): number {
  if (points.length < 2) return 0
  const a = points[Math.min(i, points.length - 2)]
  const b = points[Math.min(i, points.length - 2) + 1]
  return ((Math.atan2(b.x - a.x, b.z - a.z) * 180) / Math.PI + 360) % 360
}

/**
 * Wind along the direction of travel at rider height: > 0 headwind, < 0 tailwind.
 * `windFromDeg` is where the wind comes from (meteorological convention).
 */
export function headwindMs(windSpeed10mMs: number, windFromDeg: number, travelBearingDeg: number): number {
  return windSpeed10mMs * RIDER_HEIGHT_WIND_FACTOR * Math.cos(((windFromDeg - travelBearingDeg) * Math.PI) / 180)
}

/**
 * The extra (or saved) air drag of the wind at speed v, as the gradient that would cost the
 * same force. Added to the grade sent to the trainer, so a headwind is felt in the legs.
 */
export function windGradePercent(speedMs: number, headwind: number, config: PhysicsConfig): number {
  const air = speedMs + headwind
  const extraDragN = 0.5 * AIR_DENSITY * config.CdA * (air * Math.abs(air) - speedMs * speedMs)
  return (extraDragN / ((config.riderMassKg + config.bikeMassKg) * 9.81)) * 100
}
