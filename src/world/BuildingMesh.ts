import { PIER_ABOVE_M, PIER_BELOW_M, PIER_GROW_M, PIER_TIDE_M, CONCRETE, WEATHERED } from './piers'
import * as THREE from 'three'
import { BuildingIndex, FAMILIES, type Footprint, type Plan, type Region, type XZ, footprintShape, paddockPlan, planBuilding, planEntrance, residentialTag, ringArea, styleAt } from './buildings'
import { buildingSurfaces, openings } from './surfaceTextures'
import { filterShadows } from './alpineMaterials'
import { ROAD_HALF_WIDTH } from './RoadMesh'
import { rng } from './noise'
import { type Boundary, type Garden, planGarden } from './gardens'
import type { TerrainField } from './TerrainMesh'

// The real buildings along the route, low-poly like the trees: walls (a stone base, a wooden
// upper floor on chalets), a gable, hipped or flat roof, and rows of windows. Merged into one
// mesh per 200 m cell, shown and hidden by distance like the roadside chunks.

const CHUNK_M = 200
const ROAD_GAP_M = 1 // a building this close to the (smoothed) road is dropped rather than cut through
const SINK_M = 0.6 // walls start this far under the lowest ground, so slopes never show a gap
const PLINTH_M = 0.5 // the stone base shows this far above the floor
// The ground near the road is shaped to the road, not the real hillside: between stacked
// hairpins it can fall tens of metres under one house. A house stands at the mean height of its
// corners (a stone basement shows on the downhill side); on ground steeper than this, none.
const MAX_SPREAD_M = 6
// A building with mapped water (0-1) this deep under a corner, a wall's middle or its centre
// stands on a concrete pier (the machine houses on the Oosterscheldekering, boathouses): from
// here the terrain is drawn more water than land, and nothing else would hold it up.
const MAX_WATER = 0.5

const BASEMENT = 0x8d877d
const OVERHANG_M = 0.4
const WINDOW_W = 0.9
const WINDOW_H = 1.25
const WINDOW_GAP = 2.8 // centre to centre
const WINDOW_OUT = 0.04 // physical stand-off from the plaster
const APRON_M = 0.9 // packed ground around houses on mapped routes
const DETAIL_M = 300 // fine dressing (quoins, surrounds, sills, aprons) is drawn within this of a chunk's centre
const WINDOW = 0x2f353c
const CHURCH_WINDOW = 0x3a3f52

/** Pattern drawn by the mapped-route shader (see SURFACE_GLSL) in metres along `u` and `v` from `o`. */
interface Surface { id: number; o: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3 }
const enum Pattern { None = 0, Plaster = 1, Boards = 2, Stone = 3, Shingles = 4, Slate = 5, Railing = 6, Flowers = 7, Gravel = 8, Beds = 9, Brick = 10, Shutter = 11, Stucco = 12, Larch = 13, Rubble = 14, Tile = 15 }
/** Physical size (m) of each pattern's texture tile, by pattern id: the vertex carries tile coordinates. */
const TILE_M: [number, number][] = [[1, 1], [3, 3], [1.6, 1.6], [2.4, 1.92], [1.04, 1.52], [2.4, 1.68], [1.2, 1], [0.8, 0.8], [2, 2], [1.2, 1.2], [1.32, 1.5], [0.45, WINDOW_H], [3, 3], [2.4, 3], [2.5, 2.2], [1.65, 2.24]]

class Builder {
  readonly doors: (XZ & { nx: number; nz: number })[] = []
  readonly entrances: (XZ & { nx: number; nz: number; floor: number; draw: (level?: number) => void })[] = []
  private uv: number[] = []
  private surf: number[] = []
  private layer: number[] = []
  constructor(readonly mapped: boolean) {}
  pos: number[] = []
  col: number[] = []
  private c = new THREE.Color()
  private linear = new Map<number, THREE.Color>() // hex → linear colour, converted once
  private ab = new THREE.Vector3()
  private ac = new THREE.Vector3()
  private d = new THREE.Vector3()

  /** A triangle, wound to face `facing` (so its normal, used for shadow bias, points out).
   * `surface` adds a shader pattern; `shades` darkens each corner (a, b, c) separately. */
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: number, shade: number, facing: THREE.Vector3,
    surface?: Surface, shades?: [number, number, number]) {
    const n = this.ab.subVectors(b, a).cross(this.ac.subVectors(c, a))
    const flip = n.dot(facing) < 0
    const order = flip ? [a, c, b] : [a, b, c]
    const tones = shades ? (flip ? [shades[0], shades[2], shades[1]] : shades) : [1, 1, 1]
    let base = this.linear.get(color)
    if (!base) this.linear.set(color, (base = new THREE.Color(color)))
    for (let k = 0; k < 3; k++) {
      const p = order[k]
      this.pos.push(p.x, p.y, p.z)
      this.c.copy(base).multiplyScalar(shade * tones[k])
      this.col.push(this.c.r, this.c.g, this.c.b)
      if (!this.mapped) continue
      this.uv.push(0, 1) // outside the openings, which stop at 232/256
      this.layer.push(0)
      if (surface) {
        this.d.subVectors(p, surface.o)
        const [tu, tv] = TILE_M[surface.id]
        this.surf.push(this.d.dot(surface.u) / tu, this.d.dot(surface.v) / tv, surface.id)
      } else this.surf.push(0, 0, Pattern.None)
    }
  }

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: number, shade: number, facing: THREE.Vector3,
    surface?: Surface, shades?: [number, number, number, number]) {
    this.tri(a, b, c, color, shade, facing, surface, shades && [shades[0], shades[1], shades[2]])
    this.tri(a, c, d, color, shade, facing, surface, shades && [shades[0], shades[2], shades[3]])
  }

  // Flag the preceding six vertices only. Keep the actual facade and its
  // shadow fixed while separating the thin layers in camera depth.
  facadeLayer(layer: 1 | 2 | 3) {
    if (this.mapped) this.layer.fill(layer, this.layer.length - 6)
  }

  /** A closed box: `base` corners (4, any order around) from y0 to y1, all faces. */
  box(base: XZ[], y0: number, y1: number, color: number, shade: number, surface?: (out: THREE.Vector3) => Surface) {
    const cx = base.reduce((a, p) => a + p.x, 0) / 4, cz = base.reduce((a, p) => a + p.z, 0) / 4
    for (let i = 0; i < 4; i++) {
      const p = base[i], q = base[(i + 1) % 4]
      const out = v((p.x + q.x) / 2 - cx, 0, (p.z + q.z) / 2 - cz).normalize()
      this.quad(v(p.x, y0, p.z), v(q.x, y0, q.z), v(q.x, y1, q.z), v(p.x, y1, p.z), color, shade, out, surface?.(out))
    }
    const top = base.map(p => v(p.x, y1, p.z))
    this.quad(top[0], top[1], top[2], top[3], color, shade * 0.9, UP)
  }

  // Assign atlas coordinates after winding correction, using the corner positions.
  opening(corners: THREE.Vector3[], out: THREE.Vector3, tile: number, tint = 0xffffff) {
    const [a, b, c, d] = corners
    this.quad(a, b, c, d, tint, 1, out)
    this.facadeLayer(tile === 3 ? 3 : 2)
    for (let i = this.pos.length / 3 - 6; i < this.pos.length / 3; i++) {
      const x = this.pos[3 * i], z = this.pos[3 * i + 2]
      this.uv[i * 2] = (tile * 128 + (x === a.x && z === a.z ? 8 : 120)) / 512
      this.uv[i * 2 + 1] = this.pos[3 * i + 1] === a.y ? 24 / 256 : 232 / 256
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    if (this.mapped) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
      g.setAttribute('facadeLayer', new THREE.Uint8BufferAttribute(this.layer, 1))
      g.setAttribute('surface', new THREE.Float32BufferAttribute(this.surf, 3))
    }
    g.computeVertexNormals()
    return g
  }
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const UP = new THREE.Vector3(0, 1, 0)

/** Corners of the shape's box, grown by `grow` metres on every side. */
function boxRing(s: ReturnType<typeof footprintShape>, grow = 0): XZ[] {
  const { centre: c, axis: u } = s
  const L = s.halfLong + grow
  const W = s.halfShort + grow
  const w = { x: -u.z, z: u.x }
  return [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => ({ x: c.x + u.x * L * i + w.x * W * j, z: c.z + u.z * L * i + w.z * W * j }))
}

/** Packed gravel along one wall, darkest where it meets the wall, following the
 * ground and stopping short of the road. Corners are closed by the next wall's strip. */
function apron(b: Builder, field: TerrainField, p: XZ, nx: number, nz: number, ex: number, ez: number, len: number, shape: ReturnType<typeof footprintShape>) {
  const steps = Math.max(1, Math.ceil(len / 2))
  const point = (t: number, out: number) => {
    const x = p.x + ex * t + nx * out, z = p.z + ez * t + nz * out
    return v(x, field.surfaceAt(x, z) + 0.05, z)
  }
  const width = (t: number) => {
    const x = p.x + ex * t + nx * APRON_M, z = p.z + ez * t + nz * APRON_M
    return field.distanceToRoad(x, z, 8) < ROAD_HALF_WIDTH + 0.4 ? 0.25 : APRON_M
  }
  const gravel: Surface = { id: Pattern.Gravel, o: v(shape.centre.x, 0, shape.centre.z), u: v(1, 0, 0), v: v(0, 0, 1) }
  for (let k = 0; k < steps; k++) {
    // Extend past both ends by the apron width so neighbouring walls' strips overlap at corners.
    const t0 = k === 0 ? -APRON_M : (len * k) / steps, t1 = k === steps - 1 ? len + APRON_M : (len * (k + 1)) / steps
    const corners = [point(t0, 0.02), point(t1, 0.02), point(t1, width(t1)), point(t0, width(t0))] as const
    if (field.landscape?.scenery?.features.village && corners.some((p, i) => {
      const q = corners[(i + 1) % corners.length]
      return Math.abs(p.y - q.y) > 0.28 * Math.hypot(p.x - q.x, p.z - q.z) ||
        field.distanceToEdge(p.x, p.z, 10) < 0.35
    })) continue
    b.quad(...corners, 0x9b9282, 1, UP, gravel, [0.38, 0.38, 1, 1])
  }
}

/** Low boundary walls stop on either side of the entrance. Follow the
 * ground in short courses and reserve their footprints for later planting. */
