import * as THREE from 'three'
import type { BuildingIndex } from './buildings'
import type { RoutePath } from './RoutePath'
import type { TerrainField } from './TerrainMesh'
import { endOf, roadSection, type Scenery } from './environment/Scenery'
import type { Barrier, Side } from './roadside'
import { ROAD_STEP_M } from './roadBends'

const V = THREE.Vector3
const UP = new V(0, 1, 0)
const RAIL = 3.35 // from the painted track edge, behind the sign posts
const CELL = 250
// Where the track meets the paddock road, the rail bends away from the asphalt and
// down into the ground over this length, rather than stopping square in mid-air.
const TERMINAL_M = 8
const TERMINAL_FLARE_M = 1.2

// Retain the parts of generated barriers in the paddock, even across a boundary.
export function outsideCircuit(barriers: Barrier[], scenery: Scenery, length: number) {
  let keep = barriers
  for (const section of scenery.roads) {
    if (section.kind !== 'circuit') continue
    const a = section.from, b = endOf(section, length)
    keep = keep.flatMap(bar => {
      if (bar.toM <= a || bar.fromM >= b) return [bar]
      const parts: Barrier[] = []
      if (bar.fromM < a) parts.push({ ...bar, toM: a })
      if (bar.toM > b) parts.push({ ...bar, fromM: b })
      return parts
    })
  }
  return keep
}

// Same central chord, normal, width and height as the asphalt cross section.
function row(path: RoutePath, field: TerrainField, m: number) {
  const pos = new V(), before = new V(), after = new V(), tan = new V()
  path.sample(m, pos, tan)
  path.sample(Math.max(0, m - ROAD_STEP_M), before, tan)
  path.sample(Math.min(path.length, m + ROAD_STEP_M), after, tan)
  const along = after.sub(before).setY(0).normalize()
  const right = new V(-along.z, 0, along.x)
  const half = field.landscape!.roadHalfWidth(m)
  const at = (side: Side, offset: number) => pos.clone().addScaledVector(right, side * (half + offset))
  return { m, pos, along, right, at }
}

type Row = ReturnType<typeof row>
type Part = { matrix: THREE.Matrix4; color: number }
type Batch = { solid: Part[]; mesh: Part[]; kerb: Part[] }
const steel = 0xa2acb0

// Local +X follows the chord (including grade), Y stays vertical and Z points right.
function span(parts: Part[], a: THREE.Vector3, b: THREE.Vector3, y: number, h: number, w: number, color: number) {
  const axis = b.clone().sub(a)
  const right = new V(-axis.z, 0, axis.x).setLength(w)
  const centre = a.clone().lerp(b, 0.5)
  centre.y += y
  const matrix = new THREE.Matrix4().makeBasis(axis, UP.clone().multiplyScalar(h), right).setPosition(centre)
  parts.push({ matrix, color })
}

// Integrate fine wires over a pixel and fade to their mean coverage. No alpha
// test, shadow pass, transparent depth writes or additional texture fetches.
function wireMaterial() {
  const mat = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide })
  mat.forceSinglePass = true
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 vGrid;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vGrid = uv * vec2(36.0, 18.0);`)
    shader.fragmentShader = 'varying vec2 vGrid;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 pitch = max(fwidth(vGrid), vec2(0.001));
      vec2 edge = abs(fract(vGrid + 0.5) - 0.5);
      vec2 line = clamp((0.028 - edge) / pitch + 0.5, 0.0, 1.0) * min(vec2(1.0), 0.056 / pitch);
      line = mix(line, vec2(0.056), smoothstep(0.16, 0.55, pitch));
      diffuseColor.a *= (line.x + line.y - line.x * line.y) *
        (1.0 - smoothstep(75.0, 190.0, length(vViewPosition)));`)
  }
  return mat
}

const clear = (field: TerrainField, v: THREE.Vector3) =>
  field.distanceToEdge(v.x, v.z, 12) >= 2.6 && field.landscape!.water(v.x, v.z) <= 0.35

function post(parts: Part[], p: THREE.Vector3, along: THREE.Vector3, height: number, foot: number) {
  span(parts, p.clone().addScaledVector(along, -0.062), p.clone().addScaledVector(along, 0.062),
    (height + foot) / 2, height - foot, 0.16, 0x60696c)
}

