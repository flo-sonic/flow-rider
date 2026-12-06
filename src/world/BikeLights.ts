import * as THREE from 'three'

// Front and rear bike lights for riding in the dark. The front lamp is a spotlight that lights
// the road and verges ahead; the rear lamp a short red cone on the road behind (a cone, not a
// point light: that would paint the rider's own legs red). Both
// lamps get a soft glow so they read from the chase camera. The lights always stay in the
// scene and are dimmed to 0 by day: adding or removing lights would recompile every shader.
// Bike-local frame (as in RiderAvatar): +z forward, +y up, metres.

const FRONT_POS = new THREE.Vector3(0, 0.925, 0.62) // under the out-front mount
const REAR_POS = new THREE.Vector3(0, 0.86, -0.19) // on the back of the seatpost
const FRONT_AIM = new THREE.Vector3(0, 0, 45) // beam centre on the road 45 m ahead
const FRONT_CD = 2000 // candela at full power
const FRONT_RANGE_M = 90
const FRONT_ANGLE = 0.24 // rad, half-angle of the beam
const FRONT_PENUMBRA = 0.85 // soft edge: the road just ahead of the wheel is not a white blob
const REAR_AIM = new THREE.Vector3(0, 0, -0.6) // a faint red pool under the back wheel: further back, it sits right behind the HUD profile
const REAR_CD = 2
const REAR_RANGE_M = 12
const REAR_ANGLE = 0.35

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** 0 by day .. 1 at night: the lights come on around sunset and are full on by civil dusk. */
export function bikeLightLevel(sunElevationDeg: number): number {
  return smoothstep(2, -5, sunElevationDeg)
}

/** Radial glow, white in the middle fading out (built in code: no canvas needed). */
function glowTexture(): THREE.DataTexture {
  const n = 64
  const data = new Uint8Array(n * n * 4)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const r = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2)
      const a = Math.max(0, 1 - r) ** 2.2
      data.set([255, 255, 255, Math.round(a * 255)], (y * n + x) * 4)
    }
  const tex = new THREE.DataTexture(data, n, n)
  tex.needsUpdate = true
  return tex
}

export class BikeLights {
  /** Mounted on the bike (it leans with it). */
  readonly group = new THREE.Group()
  private front = new THREE.SpotLight(0xfff3df, 0, FRONT_RANGE_M, FRONT_ANGLE, FRONT_PENUMBRA, 2)
  private rear = new THREE.SpotLight(0xff2414, 0, REAR_RANGE_M, REAR_ANGLE, 0.8, 2)
  private lenses: THREE.MeshStandardMaterial[] = []
  private glows: THREE.SpriteMaterial[] = []
  private texture = glowTexture()
  level = 0

  constructor() {
    const housing = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.5, metalness: 0.4 })
    const lamp = (pos: THREE.Vector3, facing: number, color: number, glowSize: number) => {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.03, 0.06), housing)
      body.position.copy(pos)
      const lensMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: color, emissiveIntensity: 0 })
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.024, 0.004), lensMat)
      lens.position.copy(pos).add(new THREE.Vector3(0, 0, 0.031 * facing))
      const glowMat = new THREE.SpriteMaterial({
        map: this.texture, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0,
      })
      const glow = new THREE.Sprite(glowMat)
      glow.position.copy(lens.position).add(new THREE.Vector3(0, 0, 0.02 * facing))
      glow.scale.setScalar(glowSize)
      glow.renderOrder = 2
      this.lenses.push(lensMat)
      this.glows.push(glowMat)
      this.group.add(body, lens, glow)
    }
    lamp(FRONT_POS, 1, 0xfff3df, 0.4)
    lamp(REAR_POS, -1, 0xff2414, 0.12) // small: it faces the chase camera head-on

    this.front.position.copy(FRONT_POS)
    this.front.target.position.copy(FRONT_AIM)
    this.rear.position.copy(REAR_POS).add(new THREE.Vector3(0, 0, -0.05))
    this.rear.target.position.copy(REAR_AIM)
    this.group.add(this.front, this.front.target, this.rear, this.rear.target)
    this.group.traverse((o) => (o.castShadow = false))
    this.setLevel(0)
  }

  /** 0 off .. 1 full power. */
  setLevel(level: number) {
    this.level = level
    this.front.intensity = FRONT_CD * level
    this.rear.intensity = REAR_CD * level
    for (const m of this.lenses) m.emissiveIntensity = 4 * level
    this.glows.forEach((m, i) => (m.opacity = (i === 0 ? 0.9 : 0.4) * level))
  }

  dispose() {
    this.texture.dispose()
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
        if (o instanceof THREE.Mesh) o.geometry.dispose()
        ;(o.material as THREE.Material).dispose()
      }
    })
  }
}
