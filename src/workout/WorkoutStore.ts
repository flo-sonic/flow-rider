import { create } from 'zustand'
import { RideStore } from '../ride/RideStore'
import { SettingsStore } from '../settings/SettingsStore'
import { positionAt, watts, type Workout } from './workouts'

interface WorkoutState {
  workout: Workout | null // the training the current (or next) ride follows; null for a free ride
  ergActive: boolean // the trainer accepted the last ERG target (set by the ride engine)
}

export const WorkoutStore = create<WorkoutState>(() => ({ workout: null, ergActive: false }))

/** Above this the step is an all-out sprint: ERG would fight the jump, so the road takes over. */
const ERG_MAX_FRACTION = 1.6

/** Target power right now in watts, or null without a training or once it's over. Clocked on moving time. */
export function currentTargetW(): number | null {
  const { workout } = WorkoutStore.getState()
  const pos = workout && positionAt(workout, RideStore.getState().elapsedS)
  return pos ? watts(pos.target, SettingsStore.getState().ftpW) : null
}

/** What the trainer should hold in ERG mode right now, or null to simulate the road instead. */
export function ergTargetW(): number | null {
  const { workout } = WorkoutStore.getState()
  const settings = SettingsStore.getState()
  if (!workout || !settings.ergMode) return null
  const pos = positionAt(workout, RideStore.getState().elapsedS)
  return pos && pos.target <= ERG_MAX_FRACTION ? watts(pos.target, settings.ftpW) : null
}
