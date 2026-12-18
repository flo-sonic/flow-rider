import { describe, expect, it } from 'vitest'
import { chapterComparisons, ChapterTiming, comparableChapters } from '../../src/ride/chapterTiming'
import { routeCheckpoints } from '../../src/route/chapters'
import { PRESETS } from '../../src/route/presets'

const checkpoints = [
  { label: 'Start', distanceM: 0 },
  { label: 'Bend 10', distanceM: 100 },
  { label: 'Finish', distanceM: 200 },
]

describe('climb chapters', () => {
  it('uses the numbered bends on Alpe d’Huez', () => {
    const alpe = PRESETS.find(({ id }) => id === 'alpe-dhuez')!
    const points = routeCheckpoints(alpe.points, alpe.id, alpe.hairpins)
    expect(points.map(({ label }) => label)).toEqual(['Start', 'Bend 16', 'Bend 10', 'Bend 5', 'Finish'])
    expect(points.map(({ distanceM }) => distanceM)).toEqual(points.map(({ distanceM }) => distanceM).sort((a, b) => a - b))
    expect(points.at(-1)?.distanceM).toBe(alpe.distanceM)
  })

  it('interpolates both checkpoints and carries power coverage through a dropout', () => {
    const timer = new ChapterTiming(checkpoints, 'route-revision')
    expect(timer.update(50, 5, 200, 'Calm')).toBeNull()
    const first = timer.update(150, 15, undefined, 'Calm')!
    expect(first.splits[0]).toMatchObject({ elapsedS: 10, avgPowerW: 200, powerCoverage: 0.5 })
    const done = timer.update(230, 23, 240, 'Calm')!
    expect(done.splits[1]).toMatchObject({ elapsedS: 20, avgPowerW: 240, powerCoverage: 0.5 })
    expect(timer.update(300, 30, 200, 'Calm')).toBeNull()
  })

  it('reports the section loss separately from the total gap and checks comparability', () => {
    const run = new ChapterTiming(checkpoints, 'revision')
    run.update(100, 8, 210, 'Calm')
    const attempt = run.update(200, 21, 200, 'Calm')!
    const prior = new ChapterTiming(checkpoints, 'revision').update(200, 20, 200, 'Calm')!
    expect(comparableChapters(attempt, prior)).toBe(true)
    expect(comparableChapters(attempt, { ...prior, revision: 'edited-course' })).toBe(false)
    expect(comparableChapters(attempt, { ...prior, conditions: 'Changing conditions' })).toBe(false)
    expect(chapterComparisons(attempt, prior)[1]).toMatchObject({ gapS: 1, changeS: 3 })
  })
})
