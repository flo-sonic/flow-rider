import { useMemo } from 'react'
import { sampleRoute } from '../route/RouteBuilder'
import { RouteStore } from '../route/RouteStore'
import { MAP_PAD, MAP_SIZE, fitFrame, mapHairpinBadges, mapLegPath, mapPath, mapSummit } from '../ride/routeMap'
import { SettingsStore } from '../settings/SettingsStore'
import { findHairpins } from '../world/roadside'
import RouteMapGraphic from './RouteMapGraphic'

/** North-up pause map with the rider's progress and the numbered bends. */
export default function RouteMap() {
  const points = RouteStore((s) => s.points)
  const name = RouteStore((s) => s.name)
  const meta = RouteStore((s) => s.meta)
  const atM = RouteStore((s) => s.currentDistanceM)
  const units = SettingsStore((s) => s.units)

  const route = useMemo(() => {
    if (points.length < 2) return null
    const frame = fitFrame(points, MAP_SIZE, MAP_PAD)
    return {
      frame,
      hairpins: findHairpins(points, meta.hairpins).filter((h) => h.number > 0),
      path: mapPath(points, frame),
      summit: mapSummit(points, frame),
    }
  }, [points, meta.hairpins])

  const view = useMemo(() => {
    if (!route) return null
    const { frame, hairpins, path, summit } = route
    const here = sampleRoute(points, atM)
    const startM = meta.outing?.startM ?? 0
    const next = hairpins.find((h) => h.distanceM > atM)
    // Give the next bend priority when two labels would overlap.
    const ordered = next ? [next, ...hairpins.filter((h) => h !== next)] : hairpins
    return {
      map: { path, summit, pxPerM: frame.pxPerM, badges: mapHairpinBadges(points, ordered, frame) },
      progress: {
        distanceM: atM,
        nextBend: next?.number,
        rider: frame.project(here),
        riddenPath: mapLegPath(points, frame, startM, atM),
      },
    }
  }, [points, atM, route, meta.outing])

  return view && <RouteMapGraphic name={name} units={units} {...view} />
}
