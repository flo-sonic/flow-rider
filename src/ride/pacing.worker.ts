import { buildPacingPlan, buildPowerPlan } from './pacing'
import type { RoutePoint } from '../route/RouteBuilder'
import type { PhysicsConfig } from '../physics/SpeedModel'
import type { RouteWind } from '../physics/RouteSimulation'

export interface PlanRequest {
  mode: 'power' | 'time'
  value: number
  points: RoutePoint[]
  config: PhysicsConfig
  wind: RouteWind | null
  capW: number
}

self.onmessage = ({ data }: MessageEvent<PlanRequest>) => {
  const { mode, value, points, config, wind, capW } = data
  const build = mode === 'power' ? buildPowerPlan : buildPacingPlan
  self.postMessage(build(points, value, config, wind, capW))
}
