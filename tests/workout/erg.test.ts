import { beforeEach, describe, expect, it } from 'vitest'
import { RideStore } from '../../src/ride/RideStore'
import { SettingsStore } from '../../src/settings/SettingsStore'
import {
  WorkoutStore, currentTargetW, endRampTest, ergTargetW, nudgeIntensity, resetTrainingSession, skipStep, workoutClockS,
} from '../../src/workout/WorkoutStore'
import { WORKOUTS } from '../../src/workout/workouts'

const at = (elapsedS: number) => RideStore.setState({ elapsedS })

describe('ergTargetW', () => {
  beforeEach(() => {
    SettingsStore.setState({ ftpW: 250, ergMode: true })
    WorkoutStore.setState({ workout: WORKOUTS.find((w) => w.id === 'sprints-6x15')! })
  })

  it("holds the step's target in watts", () => {
    at(0)
    expect(ergTargetW()).toBe(125) // warm-up starts at 50 %
  })

  it('lets the road take over for all-out sprints', () => {
    at(600) // first sprint
    expect(ergTargetW()).toBeNull()
    at(620) // recovery after it
    expect(ergTargetW()).toBe(113) // 45 %
  })

  it('is off with ERG disabled, on a free ride, and after the training', () => {
    at(0)
    SettingsStore.setState({ ergMode: false })
    expect(ergTargetW()).toBeNull()
    SettingsStore.setState({ ergMode: true })
    at(10_000)
    expect(ergTargetW()).toBeNull()
    WorkoutStore.setState({ workout: null })
    at(0)
    expect(ergTargetW()).toBeNull()
  })
})

describe('training controls', () => {
  beforeEach(() => {
    SettingsStore.setState({ ftpW: 200, ergMode: true })
    WorkoutStore.setState({ workout: WORKOUTS.find((w) => w.id === 'threshold-2x20')! })
    resetTrainingSession()
    at(0)
  })

  it('nudges every target by 5 % steps', () => {
    at(600) // first interval: 95 % of 200 W
    nudgeIntensity(0.05)
    expect(currentTargetW()).toBe(200)
    nudgeIntensity(-0.05)
    nudgeIntensity(-0.05)
    expect(currentTargetW()).toBe(181)
    expect(ergTargetW()).toBe(181)
    expect(WorkoutStore.getState().adjustments.map((a) => a.intensity)).toEqual([1.05, 1, 0.95])
  })

  it('skips to the start of the next step', () => {
    at(100) // 100 s into the 10-minute warm-up
    skipStep()
    expect(workoutClockS()).toBe(600)
    expect(currentTargetW()).toBe(190)
    expect(WorkoutStore.getState().adjustments).toEqual([{ atS: 100, skipS: 500 }])
  })

  it('ends a ramp test by jumping to the cool-down, and holds even the hardest steps in ERG', () => {
    const w = WORKOUTS.find((x) => x.id === 'ramp-test')!
    WorkoutStore.setState({ workout: w })
    at(5 * 60 + 23 * 60) // last ramp step: 198 % of FTP, above the sprint cut-off
    expect(ergTargetW()).toBe(396)
    at(5 * 60 + 3 * 60 + 10)
    endRampTest()
    expect(workoutClockS()).toBe(5 * 60 + 24 * 60)
    expect(WorkoutStore.getState().workout!.steps.at(-1)!.kind).toBe('cooldown')
    expect(currentTargetW()).toBe(120) // cool-down starts at 60 %
  })
})

describe('starting intensity', () => {
  it('starts a training at the intensity chosen for it last time, kept as an adjustment at 0 s', () => {
    const w = WORKOUTS.find((x) => x.id === 'threshold-2x20')!
    SettingsStore.setState({ ftpW: 200, ergMode: true, trainingIntensity: { [w.id]: 1.05 } })
    WorkoutStore.setState({ workout: w })
    resetTrainingSession()
    expect(WorkoutStore.getState().intensity).toBe(1.05)
    expect(WorkoutStore.getState().adjustments).toEqual([{ atS: 0, intensity: 1.05 }])
    at(600)
    expect(ergTargetW()).toBe(200) // 95 % × 105 % of 200 W
  })

  it('starts at 100 % for other trainings and ignores a broken saved value', () => {
    SettingsStore.setState({ trainingIntensity: { 'threshold-2x20': 9 } })
    WorkoutStore.setState({ workout: WORKOUTS.find((x) => x.id === 'threshold-2x20')! })
    resetTrainingSession()
    expect(WorkoutStore.getState().intensity).toBe(1)
    expect(WorkoutStore.getState().adjustments).toEqual([])
  })
})

