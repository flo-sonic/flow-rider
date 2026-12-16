import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { type RoutePoint, sampleRoute } from '../route/RouteBuilder'
import type { Region } from './buildings'
import { rng } from './noise'
import { forestDensity } from './ScenerySpawner'
import type { TerrainField } from './TerrainMesh'

// Animals of the place, grazing in herds in the open meadows beside the road: deer in
// Richmond Park, cows on Alpine pastures, sheep in Provence and Tuscany, both in Flanders and
// Zeeland. They graze with their heads down, now and then walk a few steps (legs swinging) and
// look up at the rider coming past. One instanced mesh per species; heads and legs move in the
// vertex shader by a per-animal pose set here.

export const SPECIES = ['cow', 'sheep', 'hind', 'stag'] as const
export type Species = (typeof SPECIES)[number]

const VISIBLE_M = 400 // herds this far from the rider are animated and drawn
const ALERT_M = 35 // closer than this, an animal stops and looks at the rider
const WALK_MS = 0.6
const STRIDE_HZ = 1.7
// Head angle about the base of the neck (rad, + = down): grazing, walking, looking up.
export const HEAD: Record<Species, { graze: number; walk: number; look: number }> = {
  cow: { graze: 1.1, walk: 0.35, look: -0.15 },
  sheep: { graze: 1.2, walk: 0.4, look: -0.2 },
  hind: { graze: 2.1, walk: 0.5, look: -0.1 },
  stag: { graze: 2.1, walk: 0.5, look: -0.1 },
}
const MIN_OFFSET = 25 // herds stand this far from the road...
const MAX_OFFSET = 140 // ...and no farther (they'd be lost in the haze)
const CLEAR_OF_ROAD = 12 // no animal on any road (stacked hairpins)
const TREELINE_M = 2150

interface Fauna { species: Species[]; weights: number[]; everyM: number; herd: [number, number]; colors: Partial<Record<Species, number[]>> }

/** What grazes where, how often a herd stands by the road, how big it is and its coats. */
function faunaFor(region: Region, groundM: number): Fauna {
  if (region === 'english') return { species: ['hind', 'stag'], weights: [1, 0], everyM: 450, herd: [5, 12], colors: { hind: [0x8a5a3a, 0x7d5234, 0x9a6a46], stag: [0x6e472c, 0x7a4e30] } }
  if (region === 'lowlands') return { species: ['cow', 'sheep'], weights: [0.5, 0.5], everyM: 800, herd: [4, 10], colors: { cow: [0x262626, 0xf0ede6, 0x2e2a28, 0x8a5634], sheep: [0xe8e2d2, 0xddd5c2] } }
  if (region === 'mediterranean') return { species: ['sheep'], weights: [1], everyM: 1500, herd: [6, 14], colors: { sheep: [0xe6dfcc, 0xd9cfb8, 0xcfc3a8, 0x4a3f36] } }
  if (groundM > TREELINE_M) return { species: ['sheep'], weights: [1], everyM: 1100, herd: [6, 14], colors: { sheep: [0xe6dfcc, 0xd9cfb8, 0x4a3f36] } }
  // Alpine and Central European pastures: Tarentaise, Simmental, Charolais.
  return { species: ['cow', 'sheep'], weights: [0.8, 0.2], everyM: 1000, herd: [3, 8], colors: { cow: [0xb08a60, 0x9a6a44, 0xe8e0d0, 0x7a4e30], sheep: [0xe6dfcc, 0xd9cfb8] } }
}

export interface Animal {
  species: Species
  x: number
  y: number
  z: number
  yaw: number
  color: number
  state: 'graze' | 'walk' | 'look'
  left: number // seconds left in this state
  head: number // current head angle
  stride: number // phase of the legs
  herd: Herd
}

export interface Herd { x: number; z: number; radius: number; animals: Animal[] }

/**
 * Herds along the route: every so often (by region) a site 25-140 m off the road, kept only in
 * open meadow on gentle ground, clear of every road and building. Deterministic per route.
 */