function gate(b: Builder, field: TerrainField, centre: XZ, nx: number, nz: number, width: number,
  blocked: (x: number, z: number) => boolean, walks: BuildingIndex) {
  const walls: XZ[][] = []
  const post = (t: number, offset: number) => {
    const x = centre.x - nz * t + nx * offset, z = centre.z + nx * t + nz * offset
    return v(x, field.surfaceAt(x, z), z)
  }
  const along = v(-nz, 0, nx), out = v(nx, 0, nz)
  const stone = { id: Pattern.Stone, o: post(0, 0), u: along, v: UP }
  for (const sign of [-1, 1]) {
    const at = (u: number, d: number) => post(sign * (width + u), d)
    for (let i = 0; i < 6; i++) {
      const t = i ? 0.4 + (i - 1) * 0.72 : 0
      const end = i ? t + 0.72 : 0.4
      const depth = i ? 0.13 : 0.2
      const base = [at(t, depth), at(end, depth), at(end, -depth), at(t, -depth)]
      if (base.some(p => blocked(p.x, p.z) || field.distanceToEdge(p.x, p.z, 10) < 1.15 ||
        field.landscape!.water(p.x, p.z) > 0.2)) break
      const low = Math.min(...base.map(p => p.y)), high = Math.max(...base.map(p => p.y))
      if (high - low > 0.24) break
      walls.push(base)
      const top = high + (i ? 0.54 : 0.91)
      b.box(base, low - 0.12, top, 0xb9ac94, 0.95, face => ({ ...stone, u: Math.abs(face.dot(out)) > 0.5 ? along : out }))
      const cap = [at(t, depth + 0.03), at(end, depth + 0.03), at(end, -depth - 0.03), at(t, -depth - 0.03)]
      b.box(cap, top, top + 0.075, 0x918b7f, 1)
    }
  }
  for (const wall of walls) walks.add(wall)
}

/** Short pedestrian approaches only where a clear, gentle route reaches the verge. */
function approaches(b: Builder, field: TerrainField, houses: BuildingIndex, yards: BuildingIndex,
  paths?: XZ[][], reserved?: BuildingIndex) {
  for (const { x, z, nx, nz } of b.doors) {
    const start = field.distanceToRoad(x, z, 21)
    if (start < 6 || start > 20) continue
    const width = 0.65
    const gravel = { id: Pattern.Gravel, o: v(x, 0, z), u: v(-nz, 0, nx), v: v(nx, 0, nz) }
    const rows: THREE.Vector3[][] = []
    let previous = start
    for (let d = 0.7; d <= 21; d += 0.65) {
      const px = x + d * nx, pz = z + d * nz
      const gap = field.distanceToRoad(px, pz, 22)
      if (reserved?.blocked(px, pz, width + 0.05) || gap >= previous || houses.blocked(px, pz, 0.66) || yards.blocked(px, pz, width + 0.01)) break
      if ((field.landscape?.water(px, pz) ?? 0) >= MAX_WATER) break // no path across the water
      const row = [-width, width].map(s => {
        const u = px - nz * s, w = pz + nx * s
        return v(u, field.surfaceAt(u, w) + 0.065, w)
      })
      const last = rows[rows.length - 1]
      if (Math.abs(row[0].y - row[1].y) > 0.25 || (last && row.some((p, i) => Math.abs(p.y - last[i].y) > 0.18))) break
      rows.push(row)
      previous = gap
      if (gap < ROAD_HALF_WIDTH + 1.45) {
        for (let i = 1; i < rows.length; i++) {
          paths?.push([rows[i - 1][0], rows[i - 1][1], rows[i][1], rows[i][0]])
          b.quad(rows[i - 1][0], rows[i - 1][1], rows[i][1], rows[i][0], 0xb9a892, 1, UP, gravel)
        }
        break
      }
    }
  }
}

export interface SiteWalk { width: number; points: XZ[] }

/** Short paved strips from the route's mapped pedestrian and service approaches. */
function siteWalks(b: Builder, field: TerrainField, walks: SiteWalk[], blocked: (x: number, z: number) => boolean) {
  const rings: XZ[][] = []
  const tracks: { a: XZ; b: XZ; width: number }[] = []
  for (const { points, width } of walks) {
    const rows = points.map((p, i) => {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(i + 1, points.length - 1)]
      const side = v(a.z - b.z, 0, b.x - a.x).normalize().multiplyScalar(width / 2)
      return [v(p.x - side.x, 0, p.z - side.z), v(p.x + side.x, 0, p.z + side.z)]
    })
    for (let i = 1; i < rows.length; i++) {
      const a = points[i - 1], end = points[i]
      const n = Math.ceil(Math.hypot(end.x - a.x, end.z - a.z))
      const row = (t: number) => rows[i - 1].map((p, side) => {
        const q = p.clone().lerp(rows[i][side], t)
        const y = field.surfaceAt(q.x, q.z)
        return q.setY(y + 0.035)
      })
      const surface = { id: Pattern.Gravel, o: v(a.x, 0, a.z), u: v(1, 0, 0), v: v(0, 0, 1) }
      let prev = row(0)
      for (let k = 1; k <= n; k++) {
        const next = row(k / n)
        const ring = [prev[0], prev[1], next[1], next[0]]
        const centre = prev[0].clone().lerp(next[1], 0.5)
        if ([...ring, centre].every(p => !blocked(p.x, p.z) && field.distanceToEdge(p.x, p.z, 12) >= 0.42) &&
          ring.every((p, j) => {
            const q = ring[(j + 1) % ring.length]
            return Math.abs(p.y - q.y) <= 0.28 * Math.hypot(p.x - q.x, p.z - q.z)
          })) {
          b.quad(ring[0], ring[1], ring[2], ring[3], 0xaaa095, 1, UP, surface)
          rings.push(ring)
          const from = prev[0].clone().lerp(prev[1], 0.5), to = next[0].clone().lerp(next[1], 0.5)
          if (from.x !== to.x || from.z !== to.z) tracks.push({ a: from, b: to, width })
        }
        prev = next
      }
    }
  }
  const distance = (x: number, z: number) => {
    let best = Infinity
    for (const { a, b, width } of tracks) {
      const dx = b.x - a.x, dz = b.z - a.z
      const t = THREE.MathUtils.clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1)
      best = Math.min(best, Math.hypot(a.x + dx * t - x, a.z + dz * t - z) - width / 2)
    }
    return best
  }
  return { distance, rings }
}

/** A garden fence on the ground from `run.a` to `run.b`: posts about every 2 m, two rails,
 * and on a picket fence pointed pales between them; nothing across the gate. */
function fence(b: Builder, field: TerrainField, run: Boundary) {
  const { a, b: c } = run
  const len = Math.hypot(c.x - a.x, c.z - a.z)
  if (len < 0.3 || run.kind === 'hedge') return
  const ex = (c.x - a.x) / len, ez = (c.z - a.z) / len
  const side = v(-ez, 0, ex)
  const picket = run.kind === 'picket'
  const height = picket ? 1.0 : 1.15
  const wood = picket ? 0x9c8b70 : 0x85725c
  const grain: Surface = { id: Pattern.Boards, o: v(a.x, 0, a.z), u: v(ex, 0, ez), v: UP }
  const spans = Math.max(1, Math.ceil(len / 2))
  const stops = Array.from({ length: spans + 1 }, (_, k) => (k * len) / spans)
  let gate: [number, number] | null = null
  if (run.gate !== undefined && len > 3) {
    gate = [run.gate * len - 0.6, run.gate * len + 0.6]
    // Keep the two jambs. Remove regular posts in the opening and merge
    // short spans before emitting rails so neither side ends in space.
    for (let k = stops.length - 2; k > 0; k--) {
      if (stops[k] > gate[0] - 0.2 && stops[k] < gate[1] + 0.2) stops.splice(k, 1)
    }
    stops.push(...gate)
    stops.sort((p, q) => p - q)
  }
  // The ground at each post; straight between posts.
  const ground = stops.map((t) => field.surfaceAt(a.x + ex * t, a.z + ez * t))
  const at = (t: number, k: number, y: number, out = 0) => {
    const t0 = stops[k - 1], g = ground[k - 1] + ((ground[k] - ground[k - 1]) * (t - t0)) / (stops[k] - t0)
    return v(a.x + ex * t + side.x * out, g + y, a.z + ez * t + side.z * out)
  }
  stops.forEach((t, k) => {

    for (const [dx, dz] of [[ex, ez], [side.x, side.z]]) {
      const p = v(a.x + ex * t - dx * 0.05, ground[k] - 0.1, a.z + ez * t - dz * 0.05), q = v(p.x + dx * 0.1, p.y, p.z + dz * 0.1)
      b.quad(p, q, q.clone().setY(ground[k] + height), p.clone().setY(ground[k] + height), wood, 0.85, v(-dz, 0, dx), grain)
    }
    if (!k) return
    const t0 = stops[k - 1]
    if (gate && t0 >= gate[0] - 0.01 && t <= gate[1] + 0.01) return
    const thick = picket ? 0.07 : 0.09
    for (const y of picket ? [0.3, 0.75] : [0.45, 0.95]) {
      b.quad(at(t0, k, y, 0.06), at(t, k, y, 0.06), at(t, k, y + thick, 0.06), at(t0, k, y + thick, 0.06), wood, 0.95, side, grain)
    }
    if (!picket) return
    const n = Math.floor((t - t0) / 0.21)
    for (let i = 1; i < n; i++) {
      const m = t0 + ((t - t0) * i) / n
      const p = at(m - 0.04, k, -0.05, 0.1), q = at(m + 0.04, k, -0.05, 0.1)
      const top = p.y + height - 0.05
      const P = p.clone().setY(top - 0.06), Q = q.clone().setY(top - 0.06)
      b.quad(p, q, Q, P, wood, 1, side, grain)
      b.tri(P, Q, at(m, k, 0, 0.1).setY(top + 0.02), wood, 1, side, grain)
    }
  })
}

/** A vegetable bed: dark soil and rows of greens, following the ground. */
function bed(b: Builder, field: TerrainField, ring: XZ[]) {
  const [A, B, , D] = ring
  const steps = Math.max(1, Math.ceil(Math.hypot(B.x - A.x, B.z - A.z) / 2))
  const at = (t: number, s: number) => {
    const x = A.x + (B.x - A.x) * t + (D.x - A.x) * s, z = A.z + (B.z - A.z) * t + (D.z - A.z) * s
    return v(x, field.surfaceAt(x, z) + 0.07, z)
  }
  const u = v(B.x - A.x, 0, B.z - A.z).normalize(), across = v(D.x - A.x, 0, D.z - A.z).normalize()
  const soil: Surface = { id: Pattern.Beds, o: v(A.x, 0, A.z), u, v: across }
  for (let k = 0; k < steps; k++) {
    b.quad(at(k / steps, 0), at((k + 1) / steps, 0), at((k + 1) / steps, 1), at(k / steps, 1), 0xffffff, 1, UP, soil)
  }
}

