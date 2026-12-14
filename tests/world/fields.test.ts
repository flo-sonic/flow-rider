import { describe, expect, it } from 'vitest'
import { fieldTint } from '../../src/world/fields'
import fixture from './field-tints.json'

describe('farm parcels', () => {
  it('match the offline relief bake (scripts/world_inputs.py field_tint)', () => {
    for (const [x, z, r, g, b] of fixture) {
      const t = fieldTint(x, z, [0, 0, 0])
      expect(t[0]).toBeCloseTo(r, 9)
      expect(t[1]).toBeCloseTo(g, 9)
      expect(t[2]).toBeCloseTo(b, 9)
    }
  })
})
