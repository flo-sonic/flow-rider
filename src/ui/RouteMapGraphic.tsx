import { BADGE_RADIUS, MAP_SIZE, scaleBar, type RouteMapDrawing } from '../ride/routeMap'
import { elevationUnit, fmtElevation } from '../settings/format'

interface RideProgress {
  distanceM: number
  nextBend?: number
  rider: [number, number]
  riddenPath: string
}

export default function RouteMapGraphic({ name, map, units, progress, coveredPath }: {
  name: string
  map: RouteMapDrawing
  units: 'metric' | 'imperial'
  progress?: RideProgress
  coveredPath?: string
}) {
  const bar = scaleBar(map.pxPerM, 120, units)
  const barPx = bar.lengthM * map.pxPerM
  const summit = map.summit
  const summitAnchor = summit && summit.at[0] >= MAP_SIZE - (progress ? 150 : 65) ? 'end' : 'start'

  return (
    <svg className="route-map" viewBox={`0 0 ${MAP_SIZE} ${MAP_SIZE}`} role="img"
      aria-label={`Map of ${name}${progress ? ', with how far along it you are' : coveredPath ? ', with the stretches you covered' : ''}`}>
      <g className="route-map-road">
        <path d={map.path} className="casing" />
        <path d={map.path} className="ahead" />
        {coveredPath && <path d={coveredPath} className="ridden" />}
        {progress && <path d={progress.riddenPath} className="ridden" />}
      </g>
      {map.badges.map(({ number, distanceM, at: [x, y] }) => {
        const state = number === progress?.nextBend ? 'next' : progress && distanceM <= progress.distanceM ? 'passed' : ''
        return (
          <g key={number} className={`route-map-hairpin ${state}`}>
            <circle cx={x} cy={y} r={BADGE_RADIUS} />
            <text x={x} y={y + 3.5}>{number}</text>
          </g>
        )
      })}
      {summit && (
        <g className="route-map-summit">
          <path d={`M${summit.at[0]},${summit.at[1] - 8}l7,12h-14z`} />
          <text x={summit.at[0] + (summitAnchor === 'start' ? -6 : 6)} y={summit.at[1] + 20} textAnchor={summitAnchor}>
            {progress && `${name} · `}{Math.round(fmtElevation(summit.elevationM, units))} {elevationUnit(units)}
          </text>
        </g>
      )}
      {progress && <>
        <circle className="route-map-rider-pulse" cx={progress.rider[0]} cy={progress.rider[1]} r={7} />
        <circle className="route-map-rider" cx={progress.rider[0]} cy={progress.rider[1]} r={7} />
      </>}
      <g className="route-map-scale" transform={`translate(14,${MAP_SIZE - 16})`}>
        <path d={`M0,-4v4h${barPx.toFixed(1)}v-4`} />
        <text x={barPx + 6} y={3}>{bar.label}</text>
      </g>
      <g className="route-map-north">
        <text x={MAP_SIZE - 16} y={22}>N</text>
        <path d={`M${MAP_SIZE - 16},26l4,8h-8z`} />
      </g>
    </svg>
  )
}
