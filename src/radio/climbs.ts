import { sampleRoute, type RoutePoint } from '../route/RouteBuilder'

/** A climb on the route, as a team director would describe it. Distances are along the route. */
export interface Climb {
  startM: number
  topM: number
  lengthM: number
  avgGrade: number // percent
  maxGrade: number // steepest 200 m, percent
  maxGradeAtM: number // where that steepest 200 m starts
}

const STEP_M = 50
const MIN_LENGTH_M = 500
const MIN_GAIN_M = 25
const MIN_AVG_GRADE = 3
const LEAD_IN_GRADE = 2 // a climb starts where the road first rises at least this steeply
const MAX_DIP_M = 10 // a descent this deep (or deeper) ends the climb...
const MAX_DIP_FRACTION = 0.1 // ...or this fraction of the height gained so far, whichever is larger
const MAX_FLAT_M = 600 // ...or this long without a new high point

/**
 * Climbs in the route's elevation profile: sustained rises (short dips allowed) of at least
 * 500 m, 25 m of height and 3 % on average.
 */
export function findClimbs(points: RoutePoint[]): Climb[] {
  if (points.length < 2) return []
  const total = points[points.length - 1].distanceFromStartM
  const n = Math.floor(total / STEP_M) + 1
  const e = Array.from({ length: n }, (_, k) => sampleRoute(points, k * STEP_M).elevationM)
  const grade = (a: number, b: number) => ((e[b] - e[a]) / ((b - a) * STEP_M)) * 100

  const climbs: Climb[] = []
  let i = 0
  while (i < n - 1) {
    while (i < n - 1 && e[i + 1] <= e[i]) i++ // to the bottom of the dip
    const s0 = i
    let top = i
    let j = i + 1
    for (; j < n; j++) {
      if (e[j] > e[top]) top = j
      const dip = e[top] - e[j]
      if (dip > Math.max(MAX_DIP_M, (e[top] - e[s0]) * MAX_DIP_FRACTION) || (j - top) * STEP_M > MAX_FLAT_M) break
    }
    // Skip a flat lead-in: the climb starts where the road really rises.
    const lead = Math.max(1, Math.round(200 / STEP_M))
    let s = s0
    while (s + lead <= top && grade(s, s + lead) < LEAD_IN_GRADE) s++
    const lengthM = (top - s) * STEP_M
    const gain = e[top] - e[s]
    if (lengthM >= MIN_LENGTH_M && gain >= MIN_GAIN_M && (gain / lengthM) * 100 >= MIN_AVG_GRADE) {
      let maxGrade = -Infinity
      let maxAt = s
      for (let k = s; k + lead <= top; k++) {
        const g = grade(k, k + lead)
        if (g > maxGrade) { maxGrade = g; maxAt = k }
      }
      climbs.push({ startM: s * STEP_M, topM: top * STEP_M, lengthM, avgGrade: (gain / lengthM) * 100, maxGrade, maxGradeAtM: maxAt * STEP_M })
    }
    i = Math.max(top, s0 + 1)
  }
  return climbs
}
