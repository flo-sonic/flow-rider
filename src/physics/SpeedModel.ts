export interface PhysicsConfig { riderMassKg: number; bikeMassKg: number; CdA: number; Crr: number }

export const DEFAULT_PHYSICS: PhysicsConfig = { riderMassKg: 75, bikeMassKg: 8, CdA: 0.32, Crr: 0.004 }

const G = 9.81
const RHO = 1.225
const MAX_SPEED = 25 // m/s

/**
 * Steady-state speed for a given power and gradient:
 *   P = (Fg + Fr) v + 0.5 rho CdA v^3,  Fg = m g sin(theta),  Fr = m g Crr cos(theta)
 *
 * f(v) = a v^3 + K v - P is convex for v > 0 with a single positive root whenever one
 * exists (including 0 W on a descent, where K < 0). Newton-Raphson started at or to the
 * right of the root converges monotonically, so we start from the previous speed when
 * that is past the root (the usual case: 2-4 iterations) and otherwise from an upper bound.
 */
export function computeSpeed(
  powerWatts: number,
  gradientPercent: number,
  config: PhysicsConfig,
  previousSpeed = 0,
): number {
  const m = config.riderMassKg + config.bikeMassKg
  const theta = Math.atan(gradientPercent / 100)
  const K = m * G * (Math.sin(theta) + config.Crr * Math.cos(theta))
  const a = 0.5 * RHO * config.CdA
  const P = powerWatts
  const f = (v: number) => a * v * v * v + K * v - P

  // No forward motion: pedalling backwards / braking on the flat or uphill.
  if (P <= 0 && K >= 0) return 0

  // f has its minimum at vMin (0 unless descending). Right of vMin it is convex and
  // increasing, so Newton from any point there with f >= 0 converges to the largest root.
  const vMin = Math.sqrt(Math.max(0, -K) / (3 * a))
  if (f(vMin) > 0) return 0 // braking harder than gravity pulls: no positive equilibrium

  // Upper bound: with x = cbrt(|P|/a), y = sqrt(|K|/a), v = x + y + 1 gives
  // v^3 >= v(x^2 + y^2) >= x^3 + v y^2, hence f(v) >= 0.
  const upper = Math.cbrt(Math.abs(P) / a) + Math.sqrt(Math.abs(K) / a) + 1
  let v = previousSpeed > vMin && f(previousSpeed) >= 0 ? previousSpeed : upper

  for (let i = 0; i < 20; i++) {
    const step = f(v) / (3 * a * v * v + K)
    v -= step
    if (Math.abs(step) < 1e-6) break
  }
  return Math.max(0, Math.min(MAX_SPEED, v))
}
