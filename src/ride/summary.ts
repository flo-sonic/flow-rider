import type { RideSample } from './MetricsBuffer'

export const POWER_CURVE_DURATIONS = [1, 5, 10, 30, 60, 300, 1200]

export interface RideSummary {
  movingTimeS: number
  elapsedTimeS: number
  distanceM: number
  elevationGainM: number
  avgPower: number
  maxPower: number
  normalizedPower: number
  avgHeartRate: number // 0 = no HR data
  maxHeartRate: number
  avgCadence: number // excludes coasting
  maxCadence: number
  avgSpeedKmh: number
  maxSpeedKmh: number
  /** Food energy burned, from the mechanical work (absent in rides saved before it was added). */
  calories?: number
  powerCurve: { durationS: number; watts: number | null }[]
}

// Pedalling is ~24 % efficient and 1 kcal = 4.184 kJ, so the kcal burned roughly equal the kJ of work.
const GROSS_EFFICIENCY = 0.24

/** Calories (kcal) burned for `workJ` joules of work at the pedals. */
export const caloriesFromWork = (workJ: number) => Math.round(workJ / 1000 / (GROSS_EFFICIENCY * 4.184))

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const max = (xs: number[]) => xs.reduce((a, b) => Math.max(a, b), 0) // no spread: rides can be 86,400 samples

/** 4th root of the mean of the 4th powers of the 30 s rolling average power. */
export function normalizedPower(power: number[]): number {
  if (power.length < 30) return Math.round(mean(power))
  let windowSum = 0
  let acc = 0
  let n = 0
  for (let i = 0; i < power.length; i++) {
    windowSum += power[i]
    if (i >= 30) windowSum -= power[i - 30]
    if (i >= 29) {
      acc += (windowSum / 30) ** 4
      n++
    }
  }
  return Math.round((acc / n) ** 0.25)
}

/** Best average power for each duration (null when the ride is shorter). */
export function powerCurve(power: number[], durations = POWER_CURVE_DURATIONS) {
  const prefix = [0]
  for (const p of power) prefix.push(prefix[prefix.length - 1] + p)
  return durations.map((d) => {
    if (power.length < d) return { durationS: d, watts: null }
    let best = 0
    for (let i = d; i < prefix.length; i++) best = Math.max(best, prefix[i] - prefix[i - d])
    return { durationS: d, watts: Math.round(best / d) }
  })
}

export function summarize(samples: RideSample[]): RideSummary {
  const power = samples.map((s) => s.power)
  const hr = samples.map((s) => s.heartRate).filter((h) => h > 0)
  const cad = samples.map((s) => s.cadence).filter((c) => c > 0)
  const speed = samples.map((s) => s.speedKmh)
  let gain = 0
  for (let i = 1; i < samples.length; i++) gain += Math.max(0, samples[i].elevationM - samples[i - 1].elevationM)
  const last = samples[samples.length - 1]
  return {
    movingTimeS: samples.length,
    elapsedTimeS: samples.length ? last.timestampS - samples[0].timestampS + 1 : 0,
    distanceM: last?.distanceM ?? 0,
    elevationGainM: gain,
    avgPower: Math.round(mean(power)),
    maxPower: max(power),
    normalizedPower: normalizedPower(power),
    avgHeartRate: Math.round(mean(hr)),
    maxHeartRate: max(hr),
    avgCadence: Math.round(mean(cad)),
    maxCadence: max(cad),
    avgSpeedKmh: mean(speed),
    maxSpeedKmh: max(speed),
    calories: caloriesFromWork(power.reduce((a, b) => a + b, 0)), // one sample per second: W x 1 s = J
    powerCurve: powerCurve(power),
  }
}