/** Wooden balconies with flower boxes across a gable, one per upper floor. */
function balconies(b: Builder, fine: Builder, p: XZ, ex: number, ez: number, out: THREE.Vector3, len: number, floor: number, levelM: number, plan: Plan, shade: number, dress: Dress) {
  const depth = 1.05, from = 0.45, to = len - 0.45
  if (to - from < 2) return
  const wood = plan.upper ?? 0x7d5434
  const at = (t: number, d: number, y: number) => v(p.x + ex * t + out.x * d, y, p.z + ez * t + out.z * d)
  const along = { o: at(from, 0, floor), u: v(ex, 0, ez), v: UP }
  for (let k = 1; k < plan.levels; k++) {
    const y = floor + k * levelM
    // Slab with a fascia.
    b.quad(at(from, 0, y), at(to, 0, y), at(to, depth, y), at(from, depth, y), 0x7a5a3e, shade, UP, { id: Pattern.Boards, ...along, o: at(from, 0, 0), v: out })
    b.quad(at(from, depth, y - 0.16), at(to, depth, y - 0.16), at(to, depth, y), at(from, depth, y), 0x5d4330, shade, out)
    b.quad(at(from, 0, y - 0.16), at(to, 0, y - 0.16), at(to, depth, y - 0.16), at(from, depth, y - 0.16), 0x4e3828, shade * 0.75, v(0, -1, 0))
    // Sawn-board railing on three sides.
    const rail = y + 1
    b.quad(at(from, depth, y), at(to, depth, y), at(to, depth, rail), at(from, depth, rail), wood, shade, out, { id: Pattern.Railing, ...along, o: at(from, 0, y) })
    for (const t of [from, to]) {
      const side = v(ex * (t === from ? -1 : 1), 0, ez * (t === from ? -1 : 1))
      b.quad(at(t, 0, y), at(t, depth, y), at(t, depth, rail), at(t, 0, rail), wood, shade * 0.92, side,
        { id: Pattern.Railing, o: at(t, 0, y), u: out, v: UP })
    }
    // A projecting handrail catches direct light even on a shaded balcony.
    b.quad(at(from, depth - 0.07, rail), at(to, depth - 0.07, rail),
      at(to, depth + 0.07, rail), at(from, depth + 0.07, rail), 0xb18a61, shade, UP)
    // Timber uprights and the exposed ends of the joists supporting each bay.
    const bays = Math.ceil((to - from) / 2.4)
    for (let j = 0; j <= bays; j++) {
      const t = from + (to - from) * j / bays
      const corners = (d0: number, d1: number, r: number) =>
        [at(t - r, d0, y), at(t + r, d0, y), at(t + r, d1, y), at(t - r, d1, y)]
      fine.box(corners(depth - 0.055, depth + 0.055, 0.055), y - 0.12, rail + 0.075, wood, shade * 0.8)
      fine.box(corners(0, depth + 0.09, 0.085), y - 0.32, y - 0.16, wood, shade * 0.85)
      if (!dress.flowers || j === bays || (j + k) % 4 === 0) continue
      const centre = t + (to - from) / bays / 2
      const half = Math.min(0.68, (to - from) / bays * 0.38)
      const l = centre - half, r = centre + half
      fine.box([at(l, depth, y), at(r, depth, y), at(r, depth + 0.23, y), at(l, depth + 0.23, y)],
        rail - 0.23, rail - 0.045, 0x78442f, shade)
      geraniums(fine, (x, h, d) => at(x, depth + d, rail - 0.045 + h), l, r, out, along.u, shade)
    }
  }
}

// A broken crest and overhanging leaves along the lip of a planter.
function geraniums(b: Builder, at: (x: number, h: number, d: number) => THREE.Vector3,
  left: number, right: number, out: THREE.Vector3, along: THREE.Vector3, shade: number) {
  const count = Math.ceil((right - left) / 0.15)
  const flowers = { id: Pattern.Flowers, o: at(0, 0, 0), u: along, v: UP }
  const knot = (i: number) => {
    const x = left + (right - left) * i / count
    const h = i === 0 || i === count ? 0.045 : 0.13 + 0.032 * Math.sin(x * 13 + Math.cos(x * 7))
    return [at(x, -0.06 + 0.035 * Math.sin(x * 17), 0.26), at(x, h, 0.18), at(x, 0, 0.05)]
  }
  let prev = knot(0)
  for (let i = 1; i <= count; i++) {
    const next = knot(i)
    b.quad(prev[0], next[0], next[1], prev[1], 0xffffff, shade, out, flowers)
    b.quad(prev[1], next[1], next[2], prev[2], 0xffffff, shade, UP, flowers)
    prev = next
  }
}

const DOOR_HALF_M = 0.52
const DOOR_M = 2.1
const DOOR_TINTS = [0xffffff, 0xe2ead8, 0xf3dccd, 0xd9d3c6]

/**
 * A front door standing on the ground in front of it, or on the floor where the ground
 * falls away, with stone steps up to it. It and its frame stand proud of the stone base
 * (6 cm out), so the base never covers its foot. On most houses, a small roof over it.
 * `at(dx, y, depth)` is a point `dx` along the wall from the door's centre line, `depth` out.
 */
function doorway(b: Builder, fine: Builder, at: (dx: number, y: number, depth?: number) => THREE.Vector3, out: THREE.Vector3, along: THREE.Vector3,
  floor: number, plan: Plan, shade: number, dress?: Dress, landing?: number) {
  const step = at(0, 0, 0.6)
  const ground = landing ?? (dress ? dress.deck ?? dress.field.surfaceAt(step.x, step.z) : floor)
  const bottom = Math.max(floor + 0.03, ground + 0.02)
  const top = bottom + DOOR_M
  const front = 0.045 // `at` is already 4 cm off the wall
  if (dress) {
    // Steps: as many 18 cm risers as reach the ground (at most five), each 30 cm deeper than the one above.
    const rise = bottom - ground
    const n = rise > 0.1 ? Math.min(5, Math.ceil(rise / 0.18)) : 0
    const half = DOOR_HALF_M + 0.25, foot = ground - 0.25
    for (let k = 0; k < n; k++) {
      const y = bottom - (k * rise) / n, d = 0.06 + (k + 1) * 0.3
      const stone = 0xa8a196, tone = shade * (0.98 - k * 0.04)
      b.quad(at(-half, foot, d), at(half, foot, d), at(half, y, d), at(-half, y, d), stone, tone * 0.86, out)
      b.quad(at(-half, y, 0.02), at(half, y, 0.02), at(half, y, d), at(-half, y, d), stone, tone * 1.05, UP)
      for (const side of [-1, 1]) {
        b.quad(at(half * side, foot, 0.02), at(half * side, foot, d), at(half * side, y, d), at(half * side, y, 0.02), stone, tone * 0.8,
          v(along.x * side, 0, along.z * side))
      }
    }
    // A frame round the top and sides: painted on plastered houses, otherwise dark timber.
    const m = dress.surround != null ? 0.15 : 0.08
    fine.quad(at(-DOOR_HALF_M - m, bottom, front - 0.015), at(DOOR_HALF_M + m, bottom, front - 0.015),
      at(DOOR_HALF_M + m, top + m, front - 0.015), at(-DOOR_HALF_M - m, top + m, front - 0.015), dress.surround ?? 0x4a3828, shade, out)
    fine.facadeLayer(1)
    if (dress.field.landscape?.scenery?.features.village) {
      const lintel = top + m
      fine.quad(at(-0.8, lintel, 0.09), at(0.8, lintel, 0.09), at(0.8, lintel + 0.13, 0.09),
        at(-0.8, lintel + 0.13, 0.09), plan.upper ?? 0x705542, shade, out)
    }
    if (plan.kind === 'house' && dress.rand() < 0.6) {
      // A small shingled roof over the door on two timber brackets.
      const w = DOOR_HALF_M + 0.4, y = top + m + 0.35
      const roofing = { id: Pattern.Shingles, o: at(0, y, 0), u: along, v: v(out.x, -0.5, out.z).normalize() }
      b.quad(at(-w, y, 0), at(w, y, 0), at(w, y - 0.32, 0.85), at(-w, y - 0.32, 0.85), plan.roofColor, shade, v(out.x, 2, out.z), roofing)
      b.quad(at(-w, y - 0.32, 0.85), at(w, y - 0.32, 0.85), at(w, y - 0.44, 0.85), at(-w, y - 0.44, 0.85), 0x5b4130, shade, out)
      for (const side of [-1, 1]) {
        const u = (w - 0.12) * side
        fine.quad(at(u - 0.04, y - 0.85, 0.02), at(u + 0.04, y - 0.85, 0.02), at(u + 0.04, y - 0.3, 0.75), at(u - 0.04, y - 0.3, 0.75),
          0x5b4130, shade * 0.9, v(along.x * side, 0, along.z * side))
      }
    }
  }
  b.opening([at(-DOOR_HALF_M, bottom, front), at(DOOR_HALF_M, bottom, front), at(DOOR_HALF_M, top, front), at(-DOOR_HALF_M, top, front)], out, 3,
    dress ? DOOR_TINTS[Math.floor(dress.rand() * DOOR_TINTS.length)] : 0xffffff)
}

/** Per-building details on mapped routes. */
interface Dress { residential?: boolean; shutter: number; rand: () => number; field: TerrainField; deck?: number; siteAccess?: boolean; surround: number | null; balconies: Set<number>; flowers: boolean; brick: boolean; stone?: boolean; shutters: boolean }

const wallSurface = (p: XZ, ex: number, ez: number, floor: number, id: Pattern): Surface =>
  ({ id, o: v(p.x, floor, p.z), u: v(ex, 0, ez), v: UP })

// A dormer intersects the main roof at the exact rise of each cheek and ridge.
// Local x runs along the eave and d runs back up the slope in horizontal metres.
function dormer(b: Builder, at: (x: number, d: number, h: number) => THREE.Vector3,
  out: THREE.Vector3, along: THREE.Vector3, slope: number, roof: Surface, plan: Plan, shade: number, boards: Pattern, tile: number) {
  const peak = 1.65, head = 1.18
  const timber = boards === Pattern.Boards || boards === Pattern.Larch ? plan.upper ?? 0x70513b : plan.wall
  const siding = { id: boards, o: at(0, 0, 0), u: along, v: UP }
  b.quad(at(-0.83, 0, 0), at(0.83, 0, 0), at(0.83, 0, head), at(-0.83, 0, head), timber, shade, out, siding)
  b.tri(at(-0.83, 0, head), at(0.83, 0, head), at(0, 0, peak), timber, shade * 0.7, out, siding)
  b.opening([at(-0.56, -0.02, 0.16), at(0.56, -0.02, 0.16), at(0.56, -0.02, 1.02), at(-0.56, -0.02, 1.02)], out, tile)
  for (const sign of [-1, 1]) {
    const x = sign * 0.83, side = along.clone().multiplyScalar(sign)
    b.tri(at(x, 0, 0), at(x, head / slope, head), at(x, 0, head), timber, shade, side, { ...siding, u: out })
    const edge = at(sign, -0.22, head), ridge = at(0, -0.22, peak + 0.1)
    b.quad(edge, at(sign, head / slope, head), at(0, (peak + 0.1) / slope, peak + 0.1), ridge,
      plan.roofColor, shade, UP, { id: roof.id, o: ridge, u: out, v: edge.clone().sub(ridge).normalize() })
    b.quad(edge, ridge, ridge.clone().setY(ridge.y - 0.12), edge.clone().setY(edge.y - 0.12), 0x513725, shade, out)
  }
}

