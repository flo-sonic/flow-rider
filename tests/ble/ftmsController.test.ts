import { describe, expect, it } from 'vitest'
import {
  FTMSController, OP_REQUEST_CONTROL, OP_SET_SIMULATION, OP_SET_TARGET_POWER, OP_SPIN_DOWN, OP_START_RESUME, SPIN_DOWN_STATUS,
  encodeTargetPower, parseSpinDownStatus, parseSpinDownSupported,
} from '../../src/ble/parsers/ftms'

/** Fake Control Point that acknowledges every write with a success indication. */
function fakeControlPoint(resultFor: (op: number) => number = () => 0x01) {
  const written: number[] = []
  let notifying = false
  const listeners: (() => void)[] = []
  const cp = {
    value: undefined as DataView | undefined,
    addEventListener: (_: string, cb: () => void) => listeners.push(cb),
    startNotifications: async () => { notifying = true },
    writeValueWithResponse: async (bytes: Uint8Array) => {
      written.push(bytes[0])
      queueMicrotask(() => {
        cp.value = new DataView(new Uint8Array([0x80, bytes[0], resultFor(bytes[0])]).buffer)
        listeners.forEach((l) => l())
      })
    },
  }
  return { cp: cp as unknown as BluetoothRemoteGATTCharacteristic, written, notifying: () => notifying }
}

describe('FTMSController', () => {
  it('does nothing to the trainer until a ride sends a grade', async () => {
    const f = fakeControlPoint()
    new FTMSController(f.cp)
    await Promise.resolve()
    expect(f.written).toEqual([])
    expect(f.notifying()).toBe(false)
  })

  it('takes control and starts the session once, on the first grade command', async () => {
    const f = fakeControlPoint()
    const c = new FTMSController(f.cp)
    await c.setGrade(2)
    await c.setGrade(3)
    expect(f.written).toEqual([OP_REQUEST_CONTROL, OP_START_RESUME, OP_SET_SIMULATION, OP_SET_SIMULATION])
  })

  it('ERG: sends Set Target Power, then hands back to simulation on the next grade', async () => {
    const f = fakeControlPoint()
    const c = new FTMSController(f.cp)
    expect(await c.setTargetPower(250)).toBe(true)
    await c.setGrade(4)
    expect(f.written).toEqual([OP_REQUEST_CONTROL, OP_START_RESUME, OP_SET_TARGET_POWER, OP_SET_SIMULATION])
  })

  it('skips an ERG target superseded while awaiting control', async () => {
    const f = fakeControlPoint()
    const c = new FTMSController(f.cp)
    let current = true
    const target = c.setTargetPower(250, () => current)
    current = false
    expect(await target).toBe(false)
    expect(f.written).toEqual([OP_REQUEST_CONTROL, OP_START_RESUME])
  })

  it('reacquires control after a transient refusal without disabling ERG', async () => {
    let rejected = false
    const f = fakeControlPoint((op) => {
      if (op !== OP_SET_TARGET_POWER || rejected) return 0x01
      rejected = true
      return 0x05
    })
    const c = new FTMSController(f.cp)
    await expect(c.setTargetPower(250)).rejects.toThrow('result 5')
    expect(await c.setTargetPower(260)).toBe(true)
    expect(f.written).toEqual([
      OP_REQUEST_CONTROL, OP_START_RESUME, OP_SET_TARGET_POWER,
      OP_REQUEST_CONTROL, OP_START_RESUME, OP_SET_TARGET_POWER,
    ])
  })

  it('ERG: remembers a trainer that refuses target power and stops asking', async () => {
    const f = fakeControlPoint((op) => (op === OP_SET_TARGET_POWER ? 0x02 : 0x01)) // 0x02 = not supported
    const c = new FTMSController(f.cp)
    expect(await c.setTargetPower(250)).toBe(false)
    expect(await c.setTargetPower(260)).toBe(false)
    expect(f.written.filter((op) => op === OP_SET_TARGET_POWER)).toHaveLength(1)
    expect(c.ergUnsupported).toBe(true)
  })
})

describe('encodeTargetPower', () => {
  it('is op 0x05 + sint16 watts, little-endian, clamped at 0', () => {
    expect([...encodeTargetPower(250)]).toEqual([0x05, 250, 0])
    expect([...encodeTargetPower(1000)]).toEqual([0x05, 0xe8, 0x03])
    expect([...encodeTargetPower(-5)]).toEqual([0x05, 0, 0])
  })
})

describe('FTMS spin-down', () => {
  it('starts a spin-down and reads the target speed range from the response', async () => {
    const written: number[][] = []
    const listeners: (() => void)[] = []
    const cp = {
      value: undefined as DataView | undefined,
      addEventListener: (_: string, cb: () => void) => listeners.push(cb),
      startNotifications: async () => {},
      writeValueWithResponse: async (bytes: Uint8Array) => {
        written.push([...bytes])
        // Spin Down Control answers with 30.00–35.50 km/h (0.01 km/h units).
        const params = bytes[0] === OP_SPIN_DOWN ? [0xb8, 0x0b, 0xde, 0x0d] : []
        queueMicrotask(() => {
          cp.value = new DataView(new Uint8Array([0x80, bytes[0], 0x01, ...params]).buffer)
          listeners.forEach((l) => l())
        })
      },
    }
    const c = new FTMSController(cp as unknown as BluetoothRemoteGATTCharacteristic)
    expect(await c.startSpinDown()).toEqual({ lowKmh: 30, highKmh: 35.5 })
    expect(written).toEqual([[OP_REQUEST_CONTROL], [OP_START_RESUME], [OP_SPIN_DOWN, 0x01]])
  })

  it('returns null when the trainer refuses a spin-down', async () => {
    const f = fakeControlPoint((op) => (op === OP_SPIN_DOWN ? 0x02 : 0x01))
    expect(await new FTMSController(f.cp).startSpinDown()).toBeNull()
  })

  it('parses spin-down status and the feature flag', () => {
    expect(parseSpinDownStatus(new DataView(new Uint8Array([0x14, 0x04]).buffer))).toBe(SPIN_DOWN_STATUS.stopPedaling)
    expect(parseSpinDownStatus(new DataView(new Uint8Array([0x04]).buffer))).toBeNull() // another status
    const features = (target: number) => {
      const dv = new DataView(new ArrayBuffer(8))
      dv.setUint32(4, target, true)
      return dv
    }
    expect(parseSpinDownSupported(features(1 << 15))).toBe(true)
    expect(parseSpinDownSupported(features(1 << 13))).toBe(false)
  })
})
