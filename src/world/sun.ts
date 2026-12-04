const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

/**
 * Where the sun is, seen from a point on Earth (low-precision almanac formulas, ~1° accurate
 * between 1950 and 2050). Elevation above the horizon; azimuth clockwise from north.
 */
export function sunPosition(date: Date, latDeg: number, lonDeg: number): { elevationDeg: number; azimuthDeg: number } {
  const d = date.getTime() / 86_400_000 - 10_957.5 // days since J2000.0
  const L = 280.46 + 0.9856474 * d // mean longitude
  const g = rad(357.528 + 0.9856003 * d) // mean anomaly
  const lambda = rad(L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) // ecliptic longitude
  const eps = rad(23.439 - 0.0000004 * d) // obliquity
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda))
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda))
  const gmstDeg = 280.46061837 + 360.98564736629 * d
  const H = rad(gmstDeg + lonDeg) - ra // hour angle
  const phi = rad(latDeg)
  const elevation = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H))
  const azimuth = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(H))
  return { elevationDeg: deg(elevation), azimuthDeg: (deg(azimuth) + 360) % 360 }
}
