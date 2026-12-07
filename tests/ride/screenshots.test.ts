import { describe, expect, it } from 'vitest'
import { AUTO_SHOT_EVERY_S, FIRST_AUTO_SHOT_S, MAX_AUTO_SHOTS, nextAutoShotS } from '../../src/ride/screenshots'

describe('automatic ride screenshots', () => {
  it('takes the first after two minutes, then one every ten, up to six', () => {
    expect(FIRST_AUTO_SHOT_S).toBe(120)
    expect(AUTO_SHOT_EVERY_S).toBe(600)
    expect(Array.from({ length: MAX_AUTO_SHOTS }, (_, i) => nextAutoShotS(i))).toEqual([120, 720, 1320, 1920, 2520, 3120])
    expect(nextAutoShotS(MAX_AUTO_SHOTS)).toBeNull()
  })
})
