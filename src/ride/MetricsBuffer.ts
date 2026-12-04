export interface RideSample {
  timestampS: number // unix seconds
  power: number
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

  push(sample: RideSample): void {
    if (this.samples.length < MAX_SAMPLES) this.samples.push(sample)
  }

  clear(): void {
    this.samples.length = 0
  }

  get length(): number {
    return this.samples.length
  }
}

export const metricsBuffer = new MetricsBuffer()
