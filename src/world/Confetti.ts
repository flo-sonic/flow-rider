import * as THREE from 'three'

// A burst of confetti around the rider (who stays at the origin), for crossing the finish line.
const COUNT = 900
const GRAVITY = 9.81
// Air drag per second, a little different for every piece: paper flutters down at about
// GRAVITY / drag ≈ 2.5–4 m/s, and a cannon's spray opens out instead of moving as one clump.
const DRAG_MIN = 2.4
const DRAG_MAX = 4
// Share of the rider's speed the confetti falls behind by. All of it would leave a fast rider
// clear of the shower within a second; this keeps them riding through it for a few.
const DRIFT = 0.3
const FADE_S = 0.7
const COLOURS = [0xff6a2e, 0xffc83d, 0xf4f4f0, 0x3d7cff, 0x35c27a, 0xff4f9a]

/** Confetti cannons either side of the road ahead of the rider, and a shower from above. */
export class Confetti {
  readonly group = new THREE.Group()
  private mesh: THREE.InstancedMesh
  private pos = new Float32Array(COUNT * 3)
  private vel = new Float32Array(COUNT * 3)
  private rot = new Float32Array(COUNT * 3)
  private spin = new Float32Array(COUNT * 3)
  private drag = new Float32Array(COUNT)
  private age = new Float32Array(COUNT)
  private life = new Float32Array(COUNT) // 0: not flying
  private alive = 0
  private m = new THREE.Matrix4()
  private q = new THREE.Quaternion()
  private e = new THREE.Euler()
  private p = new THREE.Vector3()
  private s = new THREE.Vector3()

  constructor() {
    const geo = new THREE.PlaneGeometry(0.06, 0.1)
    const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, emissive: 0x222222 })
    this.mesh = new THREE.InstancedMesh(geo, mat, COUNT)
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    const c = new THREE.Color()
    for (let i = 0; i < COUNT; i++) {
      this.mesh.setColorAt(i, c.setHex(COLOURS[i % COLOURS.length]))
      this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0))
    }
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    this.group.add(this.mesh)
  }

  /** Draw the collapsed instances once so the finish can reuse their buffers and program. */
  warm(draw: () => void) {
    const visible = this.mesh.visible
    this.mesh.visible = true
    try { draw() } finally { this.mesh.visible = visible }
  }

  /** Fires it all. `forward`: the road's direction at the rider (horizontal, unit length). */
  burst(forward: THREE.Vector3) {
    const fx = forward.x
    const fz = forward.z
    const rx = -fz // right of the direction of travel
    const rz = fx
    const r = Math.random
    for (let i = 0; i < COUNT; i++) {
      const j = i * 3
      let along: number, across: number, up: number, va: number, vc: number, vu: number
      if (i % 3 < 2) {
        // A cannon on either side, a few metres ahead, firing up and in over the road.
        const side = i % 3 === 0 ? -1 : 1
        along = 5 + r() * 2
        across = side * (4.6 + r() * 0.4)
        up = 0.6
        va = -2 + r() * 7
        vc = -side * (2 + r() * 8)
        vu = 10 + r() * 14
      } else {
        // Drifting down from above, ahead of the rider and around them.
        along = -3 + r() * 16
        across = (r() * 2 - 1) * 6
        up = 5 + r() * 5
        va = (r() * 2 - 1) * 0.5
        vc = (r() * 2 - 1) * 0.5
        vu = 0
      }
      this.pos[j] = fx * along + rx * across
      this.pos[j + 1] = up
      this.pos[j + 2] = fz * along + rz * across
      this.vel[j] = fx * va + rx * vc
      this.vel[j + 1] = vu
      this.vel[j + 2] = fz * va + rz * vc
      for (let k = 0; k < 3; k++) {
        this.rot[j + k] = r() * Math.PI * 2
        this.spin[j + k] = (r() * 2 - 1) * 9
      }
      this.drag[i] = DRAG_MIN + r() * (DRAG_MAX - DRAG_MIN)
      this.age[i] = 0
      this.life[i] = 4 + r() * 2.5
    }
    this.alive = COUNT
    this.mesh.visible = true
  }

  /** `riderVelocity`: the rider's motion (three.js coords). */
  update(dtS: number, riderVelocity: THREE.Vector3) {
    if (!this.alive || dtS <= 0) return
    let alive = 0
    for (let i = 0; i < COUNT; i++) {
      if (!this.life[i]) continue
      this.age[i] += dtS
      const left = this.life[i] - this.age[i]
      if (left <= 0) {
        this.life[i] = 0
        this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0))
        continue
      }
      alive++
      const j = i * 3
      const damp = Math.exp(-this.drag[i] * dtS)
      const t = this.age[i] * 6 + i // flutter: each piece sways on its own phase
      this.vel[j] = this.vel[j] * damp + Math.sin(t) * 2.2 * dtS
      this.vel[j + 1] = (this.vel[j + 1] - GRAVITY * dtS) * damp
      this.vel[j + 2] = this.vel[j + 2] * damp + Math.cos(t * 0.8) * 2.2 * dtS
      this.pos[j] += (this.vel[j] - riderVelocity.x * DRIFT) * dtS
      this.pos[j + 1] += this.vel[j + 1] * dtS
      this.pos[j + 2] += (this.vel[j + 2] - riderVelocity.z * DRIFT) * dtS
      for (let k = 0; k < 3; k++) this.rot[j + k] += this.spin[j + k] * dtS
      const scale = Math.min(1, left / FADE_S)
      this.p.set(this.pos[j], this.pos[j + 1], this.pos[j + 2])
      this.q.setFromEuler(this.e.set(this.rot[j], this.rot[j + 1], this.rot[j + 2]))
      this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s.setScalar(scale)))
    }
    this.alive = alive
    this.mesh.visible = alive > 0
    this.mesh.instanceMatrix.needsUpdate = true
  }

  dispose() {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.mesh.dispose()
  }
}
