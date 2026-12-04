// Heart-rate zones as a share of max heart rate (the common 5-zone model).

export const HR_ZONES = [
  { zone: 1, name: 'Recovery', from: 0 },
  { zone: 2, name: 'Endurance', from: 0.6 },
  { zone: 3, name: 'Tempo', from: 0.7 },
  { zone: 4, name: 'Threshold', from: 0.8 },
  { zone: 5, name: 'Maximum', from: 0.9 },
] as const

/** Zone 1–5 for a heart rate, or null without a reading or a max heart rate. */
export function hrZone(heartRate: number, maxHr: number): number | null {
  if (heartRate <= 0 || maxHr <= 0) return null
  const f = heartRate / maxHr
  let zone = 1
  for (const z of HR_ZONES) if (f >= z.from) zone = z.zone
  return zone
}

/** Seconds in each zone (index 0 = zone 1) for per-second samples; seconds without HR are left out. */
export function timeInHrZones(samples: { heartRate: number }[], maxHr: number): number[] {
  const out = HR_ZONES.map(() => 0)
  for (const s of samples) {
    const z = hrZone(s.heartRate, maxHr)
    if (z) out[z - 1]++
  }
  return out
}
