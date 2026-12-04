import * as THREE from 'three'
import type { RoutePoint } from '../route/RouteBuilder'
import { fbm } from './noise'
import { forestDensity } from './ScenerySpawner'

// World convention: three.x = east, three.y = elevation, three.z = -north.

const CELL = 50 // spatial-hash cell size (m)
const BLEND_RADIUS = 150 // road segments that shape the terrain around a point
export const ROAD_CLEARANCE = 6 // within this distance the terrain sits just under the road
const ROAD_EDGE = 4.5 // road half-width plus verge (m)

/**
 * Height field around the route. Near the road the ground sits just below the tarmac;
 * further out it blends (inverse-distance weighting over nearby road segments, so the
 * slope between stacked hairpins is continuous) into noise that grows with distance.
 */
export class TerrainField {
  private cells = new Map<number, Int32Array>()
  private coarse: RoutePoint[]
  // Per segment: ax, az, dx, dz, 1/len2, elevation at a, elevation delta (flat for speed).
  private seg: Float64Array
  private stamp: Uint32Array
  private visit = 0

  constructor(points: RoutePoint[]) {
    const nSeg = points.length - 1
    this.seg = new Float64Array(nSeg * 7)
    this.stamp = new Uint32Array(nSeg)
    const lists = new Map<number, number[]>()
    for (let i = 0; i < nSeg; i++) {
      const a = points[i]
      const b = points[i + 1]
      const dx = b.x - a.x
      const dz = -b.z + a.z
      const len2 = dx * dx + dz * dz
      this.seg.set([a.x, -a.z, dx, dz, len2 > 0 ? 1 / len2 : 0, a.elevationM, b.elevationM - a.elevationM], i * 7)
      const x0 = Math.floor(Math.min(a.x, b.x) / CELL)
      const x1 = Math.floor(Math.max(a.x, b.x) / CELL)
      const z0 = Math.floor(Math.min(-a.z, -b.z) / CELL)
      const z1 = Math.floor(Math.max(-a.z, -b.z) / CELL)
      for (let cx = x0; cx <= x1; cx++)
        for (let cz = z0; cz <= z1; cz++) {
          const key = cellKey(cx, cz)
          const list = lists.get(key)
          if (list) list.push(i)
          else lists.set(key, [i])
        }
    }
    for (const [k, v] of lists) this.cells.set(k, Int32Array.from(v))
    // About one far-field sample per 200 m of route, whatever the point spacing.
    this.coarse = points.filter((p, i) => i === 0 || Math.floor(p.distanceFromStartM / 200) !== Math.floor(points[i - 1].distanceFromStartM / 200))
  }

  /** Visits road segments within `radius` of (x, z) with distance and road elevation there. */
  private forEachSegment(x: number, z: number, radius: number, fn: (dist: number, elev: number) => void) {
    const r = Math.ceil(radius / CELL)
    const cx = Math.floor(x / CELL)
    const cz = Math.floor(z / CELL)
    const stampId = ++this.visit
    const seg = this.seg
    const r2 = radius * radius
    for (let i = cx - r; i <= cx + r; i++)
      for (let j = cz - r; j <= cz + r; j++) {
        // skip cells entirely outside the circle
        const ex = Math.max(i * CELL - x, 0, x - (i + 1) * CELL)
        const ez = Math.max(j * CELL - z, 0, z - (j + 1) * CELL)
        if (ex * ex + ez * ez > r2) continue
        const list = this.cells.get(cellKey(i, j))
        if (!list) continue
        for (let k = 0; k < list.length; k++) {
          const s = list[k]
          if (this.stamp[s] === stampId) continue
          this.stamp[s] = stampId
          const o = s * 7
          const ax = seg[o]
          const az = seg[o + 1]
          const dx = seg[o + 2]
          const dz = seg[o + 3]
          let t = ((x - ax) * dx + (z - az) * dz) * seg[o + 4]
          t = t < 0 ? 0 : t > 1 ? 1 : t
          const px = ax + dx * t - x
          const pz = az + dz * t - z
          const d2 = px * px + pz * pz
          if (d2 <= r2) fn(Math.sqrt(d2), seg[o + 5] + seg[o + 6] * t)
        }
      }
  }