// A three-sided projecting upper window with a copper cap and tapered corbel.
function oriel(b: Builder, at: (x: number, y: number, d: number) => THREE.Vector3,
  bottom: number, top: number, tile: number, plan: Plan, shade: number, finish: Pattern) {
  const edge = [[-1.08, -0.04], [-0.65, 0.62], [0.65, 0.62], [1.08, -0.04]]
  const wood = plan.upper ?? 0x68432e
  for (let i = 0; i < 3; i++) {
    const [x0, d0] = edge[i], [x1, d1] = edge[i + 1]
    const point = (t: number, y: number, scale = 1) =>
      at((x0 + t * (x1 - x0)) * scale, y, (d0 + 0.04 + t * (d1 - d0)) * scale - 0.04)
    const out = point(0.5, 0).sub(at(0, 0, -0.04)).normalize()
    const surface = { id: finish, o: point(0, bottom), u: point(1, 0).sub(point(0, 0)).normalize(), v: UP }
    const band = (y0: number, y1: number, s0: number, s1: number, color: number) =>
      b.quad(point(0, y0, s0), point(1, y0, s0), point(1, y1, s1), point(0, y1, s1), color, shade, out, surface)
    band(bottom - 0.95, bottom - 0.65, 0.64, 1, plan.wall)
    band(bottom - 0.65, bottom - 0.61, 1, 1, wood)
    b.tri(at(0, bottom - 0.95, -0.04), point(0, bottom - 0.95, 0.64), point(1, bottom - 0.95, 0.64),
      plan.wall, shade * 0.7, v(0, -1, 0))
    band(bottom - 0.61, bottom - 0.1, 1, 1, plan.wall)
    band(bottom - 0.1, bottom, 1, 1, wood)
    for (const t of [0, 0.92]) b.quad(point(t, bottom), point(t + 0.08, bottom),
      point(t + 0.08, top), point(t, top), wood, shade, out)
    b.opening([point(0.08, bottom), point(0.92, bottom), point(0.92, top), point(0.08, top)], out, tile)
    band(top, top + 0.13, 1, 1.12, wood)
    b.tri(point(0, top + 0.13, 1.12), point(1, top + 0.13, 1.12), at(0, top + 0.56, -0.04), 0x565956, shade, UP)
  }
}

