import { phoneRoute } from '../../src/companion/model'
import { MAP_PAD, MAP_SIZE, fitFrame, mapHairpinBadges, mapPath, mapSummit, type RouteMapDrawing } from '../../src/ride/routeMap'
import { PRESETS, type Preset } from '../../src/route/presets'
import { findHairpins } from '../../src/world/roadside'
import { WORKOUTS } from '../../src/workout/workouts'

export const PHOTO_WIDTHS = [640, 1280, 1920] as const

function routeMap({ points, hairpins }: Preset): RouteMapDrawing {
  const frame = fitFrame(points, MAP_SIZE, MAP_PAD)
  return {
    path: mapPath(points, frame, 1),
    pxPerM: frame.pxPerM,
    badges: mapHairpinBadges(points, findHairpins(points, hairpins), frame),
    summit: mapSummit(points, frame),
  }
}

export const catalogue = {
  routes: PRESETS.map((route) => ({
    ...phoneRoute(route),
    hairpins: route.hairpins,
    map: routeMap(route),
    photo: {
      src: `/assets/route-${route.id}-1280.webp`,
      srcSet: PHOTO_WIDTHS.map((width) => `/assets/route-${route.id}-${width}.webp ${width}w`).join(', '),
    },
  })),
  workouts: WORKOUTS,
}
