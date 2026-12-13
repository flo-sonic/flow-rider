import type { Adjustment } from './WorkoutStore'
import { totalDurationS, watts, type Workout } from './workouts'

export interface EffortResult {
  label: string // "Interval 1 of 2", "Block 2 of 3", "Set 1", "Sprint 3 of 6"
  durationS: number // effort time ridden (recoveries inside a set/block excluded)
  targetW: number // time-weighted target
  avgPower: number
  avgHeartRate: number // 0 = no HR data
}

export interface TrainingResult {
  id: string
  name: string
  ftpW: number // targets were computed from this
  completed: boolean
  efforts: EffortResult[]
}

/**
 * How each effort went. `samples` are the ride's per-second rows of moving time. The
 * training's clock is moving time plus skipped steps, and each target is scaled by the
 * intensity the rider had set at that second (`adjustments`, see WorkoutStore). Work steps
 * that share a label prefix ("Set 1 · 3 of 10") form one effort; efforts not reached or
 * skipped are left out, a cut-short one counts what was ridden.
 */
export function trainingResult(
  workout: Workout,
  samples: { power: number; heartRate: number }[],
  ftpW: number,
  adjustments: Adjustment[] = [],
): TrainingResult {
  const groups = new Map<string, { targetSum: number; powerSum: number; hrSum: number; hrN: number; n: number }>()
  const ends: number[] = []
  for (const step of workout.steps) ends.push((ends.at(-1) ?? 0) + step.durationS)
  let skippedS = 0
  let intensity = 1
  let a = 0
  let stepIndex = 0
  samples.forEach((s, i) => {
    for (; a < adjustments.length && adjustments[a].atS <= i; a++) {
      skippedS += adjustments[a].skipS ?? 0
      intensity = adjustments[a].intensity ?? intensity
    }
    const t = i + skippedS
    while (stepIndex < ends.length && ends[stepIndex] <= t) stepIndex++
    const step = workout.steps[stepIndex]
    if (!step || step.kind !== 'work') return
    const key = step.label.split(' · ')[0]
    const g = groups.get(key) ?? { targetSum: 0, powerSum: 0, hrSum: 0, hrN: 0, n: 0 }
    const into = (t - (ends[stepIndex] - step.durationS)) / step.durationS // a ramped step's target moves
    g.targetSum += watts((step.from + (step.to - step.from) * into) * intensity, ftpW) // whole watts: summing fractions drifts below .5 boundaries
    g.powerSum += s.power
    if (s.heartRate > 0) { g.hrSum += s.heartRate; g.hrN++ }
    g.n++
    groups.set(key, g)
  })
  for (; a < adjustments.length; a++) skippedS += adjustments[a].skipS ?? 0
  return {
    id: workout.id,
    name: workout.name,
    ftpW,
    completed: samples.length + skippedS >= totalDurationS(workout),
    efforts: [...groups].map(([label, g]) => ({
      label,
      durationS: g.n,
      targetW: Math.round(g.targetSum / g.n),
      avgPower: Math.round(g.powerSum / g.n),
      avgHeartRate: g.hrN ? Math.round(g.hrSum / g.hrN) : 0,
    })),
  }
}

/** The effort a work step belongs to, as trainingResult groups them ("Set 1 · 3 of 10" → "Set 1"). */
export const effortKey = (label: string) => label.split(' · ')[0]

/** How many efforts the full training has (as trainingResult groups them). */
export const effortCount = (w: Workout) =>
  new Set(w.steps.filter((s) => s.kind === 'work').map((s) => s.label.split(' · ')[0])).size

/** Plain-language verdict for an effort: how close to target. */
export function effortFit(e: EffortResult): 'ok' | 'low' | 'high' {
  const r = e.targetW ? e.avgPower / e.targetW : 1
  return r < 0.95 ? 'low' : r > 1.05 ? 'high' : 'ok'
}