/** `fine` takes the dressing too small to see or to cast a shadow from afar. */
function addBuilding(b: Builder, ring: XZ[], shape: ReturnType<typeof footprintShape>, plan: Plan, ground: { min: number; mean: number }, shade: number, dress?: Dress, fine = b) {
  const base = ground.min - SINK_M
  const floor = ground.mean
  const eave = floor + plan.wallM
  const ccw = ringArea(ring) > 0
  const levelM = plan.kind === 'church' ? plan.wallM : (plan.wallM - 0.3) / plan.levels

  // Keep the variation independent of the random sequence for doors and gardens.
  const windowStyle = rng(Math.round(shape.centre.x * 103 + shape.centre.z * 503))
  const frameStyle = Math.floor(windowStyle() * 3)
  const frameTint = [0xffffff, 0xe7d6ba, 0xe3e6e5][frameStyle]
  const landscape = dress?.field.landscape
  const region = landscape?.architecture
  const home = dress?.residential && dress.deck === undefined
  const village = home && landscape?.scenery?.features.village
  const chalet = region === 'alpine' && landscape?.environment.style !== 'pyrenean'
  const mountain = region === 'alpine' || region === 'french-alpine'
  const northern = region === 'english' || region === 'lowlands'
  const finishes = home && landscape?.houseSurfaces
  // Only spend vertices on the reveals and rafters visible from the route.
  // Keep the same material, spacing and silhouette on the houses behind them.
  const close = home && (village || dress.field.distanceToEdge(shape.centre.x, shape.centre.z, 65 + shape.halfLong) < 55 + shape.halfLong)
  const overhang = !home ? OVERHANG_M : chalet ? 0.76 : mountain ? 0.52 : northern ? 0.29 : 0.42
  const spacing = home ? 2.38 + windowStyle() * 0.64 : WINDOW_GAP
  const windowWidth = home ? (northern ? 0.94 : 1.08) + windowStyle() * 0.23 : WINDOW_W
  const plaster = finishes ? Pattern.Stucco : Pattern.Plaster
  const boards = finishes ? Pattern.Larch : Pattern.Boards
  const stonework = finishes ? Pattern.Rubble : Pattern.Stone
  const masonry = dress?.brick ? Pattern.Brick : dress?.stone ? stonework : plaster
  const painted = region === 'english' ? 0 : region === 'lowlands' ? 2 : 1
  const frame = (variant: number) => {
    if (!home) return variant
    if (northern) return frameStyle === 1 && region === 'lowlands' ? 1 : painted
    if (region === 'french-alpine' || landscape?.environment.style === 'pyrenean') return 1
    return frameStyle === 2 ? 1 : variant === 2 ? 2 : 0
  }
  // Walls, in bands: stone base, ground floor, wooden upper floors.
  const bands: [number, number, number][] = []
  const plinth = plan.plinth ?? (floor - ground.min > 1 ? BASEMENT : null)
  const plinthTop = plinth !== null ? Math.min(eave, floor + (plan.plinth !== null ? PLINTH_M : 0)) : base
  if (plinth !== null) bands.push([base, plinthTop, plinth])
  const timberFloor = home && plan.levels > 2 ? plan.levels - 1 : 1
  const upperFrom = plan.upper !== null ? Math.min(eave, floor + timberFloor * levelM + 0.3) : eave
  bands.push([plinthTop, upperFrom, plan.wall])
  if (plan.upper !== null) bands.push([upperFrom, eave, plan.upper])
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]
    const q = ring[(i + 1) % ring.length]
    const len = Math.hypot(q.x - p.x, q.z - p.z)
    if (len < 0.05) continue
    // Outward normal of edge p→q.
    const nx = ((ccw ? 1 : -1) * (q.z - p.z)) / len
    const nz = ((ccw ? -1 : 1) * (q.x - p.x)) / len
    const out = v(nx, 0, nz)
    const ex = (q.x - p.x) / len, ez = (q.z - p.z) / len
    const mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2
    const frontage = village && len > 4 && dress.field.distanceToEdge(mx + 2 * nx, mz + 2 * nz, 24) <
      dress.field.distanceToEdge(mx, mz, 24) - 0.9
    if (frontage && plan.levels > 1 && len < 25 && !dress.balconies.has(i) &&
      (plan.upper || Math.sin(mx * 43 + mz) > 0) && [0, 0.5, 1].every(t =>
        dress.field.distanceToEdge(p.x + ex * len * t + nx * 1.3, p.z + ez * len * t + nz * 1.3, 10) > 0.95)) {
      dress.balconies.add(i)
    }
    const n = Math.max(1, Math.floor((len - 1.2) / spacing))
    const bay = close && (chalet || region === 'english' || landscape?.scenery?.id === 'mosel') && plan.roof !== 'flat' && !dress.balconies.has(i) && n >= 3 &&
      levelM >= 2.85 && (frontage || Math.cos(mx * 37 + mz) > 0.35)
    const recessed = close && len >= 2.2 && levelM > 2.45
    const widthM = recessed ? Math.min(windowWidth, len / n - 1.1) : WINDOW_W
    const centre = (column: number) => len * (column + 0.5) / n
    const sill = (row: number) => floor + 0.9 + row * levelM
    for (const [y0, y1, color] of bands) {
      if (y1 - y0 < 0.01) continue
      if (!dress) {
        b.quad(v(p.x, y0, p.z), v(q.x, y0, q.z), v(q.x, y1, q.z), v(p.x, y1, p.z), color, shade, out)
        continue
      }
      const stone = color === plinth && y0 === base
      const id = stone ? (northern && home ? plaster : stonework)
        : color === plan.upper || plan.kind === 'barn' ? boards : masonry
      // The stone base stands 6 cm proud of the wall, with a ledge on top.
      const o = stone ? 0.06 : 0
      const P = { x: p.x + nx * o - ex * o, z: p.z + nz * o - ez * o }, Q = { x: q.x + nx * o + ex * o, z: q.z + nz * o + ez * o }
      if (recessed && !stone) {
        // Leave real holes for the windows. Full-width spandrels above and
        // below each row share their texture origin with the intervening piers.
        const wall = wallSurface(p, ex, ez, floor, id)
        const point = (t: number, y: number) => v(p.x + ex * t, y, p.z + ez * t)
        const panel = (l: number, r: number, low: number, high: number, below = 1, above = 1) => {
          if (high <= low) return
          b.quad(point(l, low), point(r, low), point(r, high), point(l, high), color, shade, out, wall, [below, below, above, above])
        }
        let bottom = y0
        for (let row = 0; row < plan.levels; row++) {
          const low = sill(row), high = low + WINDOW_H
          if (low < y0 || high > y1 || high > eave - 0.25) continue
          const balcony = row > 0 && dress.balconies.has(i)
          panel(0, len, bottom, low, bottom === y0 ? 0.74 : 1, balcony ? 0.55 : 0.94)
          for (let column = 0; column <= n; column++) {
            panel(column ? centre(column - 1) + widthM / 2 : 0, column < n ? centre(column) - widthM / 2 : len,
              low, high, balcony ? 0.55 : 0.96, 1)
          }
          bottom = high
        }
        panel(0, len, bottom, y1, 1, y1 === eave ? 0.4 : 0.63)
        continue
      }
      b.quad(v(P.x, y0, P.z), v(Q.x, y0, Q.z), v(Q.x, y1, Q.z), v(P.x, y1, P.z), color, shade, out, wallSurface(P, ex, ez, floor, id),
        y1 === eave ? [1, 1, 0.68, 0.68] : stone ? [0.55, 0.55, 1, 1] : undefined)
      if (stone) b.quad(v(p.x, y1, p.z), v(q.x, y1, q.z), v(Q.x, y1, Q.z), v(P.x, y1, P.z), color, shade * 1.08, UP)
    }
    if (dress && plan.upper !== null && upperFrom < eave) {
      // The bottom of the boarded storey terminates in a projecting timber beam.
      const edge = (t: number, y: number, d: number) => v(p.x + ex * t + nx * d, upperFrom + y, p.z + ez * t + nz * d)
      fine.quad(edge(-0.09, -0.12, 0.09), edge(len + 0.09, -0.12, 0.09), edge(len + 0.09, 0.06, 0.09),
        edge(-0.09, 0.06, 0.09), plan.upper, shade * 0.78, out, undefined, [0.6, 0.6, 1, 1])
      fine.quad(edge(0, -0.12, 0), edge(len, -0.12, 0), edge(len + 0.09, -0.12, 0.09),
        edge(-0.09, -0.12, 0.09), plan.upper, shade * 0.5, v(0, -1, 0))
    }
    if (dress && dress.deck === undefined) apron(fine, dress.field, p, nx, nz, ex, ez, len, shape)
    if (dress?.surround != null && plan.kind === 'house') {
      // Painted quoins at both corners, alternating long and short, wrapping round with the next wall.
      for (const [t, dir] of [[0, 1], [len, -1]] as const) {
        let y = plinthTop + 0.05, n = 0
        while (y + 0.4 < (plan.upper !== null ? upperFrom : eave - 0.3)) {
          const width = n++ % 2 ? 0.3 : 0.5
          const a = v(p.x + ex * t + nx * 0.015, y, p.z + ez * t + nz * 0.015)
          const c = a.clone().add(v(ex * width * dir, 0, ez * width * dir))
          fine.quad(a, c, c.clone().setY(y + 0.38), a.clone().setY(y + 0.38), dress.surround, shade, out)
          y += 0.44
        }
      }
    }
    if (dress?.balconies.has(i)) balconies(b, fine, p, ex, ez, out, len, floor, levelM, plan, shade, dress)
    if (b.mapped && plan.roof !== 'flat') {
      const at = (point: XZ, y: number) => v(point.x + nx * 0.025, y, point.z + nz * 0.025)
      if (dress && i % 2 === 0 && len > 4) {
        const pipe = (t: number, y: number, depth: number) => v(p.x + ex * t + nx * depth, y, p.z + ez * t + nz * depth)
        const gutter = home ? eave - overhang * Math.tan(plan.pitch) - 0.08 : eave - 0.12
        const reach = home ? overhang + 0.025 : 0.35
        const elbow = home ? gutter - 0.4 : eave - 0.48
        for (const side of [-1, 1]) {
          const t = 0.33 + side * 0.062
          fine.quad(pipe(t, base, 0.075), pipe(0.33, base, 0.15), pipe(0.33, elbow, 0.15), pipe(t, elbow, 0.075),
            0x564f45, shade * (side < 0 ? 0.72 : 1.28), out)
        }
        fine.quad(pipe(0.27, elbow, 0.14), pipe(0.39, elbow, 0.14), pipe(0.39, gutter, reach), pipe(0.27, gutter, reach), 0x564f45, shade, out)
      }
      b.quad(at(p, eave - 0.22), at(q, eave - 0.22), at(q, eave), at(p, eave), 0x564236, shade, out)
    }
    if (!plan.windows || len < 2.2) continue
    // Rows of windows, one per level (a church: one row of tall ones).
    const tall = plan.kind === 'church'
    const rows = tall ? 1 : plan.levels
    for (let k = 0; k < rows; k++) {
      const y0 = tall ? floor + 2 : sill(k)
      const y1 = y0 + (tall ? Math.min(4, plan.wallM - 3) : WINDOW_H)
      if (y1 > eave - 0.25) break
      for (let w = 0; w < n; w++) {
        const t = centre(w)
        const ex = (q.x - p.x) / len
        const ez = (q.z - p.z) / len
        const cx = p.x + ex * t + nx * WINDOW_OUT
        const cz = p.z + ez * t + nz * WINDOW_OUT
        const hw = (tall ? 0.6 : widthM) / 2
        if (b.mapped && !tall) {
          const door = k === 0 && w === Math.floor(n / 2) && (i % 2 === 0 || frontage || dress?.siteAccess)
          const at = (dx: number, y: number, depth = 0) => v(cx + dx * ex + nx * depth, y, cz + dx * ez + nz * depth)
          // A door can be narrower or higher than the window cutout. Seal
          // behind it for both ordinary steps and fitted village landings.
          const doorBacking = () => {
            if (recessed) b.quad(at(-hw, y0, -WINDOW_OUT), at(hw, y0, -WINDOW_OUT),
              at(hw, y1, -WINDOW_OUT), at(-hw, y1, -WINDOW_OUT), plan.wall, shade, out,
              wallSurface(p, ex, ez, floor, masonry))
          }
          if (door && !village) {
            doorBacking()
            doorway(b, fine, at, out, v(ex, 0, ez), floor, plan, shade, dress)
            if (dress && (plan.kind === 'house' || plan.kind === 'large')) fine.doors.push({ x: cx, z: cz, nx, nz })
            continue
          }
          const variant = Math.floor(windowStyle() * 3)
          // Painted casements belong together. Timber windows vary their curtains.
          const tile = frame(variant)
          const swing = 0.06 + windowStyle() ** 5 * 0.22
          if (bay && k === 1 && w === Math.floor((n - 1) / 2)) {
            oriel(b, at, y0, y1, tile, plan, shade, masonry)
            continue
          }
          if (k > 0 && dress?.balconies.has(i) && w === Math.floor(n / 2)) {
            // A full-height glazed opening gives each balcony an access point.
            const threshold = floor + k * levelM + 0.025
            if (recessed) {
              // Close the edges of the projecting glazed door at grazing angles.
              for (const side of [-1, 1]) {
                const x = side * hw
                b.quad(at(x, threshold, -WINDOW_OUT), at(x, threshold, 0.08), at(x, y1, 0.08),
                  at(x, y1, -WINDOW_OUT), 0x594534, shade, v(side * ex, 0, side * ez))
              }
              b.quad(at(-hw, y1, -WINDOW_OUT), at(hw, y1, -WINDOW_OUT), at(hw, y1, 0.08), at(-hw, y1, 0.08), 0x594534, shade, UP)
            }
            b.opening([at(-hw, threshold, 0.08), at(hw, threshold, 0.08), at(hw, y1, 0.08), at(-hw, y1, 0.08)], out, tile, frameTint)
            continue
          }
          const drawWindow = () => {
            const bottom = y0
            const width = hw
            if (recessed) {
              // Splayed reveals return from the outer plaster to the recessed sash.
              const front = -WINDOW_OUT, back = front - 0.16
              const trim = k >= timberFloor && plan.upper ? plan.upper : dress.surround ?? plan.wall
              const inset = width - 0.035
              for (const side of [-1, 1]) {
                const x = width * side, inner = inset * side
                b.quad(at(x, bottom, front), at(x, y1, front), at(inner, y1, back), at(inner, bottom, back),
                  trim, shade, v(-ex * side, 0, -ez * side), undefined, [0.85, 0.66, 0.28, 0.44])
              }
              for (const y of [bottom, y1]) {
                b.quad(at(-width, y, front), at(width, y, front), at(inset, y, back), at(-inset, y, back),
                  trim, shade * (y === y1 ? 0.42 : 0.95), v(0, y === y1 ? -1 : 1, 0))
              }
              b.opening([at(-inset, bottom, back), at(inset, bottom, back), at(inset, y1, back), at(-inset, y1, back)], out, tile, frameTint)
            } else if (dress?.surround != null) {
              // Painted surround, a shade lighter or darker than the plaster.
              const m = 0.13
              fine.quad(at(-width - m, bottom - 0.12, -0.02), at(width + m, bottom - 0.12, -0.02),
                at(width + m, y1 + 0.16, -0.02), at(-width - m, y1 + 0.16, -0.02), dress.surround, shade, out)
              fine.facadeLayer(1)
            }
            if (dress) {
              // Keep stone and painted dressings around the recess, without
              // drawing a solid rectangle across the glass.
              if (recessed && !village && dress.surround != null) {
                for (const side of [-1, 1]) {
                  const x = width * side, edge = (width + 0.095) * side
                  fine.quad(at(x, bottom, -0.024), at(edge, bottom, -0.024), at(edge, y1, -0.024),
                    at(x, y1, -0.024), dress.surround, shade, out)
                  fine.facadeLayer(1)
                }
              }
              // Shadowed sides of the timber casing, and a projecting head.
              if (!recessed) for (const side of [-1, 1]) {
                const x = side * width
                fine.quad(at(x, bottom), at(x, y1), at(x, y1, 0.085), at(x, bottom, 0.085),
                  0x594534, shade, v(-ex * side, 0, -ez * side))
              }
              const lintel = home && !village ? dress.surround ?? (dress.brick ? plan.wall : 0x938777) : 0x715744
              const span = width + (northern ? 0.12 : 0.05), head = y1 + (northern ? 0.15 : 0.075)
              fine.quad(at(-span, y1, 0.06), at(span, y1, 0.06), at(span, head, 0.06), at(-span, head, 0.06), lintel, shade, out)
              // A stone sill under each window, sloping off the wall.
              fine.quad(at(-width - 0.08, bottom, -0.04), at(width + 0.08, bottom, -0.04), at(width + 0.08, bottom - 0.06, 0.12), at(-width - 0.08, bottom - 0.06, 0.12),
                0xbbb4a4, shade * 0.95, v(out.x, 1, out.z))
              fine.quad(at(-width - 0.08, bottom - 0.12, 0.12), at(width + 0.08, bottom - 0.12, 0.12),
                at(width + 0.08, bottom - 0.06, 0.12), at(-width - 0.08, bottom - 0.06, 0.12), 0xb5ab98, shade, out)
            }
            if (dress && bottom > ground.min + 0.6 && ((dress.flowers && k === 0 && plan.kind === 'house' && (i + w) % 3 === 0) ||
              (frontage && !dress.balconies.has(i) && (k + w) % 2 === 0))) {
              // Small timber planter on the sill, using the existing geranium layer.
              const lip = bottom + 0.04
              fine.quad(at(-hw, lip - 0.17, 0.20), at(hw, lip - 0.17, 0.20), at(hw, lip, 0.24), at(-hw, lip, 0.24),
                0x805034, shade, out, undefined, [0.55, 0.55, 1, 1])
              geraniums(fine, (x, h, d) => at(x, lip + h, d), -hw, hw, out, v(ex, 0, ez), shade)
              for (const side of [-1, 1]) {
                const u = hw * side
                fine.quad(at(u, lip - 0.17), at(u, lip - 0.17, 0.2), at(u, lip, 0.24), at(u, lip), 0x805034, shade, v(ex * side, 0, ez * side))
              }
            }
            if (!recessed) b.opening([at(-width, bottom), at(width, bottom), at(width, y1), at(-width, y1)], out, tile, frameTint)
            if (dress?.shutters !== false && (plan.kind === 'house' || frontage) && n >= 2 && len / n > 2.3) {
              for (const side of [-1, 1]) {
                const u = side * (hw + 0.045)
                const t = u + side * Math.sqrt(0.45 ** 2 - (swing - 0.025) ** 2)
                const hinge = at(u, bottom, 0.025), tip = at(t, bottom, swing)
                const shutter = dress?.shutter ?? 0x445848
                b.quad(hinge, tip, at(t, y1, swing), at(u, y1, 0.025), shutter, shade, out,
                  { id: Pattern.Shutter, o: hinge, u: tip.clone().sub(hinge).normalize(), v: UP }, [0.7, 1, 1.15, 0.85])
                b.facadeLayer(2)
                fine.quad(tip, at(t, bottom, swing - 0.04), at(t, y1, swing - 0.04), at(t, y1, swing),
                  shutter, shade * 0.66, v(ex * side, 0, ez * side))
              }
            }
          }
          // Decide after the walk is fitted, so a door never inherits a sill or planter.
          if (door && village && (frontage || dress.siteAccess)) {
            fine.entrances.push({ x: cx, z: cz, nx, nz, floor, draw: level => {
              if (level === undefined) drawWindow()
              else {
                doorBacking()
                doorway(b, fine, at, out, v(ex, 0, ez), floor, plan, shade, dress, level)
              }
            } })
          } else drawWindow()
          continue
        }
        b.quad(v(cx - ex * hw, y0, cz - ez * hw), v(cx + ex * hw, y0, cz + ez * hw), v(cx + ex * hw, y1, cz + ez * hw), v(cx - ex * hw, y1, cz - ez * hw),
          tall ? CHURCH_WINDOW : WINDOW, 1, out)
        b.facadeLayer(2)
      }
    }
  }

  // Roof.
  if (plan.roof === 'flat') {
    const contour = ring.map((p) => new THREE.Vector2(p.x, p.z))
    const top = eave + 0.22
    const roofing = { id: Pattern.Slate, o: v(shape.centre.x, top, shape.centre.z), u: v(1, 0, 0), v: v(0, 0, 1) }
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      b.tri(v(ring[i].x, top, ring[i].z), v(ring[j].x, top, ring[j].z), v(ring[k].x, top, ring[k].z), plan.roofColor, shade, UP, roofing)
    }
    // A flat roof still needs a finished edge: a slab fascia and raised coping
    // make the cap visible from the street, including on irregular footprints.
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length]
      const len = Math.hypot(q.x - p.x, q.z - p.z)
      if (len < 0.01) continue
      const out = v((q.z - p.z) / len, 0, (p.x - q.x) / len).multiplyScalar(ccw ? 1 : -1)
      const inset = (r: XZ) => ({ x: r.x - out.x * 0.18, z: r.z - out.z * 0.18 })
      b.box([p, q, inset(q), inset(p)], eave, top + 0.25, plan.roofColor, shade)
    }
    return
  }
  const { centre: c, axis: u } = shape
  const w = { x: -u.z, z: u.x }
  const tan = Math.tan(plan.pitch)
  const L = shape.halfLong + overhang
  const W = shape.halfShort + overhang
  const low = eave - overhang * tan // the eaves drop over the overhang
  const ridgeY = eave + shape.halfShort * tan
  const at = (i: number, j: number, y: number) => v(c.x + u.x * i + w.x * j, y, c.z + u.z * i + w.z * j)
  // A hip roof's ridge stops short of the ends by the slope's run.
  const R = plan.roof === 'hip' ? Math.max(0, L - W) : L
  const ridgeA = at(R, 0, ridgeY)
  const ridgeB = at(-R, 0, ridgeY)
  const slate = plan.roofMaterial ? plan.roofMaterial === 'slate'
    : new THREE.Color(plan.roofColor).getHSL({ h: 0, s: 0, l: 0 }).s < 0.12
  const cover = finishes && (village || !slate) ? Pattern.Tile : slate ? Pattern.Slate : Pattern.Shingles
  const downSlope = (from: THREE.Vector3, to: THREE.Vector3) => to.clone().sub(from).normalize()
  const THICK = 0.17
  const dormers = home && region !== 'mediterranean' && plan.roof === 'gable' && shape.halfShort * tan > 2.25 && L > 5 &&
    (L > 8 || Math.sin(c.x * 17 + c.z) > 0.2)
  for (const j of [1, -1]) {
    const facing = v(w.x * j, 1, w.z * j)
    const roofing = dress && { id: cover, o: ridgeA, u: v(u.x, 0, u.z), v: downSlope(at(0, 0, ridgeY), at(0, W * j, low)) }
    b.quad(at(L, W * j, low), at(-L, W * j, low), ridgeB, ridgeA, plan.roofColor, shade, facing, roofing || undefined)
    if (!dress) continue
    if (home && roofing) {
      // Projecting rafter ends and a folded zinc gutter along the eaves.
      const outward = v(w.x * j, 0, w.z * j)
      const count = close && !northern ? Math.ceil(2 * L / 0.96) : 0
      for (let k = 1; k < count; k++) {
        const x = L * (2 * k / count - 1)
        const tail = (dx: number, d: number, h: number) => at(x + dx, j * (W - d), low - THICK + d * tan + h)
        fine.quad(tail(-0.07, 0.08, -0.16), tail(0.07, 0.08, -0.16), tail(0.07, 0.08, 0), tail(-0.07, 0.08, 0),
          0x795133, shade, outward)
        fine.quad(tail(-0.07, 0.08, -0.16), tail(0.07, 0.08, -0.16),
          tail(0.07, overhang, -0.16), tail(-0.07, overhang, -0.16), 0x473224, shade, UP)
        for (const side of [-0.07, 0.07]) fine.quad(tail(side, 0.08, -0.16), tail(side, overhang, -0.16),
          tail(side, overhang, 0), tail(side, 0.08, 0), 0x66442d, shade, v(u.x * side, 0, u.z * side))
      }
      const lip = (x: number, d: number, h: number) => at(x, (W + d) * j, low + h)
      fine.quad(lip(-L, 0, -0.13), lip(L, 0, -0.13), lip(L, 0.12, -0.08), lip(-L, 0.12, -0.08),
        0x595954, shade, outward)
      fine.quad(lip(-L, 0.12, -0.08), lip(L, 0.12, -0.08), lip(L, 0.13, 0.015), lip(-L, 0.13, 0.015),
        0x858580, shade, outward, undefined, [0.48, 0.48, 1.3, 1.3])
      if (dormers) {
        const offsets = L > 7 ? [-0.53 * L, 0.53 * L] : [0]
        for (const x of offsets) dormer(b, (dx, d, h) => at(x + dx, j * (shape.halfShort - 0.42 - d), eave + 0.42 * tan + h),
          outward, v(u.x, 0, u.z), tan, roofing, plan, shade, chalet ? boards : masonry, painted)
      }
    }
    // A narrow weathered metal drip edge along the projecting fascia.
    if (!home) {
      const edge = (i: number, y: number) => at(L * i, (W + 0.025) * j, low + y)
      fine.quad(edge(1, -0.08), edge(-1, -0.08), edge(-1, 0.025), edge(1, 0.025),
        dress.field.landscape?.scenery?.features.village ? (plan.upper ? 0x5e4937 : 0x69716f) : 0x766c60,
        shade, v(w.x * j, 0, w.z * j), undefined, [0.56, 0.56, 1.3, 1.3])
    }
    // The roof has thickness: a fascia along the eave and a boarded soffit under the overhang.
    const drop = (p: THREE.Vector3) => p.clone().setY(p.y - THICK)
    b.quad(drop(at(L, W * j, low)), drop(at(-L, W * j, low)), at(-L, W * j, low), at(L, W * j, low), 0x5b4130, shade, v(w.x * j, 0, w.z * j))
    b.quad(drop(at(L, W * j, low)), drop(at(-L, W * j, low)), drop(ridgeB), drop(ridgeA), 0x6a4e37, shade * 0.8, v(-w.x * j, -1, -w.z * j),
      { id: Pattern.Boards, o: ridgeA, u: v(u.x, 0, u.z), v: v(w.x * j, 0, w.z * j) })
    if (plan.roof !== 'hip') for (const i of [1, -1]) {
      // Verge boards up the gable.
      const a = at(L * i, W * j, low), r = at(L * i, 0, ridgeY)
      b.quad(drop(a), drop(r), r, a, 0x5b4130, shade, v(u.x * i, 0, u.z * i))
    }
  }
  if (dress && (plan.kind === 'house' || plan.kind === 'large') && dress.rand() < 0.8) {
    // A plastered chimney through the roof, with a dark cap.
    const offset = dress.rand() - 0.5, side = dress.rand() < 0.5 ? 1 : -1
    const along = dormers ? (L > 7 ? offset * 2 : 0.55 * L) : offset * Math.max(0.6, R * 1.2)
    const across = shape.halfShort * 0.35 * side
    const foot = eave + (shape.halfShort - Math.abs(across)) * tan - 0.4
    const top = ridgeY + 0.75
    const corners = (r: number) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, k]) => {
      const p = at(along + r * i, across + r * k, 0)
      return { x: p.x, z: p.z }
    })
    b.box(corners(0.3), foot, top, plan.wall, shade, out => ({ id: home ? masonry : Pattern.Plaster, o: at(along, across, top), u: v(-out.z, 0, out.x), v: UP }))
    b.box(corners(0.38), top, top + 0.1, 0x45423f, shade)
    if (home && region === 'english') {
      // Paired terracotta pots above the coping of a brick chimney stack.
      for (const dx of [-0.16, 0.16]) {
        const pot = (r: number) => corners(r).map(p => ({ x: p.x + u.x * dx, z: p.z + u.z * dx }))
        b.box(pot(0.105), top + 0.1, top + 0.52, 0x9b5136, shade)
        b.box(pot(0.13), top + 0.52, top + 0.59, 0x7d402a, shade)
      }
    } else if (home) {
      b.box(corners(0.24), top + 0.1, top + 0.34, 0x2d2926, shade)
      b.box(corners(0.4), top + 0.34, top + 0.41, 0x736b61, shade)
    }
  }
  if (plan.roof === 'hip') {
    for (const i of [1, -1]) b.tri(at(L * i, W, low), at(L * i, -W, low), i > 0 ? ridgeA : ridgeB, plan.roofColor, shade, v(u.x * i, 1, u.z * i),
      dress && { id: cover, o: i > 0 ? ridgeA : ridgeB, u: v(w.x, 0, w.z), v: downSlope(at(R * i, 0, ridgeY), at(L * i, 0, low)) })
  } else {
    // Gable ends: the wall continues up to the ridge.
    const Lw = shape.halfLong
    const Ww = shape.halfShort
    for (const i of [1, -1]) {
      b.tri(at(Lw * i, Ww, eave), at(Lw * i, -Ww, eave), at(Lw * i, 0, ridgeY), plan.upper ?? plan.wall, shade, v(u.x * i, 0, u.z * i),
        dress && { id: plan.upper !== null || plan.kind === 'barn' ? boards : masonry, o: at(Lw * i, -Ww, floor), u: v(w.x, 0, w.z), v: UP })
      if (dress && plan.kind === 'house' && ridgeY - eave > 1.65 && Ww > 2.4) {
        const out = v(u.x * i, 0, u.z * i)
        const loft = (x: number, y: number) => at((Lw + 0.04) * i, x, eave + y)
        for (const x of Ww > 5 ? [-0.86, 0.86] : [0]) {
          b.opening([loft(x - 0.32, 0.15), loft(x + 0.32, 0.15), loft(x + 0.32, 0.99), loft(x - 0.32, 0.99)], out, northern ? frame(0) : 0, frameTint)
        }
      }
    }
  }
}

