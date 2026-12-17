// ERG stall guard. In ERG the trainer holds the target power whatever the cadence, so a rider
// who slows down gets more resistance, slows further and grinds to a halt (the "spiral of
// death"), and restarting means pushing against the full target. When the rider stalls or
// stops, the guard releases ERG (the trainer rides a flat road instead) until they are
// spinning again.

/** Below this cadence the rider is stalling. */
export const STALL_RPM = 40
/** At or above this cadence for RESUME_S, ERG takes over again. */
export const RESUME_RPM = 60
/** Without a cadence reading: stalling below this share of the target, resumed at RESUME_POWER. */
export const STALL_POWER = 0.3
export const RESUME_POWER = 0.5
export const STALL_S = 2
export const RESUME_S = 3

export interface ErgGuardInput {
  targetW: number
  power: number
  cadence: number | null // null: no fresh cadence reading, judge by power instead
}

export class ErgGuard {
  released = false
  private stallS = 0
  private resumeS = 0

  /** Advances by `dtS` seconds; returns whether ERG is released. */
  update(dtS: number, { targetW, power, cadence }: ErgGuardInput): boolean {
    const stalling = cadence !== null ? cadence < STALL_RPM : power < STALL_POWER * targetW
    const spinning = cadence !== null ? cadence >= RESUME_RPM : power >= RESUME_POWER * targetW
    if (!this.released) {
      this.stallS = stalling ? this.stallS + dtS : 0
      if (this.stallS >= STALL_S) {
        this.released = true
        this.resumeS = 0
      }
    } else {
      this.resumeS = spinning ? this.resumeS + dtS : 0
      if (this.resumeS >= RESUME_S) {
        this.released = false
        this.stallS = 0
      }
    }
    return this.released
  }

  reset(): void {
    this.released = false
    this.stallS = 0
    this.resumeS = 0
  }
}
