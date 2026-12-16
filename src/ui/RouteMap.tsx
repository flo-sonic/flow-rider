import { useMemo } from 'react'
import { sampleRoute } from '../route/RouteBuilder'
import { RouteStore } from '../route/RouteStore'
import { type MapFrame, fitFrame, scaleBar } from '../ride/routeMap'
import { SettingsStore, elevationUnit, fmtElevation } from '../settings/SettingsStore'
import { findHairpins, summitOf } from '../world/roadside'

const SIZE = 400
const PAD = 44
const BADGE_R = 9
const BADGE_GAP_PX = 20 // hairpin numbers closer than this to one already drawn are left out

const pathOf = (pts: { x: number; z: number }[], f: MapFrame) =>
  'M' + pts.map((p) => f.project(p).map((v) => v.toFixed(1)).join(',')).join('L')
const inBox = ([x, y]: [number, number], margin = 0) => x >= margin && x <= SIZE - margin && y >= margin && y <= SIZE - margin

/**
 * Top-down map for the pause screen: the whole route, north up, so the rider sees how far along it
 * they are, with the hairpins numbered as on the signs (where there is room for them).
 */
export default function RouteMap() {
  const points = RouteStore((s) => s.points)
  const name = RouteStore((s) => s.name)
  const meta = RouteStore((s) => s.meta)
  const atM = RouteStore((s) => s.currentDistanceM)
  const units = SettingsStore((s) => s.units)

  const route = useMemo(() => ({
    hairpins: findHairpins(points, meta.hairpins).filter((h) => h.number > 0),
    summit: summitOf(points),
    frame: fitFrame(points, SIZE, PAD),
  }), [points, meta.hairpins])

  const view = useMemo(() => {
    const here = sampleRoute(points, atM)
    const { frame } = route
    const ridden: { x: number; z: number }[] = [...points.slice(0, here.index + 1), here]
    const next = route.hairpins.find((h) => h.distanceM > atM)
    const placed: [number, number][] = []
    // The next hairpin first, so a passed one close by never hides its number.
    const badges = [...(next ? [next] : []), ...route.hairpins.filter((h) => h !== next)].flatMap((h) => {
      const at = frame.project(sampleRoute(points, h.distanceM))
      if (!inBox(at, BADGE_R + 1) || placed.some(([x, y]) => Math.hypot(x - at[0], y - at[1]) < BADGE_GAP_PX)) return []
      placed.push(at)
      return [{ ...h, at }]
    })
    return { frame, here, ridden, badges, next }
  }, [points, atM, route])

  if (points.length < 2) return null
  const { frame, here, ridden, badges, next } = view
  const [rx, ry] = frame.project(here)
  const summitAt = frame.project(sampleRoute(points, route.summit.topM))
  const bar = scaleBar(frame.pxPerM, 120, units)
  const barPx = bar.lengthM * frame.pxPerM

  return (
    <svg className="route-map" viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={`Map of ${name}, with how far along it you are`}>
      <Road d={pathOf(points, frame)} ridden={pathOf(ridden, frame)} />
      {badges.map((h) => {
        const state = h.number === next?.number ? 'next' : h.distanceM <= atM ? 'passed' : ''
        return (
          <g key={h.number} className={`route-map-hairpin ${state}`}>
            <circle cx={h.at[0]} cy={h.at[1]} r={BADGE_R} />
            <text x={h.at[0]} y={h.at[1] + 3.5}>{h.number}</text>
          </g>
        )
      })}
      {route.summit.climb && inBox(summitAt) && (
        <g className="route-map-summit">
          <path d={`M${summitAt[0]},${summitAt[1] - 8}l7,12h-14z`} />
          <text x={summitAt[0] + (summitAt[0] < SIZE - 150 ? -6 : 6)} y={summitAt[1] + 20} textAnchor={summitAt[0] < SIZE - 150 ? 'start' : 'end'}>
            {name} · {Math.round(fmtElevation(route.summit.elevationM, units))} {elevationUnit(units)}
          </text>
        </g>
      )}
      <circle className="route-map-rider-pulse" cx={rx} cy={ry} r={7} />
      <circle className="route-map-rider" cx={rx} cy={ry} r={7} />

      <g className="route-map-scale" transform={`translate(14,${SIZE - 16})`}>
        <path d={`M0,-4v4h${barPx.toFixed(1)}v-4`} />
        <text x={barPx + 6} y={3}>{bar.label}</text>
      </g>
      <g className="route-map-north">
        <text x={SIZE - 16} y={22}>N</text>
        <path d={`M${SIZE - 16},26l4,8h-8z`} />
      </g>
    </svg>
  )
}

function Road({ d, ridden }: { d: string; ridden: string }) {
  return (
    <g className="route-map-road">
      <path d={d} className="casing" />
      <path d={d} className="ahead" />
      <path d={ridden} className="ridden" />
    </g>
  )
}
