// Near-rider vine rows on staged vineyard parcels (plan step 13). Row centres lie on
// dot(p, n) = (k + 0.5) * spacing, the lines TerrainMesh draws as filtered stripes beyond
// this range. Rows keep a headland inside the verified boundary and stay clear of the road,
// water and buildings.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { sampleRoute, type RoutePoint } from '../route/RouteBuilder'
import { fadeGroundDetail } from './alpineMaterials'
import { hash2 } from './noise'
import type { Parcel, Parcels } from './parcels'
import { vineLeaves } from './surfaceTextures'
import type { TerrainField } from './TerrainMesh'

const CELL = 40
export const VINE_RANGE_M = 110
const HEADLAND_M = 1.5
const PIECE_M = 2.5
const STEP_M = 5
const SLICE_MS = 1.5
const MAX_PIECES = 9000

type Cell = { canopy: THREE.Matrix4[]; tints: THREE.Color[]; posts: THREE.Matrix4[] }
type Blocked = (x: number, z: number, margin: number) => boolean

/** Canopy pieces and posts of one 40 m cell. A piece belongs to the cell holding its midpoint. */
export function vineCell(i: number, j: number, parcels: Parcels, field: TerrainField, blocked: Blocked | null): Cell {
  const x0 = i * CELL, z0 = j * CELL
  const cell: Cell = { canopy: [], tints: [], posts: [] }
  for (const p of parcels.near(x0, z0, x0 + CELL, z0 + CELL)) {
    if (p.kind !== 'vineyard') continue
    const nx = -p.uz, nz = p.ux
    const corners = [[x0, z0], [x0 + CELL, z0], [x0, z0 + CELL], [x0 + CELL, z0 + CELL]]
    const along = corners.map(([x, z]) => x * p.ux + z * p.uz)
    const across = corners.map(([x, z]) => x * nx + z * nz)
    const yaw = Math.atan2(-p.uz, p.ux)
    for (let k = Math.floor(Math.min(...across) / p.spacingM - 0.5); k <= Math.ceil(Math.max(...across) / p.spacingM); k++) {
      const v = (k + 0.5) * p.spacingM
      for (let m = Math.floor(Math.min(...along) / PIECE_M); m <= Math.ceil(Math.max(...along) / PIECE_M); m++) {
        const u = (m + 0.5) * PIECE_M
        const x = u * p.ux + v * nx, z = u * p.uz + v * nz
        if (x < x0 || x >= x0 + CELL || z < z0 || z >= z0 + CELL) continue
        if (!fits(p, x, z, parcels, field, blocked)) continue
        const ax = x - p.ux * PIECE_M / 2, az = z - p.uz * PIECE_M / 2
        const ya = field.surfaceAt(ax, az), yb = field.surfaceAt(x + p.ux * PIECE_M / 2, z + p.uz * PIECE_M / 2)
        // Vines stand upright on the slope: shear the piece instead of tilting it.
        const shear = new THREE.Matrix4().makeShear((yb - ya) / PIECE_M, 0, 0, 0, 0, 0)
        const matrix = new THREE.Matrix4().makeRotationY(yaw).multiply(shear)
          .multiply(new THREE.Matrix4().makeScale(PIECE_M * 1.02, 0.87 + 0.23 * hash2(k, m, p.seed), .82 + .48 * hash2(k, m, p.seed + 8)))
        matrix.setPosition(x, (ya + yb) / 2 - 0.05, z)
        cell.canopy.push(matrix)
        const shade = 0.82 + 0.3 * hash2(k, m, p.seed + 1) + 0.08 * Math.sin(k * 0.7 + p.seed)
        const warm = field.landscape?.region === 'chianti'
        const leaf = warm ? new THREE.Color(1.03, .86, .64) : new THREE.Color(.76, .86, .91)
        cell.tints.push(leaf.multiplyScalar(shade))
        if (m % 2 === 0) {
          cell.posts.push(new THREE.Matrix4().makeRotationY(yaw + 0.3 * hash2(k, m, 7)).setPosition(ax, ya - 0.1, az))
        }
      }
    }
  }
  return cell
}

function fits(p: Parcel, x: number, z: number, parcels: Parcels, field: TerrainField, blocked: Blocked | null) {
  const hit = parcels.at(x, z)
  if (hit?.parcel !== p || hit.edge < HEADLAND_M + PIECE_M / 2) return false
  if (field.distanceToEdge(x, z, 8) < 2.5 + PIECE_M / 2) return false
  const map = field.landscape
  if (map && (map.water(x, z) > 0.15 || map.built(x, z) > 0.3)) return false
  return !blocked?.(x, z, PIECE_M / 2 + 0.5)
}

