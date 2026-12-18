import { findClimbs } from '../radio/climbs'
import { findHairpins } from '../world/roadside'
import type { RoutePoint } from './RouteBuilder'

export interface Checkpoint { label: string; distanceM: number }

/** Named bends on Alpe d'Huez, and sustained climbs on other preset or imported roads. */
export function routeCheckpoints(points: RoutePoint[], id?: string, hairpins?: number): Checkpoint[] {
  const end = points.at(-1)?.distanceFromStartM ?? 0
  if (end <= 0) return []
  const start = { label: 'Start', distanceM: 0 }
  const finish = { label: 'Finish', distanceM: end }
  if (id === 'alpe-dhuez') {
    const bends = findHairpins(points, hairpins).filter((bend) => [16, 10, 5].includes(bend.number))
    if (bends.length === 3) return [start, ...bends.map((bend) => ({
      label: `Bend ${bend.number}`, distanceM: bend.distanceM,
    })), finish]
  }
  const climbs = findClimbs(points)
  if (climbs.length === 0) return []
  const strongest = [...climbs].sort((a, b) => b.lengthM * b.avgGrade - a.lengthM * a.avgGrade).slice(0, 5)
    .sort((a, b) => a.startM - b.startM)
  const landmarks = strongest.flatMap((climb, i) => [
    { label: `Climb ${i + 1} starts`, distanceM: climb.startM },
    { label: `Climb ${i + 1} summit`, distanceM: end - climb.topM < 50 ? end : climb.topM },
  ])
  return [start, ...landmarks.filter((point, i) => point.distanceM > 0 && point.distanceM < end &&
    point.distanceM !== landmarks[i - 1]?.distanceM), finish]
}

/** Shared with the offline landscape bake. Decimal rounding is explicit in both runtimes. */
export async function routeFingerprint(route: RoutePoint[]): Promise<string> {
  const canonical = route.map(p => [p.lat, p.lon, p.elevationM].map(n => Math.floor(n * 1e6 + 0.5)).join(',')).join('\n')
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical))
  return [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, '0')).join('')
}