  /** Distance to the closest road segment (Infinity beyond `radius`). */
  distanceToRoad(x: number, z: number, radius = 60): number {
    let best = Infinity
    this.forEachSegment(x, z, radius, (d) => (best = Math.min(best, d)))
    return best
  }

  heightAt(x: number, z: number): number {
    let nearDist = Infinity
    let nearElev = 0
    let wSum = 0
    let hSum = 0
    // Never above any nearby road: 0.3 m under it up to the verge edge, then at most a 1:1
    // cutting. (The nearest segment alone is not enough on the inside of climbing hairpins,
    // where it can be the higher part of the road.)
    let cap = Infinity
    this.forEachSegment(x, z, BLEND_RADIUS, (d, e) => {
      if (d < nearDist) { nearDist = d; nearElev = e }
      const w = 1 / (d * d + 4) ** 2
      wSum += w
      hSum += w * e
      cap = Math.min(cap, e - 0.3 + Math.max(0, d - ROAD_EDGE))
    })
    // Far field: smooth inverse-distance blend over coarse route points, faded in between
    // 60 and 150 m from the road (a nearest-point lookup would make terraced cliffs).
    const far = smoothstep(60, BLEND_RADIUS, nearDist)
    let farElev = 0
    if (far > 0) {
      let fw = 0
      let fh = 0
      for (const p of this.coarse) {
        const w = 1 / ((p.x - x) ** 2 + (-p.z - z) ** 2 + 100)
        fw += w
        fh += w * p.elevationM
      }
      farElev = fh / fw
    }
    if (nearDist === Infinity) {
      nearElev = farElev
      wSum = 1
      hSum = farElev
    }
    const t = smoothstep(ROAD_CLEARANCE, 30, nearDist)
    const nearBase = nearElev - 0.3 + (hSum / wSum - nearElev + 0.3) * t
    const base = nearBase + (farElev - nearBase) * far
    const amp = t * (6 + Math.min(nearDist, 400) * 0.12)
    return Math.min(cap, base + amp * fbm(x / 180, z / 180, 7))
  }
}

const cellKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768)

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

const TILE = 200 // m
const RES = 5 // m between vertices
const LOAD_RADIUS = 700
const UNLOAD_RADIUS = 900

const GRASS = new THREE.Color(0x5f8f3e)
const GRASS_DARK = new THREE.Color(0x3f6b2c)
const GRASS_DRY = new THREE.Color(0x8c9150)
const FOREST_FLOOR = new THREE.Color(0x2f4a24)
const ROCK = new THREE.Color(0x8a8378)
const SNOW = new THREE.Color(0xf1f4f7)

/**
 * Terrain as square tiles streamed around the rider: tiles within LOAD_RADIUS are built
 * nearest-first, a few rows at a time within a per-frame time budget (a tile costs tens of
 * ms on integrated GPUs' CPUs), and tiles beyond UNLOAD_RADIUS have their geometry disposed.
 */
export class TerrainMesh {
  readonly group = new THREE.Group()
  private tiles = new Map<string, THREE.Mesh>()
  private material = new THREE.MeshLambertMaterial({ vertexColors: true })
  private pending: { i: number; j: number; row: number; pos: Float32Array; col: Float32Array } | null = null

  constructor(readonly field: TerrainField) {}

