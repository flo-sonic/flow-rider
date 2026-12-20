// Training load: Training Stress Score per ride, and fitness / fatigue / form over time from
// those scores (the usual 42-day and 7-day exponentially weighted averages).
import type { RideRecord } from './history'
import type { RideSummary } from './summary'

export const FITNESS_DAYS = 42
export const FATIGUE_DAYS = 7

export interface RideStress {
  tss: number // 100 = an hour at FTP
  intensityFactor: number // normalized power / FTP
}

/** TSS and IF from the ride's moving time and normalized power, or null without power or FTP. */
export function trainingStress(s: Pick<RideSummary, 'movingTimeS' | 'normalizedPower'>, ftpW: number): RideStress | null {
  if (!(ftpW > 0) || !(s.normalizedPower > 0) || !(s.movingTimeS > 0)) return null
  const intensityFactor = s.normalizedPower / ftpW
  return {
    tss: Math.round(((s.movingTimeS * s.normalizedPower * intensityFactor) / (ftpW * 3600)) * 100),
    intensityFactor: Math.round(intensityFactor * 100) / 100,
  }
}

/** The FTP a ride was ridden at: saved with it, else its training's, else `fallbackW` (older rides). */
export const rideFtpW = (r: RideRecord, fallbackW: number) => r.ftpW ?? r.training?.ftpW ?? fallbackW

export const rideStress = (r: RideRecord, fallbackFtpW: number) => trainingStress(r.summary, rideFtpW(r, fallbackFtpW))

export interface LoadDay {
  startS: number // local midnight
  tss: number // the day's rides
  fitness: number // 42-day load, after the day's rides
  fatigue: number // 7-day load, after the day's rides
  form: number // fitness − fatigue going into the day (before its rides)
}

const midnight = (ms: number) => {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d
}

/**
 * One entry per local day for the last `days` days up to today. The averages start from zero
 * at the first ride, so they only count rides in Switchback.
 */
export function loadSeries(rides: RideRecord[], fallbackFtpW: number, nowMs: number, days = 84): LoadDay[] {
  const stresses = rides.flatMap((ride) => {
    const stress = rideStress(ride, fallbackFtpW)
    return stress ? [{ startedAt: ride.startedAt, tss: stress.tss }] : []
  })
  return loadSeriesFromStress(stresses, nowMs, days)
}

export function loadSeriesFromStress(rides: { startedAt: number; tss: number }[], nowMs: number, days = 84): LoadDay[] {
  const daily = new Map<number, number>()
  let first = Infinity
  for (const ride of rides) {
    const day = midnight(ride.startedAt * 1000).getTime()
    daily.set(day, (daily.get(day) ?? 0) + ride.tss)
    first = Math.min(first, day)
  }
  const today = midnight(nowMs)
  const from = new Date(today)
  from.setDate(from.getDate() - (days - 1))
  const d = new Date(Math.min(first, from.getTime()))
  const kFit = 1 - Math.exp(-1 / FITNESS_DAYS)
  const kFat = 1 - Math.exp(-1 / FATIGUE_DAYS)
  let fitness = 0
  let fatigue = 0
  const out: LoadDay[] = []
  for (; d <= today; d.setDate(d.getDate() + 1)) {
    const tss = daily.get(d.getTime()) ?? 0
    const form = fitness - fatigue
    fitness += (tss - fitness) * kFit
    fatigue += (tss - fatigue) * kFat
    if (d >= from) out.push({ startS: d.getTime() / 1000, tss, fitness, fatigue, form })
  }
  return out
}

export type FormState = 'fresh' | 'balanced' | 'building' | 'overreaching'

/** Plain-language form: the commonly used bands of fitness − fatigue. */
export function formState(form: number): FormState {
  return form > 5 ? 'fresh' : form >= -10 ? 'balanced' : form >= -30 ? 'building' : 'overreaching'
}
