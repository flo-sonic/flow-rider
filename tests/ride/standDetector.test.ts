import { describe, expect, it } from 'vitest'
import { StandDetector } from '../../src/ride/standDetector'

const DT = 1 / 60

/** Rides `seconds` with power/cadence from fn(t) (plus a little meter noise); returns the standing trace. */
function ride(d: StandDetector, seconds: number, fn: (t: number) => [number, number], noise = 0): boolean[] {
  const out: boolean[] = []
  let seed = 1
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2
  for (let t = 0; t < seconds; t += DT) {
    const [p, c] = fn(t)
    out.push(d.update(DT, p * (1 + noise * rand()), c + 2 * noise * rand()))
  }
  return out
}

describe('StandDetector', () => {
  it('stays seated at a steady effort, even with a noisy power meter', () => {
    const d = new StandDetector()
    expect(ride(d, 120, () => [200, 88], 0.12).some(Boolean)).toBe(false)
  })

  it('stands on a power surge and sits back down when it ends', () => {
    const d = new StandDetector()
    ride(d, 30, () => [200, 90])
    const surge = ride(d, 8, () => [320, 92])
    expect(surge.slice(0, 120).some(Boolean)).toBe(true) // within 2 s
    expect(surge[surge.length - 1]).toBe(true)
    const after = ride(d, 10, () => [200, 90])
    expect(after[after.length - 1]).toBe(false)
  })

  it('stands when the cadence drops while the power holds (shifting up on a climb)', () => {
    const d = new StandDetector()
    ride(d, 30, () => [230, 85])
    expect(ride(d, 5, () => [235, 70]).some(Boolean)).toBe(true)
  })

  it('does not stand when easing off', () => {
    const d = new StandDetector()
    ride(d, 30, () => [230, 85])
    expect(ride(d, 10, () => [150, 70]).some(Boolean)).toBe(false)
  })

  it('needs a few seconds of riding before it trusts the rhythm', () => {
    const d = new StandDetector()
    expect(ride(d, 3, (t) => (t < 1 ? [150, 85] : [400, 85])).some(Boolean)).toBe(false)
  })

  it('sits down after a long stand and takes the effort as the new rhythm', () => {
    const d = new StandDetector()
    ride(d, 30, () => [200, 90])
    const stand = ride(d, 60, () => [300, 80])
    expect(stand.some(Boolean)).toBe(true)
    expect(stand[stand.length - 1]).toBe(false)
    expect(ride(d, 30, () => [300, 80]).some(Boolean)).toBe(false)
  })

  it('sits when the rider stops pedalling', () => {
    const d = new StandDetector()
    ride(d, 30, () => [200, 90])
    ride(d, 3, () => [350, 90])
    expect(d.update(DT, 0, 0)).toBe(false)
  })
})
