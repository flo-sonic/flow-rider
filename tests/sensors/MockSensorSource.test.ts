import { afterEach, describe, expect, it, vi } from 'vitest'
import { DeviceStore, resolveReading } from '../../src/sensors/DeviceStore'
import { MockSensorSource, scriptedPower } from '../../src/sensors/MockSensorSource'
import { setActiveSource } from '../../src/sensors/activeSource'

afterEach(() => {
  vi.useRealTimers()
})

describe('MockSensorSource', () => {
  it('scripted profile is deterministic with warm-up, intervals and recovery', () => {
    expect(scriptedPower(42)).toBe(scriptedPower(42))
    expect(scriptedPower(60)).toBeLessThan(200) // warm-up
    expect(scriptedPower(330)).toBeGreaterThan(260) // first hard interval
    expect(scriptedPower(450)).toBeLessThan(170) // first recovery
  })

  it('emits readings on a timer', async () => {
    vi.useFakeTimers()
    const src = new MockSensorSource('scripted')
    const seen: number[] = []
    src.onReading((r) => seen.push(r.power!))
    await src.start()
    vi.advanceTimersByTime(1000)
    src.stop()
    expect(seen.length).toBe(5) // immediate + 4 x 250 ms
    vi.advanceTimersByTime(1000)
    expect(seen.length).toBe(5)
  })

  it('pushes readings into DeviceStore when active', async () => {
    vi.useFakeTimers()
    const src = new MockSensorSource('interactive')
    await setActiveSource(src)
    src.adjustPower(100)
    vi.advanceTimersByTime(250)
    const s = DeviceStore.getState()
    expect(s.sourceMode).toBe('mock')
    expect(resolveReading('power')?.value).toBe(250)
    expect(resolveReading('cadence')?.value).toBeGreaterThan(0)
    expect(resolveReading('heartRate')?.value).toBeGreaterThan(60)
    src.stop()
  })

  it('setGrade only records the commanded grade', async () => {
    const src = new MockSensorSource()
    await src.setGrade(6.5)
    expect(src.lastCommandedGrade).toBe(6.5)
  })
})
