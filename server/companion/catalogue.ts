import { phoneRoute } from '../../src/companion/model'
import { PRESETS } from '../../src/route/presets'
import { routeCheckpoints } from '../../src/route/chapters'
import { WORKOUTS } from '../../src/workout/workouts'

const photos: Record<string, string> = {
  'alpe-dhuez': 'alpe',
  flanders: 'flanders',
  'richmond-park': 'richmond',
  stelvio: 'stelvio',
}

export const catalogue = {
  routes: PRESETS.map((route) => ({
    ...phoneRoute(route),
    hairpins: route.hairpins,
    photo: photos[route.id] ? `/assets/checkpoint-${photos[route.id]}.jpg` : undefined,
    checkpoints: routeCheckpoints(route.points, route.id, route.hairpins),
  })),
  workouts: WORKOUTS,
}