export function placeHerds(points: RoutePoint[], field: TerrainField, region: Region, blocked: ((x: number, z: number, margin: number) => boolean) | null, seed = 1): Herd[] {
  const r = rng(seed)
  const end = points[points.length - 1].distanceFromStartM
  const herds: Herd[] = []
  let d = 150 + r() * 300
  while (d < end - 50) {
    const at = sampleRoute(points, d)
    const fauna = faunaFor(region, at.elevationM)
    // Draw every random number up front so the herds stay put whatever is skipped.
    const side = r() < 0.5 ? -1 : 1
    const off = MIN_OFFSET + r() * (MAX_OFFSET - MIN_OFFSET)
    const pick = r()
    const size = fauna.herd[0] + Math.floor(r() * (fauna.herd[1] - fauna.herd[0] + 1))
    const herdSeed = Math.floor(r() * 1e9)
    const next = fauna.everyM * (0.5 + r())

    const a = sampleRoute(points, d - 2)
    const b = sampleRoute(points, d + 2)
    const dx = b.x - a.x
    const dz = -(b.z - a.z)
    const len = Math.hypot(dx, dz) || 1
    const x = at.x + (-dz / len) * off * side
    const z = -at.z + (dx / len) * off * side
    d += next
    if (!open(field, blocked, x, z, 8)) continue

    let acc = 0
    const species = fauna.species.find((_, i) => pick < (acc += fauna.weights[i] / fauna.weights.reduce((s, w) => s + w, 0))) ?? fauna.species[0]
    const radius = 5 + size * 1.2
    const hr = rng(herdSeed)
    const herd: Herd = { x, z, radius, animals: [] }
    for (let k = 0; k < size; k++) {
      const ang = hr() * Math.PI * 2
      const dist = Math.sqrt(hr()) * radius
      const ax = x + Math.cos(ang) * dist
      const az = z + Math.sin(ang) * dist
      const yaw = hr() * Math.PI * 2
      const coat = hr()
      const left = hr() * 8
      // A red deer herd has its stag.
      const sp: Species = species === 'hind' && k === 0 ? 'stag' : species
      if (!open(field, blocked, ax, az, 2)) continue
      const coats = fauna.colors[sp] ?? [0xffffff]
      herd.animals.push({
        species: sp, x: ax, y: field.heightAt(ax, az), z: az, yaw, color: coats[Math.floor(coat * coats.length)],
        state: 'graze', left, head: HEAD[sp].graze, stride: 0, herd,
      })
    }
    if (herd.animals.length) herds.push(herd)
  }
  return herds
}

/** Open meadow on gentle ground, clear of roads and buildings. */
function open(field: TerrainField, blocked: ((x: number, z: number, margin: number) => boolean) | null, x: number, z: number, margin: number): boolean {
  if (field.distanceToRoad(x, z, CLEAR_OF_ROAD + margin) < CLEAR_OF_ROAD) return false
  if ((field.landscape?.forest(x, z) ?? forestDensity(x, z)) > 0.3 || (field.landscape?.bare(x, z) ?? 0) > 0.35 || (field.landscape?.water(x, z) ?? 0) > 0.1) return false
  if (blocked?.(x, z, margin + 2)) return false
  const s = 4
  const h = [field.heightAt(x + s, z), field.heightAt(x - s, z), field.heightAt(x, z + s), field.heightAt(x, z - s)]
  return Math.max(...h) - Math.min(...h) < 3 // up to ~35 % across the spot
}

/**
 * One step of an animal's day: grazing most of the time, a few steps now and then (back
 * towards the herd when it has strayed), and a look at the rider when they come close.
 * `rand` decides how long each spell lasts.
 */
export function stepAnimal(a: Animal, dt: number, riderDist: number, riderDir: number, rand: () => number) {
  a.left -= dt
  if (riderDist < ALERT_M) {
    if (a.state !== 'look') a.left = 4 + rand() * 4
    a.state = 'look'
    turnTowards(a, riderDir, dt * 0.8)
  } else if (a.left <= 0) {
    const strayed = Math.hypot(a.x - a.herd.x, a.z - a.herd.z) > a.herd.radius
    const x = rand()
    if (strayed || (a.state === 'graze' && x < 0.35)) {
      a.state = 'walk'
      a.left = 2 + rand() * 4
      a.yaw = strayed ? Math.atan2(a.herd.x - a.x, a.herd.z - a.z) : a.yaw + (rand() - 0.5) * 1.6
    } else if (a.state === 'graze' && x < 0.5) {
      a.state = 'look'
      a.left = 2 + rand() * 3
    } else {
      a.state = 'graze'
      a.left = 5 + rand() * 12
    }
  }
  const head = HEAD[a.species]
  const wantHead = a.state === 'graze' ? head.graze + Math.sin(a.left * 2.3) * 0.08 : a.state === 'walk' ? head.walk : head.look
  a.head += (wantHead - a.head) * (1 - Math.exp(-dt * 2.5))
  if (a.state === 'walk') {
    a.x += Math.sin(a.yaw) * WALK_MS * dt
    a.z += Math.cos(a.yaw) * WALK_MS * dt
    a.stride += dt * STRIDE_HZ * Math.PI * 2
    return true // moved: needs its height again
  }
  return false
}

