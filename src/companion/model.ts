import type { RideRecord } from '../ride/history'
import { ghostLapTimeS } from '../ride/ghost'
import { sampleRoute, type RoutePoint } from '../route/RouteBuilder'
import type { ImportedRoute } from '../route/ImportedRoutes'

export interface PhoneRoute {
  id: string
  name: string
  subtitle: string
  distanceM: number
  elevationGainM: number
  profile: number[]
}

export interface PhoneRide {
  id: string
  startedAt: number
  routeName: string
  distanceM: number | null
  elevationGainM: number | null
  movingTimeS: number | null
  avgPowerW: number | null
  normalizedPowerW: number | null
  bestLapS: number | null
  ftpW: number | null
  splits: { label: string; elapsedS: number | null }[]
  training?: { name: string; completed: boolean; efforts: { label: string; durationS: number | null; targetW: number | null; avgPowerW: number | null }[] }
  practice?: { startM: number | null; endM: number | null; timeS: number | null }
  pacing?: { expectedS: number | null; actualS: number | null }
}

export interface PhoneSnapshot {
  version: 1
  units: 'metric' | 'imperial'
  rides: PhoneRide[]
  routes: PhoneRoute[]
}

type RoutePreviewInput = Pick<ImportedRoute, 'id' | 'name' | 'subtitle' | 'distanceM' | 'elevationGainM'> & { points: RoutePoint[] }

export function phoneRoute({ id, name, subtitle, points, distanceM, elevationGainM }: RoutePreviewInput): PhoneRoute {
  return {
    id, name, subtitle, distanceM: Math.round(distanceM), elevationGainM: Math.round(elevationGainM),
    profile: Array.from({ length: 96 }, (_, i) => Math.round(sampleRoute(points, distanceM * i / 95).elevationM)),
  }
}

export function phoneSnapshot(rides: RideRecord[], routes: ImportedRoute[], units: PhoneSnapshot['units']): PhoneSnapshot {
  return {
    version: 1, units, routes: routes.map(phoneRoute),
    rides: rides.map(({ id, routeName, startedAt, summary, ghost, ftpTest, training, practice, chapters, pacing }) => ({
      id, routeName, startedAt,
      distanceM: summary.distanceM, elevationGainM: summary.elevationGainM, movingTimeS: summary.movingTimeS,
      avgPowerW: summary.avgPower, normalizedPowerW: summary.normalizedPower,
      bestLapS: ghost ? ghostLapTimeS(ghost) : null, ftpW: ftpTest?.ftpW ?? null,
      splits: chapters?.splits.map(({ label, elapsedS }) => ({ label, elapsedS })) ?? [],
      ...(training && { training: {
        name: training.name, completed: training.completed,
        efforts: training.efforts.map(({ label, durationS, targetW, avgPower }) => ({ label, durationS, targetW, avgPowerW: avgPower })),
      } }),
      ...(practice && { practice: { startM: practice.section.startM, endM: practice.section.endM, timeS: practice.timeS } }),
      ...(pacing && { pacing: { expectedS: pacing.expectedS, actualS: pacing.actualS ?? null } }),
    })),
  }
}