function canopyGeometry() {
  // Both faces of the trained canopy and a closed top, 0.45–1.6 m above the ground.
  const side = new THREE.PlaneGeometry(1, 1.15).translate(0, 1.02, 0.2)
  const back = side.clone().rotateY(Math.PI)
  const top = new THREE.PlaneGeometry(1, 0.4).rotateX(-Math.PI / 2).translate(0, 1.42, 0)
  const uv = top.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setY(i, 0.35 + 0.2 * uv.getY(i))
  // Scattered shoots break the clipped upper silhouette. Keep them on
  // the same sloped, instanced trellis as the main foliage.
  const shoots = [-.34, .05, .29].map((x, i) => new THREE.PlaneGeometry(.35, .57)
    .rotateZ(.37 * (i - 1)).rotateY(.7 * i).translate(x, 1.39 + .08 * i, .06))
  return mergeGeometries([side, back, top, ...shoots])!
}

export class Vineyards {
  readonly group = new THREE.Group()
  private canopy: THREE.InstancedMesh
  private posts: THREE.InstancedMesh
  private cells = new Map<number, Cell>()
  private queue: [number, number][] = []
  private blocked: Blocked | null = null
  private last = NaN

  constructor(private points: RoutePoint[], private field: TerrainField, private parcels: Parcels) {
    const leaves = new THREE.MeshLambertMaterial({ map: vineLeaves(), alphaTest: 0.45, side: THREE.DoubleSide })
    fadeGroundDetail(leaves, VINE_RANGE_M)
    this.canopy = new THREE.InstancedMesh(canopyGeometry(), leaves, MAX_PIECES)
    const wood = new THREE.MeshLambertMaterial({ color: 0x6a6258 })
    fadeGroundDetail(wood, VINE_RANGE_M * 0.7)
    this.posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 1.75, 0.07).translate(0, 0.87, 0), wood, MAX_PIECES / 2)
    this.canopy.name = 'vines'
    this.posts.name = 'vine-posts'
    this.canopy.castShadow = true
    for (const mesh of [this.canopy, this.posts]) {
      mesh.count = 0
      mesh.receiveShadow = true
      this.group.add(mesh)
    }
    this.canopy.setColorAt(0, new THREE.Color())
  }

  get counts() {
    return { pieces: this.canopy.count, posts: this.posts.count }
  }

  setBuildings(blocked: Blocked | null) {
    this.blocked = blocked
    this.cells.clear()
    this.last = NaN
  }

  /** `budgetMs` bounds the time spent building cells beyond 60 m; Infinity builds them all. */
  update(distanceM: number, budgetMs = SLICE_MS) {
    const deadline = performance.now() + budgetMs
    let fresh = false
    while (this.queue.length && performance.now() < deadline) {
      const [i, j] = this.queue.shift()!
      const key = i * 65536 + j
      if (!this.cells.has(key)) {
        this.cells.set(key, vineCell(i, j, this.parcels, this.field, this.blocked))
        fresh = true
      }
    }
    const step = Math.floor(distanceM / STEP_M)
    if (step === this.last && !fresh) return
    this.last = step
    const at = sampleRoute(this.points, step * STEP_M)
    const rx = at.x, rz = -at.z
    const reach = Math.ceil((VINE_RANGE_M + CELL) / CELL)
    const keep = new Set<number>()
    this.queue.length = 0
    const visible: Cell[] = []
    for (let i = Math.floor(rx / CELL) - reach; i <= Math.floor(rx / CELL) + reach; i++)
      for (let j = Math.floor(rz / CELL) - reach; j <= Math.floor(rz / CELL) + reach; j++) {
        const range = Math.hypot((i + 0.5) * CELL - rx, (j + 0.5) * CELL - rz) - CELL / Math.SQRT2
        if (range > VINE_RANGE_M + STEP_M) continue
        const key = i * 65536 + j
        keep.add(key)
        let cell = this.cells.get(key)
        if (!cell && (range < 60 || budgetMs === Infinity)) this.cells.set(key, cell = vineCell(i, j, this.parcels, this.field, this.blocked))
        if (cell) visible.push(cell)
        else this.queue.push([i, j])
      }
    for (const key of this.cells.keys()) if (!keep.has(key)) this.cells.delete(key)
    let pieces = 0, posts = 0
    for (const cell of visible) {
      for (let k = 0; k < cell.canopy.length && pieces < MAX_PIECES; k++) {
        this.canopy.setMatrixAt(pieces, cell.canopy[k])
        this.canopy.setColorAt(pieces++, cell.tints[k])
      }
      for (const post of cell.posts) if (posts < this.posts.instanceMatrix.count) this.posts.setMatrixAt(posts++, post)
    }
    this.canopy.count = pieces
    this.posts.count = posts
    for (const mesh of [this.canopy, this.posts]) {
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      mesh.computeBoundingSphere()
    }
  }

  dispose() {
    for (const mesh of [this.canopy, this.posts]) {
      mesh.geometry.dispose()
      const material = mesh.material as THREE.MeshLambertMaterial
      material.map?.dispose()
      material.dispose()
      mesh.dispose()
    }
  }
}
