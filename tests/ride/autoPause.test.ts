import { describe, expect, it } from 'vitest'
import { AUTO_PAUSE_AFTER_MS, initialMotion, nextMotion, type Motion } from '../../src/ride/autoPause'
import { DEFAULT_PHYSICS } from '../../src/physics/SpeedModel'
import { buildRoute } from '../../src/route/RouteBuilder'
import { estimateRideTimeS, typicalPowerW } from '../../src/route/estimate'

const step = (m: Motion, power: number, speedMs: number, dtMs = 250, cadence = 0) => nextMotion(m, { power, cadence, speedMs, dtMs })
const run = (m: Motion, ms: number, power: number, speedMs: number) => {
  for (let t = 0; t < ms; t += 250) m = step(m, power, speedMs)
  return m
}

describe('auto start and auto pause', () => {
  it('waits for the first pedal stroke', () => {
    expect(run(initialMotion(), 10_000, 0, 0).state).toBe('waiting')
    expect(step(initialMotion(), 0, 0, 250, 60).state).toBe('riding')
    expect(step(initialMotion(), 120, 0).state).toBe('riding')
  })

  it('pauses after a few seconds standing still and resumes on pedalling', () => {
    const riding: Motion = { state: 'riding', stoppedMs: 0 }
    expect(run(riding, AUTO_PAUSE_AFTER_MS - 250, 0, 0).state).toBe('riding')
    const paused = run(riding, AUTO_PAUSE_AFTER_MS, 0, 0)
    expect(paused.state).toBe('autopaused')
    expect(step(paused, 150, 0).state).toBe('riding')
  })

  it('keeps riding while coasting downhill or after a short stop', () => {
    const riding: Motion = { state: 'riding', stoppedMs: 0 }
    expect(run(riding, 60_000, 0, 12).state).toBe('riding')
    const brief = step(run(riding, 2000, 0, 0), 200, 5)
    expect(run(brief, 2000, 0, 0).state).toBe('riding') // the stop timer restarted
  })
})

describe('route time estimate', () => {
  const route = (grade: number) =>
    buildRoute(Array.from({ length: 101 }, (_, i) => ({ lat: 45 + i * 0.0009, lon: 6, elevationM: 1000 + i * 100 * (grade / 100) })))

  it('is slower uphill and faster with more power', () => {
    const flat = estimateRideTimeS(route(0), 200, DEFAULT_PHYSICS)
    const climb = estimateRideTimeS(route(8), 200, DEFAULT_PHYSICS)
    expect(climb).toBeGreaterThan(2 * flat)
    expect(estimateRideTimeS(route(8), 300, DEFAULT_PHYSICS)).toBeLessThan(climb)
    // 10 km flat at 200 W is roughly 33-37 km/h
    expect(flat).toBeGreaterThan(950)
    expect(flat).toBeLessThan(1100)
  })

  it('suggests 2.5 W/kg', () => {
    expect(typicalPowerW(75)).toBe(190)
  })
})
