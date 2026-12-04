const STOPPED_MS = 3000 // no new crank event for this long = the crank has stopped

/**
 * CSC Measurement (0x2A5B). Flags byte 0: bit 0 = wheel data present (uint32 revs +
 * uint16 time, 6 bytes), bit 1 = crank data present (uint16 cumulative crank revs +
 * uint16 last crank event time in 1/1024 s). Both crank counters roll over at 65536.
 *
 * Stateful: cadence needs two consecutive crank events.
 */
export class CadenceCalculator {
  private prevRevs: number | null = null
  private prevTime = 0
  private lastEventAtMs = 0
  private cadence = 0

  /** Returns the current cadence in rpm, or null if this packet carries no crank data. */
  update(dv: DataView, nowMs: number): number | null {
    const flags = dv.getUint8(0)
    if (!(flags & 0x02)) return null
    const offset = 1 + (flags & 0x01 ? 6 : 0)
    const revs = dv.getUint16(offset, true)
    const time = dv.getUint16(offset + 2, true)

    // First event, or the first after a stop: the gap since the last event is not a
    // pedal stroke (and past ~64 s the tick counter has wrapped), so start over from here.
    const resumed = this.prevRevs !== null && revs !== this.prevRevs && nowMs - this.lastEventAtMs > STOPPED_MS
    if (this.prevRevs === null || resumed) {
      this.prevRevs = revs
      this.prevTime = time
      this.lastEventAtMs = nowMs
      this.cadence = 0
      return 0
    }

    const deltaRevs = (revs - this.prevRevs + 0x10000) % 0x10000
    const deltaTicks = (time - this.prevTime + 0x10000) % 0x10000
    if (deltaTicks > 0 && deltaRevs > 0) {
      this.cadence = (deltaRevs / (deltaTicks / 1024)) * 60
      this.prevRevs = revs
      this.prevTime = time
      this.lastEventAtMs = nowMs
    } else if (nowMs - this.lastEventAtMs > STOPPED_MS) {
      // Sensors repeat the last event while the crank is stopped.
      this.cadence = 0
    }
    return this.cadence
  }
}
