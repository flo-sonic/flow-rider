import { describe, expect, it } from 'vitest'
import { computeGradient } from '../../src/physics/GradientModel'
import { PIDController, createGradePID } from '../../src/physics/PIDController'
import { DEFAULT_PHYSICS, computeSpeed } from '../../src/physics/SpeedModel'

/**
 * Independent reference: bisection on the same published steady-state power equation
 * (e.g. Martin et al. 1998, as used by bikecalculator.com / analyticcycling.com),
 * without drivetrain losses.
 */
function referenceSpeed(P: number, grade: number, m = 83, CdA = 0.32, Crr = 0.004) {
  const th = Math.atan(grade / 100)
  const power = (v: number) => (m * 9.81 * (Math.sin(th) + Crr * Math.cos(th)) + 0.5 * 1.225 * CdA * v * v) * v
  let lo = 0
  let hi = 30
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2
    if (power(mid) < P) lo = mid
    else hi = mid
  }
  return lo
}

describe('SpeedModel', () => {
  // NB: the plan's draft ranges (8.5-9.0 m/s flat, 3.5-4.0 m/s at 8 %) do not match its own
  // parameters. With m = 83 kg, CdA 0.32, Crr 0.004 the equation gives 9.52 and 2.87 m/s
  // (2.87 m/s at 8 % is a VAM of ~820 m/h for 2.4 W/kg, which is realistic; 3.75 m/s
  // would be ~1080 m/h).
  it('200 W on the flat -> ~9.5 m/s (34 km/h)', () => {
    expect(computeSpeed(200, 0, DEFAULT_PHYSICS)).toBeCloseTo(9.52, 1)
  })

  it('200 W at 8 % -> ~2.9 m/s', () => {
    expect(computeSpeed(200, 8, DEFAULT_PHYSICS)).toBeCloseTo(2.87, 1)
  })

  it('0 W on the flat -> 0', () => {
    expect(computeSpeed(0, 0, DEFAULT_PHYSICS)).toBe(0)
  })

  it('0 W at -8 % -> positive coasting speed', () => {
    const v = computeSpeed(0, -8, DEFAULT_PHYSICS)
    expect(v).toBeGreaterThan(15)
    expect(v).toBeCloseTo(referenceSpeed(0, -8), 3)
  })

  it('heavy braking on a gentle descent stops the rider', () => {
    expect(computeSpeed(-2000, -1, DEFAULT_PHYSICS)).toBe(0)
  })

  it('clamps to 25 m/s', () => {
    expect(computeSpeed(2000, -15, DEFAULT_PHYSICS)).toBe(25)
  })

  it.each([
    [100, 0], [250, 0], [400, 2], [300, 6], [200, 12], [150, -3], [50, -6],
  ])('matches the reference within 5 %% at %i W / %i %%', (P, grade) => {
    const ref = referenceSpeed(P, grade)
    expect(Math.abs(computeSpeed(P, grade, DEFAULT_PHYSICS) - ref) / ref).toBeLessThan(0.05)
  })

  it('converges from any previous speed (warm start)', () => {
    for (const prev of [0.5, 3, 9.52, 15, 24]) {
      expect(computeSpeed(200, 0, DEFAULT_PHYSICS, prev)).toBeCloseTo(9.52, 2)
      expect(computeSpeed(0, -8, DEFAULT_PHYSICS, prev)).toBeCloseTo(referenceSpeed(0, -8), 3)
    }
  })
})

describe('GradientModel', () => {
  it('computes percent and clamps', () => {
    expect(computeGradient(10, 100)).toBe(10)
    expect(computeGradient(-5, 100)).toBe(-5)
    expect(computeGradient(50, 100)).toBe(30)
    expect(computeGradient(-50, 100)).toBe(-30)
  })
  it('returns 0 for zero or negative distance', () => {
    expect(computeGradient(5, 0)).toBe(0)
    expect(computeGradient(5, -1)).toBe(0)
  })
})

describe('PIDController (grade slew filter)', () => {
  it('step 0 -> 5 % converges within 5 ticks', () => {
    const pid = createGradePID()
    let cmd = 0
    for (let i = 0; i < 5; i++) cmd = pid.update(5, cmd, 1)
    expect(Math.abs(cmd - 5)).toBeLessThan(0.25)
  })

  it('does not overshoot wildly on a step', () => {
    const pid = createGradePID()
    let cmd = 0
    let max = 0
    for (let i = 0; i < 30; i++) {
      cmd = pid.update(5, cmd, 1)
      max = Math.max(max, cmd)
    }
    expect(max).toBeLessThan(5.5)
    expect(cmd).toBeCloseTo(5, 1)
  })

  it('has no integral windup at the clamp limit', () => {
    const pid = new PIDController(0.8, 0.1, 0.05, 1)
    // Trainer writes failing: the measured value never moves.
    for (let i = 0; i < 200; i++) pid.update(20, 0, 1)
    expect(pid.integralTerm).toBe(1)
    // Once commands go through again, it settles promptly instead of unwinding for minutes.
    let cmd = 0
    for (let i = 0; i < 8; i++) cmd = pid.update(0, cmd, 1)
    expect(Math.abs(cmd)).toBeLessThan(0.3)
  })

  it('reset clears state', () => {
    const pid = createGradePID()
    pid.update(10, 0, 1)
    pid.reset()
    expect(pid.integralTerm).toBe(0)
  })
})
