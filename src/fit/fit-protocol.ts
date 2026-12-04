// The subset of the FIT protocol (Garmin FIT SDK, Profile 21.x) needed for an activity file.

export const FIT_EPOCH_OFFSET_S = 631065600 // 1989-12-31T00:00:00Z in unix seconds
export const PROTOCOL_VERSION = 0x10 // 1.0
export const PROFILE_VERSION = 2132 // 21.32
export const HEADER_SIZE = 14

export interface BaseType { id: number; size: number; invalid: number; write: (dv: DataView, o: number, v: number) => void }

export const T = {
  enum: { id: 0x00, size: 1, invalid: 0xff, write: (dv, o, v) => dv.setUint8(o, v) },
  uint8: { id: 0x02, size: 1, invalid: 0xff, write: (dv, o, v) => dv.setUint8(o, v) },
  sint16: { id: 0x83, size: 2, invalid: 0x7fff, write: (dv, o, v) => dv.setInt16(o, v, true) },
  uint16: { id: 0x84, size: 2, invalid: 0xffff, write: (dv, o, v) => dv.setUint16(o, v, true) },
  sint32: { id: 0x85, size: 4, invalid: 0x7fffffff, write: (dv, o, v) => dv.setInt32(o, v, true) },
  uint32: { id: 0x86, size: 4, invalid: 0xffffffff, write: (dv, o, v) => dv.setUint32(o, v, true) },
  uint32z: { id: 0x8c, size: 4, invalid: 0, write: (dv, o, v) => dv.setUint32(o, v, true) },
} satisfies Record<string, BaseType>

/** Global message numbers. */
export const MESG = { file_id: 0, user_profile: 3, session: 18, lap: 19, record: 20, event: 21, activity: 34 } as const

/** Field definition numbers per message. */
export const FIELD = {
  timestamp: 253,
  file_id: { type: 0, manufacturer: 1, product: 2, serial_number: 3, time_created: 4 },
  user_profile: { weight: 4 }, // uint16, scale 10, kg
  event: { event: 0, event_type: 1 },
  record: {
    position_lat: 0, position_long: 1, altitude: 2, heart_rate: 3, cadence: 4,
    distance: 5, speed: 6, power: 7, grade: 9,
  },
  lap: {
    event: 0, event_type: 1, start_time: 2, total_elapsed_time: 7, total_timer_time: 8, total_distance: 9,
    avg_speed: 13, max_speed: 14, avg_heart_rate: 15, max_heart_rate: 16, avg_cadence: 17, max_cadence: 18,
    avg_power: 19, max_power: 20, total_ascent: 21, sport: 25,
  },
  session: {
    event: 0, event_type: 1, start_time: 2, sport: 5, sub_sport: 6, total_elapsed_time: 7, total_timer_time: 8,
    total_distance: 9, avg_speed: 14, max_speed: 15, avg_heart_rate: 16, max_heart_rate: 17, avg_cadence: 18,
    max_cadence: 19, avg_power: 20, max_power: 21, total_ascent: 22, first_lap_index: 25, num_laps: 26,
    normalized_power: 34,
  },
  activity: { total_timer_time: 0, num_sessions: 1, type: 2, event: 3, event_type: 4, local_timestamp: 5 },
} as const

/** Enum values used. */
export const ENUM = {
  file_activity: 4,
  manufacturer_development: 255,
  event_timer: 0, event_lap: 9, event_session: 8, event_activity: 26,
  event_type_start: 0, event_type_stop: 1, event_type_stop_all: 4,
  sport_cycling: 2, sub_sport_virtual_activity: 58,
  activity_manual: 0,
} as const

/**
 * FIT file CRC (the FIT SDK's nibble-table algorithm; mathematically CRC-16/ARC, poly
 * 0x8005 reflected, init 0 - not CRC-16/CCITT as the plan draft said).
 */
const CRC_TABLE = [
  0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401,
  0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400,
]

export function fitCrc(bytes: Uint8Array, start = 0, end = bytes.length, crc = 0): number {
  for (let i = start; i < end; i++) {
    const byte = bytes[i]
    let tmp = CRC_TABLE[crc & 0xf]
    crc = (crc >> 4) & 0x0fff
    crc = crc ^ tmp ^ CRC_TABLE[byte & 0xf]
    tmp = CRC_TABLE[crc & 0xf]
    crc = (crc >> 4) & 0x0fff
    crc = crc ^ tmp ^ CRC_TABLE[(byte >> 4) & 0xf]
  }
  return crc
}

export const toFitTime = (unixS: number) => Math.round(unixS - FIT_EPOCH_OFFSET_S)
export const toSemicircles = (deg: number) => Math.round(deg * (2 ** 31 / 180))
