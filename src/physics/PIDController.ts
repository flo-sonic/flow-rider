/**
 * Smooths the grade commands sent to the trainer so the motor does not hunt when the
 * target changes every second.
 *
 * The trainer does not report the grade it applied, so `measured` is our own last
 * command. That makes this a command-rate limiter / slew filter rather than a closed
 * loop: `update()` returns the NEXT command, i.e. `measured + correction`. Derivative is
 * taken on the measurement (no kick on setpoint steps) and the integral is clamped so it
 * cannot wind up while the target sits far away (e.g. trainer writes failing).
 */
export class PIDController {
  private integral = 0
  private prevMeasured: number | null = null

  constructor(
    private readonly kp: number,
    private readonly ki: number,
    private readonly kd: number,
    private readonly integralLimit = 1,
  ) {}

  update(setpoint: number, measured: number, dtSeconds: number): number {
    const error = setpoint - measured
    this.integral = Math.max(-this.integralLimit, Math.min(this.integralLimit, this.integral + error * dtSeconds))
    const derivative = this.prevMeasured === null || dtSeconds <= 0 ? 0 : (measured - this.prevMeasured) / dtSeconds
    this.prevMeasured = measured
    return measured + this.kp * error + this.ki * this.integral - this.kd * derivative
  }

  /** Exposed for tests and the debug overlay. */
  get integralTerm(): number {
    return this.integral
  }

  reset(): void {
    this.integral = 0
    this.prevMeasured = null
  }
}

export const createGradePID = () => new PIDController(0.8, 0.1, 0.05)
