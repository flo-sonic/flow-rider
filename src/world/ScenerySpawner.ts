import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { type RoutePoint, sampleRoute } from '../route/RouteBuilder'
import { rng } from './noise'
import { ROAD_HALF_WIDTH } from './RoadMesh'
import type { TerrainField } from './TerrainMesh'

const SLOT_M = 10 // one placement slot per 10 m of route
const BEHIND_M = 60
const AHEAD_M = 400
const MAX_TREES = 500
const MAX_ROCKS = 300
const TREELINE_M = 2150

function colored(geo: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const c = new THREE.Color(color)
  const n = geo.getAttribute('position').count
  const arr = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3)
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3))
  return geo
}

function treeGeometry(): THREE.BufferGeometry {
  const trunk = colored(new THREE.CylinderGeometry(0.18, 0.25, 1.4, 6).translate(0, 0.7, 0).toNonIndexed(), 0x5b4030)
  const low = colored(new THREE.ConeGeometry(1.7, 3.2, 7).translate(0, 2.6, 0).toNonIndexed(), 0x2f5d34)
  const high = colored(new THREE.ConeGeometry(1.2, 2.4, 7).translate(0, 4.2, 0).toNonIndexed(), 0x3a6f3c)
  return mergeGeometries([trunk, low, high])!
}

/**
 * Trees and rocks as InstancedMeshes along the road. Placement is deterministic per
 * 10 m slot (seeded by the slot's route distance), 5-30 m from the road edge and never on
 * any road (hairpins included). Only the window around the rider is instanced; instances
 * are recycled as the rider advances.
 */
export class ScenerySpawner {
  readonly group = new THREE.Group()
  private trees: THREE.InstancedMesh
  private rocks: THREE.InstancedMesh
  private lastSlot = Number.NaN
  private cache = new Map<number, { rock: boolean; matrix: THREE.Matrix4 }[]>()
  private q = new THREE.Quaternion()
  private up = new THREE.Vector3(0, 1, 0)

  constructor(private readonly points: RoutePoint[], private readonly field: TerrainField) {
    this.trees = new THREE.InstancedMesh(
      treeGeometry(),
      new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
      MAX_TREES,
    )
    this.rocks = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(1, 0),
      new THREE.MeshLambertMaterial({ color: 0x8d877d, flatShading: true }),
      MAX_ROCKS,
    )
    this.group.add(this.trees, this.rocks)
  }

  update(distanceM: number) {
    const slot = Math.floor(distanceM / SLOT_M)
    if (slot === this.lastSlot) return
    this.lastSlot = slot

    const first = slot - BEHIND_M / SLOT_M
    const last = slot + AHEAD_M / SLOT_M
    for (const s of this.cache.keys()) if (s < first || s > last) this.cache.delete(s)

    let t = 0
    let r = 0
    for (let s = first; s <= last; s++) {
      for (const p of this.placements(s)) {
        if (p.rock && r < MAX_ROCKS) this.rocks.setMatrixAt(r++, p.matrix)
        else if (!p.rock && t < MAX_TREES) this.trees.setMatrixAt(t++, p.matrix)
      }
    }
    for (const [mesh, count] of [[this.trees, t], [this.rocks, r]] as const) {
      mesh.count = count
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere() // lets three.js frustum-cull the batch
    }
  }

  /** Deterministic objects for one 10 m slot (cached: height lookups are the costly part). */
  private placements(s: number): { rock: boolean; matrix: THREE.Matrix4 }[] {
    const cached = this.cache.get(s)
    if (cached) return cached
    const out: { rock: boolean; matrix: THREE.Matrix4 }[] = []
    const end = this.points[this.points.length - 1].distanceFromStartM
    if (s >= 0 && s * SLOT_M <= end) {
      const rand = rng(s * 7919 + 17)
      for (const side of [-1, 1]) {
        const count = Math.floor(rand() * 3.2)
        for (let k = 0; k < count; k++) {
          const d = s * SLOT_M + rand() * SLOT_M
          const a = sampleRoute(this.points, d - 2)
          const b = sampleRoute(this.points, d + 2)
          const dx = b.x - a.x
          const dz = -(b.z - a.z)
          const len = Math.hypot(dx, dz) || 1
          const off = ROAD_HALF_WIDTH + 5 + rand() * 25
          const x = (a.x + b.x) / 2 + (-dz / len) * off * side
          const z = -(a.z + b.z) / 2 + (dx / len) * off * side
          const scale = 0.7 + rand() * 0.8
          const isRock = rand() < 0.15
          const spin = rand() * Math.PI * 2
          const stretch = 0.9 + rand() * 0.5
          if (this.field.distanceToRoad(x, z) < ROAD_HALF_WIDTH + 3) continue // never on any road
          const y = this.field.heightAt(x, z)
          this.q.setFromAxisAngle(this.up, spin)
          const rock = isRock || y > TREELINE_M
          const matrix = rock
            ? new THREE.Matrix4().compose(new THREE.Vector3(x, y + 0.2, z), this.q, new THREE.Vector3(scale * 1.3, scale * 0.8, scale))
            : new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.1, z), this.q, new THREE.Vector3(scale, scale * stretch, scale))
          out.push({ rock, matrix })
        }
      }
    }
    this.cache.set(s, out)
    return out
  }

  dispose() {
    for (const mesh of [this.trees, this.rocks]) {
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
      mesh.dispose()
    }
  }
}
