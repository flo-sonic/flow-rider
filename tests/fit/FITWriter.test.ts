import FitParserModule from 'fit-file-parser'
import * as parserBinary from 'fit-file-parser/dist/binary.js'
import { describe, expect, it } from 'vitest'
import { FITWriter } from '../../src/fit/FITWriter'
import { fitCrc } from '../../src/fit/fit-protocol'
import { MetricsBuffer, type RideSample } from '../../src/ride/MetricsBuffer'

const FitParser = FitParserModule.default ?? FitParserModule
const calculateCRC = parserBinary.calculateCRC ?? parserBinary.default?.calculateCRC

const T0 = 1764763200 // 2025-12-03T12:00:00Z

function tenSecondRide(withHr = true): MetricsBuffer {
  const buf = new MetricsBuffer()
  for (let i = 0; i < 10; i++) {
    buf.push({
      timestampS: T0 + i,
      power: 180 + i * 5,
      speedKmh: 25 + i * 0.5,
      cadence: 85 + i,
      heartRate: withHr ? 130 + i : 0,
      distanceM: i * 7.1,
      elevationM: 720 + i * 0.6,
      gradient: 8.5,
      lat: 45.0596 + i * 1e-5,
      lon: 6.0378 + i * 1e-5,
    } satisfies RideSample)
  }
  return buf
}

function decode(bytes: ArrayBuffer): Promise<any> {
  const parser = new FitParser({ force: false, speedUnit: 'm/s', lengthUnit: 'm', mode: 'list' })
  return new Promise((resolve, reject) =>
    parser.parse(bytes, (err: unknown, data: unknown) => (err ? reject(err) : resolve(data))),
  )
}

describe('FIT CRC', () => {
  it('matches the CRC-16/ARC check value', () => {
    expect(fitCrc(new TextEncoder().encode('123456789'))).toBe(0xbb3d)
  })

  it('agrees with fit-file-parser\'s own CRC routine', () => {
    const bytes = new Uint8Array(new FITWriter().encode(tenSecondRide(), { weightKg: 75 }))
    expect(fitCrc(bytes, 0, 200)).toBe(calculateCRC(bytes, 0, 200))
  })

  it('writes a correct header CRC and file CRC', () => {
    const bytes = new Uint8Array(new FITWriter().encode(tenSecondRide(), { weightKg: 75 }))
    const dv = new DataView(bytes.buffer)
    expect(bytes[0]).toBe(14)
    expect(new TextDecoder().decode(bytes.slice(8, 12))).toBe('.FIT')
    expect(dv.getUint32(4, true)).toBe(bytes.length - 16)
    expect(dv.getUint16(12, true)).toBe(fitCrc(bytes, 0, 12))
    expect(dv.getUint16(bytes.length - 2, true)).toBe(fitCrc(bytes, 0, bytes.length - 2))
    // CRC over the whole file including its trailing CRC is 0.
    expect(fitCrc(bytes)).toBe(0)
  })
})

describe('FITWriter round-trip (decoded with fit-file-parser)', () => {
  it('every record field round-trips', async () => {
    const buf = tenSecondRide()
    const data = await decode(new FITWriter().encode(buf, { weightKg: 75 }))
    expect(data.records).toHaveLength(10)
    data.records.forEach((r: any, i: number) => {
      const s = buf.samples[i]
      expect(new Date(r.timestamp).getTime() / 1000).toBe(s.timestampS)
      expect(r.power).toBe(s.power)
      expect(r.cadence).toBe(s.cadence)
      expect(r.heart_rate).toBe(s.heartRate)
      expect(r.speed).toBeCloseTo(s.speedKmh / 3.6, 3)
      expect(r.distance).toBeCloseTo(s.distanceM, 2)
      expect(r.altitude).toBeCloseTo(s.elevationM, 1)
      expect(r.grade).toBeCloseTo(s.gradient, 2)
      expect(r.position_lat).toBeCloseTo(s.lat, 6)
      expect(r.position_long).toBeCloseTo(s.lon, 6)
    })
  })

  it('writes file_id, session, lap and activity', async () => {
    const data = await decode(new FITWriter().encode(tenSecondRide(), { weightKg: 75 }))
    expect(data.file_ids?.[0] ?? data.file_id).toMatchObject({ type: 'activity', manufacturer: 'development' })
    const session = data.sessions[0]
    expect(session.sport).toBe('cycling')
    expect(session.total_timer_time).toBe(10)
    expect(session.total_distance).toBeCloseTo(63.9, 1)
    expect(session.avg_power).toBe(203) // mean of 180..225 rounded
    expect(session.max_power).toBe(225)
    expect(session.max_heart_rate).toBe(139)
    expect(data.laps).toHaveLength(1)
    expect(data.activity?.num_sessions ?? data.activities?.[0]?.num_sessions).toBe(1)
  })

  it('exports the run-in and timed section as sequential laps with consistent totals', async () => {
    const ride = tenSecondRide()
    ride.samples.forEach((sample, i) => { if (i >= 5) sample.timestampS += 10 })
    ride.practice = { section: { startM: 25, endM: 150 }, routeLengthM: 200, timeS: null, entrySpeedMs: 6 }
    const data = await decode(new FITWriter().encode(ride, { weightKg: 75 }))
    const [runIn, effort] = data.laps
    expect(data.sessions[0].num_laps).toBe(2)
    expect(effort.start_time).toEqual(runIn.timestamp)
    expect(runIn.total_distance).toBe(25)
    for (const field of ['total_distance', 'total_elapsed_time', 'total_timer_time']) {
      expect(runIn[field] + effort[field]).toBeCloseTo(data.sessions[0][field], 2)
    }
  })

  it('distinguishes a power dropout from a recorded zero', async () => {
    const ride = tenSecondRide()
    ride.samples[0] = { ...ride.samples[0], power: 0, powerMissing: true }
    ride.samples[1] = { ...ride.samples[1], power: 0 }
    const data = await decode(new FITWriter().encode(ride, { weightKg: 75 }))
    expect(data.records[0].power).toBeUndefined()
    expect(data.records[1].power).toBe(0)
  })

  it('omits heart rate when there was no HR sensor', async () => {
    const data = await decode(new FITWriter().encode(tenSecondRide(false), { weightKg: 75 }))
    expect(data.records[0].heart_rate).toBeUndefined()
    expect(data.sessions[0].avg_heart_rate).toBeUndefined()
  })

  it('refuses an empty ride', () => {
    expect(() => new FITWriter().encode(new MetricsBuffer(), { weightKg: 75 })).toThrow()
  })
})
