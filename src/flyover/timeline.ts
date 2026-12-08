import type { RideSample } from '../ride/MetricsBuffer'

// Portrait 1080p at 30 fps, 15 s: what Strava (and phone stories) play without trimming.
export const VIDEO_WIDTH = 1080
export const VIDEO_HEIGHT = 1920
export const FPS = 30
export const DURATION_S = 15
export const FINISH_HOLD_S = 3 // the last seconds hover at the finish with the ride's totals

export interface FlyoverFrame {
  timeS: number // into the video
  rideS: number // ride time shown at this frame
  distanceM: number // ridden so far, over all laps
  routeM: number // position on the route, within the lap
  speedMs: number
  cadence: number
  power: number // average over the ride time this frame stands for, so it doesn't flicker
  heartRate: number // 0 = no sensor
  gradient: number
  elevationM: number
  finish: number // 0 while riding, then up to 1 over the hold at the finish
}

/**
 * One frame per video frame: the whole ride squeezed into the first 12 s at a steady rate of
 * ride time (so climbs, ridden slower, get more of the video than descents), then a hold at
 * the finish.
 */
export function flyoverTimeline(samples: RideSample[], lapM: number): FlyoverFrame[] {
  const total = DURATION_S * FPS
  const riding = (DURATION_S - FINISH_HOLD_S) * FPS
  const last = samples.length - 1
  const frames: FlyoverFrame[] = []
  let prevX = 0
  for (let f = 0; f < total; f++) {
    const x = last > 0 ? (Math.min(f, riding - 1) / (riding - 1)) * last : 0
    const i = Math.min(Math.floor(x), Math.max(last - 1, 0))
    const t = x - i
    const a = samples[i]
    const b = samples[Math.min(i + 1, last)]
    const lerp = (k: 'distanceM' | 'speedKmh' | 'cadence' | 'heartRate' | 'gradient' | 'elevationM') => a[k] + (b[k] - a[k]) * t
    const distanceM = lerp('distanceM')
    frames.push({
      timeS: f / FPS,
      rideS: x,
      distanceM,
      routeM: routePosition(distanceM, lapM),
      speedMs: lerp('speedKmh') / 3.6,
      cadence: lerp('cadence'),
      power: averagePower(samples, prevX, x),
      heartRate: a.heartRate && b.heartRate ? lerp('heartRate') : a.heartRate,
      gradient: lerp('gradient'),
      elevationM: lerp('elevationM'),
      finish: f < riding ? 0 : Math.min(1, (f - riding + 1) / (FPS * 0.6)),
    })
    prevX = x
  }
  return frames
}

/** Within the lap; the end of a lap stays at the top instead of jumping to the bottom. */
function routePosition(distanceM: number, lapM: number): number {
  if (lapM <= 0) return distanceM
  const d = distanceM % lapM
  return d === 0 && distanceM > 0 ? lapM : d
}

/** Mean power of the samples after ride time `from` up to `to`, over at least 3 s. */
function averagePower(samples: RideSample[], from: number, to: number): number {
  const hi = Math.min(samples.length - 1, Math.round(to))
  const lo = Math.max(0, Math.min(Math.round(from) + 1, hi - 2))
  let sum = 0
  for (let i = lo; i <= hi; i++) sum += samples[i].power
  return sum / (hi - lo + 1)
}