// The three bands leave the last post at their usual heights and meet below the
// ground TERMINAL_M further on, flared out by TERMINAL_FLARE_M, with one short post.
function terminal(parts: Part[], start: THREE.Vector3, ahead: THREE.Vector3, right: THREE.Vector3, side: Side, field: TerrainField) {
  const at = (t: number) => start.clone().addScaledVector(ahead, t * TERMINAL_M).addScaledVector(right, side * TERMINAL_FLARE_M * t * t)
  const steps = [0, 0.5, 1].map(at)
  if (!steps.every(v => clear(field, v))) return false
  for (let j = 0; j < 3; j++) {
    const lift = 0.15 + j * 0.288
    const band = steps.map((v, i) => {
      const p = v.clone().addScaledVector(right, -side * (j === 1 ? 0.14 : 0.12))
      p.y = THREE.MathUtils.lerp(start.y, field.surfaceAt(p.x, p.z) - lift - 0.1, i / 2)
      return p
    })
    span(parts, band[0], band[1], lift, 0.265, 0.115, j === 0 ? 0x747c80 : steel)
    span(parts, band[1], band[2], lift, 0.265, 0.115, j === 0 ? 0x747c80 : steel)
  }
  const mid = steps[1]
  const top = (start.y + field.surfaceAt(mid.x, mid.z)) / 2 - mid.y + 0.42
  post(parts, mid, ahead, top, Math.min(-0.4, field.surfaceAt(mid.x, mid.z) - mid.y - 0.15))
  return true
}

function marshal(parts: Part[], r: Row, side: Side, field: TerrainField, reserved: BuildingIndex) {
  const centre = r.at(side, RAIL + 2.4)
  const corners = [-1, 1].flatMap(i => [-1, 1].map(j =>
    centre.clone().addScaledVector(r.along, i * 1.6).addScaledVector(r.right, j * 1.3)))
  if ([centre, ...corners].some(p => field.distanceToEdge(p.x,p.z,14) < 3.8 ||
      reserved.blocked(p.x,p.z,0.2) || field.landscape!.water(p.x,p.z) > 0.2)) return
  const heights = corners.map(p => field.surfaceAt(p.x,p.z))
  const floor = Math.max(...heights), base = Math.min(...heights) - 0.25
  if (floor - base > 2) return
  reserved.add([corners[0], corners[1], corners[3], corners[2]])
  centre.y = floor
  const box = (x: number, length: number, bottom: number, top: number, width: number, color: number) =>
    span(parts, centre.clone().addScaledVector(r.along, x - length / 2),
      centre.clone().addScaledVector(r.along, x + length / 2), (bottom + top) / 2, top - bottom, width, color)
  box(0, 2.7, base - floor, 0.85, 2, 0xddd8c9)
  box(0, 2.75, 0.85, 1.1, 2.06, 0xe94e15)
  box(0, 2.58, 1.1, 2.23, 1.87, 0x304353)
  for (const x of [-1.26, 0, 1.26]) box(x, 0.09, 1.1, 2.23, 1.98, 0xedece4)
  box(0, 3.15, 2.23, 2.42, 2.5, 0xe65119)
  return true
}

