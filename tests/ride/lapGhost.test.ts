import { describe, expect, it } from 'vitest'
import { LapRecorder, type LapGhost } from '../../src/ride/ghost'
import { pacerDistanceAt, pacerTimeAt, type Pacer } from '../../src/ride/PacerStore'

const LAP_M = 1000

/** Rides 60 fps ticks at `speedMs(t)` like the engine does, returning each finished lap. */
function ride(seconds: number, speedMs: (tS: number) => number): LapGhost[] {
  const rec = new LapRecorder(LAP_M)
  const laps: LapGhost[] = []
  let t = 0
  let total = 0
  const dt = 1 / 60
  while (t < seconds) {
    total += speedMs(t) * dt
    t += dt
    const done = rec.update(t, Math.floor(total / LAP_M), total % LAP_M)
    if (done) laps.push(done)
  }
  return laps
}

const asPacer = ({ lap, ...g }: LapGhost): Pacer => ({ kind: 'ghost', label: `Lap ${lap}`, ...g })

describe('lap ghost', () => {
  it('has no ghost during the first lap', () => {
    expect(ride(90, () => 10)).toEqual([]) // 900 m: not round yet
  })

  it('starts at the line with the rider when lap 2 starts, and rides lap 1 again', () => {
    // Lap 1 at 10 m/s (100 s), then 8 m/s.
    const [first] = ride(250, (t) => (t < 100 ? 10 : 8))
    const ghost = asPacer(first)
    expect(first.lap).toBe(1)
    expect(first.startS).toBeCloseTo(100, 1)
    expect(first.startM).toBe(LAP_M)
    // Right at the line, the ghost is with the rider; 50 s on it has done 500 m of its lap.
    expect(pacerDistanceAt(ghost, first.startS)).toBeCloseTo(LAP_M, 0)
    expect(pacerDistanceAt(ghost, first.startS + 50)).toBeCloseTo(LAP_M + 500, 0)
    // It reached the end of its lap after 100 s, like lap 1.
    expect(pacerTimeAt(ghost, 2 * LAP_M)! - first.startS).toBeCloseTo(100, 0)
    // The rider at 8 m/s is 10 s behind at 400 m into lap 2.
    expect(first.startS + 50 - pacerTimeAt(ghost, LAP_M + 400)!).toBeCloseTo(10, 0)
  })

  it('races the latest lap: lap 3 gets lap 2', () => {
    const laps = ride(260, (t) => (t < 100 ? 10 : 8)) // lap 2 ends at 225 s
    expect(laps.map((l) => l.lap)).toEqual([1, 2])
    const ghost = asPacer(laps[1])
    expect(laps[1].startS).toBeCloseTo(225, 1)
    expect(pacerTimeAt(ghost, 3 * LAP_M)! - laps[1].startS).toBeCloseTo(125, 0)
  })

  it('is gone once it has finished its lap', () => {
    const [first] = ride(150, (t) => (t < 100 ? 10 : 5))
    expect(pacerDistanceAt(asPacer(first), first.startS + 101)).toBeNull()
  })
})
