import type { Reading, SensorSource } from './SensorSource'

export type MockBehaviour = 'scripted' | 'interactive'

const EMIT_INTERVAL_MS = 250

/**
 * Scripted 20-minute interval ride, repeating. Deterministic (no randomness) so demos
 * are reproducible: 5 min warm-up, 4 x (2 min hard / 1 min easy), 3 min cool-down.
 */
export function scriptedPower(elapsedS: number): number {
  const t = elapsedS % 1200
  let base: number
  if (t < 300) base = 140 + (t / 300) * 40 // warm-up ramp 140 -> 180
  else if (t < 1020) base = (t - 300) % 180 < 120 ? 280 : 150
  else base = 130
  return Math.round(base + 6 * Math.sin(elapsedS * 1.3) + 3 * Math.sin(elapsedS * 0.37))
}

function cadenceFor(power: number, t: number): number {
  if (power <= 0) return 0
  return Math.round(Math.min(100, 78 + power / 20 + 2 * Math.sin(t * 0.9)))
}

/** HR target for a given power; the emitted HR lags behind it like a real heart. */
function hrTarget(power: number): number {
  return Math.min(195, 62 + power * 0.42) // a real heart tops out
}

/**
 * Demo input with no hardware. `scripted` replays the interval profile; `interactive`
 * lets the rider set target power with the arrow keys (shift = 50 W steps).
 */
export class MockSensorSource implements SensorSource {
  readonly mode = 'mock' as const
  lastCommandedGrade = 0
  lastCommandedPower: number | null = null
  targetPower = 150
  private listeners: ((r: Partial<Reading>) => void)[] = []
  private timer: ReturnType<typeof setInterval> | null = null
  private elapsedS = 0
  private heartRate = 70

  /** `follow`: in scripted mode, ride to this target (e.g. a training's) instead of the built-in script. */
  constructor(readonly behaviour: MockBehaviour = 'scripted', private readonly follow?: () => number | null) {}

  async start(): Promise<void> {
    if (this.timer) return
    this.timer = setInterval(() => this.emit(), EMIT_INTERVAL_MS)
    if (this.behaviour === 'interactive' && typeof window !== 'undefined') {
      window.addEventListener('keydown', this.onKey)
    }
    this.emit()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    if (typeof window !== 'undefined') window.removeEventListener('keydown', this.onKey)
  }

  onReading(cb: (r: Partial<Reading>) => void): void {
    this.listeners.push(cb)
  }

  async setGrade(gradientPercent: number): Promise<void> {
    this.lastCommandedGrade = gradientPercent // recorded for the debug overlay only
    this.lastCommandedPower = null
  }

  async setTargetPower(watts: number): Promise<boolean> {
    this.lastCommandedPower = watts // the demo's power comes from its script, not the trainer
    return true
  }

  pairedDevices(): Record<string, string> {
    return { trainer: this.behaviour === 'scripted' ? 'Demo (scripted)' : 'Demo (interactive)' }
  }

  adjustPower(deltaW: number): void {
    this.targetPower = Math.max(0, Math.min(1500, this.targetPower + deltaW))
  }

  private onKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 50 : 10
    if (e.key === 'ArrowUp') this.adjustPower(step)
    else if (e.key === 'ArrowDown') this.adjustPower(-step)
    else return
    e.preventDefault()
  }

  private scripted(): number {
    const target = this.follow?.()
    if (target == null) return scriptedPower(this.elapsedS)
    return Math.max(0, Math.round(target + 5 * Math.sin(this.elapsedS * 1.3) + 3 * Math.sin(this.elapsedS * 0.37)))
  }

  private emit() {
    const dt = EMIT_INTERVAL_MS / 1000
    const power = this.behaviour === 'interactive' ? this.targetPower : this.scripted()
    // First-order lag towards the target HR (time constant ~30 s).
    this.heartRate += (hrTarget(power) - this.heartRate) * (dt / 30)
    const reading: Reading = {
      power,
      cadence: cadenceFor(power, this.elapsedS),
      heartRate: Math.round(this.heartRate),
    }
    this.elapsedS += dt
    for (const cb of this.listeners) cb(reading)
  }
}
