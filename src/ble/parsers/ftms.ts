// Fitness Machine Service (0x1826): Indoor Bike Data (0x2AD2) parsing and
// Control Point (0x2AD9) commands.

export interface IndoorBikeData {
  speedKmh?: number
  cadence?: number
  power?: number
  heartRate?: number
}

/**
 * Indoor Bike Data: uint16 flags then optional fields in flag order. Note bit 0 is
 * "More Data": instantaneous speed is present when the bit is 0.
 */
export function parseIndoorBikeData(dv: DataView): IndoorBikeData {
  const flags = dv.getUint16(0, true)
  const out: IndoorBikeData = {}
  let o = 2
  if (!(flags & 0x0001)) { out.speedKmh = dv.getUint16(o, true) / 100; o += 2 }
  if (flags & 0x0002) o += 2 // average speed
  if (flags & 0x0004) { out.cadence = dv.getUint16(o, true) / 2; o += 2 }
  if (flags & 0x0008) o += 2 // average cadence
  if (flags & 0x0010) o += 3 // total distance (uint24)
  if (flags & 0x0020) o += 2 // resistance level
  if (flags & 0x0040) { out.power = dv.getInt16(o, true); o += 2 }
  if (flags & 0x0080) o += 2 // average power
  if (flags & 0x0100) o += 5 // expended energy: total, per hour, per minute
  if (flags & 0x0200) { out.heartRate = dv.getUint8(o); o += 1 }
  return out
}

export const OP_REQUEST_CONTROL = 0x00
export const OP_START_RESUME = 0x07
export const OP_SET_TARGET_RESISTANCE = 0x04
export const OP_SET_TARGET_POWER = 0x05
export const OP_SET_SIMULATION = 0x11
export const OP_RESPONSE = 0x80
export const RESULT_SUCCESS = 0x01

export const DEFAULT_CRR = 0.004
export const DEFAULT_CW = 0.51

/**
 * Op 0x11 Set Indoor Bike Simulation Parameters:
 * sint16 wind speed (mm/s), sint16 grade (0.01 %), uint8 Crr (0.0001), uint8 Cw (0.01 kg/m).
 */
export function encodeSimulationParams(gradePercent: number, crr = DEFAULT_CRR, cw = DEFAULT_CW): Uint8Array<ArrayBuffer> {
  const dv = new DataView(new ArrayBuffer(7))
  dv.setUint8(0, OP_SET_SIMULATION)
  dv.setInt16(1, 0, true) // wind speed: none in V1
  dv.setInt16(3, Math.round(Math.max(-327, Math.min(327, gradePercent)) * 100), true)
  dv.setUint8(5, Math.round(crr * 10000))
  dv.setUint8(6, Math.round(cw * 100))
  return new Uint8Array(dv.buffer)
}

/**
 * Op 0x04 Set Target Resistance Level (uint8, resolution 0.1). Fallback only: maps the
 * grade onto a 0..25.5 resistance scale (flat = 8).
 */
export function encodeTargetResistance(gradePercent: number): Uint8Array<ArrayBuffer> {
  const level = Math.max(0, Math.min(25.5, 8 + gradePercent * 1.2))
  return new Uint8Array([OP_SET_TARGET_RESISTANCE, Math.round(level * 10)])
}

/** Op 0x05 Set Target Power (sint16 watts): ERG mode, the trainer holds this power whatever the cadence. */
export function encodeTargetPower(watts: number): Uint8Array<ArrayBuffer> {
  const dv = new DataView(new ArrayBuffer(3))
  dv.setUint8(0, OP_SET_TARGET_POWER)
  dv.setInt16(1, Math.round(Math.max(0, Math.min(4000, watts))), true)
  return new Uint8Array(dv.buffer)
}

export interface ControlPointResponse { requestOp: number; result: number }

/** Control Point indication: 0x80, request op code, result code (0x01 = success). */
export function parseControlPointResponse(dv: DataView): ControlPointResponse | null {
  if (dv.byteLength < 3 || dv.getUint8(0) !== OP_RESPONSE) return null
  return { requestOp: dv.getUint8(1), result: dv.getUint8(2) }
}

/**
 * Drives the FTMS Control Point: one command in flight at a time, each awaiting its
 * indication. FTMS requires Request Control (0x00) before any other command.
 */
export class FTMSController {
  private pending: { op: number; resolve: (r: number) => void } | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private useResistanceFallback = false
  /** The trainer refused Set Target Power: ERG isn't available on it. */
  ergUnsupported = false
  private session: Promise<void> | null = null

  constructor(private readonly cp: BluetoothRemoteGATTCharacteristic) {
    cp.addEventListener('characteristicvaluechanged', () => {
      const res = cp.value && parseControlPointResponse(cp.value)
      if (res && this.pending && res.requestOp === this.pending.op) {
        this.pending.resolve(res.result)
        this.pending = null
      }
    })
  }

  /**
   * Takes control and starts the trainer's session. Deliberately not done at pairing:
   * Start/Resume makes the trainer begin a workout, which should only happen once a ride
   * starts. Runs once; later calls reuse the same promise.
   */
  startSession(): Promise<void> {
    this.session ??= (async () => {
      await this.cp.startNotifications() // Control Point uses indications
      const ok = await this.send(new Uint8Array([OP_REQUEST_CONTROL]))
      if (ok !== RESULT_SUCCESS) throw new Error(`FTMS Request Control rejected (result ${ok})`)
      await this.send(new Uint8Array([OP_START_RESUME]))
    })()
    return this.session
  }

  async setGrade(gradePercent: number): Promise<void> {
    await this.startSession()
    if (!this.useResistanceFallback) {
      const result = await this.send(encodeSimulationParams(gradePercent))
      if (result === RESULT_SUCCESS) return
      // 0x02 = op code not supported: drop to resistance mode for the rest of the session.
      this.useResistanceFallback = true
    }
    const result = await this.send(encodeTargetResistance(gradePercent))
    if (result !== RESULT_SUCCESS) throw new Error(`FTMS resistance write rejected (result ${result})`)
  }

  /** ERG: holds `watts`. Resolves false (and stays false) if the trainer refuses the command. */
  async setTargetPower(watts: number): Promise<boolean> {
    if (this.ergUnsupported) return false
    await this.startSession()
    const result = await this.send(encodeTargetPower(watts))
    if (result !== RESULT_SUCCESS) this.ergUnsupported = true
    return !this.ergUnsupported
  }

  private send(bytes: Uint8Array<ArrayBuffer>): Promise<number> {
    const run = () =>
      new Promise<number>((resolve, reject) => {
        const timeout = setTimeout(() => {
          this.pending = null
          reject(new Error(`FTMS op 0x${bytes[0].toString(16)} timed out`))
        }, 3000)
        this.pending = { op: bytes[0], resolve: (r) => { clearTimeout(timeout); resolve(r) } }
        this.cp.writeValueWithResponse(bytes).catch((e) => { clearTimeout(timeout); this.pending = null; reject(e) })
      })
    const p = this.queue.then(run, run)
    this.queue = p.catch(() => undefined)
    return p
  }
}