/** A concrete pier out of the water around a footprint, `deck` its top; weathered above the
 * waterline (that band a hair proud, so it never flickers into the concrete). */
function pier(b: Builder, shape: ReturnType<typeof footprintShape>, water: number, deck: number) {
  b.box(boxRing(shape, PIER_GROW_M), water - PIER_BELOW_M, deck, CONCRETE, 1)
  b.box(boxRing(shape, PIER_GROW_M + 0.03), water - PIER_BELOW_M, water + PIER_TIDE_M, WEATHERED, 1)
}

function dressing(seed: number, plan: Plan, walls: XZ[], field: TerrainField): Dress {
  const rand = rng(seed ^ 0x5bd1e995)
  const balconies = new Set<number>()
  const region = field.landscape?.architecture
  const balconiesAllowed = region === 'alpine' || region === 'french-alpine'
  if (balconiesAllowed && plan.kind === 'house' && plan.levels >= 2 && plan.roof !== 'flat' && walls.length === 4 && rand() < (plan.upper !== null ? 0.85 : 0.35)) {
    // Box rings alternate long and short walls; the short ones are the gables.
    balconies.add(1)
    if (rand() < 0.5) balconies.add(3)
  }
  const light = new THREE.Color(plan.wall).getHSL({ h: 0, s: 0, l: 0 }).l > 0.82
  const surround = (plan.kind === 'house' || plan.kind === 'large') && rand() < 0.65
    ? light ? [0xd8c8a2, 0xc8c2b4, 0xd9cfb6][Math.floor(rand() * 3)] : 0xf3efe6
    : null
  const shutter = [0x385548, 0x794638, 0x4e605c, 0x634637, 0x55624b][Math.abs(seed) % 5]
  const lowlands = region === 'lowlands' || region === 'english'
  const flowers = rand() < 0.75
  if (plan.plain) return { shutter, rand, field, surround: null, balconies: new Set(), flowers: false, brick: false, shutters: false }
  const f = plan.facade
  if (f) return { shutter: f.shutter ?? shutter, rand, field, surround: plan.kind === 'house' || plan.kind === 'large' ? f.trim : null, balconies, flowers,
    brick: f.finish === 'brick', stone: f.finish === 'stone', shutters: f.shutter !== null }
  return { shutter, rand, field, surround, balconies, flowers, brick: lowlands && light === false, shutters: !lowlands }
}

