// Strava segments built into the preset routes, so they show up without segment explore
// (which Strava refuses for some API applications) and without starring anything. Each one
// was checked against its route with matchSegments; shapes and records still come from
// Strava at lookup time, so KOMs stay current.
export const PRESET_SEGMENTS: Record<string, number[]> = {
  'alpe-dhuez': [652851, 32039196], // Alpe d'Huez (classic, 12.0 km), Etape du Tour 2022 (13.4 km)
  'mont-ventoux': [4635133], // Mt. Ventoux depuis Bédoin (19.4 km)
  stelvio: [25310109, 21345626], // Passo Stelvio (23.6 km), Stelvio Prad pure (23.8 km)
  'sa-calobra': [17574019], // "Sa Calobra" (10.2 km)
  tourmalet: [5170240], // Col du Tourmalet par Luz (18.8 km)
  zoncolan: [1635485], // Monte Zoncolan, Ovaro to top (10.1 km)
  flanders: [2545123, 640400, 19452499], // Oude Kwaremont (1.2 km), Paterberg (0.35 km), Koppenberg (0.56 km)
  'richmond-park': [2998395, 4993935], // anticlockwise lap from Sheen Cross (10.9 km), Sawyers Hill (1.5 km)
  nurburgring: [5539685, 15568817], // Nordschleife (20.7 km), Hohe Acht Challenge (5.1 km)
  'paris-roubaix': [7010241, 7010304], // Gruson (1.1 km), Willems to Hem (1.4 km)
  // Chiantigiana, Oosterscheldekering and Mosel: no verified built-in match.
}
