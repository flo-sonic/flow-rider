// Strava segments built into the preset routes, so they show up without segment explore
// (which Strava refuses for some API applications) and without starring anything. Each one
// was checked against its route with matchSegments; shapes and records still come from
// Strava at lookup time, so KOMs stay current.
export const PRESET_SEGMENTS: Record<string, number[]> = {
  'alpe-dhuez': [652851, 32039196], // Alpe d'Huez (classic, 12.0 km), Etape du Tour 2022 (13.4 km)
  'mont-ventoux': [4635133], // Mt. Ventoux depuis Bédoin (19.4 km)
  stelvio: [25310109, 21345626], // Passo Stelvio (23.6 km), Stelvio Prad pure (23.8 km)
  // Chiantigiana, Oosterscheldekering: no segment found that follows the route
}
