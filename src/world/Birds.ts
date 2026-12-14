import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { rng } from './noise'

// Birds around the rider, by day: small flocks that cross the road ahead or take off from the
// verge as the rider comes by, and now and then a bird of prey circling high above. One
// instanced mesh for all of them; the wings flap on the GPU by a per-bird angle set here.

const MAX_BIRDS = 48
const MAX_FLOCKS = 3 // small flocks at a time, besides the bird of prey
const DESPAWN_M = 450 // gone once this far from the rider (well past where they're visible)
const MIN_CLEARANCE_M = 3 // a flock never sinks closer than this to the ground
const ALT_TAU_S = 2 // a flock eases to its height above the ground over this time
const SMALL_SCALE = 1.5 // a little larger than life, so a flock reads at a hundred metres
const RAPTOR_SCALE = 3.4
const SMALL_COLOR = 0x2b2b30
const RAPTOR_COLOR = 0x5a4633
const DIHEDRAL = 0.14 // rad: the wings held a little up when gliding

type FlockKind = 'cross' | 'flush' | 'raptor'

interface Bird {
  offset: THREE.Vector3 // place in the flock (flock frame: +z = forward)
  phase: number
  flapHz: number
  glide: number // share of the time spent gliding (0..1)
}

interface Flock {
  kind: FlockKind
  pos: THREE.Vector3
  vel: THREE.Vector3
  alt: number // target height above the ground
  age: number
  life: number
  yaw: number
  yawRate: number
  birds: Bird[]
  circle?: { cx: number; cz: number; r: number; angle: number; rate: number } // the bird of prey, until it leaves
}

/**
 * Wing angle (rad, + = up) at time `t`: bursts of flapping between glides, as small birds and
 * birds of prey fly. Continuous: the flapping fades in and out at the ends of each burst.
 */
export function wingAngle(t: number, phase: number, flapHz: number, glide: number): number {
  const cycle = (((t * 0.35 + phase) % 1) + 1) % 1
  const flapping = 1 - glide
  // 1 inside the flapping part of the cycle, easing to 0 over its first and last 8 %.
  const edge = Math.min(cycle, flapping - cycle) / 0.08
  const on = cycle < flapping ? Math.min(1, Math.max(0, edge)) : 0
  return DIHEDRAL + on * 0.75 * Math.sin(2 * Math.PI * flapHz * t + phase * 7)
}

/** A bird with its wings along x and its head to +z, about 0.8 m across. */
function birdGeometry(): THREE.BufferGeometry {
  const body = new THREE.OctahedronGeometry(1, 0).scale(0.06, 0.05, 0.2).toNonIndexed()
  body.deleteAttribute('uv')
  body.deleteAttribute('normal')
  const v: number[] = [0, 0, -0.15, -0.07, 0, -0.32, 0.07, 0, -0.32] // tail
  for (const s of [1, -1]) {
    const p = (x: number, z: number) => [s * x, 0, z]
    const rootF = p(0.03, 0.07)
    const rootB = p(0.03, -0.07)
    const midF = p(0.22, 0.05)
    const midB = p(0.22, -0.09)
    const tip = p(0.4, -0.12)
    v.push(...rootF, ...rootB, ...midB, ...rootF, ...midB, ...midF, ...midF, ...midB, ...tip)
  }
  const wings = new THREE.BufferGeometry()
  wings.setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
  const geo = mergeGeometries([body, wings])!
  geo.computeVertexNormals()
  return geo
}

/** Lifts each wing about the body's long axis by the bird's `aWing` angle. */
const FLAP_GLSL = /* glsl */ `
#include <begin_vertex>
{
  float a = sign( transformed.x ) * clamp( ( abs( transformed.x ) - 0.03 ) / 0.05, 0.0, 1.0 ) * aWing;
  float c = cos( a );
  float s = sin( a );
  transformed.xy = vec2( transformed.x * c - transformed.y * s, transformed.x * s + transformed.y * c );
}
`

export class Birds {
  readonly group = new THREE.Group()
  private mesh: THREE.InstancedMesh
  private wing: THREE.InstancedBufferAttribute
  private flocks: Flock[] = []
  private time = 0
  private nextFlockS = 3 // the first flock soon after the start
  private nextRaptorS = 20
  private daylight = true
  private rand: () => number
  private m = new THREE.Matrix4()
  private q = new THREE.Quaternion()
  private e = new THREE.Euler(0, 0, 0, 'YXZ')
  private v = new THREE.Vector3()
  private s = new THREE.Vector3()
  private smallColor = new THREE.Color(SMALL_COLOR)
  private raptorColor = new THREE.Color(RAPTOR_COLOR)

