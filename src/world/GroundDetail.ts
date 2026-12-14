import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { type RoutePoint, sampleRoute } from '../route/RouteBuilder'
import { rng } from './noise'
import { ROAD_HALF_WIDTH } from './RoadMesh'
import { forestDensity } from './ScenerySpawner'
import { edgeScale, slotCentres, slotsNear } from './slotWindow'
import type { Wind } from './sway'
import type { TerrainField } from './TerrainMesh'

// The ground within ~20 m of the road, where most of what the rider sees is: grass tufts,
// flowers and boulders. Same streaming scheme as the trees, on a finer grid and a smaller
// radius around the rider.
const SLOT_M = 5
const RADIUS_M = 250
const FADE_M = 60
const CANDIDATES = 16 // per slot and side
const NEAR = ROAD_HALF_WIDTH + 1.1 // just past the verge
const FAR = ROAD_HALF_WIDTH + 20
const MAX_PER_KIND = 6000
const TREELINE_M = 2150
const SNOWLINE_M = 2650

const KINDS = ['tuft', 'flower', 'boulder'] as const
type Kind = (typeof KINDS)[number]
const SWAY_M: Record<Kind, number> = { tuft: 0.14, flower: 0.08, boulder: 0 } // tip movement in a strong wind

const FLOWER_COLOURS = [0xf5f2ea, 0xf3d23a, 0xb57ad8, 0xe0484a, 0x6f8fe8, 0xf0a0c0]

function withColor(geo: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo
  const c = new THREE.Color(color)
  const n = g.getAttribute('position').count
  const arr = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3))
  g.deleteAttribute('uv')
  return g
}

function kindGeometry(kind: Kind): THREE.BufferGeometry {
  const r = rng(kind.length * 31)
  switch (kind) {
    case 'tuft': { // a clump of leaning blades
      const blades = Array.from({ length: 9 }, () => {
        const h = 0.3 + r() * 0.35
        const g = new THREE.ConeGeometry(0.035, h, 3).translate(0, h / 2, 0)
        g.rotateZ((r() - 0.5) * 0.7).rotateX((r() - 0.5) * 0.7)
        return withColor(g.translate((r() - 0.5) * 0.25, 0, (r() - 0.5) * 0.25), r() < 0.5 ? 0x6a9a3c : 0x56852f)
      })
      return mergeGeometries(blades)!
    }
    case 'flower': { // white heads (tinted per instance) on short green stems
      const parts: THREE.BufferGeometry[] = []
      for (let i = 0; i < 6; i++) {
        const x = (r() - 0.5) * 0.4
        const z = (r() - 0.5) * 0.4
        const h = 0.14 + r() * 0.2
        parts.push(withColor(new THREE.CylinderGeometry(0.008, 0.008, h, 3).translate(x, h / 2, z), 0x7fa060))
        parts.push(withColor(new THREE.IcosahedronGeometry(0.045, 0).translate(x, h, z), 0xffffff))
      }
      return mergeGeometries(parts)!
    }
    case 'boulder':
      return withColor(new THREE.DodecahedronGeometry(0.5, 0), 0x8f8a80)
  }
}

interface Placement { kind: number; matrix: THREE.Matrix4; color: THREE.Color }

export class GroundDetail {
  readonly group = new THREE.Group()
  private meshes: THREE.InstancedMesh[]
  private lastSlot = Number.NaN
  private blocked: ((x: number, z: number, margin: number) => boolean) | null = null
  private cache = new Map<number, Placement[]>()
  private q = new THREE.Quaternion()
  private e = new THREE.Euler()
  private centres: Float64Array
  private matrix = new THREE.Matrix4()
  private grow = new THREE.Matrix4()

