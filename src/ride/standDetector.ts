// Guesses when the rider gets out of the saddle from power and cadence, so the avatar can stand
// with them. Standing shows as a sudden change against the seated rhythm of the last ~20 s:
// either a surge in power (an attack, a sprint), or the cadence dropping while the power holds
// (shifting up and rocking the bike on a climb). Easing off (both dropping) is not standing.

const BASELINE_TAU_S = 20 // seated rhythm
const FAST_TAU_S = 1.2 // smooths out power-meter noise; still reacts within a second or two
const SURGE_RATIO = 1.25 // power this much above the seated rhythm...
const SURGE_MIN_W = 40 // ...and by at least this much
const CADENCE_DROP_RPM = 8 // cadence this far below the seated rhythm...
const HOLD_RATIO = 0.95 // ...while the power holds at least this share of it
const SIT_POWER_RATIO = 1.1 // back to the seated rhythm: sit down again
const SIT_CADENCE_RPM = 4
const MIN_STAND_S = 3
const MAX_STAND_S = 45 // a long effort becomes the new rhythm
const COOLDOWN_S = 5
const WARMUP_S = 10 // the baseline needs a little history first
const MIN_POWER_W = 50
const MIN_CADENCE_RPM = 30

export class StandDetector {
  standing = false
  private basePower = 0
  private baseCadence = 0
  private power = 0
  private cadence = 0
  private ridingS = 0
  private phaseS = 0 // time standing, or since sitting down

  /** Feeds one engine tick; returns whether the rider is (probably) standing. */
  update(dtS: number, powerW: number, cadenceRpm: number): boolean {
    if (dtS <= 0) return this.standing
    const pedalling = powerW >= MIN_POWER_W && cadenceRpm >= MIN_CADENCE_RPM
    if (!pedalling) {
      // Coasting or stopped: seated, and the rhythm starts over.
      this.standing = false
      this.ridingS = 0
      return false
    }
    const fast = 1 - Math.exp(-dtS / FAST_TAU_S)
    if (this.ridingS === 0) {
      this.power = this.basePower = powerW
      this.cadence = this.baseCadence = cadenceRpm
    }
    this.ridingS += dtS
    this.phaseS += dtS
    this.power += (powerW - this.power) * fast
    this.cadence += (cadenceRpm - this.cadence) * fast

    if (this.standing) {
      const settled = this.power <= this.basePower * SIT_POWER_RATIO && this.cadence >= this.baseCadence - SIT_CADENCE_RPM
      if ((settled && this.phaseS >= MIN_STAND_S) || this.phaseS >= MAX_STAND_S) {
        this.standing = false
        this.phaseS = 0
        if (!settled) {
          // Still going hard after a long stand: that is the rhythm now.
          this.basePower = this.power
          this.baseCadence = this.cadence
        }
      }
      return this.standing // the seated baseline is frozen while standing
    }

    const surge = this.power > this.basePower * SURGE_RATIO && this.power > this.basePower + SURGE_MIN_W
    const grind = this.cadence < this.baseCadence - CADENCE_DROP_RPM && this.power >= this.basePower * HOLD_RATIO
    if (this.ridingS >= WARMUP_S && this.phaseS >= COOLDOWN_S && (surge || grind)) {
      this.standing = true
      this.phaseS = 0
      return true
    }
    const base = 1 - Math.exp(-dtS / BASELINE_TAU_S)
    this.basePower += (this.power - this.basePower) * base
    this.baseCadence += (this.cadence - this.baseCadence) * base
    return false
  }

  reset() {
    this.standing = false
    this.ridingS = 0
    this.phaseS = 0
  }
}
