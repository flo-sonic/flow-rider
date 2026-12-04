/** Gradient in percent between two points; clamped to [-30, 30], 0 for non-positive distance. */
export function computeGradient(elevationDeltaM: number, distanceDeltaM: number): number {
  if (distanceDeltaM <= 0) return 0
  return Math.max(-30, Math.min(30, (elevationDeltaM / distanceDeltaM) * 100))
}
