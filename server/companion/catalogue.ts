import { phoneRoute } from '../../src/companion/model'
import { MAP_PAD, MAP_SIZE, fitFrame, mapHairpinBadges, mapPath, mapSummit, type RouteMapDrawing } from '../../src/ride/routeMap'
import { PRESETS, type Preset } from '../../src/route/presets'
import { findHairpins } from '../../src/world/roadside'
import { WORKOUTS } from '../../src/workout/workouts'

export const PHOTO_WIDTHS = [640, 1280, 1920] as const

type PhotoCredit = { author: string; source: string; license: string; licenseUrl: string }

const photoCredits: Partial<Record<string, PhotoCredit>> = {
  nurburgring: {
    author: 'BedaNo1',
    source: 'https://commons.wikimedia.org/wiki/File:Nordschleife_Pflanzgarten.JPG',
    license: 'CC BY-SA 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
  },
  mosel: {
    author: 'Dguendel',
    source: 'https://commons.wikimedia.org/wiki/File:Cochem,_Blick_über_die_Mosel_zur_Moselpromenade_und_zur_Reichsburg.jpg',
    license: 'CC BY 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
  },
  'paris-roubaix': {
    author: 'Rz98',
    source: 'https://commons.wikimedia.org/wiki/File:Paris-Roubaix_2025_-_Secteur_4.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
}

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
      credit: photoCredits[route.id],
    },
  })),
  workouts: WORKOUTS,
}