  constructor(private readonly points: RoutePoint[], private readonly field: TerrainField, wind?: Wind) {
    this.centres = slotCentres(points, SLOT_M)
    this.meshes = KINDS.map((kind) => {
      const geometry = kindGeometry(kind)
      const mesh = new THREE.InstancedMesh(
        geometry,
        new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: kind === 'boulder' }),
        MAX_PER_KIND,
      )
      mesh.setColorAt(0, new THREE.Color())
      mesh.count = 0
      mesh.castShadow = kind === 'boulder' // thousands of blades casting shadows would cost too much
      mesh.receiveShadow = true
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
      mesh.computeBoundingSphere()
    })
  }

  /** What grows here: meadow flowers low down, fewer in forest, rock and scree up high. */
  private pick(y: number, forest: number, r: number): Kind | null {
    if (y > SNOWLINE_M) return r < 0.25 ? 'boulder' : null
    if (y > TREELINE_M) return r < 0.4 ? 'boulder' : r < 0.85 ? 'tuft' : 'flower'
    const flowers = 0.3 * (1 - forest)
    return r < 0.1 ? 'boulder' : r < 0.1 + flowers ? 'flower' : 'tuft'
  }

  private placements(s: number): Placement[] {
    const cached = this.cache.get(s)
    if (cached) return cached
    const out: Placement[] = []
    const end = this.points[this.points.length - 1].distanceFromStartM
    if (s >= 0 && s * SLOT_M <= end) {
      const rand = rng(s * 104729 + 3)
      for (const side of [-1, 1]) {
        for (let k = 0; k < CANDIDATES; k++) {
          // Draw every random number up front so placements stay stable whatever is skipped.
          const d = s * SLOT_M + rand() * SLOT_M
          const off = NEAR + rand() ** 1.6 * (FAR - NEAR) // denser close to the road
          const r = rand()
          const keep = rand()
          const scale = 0.6 + rand() * 0.9
          const spin = rand() * Math.PI * 2
          const tilt = (rand() - 0.5) * 0.5
          const shade = 0.85 + rand() * 0.3
          const hue = rand()

          const a = sampleRoute(this.points, d - 2)
          const b = sampleRoute(this.points, d + 2)
          const dx = b.x - a.x
          const dz = -(b.z - a.z)
          const len = Math.hypot(dx, dz) || 1
          const x = (a.x + b.x) / 2 + (-dz / len) * off * side
          const z = -(a.z + b.z) / 2 + (dx / len) * off * side
          const forest = forestDensity(x, z)
          if (keep > 0.75 - 0.35 * forest) continue // the forest floor is darker and barer
          if (this.field.distanceToRoad(x, z, 30) < NEAR) continue // not on any road (hairpins)
          if (this.blocked?.(x, z, 0.3)) continue // nor in a house
          const y = this.field.heightAt(x, z)
          const kind = this.pick(y, forest, r)
          if (!kind) continue

          let color: THREE.Color
          let size: THREE.Vector3
          if (kind === 'boulder') {
            const big = 0.25 + scale * scale * 0.7
            size = new THREE.Vector3(big * 1.3, big * 0.75, big)
            color = new THREE.Color(shade, shade * 0.98, shade * 0.94)
          } else if (kind === 'flower') {
            size = new THREE.Vector3(scale, scale, scale)
            color = new THREE.Color(FLOWER_COLOURS[Math.floor(hue * FLOWER_COLOURS.length)]).multiplyScalar(shade)
          } else {
            size = new THREE.Vector3(scale, scale * (0.8 + hue * 0.5), scale)
            // Drier, yellower grass higher up.
            const dry = Math.min(1, Math.max(0, (y - 1200) / 1200)) * 0.5 + hue * 0.2
            color = new THREE.Color(shade * (1 + dry * 0.35), shade, shade * (1 - dry * 0.4))
          }
          this.e.set(kind === 'boulder' ? tilt : tilt * 0.3, spin, kind === 'boulder' ? tilt * 0.6 : 0)
          this.q.setFromEuler(this.e)
          const sink = kind === 'boulder' ? size.y * 0.25 : 0.03
          out.push({
            kind: KINDS.indexOf(kind),
            matrix: new THREE.Matrix4().compose(new THREE.Vector3(x, y - sink, z), this.q, size),
            color,
          })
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
