// Ride history: one small record per finished ride (key facts only, no per-second data).
// Pure list operations; HistoryStore handles loading and saving.
import { isRouteProgress, type RouteProgressRecord } from './routeProgress'
import type { TrainingResult } from '../workout/result'
import { isGhostTrace, type GhostTrace } from './ghost'
import { isPracticeResult, type PracticeResult } from './sectionPractice'
import type { RideOuting } from '../route/ridePlanner'
import type { RideSample } from './MetricsBuffer'
import { summarize, type RideSummary } from './summary'
import { isPacingResult, type PacingResult } from './pacingResult'
import { isZoneSplit, zoneSplit, type ZoneSplit } from './weeklyGoal'

export interface RideRecord {
  id: string // first sample's timestamp: saving the same ride again replaces it
  practice?: PracticeResult
  routeProgress?: RouteProgressRecord
  startedAt: number // unix seconds
  routeName: string
  summary: RideSummary
  training?: TrainingResult // set when the ride followed a training
  ftpTest?: FtpTestResult // set when the ride was a ramp FTP test with a result
  ghost?: GhostTrace // progress over time, so a later ride on the same route can race it
  zones?: ZoneSplit // time, distance and climbing per power zone (absent in rides saved before it was added)
  pacing?: PacingResult
  ftpW?: number // the rider's FTP when riding it, for training load (absent in rides saved before it was added)
  stravaActivityId?: string
}

/** A ramp test's outcome: FTP is 75 % of the best minute. */
export interface FtpTestResult { bestMinuteW: number; ftpW: number }

/** Shorter rides are tests (pairing, a quick spin), not kept in the history. */
export const MIN_HISTORY_DISTANCE_M = 100

/** A very short final stretch is worth keeping when the rider reaches its finish. */
export const minimumRideDistance = (outing?: RideOuting) =>
  outing ? Math.min(MIN_HISTORY_DISTANCE_M, outing.endM - outing.startM) : MIN_HISTORY_DISTANCE_M

/** Whether a ride is long enough to be kept in the history. */
export const isHistoryRide = (samples: RideSample[], minimumM = MIN_HISTORY_DISTANCE_M) =>
  minimumM > 0 && (samples.at(-1)?.distanceM ?? 0) >= minimumM

export const rideId = (samples: RideSample[]): string | null => (samples.length ? String(samples[0].timestampS) : null)

/** The record for a finished ride, or null when it has no data or is a short test ride. */
export function toRecord(
  samples: RideSample[], routeName: string, training?: TrainingResult, ftpTest?: FtpTestResult, ghost?: GhostTrace | null,
  ftpW?: number, minimumM = MIN_HISTORY_DISTANCE_M,
): RideRecord | null {
  const id = rideId(samples)
  if (!id || !isHistoryRide(samples, minimumM)) return null
  const record: RideRecord = { id, startedAt: samples[0].timestampS, routeName, summary: summarize(samples) }
  if (training) record.training = training
  if (ftpTest) record.ftpTest = ftpTest
  if (ghost) record.ghost = ghost
  if (ftpW) {
    record.zones = zoneSplit(samples, ftpW)
    record.ftpW = ftpW
  }
  return record
}

const newestFirst = (rides: RideRecord[]) => [...rides].sort((a, b) => b.startedAt - a.startedAt)

/** Adds the ride, or replaces the one with the same id (keeping its Strava link). */
export function upsertRide(rides: RideRecord[], record: RideRecord): RideRecord[] {
  const existing = rides.find((r) => r.id === record.id)
  const merged = { ...record, stravaActivityId: record.stravaActivityId ?? existing?.stravaActivityId }
  if (!merged.stravaActivityId) delete merged.stravaActivityId
  return newestFirst([...rides.filter((r) => r.id !== record.id), merged])
}

export const removeRide = (rides: RideRecord[], id: string): RideRecord[] => rides.filter((r) => r.id !== id)

export const linkStrava = (rides: RideRecord[], id: string, activityId: string): RideRecord[] =>
  rides.map((r) => (r.id === id ? { ...r, stravaActivityId: activityId } : r))

/** The part of a history record needed to group rides and total the timeline. */
export interface TimelineRide {
  startedAt: number
  summary: { movingTimeS: number | null; distanceM: number | null; elevationGainM: number | null }
}

export function totals(rides: TimelineRide[]) {
  return rides.reduce(
    (t, r) => ({
      count: t.count + 1,
      movingTimeS: t.movingTimeS + (r.summary.movingTimeS ?? 0),
      distanceM: t.distanceM + (r.summary.distanceM ?? 0),
      elevationGainM: t.elevationGainM + (r.summary.elevationGainM ?? 0),
    }),
    { count: 0, movingTimeS: 0, distanceM: 0, elevationGainM: 0 },
  )
}

/** Whatever was stored, as a clean newest-first list: malformed entries are dropped. */
export function parseRides(raw: unknown): RideRecord[] {
  if (!Array.isArray(raw)) return []
  const ok = (r: unknown): r is RideRecord => {
    const x = r as RideRecord
    return !!x && typeof x.id === 'string' && typeof x.startedAt === 'number' && typeof x.routeName === 'string' &&
      !!x.summary && typeof x.summary.movingTimeS === 'number' && typeof x.summary.distanceM === 'number'
  }
  // A malformed training result, FTP test result or ghost drops that part, not the ride.
  const clean = (r: RideRecord): RideRecord => {
    const out = { ...r }
    const t = out.training
    if (t !== undefined && !(typeof t?.name === 'string' && Array.isArray(t.efforts))) delete out.training
    if (out.routeProgress !== undefined && !isRouteProgress(out.routeProgress)) delete out.routeProgress
    if (out.practice !== undefined && !isPracticeResult(out.practice)) delete out.practice
    const f = out.ftpTest
    if (f !== undefined && !(typeof f?.ftpW === 'number' && f.ftpW > 0 && typeof f.bestMinuteW === 'number')) delete out.ftpTest
    if (out.ghost !== undefined && !isGhostTrace(out.ghost)) delete out.ghost
    if (out.pacing !== undefined && !isPacingResult(out.pacing)) delete out.pacing
    if (out.zones !== undefined && !isZoneSplit(out.zones)) delete out.zones
    if (out.ftpW !== undefined && !(typeof out.ftpW === 'number' && out.ftpW > 0)) delete out.ftpW
    return out
  }
  return newestFirst(raw.filter(ok).map(clean))
}
