import { buildPacingPlan } from './pacing'
import type { RoutePoint } from '../route/RouteBuilder'
import type { PhysicsConfig } from '../physics/SpeedModel'
import type { RouteWind } from '../physics/RouteSimulation'

export interface PlanRequest {
  targetS: number
  points: RoutePoint[]
  config: PhysicsConfig
  wind: RouteWind | null
  capW: number
}

self.onmessage = ({ data }: MessageEvent<PlanRequest>) => {
  const { targetS, points, config, wind, capW } = data
  self.postMessage(buildPacingPlan(points, targetS, config, wind, capW))
}
