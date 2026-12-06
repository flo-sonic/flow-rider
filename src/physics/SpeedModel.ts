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
  headwindMs = 0, // air speed along the direction of travel: > 0 headwind, < 0 tailwind
): number {
  const m = config.riderMassKg + config.bikeMassKg
  const theta = Math.atan(gradientPercent / 100)
  const K = m * G * (Math.sin(theta) + config.Crr * Math.cos(theta))
  const a = 0.5 * RHO * config.CdA
  const P = powerWatts
  if (headwindMs !== 0) return speedInWind(Math.max(0, P), K, a, headwindMs)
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

/**
 * Steady-state speed with wind w along the direction of travel (w > 0 headwind):
 *   P = v (K + a (v + w)|v + w|)
 *
 * h(v) = K + a (v + w)|v + w| is increasing and is zero at v* = -w ± sqrt(|K| / a). For
 * v >= max(0, v*), h >= 0, so f(v) = v h(v) - P is increasing there and starts at -P <= 0:
 * the root is unique on that interval and bisection finds it. Braking is treated as 0 W.
 */
function speedInWind(P: number, K: number, a: number, w: number): number {
  const f = (v: number) => v * (K + a * (v + w) * Math.abs(v + w)) - P
  let lo = Math.max(0, -w + Math.sign(-K) * Math.sqrt(Math.abs(K) / a))
  if (lo >= MAX_SPEED) return MAX_SPEED
  let hi = MAX_SPEED
  if (f(hi) <= 0) return MAX_SPEED
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2
    if (f(mid) < 0) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

/** Air density used by the speed model, for code that adds aerodynamic forces of its own. */
export const AIR_DENSITY = RHO

// m/s: caps the pedal force P / v when starting from a standstill. Below it the force is too small
// to hold a slow climb: with 1 m/s, 120 W on 16 % (equilibrium ~3.3 km/h) stalled to 0. 0.2 m/s
// keeps any pace above 0.7 km/h; Euler stays stable as long as it exceeds MAX_STEP_S * F / (2 m)
// (~0.07 m/s at 30 %).
const MIN_DRIVE_SPEED = 0.2
const MAX_STEP_S = 0.05 // Euler sub-step, small enough to stay stable for P / v near standstill

/**
 * Speed after dtS seconds with momentum, from m dv/dt = P / v - Fg - Fr - Fair. Unlike
 * computeSpeed (the equilibrium), the rider keeps rolling when they stop pedalling and slows
 * down as drag and rolling resistance take over. Converges to computeSpeed at constant power.
 * Braking (P < 0) is treated as 0 W; the bike never rolls backwards.
 */
export function stepSpeed(
  speedMs: number,
  powerWatts: number,
  gradientPercent: number,
  config: PhysicsConfig,
  dtS: number,
  headwindMs = 0,
): number {
  const m = config.riderMassKg + config.bikeMassKg
  const theta = Math.atan(gradientPercent / 100)
  const gravity = m * G * Math.sin(theta)
  const rolling = m * G * config.Crr * Math.cos(theta)
  const a = 0.5 * RHO * config.CdA
  const P = Math.max(0, powerWatts)
  let v = Math.max(0, speedMs)
  const steps = Math.max(1, Math.ceil(dtS / MAX_STEP_S))
  const h = dtS / steps
  for (let i = 0; i < steps; i++) {
    const air = a * (v + headwindMs) * Math.abs(v + headwindMs)
    const drive = P / Math.max(v, MIN_DRIVE_SPEED)
    let force = drive - gravity - air
    // Rolling resistance only opposes motion: it cannot push a stationary bike backwards.
    force -= v > 0 ? rolling : Math.min(rolling, Math.max(0, force))
    v = Math.max(0, Math.min(MAX_SPEED, v + (force / m) * h))
  }
  return v
}
