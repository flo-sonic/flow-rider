// Pacing plan for a target time: more power on the steep parts, less where the road eases
// or drops, solved with the same speed model the ride uses, so holding the plan's power
// arrives on time.
import { computeSpeed, type PhysicsConfig } from '../physics/SpeedModel'
import type { RoutePoint } from '../route/RouteBuilder'

export interface PacingPlan {
  targetS: number // one lap
  routeLengthM: number
  baseW: number // power at the route's average gradient
  powerW: number[] // per route segment (from point i to i + 1)
  timeS: number[] // planned moving time at each route point
  averageW: number // time-weighted
  feasible: boolean // false: even the maximum power can't make the target; the plan is the fastest possible
}

const RESPONSE_PER_PCT = 0.03 // +3 % power per 1 % of gradient above the route's average
const MIN_FACTOR = 0.6 // descents: ease off, don't stop pedalling
const MAX_FACTOR = 1.2 // steepest ramps: well above the base, not a sprint
const SMOOTH_M = 100 // grade averaged over ±100 m so the target changes with climbs, not every 10 m
const MAX_BASE_W = 1500
const MIN_SPEED = 0.5 // as estimateRideTimeS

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

function simulate(points: RoutePoint[], factors: number[], baseW: number, config: PhysicsConfig) {
  const timeS = [0]
  const powerW: number[] = []
  let v = 0
  let energy = 0
  for (let i = 0; i < factors.length; i++) {
    const p = baseW * factors[i]
    const len = points[i + 1].distanceFromStartM - points[i].distanceFromStartM
    v = computeSpeed(p, points[i].gradientPercent, config, v)
    const dt = len / Math.max(v, MIN_SPEED)
    powerW.push(p)
    energy += p * dt
    timeS.push(timeS[i] + dt)
  }
  return { timeS, powerW, totalS: timeS[timeS.length - 1], averageW: energy / timeS[timeS.length - 1] }
}

export function buildPacingPlan(points: RoutePoint[], targetS: number, config: PhysicsConfig): PacingPlan | null {
  if (points.length < 2 || !(targetS > 0)) return null
  const lengthM = points[points.length - 1].distanceFromStartM
  const meanGrade = ((points[points.length - 1].elevationM - points[0].elevationM) / lengthM) * 100
  const factors = smoothedGrades(points).map((g) =>
    Math.max(MIN_FACTOR, Math.min(MAX_FACTOR, 1 + RESPONSE_PER_PCT * (g - meanGrade))),
  )
  // Ride time falls as the base power rises: bisect for the base that arrives on time.
  let lo = 1
  let hi = MAX_BASE_W
  const fastest = simulate(points, factors, hi, config)
  const feasible = fastest.totalS <= targetS
  if (feasible) {
    for (let k = 0; k < 40 && hi - lo > 0.5; k++) {
      const mid = (lo + hi) / 2
      if (simulate(points, factors, mid, config).totalS > targetS) lo = mid
      else hi = mid
    }
  }
  const baseW = feasible ? hi : MAX_BASE_W
  const sim = feasible ? simulate(points, factors, baseW, config) : fastest
  return {
    targetS, routeLengthM: lengthM, baseW: Math.round(baseW), powerW: sim.powerW, timeS: sim.timeS,
    averageW: Math.round(sim.averageW), feasible,
  }
}

/** Index of the route segment containing distance d (within a lap). */
function segmentAt(points: RoutePoint[], d: number): number {
  let lo = 0
  let hi = points.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (points[mid].distanceFromStartM <= d) lo = mid
    else hi = mid
  }
  return lo
}

/** Shown power targets are rounded to 5 W: nobody rides 243.7 W. */
export const roundTargetW = (w: number) => Math.round(w / 5) * 5

/** The plan's power at a point on the route (within the lap), rounded for display. */
export const planPowerAt = (plan: PacingPlan, points: RoutePoint[], routeM: number) => roundTargetW(plan.powerW[segmentAt(points, routeM)])

/** When the plan reaches `totalM` (over all laps: each lap repeats the plan). */
export function planTimeAt(plan: PacingPlan, points: RoutePoint[], totalM: number): number {
  const laps = Math.floor(totalM / plan.routeLengthM)
  const d = totalM - laps * plan.routeLengthM
  const i = segmentAt(points, d)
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
  return s > 0 ? s : null
}
