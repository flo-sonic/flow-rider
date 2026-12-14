import * as THREE from 'three'
import { BuildingIndex, type Footprint, type Plan, type Region, type XZ, footprintShape, planBuilding, ringArea, styleAt } from './buildings'
import { ROAD_HALF_WIDTH } from './RoadMesh'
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
const BASEMENT = 0x8d877d
const OVERHANG_M = 0.4
const WINDOW_W = 0.9
const WINDOW_H = 1.25
const WINDOW_GAP = 2.8 // centre to centre
const WINDOW_OUT = 0.04 // off the wall, so it never flickers into it
const WINDOW = 0x2f353c
const CHURCH_WINDOW = 0x3a3f52

class Builder {
  pos: number[] = []
  col: number[] = []
  private c = new THREE.Color()
  private ab = new THREE.Vector3()
  private ac = new THREE.Vector3()

  /** A triangle, wound to face `facing` (so its normal, used for shadow bias, points out). */
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: number, shade: number, facing: THREE.Vector3) {
    const n = this.ab.subVectors(b, a).cross(this.ac.subVectors(c, a))
    const [p, q] = n.dot(facing) >= 0 ? [b, c] : [c, b]
    this.pos.push(a.x, a.y, a.z, p.x, p.y, p.z, q.x, q.y, q.z)
    this.c.set(color).multiplyScalar(shade)
    for (let k = 0; k < 3; k++) this.col.push(this.c.r, this.c.g, this.c.b)
  }

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: number, shade: number, facing: THREE.Vector3) {
    this.tri(a, b, c, color, shade, facing)
    this.tri(a, c, d, color, shade, facing)
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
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

function addBuilding(b: Builder, ring: XZ[], shape: ReturnType<typeof footprintShape>, plan: Plan, ground: { min: number; mean: number }, shade: number) {
  const base = ground.min - SINK_M
  const floor = ground.mean
  const eave = floor + plan.wallM
  const ccw = ringArea(ring) > 0
  const levelM = plan.kind === 'church' ? plan.wallM : (plan.wallM - 0.3) / plan.levels

  // Walls, in bands: stone base, ground floor, wooden upper floors.
  const bands: [number, number, number][] = []
  const plinth = plan.plinth ?? (floor - ground.min > 1 ? BASEMENT : null)
  const plinthTop = plinth !== null ? Math.min(eave, floor + (plan.plinth !== null ? PLINTH_M : 0)) : base
  if (plinth !== null) bands.push([base, plinthTop, plinth])
  const upperFrom = plan.upper !== null ? Math.min(eave, floor + levelM + 0.3) : eave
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
    for (const [y0, y1, color] of bands) {
      if (y1 - y0 < 0.01) continue
      b.quad(v(p.x, y0, p.z), v(q.x, y0, q.z), v(q.x, y1, q.z), v(p.x, y1, p.z), color, shade, out)
    }
    if (!plan.windows || len < 2.2) continue
    // Rows of windows, one per level (a church: one row of tall ones).
    const n = Math.max(1, Math.floor((len - 1.2) / WINDOW_GAP))
    const tall = plan.kind === 'church'
    const rows = tall ? 1 : plan.levels
    for (let k = 0; k < rows; k++) {
      const y0 = tall ? floor + 2 : floor + 0.9 + k * levelM
      const y1 = y0 + (tall ? Math.min(4, plan.wallM - 3) : WINDOW_H)
      if (y1 > eave - 0.25) break
      for (let w = 0; w < n; w++) {
        const t = (len * (w + 0.5)) / n
        const ex = (q.x - p.x) / len
        const ez = (q.z - p.z) / len
        const cx = p.x + ex * t + nx * WINDOW_OUT
        const cz = p.z + ez * t + nz * WINDOW_OUT
        const hw = (tall ? 0.6 : WINDOW_W) / 2
        b.quad(v(cx - ex * hw, y0, cz - ez * hw), v(cx + ex * hw, y0, cz + ez * hw), v(cx + ex * hw, y1, cz + ez * hw), v(cx - ex * hw, y1, cz - ez * hw),
          tall ? CHURCH_WINDOW : WINDOW, 1, out)
      }
    }
  }

  // Roof.
  if (plan.roof === 'flat') {
    const contour = ring.map((p) => new THREE.Vector2(p.x, p.z))
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      b.tri(v(ring[i].x, eave, ring[i].z), v(ring[j].x, eave, ring[j].z), v(ring[k].x, eave, ring[k].z), plan.roofColor, shade, UP)
    }
    return
  }
  const { centre: c, axis: u } = shape
  const w = { x: -u.z, z: u.x }
  const tan = Math.tan(plan.pitch)
  const L = shape.halfLong + OVERHANG_M
  const W = shape.halfShort + OVERHANG_M
  const low = eave - OVERHANG_M * tan // the eaves drop over the overhang
  const ridgeY = eave + shape.halfShort * tan
  const at = (i: number, j: number, y: number) => v(c.x + u.x * i + w.x * j, y, c.z + u.z * i + w.z * j)
  // A hip roof's ridge stops short of the ends by the slope's run.
  const R = plan.roof === 'hip' ? Math.max(0, L - W) : L
  const ridgeA = at(R, 0, ridgeY)
  const ridgeB = at(-R, 0, ridgeY)
  for (const j of [1, -1]) {
    const facing = v(w.x * j, 1, w.z * j)
    b.quad(at(L, W * j, low), at(-L, W * j, low), ridgeB, ridgeA, plan.roofColor, shade, facing)
  }
  if (plan.roof === 'hip') {
    for (const i of [1, -1]) b.tri(at(L * i, W, low), at(L * i, -W, low), i > 0 ? ridgeA : ridgeB, plan.roofColor, shade, v(u.x * i, 1, u.z * i))
  } else {
    // Gable ends: the wall continues up to the ridge.
    const Lw = shape.halfLong
    const Ww = shape.halfShort
    for (const i of [1, -1]) {
      b.tri(at(Lw * i, Ww, eave), at(Lw * i, -Ww, eave), at(Lw * i, 0, ridgeY), plan.upper ?? plan.wall, shade, v(u.x * i, 0, u.z * i))
    }
  }
}