export function buildCircuit(root: THREE.Group, path: RoutePath, field: TerrainField, reserved: BuildingIndex) {
  const scenery = field.landscape!.scenery!
  const counts = { kerbs: 0, panels: 0, marshals: 0, terminals: 0 }
  root.userData.circuit = counts
  const cells = new Map<number, Batch>()
  function cell(m: number) {
    const key = Math.floor(m / CELL)
    if (!cells.has(key)) cells.set(key, { solid: [], mesh: [], kerb: [] })
    return cells.get(key)!
  }
  for (const post of scenery.marshalPosts ?? []) {
    if (roadSection(scenery, post.m)?.kind === 'circuit') {
      if (marshal(cell(post.m).solid, row(path, field, post.m), post.side, field, reserved)) counts.marshals++
    }
  }
  for (const section of scenery.roads) {
    if (section.kind !== 'circuit') continue
    const end = endOf(section, path.length)
    let a = row(path, field, section.from)
    const previousFence = new Set<Side>()
    const first = new Map<Side, Row>()
    const last = new Map<Side, { q: THREE.Vector3; b: Row; height: number; foot: number }>()
    while (a.m < end) {
      const b = row(path, field, Math.min(end, a.m + 2 * ROAD_STEP_M))
      const batch = cell(a.m)
      // Reserve the entire run-off for subsequent footprint, garden and forest loads.
      reserved.add([a.at(-1, RAIL + 0.4), b.at(-1, RAIL + 0.4), b.at(1, RAIL + 0.4), a.at(1, RAIL + 0.4)])
      const turn = b.along.dot(a.right)
      for (const side of [-1, 1] as const) {
        const p = a.at(side, RAIL), q = b.at(side, RAIL)
        const mid = p.clone().lerp(q, 0.5)
        if (![p, mid, q].every(v => clear(field, v))) continue
        const fence = side * turn < 0.017 || section.from === 0
        const height = fence || previousFence.has(side) ? 3.25 : 0.92
        if (fence) previousFence.add(side)
        else previousFence.delete(side)
        const foot = Math.min(-0.4, field.surfaceAt(p.x,p.z) - p.y - 0.15)
        post(batch.solid, p, a.along, height, foot)
        if (a.m === section.from) first.set(side, a)
        if (b.m === end) last.set(side, { q, b, height, foot: Math.min(-0.4, field.surfaceAt(q.x,q.z) - q.y - 0.15) })
        for (let j = 0; j < 3; j++) {
          const offset = -side * (j === 1 ? 0.14 : 0.12)
          span(batch.solid, p.clone().addScaledVector(a.right, offset), q.clone().addScaledVector(b.right, offset),
            0.15 + j * 0.288, 0.265, 0.115, j === 0 ? 0x747c80 : steel)
        }
        if (fence) span(batch.mesh, p, q, 2.03, 2.4, 1, 0x41494b)
        // Inner apex only. Check both ends and midpoint against *all* road
        // legs. Even the narrowest lane leaves >1 m beyond the rider centre.
        if (turn * side > 0.024 && turn * side < 0.23) {
          const middle = row(path, field, (a.m + b.m) / 2)
          for (const [left, right] of [[a, middle], [middle, b]]) {
            const u = left.at(side, 0.405), v = right.at(side, 0.405)
            if ([u, v, u.clone().lerp(v, 0.5)].some(k => field.distanceToEdge(k.x,k.z,12) < 0.31)) continue
            counts.kerbs++
            span(batch.kerb, u, v, -0.02, 0.21, 0.71, left === a ? 0xcb3028 : 0xeae8dc)
          }
        }
      }
      a = b
    }
    // Close the runs that stop at the paddock road; the lap join and the route ends continue.
    const paddock = (m: number) => m > 0 && m < path.length && roadSection(scenery, m)?.kind !== 'circuit'
    if (paddock(end + 1)) for (const [side, { q, b, height, foot }] of last) {
      post(cell(end).solid, q, b.along, height, foot)
      if (terminal(cell(end).solid, q, b.along, b.right, side, field)) counts.terminals++
    }
    if (paddock(section.from - 1)) for (const [side, a] of first) {
      const p = a.at(side, RAIL)
      if (terminal(cell(section.from).solid, p, a.along.clone().negate(), a.right, side, field)) counts.terminals++
    }
  }

  const solid = new THREE.MeshLambertMaterial()
  const wire = wireMaterial()
  const box = new THREE.BoxGeometry()
  const panel = new THREE.PlaneGeometry()
  for (const [i, batch] of cells) {
    counts.panels += batch.mesh.length
    const group = new THREE.Group()
    group.userData.center = row(path, field, Math.min(path.length,(i + 0.5) * CELL)).pos
    group.userData.radius = 540
    for (const key of ['solid','mesh','kerb'] as const) {
      const parts = batch[key]
      if (!parts.length) continue
      const net = key === 'mesh'
      const mesh = new THREE.InstancedMesh(net ? panel : box, net ? wire : solid, parts.length)
      mesh.name = 'circuit-' + key
      parts.forEach(({ matrix, color }, j) => {
        mesh.setMatrixAt(j,matrix)
        mesh.setColorAt(j,new THREE.Color(color))
      })
      mesh.receiveShadow = !net
      mesh.castShadow = key === 'solid'
      mesh.computeBoundingSphere()
      group.add(mesh)
    }
    root.add(group)
  }
}
