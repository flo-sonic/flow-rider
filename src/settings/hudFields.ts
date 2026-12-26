// The parts of the ride display (HUD) the rider can hide. Current power, speed and the training
// and target-time panels always show. Settings keep the hidden ones, so a field added later shows.

export const HUD_GROUPS = [
  { label: 'Top bar', fields: { clock: 'Ride time', routeProgress: 'Route and distance left', climbed: 'Climbed' } },
  {
    label: 'Effort',
    fields: {
      powerZone: 'Power zone', zoneTime: 'Time in zones', power3s: '3 s average power', powerAvg: 'Ride average power',
      wattsPerKg: 'W/kg', cadence: 'Cadence', heartRate: 'Heart rate', calories: 'Calories',
    },
  },
  { label: 'Road', fields: { gradient: 'Gradient', distance: 'Distance', wind: 'Wind' } },
  { label: 'Panels', fields: { profile: 'Elevation profile', segments: 'Strava segments', ghost: 'Gap to the ghost' } },
] as const

type FieldsOf<G> = G extends { fields: infer F } ? keyof F : never
export type HudField = FieldsOf<(typeof HUD_GROUPS)[number]>

const ALL = HUD_GROUPS.flatMap((g) => Object.keys(g.fields) as HudField[])
const MINIMAL: HudField[] = ['gradient', 'heartRate']

export const HUD_PRESETS: { label: string; hidden: HudField[] }[] = [
  { label: 'Minimal', hidden: ALL.filter((f) => !MINIMAL.includes(f)) },
  { label: 'Standard', hidden: [] },
]

export const sameFields = (a: HudField[], b: HudField[]) => a.length === b.length && a.every((f) => b.includes(f))

export const toggleField = (hidden: HudField[], field: HudField): HudField[] =>
  hidden.includes(field) ? hidden.filter((f) => f !== field) : [...hidden, field]