  constructor(seed = 1) {
    this.rand = rng(seed)
    const geometry = birdGeometry()
    this.wing = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BIRDS), 1)
    geometry.setAttribute('aWing', this.wing)
    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, flatShading: true })
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = 'attribute float aWing;\n' + shader.vertexShader.replace('#include <begin_vertex>', FLAP_GLSL)
    }
    this.mesh = new THREE.InstancedMesh(geometry, material, MAX_BIRDS)
    this.mesh.setColorAt(0, this.smallColor)
    this.mesh.count = 0
    this.mesh.frustumCulled = false // a few dozen triangles, spread over hundreds of metres
    this.group.add(this.mesh)
  }

  /** No birds left: for a new route. */
  reset() {
    this.flocks = []
    this.nextFlockS = 3
    this.nextRaptorS = 20
    this.draw()
  }

  /** Birds only fly by day: `sunUp` false clears the sky. */
  setDaylight(sunUp: boolean) {
    this.daylight = sunUp
    if (!sunUp) this.flocks = []
  }

  get birdCount(): number {
    return this.flocks.reduce((n, f) => n + f.birds.length, 0)
  }

  /** Flock positions (for tests). */
  get flockPositions(): THREE.Vector3[] {
    return this.flocks.map((f) => f.pos.clone())
  }

  /**
   * `rider`: the rider's position and `heading` their horizontal direction (world-group
   * coordinates, like the trees); `groundAt(x, z)`: the terrain height there.
   */
  update(dt: number, rider: THREE.Vector3, heading: THREE.Vector3, speedMs: number, groundAt: (x: number, z: number) => number) {
    this.time += dt
    if (this.daylight) this.spawn(dt, rider, heading, speedMs, groundAt)
    for (const f of this.flocks) this.fly(f, dt, groundAt)
    this.flocks = this.flocks.filter((f) => Math.hypot(f.pos.x - rider.x, f.pos.z - rider.z) < DESPAWN_M && f.age < f.life)
    this.draw()
  }

  private spawn(dt: number, rider: THREE.Vector3, heading: THREE.Vector3, speedMs: number, groundAt: (x: number, z: number) => number) {
    const r = this.rand
    // Right of the direction of travel is (-hz, hx).
    const rx = -heading.z
    const rz = heading.x
    this.nextFlockS -= dt
    if (this.nextFlockS <= 0) {
      this.nextFlockS = 8 + r() * 14
      const small = this.flocks.filter((f) => f.kind !== 'raptor').length
      if (small < MAX_FLOCKS) {
        const side = r() < 0.5 ? -1 : 1
        // Taking off from the verge only makes sense when the rider comes by.
        const flush = speedMs > 2 && r() < 0.35
        const ahead = flush ? 45 + r() * 30 : 60 + r() * 110
        const lateral = flush ? 8 + r() * 18 : 70 + r() * 40
        const x = rider.x + heading.x * ahead + rx * side * lateral
        const z = rider.z + heading.z * ahead + rz * side * lateral
        // Crossing flocks fly over the road to the other side; flushed ones fly off away from it.
        const dir = flush ? side : -side
        const turn = (r() - 0.5) * 1.2
        const c = Math.cos(turn)
        const s = Math.sin(turn)
        const dx = rx * dir * c - heading.x * s
        const dz = rz * dir * c - heading.z * s
        const speed = flush ? 7 + r() * 3 : 9 + r() * 4
        const n = 4 + Math.floor(r() * 9)
        const spread = 2.5 + n * 0.35
        const ground = groundAt(x, z)
        this.flocks.push({
          kind: flush ? 'flush' : 'cross',
          pos: new THREE.Vector3(x, ground + (flush ? 0.6 : 8 + r() * 14), z),
          vel: new THREE.Vector3(dx * speed, 0, dz * speed),
          alt: flush ? 12 + r() * 10 : 8 + r() * 14,
          age: 0,
          life: 90,
          yaw: Math.atan2(dx, dz),
          yawRate: 0,
          birds: Array.from({ length: n }, () => ({
            offset: new THREE.Vector3((r() - 0.5) * 2 * spread, (r() - 0.5) * 3, (r() - 0.5) * 2 * spread),
            phase: r(),
            flapHz: 6 + r() * 2.5,
            glide: 0.25 + r() * 0.2,
          })),
        })
      }
    }
    this.nextRaptorS -= dt
    if (this.nextRaptorS <= 0) {
      this.nextRaptorS = 25 + r() * 35
      if (!this.flocks.some((f) => f.kind === 'raptor') && r() < 0.6) {
        const side = r() < 0.5 ? -1 : 1
        const ahead = 90 + r() * 100
        const lateral = 15 + r() * 45
        const cx = rider.x + heading.x * ahead + rx * side * lateral
        const cz = rider.z + heading.z * ahead + rz * side * lateral
        const radius = 25 + r() * 20
        const rate = ((r() < 0.5 ? -1 : 1) * (8 + r() * 2)) / radius // ~9 m/s round the circle
        const angle = r() * Math.PI * 2
        const pos = new THREE.Vector3(cx + Math.cos(angle) * radius, 0, cz + Math.sin(angle) * radius)
        const alt = 30 + r() * 25
        pos.y = groundAt(pos.x, pos.z) + alt
        this.flocks.push({
          kind: 'raptor', pos, vel: new THREE.Vector3(), alt, age: 0, life: 70 + r() * 60,
          yaw: Math.atan2(-Math.sin(angle) * rate, Math.cos(angle) * rate), yawRate: 0,
          birds: [{ offset: new THREE.Vector3(), phase: r(), flapHz: 2.6, glide: 0.88 }],
          circle: { cx, cz, r: radius, angle, rate },
        })
      }
    }
  }

  private fly(f: Flock, dt: number, groundAt: (x: number, z: number) => number) {
    f.age += dt
    const c = f.circle
    if (c && f.age > f.life - 25) {
      // Done circling: glide off along the circle's tangent until out of sight.
      f.vel.set(-Math.sin(c.angle) * c.r * c.rate, 0, Math.cos(c.angle) * c.r * c.rate)
      f.life = Infinity
      f.circle = undefined
    }
    if (f.circle) {
      const k = f.circle
      k.angle += k.rate * dt
      f.pos.x = k.cx + Math.cos(k.angle) * k.r
      f.pos.z = k.cz + Math.sin(k.angle) * k.r
      f.vel.set(-Math.sin(k.angle) * k.r * k.rate, 0, Math.cos(k.angle) * k.r * k.rate)
    } else {
      f.pos.x += f.vel.x * dt
      f.pos.z += f.vel.z * dt
    }
    const ground = groundAt(f.pos.x, f.pos.z)
    const y = f.pos.y + (ground + f.alt - f.pos.y) * (1 - Math.exp(-dt / ALT_TAU_S))
    f.vel.y = dt > 0 ? (y - f.pos.y) / dt : 0
    f.pos.y = Math.max(y, ground + MIN_CLEARANCE_M * Math.min(1, f.age)) // a flushed flock starts in the grass
    let yaw = Math.atan2(f.vel.x, f.vel.z)
    while (yaw - f.yaw > Math.PI) yaw -= 2 * Math.PI
    while (yaw - f.yaw < -Math.PI) yaw += 2 * Math.PI
    f.yawRate = dt > 0 ? (yaw - f.yaw) / dt : 0
    f.yaw = yaw
  }

  private draw() {
    let i = 0
    for (const f of this.flocks) {
      const horiz = Math.hypot(f.vel.x, f.vel.z) || 1
      const pitch = -Math.atan2(f.vel.y, horiz)
      // Banks into a turn: turning to its left (yaw growing), the left wing (+x) dips.
      const bank = Math.max(-0.7, Math.min(0.7, -f.yawRate * 0.9))
      const raptor = f.kind === 'raptor'
      const scale = raptor ? RAPTOR_SCALE : SMALL_SCALE
      const cy = Math.cos(f.yaw)
      const sy = Math.sin(f.yaw)
      for (const b of f.birds) {
        if (i >= MAX_BIRDS) break
        // Each bird drifts a little around its place in the flock.
        const wob = this.time * 0.8 + b.phase * 6
        const ox = b.offset.x + Math.sin(wob) * 0.8
        const oy = b.offset.y + Math.sin(wob * 1.3) * 0.5
        const oz = b.offset.z + Math.cos(wob * 0.7) * 0.8
        this.v.set(f.pos.x + ox * cy + oz * sy, f.pos.y + oy, f.pos.z - ox * sy + oz * cy)
        this.e.set(pitch, f.yaw, bank)
        this.q.setFromEuler(this.e)
        this.s.setScalar(scale)
        this.mesh.setMatrixAt(i, this.m.compose(this.v, this.q, this.s))
        this.mesh.setColorAt(i, raptor ? this.raptorColor : this.smallColor)
        this.wing.setX(i, wingAngle(this.time, b.phase, b.flapHz, b.glide))
        i++
      }
    }
    this.mesh.count = i
    this.mesh.instanceMatrix.needsUpdate = true
    this.mesh.instanceColor!.needsUpdate = true
    this.wing.needsUpdate = true
  }

  dispose() {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.mesh.dispose()
  }
}
