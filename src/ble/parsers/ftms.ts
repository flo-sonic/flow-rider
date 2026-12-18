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
export const OP_SPIN_DOWN = 0x13
export const OP_RESPONSE = 0x80
export const SPIN_DOWN_START = 0x01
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

export interface ControlPointResponse { requestOp: number; result: number; params: Uint8Array }

/** Control Point indication: 0x80, request op code, result code (0x01 = success), then op-specific parameters. */
export function parseControlPointResponse(dv: DataView): ControlPointResponse | null {
  if (dv.byteLength < 3 || dv.getUint8(0) !== OP_RESPONSE) return null
  return {
    requestOp: dv.getUint8(1),
    result: dv.getUint8(2),
    params: new Uint8Array(dv.buffer.slice(dv.byteOffset + 3, dv.byteOffset + dv.byteLength)),
  }
}

/** Spin Down Control's response parameters: target speed range (uint16, 0.01 km/h each). */
export function parseSpinDownTarget(params: Uint8Array): { lowKmh: number; highKmh: number } | null {
  if (params.byteLength < 4) return null
  const dv = new DataView(params.buffer, params.byteOffset, params.byteLength)
  return { lowKmh: dv.getUint16(0, true) / 100, highKmh: dv.getUint16(2, true) / 100 }
}

// Fitness Machine Status (0x2ADA) notifications, op code 0x14 = Spin Down Status.
export const FTMS_STATUS_SPIN_DOWN = 0x14
export const SPIN_DOWN_STATUS = { requested: 0x01, success: 0x02, error: 0x03, stopPedaling: 0x04 } as const

/** Spin Down Status from a Fitness Machine Status notification, or null for any other status. */
export function parseSpinDownStatus(dv: DataView): number | null {
  return dv.byteLength >= 2 && dv.getUint8(0) === FTMS_STATUS_SPIN_DOWN ? dv.getUint8(1) : null
}

/** Fitness Machine Feature (0x2ACC): uint32 machine features, uint32 target-setting features; bit 15 = spin down. */
export function parseSpinDownSupported(dv: DataView): boolean | null {
  return dv.byteLength >= 8 ? (dv.getUint32(4, true) & (1 << 15)) !== 0 : null
}

/**
 * Drives the FTMS Control Point: one command in flight at a time, each awaiting its
 * indication. FTMS requires Request Control (0x00) before any other command.
 */
export class FTMSController {
  private pending: { op: number; resolve: (r: ControlPointResponse) => void } | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private useResistanceFallback = false
  /** The trainer refused Set Target Power: ERG isn't available on it. */
  ergUnsupported = false
  private session: Promise<void> | null = null

  constructor(private readonly cp: BluetoothRemoteGATTCharacteristic) {
    cp.addEventListener('characteristicvaluechanged', () => {
      const res = cp.value && parseControlPointResponse(cp.value)
      if (res && this.pending && res.requestOp === this.pending.op) {
        this.pending.resolve(res)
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
    })().catch((error) => {
      this.session = null
      throw error
    })
    return this.session
  }

  async setGrade(gradePercent: number, current = () => true): Promise<void> {
    await this.startSession()
    if (!current()) return
    if (!this.useResistanceFallback) {
      const result = await this.send(encodeSimulationParams(gradePercent))
      if (result === RESULT_SUCCESS) return
      // 0x02 = op code not supported: drop to resistance mode for the rest of the session.
      if (result !== 0x02) throw this.controlError('simulation', result)
      this.useResistanceFallback = true
    }
    if (!current()) return
    const result = await this.send(encodeTargetResistance(gradePercent))
    if (result !== RESULT_SUCCESS) throw this.controlError('resistance', result)
  }

  /** ERG: holds `watts`. Resolves false (and stays false) if the trainer refuses the command. */
  async setTargetPower(watts: number, current = () => true): Promise<boolean> {
    if (this.ergUnsupported) return false
    await this.startSession()
    if (!current()) return false
    const result = await this.send(encodeTargetPower(watts))
    if (result === 0x02) this.ergUnsupported = true
    else if (result !== RESULT_SUCCESS) throw this.controlError('target power', result)
    return !this.ergUnsupported
  }

  /**
   * Spin-down calibration: takes control and asks the trainer to start one. Resolves with the
   * speed range to reach, or null when the trainer refuses. Progress then arrives as Fitness
   * Machine Status notifications (parseSpinDownStatus).
   */
  async startSpinDown(): Promise<{ lowKmh: number; highKmh: number } | null> {
    await this.startSession()
    const res = await this.request(new Uint8Array([OP_SPIN_DOWN, SPIN_DOWN_START]))
    if (res.result !== RESULT_SUCCESS) return null
    return parseSpinDownTarget(res.params) ?? { lowKmh: 0, highKmh: 0 }
  }

  private controlError(command: string, result: number): Error {
    if (result === 0x05) this.session = null // Control Not Permitted: reacquire on the next command.
    return new Error(`FTMS ${command} rejected (result ${result})`)
  }

  private async send(bytes: Uint8Array<ArrayBuffer>): Promise<number> {
    return (await this.request(bytes)).result
  }

  private request(bytes: Uint8Array<ArrayBuffer>): Promise<ControlPointResponse> {
    const run = () =>
      new Promise<ControlPointResponse>((resolve, reject) => {
        const timeout = setTimeout(() => {
          this.pending = null
          reject(new Error(`FTMS op 0x${bytes[0].toString(16)} timed out`))
        }, 3000)
        const pending = { op: bytes[0], resolve: (r: ControlPointResponse) => { clearTimeout(timeout); resolve(r) } }
        this.pending = pending
        this.cp.writeValueWithResponse(bytes).catch((e) => {
          if (this.pending !== pending) return
          clearTimeout(timeout)
          this.pending = null
          reject(e)
        })
      })
    const p = this.queue.then(run, run)
    this.queue = p.catch(() => undefined)
    return p
  }
}
