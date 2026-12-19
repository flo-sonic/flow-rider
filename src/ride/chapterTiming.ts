import type { Checkpoint } from '../route/chapters'

export interface CheckpointSplit extends Checkpoint {
  elapsedS: number
  avgPowerW: number | null
  powerCoverage: number
}

export interface ChapterAttempt {
  revision: string
  conditions: string
  splits: CheckpointSplit[]
}

/** One attempt, starting at the route's start and ending on the first finish. */
export class ChapterTiming {
  private splits: CheckpointSplit[] = []
  private elapsedS = 0
  private workJ = 0
  private poweredS = 0
  private previousM = 0
  private previousS = 0
  private conditions: string | undefined
  private varied = false
  private index = 1

  constructor(private readonly points: Checkpoint[], private readonly revision: string) {}

  update(distanceM: number, timeS: number, powerW: number | undefined, conditions: string): ChapterAttempt | null {
    if (this.index >= this.points.length) return null
    this.conditions ??= conditions
    const changed = !this.varied && conditions !== this.conditions
    this.varied ||= changed
    const dt = timeS - this.previousS
    const distance = distanceM - this.previousM
    let usedS = 0
    const accumulate = (portionS: number) => {
      if (powerW === undefined) return
      this.workJ += powerW * portionS
      this.poweredS += portionS
    }
    const before = this.index
    while (distance > 0 && this.points[this.index]?.distanceM <= distanceM) {
      const checkpoint = this.points[this.index++]
      const crossS = dt * (checkpoint.distanceM - this.previousM) / distance
      const elapsedS = this.previousS + crossS
      accumulate(crossS - usedS)
      this.splits.push({
        ...checkpoint, elapsedS, avgPowerW: this.poweredS > 0 ? Math.round(this.workJ / this.poweredS) : null,
        powerCoverage: Math.min(1, this.poweredS / (elapsedS - this.elapsedS)),
      })
      this.elapsedS = elapsedS
      this.workJ = this.poweredS = 0
      usedS = crossS
    }
    accumulate(dt - usedS)
    this.previousS = timeS
    this.previousM = distanceM
    if (this.index === 1 || (before === this.index && !changed)) return null
    return { revision: this.revision, conditions: this.varied ? 'Changing conditions' : this.conditions, splits: [...this.splits] }
  }
}

export function comparableChapters(current: ChapterAttempt, other: ChapterAttempt): boolean {
  return current.revision === other.revision && current.conditions === other.conditions &&
    current.conditions !== 'Changing conditions' &&
    current.splits.some((split, i) => split.label === other.splits[i]?.label && split.distanceM === other.splits[i]?.distanceM)
}

export function chapterComparisons(attempt: ChapterAttempt, reference?: ChapterAttempt) {
  return attempt.splits.map((split, i) => {
    const previousS = attempt.splits[i - 1]?.elapsedS ?? 0
    const base = reference?.splits[i]
    const basePrevious = reference?.splits[i - 1]
    const match = base?.label === split.label && base.distanceM === split.distanceM &&
      (i === 0 || (basePrevious?.label === attempt.splits[i - 1].label && basePrevious?.distanceM === attempt.splits[i - 1].distanceM))
    const splitS = split.elapsedS - previousS
    return {
      ...split, splitS,
      gapS: match ? split.elapsedS - base.elapsedS : null,
      changeS: match ? splitS - (base.elapsedS - (basePrevious?.elapsedS ?? 0)) : null,
    }
  })
}

export function isChapterAttempt(value: unknown): value is ChapterAttempt {
  const attempt = value as ChapterAttempt
  return !!attempt && typeof attempt.revision === 'string' && typeof attempt.conditions === 'string' &&
    Array.isArray(attempt.splits) && attempt.splits.length <= 11 &&
    attempt.splits.every((split, i) => !!split && typeof split.label === 'string' &&
      Number.isFinite(split.distanceM) && split.distanceM > (attempt.splits[i - 1]?.distanceM ?? 0) &&
      Number.isFinite(split.elapsedS) && split.elapsedS > (attempt.splits[i - 1]?.elapsedS ?? 0) &&
      (split.avgPowerW === null || Number.isFinite(split.avgPowerW)) &&
      Number.isFinite(split.powerCoverage) && split.powerCoverage >= 0 && split.powerCoverage <= 1)
}
