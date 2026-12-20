import type { RouteWind } from '../physics/RouteSimulation'
import type { PhysicsConfig } from '../physics/SpeedModel'

export interface PacingResult {
  version: 1
  mode: 'power' | 'time' // saved rides can still contain a power-based plan
  conditions: 'calm' | 'snapshot' | 'unavailable'
  config: PhysicsConfig
  capW: number
  wind: RouteWind | null
  capturedAt?: number
  expectedS: number
  targetS?: number
  averageW: number
  actualS?: number
}

export function isPacingResult(raw: unknown): raw is PacingResult {
  const x = raw as PacingResult
  return !!x && x.version === 1 && (x.mode === 'power' || x.mode === 'time') &&
    ['calm', 'snapshot', 'unavailable'].includes(x.conditions) &&
    Number.isFinite(x.expectedS) && x.expectedS > 0 && Number.isFinite(x.averageW) && Number.isFinite(x.capW) &&
    !!x.config && [x.config.riderMassKg, x.config.bikeMassKg, x.config.CdA, x.config.Crr].every(Number.isFinite) &&
    (x.wind === null || (!!x.wind && Number.isFinite(x.wind.windSpeedMs) && Number.isFinite(x.wind.windFromDeg))) &&
    (x.targetS === undefined || Number.isFinite(x.targetS)) && (x.actualS === undefined || Number.isFinite(x.actualS))
}