/** Surface detail for the mapped-route buildings: one lookup in the
 * buildingSurfaces array texture, which repeats in hardware, plus damp at the foot of
 * plastered walls. Pattern ids map to zero-based layers; vSurface.xy is in tiles. Flowers and beds are colour. */
const SURFACE_GLSL = /* glsl */ `
uniform highp sampler2DArray surfaceAtlas;
varying vec3 vSurface;
vec3 surfaceDetail(vec3 colour) {
  float id = floor(vSurface.z + 0.5);
  if (id < 0.5) return colour;
  vec3 tex = texture(surfaceAtlas, vec3(vSurface.xy, id - 1.0)).rgb;
  vec3 detail = colour * tex * 1.6;
  // Splash and damp at the foot of plastered walls (a 3 m tile: back to metres).
  if (id < 1.5 || id == 12.0) {
    vec2 m = vSurface.xy * 3.0;
    detail *= mix(0.66, 1.0, smoothstep(-0.3, 1.2, m.y + 0.15 * sin(m.x * 2.7) + 0.1 * sin(m.x * 7.1)));
  }
  return (id > 6.5 && id < 7.5) || (id > 8.5 && id < 9.5) ? tex : detail;
}
`

export interface Buildings {
  group: THREE.Group
  index: BuildingIndex
  count: number
  gardens: Garden[] // mapped routes only; their trees and hedges are planted by Forest
  walks?: BuildingIndex
  yards: BuildingIndex // the garden plots
}

/** Builds the buildings in `footprints` that don't stand on the road. */
// Identify the long GP buildings by their first baked OSM vertex AND tag.
// The garage looks southeast across pit lane and the stands face northwest.
// Reuse the mapped exclusion and chunk, stepping foundations with the grade.
function gpFacility(fp: Footprint) {
  if (fp.tag === 'garage' && fp.lat === 50.333728 && fp.lon === 6.944550) return 'pit'
  if (fp.tag === 'grandstand' &&
      ((fp.lat === 50.332373 && fp.lon === 6.943704) || (fp.lat === 50.332170 && fp.lon === 6.942891))) return 'stand'
}

// The Grand Prix grounds: the paddock and medical centre, the blocks behind the grandstands and
// the hotel and service yard east of the pits. Offices and service buildings, not the village
// houses north of them.
function gpGrounds(fp: Footprint) {
  return fp.lat > 50.331 && fp.lat < 50.3376 && fp.lon > 6.9415 && fp.lon < 6.9526
}

function addFacility(b: Builder, field: TerrainField, shape: ReturnType<typeof footprintShape>, pit: boolean) {
  const { centre, axis, halfShort, halfLong } = shape
  const sign = (axis.z < 0) === pit ? 1 : -1
  const point = (x: number, z: number) => ({
    x: centre.x + axis.x * x - sign * axis.z * z,
    z: centre.z + axis.z * x + sign * axis.x * z,
  })
  const bays = Math.ceil(halfLong * 2 / 12)
  const width = 2 * halfLong / bays
  const depth = halfShort * 0.92
  for (let i = 0; i < bays; i++) {
    const start = i * width - halfLong
    const corners = (a: number, c: number, back: number, front: number) =>
      [point(start+a,back), point(start+c,back), point(start+c,front), point(start+a,front)]
    const ground = corners(0,width,-depth,depth).map(p => field.surfaceAt(p.x,p.z))
    const y = Math.max(...ground) + 0.15
    const foot = Math.min(...ground) - y - 0.5
    const block = (back: number, front: number, bottom: number, top: number, color: number, a = 0, c = width) =>
      b.box(corners(a,c,back,front),y + bottom,y + top,color,1)
    if (pit) {
      block(-depth, depth - 0.25, foot, 5, 0xb9bdbb)
      for (const x of [0, width / 2]) {
        block(depth - 0.28, depth, 0, 4, 0x38414a, x + 0.3, x + width / 2 - 0.3)
      }
      block(-depth,depth,4.35,4.82,0xbd3029)
      block(-depth,depth,5,5.4,0xe2e1da)
      block(-depth,depth - 0.2,5.4,8.5,0x354956)
      for (let x = 0; x < width; x += 3) block(depth - 0.25,depth,5.4,8.5,0xa7b0b3,x,x+0.12)
      block(-depth,depth,8.5,9.1,0xe8e8df)
      if (i > bays * 0.44 && i < bays * 0.58) {
        block(-depth * 0.7,depth * 0.8,9.1,13,0x293d49)
        block(-depth * 0.8,depth,13,13.6,0xcacdd0)
      }
    } else {
      for (let j = 0; j < 10; j++) {
        const front = depth * (1 - 0.2 * j)
        const top = 1.8 + j * 0.88
        block(front - depth * 0.2,front,foot,top,0x777e81)
        block(front - depth * 0.19,front - 0.08,top,top + 0.46,i % 5 < 3 ? 0x96332f : 0xb8bfc2,0.42,width - 0.42)
      }
      block(-depth,-depth + 0.52,foot,14.4,0x444e59,0,0.48)
      block(-depth,depth * 0.8,13.65,14.35,0x414951,0,0.32)
      block(-depth,depth * 0.88,14.35,14.85,0xd4d8d6)
      block(depth * 0.88,depth * 0.9,14.25,14.88,0xb73329)
    }
  }
}

