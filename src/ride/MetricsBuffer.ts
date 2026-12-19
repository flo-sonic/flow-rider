import type { PracticeResult } from './sectionPractice'
import type { GhostTrace } from './ghost'
import type { PacingResult } from './pacingResult'

export interface RideSample {
  timestampS: number // unix seconds
  power: number
  simulated?: true
  powerMissing?: true // unavailable sensor data, distinct from a measured zero
  speedKmh: number
  cadence: number
  heartRate: number // 0 = no sensor
  distanceM: number
  elevationM: number
  gradient: number
  lat: number
  lon: number
}

const MAX_SAMPLES = 86400 // 24 h at 1 Hz

/** One sample per second of riding (paused time is not recorded), for summary + FIT export. */
export class MetricsBuffer {
  readonly samples: RideSample[] = []
  practice: PracticeResult | null = null
  bestLap: GhostTrace | null = null
  pacing: PacingResult | null = null

  push(sample: RideSample): void {
    if (this.samples.length < MAX_SAMPLES) this.samples.push(sample)
  }

  clear(): void {
    this.samples.length = 0
    this.practice = null
    this.bestLap = null
    this.pacing = null
  }

  get length(): number {
    return this.samples.length
  }
}

export const metricsBuffer = new MetricsBuffer()
