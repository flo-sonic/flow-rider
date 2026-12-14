import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { type RoutePoint, sampleRoute } from '../route/RouteBuilder'
import { fbm, rng } from './noise'
import { ROAD_HALF_WIDTH } from './RoadMesh'
import { edgeScale, slotCentres, slotsNear } from './slotWindow'
import type { Wind } from './sway'
import type { TerrainField } from './TerrainMesh'

const SLOT_M = 10 // one placement slot per 10 m of route
const RADIUS_M = 500 // straight-line distance from the rider (see slotWindow)
const FADE_M = 100 // trees grow in over the outer 100 m instead of popping in
const CANDIDATES = 10 // per slot and side; forest density decides how many are kept
const MIN_OFFSET = 4 // m beyond the road edge
const MAX_OFFSET = 90
const MAX_PER_KIND = 4000
const TREELINE_M = 2150

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** 0 = open meadow, 1 = dense forest. Shared with the terrain so forest floors are darker. */
export function forestDensity(x: number, z: number): number {
  return smoothstep(-0.15, 0.25, fbm(x / 160, z / 160, 11))
}

function colored(geo: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo
  const c = new THREE.Color(color)
  const n = g.getAttribute('position').count
  const arr = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3))
  g.deleteAttribute('uv')
  return g
}

const trunk = (r: number, h: number) => colored(new THREE.CylinderGeometry(r * 0.7, r, h, 6).translate(0, h / 2, 0), 0x5b4030)

/** Stacked cones: [radius, height, centre y, colour] per tier. */
function conifer(trunkH: number, tiers: [number, number, number, number][]): THREE.BufferGeometry {
  return mergeGeometries([
    trunk(0.2, trunkH),
    ...tiers.map(([r, h, y, col]) => colored(new THREE.ConeGeometry(r, h, 8).translate(0, y, 0), col)),
  ])!
}

/** Leafy crown from a few faceted blobs: [x, y, z, radius]. */
function blobs(parts: [number, number, number, number][], color: number, squash = 1): THREE.BufferGeometry[] {
  return parts.map(([x, y, z, r]) => colored(new THREE.IcosahedronGeometry(r, 1).scale(1, squash, 1).translate(x, y, z), color))
}

// Order matters: it is the index used by placements.
const KINDS = ['spruce', 'fir', 'larch', 'broadleaf', 'shrub', 'rock'] as const
type Kind = (typeof KINDS)[number]
// How far the top moves in a strong wind (m): conifers are stiffer than leafy crowns; rocks don't move.
const SWAY_M: Record<Kind, number> = { spruce: 0.35, fir: 0.4, larch: 0.4, broadleaf: 0.5, shrub: 0.08, rock: 0 }

function kindGeometry(kind: Kind): THREE.BufferGeometry {
  switch (kind) {
    case 'spruce':
      return conifer(1.2, [[2.0, 2.8, 2.2, 0x2a4f30], [1.6, 2.5, 3.5, 0x2d5533], [1.15, 2.1, 4.7, 0x305a36], [0.7, 1.7, 5.8, 0x335e38]])
    case 'fir': // tall and slim
      return conifer(1.6, [[1.3, 4.5, 3.6, 0x24452f], [0.9, 3.4, 5.6, 0x274a32], [0.5, 2.2, 7.4, 0x2a4f35]])
    case 'larch': // open, light yellow-green
      return conifer(1.4, [[1.7, 2.4, 2.4, 0x6c8a3a], [1.25, 2.2, 3.7, 0x74913f], [0.75, 2.0, 5.0, 0x7c9744]])
    case 'broadleaf':
      return mergeGeometries([
        trunk(0.28, 2.6),
        ...blobs([[0, 3.6, 0, 1.7], [1.0, 3.1, 0.4, 1.2], [-0.9, 3.2, -0.3, 1.3], [0.1, 4.6, -0.2, 1.1]], 0x4f7d2f),
      ])!
    case 'shrub': // dwarf pine / bushes, also above the treeline
      return mergeGeometries(blobs([[0, 0.35, 0, 0.9], [0.6, 0.3, 0.3, 0.6], [-0.5, 0.28, -0.2, 0.65]], 0x3c5a2c, 0.55))!
    case 'rock':
      return colored(new THREE.DodecahedronGeometry(1, 0), 0x8d877d)
  }
}

/**
 * Which plant grows here: broadleaf woods low down, spruce/fir higher, larch and dwarf pine
 * near the treeline, then shrubs and rock. `j` (0..1) jitters the band edges.
 */
function pickKind(y: number, r: number, j: number): Kind {
  const h = y + (j - 0.5) * 200
  if (h > TREELINE_M + 250) return 'rock'
  if (h > TREELINE_M) return r < 0.55 ? 'shrub' : 'rock'
  if (h > TREELINE_M - 300) return r < 0.4 ? 'larch' : r < 0.7 ? 'spruce' : 'shrub'
  if (h > 1300) return r < 0.45 ? 'spruce' : r < 0.75 ? 'fir' : r < 0.9 ? 'larch' : 'shrub'
  if (h > 900) return r < 0.4 ? 'broadleaf' : r < 0.75 ? 'spruce' : r < 0.9 ? 'fir' : 'shrub'
  return r < 0.7 ? 'broadleaf' : r < 0.85 ? 'spruce' : 'shrub'
}

interface Placement { kind: number; matrix: THREE.Matrix4; color: THREE.Color }

/**
 * Trees, shrubs and rocks as one InstancedMesh per kind along the road. Placement is
 * deterministic per 10 m slot (seeded by the slot's route distance): candidates 4-90 m from
 * the road edge are kept according to a forest-density noise (clusters of forest between
 * open meadows), never on any road (hairpins included). The species follows the altitude
 * and every instance gets a slight colour variation. Only the slots within RADIUS_M of the
 * rider are instanced; instances are recycled as the rider advances. With a `wind`, the plants
 * bend in it.
 */
