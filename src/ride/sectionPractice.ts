export interface PracticeSection { startM: number; endM: number }
export interface PracticeResult {
  section: PracticeSection
  routeId?: string
  routeLengthM: number
  timeS: number | null
  entrySpeedMs: number | null
}

export const RUN_IN_M = 150
export const MIN_SECTION_M = 100
export const practiceEntryM = (section: PracticeSection) => Math.max(0, section.startM - RUN_IN_M)

export function validSection(section: PracticeSection, routeLengthM: number): boolean {
  return Number.isFinite(section.startM) && Number.isFinite(section.endM) &&
    section.startM >= 0 && section.endM <= routeLengthM && section.endM - section.startM >= MIN_SECTION_M
}

export function isPracticeResult(value: unknown): value is PracticeResult {
  const x = value as PracticeResult
  return !!x?.section && Number.isFinite(x.routeLengthM) && validSection(x.section, x.routeLengthM) &&
    (x.routeId === undefined || typeof x.routeId === 'string') &&
    (x.timeS === null || (Number.isFinite(x.timeS) && x.timeS > 0)) &&
    (x.entrySpeedMs === null || Number.isFinite(x.entrySpeedMs))
}

/** The fraction of a tick at which a timing line was crossed. */
export function crossingFraction(fromM: number, toM: number, lineM: number): number | null {
  return toM > fromM && fromM <= lineM && lineM <= toM ? (lineM - fromM) / (toM - fromM) : null
}
