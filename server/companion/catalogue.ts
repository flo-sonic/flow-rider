import { phoneRoute } from '../../src/companion/model'
import { PRESETS } from '../../src/route/presets'
import { routeCheckpoints } from '../../src/route/chapters'
import { WORKOUTS } from '../../src/workout/workouts'

export const PHOTO_WIDTHS = [640, 1280, 1920] as const

export const catalogue = {
  routes: PRESETS.map((route) => ({
    ...phoneRoute(route),
    hairpins: route.hairpins,
    photo: {
      src: `/assets/route-${route.id}-1280.webp`,
      srcSet: PHOTO_WIDTHS.map((width) => `/assets/route-${route.id}-${width}.webp ${width}w`).join(', '),
    },
    checkpoints: routeCheckpoints(route.points, route.id, route.hairpins),
  })),
  workouts: WORKOUTS,
}
