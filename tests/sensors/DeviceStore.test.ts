import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DeviceStore } from '../../src/sensors/DeviceStore'

describe('DeviceStore cadence freshness', () => {
  beforeEach(() => DeviceStore.getState().setSourceMode('ble'))

  it('only refreshes cadenceAtMs when a reading carries cadence', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1000)
    DeviceStore.getState().setReading({ cadence: 85 })
    vi.setSystemTime(9000)
    DeviceStore.getState().setReading({ heartRate: 140 }) // HR strap keeps sending
    const s = DeviceStore.getState()
    expect(s.lastDataAtMs).toBe(9000)
    expect(s.cadenceAtMs).toBe(1000)
    vi.useRealTimers()
  })
})