export class ScenerySpawner {
  readonly group = new THREE.Group()
  private meshes: THREE.InstancedMesh[]
  private lastSlot = Number.NaN
  private blocked: ((x: number, z: number, margin: number) => boolean) | null = null
  private cache = new Map<number, Placement[]>()
  private q = new THREE.Quaternion()
  private up = new THREE.Vector3(0, 1, 0)
  private centres: Float64Array
  private matrix = new THREE.Matrix4()
  private grow = new THREE.Matrix4()

  constructor(private readonly points: RoutePoint[], private readonly field: TerrainField, wind?: Wind) {
    this.centres = slotCentres(points, SLOT_M)
    this.meshes = KINDS.map((kind) => {
      const geometry = kindGeometry(kind)
      const mesh = new THREE.InstancedMesh(
        geometry,
        new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
        MAX_PER_KIND,
      )
      mesh.setColorAt(0, new THREE.Color()) // allocates instanceColor (multiplies the vertex colours)
      mesh.count = 0
      mesh.castShadow = mesh.receiveShadow = true
      geometry.computeBoundingBox()
      if (wind && SWAY_M[kind] > 0) wind.sway(mesh, geometry.boundingBox!.max.y, SWAY_M[kind])
      return mesh
    })
    this.group.add(...this.meshes)
  }

  /** Keeps clear of the buildings (true where one stands): placements are made again. */
  setBuildings(blocked: ((x: number, z: number, margin: number) => boolean) | null) {
    this.blocked = blocked
    this.cache.clear()
    this.lastSlot = Number.NaN
  }

  update(distanceM: number) {
    const slot = Math.floor(distanceM / SLOT_M)
    if (slot === this.lastSlot) return
    this.lastSlot = slot

    const at = sampleRoute(this.points, distanceM)
    const near = slotsNear(this.centres, at.x, -at.z, RADIUS_M)
    const keep = new Set(near.map((n) => n.slot))
    for (const s of this.cache.keys()) if (!keep.has(s)) this.cache.delete(s)

    // Nearest first, so a full batch drops the farthest objects.
    const counts = this.meshes.map(() => 0)
    for (const { slot: s, dist } of near) {
      const k = edgeScale(dist, RADIUS_M, FADE_M)
      if (k <= 0) continue
      this.grow.makeScale(k, k, k)
      for (const p of this.placements(s)) {
        const i = counts[p.kind]
        if (i >= MAX_PER_KIND) continue
        this.meshes[p.kind].setMatrixAt(i, k < 1 ? this.matrix.multiplyMatrices(p.matrix, this.grow) : p.matrix)
        this.meshes[p.kind].setColorAt(i, p.color)
        counts[p.kind]++
      }
    }
    this.meshes.forEach((mesh, k) => {
      mesh.count = counts[k]
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor!.needsUpdate = true
      mesh.computeBoundingSphere() // lets three.js frustum-cull the batch
    })
  }

  /** Deterministic objects for one 10 m slot (cached: height lookups are the costly part). */
  private placements(s: number): Placement[] {
    const cached = this.cache.get(s)
    if (cached) return cached
    const out: Placement[] = []
    const end = this.points[this.points.length - 1].distanceFromStartM
    if (s >= 0 && s * SLOT_M <= end) {
      const rand = rng(s * 7919 + 17)
      for (const side of [-1, 1]) {
        for (let k = 0; k < CANDIDATES; k++) {
          // Draw every random number up front so placements stay stable whatever is skipped.
          const d = s * SLOT_M + rand() * SLOT_M
          const off = ROAD_HALF_WIDTH + MIN_OFFSET + rand() * (MAX_OFFSET - MIN_OFFSET)
          const keep = rand()
          const r = rand()
          const j = rand()
          const scale = 0.8 + rand() * 0.9
          const stretch = 0.85 + rand() * 0.5
          const spin = rand() * Math.PI * 2
          const shade = 0.8 + rand() * 0.35
          const tint = rand() - 0.5

          const a = sampleRoute(this.points, d - 2)
          const b = sampleRoute(this.points, d + 2)
          const dx = b.x - a.x
          const dz = -(b.z - a.z)
          const len = Math.hypot(dx, dz) || 1
          const x = (a.x + b.x) / 2 + (-dz / len) * off * side
          const z = -(a.z + b.z) / 2 + (dx / len) * off * side
          // Sparse scattered trees in meadows, dense in forests; a few always line the road.
          const density = forestDensity(x, z)
          if (keep > 0.06 + 0.94 * density * density) continue
          if (this.field.distanceToRoad(x, z) < ROAD_HALF_WIDTH + 3) continue // never on any road
          if (this.blocked?.(x, z, 1.5)) continue // nor in a house
          const y = this.field.heightAt(x, z)
          const kind = r < 0.06 ? 'rock' : pickKind(y, r, j)

          this.q.setFromAxisAngle(this.up, spin)
          const matrix = kind === 'rock'
            ? new THREE.Matrix4().compose(new THREE.Vector3(x, y + 0.2, z), this.q, new THREE.Vector3(scale * 1.3, scale * 0.8, scale))
            : new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.1, z), this.q, new THREE.Vector3(scale, scale * stretch, scale))
          const color = new THREE.Color(shade * (1 + tint * 0.12), shade, shade * (1 - tint * 0.15))
          out.push({ kind: KINDS.indexOf(kind), matrix, color })
        }
      }
    }
    this.cache.set(s, out)
    return out
  }

  dispose() {
    for (const mesh of this.meshes) {
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
      mesh.customDepthMaterial?.dispose()
      mesh.dispose()
    }
  }
}
