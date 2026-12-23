// Staged agricultural parcels (plan step 13, scripts/gen-parcels.py): vineyards, olive groves,
// orchards and fields with verified OpenStreetMap boundaries and illustrative row headings.
// Optional per route. A missing, stale or malformed package leaves the generic landscape.
import { routeProjection, type RoutePoint } from '../route/RouteBuilder'
import type { XZ } from './buildings'
import { PARCEL_KINDS, parcelSeed, type ParcelKind } from './fields'

type Entry = [osm: string, kind: ParcelKind, heading: number, spacingCm: number, ...rings: number[][]]
export interface ParcelFile {
  version: 1
  routeId: string
  routeHash: string
  source: string
  osmBase: string
  retrieved: string
  confidence: { type: string; boundaries: string; rows: string }
  parcels: Entry[]
}

export interface Parcel {
  osm: string
  seed: number
  kind: ParcelKind
  /** Row direction in decidegrees in the local frame (x east, z south). */
  heading: number
  spacingM: number
  /** Unit vector along the rows. */
  ux: number
  uz: number
  /** Outer ring first, then holes. */
  rings: XZ[][]
  box: [number, number, number, number]
}

const files = import.meta.glob<ParcelFile>('../route/presets/parcels/*.json', { import: 'default' })
const reliefs = import.meta.glob<string>('../route/presets/parcels/*.jpg', { import: 'default' })

export function validParcels(file: unknown, id: string, hash: string): file is ParcelFile {
  const f = file as ParcelFile
  return !!f && f.version === 1 && f.routeId === id && !!hash && f.routeHash === hash &&
    [f.source, f.osmBase, f.retrieved].every(v => typeof v === 'string' && v.length > 0) &&
    Array.isArray(f.parcels) && f.parcels.length > 0 && f.parcels.every(p =>
      Array.isArray(p) && p.length >= 5 && /^[wr]\d+$/.test(p[0]) && PARCEL_KINDS.includes(p[1]) &&
      Number.isInteger(p[2]) && p[2] >= 0 && p[2] < 1800 && Number.isInteger(p[3]) && p[3] >= 50 && p[3] <= 1000 &&
      (p.slice(4) as number[][]).every(r => Array.isArray(r) && r.length >= 6 && r.length % 2 === 0 && r.every(Number.isInteger)))
}

export function decodeParcels(file: ParcelFile, points: RoutePoint[]): Parcel[] {
  const project = routeProjection(points)
  return file.parcels.map(([osm, kind, heading, spacingCm, ...encoded]) => {
    const rings = encoded.map(flat => {
      const ring: XZ[] = []
      let lat = 0, lon = 0
      for (let i = 0; i < flat.length; i += 2) {
        lat += flat[i]
        lon += flat[i + 1]
        const p = project(lat / 1e6, lon / 1e6)
        ring.push({ x: p.x, z: -p.z })
      }
      return ring
    })
    const outer = rings[0]
    const a = heading * (Math.PI / 1800)
    return {
      osm, seed: parcelSeed(osm), kind, heading, spacingM: spacingCm / 100, ux: Math.cos(a), uz: Math.sin(a), rings,
      box: [Math.min(...outer.map(p => p.x)), Math.min(...outer.map(p => p.z)), Math.max(...outer.map(p => p.x)), Math.max(...outer.map(p => p.z))],
    }
  })
}

/** Loads the route's parcels and their relief image, or nothing if either is missing or stale. */
export async function loadParcels(id: string, hash: string, points: RoutePoint[]) {
  const file = files[`../route/presets/parcels/${id}.json`]
  const relief = reliefs[`../route/presets/parcels/${id}.jpg`]
  if (!file || !relief) return
  const data = await file()
  if (!validParcels(data, id, hash)) {
    console.warn('Optional parcels unavailable for ' + id)
    return
  }
  return { parcels: new Parcels(decodeParcels(data, points)), relief: await relief() }
}

const CELL = 50
export interface ParcelHit { parcel: Parcel; edge: number }

/** Grid index over the parcels. `edge` is the distance to the boundary, negative outside. */
export class Parcels {
  private cells = new Map<number, number[]>()
  private stamp: Uint32Array
  private visit = 0
  constructor(readonly list: Parcel[]) {
    this.stamp = new Uint32Array(list.length)
    list.forEach((p, i) => {
      for (let cx = Math.floor(p.box[0] / CELL); cx <= Math.floor(p.box[2] / CELL); cx++)
        for (let cz = Math.floor(p.box[1] / CELL); cz <= Math.floor(p.box[3] / CELL); cz++) {
          const key = (cx + 32768) * 65536 + cz + 32768
          const cell = this.cells.get(key)
          if (cell) cell.push(i)
          else this.cells.set(key, [i])
        }
    })
  }

  /** Visits each parcel whose outer box comes within `margin` of the rectangle once, in package order per cell. */
  private each(x0: number, z0: number, x1: number, z1: number, margin: number, fn: (p: Parcel) => boolean | void) {
    const visit = ++this.visit
    for (let cx = Math.floor((x0 - margin) / CELL); cx <= Math.floor((x1 + margin) / CELL); cx++)
      for (let cz = Math.floor((z0 - margin) / CELL); cz <= Math.floor((z1 + margin) / CELL); cz++) {
        const cell = this.cells.get((cx + 32768) * 65536 + cz + 32768)
        if (!cell) continue
        for (const i of cell) {
          if (this.stamp[i] === visit) continue
          this.stamp[i] = visit
          const p = this.list[i]
          if (p.box[0] - margin <= x1 && p.box[2] + margin >= x0 && p.box[1] - margin <= z1 && p.box[3] + margin >= z0 && fn(p)) return
        }
      }
  }

  /** Parcels whose outer box comes within `margin` of the rectangle, in package order. */
  near(x0: number, z0: number, x1: number, z1: number, margin = 0): Parcel[] {
    const found: Parcel[] = []
    this.each(x0, z0, x1, z1, margin, p => { found.push(p) })
    return found.sort((a, b) => this.list.indexOf(a) - this.list.indexOf(b))
  }

  /** The parcel containing (x, z); with `reach`, otherwise the nearest one within that distance. */
  at(x: number, z: number, reach = 0): ParcelHit | null {
    let best: ParcelHit | null = null
    this.each(x, z, x, z, reach, parcel => {
      const edge = signedEdge(parcel.rings, x, z)
      if (edge > 0) {
        best = { parcel, edge }
        return true
      }
      if (-edge <= reach && (!best || edge > best.edge)) best = { parcel, edge }
    })
    return best
  }

/** True inside a vineyard, olive grove or orchard, at least `margin` from its boundary. */
  cultivated(x: number, z: number, margin = 0) {
    const hit = this.at(x, z)
    return !!hit && hit.parcel.kind !== 'field' && hit.edge >= margin
  }
}

/** Distance to the nearest ring edge, positive inside (even-odd over all rings). */
export function signedEdge(rings: XZ[][], x: number, z: number) {
  let inside = false
  let best = Infinity
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j]
      if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside
      const ex = b.x - a.x, ez = b.z - a.z
      const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1)))
      best = Math.min(best, Math.hypot(a.x + ex * t - x, a.z + ez * t - z))
    }
  }
  return inside ? best : -best
}
