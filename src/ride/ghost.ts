// A ride's progress over time, compact enough to keep with every ride in the history, so a
// later ride on the same route can race it. Distances are over all laps (the route repeats).
import type { RoutePoint } from '../route/RouteBuilder'
import type { RideSample } from './MetricsBuffer'

export interface GhostTrace {
  routeLengthM: number // one lap; identifies the route together with the ride's route name
  stepS: number // moving time between entries
  distanceM: number[] // total distance at 0, stepS, 2·stepS, … seconds of moving time
}

export const GHOST_STEP_S = 5

/** One sample per second of moving time: sample k is taken after k + 1 seconds of riding. */
export function buildGhostTrace(samples: RideSample[], routeLengthM: number, stepS = GHOST_STEP_S): GhostTrace | null {
  if (samples.length < stepS || routeLengthM <= 0) return null
  const distanceM = [0]
  for (let t = stepS; t <= samples.length; t += stepS) distanceM.push(Math.round(samples[t - 1].distanceM * 10) / 10)
  return { routeLengthM: Math.round(routeLengthM), stepS, distanceM }
}

export function isGhostTrace(x: unknown): x is GhostTrace {
  const g = x as GhostTrace
  return !!g && typeof g.routeLengthM === 'number' && g.routeLengthM > 0 && typeof g.stepS === 'number' && g.stepS > 0 &&
    Array.isArray(g.distanceM) && g.distanceM.length >= 2 && g.distanceM.every((d) => typeof d === 'number' && Number.isFinite(d))
}

/** The same route: same name, and the same length to within 1 % (a re-imported GPX may differ a little). */
export const sameRoute = (trace: GhostTrace, routeLengthM: number) => Math.abs(trace.routeLengthM - routeLengthM) <= routeLengthM * 0.01

/** Where the ghost was after `tS` of moving time, or null once its ride was over. */
export function ghostDistanceAt(trace: GhostTrace, tS: number): number | null {
  const x = Math.max(0, tS) / trace.stepS
  const i = Math.floor(x)
  const d = trace.distanceM
  if (i >= d.length - 1) return x === d.length - 1 ? d[d.length - 1] : null
  return d[i] + (d[i + 1] - d[i]) * (x - i)
}

/** When the ghost had ridden `distanceM`, or null if its ride never got that far. */
export function ghostTimeAt(trace: GhostTrace, distanceM: number): number | null {
  const d = trace.distanceM
  if (distanceM > d[d.length - 1]) return null
  if (distanceM <= 0) return 0
  let lo = 0
  let hi = d.length - 1 // d[lo] < distanceM <= d[hi]
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (d[mid] < distanceM) lo = mid
    else hi = mid
  }
  const span = d[hi] - d[lo]
  return (lo + (span > 0 ? (distanceM - d[lo]) / span : 1)) * trace.stepS
}

/** Moving time of the ghost's first full lap, or null if it never finished one. */
export const ghostLapTimeS = (trace: GhostTrace) => ghostTimeAt(trace, trace.routeLengthM)

/**
 * A route's identity on the friends server, from its ends and its length (to 100 m), not its
 * name: renaming a route keeps its leaderboard, and friends who import the same GPX share one.
 */
export function routeKey(points: RoutePoint[]): string {
  const a = points[0]
  const b = points[points.length - 1]
  const lengthHm = Math.round(b.distanceFromStartM / 100)
  const text = [a.lat, a.lon, b.lat, b.lon].map((x) => x.toFixed(3)).join(',') + `|${lengthHm}`
  let h = 0x811c9dc5 // FNV-1a
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return `r${lengthHm}-${(h >>> 0).toString(16).padStart(8, '0')}`
}
