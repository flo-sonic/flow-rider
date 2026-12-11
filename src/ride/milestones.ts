// The next thing to ride to, for the HUD in place of the clock: a near goal ("Hairpin 14 in
// 350 m") holds the attention better than the time ridden. The milestones are the things the
// rider sees on the road (the hairpin and kilometre signs, the summit, the town at the end)
// plus the top of each climb. Pure analysis of the route, so it can be tested.
import { findClimbs } from '../radio/climbs'
import type { RoutePoint } from '../route/RouteBuilder'
import type { RouteMeta } from '../route/RouteStore'
import { endTowns, findHairpins, gradeAhead, summitOf } from '../world/roadside'

export type MilestoneKind = 'hairpin' | 'km' | 'climb-top' | 'summit' | 'end'
export interface Milestone { distanceM: number; kind: MilestoneKind; title: string; detail: string }

const SAME_PLACE_M = 300 // a climb top or route end this close to the summit is the summit
const KM_CLEARANCE_M = 100 // no kilometre post right before or after another milestone
const LOOP_GAP_M = 200 // start and end this close: a lap

/** Every milestone along the route (one lap), in order. */
export function routeMilestones(points: RoutePoint[], name: string, meta: RouteMeta = {}): Milestone[] {
  if (points.length < 3) return []
  const endM = points[points.length - 1].distanceFromStartM
  const summit = summitOf(points)
  const out: Milestone[] = []

  // Numbered as on the signs, counting down to 1 at the top.
  const hairpins = findHairpins(points, meta.hairpins).filter((h) => h.number > 0)
  hairpins.forEach((h, i) => {
    const after = hairpins.length - 1 - i
    out.push({ distanceM: h.distanceM, kind: 'hairpin', title: `Hairpin ${h.number}`, detail: after ? `${after} more after it` : 'The last hairpin' })
  })

  if (summit.climb) {
    out.push({ distanceM: summit.topM, kind: 'summit', title: 'The summit', detail: `${name} · ${Math.round(summit.elevationM)} m` })
  }
  const climbs = findClimbs(points)
  climbs.forEach((c, i) => {
    if (summit.climb && Math.abs(c.topM - summit.topM) < SAME_PLACE_M) return
    out.push({
      distanceM: c.topM, kind: 'climb-top',
      title: climbs.length > 1 ? `Top of climb ${i + 1} of ${climbs.length}` : 'Top of the climb',
      detail: `${(c.lengthM / 1000).toFixed(1)} km at ${c.avgGrade.toFixed(1)} %`,
    })
  })

  if (!(summit.climb && endM - summit.topM < SAME_PLACE_M)) {
    const town = endTowns(meta.subtitle ?? '', name)[1]
    const a = points[0]
    const b = points[points.length - 1]
    const loop = Math.hypot(b.x - a.x, b.z - a.z) < LOOP_GAP_M
    out.push({ distanceM: endM, kind: 'end', title: town || (loop ? 'End of the lap' : 'End of the route'), detail: town ? 'The end of the route' : '' })
  }

  // Kilometre posts, where the signs are, so there is always a goal within a kilometre.
  for (let d = 1000; d < endM - 150; d += 1000) {
    if (out.some((m) => Math.abs(m.distanceM - d) < KM_CLEARANCE_M)) continue
    const onClimb = summit.climb && d < summit.topM - 150
    out.push(onClimb
      ? { distanceM: d, kind: 'km', title: `Summit ${(Math.round((summit.topM - d) / 100) / 10).toFixed(1)} km`, detail: `Then ${gradeAhead(points, d, 1000).toFixed(1)} % for a km` }
      : { distanceM: d, kind: 'km', title: `Km ${d / 1000}`, detail: '' })
  }
  return out.sort((a, b) => a.distanceM - b.distanceM)
}

/**
 * The next milestone past `atM` and the distance to it. Past the last one, the first one of
 * the next lap (the rider starts again at the bottom).
 */
export function nextMilestone(milestones: Milestone[], atM: number, endM: number): { milestone: Milestone; toGoM: number } | null {
  const next = milestones.find((m) => m.distanceM > atM)
  if (next) return { milestone: next, toGoM: next.distanceM - atM }
  return milestones.length ? { milestone: milestones[0], toGoM: endM - atM + milestones[0].distanceM } : null
}
