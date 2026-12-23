import { describe, expect, it } from 'vitest'
import { fieldTint, parcelSeed, parcelTint, type ParcelKind } from '../../src/world/fields'
import fixture from './field-tints.json'
import parcels from './parcel-tints.json'

describe('farm parcels', () => {
  it('match the offline relief bake (scripts/world_inputs.py field_tint)', () => {
    for (const [x, z, r, g, b] of fixture) {
      const t = fieldTint(x, z, [0, 0, 0])
      expect(t[0]).toBeCloseTo(r, 9)
      expect(t[1]).toBeCloseTo(g, 9)
      expect(t[2]).toBeCloseTo(b, 9)
    }
  })

  it('give staged parcels the same tint as the offline relief bake (world_inputs.py parcel_tint)', () => {
    expect(parcels.length).toBeGreaterThan(40)
    for (const [kind, osm, heading, x, z, edge, r, g, b] of parcels as [ParcelKind, string, number, number, number, number, number, number, number][]) {
      const t = parcelTint(kind, parcelSeed(osm), heading, x, z, edge, [0, 0, 0])
      expect(t[0]).toBeCloseTo(r, 9)
      expect(t[1]).toBeCloseTo(g, 9)
      expect(t[2]).toBeCloseTo(b, 9)
    }
  })

  it('fade vines, olives and orchards to meadow at the parcel edge', () => {
    for (const kind of ['vineyard', 'olive', 'orchard'] as const) {
      expect(parcelTint(kind, 7, 0, 0, 0, 0, [0, 0, 0])).toEqual([1, 1, 1])
      expect(parcelTint(kind, 7, 0, 0, 0, 3, [0, 0, 0])).not.toEqual([1, 1, 1])
    }
  })
})