export function buildBuildings(footprints: Footprint[], field: TerrainField, region: Region, reserved?: BuildingIndex, mappedWalks: SiteWalk[] = []): Buildings {
  const village = !!field.landscape?.scenery?.features.village
  const scenery = field.landscape?.scenery
  const family = scenery?.features.families ? FAMILIES[scenery.id] : undefined
  const paths: XZ[][] | undefined = village || reserved ? [] : undefined
  const detailed = !!field.landscape?.environment.features.buildings
  const chunks = new Map<string, { builder: Builder; fine: Builder; x: number; y: number; z: number; n: number }>()
  const rings: XZ[][] = []
  const homes: { walls: XZ[]; seed: number; kind: string; fine: Builder }[] = []
  const facilities = { pit: 0, stand: 0 }
  for (const fp of footprints) {
    const gp = !!field.landscape?.scenery?.features.facilities
    const facility = gp ? gpFacility(fp) : undefined
    // Stands without a modelled facility are at least not drawn as brick houses.
    const paddock = gp && !facility && (gpGrounds(fp) || fp.tag === 'grandstand')
    const shape = footprintShape(fp.ring)
    // The full bounding rectangle clips the curved pit entry. Inset the
    // modular block within the footprint before testing every wall.
    if (facility === 'pit') {
      shape.halfShort -= 5
      shape.halfLong -= 16
      if (shape.halfShort < 4 || shape.halfLong < 10) continue
    }
    if (field.distanceToEdge(shape.centre.x, shape.centre.z, 20) < ROAD_GAP_M) continue
    let plan = planBuilding(fp, shape, field.landscape ? region : styleAt(region, field.heightAt(shape.centre.x, shape.centre.z)), village, family)
    if (paddock) plan = paddockPlan(fp, plan)
    // Pitched roofs sit on the footprint's box: build the walls on it too, so they meet.
    const walls = !facility && plan.roof === 'flat' ? fp.ring : boxRing(shape)
    // Never across the road: check the corners and the middle of each wall.
    const probes = walls.flatMap((p, i) => {
      const q = walls[(i + 1) % walls.length]
      if (facility) {
        const n = Math.ceil(Math.hypot(p.x-q.x,p.z-q.z) / 3)
        return Array.from({ length: n }, (_, j) => ({ x: p.x + (q.x-p.x)*j/n, z: p.z + (q.z-p.z)*j/n }))
      }
      return [p, { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }]
    })
    if (reserved && [shape.centre, ...probes].some(p => reserved.blocked(p.x, p.z, 0.35))) continue
    if (probes.some((p) => field.distanceToEdge(p.x, p.z, 20) < ROAD_GAP_M)) continue
    const heights = walls.map((p) => field.surfaceAt(p.x, p.z))
    let ground = { min: Math.min(...heights), mean: heights.reduce((a, h) => a + h, 0) / heights.length }
    if (!facility && Math.max(...heights) - ground.min > MAX_SPREAD_M) continue
    const wet = [shape.centre, ...probes].some((p) => (field.landscape?.water(p.x, p.z) ?? 0) >= MAX_WATER)
    const key = `${Math.floor(shape.centre.x / CHUNK_M)},${Math.floor(shape.centre.z / CHUNK_M)}`
    let chunk = chunks.get(key)
    if (!chunk) chunks.set(key, (chunk = { builder: new Builder(detailed), fine: new Builder(detailed), x: 0, y: 0, z: 0, n: 0 }))
    const dress = detailed ? dressing(fp.seed, plan, walls, field) : undefined
    if (dress) dress.residential = !paddock && !plan.plain && plan.windows &&
      (plan.kind === 'house' || plan.kind === 'large') && residentialTag(fp.tag)
    if (dress && paddock) Object.assign(dress, { surround: null, flowers: false, shutters: false, brick: false, balconies: new Set() })
    if (dress && mappedWalks.some(walk => walk.points.some(p => Math.hypot(p.x - shape.centre.x, p.z - shape.centre.z) < 22))) {
      dress.siteAccess = true
    }
    if (wet) {
      const deck = Math.max(...heights) + PIER_ABOVE_M
      pier(chunk.builder, shape, ground.min, deck)
      ground = { min: deck, mean: deck }
      if (dress) dress.deck = deck
    }
    if (facility && !wet) {
      addFacility(chunk.builder, field, shape, facility === 'pit')
      facilities[facility]++
    } else addBuilding(chunk.builder, walls, shape, plan, ground, 0.92 + ((fp.seed % 1000) / 1000) * 0.14, dress, chunk.fine)
    chunk.x += shape.centre.x
    chunk.y += ground.min
    chunk.z += shape.centre.z
    chunk.n++
    rings.push(walls)
    if (detailed && !wet && !facility && !paddock && !plan.plain && (plan.kind === 'house' || plan.kind === 'large')) homes.push({ walls, seed: fp.seed, kind: plan.kind, fine: chunk.fine })
  }

  // Gardens behind most houses of a mapped village, once every house is known.
  const index = new BuildingIndex(rings)
  const gardens: Garden[] = []
  const walks = paths && new BuildingIndex(paths)
  const gates: ((walks: BuildingIndex) => void)[] = []
  const mappedMesh = new Builder(detailed)
  const site = mappedWalks.length && walks ? siteWalks(mappedMesh, field, mappedWalks,
    (x, z) => index.blocked(x, z, 0.1) || !!reserved?.blocked(x, z, 0.12) || field.landscape!.water(x, z) > 0.2) : undefined
  // Fit and reserve landings and all accepted walks before making garden boundaries.
  if (village) for (const { fine } of chunks.values()) {
    for (const door of fine.entrances) {
      const blocked = (x: number, z: number) => index.blocked(x, z, 0.07) ||
        !!reserved?.blocked(x, z, 0.15) || walks!.blocked(x, z, 0.12) || field.landscape!.water(x, z) > 0.2
      const access = planEntrance(door, field, blocked, site?.distance)
      if (!access) { door.draw(); continue }
      const { x, z, nx, nz } = door
      const gravel = { id: Pattern.Gravel, o: v(x, 0, z), u: v(-nz, 0, nx), v: v(nx, 0, nz) }
      const vertex = (p: { x: number; y: number; z: number }) => v(p.x, p.y, p.z)
      fine.box(access.landing.map(vertex), access.foot, access.level, 0xaaa090, 1, () => gravel)
      walks!.add(access.landing)
      for (let i = 1; i < access.rows.length; i++) {
        const a = access.rows[i - 1], b = access.rows[i]
        for (const j of [0, 1]) {
          fine.quad(vertex(a[j]), vertex(a[j + 1]), vertex(b[j + 1]), vertex(b[j]), 0xb9a892, 1, UP, gravel)
        }
        walks!.add([a[0], a[2], b[2], b[0]])
      }
      if (access.rows.length >= 7 && (site?.distance(x, z) ?? Infinity) > 25) {
        const mid = access.rows[access.rows.length - 3][1]
        gates.push(walks => gate(fine, field, mid, nx, nz, 1.04, (u, w) =>
          index.blocked(u, w, 0.4) || walks.blocked(u, w, 0.15) ||
          !!reserved?.blocked(u, w, 0.5), walks))
      }
      door.draw(access.level)
    }
  }
  if (site) for (const ring of site.rings) walks!.add(ring)
  const blocked = (x: number, z: number, margin: number) => index.blocked(x, z, margin) ||
    !!reserved?.blocked(x, z, margin) || !!walks?.blocked(x, z, margin)
  for (const home of homes) {
    if ((home.seed % 997) / 997 > (home.kind === 'house' ? 0.8 : 0.35)) continue
    const garden = planGarden(home.walls, home.seed, field, blocked, gardens)
    if (!garden) continue
    gardens.push(garden)
    for (const run of garden.boundaries) fence(home.fine, field, run)
    for (const ring of garden.beds) bed(home.fine, field, ring)
  }

  const yards = new BuildingIndex(gardens.map(g => g.ring))
  // Reserve every approach first so a boundary never closes a neighbour's path.
  if (detailed && !village) for (const chunk of chunks.values()) approaches(chunk.fine, field, index, yards, paths, reserved)
  if (!village && walks) for (const ring of paths!) walks.add(ring)
  if (walks) for (const buildGate of gates) buildGate(walks)
  const group = new THREE.Group()
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })
  if (detailed && (chunks.size || mappedMesh.pos.length)) {
    const map = field.landscape!
    const northern = map.architecture === 'english' || map.architecture === 'lowlands'
    material.map = openings(map.houseWindows, map.joinery, northern ? map.brickSlate : undefined)
    const glazing = !!map.houseWindows || (northern && !!map.brickSlate)
    material.customProgramCacheKey = () => glazing ? 'alpine-buildings-glass' : 'alpine-buildings'
    const atlas = buildingSurfaces(village, map.houseSurfaces, map.joinery, map.brickSlate)
    material.addEventListener('dispose', () => atlas.dispose())
    material.onBeforeCompile = (shader) => {
      shader.uniforms.surfaceAtlas = { value: atlas }
      shader.vertexShader = 'attribute float facadeLayer; attribute vec3 surface;\nvarying vec3 vSurface;\n' + shader.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = surface;')
        .replace('#include <project_vertex>', `
          #include <project_vertex>
          // At 200 m one 24-bit depth step already spans 2.4 cm. Keep a
          // few representable steps between wall, surround, pane and door.
          gl_Position.z -= facadeLayer * gl_Position.w * (6.0 / 16777216.0);
        `)
      shader.fragmentShader = SURFACE_GLSL + shader.fragmentShader
        .replace('#include <map_fragment>', `
          // Only openings sample the window atlas. All other faces use
          // their own surface patterns and have a constant UV at y=1.
          vec4 opening = texture2D(map, vMapUv);
          if (vMapUv.y < .95) diffuseColor *= opening;
        `)
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = surfaceDetail(diffuseColor.rgb);')
      if (glazing) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', `
        #include <normal_fragment_begin>
        // Approximate reflected skylight on cool glass without a cubemap.
        // Leave the warm wood, curtains, white frames and entrance doors alone.
        if (vMapUv.y < .95 && vMapUv.x < .75) {
          float glass = smoothstep(.001, .012, opening.b - opening.r);
          vec3 view = normalize(vViewPosition);
          vec3 ray = inverseTransformDirection(reflect(-view, normal), viewMatrix);
          float angle = 1.0 - abs(dot(view, normal));
          float sky = smoothstep(.02, .38, ray.y);
          vec3 light = mix(vec3(.028, .046, .054), vec3(.24, .33, .45), sky);
          diffuseColor.rgb = mix(diffuseColor.rgb, light, glass * (.48 + .45 * angle * angle));
        }
      `)
    }
    filterShadows(material)
  }
  for (const chunk of chunks.values()) {
    const center = new THREE.Vector3(chunk.x / chunk.n, chunk.y / chunk.n, chunk.z / chunk.n)
    const mesh = new THREE.Mesh(chunk.builder.geometry(), material)
    mesh.castShadow = mesh.receiveShadow = true
    mesh.userData.center = center
    group.add(mesh)
    if (!chunk.fine.pos.length) continue
    const fine = new THREE.Mesh(chunk.fine.geometry(), material)
    fine.receiveShadow = true
    fine.userData.center = center
    fine.userData.radius = DETAIL_M // WorldScene hides chunks beyond their radius
    group.add(fine)
  }
  if (mappedMesh.pos.length) {
    const mesh = new THREE.Mesh(mappedMesh.geometry(), material)
    const anchor = mappedWalks[0].points[0]
    mesh.userData.center = v(anchor.x, field.surfaceAt(anchor.x, anchor.z), anchor.z)
    mesh.userData.radius = DETAIL_M
    mesh.receiveShadow = true
    group.add(mesh)
  }
  group.userData.facilities = facilities
  return { group, index, walks, count: rings.length, gardens, yards }
}

export function disposeBuildings(group: THREE.Group) {
  const materials = new Set<THREE.Material>()
  for (const o of group.children) {
    if (!(o instanceof THREE.Mesh)) continue
    o.geometry.dispose()
    materials.add(o.material as THREE.Material)
  }
  for (const m of materials) {
    if (m instanceof THREE.MeshLambertMaterial) m.map?.dispose()
    m.dispose()
  }
}
