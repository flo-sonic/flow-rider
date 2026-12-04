import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BLESensorSource } from '../../src/sensors/BLESensorSource'
import { DeviceStore } from '../../src/sensors/DeviceStore'

/** Heart-rate strap whose gatt.connect() fails while `asleep`. */
function fakeStrap() {
  const listeners: (() => void)[] = []
  let asleep = false
  let connects = 0
  const characteristic = { addEventListener: () => {}, startNotifications: async () => {} }
  const server = { getPrimaryService: async () => ({ getCharacteristic: async () => characteristic }) }
  const device = {
    name: 'HRM',
    addEventListener: (_: string, cb: () => void) => listeners.push(cb),
    gatt: {
      connected: true,
      connect: async () => {
        connects++
        if (asleep) throw new Error('Connection failed')
        return server
      },
      disconnect: () => {},
    },
  }
  return {
    device: device as unknown as BluetoothDevice,
    sleep: () => { asleep = true; listeners.forEach((l) => l()) },
    wake: () => { asleep = false },
    connects: () => connects,
  }
}

describe('BLESensorSource reconnect', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('keeps retrying a sleeping sensor until it wakes, however long that takes', async () => {
    const strap = fakeStrap()
    vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => strap.device } })
    const source = new BLESensorSource()
    await source.scanAndPair('heartrate')
    expect(DeviceStore.getState().devices.heartrate.status).toBe('connected')

    strap.sleep()
    await vi.advanceTimersByTimeAsync(5 * 60_000) // well past the old 30 s give-up
    expect(DeviceStore.getState().devices.heartrate.status).toBe('reconnecting')
    const attempts = strap.connects()

    strap.wake()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(strap.connects()).toBeGreaterThan(attempts)
    expect(DeviceStore.getState().devices.heartrate.status).toBe('connected')
  })

  it('stops retrying once the device is forgotten', async () => {
    const strap = fakeStrap()
    vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => strap.device } })
    const source = new BLESensorSource()
    await source.scanAndPair('heartrate')
    strap.sleep()
    await vi.advanceTimersByTimeAsync(5_000)
    source.forget('heartrate')
    const attempts = strap.connects()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(strap.connects()).toBe(attempts)
    expect(DeviceStore.getState().devices.heartrate.status).toBe('disconnected')
  })
})
