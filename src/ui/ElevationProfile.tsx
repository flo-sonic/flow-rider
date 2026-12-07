import { useMemo } from 'react'
import { type RoutePoint, sampleRoute } from '../route/RouteBuilder'

interface Props {
  points: RoutePoint[]
  fromM?: number
  toM?: number
  markerM?: number
  /** Stretches to shade, e.g. Strava segments. */
  segments?: { startM: number; endM: number }[]
  width: number
  height: number
  className?: string
  /** Stretch the drawing to the element's box instead of letterboxing it. */
  stretch?: boolean
}

/** Filled elevation profile (SVG) for a distance window, with optional shaded stretches and a position marker. */
export default function ElevationProfile({ points, fromM = 0, toM, markerM, segments, width, height, className, stretch }: Props) {
  const end = points[points.length - 1].distanceFromStartM
  const to = Math.min(toM ?? end, end)
  const { path, area, yOf } = useMemo(() => {
    const n = 160
    const samples = Array.from({ length: n + 1 }, (_, i) => fromM + ((to - fromM) * i) / n)
    const elev = samples.map((d) => sampleRoute(points, d).elevationM)
    let lo = Math.min(...elev)
    let hi = Math.max(...elev)
    if (hi - lo < 50) { const mid = (hi + lo) / 2; lo = mid - 25; hi = mid + 25 }
    const pad = 4
    const y = (e: number) => pad + (height - 2 * pad) * (1 - (e - lo) / (hi - lo))
    const x = (i: number) => (width * i) / n
    const line = elev.map((e, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(e).toFixed(1)}`).join('')
    return { path: line, area: `${line}L${width},${height}L0,${height}Z`, yOf: y }
  }, [points, fromM, to, width, height])

  const markerX = markerM !== undefined && to > fromM ? ((markerM - fromM) / (to - fromM)) * width : null
  const markerY = markerM !== undefined ? yOf(sampleRoute(points, markerM).elevationM) : 0

  const xOf = (m: number) => ((m - fromM) / (to - fromM)) * width
  const bands = to > fromM
    ? (segments ?? []).filter((s) => s.endM > fromM && s.startM < to).map((s) => ({ x: xOf(Math.max(s.startM, fromM)), x2: xOf(Math.min(s.endM, to)) }))
    : []

  return (
    <svg className={className} width={width} height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio={stretch ? 'none' : undefined} aria-hidden>
      {bands.map((b, i) => <rect key={i} x={b.x} y={0} width={Math.max(1, b.x2 - b.x)} height={height} className="profile-segment" />)}
      <path d={area} className="profile-area" />
      <path d={path} className="profile-line" />
      {markerX !== null && (
        <>
          <line x1={markerX} x2={markerX} y1={0} y2={height} className="profile-marker-line" />
          <circle cx={markerX} cy={markerY} r={4.5} className="profile-marker" />
        </>
      )}
    </svg>
  )
}
