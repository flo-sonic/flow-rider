import { create } from 'zustand'
import { RideStore } from '../ride/RideStore'
import { SettingsStore } from '../settings/SettingsStore'
import { positionAt, stepStartS, watts, type Workout, type WorkoutPosition } from './workouts'

/** A change the rider made during the training, at a moment of moving time. */
export interface Adjustment {
  atS: number
  skipS?: number // workout time jumped over ("skip step")
  intensity?: number // new intensity from here on
}

interface WorkoutState {
  workout: Workout | null // the training the current (or next) ride follows; null for a free ride
  ergActive: boolean // the trainer accepted the last ERG target (set by the ride engine)
  ergReleased: boolean // the stall guard let go of ERG until the rider spins again (set by the ride engine)
  intensity: number // multiplier on every target, 1 = as planned
  skippedS: number // workout time skipped so far
  adjustments: Adjustment[] // so the result compares each effort with what was actually asked
}

export const WorkoutStore = create<WorkoutState>(() => ({ workout: null, ergActive: false, ergReleased: false, intensity: 1, skippedS: 0, adjustments: [] }))

export const INTENSITY_STEP = 0.05
export const MIN_INTENSITY = 0.5
export const MAX_INTENSITY = 1.5

/** Above this the step is an all-out sprint: ERG would fight the jump, so the road takes over. */
export const ERG_MAX_FRACTION = 1.6

/**
 * Clears skips for a new ride and starts at the intensity the rider chose for this training
 * last time (see the summary's "Next time"). A start other than 100 % is kept as an adjustment
 * at 0 s, so the result compares each effort with what was asked.
 */
export function resetTrainingSession(): void {
  const { workout } = WorkoutStore.getState()
  const saved = workout ? SettingsStore.getState().trainingIntensity?.[workout.id] : undefined
  const intensity = typeof saved === 'number' && saved >= MIN_INTENSITY && saved <= MAX_INTENSITY ? saved : 1
  WorkoutStore.setState({
    ergActive: false, ergReleased: false, intensity, skippedS: 0, adjustments: intensity === 1 ? [] : [{ atS: 0, intensity }],
  })
}

/** The intensity the training ended at: the last one set, else 100 %. */
export const finalIntensity = (adjustments: Adjustment[]) =>
  adjustments.reduce((v, a) => a.intensity ?? v, 1)

/** Where the training is: moving time plus whatever was skipped. */
export const workoutClockS = () => RideStore.getState().elapsedS + WorkoutStore.getState().skippedS

/** The current step, or null without a training or once it's over. */
export function currentPosition(): WorkoutPosition | null {
  const { workout } = WorkoutStore.getState()
  return workout && positionAt(workout, workoutClockS())
}

/** Target power right now in watts (with the rider's intensity), or null without a training or once it's over. */
export function currentTargetW(): number | null {
  const pos = currentPosition()
  return pos ? watts(pos.target * WorkoutStore.getState().intensity, SettingsStore.getState().ftpW) : null
}

/** What the trainer should hold in ERG mode right now, or null to simulate the road instead. */
export function ergTargetW(): number | null {
  const { workout, intensity } = WorkoutStore.getState()
  const settings = SettingsStore.getState()
  if (!workout || !settings.ergMode) return null
  const pos = positionAt(workout, workoutClockS())
  if (!pos || (!workout.test && pos.target > ERG_MAX_FRACTION)) return null
  return watts(pos.target * intensity, settings.ftpW)
}

/** Makes every target `delta` harder (or easier), in INTENSITY_STEP steps. */
export function nudgeIntensity(delta: number): void {
  const s = WorkoutStore.getState()
  if (!s.workout) return
  const intensity = Math.round(Math.max(MIN_INTENSITY, Math.min(MAX_INTENSITY, s.intensity + delta)) * 100) / 100
  if (intensity === s.intensity) return
  WorkoutStore.setState({ intensity, adjustments: [...s.adjustments, { atS: RideStore.getState().elapsedS, intensity }] })
}

function skip(skipS: number): void {
  const s = WorkoutStore.getState()
  if (skipS <= 0) return
  WorkoutStore.setState({
    skippedS: s.skippedS + skipS,
    adjustments: [...s.adjustments, { atS: RideStore.getState().elapsedS, skipS }],
  })
}

/** Jumps to the start of the next step. */
export function skipStep(): void {
  const pos = currentPosition()
  if (pos) skip(pos.remainingS)
}

/** Ramp test: the rider can't hold the target any more, so go straight to the cool-down. */
export function endRampTest(): void {
  const { workout } = WorkoutStore.getState()
  const pos = currentPosition()
  if (!workout || !pos) return
  const cooldown = workout.steps.findIndex((st, i) => i > pos.index && st.kind === 'cooldown')
  if (cooldown === -1) return
  skip(stepStartS(workout, cooldown) - workoutClockS())
}
