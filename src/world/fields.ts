// Farm parcels on mapped cropland: long strips in rows, each with its own crop,
// and a darker headland along every boundary. Pure, so the offline relief bake
// (scripts/gen-relief.py, field_tint) reproduces it exactly beyond the near tiles.
import { hash2 } from './noise'

const ANGLE = 0.47 // rad: the prevailing strip direction
const ROW_M = 150
/** Colour factors over the hay-tinted meadow, from green row crops to ploughed soil. */
const CROPS: [number, number, number][] = [
  [0.8, 1.06, 0.72], // beet, potatoes, maize
  [0.9, 1.06, 0.82], // grass ley
  [1.17, 1.04, 0.78], // ripe cereal
  [1.08, 1, 0.84], // stubble
  [0.84, 0.7, 0.56], // ploughed
]
const SHARE = [0.3, 0.5, 0.75, 0.85] // cumulative, the rest ploughed
const MARGIN: [number, number, number] = [0.74, 0.84, 0.66]

/** Colour factor of the parcel at (x, z), written into `out`. */
export function fieldTint(x: number, z: number, out: [number, number, number]): [number, number, number] {
  const c = Math.cos(ANGLE)
  const s = Math.sin(ANGLE)
  const u = x * c + z * s
  const w = z * c - x * s
  const row = Math.floor(w / ROW_M)
  const len = 110 + 150 * hash2(row, 0, 5)
  const along = u + 400 * hash2(row, 1, 5)
  const col = Math.floor(along / len)
  const edge = Math.min(w - row * ROW_M, (row + 1) * ROW_M - w, along - col * len, (col + 1) * len - along)
  const r = hash2(row, col, 9)
  let k = 0
  while (k < SHARE.length && r >= SHARE[k]) k++
  const crop = CROPS[k]
  const m = Math.min(1, Math.max(0, (4 - edge) / 2.5))
  for (let i = 0; i < 3; i++) out[i] = crop[i] + (MARGIN[i] - crop[i]) * m
  return out
}
