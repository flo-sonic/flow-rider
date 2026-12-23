import { expect, it } from 'vitest'
import { toRecord, parseRides } from '../../src/ride/history'
import { routeProgress } from '../../src/ride/routeProgress'

it('resumes the latest saved outing and merges only matching road intervals', () => {
  const ride = (timestampS: number, startM: number, endM: number, fingerprint = 'original') => ({
    ...toRecord([{
      timestampS, power: 150, speedKmh: 20, cadence: 80, heartRate: 0, distanceM: endM - startM,
      elevationM: 0, gradient: 0, lat: 0, lon: 0,
    }], 'Test road')!,
    routeProgress: { routeId: 'road', fingerprint, lengthM: 1000, startM, endM },
  })
  const raw = [ride(1, 0, 250), ride(2, 700, 1000), ride(3, 210, 510), ride(4, 0, 320, 'changed')]
  const saved = parseRides(JSON.parse(JSON.stringify(raw)))
  const progress = routeProgress(saved, 'road', 'original', 1000)
  expect(progress).toEqual({ resumeM: 510, updatedAt: 3, intervals: [{ startM: 0, endM: 510 }, { startM: 700, endM: 1000 }], coveredM: 810, outings: 3 })
  const completed = routeProgress(parseRides([...saved, ride(5, 510, 1000)]), 'road', 'original', 1000)
  expect(completed).toMatchObject({ resumeM: undefined, coveredM: 1000 })
})
