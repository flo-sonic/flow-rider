// Ride history: one small record per finished ride (key facts only, no per-second data).
// Pure list operations; HistoryStore handles loading and saving.
import type { TrainingResult } from '../workout/result'
import type { RideSample } from './MetricsBuffer'
import { summarize, type RideSummary } from './summary'

export interface RideRecord {
  id: string // first sample's timestamp: saving the same ride again replaces it
  startedAt: number // unix seconds
  routeName: string
  summary: RideSummary
  training?: TrainingResult // set when the ride followed a training
  stravaActivityId?: string
}

export const rideId = (samples: RideSample[]): string | null => (samples.length ? String(samples[0].timestampS) : null)

/** The record for a finished ride, or null when it has no data. */
export function toRecord(samples: RideSample[], routeName: string, training?: TrainingResult): RideRecord | null {
  const id = rideId(samples)
  if (!id) return null
  const record: RideRecord = { id, startedAt: samples[0].timestampS, routeName, summary: summarize(samples) }
  if (training) record.training = training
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

export function totals(rides: RideRecord[]) {
  return rides.reduce(
    (t, r) => ({
      count: t.count + 1,
      movingTimeS: t.movingTimeS + r.summary.movingTimeS,
      distanceM: t.distanceM + r.summary.distanceM,
      elevationGainM: t.elevationGainM + r.summary.elevationGainM,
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
  // A malformed training result drops the result, not the ride.
  const clean = (r: RideRecord): RideRecord => {
    const t = r.training
    if (t === undefined || (typeof t?.name === 'string' && Array.isArray(t.efforts))) return r
    const { training: _bad, ...rest } = r
    return rest
  }
  return newestFirst(raw.filter(ok).map(clean))
}
