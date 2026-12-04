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
 * How each effort went. `samples` are the ride's per-second rows of moving time, which is
 * also the training's clock. Work steps that share a label prefix ("Set 1 · 3 of 10") form
 * one effort; efforts not reached are left out, a cut-short one counts what was ridden.
 */
export function trainingResult(
  workout: Workout,
  samples: { power: number; heartRate: number }[],
  ftpW: number,
): TrainingResult {
  const groups = new Map<string, { targetSum: number; powerSum: number; hrSum: number; hrN: number; n: number }>()
  let start = 0
  for (const step of workout.steps) {
    const ridden = samples.slice(start, start + step.durationS)
    start += step.durationS
    if (step.kind !== 'work' || !ridden.length) continue
    const key = step.label.split(' · ')[0]
    const g = groups.get(key) ?? { targetSum: 0, powerSum: 0, hrSum: 0, hrN: 0, n: 0 }
    const stepTargetW = watts(step.from, ftpW) // whole watts: summing fractions drifts below .5 boundaries
    for (const s of ridden) {
      g.targetSum += stepTargetW
      g.powerSum += s.power
      if (s.heartRate > 0) { g.hrSum += s.heartRate; g.hrN++ }
      g.n++
    }
    groups.set(key, g)
  }
  return {
    id: workout.id,
    name: workout.name,
    ftpW,
    completed: samples.length >= totalDurationS(workout),
    efforts: [...groups].map(([label, g]) => ({
      label,
      durationS: g.n,
      targetW: Math.round(g.targetSum / g.n),
      avgPower: Math.round(g.powerSum / g.n),
      avgHeartRate: g.hrN ? Math.round(g.hrSum / g.hrN) : 0,
    })),
  }
}

/** How many efforts the full training has (as trainingResult groups them). */
export const effortCount = (w: Workout) =>
  new Set(w.steps.filter((s) => s.kind === 'work').map((s) => s.label.split(' · ')[0])).size

/** Plain-language verdict for an effort: how close to target. */
export function effortFit(e: EffortResult): 'ok' | 'low' | 'high' {
  const r = e.targetW ? e.avgPower / e.targetW : 1
  return r < 0.95 ? 'low' : r > 1.05 ? 'high' : 'ok'
}
