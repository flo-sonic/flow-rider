import { describe, expect, it } from 'vitest'
import { CadenceCalculator } from '../../../src/ble/parsers/cadence'
import {
  encodeSimulationParams,
  encodeTargetResistance,
  parseControlPointResponse,
  parseIndoorBikeData,
} from '../../../src/ble/parsers/ftms'
import { parseHeartRate } from '../../../src/ble/parsers/heartrate'
import { parseCyclingPower } from '../../../src/ble/parsers/power'

const dv = (...bytes: number[]) => new DataView(new Uint8Array(bytes).buffer)

describe('Cycling Power Measurement', () => {
  it('reads sint16 LE power at offset 2', () => {
    expect(parseCyclingPower(dv(0x00, 0x00, 0xfa, 0x00)).power).toBe(250)
    expect(parseCyclingPower(dv(0x20, 0x00, 0x2c, 0x01, 0x10, 0x00)).power).toBe(300)
  })
  it('keeps negative power signed', () => {
    expect(parseCyclingPower(dv(0x00, 0x00, 0xf6, 0xff)).power).toBe(-10)
  })
})

describe('CSC cadence', () => {
  // flags 0x02 = crank only: revs uint16, time uint16 (1/1024 s)
  const crank = (revs: number, time: number) => dv(0x02, revs & 0xff, revs >> 8, time & 0xff, time >> 8)

  it('computes rpm from two crank events', () => {
    const c = new CadenceCalculator()
    expect(c.update(crank(100, 1024), 0)).toBe(0)
    // 3 revs in 2 s = 90 rpm
    expect(c.update(crank(103, 1024 + 2048), 1000)).toBeCloseTo(90)
  })

  it('handles uint16 rollover of both counters', () => {
    const c = new CadenceCalculator()
    c.update(crank(65535, 65000), 0)
    // +2 revs, +1024 ticks (wrapped) = 2 revs/s = 120 rpm
    expect(c.update(crank(1, (65000 + 1024) % 65536), 1000)).toBeCloseTo(120)
  })

  it('skips wheel data when present and drops to 0 when the crank stops', () => {
    const c = new CadenceCalculator()
    const both = (revs: number, time: number) =>
      dv(0x03, 1, 0, 0, 0, 0, 0, revs & 0xff, revs >> 8, time & 0xff, time >> 8)
    c.update(both(10, 0), 0)
    expect(c.update(both(11, 512), 500)).toBeCloseTo(120)
    expect(c.update(both(11, 512), 1500)).toBeCloseTo(120) // repeated event, still fresh
    expect(c.update(both(11, 512), 4000)).toBe(0) // > 3 s with no new event
  })

  it('restarts the measurement after a stop instead of averaging across it', () => {
    const c = new CadenceCalculator()
    c.update(crank(10, 0), 0)
    c.update(crank(11, 683), 667) // 90 rpm
    expect(c.update(crank(11, 683), 4000)).toBe(0) // stopped
    // Pedalling again 10 s later: not 1 rev / 10 s = 6 rpm
    expect(c.update(crank(12, 683 + 10240), 10667)).toBe(0)
    expect(c.update(crank(13, 683 + 10240 + 683), 11333)).toBeCloseTo(90, 0)
  })

  it('returns null without crank data', () => {
    expect(new CadenceCalculator().update(dv(0x01, 1, 0, 0, 0, 0, 0), 0)).toBeNull()
  })
})

describe('Heart Rate Measurement', () => {
  it('reads uint8 HR when flag bit 0 is clear', () => {
    expect(parseHeartRate(dv(0x00, 142)).heartRate).toBe(142)
  })
  it('reads uint16 HR when flag bit 0 is set', () => {
    expect(parseHeartRate(dv(0x01, 0x2c, 0x01)).heartRate).toBe(300)
  })
})

describe('FTMS', () => {
  it('parses speed, cadence and power from Indoor Bike Data', () => {
    // flags 0x0044: speed present (bit0 clear), cadence (bit2), power (bit6)
    const d = parseIndoorBikeData(dv(0x44, 0x00, 0xc4, 0x09, 0xb4, 0x00, 0xc8, 0x00))
    expect(d).toEqual({ speedKmh: 25, cadence: 90, power: 200 })
  })

  it('skips intermediate fields and reads heart rate', () => {
    // flags: more-data (no speed) | avg speed | cadence | total distance | resistance | power | HR
    const flags = 0x0001 | 0x0002 | 0x0004 | 0x0010 | 0x0020 | 0x0040 | 0x0200
    const d = parseIndoorBikeData(
      dv(flags & 0xff, flags >> 8, 0x00, 0x00, 0xa0, 0x00, 1, 2, 3, 5, 0, 0x2c, 0x01, 150),
    )
    expect(d).toEqual({ cadence: 80, power: 300, heartRate: 150 })
  })

  it('encodes op 0x11 simulation parameters', () => {
    // 5.00 % grade -> 500, Crr 0.004 -> 40, Cw 0.51 -> 51
    expect([...encodeSimulationParams(5)]).toEqual([0x11, 0, 0, 0xf4, 0x01, 40, 51])
    const neg = new DataView(encodeSimulationParams(-3.25).buffer)
    expect(neg.getInt16(3, true)).toBe(-325)
  })

  it('encodes the 0x04 resistance fallback within range', () => {
    expect([...encodeTargetResistance(0)]).toEqual([0x04, 80])
    expect(encodeTargetResistance(100)[1]).toBe(255)
    expect(encodeTargetResistance(-100)[1]).toBe(0)
  })

  it('parses control point indications', () => {
    expect(parseControlPointResponse(dv(0x80, 0x11, 0x01))).toEqual({ requestOp: 0x11, result: 0x01, params: new Uint8Array() })
    expect(parseControlPointResponse(dv(0x11, 0x00))).toBeNull()
  })
})