function turnTowards(a: Animal, yaw: number, maxStep: number) {
  let d = yaw - a.yaw
  while (d > Math.PI) d -= 2 * Math.PI
  while (d < -Math.PI) d += 2 * Math.PI
  a.yaw += Math.max(-maxStep, Math.min(maxStep, d))
}

// ---- Geometry: low-poly boxes, head to +z. Per vertex: aPart (0 body, 1 head, 2 and 3 the
// diagonal leg pairs) and aPivot (y, z) of the joint it turns about.

interface Part { size: [number, number, number]; at: [number, number, number]; color: number; part?: number; pivot?: [number, number]; shape?: 'box' | 'blob'; tilt?: number }

function part({ size: [w, h, l], at: [x, y, z], color, part = 0, pivot = [0, 0], shape = 'box', tilt = 0 }: Part): THREE.BufferGeometry {
  const g = (shape === 'blob' ? new THREE.IcosahedronGeometry(0.5, 1).scale(w, h, l) : new THREE.BoxGeometry(w, h, l)).rotateX(tilt).translate(x, y, z).toNonIndexed()
  g.deleteAttribute('uv')
  const n = g.getAttribute('position').count
  const c = new THREE.Color(color)
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3))
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Array(n).fill(part), 1))
  g.setAttribute('aPivot', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => pivot).flat(), 2))
  return g
}

/** Four legs from hips at height `hip`, `dx` apart sideways and `dz` fore and aft. */
function legs(hip: number, dx: number, dz: number, thick: number, color: number): THREE.BufferGeometry[] {
  return [[1, 1, 2], [-1, -1, 2], [-1, 1, 3], [1, -1, 3]].map(([sx, sz, p]) =>
    part({ size: [thick, hip, thick], at: [sx * dx, hip / 2, sz * dz], color, part: p, pivot: [hip, sz * dz] }))
}

const TINTED = 0xffffff // multiplied by the animal's coat colour
const DARK = 0x3a3330

export function speciesGeometry(species: Species): THREE.BufferGeometry {
  switch (species) {
    case 'cow': return mergeGeometries([
      part({ size: [0.75, 0.8, 1.7], at: [0, 1.15, 0], color: TINTED }),
      part({ size: [0.34, 0.42, 0.5], at: [0, 1.33, 0.98], color: TINTED, part: 1, pivot: [1.3, 0.75] }), // neck
      part({ size: [0.36, 0.42, 0.5], at: [0, 1.3, 1.35], color: TINTED, part: 1, pivot: [1.3, 0.75] }),
      part({ size: [0.3, 0.2, 0.12], at: [0, 1.18, 1.62], color: 0xd9b8a8, part: 1, pivot: [1.3, 0.75] }), // muzzle
      part({ size: [0.6, 0.06, 0.06], at: [0, 1.54, 1.2], color: 0xe8e0c8, part: 1, pivot: [1.3, 0.75] }), // horns
      part({ size: [0.06, 0.7, 0.06], at: [0, 1.05, -0.86], color: TINTED }), // tail
      ...legs(0.78, 0.25, 0.6, 0.15, 0x8a8a8a),
    ])!
    case 'sheep': return mergeGeometries([
      part({ size: [0.62, 0.6, 0.95], at: [0, 0.72, 0], color: TINTED, shape: 'blob' }),
      part({ size: [0.2, 0.26, 0.34], at: [0, 0.85, 0.65], color: DARK, part: 1, pivot: [0.8, 0.4] }),
      part({ size: [0.36, 0.06, 0.08], at: [0, 0.93, 0.6], color: DARK, part: 1, pivot: [0.8, 0.4] }), // ears
      ...legs(0.45, 0.16, 0.3, 0.08, DARK),
    ])!
    case 'hind':
    case 'stag': {
      // The neck rises 55° forward from the front of the body; the head turns about its base.
      const head: [number, number] = [1.35, 0.45]
      const parts = [
        part({ size: [0.42, 0.55, 1.15], at: [0, 1.15, 0], color: TINTED }),
        part({ size: [0.2, 0.22, 0.8], at: [0, 1.66, 0.68], color: TINTED, part: 1, pivot: head, tilt: -0.96 }), // neck
        part({ size: [0.2, 0.22, 0.42], at: [0, 1.98, 1.0], color: TINTED, part: 1, pivot: head }),
        part({ size: [0.26, 0.16, 0.05], at: [0, 2.1, 0.88], color: TINTED, part: 1, pivot: head }), // ears
        part({ size: [0.3, 0.2, 0.08], at: [0, 1.0, -0.58], color: 0xe9e1d0 }), // pale rump
        ...legs(0.9, 0.14, 0.42, 0.08, 0x6a5a4a),
      ]
      if (species === 'stag') {
        for (const s of [1, -1]) {
          parts.push(part({ size: [0.04, 0.55, 0.04], at: [s * 0.14, 2.35, 0.9], color: 0xcdbb9a, part: 1, pivot: head }))
          parts.push(part({ size: [0.04, 0.04, 0.3], at: [s * 0.16, 2.45, 1.02], color: 0xcdbb9a, part: 1, pivot: head }))
          parts.push(part({ size: [0.28, 0.04, 0.04], at: [s * 0.27, 2.6, 0.88], color: 0xcdbb9a, part: 1, pivot: head }))
        }
      }
      return mergeGeometries(parts)!
    }
  }
}

