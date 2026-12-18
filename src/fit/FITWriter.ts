import type { MetricsBuffer, RideSample } from '../ride/MetricsBuffer'
import { practiceEntryM } from '../ride/sectionPractice'
import { summarize } from '../ride/summary'
import {
  ENUM, FIELD, HEADER_SIZE, MESG, PROFILE_VERSION, PROTOCOL_VERSION, T, fitCrc, toFitTime, toSemicircles,
  type BaseType,
} from './fit-protocol'

export interface RiderProfile { weightKg: number }

type FieldValue = [fieldNum: number, type: BaseType, value: number | null] // null -> invalid

/** Minimal FIT encoder: emits a definition message whenever a local type's layout changes. */
class Encoder {
  private chunks: Uint8Array[] = []
  private size = 0
  private layouts = new Map<number, string>()

  message(globalNum: number, localType: number, fields: FieldValue[]) {
    const layout = globalNum + ':' + fields.map(([n, t]) => n + '/' + t.id).join(',')
    if (this.layouts.get(localType) !== layout) {
      const def = new DataView(new ArrayBuffer(6 + fields.length * 3))
      def.setUint8(0, 0x40 | localType) // definition message header
      def.setUint8(1, 0) // reserved
      def.setUint8(2, 0) // little-endian
      def.setUint16(3, globalNum, true)
      def.setUint8(5, fields.length)
      fields.forEach(([num, type], i) => {
        def.setUint8(6 + i * 3, num)
        def.setUint8(7 + i * 3, type.size)
        def.setUint8(8 + i * 3, type.id)
      })
      this.push(new Uint8Array(def.buffer))
      this.layouts.set(localType, layout)
    }
    const data = new DataView(new ArrayBuffer(1 + fields.reduce((a, [, t]) => a + t.size, 0)))
    data.setUint8(0, localType)
    let o = 1
    for (const [, type, value] of fields) {
      type.write(data, o, value === null || !Number.isFinite(value) ? type.invalid : value)
      o += type.size
    }
    this.push(new Uint8Array(data.buffer))
  }

  private push(bytes: Uint8Array) {
    this.chunks.push(bytes)
    this.size += bytes.length
  }

  finish(): ArrayBuffer {
    const out = new Uint8Array(HEADER_SIZE + this.size + 2)
    const dv = new DataView(out.buffer)
    dv.setUint8(0, HEADER_SIZE)
    dv.setUint8(1, PROTOCOL_VERSION)
    dv.setUint16(2, PROFILE_VERSION, true)
    dv.setUint32(4, this.size, true)
    out.set([0x2e, 0x46, 0x49, 0x54], 8) // ".FIT"
    dv.setUint16(12, fitCrc(out, 0, 12), true)
    let o = HEADER_SIZE
    for (const c of this.chunks) {
      out.set(c, o)
      o += c.length
    }
    dv.setUint16(o, fitCrc(out, 0, o), true) // file CRC over header + data
    return out.buffer
  }
}

const clampU8 = (v: number) => Math.max(0, Math.min(254, Math.round(v)))
const clampU16 = (v: number) => Math.max(0, Math.min(65534, Math.round(v)))
const orNull = (v: number) => (v > 0 ? v : null)

