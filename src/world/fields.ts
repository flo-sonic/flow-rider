// Farm parcels on mapped cropland: long strips in rows, each with its own crop,
// and a darker headland along every boundary. Pure, so the offline relief bake
// (scripts/gen-relief.py, field_tint) reproduces it exactly beyond the near tiles.
import { hash2 } from './noise'

export const FIELD_ANGLE = 0.47 // rad: the prevailing strip direction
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
  const c = Math.cos(FIELD_ANGLE)
  const s = Math.sin(FIELD_ANGLE)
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

// Step 13: staged parcels (scripts/gen-parcels.py), mirrored by world_inputs.py parcel_tint so
// the offline relief and the near terrain agree. Rows and crowns add detail near the rider only.
export type ParcelKind = 'vineyard' | 'olive' | 'orchard' | 'field'
export const PARCEL_KINDS: readonly ParcelKind[] = ['vineyard', 'olive', 'orchard', 'field']
/** Row-averaged colour factors over the meadow: vines over soil, olive crowns over dry grass, fruit trees. */
const PARCEL_TINTS: [number, number, number][] = [[0.56, 0.66, 0.46], [1.02, 1, 0.8], [0.8, 0.92, 0.7]]
const PARCEL_ROW_M = 110

/** A stable 31-bit number per OSM element ('w123', 'r45'). */
export function parcelSeed(osm: string) {
  return Number(osm.slice(1)) + (osm[0] === 'r' ? 1 << 30 : 0)
}

/**
 * Colour factor of a staged parcel at (x, z), `edge` metres inside its boundary. A mapped field
 * keeps its verified boundary and splits into illustrative strips along its own `heading`
 * (decidegrees), one crop each with a headland. Other kinds fade to meadow over the last 2 m.
 */
export function parcelTint(kind: ParcelKind, seed: number, heading: number, x: number, z: number, edge: number,
  out: [number, number, number]): [number, number, number] {
  if (kind === 'field') {
    const a = heading * (Math.PI / 1800)
    const u = x * Math.cos(a) + z * Math.sin(a)
    const w = z * Math.cos(a) - x * Math.sin(a)
    const row = Math.floor(w / PARCEL_ROW_M)
    const len = 90 + 120 * hash2(row, seed, 6)
    const along = u + 300 * hash2(row, seed, 7)
    const col = Math.floor(along / len)
    const inner = Math.min(w - row * PARCEL_ROW_M, (row + 1) * PARCEL_ROW_M - w, along - col * len, (col + 1) * len - along)
    const r = hash2(row * 7919 + col, seed, 9)
    let k = 0
    while (k < SHARE.length && r >= SHARE[k]) k++
    const m = Math.min(1, Math.max(0, (4 - Math.min(edge, inner)) / 2.5))
    for (let i = 0; i < 3; i++) out[i] = CROPS[k][i] + (MARGIN[i] - CROPS[k][i]) * m
    return out
  }
  const t = PARCEL_TINTS[PARCEL_KINDS.indexOf(kind)]
  const m = Math.min(1, Math.max(0, (2 - edge) / 2))
  for (let i = 0; i < 3; i++) out[i] = t[i] + (1 - t[i]) * m
  return out
}
