/**
 * Cycling Power Measurement (0x2A63): uint16 flags, then instantaneous power as
 * sint16 little-endian at offset 2. Power is signed per spec (braking can be negative).
 */
export function parseCyclingPower(dv: DataView): { power: number } {
  return { power: dv.getInt16(2, true) }
}
