import { create } from 'zustand'
import type { RoutePoint } from '../route/RouteBuilder'
import { ghostDistanceAt, ghostTimeAt, type GhostTrace } from './ghost'
import { planDistanceAt, planTimeAt, type PacingPlan } from './pacing'

/** What a free ride races: a past ride on the same route, or a pacing plan for a target time. */
export type Pacer =
  | { kind: 'ghost'; label: string; trace: GhostTrace }
  | { kind: 'plan'; plan: PacingPlan; points: RoutePoint[] }

export const PacerStore = create<{ pacer: Pacer | null }>(() => ({ pacer: null }))

/** Distance (over all laps) the pacer has covered after `tS` of moving time; null once a ghost's ride is over. */
export const pacerDistanceAt = (p: Pacer, tS: number): number | null =>
  p.kind === 'ghost' ? ghostDistanceAt(p.trace, tS) : planDistanceAt(p.plan, p.points, tS)

/** When the pacer had covered `totalM`; null if a ghost never got that far. */
export const pacerTimeAt = (p: Pacer, totalM: number): number | null =>
  p.kind === 'ghost' ? ghostTimeAt(p.trace, totalM) : planTimeAt(p.plan, p.points, totalM)
