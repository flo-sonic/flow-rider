// Pacing plan for a target time, with more power on steeper sections.
import type { PhysicsConfig } from '../physics/SpeedModel'
import { MAX_SIMULATION_S, routeHeadwinds, simulateRoute, type RouteWind } from '../physics/RouteSimulation'
import { segmentIndexAt, type RoutePoint } from '../route/RouteBuilder'

export interface PacingPlan {
  targetS: number // one lap
  routeLengthM: number
  baseW: number // power at the route's average gradient
  powerW: number[] // per route segment (from point i to i + 1)
  timeS: number[] // planned moving time at each route point
  averageW: number // time-weighted
  totalS: number // expected time when following the displayed power targets
  feasible: boolean // false when the target is too fast for the solver’s power limit
}

const RESPONSE_PER_PCT = 0.03 // +3 % power per 1 % of gradient above the route's average
const MIN_FACTOR = 0.6 // descents: ease off, don't stop pedalling
const MAX_FACTOR = 1.2 // steepest ramps: well above the base, not a sprint
const SMOOTH_M = 100 // grade averaged over ±100 m so the target changes with climbs, not every 10 m
export const MAX_POWER_W = 1500

/** Grade per segment, averaged over a window of road around it. */
function smoothedGrades(points: RoutePoint[]): number[] {
  const n = points.length - 1
  const mid = (i: number) => (points[i].distanceFromStartM + points[i + 1].distanceFromStartM) / 2
  const out: number[] = []
  let lo = 0
  let hi = 0
  let rise = 0
  let run = 0
  for (let i = 0; i < n; i++) {
    while (hi < n && mid(hi) <= mid(i) + SMOOTH_M) {
      const len = points[hi + 1].distanceFromStartM - points[hi].distanceFromStartM
      rise += (points[hi].gradientPercent * len) / 100
      run += len
      hi++
    }
    while (mid(lo) < mid(i) - SMOOTH_M) {
      const len = points[lo + 1].distanceFromStartM - points[lo].distanceFromStartM
      rise -= (points[lo].gradientPercent * len) / 100
      run -= len
      lo++
    }
    out.push(run > 0 ? (rise / run) * 100 : points[i].gradientPercent)
  }
  return out
}

function preparePlan(points: RoutePoint[], config: PhysicsConfig, wind: RouteWind | null, maxPowerW: number) {
  const lengthM = points.at(-1)?.distanceFromStartM ?? 0
  if (!(lengthM > 0) || !Number.isFinite(maxPowerW) || maxPowerW < 5) return null
  const capW = Math.min(MAX_POWER_W, Math.floor(maxPowerW / 5) * 5)
  const meanGrade = ((points[points.length - 1].elevationM - points[0].elevationM) / lengthM) * 100
  const factors = smoothedGrades(points).map((g) =>
    Math.max(MIN_FACTOR, Math.min(MAX_FACTOR, 1 + RESPONSE_PER_PCT * (g - meanGrade))),
  )
  const headwinds = routeHeadwinds(points, wind)
  const simulate = (baseW: number, limitS?: number) => {
    const powerW = factors.map((f) => Math.min(capW, Math.max(5, roundTargetW(baseW * f))))
    return { ...simulateRoute(points, powerW, config, headwinds, limitS), baseW: Math.round(baseW), powerW }
  }
  return { lengthM, capW, simulate }
}

export function buildPowerPlan(
  points: RoutePoint[], baseW: number, config: PhysicsConfig, wind: RouteWind | null = null, maxPowerW = MAX_POWER_W,
): PacingPlan | null {
  if (!Number.isFinite(baseW) || baseW < 5 || baseW > maxPowerW) return null
  const prepared = preparePlan(points, config, wind, maxPowerW)
  if (!prepared) return null
  const result = prepared.simulate(baseW)
  if (!Number.isFinite(result.totalS)) return null
  return { ...result, targetS: result.totalS, routeLengthM: prepared.lengthM, averageW: Math.round(result.averageW), feasible: true }
}

export function buildPacingPlan(
  points: RoutePoint[], targetS: number, config: PhysicsConfig, wind: RouteWind | null = null, maxPowerW = MAX_POWER_W,
): PacingPlan | null {
  if (!(targetS > 0) || targetS > MAX_SIMULATION_S) return null
  const prepared = preparePlan(points, config, wind, maxPowerW)
  if (!prepared) return null
  const { lengthM, capW, simulate } = prepared
  // With rounded watts, the closest plan can finish on either side of the time goal.
  let lo = 1
  let hi = capW / MIN_FACTOR
  let best = simulate(hi)
  if (!Number.isFinite(best.totalS)) return null
  if (best.totalS <= targetS) {
    for (let i = 0; i < 15; i++) {
      const mid = (lo + hi) / 2
      const limitS = Math.min(MAX_SIMULATION_S, targetS + Math.abs(best.totalS - targetS))
      const candidate = simulate(mid, limitS)
      if (Math.abs(candidate.totalS - targetS) < Math.abs(best.totalS - targetS)) best = candidate
      if (candidate.totalS > targetS) lo = mid
      else hi = mid
    }
  }
  const feasible = Math.abs(best.totalS - targetS) <= Math.max(10, targetS * 0.005)
  return { ...best, targetS, routeLengthM: lengthM, averageW: Math.round(best.averageW), feasible }
}

/** Shown power targets are rounded to 5 W. */
export const roundTargetW = (w: number) => Math.round(w / 5) * 5

export const planPowerAt = (plan: PacingPlan, points: RoutePoint[], routeM: number) =>
  plan.powerW[segmentIndexAt(points, routeM)]

/** When the plan reaches `totalM` (over all laps: each lap repeats the plan). */
export function planTimeAt(plan: PacingPlan, points: RoutePoint[], totalM: number): number {
  const laps = Math.floor(totalM / plan.routeLengthM)
  const d = totalM - laps * plan.routeLengthM
  const i = segmentIndexAt(points, d)
  const a = points[i].distanceFromStartM
  const b = points[i + 1].distanceFromStartM
  const t = plan.timeS[i] + (plan.timeS[i + 1] - plan.timeS[i]) * (b > a ? (d - a) / (b - a) : 0)
  return laps * plan.timeS[plan.timeS.length - 1] + t
}

/** Where the plan is after `tS` of moving time (over all laps). */
export function planDistanceAt(plan: PacingPlan, points: RoutePoint[], tS: number): number {
  const lapS = plan.timeS[plan.timeS.length - 1]
  const laps = Math.floor(tS / lapS)
  const t = tS - laps * lapS
  let lo = 0
  let hi = plan.timeS.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (plan.timeS[mid] <= t) lo = mid
    else hi = mid
  }
  const a = plan.timeS[lo]
  const b = plan.timeS[hi]
  const da = points[lo].distanceFromStartM
  const db = points[hi].distanceFromStartM
  return laps * plan.routeLengthM + da + (db - da) * (b > a ? (t - a) / (b - a) : 0)
}

/** "42", "42:30" or "1:05:00" (minutes, m:ss, h:mm:ss) in seconds; null if it isn't a time. */
export function parseDuration(text: string): number | null {
  const parts = text.trim().split(':')
  if (!parts.length || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null
  const n = parts.map(Number)
  if (n.length > 1 && n.slice(1).some((x) => x >= 60)) return null
  const s = n.length === 1 ? n[0] * 60 : n.length === 2 ? n[0] * 60 + n[1] : n[0] * 3600 + n[1] * 60 + n[2]
  return Number.isFinite(s) && s > 0 ? s : null
}
