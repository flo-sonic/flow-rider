import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DeviceStore, resolveReading } from '../../src/sensors/DeviceStore'

describe('DeviceStore sensor freshness', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1000)
    DeviceStore.getState().setSourceMode('ble')
  })
  afterEach(() => vi.useRealTimers())

  it('expires power and cadence independently while heart rate continues', () => {
    DeviceStore.getState().setReading({ power: 240, cadence: 85, heartRate: 140 })
    vi.setSystemTime(9000)
    DeviceStore.getState().setReading({ heartRate: 142 }, 'heartrate')
    expect(resolveReading('power')).toBeUndefined()
    expect(resolveReading('cadence')).toBeUndefined()
    expect(resolveReading('heartRate')).toEqual({ value: 142, atMs: 9000, source: 'heartrate' })
  })

  it('uses a fresh trainer when the external meter goes quiet and switches back on fresh data', () => {
    const { setReading, setDevice } = DeviceStore.getState()
    setDevice('power', 'connected')
    setReading({ power: 240 }, 'power')
    vi.setSystemTime(6000)
    setReading({ power: 195 }, 'trainer')
    expect(resolveReading('power')?.value).toBe(240)
    vi.setSystemTime(6001)
    expect(resolveReading('power')?.value).toBe(195)
    setReading({ power: 0 }, 'power')
    expect(resolveReading('power')?.value).toBe(0)
    setDevice('power', 'reconnecting')
    expect(resolveReading('power')?.value).toBe(195)
    setDevice('power', 'connected')
    expect(resolveReading('power')?.value).toBe(195)
  })

  it('expires a quiet strap even when the trainer is sending power', () => {
    DeviceStore.getState().setReading({ heartRate: 142 }, 'heartrate')
    vi.setSystemTime(9000)
    DeviceStore.getState().setReading({ power: 240 }, 'trainer')
    expect(resolveReading('heartRate')).toBeUndefined()
    expect(resolveReading('power')?.value).toBe(240)
  })
})
