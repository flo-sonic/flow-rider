import { beforeEach, describe, expect, it } from 'vitest'
import { RideStore } from '../../src/ride/RideStore'
import { SettingsStore } from '../../src/settings/SettingsStore'
import { WorkoutStore, ergTargetW } from '../../src/workout/WorkoutStore'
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