  /** Stream tiles around the rider (three.js coordinates), spending at most `budgetMs`. */
  update(x: number, z: number, budgetMs = 4) {
    const deadline = performance.now() + budgetMs
    for (const [key, mesh] of this.tiles) {
      const [i, j] = key.split(',').map(Number)
      if (Math.hypot((i + 0.5) * TILE - x, (j + 0.5) * TILE - z) > UNLOAD_RADIUS) {
        this.group.remove(mesh)
        mesh.geometry.dispose()
        this.tiles.delete(key)
      }
    }
    while (performance.now() < deadline) {
      if (!this.pending) {
        const next = this.nearestMissing(x, z)
        if (!next) return
        const n = TILE / RES + 1
        this.pending = { i: next[0], j: next[1], row: 0, pos: new Float32Array(n * n * 3), col: new Float32Array(n * n * 3) }
      }
      this.buildRow(this.pending)
      if (this.pending.row === TILE / RES + 1) {
        this.finish(this.pending)
        this.pending = null
      }
    }
  }

  private nearestMissing(x: number, z: number): [number, number] | null {
    const r = Math.ceil(LOAD_RADIUS / TILE)
    const cx = Math.floor(x / TILE)
    const cz = Math.floor(z / TILE)
    let best: [number, number] | null = null
    let bestD = LOAD_RADIUS
    for (let i = cx - r; i <= cx + r; i++)
      for (let j = cz - r; j <= cz + r; j++) {
        const d = Math.hypot((i + 0.5) * TILE - x, (j + 0.5) * TILE - z)
        if (d < bestD && !this.tiles.has(i + ',' + j)) {
          bestD = d
          best = [i, j]
        }
      }
    return best
  }

  private buildRow(p: NonNullable<TerrainMesh['pending']>) {
    const n = TILE / RES + 1
    const c = new THREE.Color()
    const a = p.row++
    for (let b = 0; b < n; b++) {
      const x = p.i * TILE + b * RES
      const z = p.j * TILE + a * RES
      const y = this.field.heightAt(x, z)
      const k = (a * n + b) * 3
      p.pos[k] = x
      p.pos[k + 1] = y
      p.pos[k + 2] = z
      const v = fbm(x / 40, z / 40, 3)
      c.copy(GRASS).lerp(GRASS_DARK, 0.5 + 0.5 * v)
      // Large patches of drier meadow, and darker ground where the forests are.
      c.lerp(GRASS_DRY, 0.55 * smoothstep(0.05, 0.45, fbm(x / 400, z / 400, 23)))
      c.lerp(FOREST_FLOOR, 0.7 * forestDensity(x, z))
      const rock = smoothstep(2050, 2350, y + v * 80)
      if (rock > 0) c.lerp(ROCK, rock)
      const snow = smoothstep(2550, 2750, y + v * 120)
      if (snow > 0) c.lerp(SNOW, snow)
      p.col[k] = c.r
      p.col[k + 1] = c.g
      p.col[k + 2] = c.b
    }
  }

  private finish(p: NonNullable<TerrainMesh['pending']>) {
    const n = TILE / RES + 1
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(p.pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(p.col, 3))
    geo.setIndex(tileIndex(n))
    geo.computeVertexNormals()
    // Steep ground shows bare rock, whatever the altitude.
    const normals = geo.getAttribute('normal')
    const c = new THREE.Color()
    for (let v = 0; v < normals.count; v++) {
      const rock = smoothstep(0.7, 0.5, normals.getY(v))
      if (rock <= 0) continue
      c.fromArray(p.col, v * 3).lerp(ROCK, rock).toArray(p.col, v * 3)
    }
    const mesh = new THREE.Mesh(geo, this.material)
    mesh.receiveShadow = true
    this.tiles.set(p.i + ',' + p.j, mesh)
    this.group.add(mesh)
  }

  dispose() {
    for (const mesh of this.tiles.values()) mesh.geometry.dispose()
    this.tiles.clear()
    this.material.dispose()
  }
}

let cachedIndex: number[] | null = null
function tileIndex(n: number): number[] {
  if (cachedIndex) return cachedIndex
  const index: number[] = []
  for (let a = 0; a < n - 1; a++)
    for (let b = 0; b < n - 1; b++) {
      const p = a * n + b
      index.push(p, p + n, p + 1, p + 1, p + n, p + n + 1)
    }
  return (cachedIndex = index)
}
