/** Heart Rate Measurement (0x2A37): flags bit 0 selects uint8 (0) vs uint16 LE (1) HR value. */
export function parseHeartRate(dv: DataView): { heartRate: number } {
  const flags = dv.getUint8(0)
  return { heartRate: flags & 0x01 ? dv.getUint16(1, true) : dv.getUint8(1) }
}
