import { describe, expect, it } from 'vitest'
import { PRESETS } from '../../src/route/presets'
import { PRESET_SEGMENTS } from '../../src/route/presetSegments'

describe('built-in Strava segments', () => {
  it('belong to existing preset routes and have no duplicate ids', () => {
    const ids = new Set(PRESETS.map((p) => p.id))
    for (const [route, segs] of Object.entries(PRESET_SEGMENTS)) {
      expect(ids.has(route)).toBe(true)
      expect(new Set(segs).size).toBe(segs.length)
      expect(segs.every(Number.isInteger)).toBe(true)
    }
  })
})
