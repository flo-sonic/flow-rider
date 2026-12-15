import { useId, useMemo } from 'react'
import { type RoutePoint, sampleRoute } from '../route/RouteBuilder'
import { RouteStore } from '../route/RouteStore'
import { MAP_MIN_SPAN_M, type MapFrame, fitFrame, roadWindow, scaleBar } from '../ride/routeMap'
import { SettingsStore, elevationUnit, fmtElevation } from '../settings/SettingsStore'
import { findHairpins, summitOf } from '../world/roadside'

const SIZE = 400
const PAD = 44
const INSET = 104 // the whole route, in the corner
const INSET_AT = 12
const BADGE_R = 9
const BADGE_GAP_PX = 20 // hairpin numbers closer than this to one already drawn are left out

const pathOf = (pts: { x: number; z: number }[], f: MapFrame) =>
  'M' + pts.map((p) => f.project(p).map((v) => v.toFixed(1)).join(',')).join('L')
const inBox = ([x, y]: [number, number], margin = 0) => x >= margin && x <= SIZE - margin && y >= margin && y <= SIZE - margin

/**
 * Top-down map for the pause screen: the road from just behind the rider to a couple of km ahead,
 * north up, with the hairpins numbered as on the signs, and the whole route in an inset.
 */
export default function RouteMap() {
  const points = RouteStore((s) => s.points)
  const name = RouteStore((s) => s.name)
  const meta = RouteStore((s) => s.meta)
  const atM = RouteStore((s) => s.currentDistanceM)
  const units = SettingsStore((s) => s.units)
  const clipId = `route-map-clip${useId().replace(/:/g, '')}` // React's ids hold colons, which url(#…) would need escaped

  const route = useMemo(() => ({
    hairpins: findHairpins(points, meta.hairpins).filter((h) => h.number > 0),
    summit: summitOf(points),
    overview: fitFrame(points, INSET, 10),
  }), [points, meta.hairpins])

  const view = useMemo(() => {
    const here = sampleRoute(points, atM)
    const frame = fitFrame(roadWindow(points, atM, here), SIZE, PAD, MAP_MIN_SPAN_M)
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

  // The inset's outline of what the main map shows.
  const ov = route.overview
  const box = (SIZE / frame.pxPerM) * ov.pxPerM
  const centre = ov.project(unproject(frame, SIZE / 2, SIZE / 2))

  return (
    <svg className="route-map" viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={`Map of the road ahead on ${name}`}>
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

      <g className="route-map-inset" transform={`translate(${INSET_AT},${INSET_AT})`}>
        <clipPath id={clipId}><rect width={INSET} height={INSET} rx={5} /></clipPath>
        <rect width={INSET} height={INSET} rx={5} />
        <Road d={pathOf(points, ov)} ridden={pathOf(ridden, ov)} thin />
        {box < INSET - 4 && <rect className="route-map-window" clipPath={`url(#${clipId})`} x={centre[0] - box / 2} y={centre[1] - box / 2} width={box} height={box} rx={1.5} />}
        <circle className="route-map-inset-rider" cx={ov.project(here)[0]} cy={ov.project(here)[1]} r={2.5} />
      </g>
    </svg>
  )
}

function Road({ d, ridden, thin }: { d: string; ridden: string; thin?: boolean }) {
  return (
    <g className={`route-map-road ${thin ? 'thin' : ''}`}>
      {!thin && <path d={d} className="casing" />}
      <path d={d} className="ahead" />
      <path d={ridden} className="ridden" />
    </g>
  )
}

/** Route metres at a map pixel (the inverse of frame.project). */
function unproject(f: MapFrame, px: number, py: number): Pick<RoutePoint, 'x' | 'z'> {
  const [ox, oy] = f.project({ x: 0, z: 0 })
  return { x: (px - ox) / f.pxPerM, z: (oy - py) / f.pxPerM }
}
