import * as THREE from 'three'
import type { Precipitation as Kind } from '../weather/weather'

// Particles live in a box around the rider (who stays at the origin) and wrap around it.
const HALF_W = 30 // m, sideways and along the road
const TOP = 25
const BOTTOM = -3
const MAX_DROPS = 6000
const RAIN_FALL_MS = 8
const SNOW_FALL_MS = 1.1
const STREAK_S = 0.05 // a raindrop is drawn as the path it covers in this time

/** Rain streaks or snowflakes around the rider; nothing when it's dry. */
export class Precipitation {
  readonly group = new THREE.Group()
  private kind: Kind = 'none'
  private count = 0
  private pos = new Float32Array(MAX_DROPS * 3) // drop positions
  private phase = new Float32Array(MAX_DROPS) // snow sway
  private rain: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>
  private snow: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
  private time = 0

  constructor() {
    for (let i = 0; i < MAX_DROPS; i++) {
      this.pos[i * 3] = (Math.random() * 2 - 1) * HALF_W
      this.pos[i * 3 + 1] = BOTTOM + Math.random() * (TOP - BOTTOM)
      this.pos[i * 3 + 2] = (Math.random() * 2 - 1) * HALF_W
      this.phase[i] = Math.random() * Math.PI * 2
    }
    const rainGeo = new THREE.BufferGeometry()
    rainGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_DROPS * 6), 3))
    this.rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xb8c4d2, transparent: true, opacity: 0.35, depthWrite: false }))
    const snowGeo = new THREE.BufferGeometry()
    snowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_DROPS * 3), 3))
    this.snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.07, transparent: true, opacity: 0.9, depthWrite: false }))
    for (const o of [this.rain, this.snow]) {
      o.frustumCulled = false
      o.visible = false
      this.group.add(o)
    }
  }

  /** Submit the weather shaders and buffers with the normal framebuffer and fog. */
  warm(draw: () => void) {
    const hidden = [this.rain, this.snow].filter(particles => !particles.visible)
    for (const particles of hidden) {
      particles.visible = true
      particles.material.colorWrite = false
      particles.geometry.setDrawRange(0, particles === this.rain ? 2 : 1)
    }
    try {
      draw()
    } finally {
      for (const particles of hidden) {
        particles.visible = false
        particles.material.colorWrite = true
        particles.geometry.setDrawRange(0, this.count * (particles === this.rain ? 2 : 1))
      }
    }
  }

  /** `mmH`: precipitation rate; more drops when it's heavier. */
  set(kind: Kind, mmH: number) {
    this.kind = kind
    const heavy = Math.min(1, mmH / 5)
    this.count = kind === 'none' ? 0 : Math.round(MAX_DROPS * (0.3 + 0.7 * heavy))
    this.rain.visible = kind === 'rain'
    this.snow.visible = kind === 'snow'
    this.rain.geometry.setDrawRange(0, this.count * 2)
    this.snow.geometry.setDrawRange(0, this.count)
  }

  /** `riderVelocity`: the rider's motion (three.js coords); the air moves past at minus that. */
  update(dtS: number, riderVelocity: THREE.Vector3) {
    if (!this.count) return
    this.time += dtS
    const fall = this.kind === 'rain' ? RAIN_FALL_MS : SNOW_FALL_MS
    const vx = -riderVelocity.x
    const vz = -riderVelocity.z
    const wrap = (v: number, lo: number, hi: number) => (v < lo ? v + (hi - lo) : v > hi ? v - (hi - lo) : v)
    const p = this.pos
    if (this.kind === 'rain') {
      const out = this.rain.geometry.getAttribute('position') as THREE.BufferAttribute
      const arr = out.array as Float32Array
      for (let i = 0; i < this.count; i++) {
        const j = i * 3
        p[j] = wrap(p[j] + vx * dtS, -HALF_W, HALF_W)
        p[j + 1] = wrap(p[j + 1] - fall * dtS, BOTTOM, TOP)
        p[j + 2] = wrap(p[j + 2] + vz * dtS, -HALF_W, HALF_W)
        arr[i * 6] = p[j]; arr[i * 6 + 1] = p[j + 1]; arr[i * 6 + 2] = p[j + 2]
        arr[i * 6 + 3] = p[j] - vx * STREAK_S
        arr[i * 6 + 4] = p[j + 1] + fall * STREAK_S
        arr[i * 6 + 5] = p[j + 2] - vz * STREAK_S
      }
      out.needsUpdate = true
    } else {
      const out = this.snow.geometry.getAttribute('position') as THREE.BufferAttribute
      const arr = out.array as Float32Array
      for (let i = 0; i < this.count; i++) {
        const j = i * 3
        const sway = Math.sin(this.time * 1.3 + this.phase[i]) * 0.4
        p[j] = wrap(p[j] + (vx + sway) * dtS, -HALF_W, HALF_W)
        p[j + 1] = wrap(p[j + 1] - fall * dtS, BOTTOM, TOP)
        p[j + 2] = wrap(p[j + 2] + (vz + sway * 0.5) * dtS, -HALF_W, HALF_W)
        arr[j] = p[j]; arr[j + 1] = p[j + 1]; arr[j + 2] = p[j + 2]
      }
      out.needsUpdate = true
    }
  }

  dispose() {
    for (const o of [this.rain, this.snow]) {
      o.geometry.dispose()
      ;(o.material as THREE.Material).dispose()
    }
  }
}
