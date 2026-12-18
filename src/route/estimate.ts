import { simulateRoute } from '../physics/RouteSimulation'
import type { PhysicsConfig } from '../physics/SpeedModel'
import type { RoutePoint } from './RouteBuilder'

/** Default effort for the route preview: an endurance pace of 2.5 W/kg, rounded to 10 W. */
export const typicalPowerW = (riderMassKg: number) => Math.round((riderMassKg * 2.5) / 10) * 10

/** Riding time in calm conditions at a steady power. */
export function estimateRideTimeS(points: RoutePoint[], powerW: number, config: PhysicsConfig): number {
  if (points.length < 2) return 0
  return simulateRoute(points, points.slice(0, -1).map(() => powerW), config, []).totalS
}
