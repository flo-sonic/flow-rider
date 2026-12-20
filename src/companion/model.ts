import type { RideRecord } from '../ride/history'
import { rideStress, type RideStress } from '../ride/load'
import { weekStartS, type WeeklyGoal, type ZoneSplit } from '../ride/weeklyGoal'
import { addWeeks } from '../ride/weeks'
import type { Settings } from '../settings/SettingsStore'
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
  ftpBestMinuteW?: number
  stress?: RideStress
  zones?: ZoneSplit
  splits: { label: string; elapsedS: number | null }[]
  training?: { id?: string; ftpW?: number; name: string; completed: boolean; efforts: { label: string; durationS: number | null; targetW: number | null; avgPowerW: number | null }[] }
  practice?: { startM: number | null; endM: number | null; timeS: number | null }
  pacing?: { expectedS: number | null; actualS: number | null }
}

export interface PhoneSnapshot {
  version: 1
  units: 'metric' | 'imperial'
  theme?: Settings['theme']
  weeklyGoal?: WeeklyGoal | null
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

export function phoneSnapshot(
  rides: RideRecord[], routes: ImportedRoute[], settings: Pick<Settings, 'units' | 'theme' | 'weeklyGoal' | 'ftpW'>, nowMs = Date.now(),
): PhoneSnapshot {
  const { units, theme, weeklyGoal, ftpW } = settings
  // Only recent zone aggregates are needed for the current goal. Include the previous week
  // so its Sunday rides still count if the phone is in a different time zone.
  const goalZonesSince = addWeeks(weekStartS(nowMs), -1)
  return {
    version: 1, units, theme, weeklyGoal, routes: routes.map(phoneRoute),
    rides: rides.map((ride) => {
      const { id, routeName, startedAt, summary, ghost, ftpTest, training, practice, chapters, pacing, zones } = ride
      const stress = rideStress(ride, ftpW)
      return {
        id, routeName, startedAt,
        distanceM: summary.distanceM, elevationGainM: summary.elevationGainM, movingTimeS: summary.movingTimeS,
        avgPowerW: summary.avgPower, normalizedPowerW: summary.normalizedPower,
        bestLapS: ghost ? ghostLapTimeS(ghost) : null, ftpW: ftpTest?.ftpW ?? null,
        ...(ftpTest && { ftpBestMinuteW: ftpTest.bestMinuteW }),
        ...(stress && { stress }),
        ...(weeklyGoal && zones && startedAt >= goalZonesSince && { zones }),
        splits: chapters?.splits.map(({ label, elapsedS }) => ({ label, elapsedS })) ?? [],
        ...(training && { training: {
          id: training.id, ftpW: training.ftpW, name: training.name, completed: training.completed,
          efforts: training.efforts.map(({ label, durationS, targetW, avgPower }) => ({ label, durationS, targetW, avgPowerW: avgPower })),
        } }),
        ...(practice && { practice: { startM: practice.section.startM, endM: practice.section.endM, timeS: practice.timeS } }),
        ...(pacing && { pacing: { expectedS: pacing.expectedS, actualS: pacing.actualS ?? null } }),
      }
    }),
  }
}
