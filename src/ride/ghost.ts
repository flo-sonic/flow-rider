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

/**
 * Keep a uniform sampling grid, including the actual last point. Fractional step lengths
 * fit the existing history and friends server format.
 */
function sampleTrace(routeLengthM: number, durationS: number, maxStepS: number, distanceAt: (t: number) => number): GhostTrace {
  const count = Math.ceil(durationS / maxStepS)
  const stepS = durationS / count
  return { routeLengthM, stepS, distanceM: Array.from({ length: count + 1 }, (_, i) =>
    distanceAt(i === count ? durationS : i * stepS)) }
}

/** Fallback for rides recovered from snapshots without an exact lap crossing. */
export function buildGhostTrace(samples: RideSample[], routeLengthM: number, stepS = GHOST_STEP_S): GhostTrace | null {
  if (samples.length < stepS || routeLengthM <= 0) return null
  return sampleTrace(routeLengthM, samples.length, stepS, (time) => {
    const i = Math.floor(time)
    const a = i > 0 ? samples[i - 1].distanceM : 0
    const b = samples[i]?.distanceM ?? a
    return a + (b - a) * (time - i)
  })
}

/** Compact a completed lap for History and the friends server, keeping its exact finish. */
export function compactLapTrace(trace: GhostTrace): GhostTrace {
  const durationS = (trace.distanceM.length - 1) * trace.stepS
  return sampleTrace(trace.routeLengthM, durationS, GHOST_STEP_S, (t) => ghostDistanceAt(trace, t) ?? trace.routeLengthM)
}

export function isGhostTrace(x: unknown): x is GhostTrace {
  const g = x as GhostTrace
  return !!g && Number.isFinite(g.routeLengthM) && g.routeLengthM > 0 && Number.isFinite(g.stepS) && g.stepS > 0 &&
    Array.isArray(g.distanceM) && g.distanceM.length >= 2 && g.distanceM.every((d) => typeof d === 'number' && Number.isFinite(d))
}

/** The same route: same name, and the same length to within 1 % (a re-imported GPX may differ a little). */
export const sameRoute = (trace: GhostTrace, routeLengthM: number) => Math.abs(trace.routeLengthM - routeLengthM) <= routeLengthM * 0.01

/** Where the ghost was after `tS` of moving time, or null once its ride was over. */
export function ghostDistanceAt(trace: GhostTrace, tS: number): number | null {
  const x = Math.max(0, tS) / trace.stepS
  const i = Math.floor(x)
  const d = trace.distanceM
  const last = d.length - 1
  if (Math.abs(x - last) < 1e-9) return d[last]
  if (i >= last) return null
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

/** A finished lap of the current ride, raced on the next one: its trace starts at the line, `startS` / `startM` into this ride. */
export interface LapGhost { lap: number; startS: number; startM: number; trace: GhostTrace }

/** Records the ride lap by lap, one entry per second of moving time, so the next lap can race the last. */
export class LapRecorder {
  private lap = 0
  private startS = 0 // moving time when the current lap started
  private distM = [0] // distance into the current lap at 0, 1, 2, … s of it
  private prevS = 0
  private prevM = 0

  constructor(private readonly lapLengthM: number) {}

  /** The rider is `lapM` into lap `lap` (0-based) after `tS` of moving time; returns the lap just finished, if any. */
  update(tS: number, lap: number, lapM: number): LapGhost | null {
    if (lap === this.lap) {
      this.fill(tS, lapM)
      return null
    }
    // Over the line: when, between the last position and this one, was it crossed?
    const L = this.lapLengthM
    const nowM = lapM + (lap - this.lap) * L
    const lineS = this.prevS + (tS - this.prevS) * (nowM > this.prevM ? (L - this.prevM) / (nowM - this.prevM) : 1)
    this.fill(lineS, L)
    const durationS = lineS - this.startS
    const lastWholeS = this.distM.length - 1
    const trace = sampleTrace(L, durationS, 1, (t) => {
      if (t >= durationS) return L
      const i = Math.floor(t)
      const span = i < lastWholeS ? 1 : durationS - i
      const next = this.distM[i + 1] ?? L
      return this.distM[i] + (next - this.distM[i]) * ((t - i) / span)
    })
    const done: LapGhost = { lap: this.lap + 1, startS: lineS, startM: (this.lap + 1) * L, trace }
    this.lap = lap
    this.startS = this.prevS = lineS
    this.distM = [0]
    this.prevM = 0
    this.fill(tS, lapM)
    return done
  }

  /** Entries for every whole second up to `tS`, from the last position to `lapM`. */
  private fill(tS: number, lapM: number): void {
    for (let k = this.distM.length; this.startS + k <= tS; k++) {
      const t = this.startS + k
      this.distM.push(tS > this.prevS ? this.prevM + (lapM - this.prevM) * (t - this.prevS) / (tS - this.prevS) : lapM)
    }
    this.prevS = tS
    this.prevM = lapM
  }
}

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
