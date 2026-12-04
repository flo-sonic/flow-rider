// When a ride is actually moving. A ride waits for the first pedal stroke before the clock
// starts, and pauses itself when the rider stops, so time spent clipping in or standing
// next to the bike is not recorded.

export type MotionState = 'waiting' | 'riding' | 'autopaused'
export interface Motion { state: MotionState; stoppedMs: number }

export const AUTO_PAUSE_AFTER_MS = 3000
const STOPPED_SPEED_MS = 0.5 // below ~2 km/h the rider is standing still

export const initialMotion = (): Motion => ({ state: 'waiting', stoppedMs: 0 })

/**
 * Next motion state. Coasting downhill at 0 W still counts as riding (the speed model gives
 * a positive speed); only "not pedalling and not rolling" for a few seconds pauses the ride.
 */
export function nextMotion(m: Motion, input: { power: number; cadence: number; speedMs: number; dtMs: number }): Motion {
  const pedalling = input.power > 0 || input.cadence > 0
  if (m.state !== 'riding') return pedalling ? { state: 'riding', stoppedMs: 0 } : m
  const stopped = !pedalling && input.speedMs < STOPPED_SPEED_MS
  const stoppedMs = stopped ? m.stoppedMs + input.dtMs : 0
  return stoppedMs >= AUTO_PAUSE_AFTER_MS ? { state: 'autopaused', stoppedMs: 0 } : { state: 'riding', stoppedMs }
}
