import { create } from 'zustand'
import type { PhysicsConfig } from '../physics/SpeedModel'
import type { PacingResult } from './pacingResult'
import type { Weather } from '../weather/weather'
import type { RoutePoint } from '../route/RouteBuilder'
import { ghostDistanceAt, ghostTimeAt, type GhostTrace } from './ghost'
import { planDistanceAt, planTimeAt, type PacingPlan } from './pacing'

/** What a free ride races: a past ride on the same route, or a pacing plan for a target time. */
export type Pacer =
  | { kind: 'ghost'; label: string; trace: GhostTrace; startS?: number; startM?: number } // start: a lap of this ride
  | { kind: 'plan'; plan: PacingPlan; points: RoutePoint[]; weather: Weather | null; config: PhysicsConfig; pacing: PacingResult }

export const PacerStore = create<{ pacer: Pacer | null }>(() => ({ pacer: null }))

/** Distance (over all laps) the pacer has covered after `tS` of moving time; null once a ghost's ride is over. */
export function pacerDistanceAt(p: Pacer, tS: number): number | null {
  if (p.kind === 'plan') return tS >= p.plan.totalS ? null : planDistanceAt(p.plan, p.points, tS)
  const d = ghostDistanceAt(p.trace, tS - (p.startS ?? 0))
  return d === null ? null : d + (p.startM ?? 0)
}

/** When the pacer had covered `totalM`; null if a ghost never got that far. */
export function pacerTimeAt(p: Pacer, totalM: number): number | null {
  if (p.kind === 'plan') return totalM > p.plan.routeLengthM ? null : planTimeAt(p.plan, p.points, totalM)
  const t = ghostTimeAt(p.trace, totalM - (p.startM ?? 0))
  return t === null ? null : t + (p.startS ?? 0)
}
