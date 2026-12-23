import { routeFingerprint } from '../route/fingerprint'
import type { RoutePoint } from '../route/RouteBuilder'
import type { RideRecord } from './history'

export interface RouteProgressRecord {
  routeId: string
  fingerprint: string
  lengthM: number
  startM: number
  endM: number
}

export function isRouteProgress(value: unknown): value is RouteProgressRecord {
  const x = value as RouteProgressRecord
  return !!x && typeof x.routeId === 'string' && typeof x.fingerprint === 'string' &&
    Number.isFinite(x.lengthM) && Number.isFinite(x.startM) && Number.isFinite(x.endM) &&
    x.startM >= 0 && x.endM > x.startM && x.endM <= x.lengthM
}

const fingerprints = new WeakMap<RoutePoint[], Promise<string>>()

export function progressFingerprint(points: RoutePoint[]): Promise<string> {
  const existing = fingerprints.get(points)
  if (existing) return existing
  const hash = routeFingerprint(points)
  fingerprints.set(points, hash)
  return hash
}

export function routeProgress(rides: RideRecord[], routeId: string, fingerprint: string, lengthM: number) {
  const matching = rides.filter((r) =>
    r.routeProgress?.routeId === routeId && r.routeProgress.fingerprint === fingerprint && r.routeProgress.lengthM === lengthM,
  )
  const latest = matching[0]?.routeProgress
  if (!latest) return undefined

  // Merge intervals so overlapping outings and summit starts never inflate coverage.
  const intervals: { startM: number; endM: number }[] = []
  const byStart = matching.map((r) => r.routeProgress!).sort((a, b) => a.startM - b.startM)
  for (const { startM, endM } of byStart) {
    const last = intervals.at(-1)
    if (last && startM <= last.endM) last.endM = Math.max(last.endM, endM)
    else intervals.push({ startM, endM })
  }
  return {
    resumeM: latest.endM < lengthM ? latest.endM : undefined,
    updatedAt: matching[0].startedAt,
    intervals,
    coveredM: intervals.reduce((sum, { startM, endM }) => sum + endM - startM, 0),
    outings: matching.length,
  }
}