export class FITWriter {
  encode(buffer: MetricsBuffer, riderProfile: RiderProfile): ArrayBuffer {
    const samples: RideSample[] = buffer.samples
    if (!samples.length) throw new Error('Nothing to export: the ride has no samples')
    const s = summarize(samples)
    const start = toFitTime(samples[0].timestampS)
    const end = toFitTime(samples[samples.length - 1].timestampS)
    const enc = new Encoder()
    const { timestamp } = FIELD

    enc.message(MESG.file_id, 0, [
      [FIELD.file_id.type, T.enum, ENUM.file_activity],
      [FIELD.file_id.manufacturer, T.uint16, ENUM.manufacturer_development],
      [FIELD.file_id.product, T.uint16, 0],
      [FIELD.file_id.serial_number, T.uint32z, 1],
      [FIELD.file_id.time_created, T.uint32, start],
    ])
    enc.message(MESG.user_profile, 1, [[FIELD.user_profile.weight, T.uint16, Math.round(riderProfile.weightKg * 10)]])
    const event = (time: number, type: number) =>
      enc.message(MESG.event, 2, [
        [timestamp, T.uint32, time],
        [FIELD.event.event, T.enum, ENUM.event_timer],
        [FIELD.event.event_type, T.enum, type],
      ])
    event(start, ENUM.event_type_start)

    const R = FIELD.record
    for (const r of samples) {
      enc.message(MESG.record, 3, [
        [timestamp, T.uint32, toFitTime(r.timestampS)],
        [R.position_lat, T.sint32, toSemicircles(r.lat)],
        [R.position_long, T.sint32, toSemicircles(r.lon)],
        [R.altitude, T.uint16, clampU16((r.elevationM + 500) * 5)],
        [R.heart_rate, T.uint8, r.heartRate > 0 ? clampU8(r.heartRate) : null],
        [R.cadence, T.uint8, clampU8(r.cadence)],
        [R.distance, T.uint32, Math.round(r.distanceM * 100)],
        [R.speed, T.uint16, clampU16((r.speedKmh / 3.6) * 1000)],
        [R.power, T.uint16, r.powerMissing ? null : clampU16(r.power)],
        [R.grade, T.sint16, Math.round(r.gradient * 100)],
      ])
    }
    event(end, ENUM.event_type_stop_all)

    const totals = (F: typeof FIELD.lap | typeof FIELD.session, stats = s, from = start): FieldValue[] => [
      [F.start_time, T.uint32, from],
      [F.total_elapsed_time, T.uint32, stats.elapsedTimeS * 1000],
      [F.total_timer_time, T.uint32, stats.movingTimeS * 1000],
      [F.total_distance, T.uint32, Math.round(stats.distanceM * 100)],
      [F.avg_speed, T.uint16, clampU16((stats.avgSpeedKmh / 3.6) * 1000)],
      [F.max_speed, T.uint16, clampU16((stats.maxSpeedKmh / 3.6) * 1000)],
      [F.avg_heart_rate, T.uint8, orNull(stats.avgHeartRate)],
      [F.max_heart_rate, T.uint8, orNull(stats.maxHeartRate)],
      [F.avg_cadence, T.uint8, clampU8(stats.avgCadence)],
      [F.max_cadence, T.uint8, clampU8(stats.maxCadence)],
      [F.avg_power, T.uint16, stats.avgPower],
      [F.max_power, T.uint16, stats.maxPower],
      [F.total_ascent, T.uint16, Math.round(stats.elevationGainM)],
    ]
    const writeLap = (from: number, to: number, stats = s) => enc.message(MESG.lap, 4, [
      [timestamp, T.uint32, to],
      [FIELD.lap.event, T.enum, ENUM.event_lap],
      [FIELD.lap.event_type, T.enum, ENUM.event_type_stop],
      [FIELD.lap.sport, T.enum, ENUM.sport_cycling],
      ...totals(FIELD.lap, stats, from),
    ])
    const section = buffer.practice?.section
    const runInM = section ? section.startM - practiceEntryM(section) : 0
    const firstTimed = runInM > 0 ? samples.findIndex((sample) => sample.distanceM >= runInM) : -1
    const split = firstTimed > 0 ? toFitTime(samples[firstTimed].timestampS) : start
    const twoLaps = split > start && split < end
    if (twoLaps) {
      const elapsedTimeS = split - start
      writeLap(start, split, {
        ...summarize(samples.slice(0, firstTimed)), distanceM: runInM, elapsedTimeS,
      })
      writeLap(split, end, {
        ...summarize(samples.slice(firstTimed)), distanceM: s.distanceM - runInM, elapsedTimeS: s.elapsedTimeS - elapsedTimeS,
      })
    } else writeLap(start, end)
    const S = FIELD.session
    enc.message(MESG.session, 5, [
      [timestamp, T.uint32, end],
      [S.event, T.enum, ENUM.event_session],
      [S.event_type, T.enum, ENUM.event_type_stop],
      [S.sport, T.enum, ENUM.sport_cycling],
      [S.sub_sport, T.enum, ENUM.sub_sport_virtual_activity],
      ...totals(S),
      [S.first_lap_index, T.uint16, 0],
      [S.num_laps, T.uint16, twoLaps ? 2 : 1],
      [S.normalized_power, T.uint16, s.normalizedPower],
    ])
    const A = FIELD.activity
    const tzOffsetS = -new Date(samples[0].timestampS * 1000).getTimezoneOffset() * 60
    enc.message(MESG.activity, 6, [
      [timestamp, T.uint32, end],
      [A.total_timer_time, T.uint32, s.movingTimeS * 1000],
      [A.num_sessions, T.uint16, 1],
      [A.type, T.enum, ENUM.activity_manual],
      [A.event, T.enum, ENUM.event_activity],
      [A.event_type, T.enum, ENUM.event_type_stop],
      [A.local_timestamp, T.uint32, end + tzOffsetS],
    ])
    return enc.finish()
  }
}