export interface Buildings {
  group: THREE.Group
  index: BuildingIndex
  count: number
}

/** Builds the buildings in `footprints` that don't stand on the road. */
export function buildBuildings(footprints: Footprint[], field: TerrainField, region: Region): Buildings {
  const chunks = new Map<string, { builder: Builder; x: number; y: number; z: number; n: number }>()
  const rings: XZ[][] = []
  for (const fp of footprints) {
    const shape = footprintShape(fp.ring)
    if (field.distanceToRoad(shape.centre.x, shape.centre.z, 20) < ROAD_HALF_WIDTH + ROAD_GAP_M) continue
    const plan = planBuilding(fp, shape, styleAt(region, field.heightAt(shape.centre.x, shape.centre.z)))
    // Pitched roofs sit on the footprint's box: build the walls on it too, so they meet.
    const walls = plan.roof === 'flat' ? fp.ring : boxRing(shape)
    // Never across the road: check the corners and the middle of each wall.
    const probes = walls.flatMap((p, i) => {
      const q = walls[(i + 1) % walls.length]
      return [p, { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }]
    })
    if (probes.some((p) => field.distanceToRoad(p.x, p.z, 20) < ROAD_HALF_WIDTH + ROAD_GAP_M)) continue
    const heights = walls.map((p) => field.heightAt(p.x, p.z))
    const ground = { min: Math.min(...heights), mean: heights.reduce((a, h) => a + h, 0) / heights.length }
    if (Math.max(...heights) - ground.min > MAX_SPREAD_M) continue
    const key = `${Math.floor(shape.centre.x / CHUNK_M)},${Math.floor(shape.centre.z / CHUNK_M)}`
    let chunk = chunks.get(key)
    if (!chunk) chunks.set(key, (chunk = { builder: new Builder(), x: 0, y: 0, z: 0, n: 0 }))
    addBuilding(chunk.builder, walls, shape, plan, ground, 0.92 + ((fp.seed % 1000) / 1000) * 0.14)
    chunk.x += shape.centre.x
    chunk.y += ground.min
    chunk.z += shape.centre.z
    chunk.n++
    rings.push(walls)
  }

  const group = new THREE.Group()
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })
  for (const chunk of chunks.values()) {
    const mesh = new THREE.Mesh(chunk.builder.geometry(), material)
    mesh.castShadow = mesh.receiveShadow = true
    mesh.userData.center = new THREE.Vector3(chunk.x / chunk.n, chunk.y / chunk.n, chunk.z / chunk.n)
    group.add(mesh)
  }
  return { group, index: new BuildingIndex(rings), count: rings.length }
}

export function disposeBuildings(group: THREE.Group) {
  const materials = new Set<THREE.Material>()
  for (const o of group.children) {
    if (!(o instanceof THREE.Mesh)) continue
    o.geometry.dispose()
    materials.add(o.material as THREE.Material)
  }
  for (const m of materials) m.dispose()
}
