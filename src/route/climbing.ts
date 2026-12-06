/**
 * Climbing counted the way Strava and bike computers do: a rise only counts once it is more
 * than CLIMB_THRESHOLD_M above the last low point, so height noise in recorded rides
 * (a few tenths of a metre up and down on a flat road) doesn't add up to phantom climbing.
 * Once a climb counts, every further metre up counts straight away, until the road drops
 * CLIMB_THRESHOLD_M below the high point.
 */
export const CLIMB_THRESHOLD_M = 4

export interface Climb { gainM: number; refM: number; climbing: boolean }

export const startClimb = (elevationM: number): Climb => ({ gainM: 0, refM: elevationM, climbing: false })

export function stepClimb(c: Climb, elevationM: number): Climb {
  if (c.climbing) {
    if (elevationM > c.refM) return { ...c, gainM: c.gainM + elevationM - c.refM, refM: elevationM }
    if (c.refM - elevationM >= CLIMB_THRESHOLD_M) return { ...c, refM: elevationM, climbing: false }
    return c
  }
  if (elevationM < c.refM) return { ...c, refM: elevationM }
  if (elevationM - c.refM >= CLIMB_THRESHOLD_M) return { gainM: c.gainM + elevationM - c.refM, refM: elevationM, climbing: true }
  return c
}

/** Climbing done from the first elevation up to each one. */
export function climbedAt(elevations: number[]): number[] {
  if (!elevations.length) return []
  let c = startClimb(elevations[0])
  return elevations.map((e) => (c = stepClimb(c, e)).gainM)
}