/** Turns the head and legs about their joints by the animal's pose (head angle, leg swing). */
const POSE_GLSL = /* glsl */ `
#include <begin_vertex>
{
  float a = aPart < 0.5 ? 0.0 : aPart < 1.5 ? aPose.x : aPart < 2.5 ? aPose.y : -aPose.y;
  float c = cos( a );
  float s = sin( a );
  vec2 p = transformed.yz - aPivot;
  transformed.yz = aPivot + vec2( p.x * c - p.y * s, p.x * s + p.y * c );
}
`

const LEG_SWING = 0.35

export class Animals {
  readonly group = new THREE.Group()
  private meshes: THREE.InstancedMesh[] = []
  private poses: THREE.InstancedBufferAttribute[] = []
  private rand: () => number
  private m = new THREE.Matrix4()
  private q = new THREE.Quaternion()
  private p = new THREE.Vector3()
  private one = new THREE.Vector3(1, 1, 1)
  private up = new THREE.Vector3(0, 1, 0)
  private c = new THREE.Color()

  constructor(readonly herds: Herd[], private readonly field: TerrainField, seed = 1) {
    this.rand = rng(seed + 7)
    for (const species of SPECIES) {
      const n = herds.reduce((s, h) => s + h.animals.filter((a) => a.species === species).length, 0)
      const geometry = speciesGeometry(species)
      const pose = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 2), 2)
      geometry.setAttribute('aPose', pose)
      const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
      material.onBeforeCompile = (shader) => {
        shader.vertexShader = 'attribute float aPart;\nattribute vec2 aPivot;\nattribute vec2 aPose;\n' +
          shader.vertexShader.replace('#include <begin_vertex>', POSE_GLSL)
      }
      const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, n))
      mesh.setColorAt(0, new THREE.Color())
      mesh.count = 0
      mesh.castShadow = mesh.receiveShadow = true
      mesh.frustumCulled = false // spread along the route; only the herds near the rider are drawn
      this.meshes.push(mesh)
      this.poses.push(pose)
    }
    this.group.add(...this.meshes)
  }

  /** `rider`: the rider's position in world-group coordinates. */
  update(dt: number, rider: THREE.Vector3) {
    const counts = this.meshes.map(() => 0)
    for (const herd of this.herds) {
      if (Math.hypot(herd.x - rider.x, herd.z - rider.z) > VISIBLE_M) continue
      for (const a of herd.animals) {
        const dist = Math.hypot(rider.x - a.x, rider.z - a.z)
        if (stepAnimal(a, dt, dist, Math.atan2(rider.x - a.x, rider.z - a.z), this.rand)) a.y = this.field.heightAt(a.x, a.z)
        const k = SPECIES.indexOf(a.species)
        const i = counts[k]++
        this.q.setFromAxisAngle(this.up, a.yaw)
        this.meshes[k].setMatrixAt(i, this.m.compose(this.p.set(a.x, a.y - 0.05, a.z), this.q, this.one))
        this.meshes[k].setColorAt(i, this.c.set(a.color))
        this.poses[k].setXY(i, a.head, a.state === 'walk' ? Math.sin(a.stride) * LEG_SWING : 0)
      }
    }
    this.meshes.forEach((mesh, k) => {
      mesh.count = counts[k]
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor!.needsUpdate = true
      this.poses[k].needsUpdate = true
    })
  }

  get animalCount(): number {
    return this.herds.reduce((n, h) => n + h.animals.length, 0)
  }

  dispose() {
    for (const mesh of this.meshes) {
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
      mesh.dispose()
    }
  }
}
