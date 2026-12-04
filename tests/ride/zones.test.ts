import { describe, expect, it } from 'vitest'
import { hrZone, timeInHrZones } from '../../src/ride/zones'

describe('heart-rate zones', () => {
  it('maps heart rate to zones by share of max HR', () => {
    expect(hrZone(100, 190)).toBe(1) // 53 %
    expect(hrZone(114, 190)).toBe(2) // 60 %
    expect(hrZone(140, 190)).toBe(3) // 74 %
    expect(hrZone(160, 190)).toBe(4) // 84 %
    expect(hrZone(171, 190)).toBe(5) // 90 %
    expect(hrZone(200, 190)).toBe(5)
  })

  it('has no zone without a reading or a max HR', () => {
    expect(hrZone(0, 190)).toBeNull()
    expect(hrZone(150, 0)).toBeNull()
  })

  it('counts seconds per zone, skipping seconds without HR', () => {
    const samples = [100, 0, 140, 140, 171].map((heartRate) => ({ heartRate }))
    expect(timeInHrZones(samples, 190)).toEqual([1, 0, 2, 0, 1])
  })
})
