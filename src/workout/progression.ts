// After a ride: is the FTP set too low, and how hard should this training be next time?
import type { RideSummary } from '../ride/summary'
import { ERG_MAX_FRACTION, INTENSITY_STEP, MAX_INTENSITY, MIN_INTENSITY } from './WorkoutStore'
import { effortFit, effortKey, type TrainingResult } from './result'
import type { Workout } from './workouts'

/** The usual estimate: FTP is about 95 % of the best 20 minutes. */
export const FTP_OF_20_MIN = 0.95
/** A suggestion has to be worth a click. */
const MIN_RAISE_W = 3

export interface FtpSuggestion {
  best20W: number
  ftpW: number
}

/**
 * A higher FTP when the ride's best 20 minutes show one, else null. Only ever up: a ride that
 * wasn't a maximal effort says nothing about a lower FTP.
 */
export function ftpSuggestion(s: Pick<RideSummary, 'powerCurve'>, currentFtpW: number): FtpSuggestion | null {
  const best20W = s.powerCurve.find((p) => p.durationS === 1200)?.watts
  if (!best20W) return null
  const ftpW = Math.round(best20W * FTP_OF_20_MIN)
  return ftpW >= currentFtpW + MIN_RAISE_W ? { best20W, ftpW } : null
}

export type NextStep = 'easier' | 'same' | 'harder'

export interface NextTime {
  suggest: NextStep
  held: number // efforts ridden within 5 % of the target or above
  counted: number // efforts judged (all-out sprints have no real target and are left out)
  options: Record<NextStep, number> // the intensity each choice starts the next one at
}

const clamp = (v: number) => Math.round(Math.max(MIN_INTENSITY, Math.min(MAX_INTENSITY, v)) * 100) / 100

/**
 * How hard to make the training next time, from how its efforts went. In ERG the trainer
 * holds every target, so riding them all says nothing about how hard it was: the suggestion
 * is "harder" only when the rider held every effort themselves (ERG off) and finished.
 * Falling short on most efforts suggests "easier" either way. The rider makes the choice.
 */
export function nextTime(result: TrainingResult, workout: Workout, intensity: number, erg: boolean): NextTime | null {
  const sprints = new Set(
    workout.steps.filter((st) => st.kind === 'work' && Math.max(st.from, st.to) > ERG_MAX_FRACTION).map((st) => effortKey(st.label)),
  )
  const efforts = result.efforts.filter((e) => !sprints.has(e.label))
  if (!efforts.length) return null
  const held = efforts.filter((e) => effortFit(e) !== 'low').length
  const suggest: NextStep = efforts.length - held > efforts.length / 2 ? 'easier'
    : result.completed && held === efforts.length && !erg ? 'harder'
    : 'same'
  return {
    suggest,
    held,
    counted: efforts.length,
    options: { easier: clamp(intensity - INTENSITY_STEP), same: clamp(intensity), harder: clamp(intensity + INTENSITY_STEP) },
  }
}
