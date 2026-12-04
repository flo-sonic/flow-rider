import * as THREE from 'three'

// Rider on a road bike, built from shaped primitives (lathe profiles for limbs and torso).
// Local frame: +z forward, +y up, +x to the rider's left. Metres, sized for a ~1.80 m rider.

const WHEEL_R = 0.34
const CRANK_R = 0.17
const BB = new THREE.Vector3(0, 0.3, 0)
const HIP = new THREE.Vector3(0, 1.0, -0.19)
const SHOULDER = new THREE.Vector3(0, 1.36, 0.21)
const HEAD = new THREE.Vector3(0, 1.48, 0.32)
const THIGH = 0.45
const SHIN = 0.45
const UPPER_ARM = 0.29
const FOREARM = 0.27
const ANKLE_OFFSET = new THREE.Vector3(0, 0.075, -0.055) // ankle relative to the pedal axle

const Y = new THREE.Vector3(0, 1, 0)
const tmp = new THREE.Vector3()

/** Stretches a unit-height mesh (built along +y) between a and b; sx/sz scale its cross-section. */
function placeTube(mesh: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, sx = 1, sz = 1) {
  const len = a.distanceTo(b)
  mesh.position.copy(a)
  mesh.quaternion.setFromUnitVectors(Y, tmp.copy(b).sub(a).normalize())
  mesh.scale.set(sx, len, sz)
}

/** Body segment of unit length: profile is [radius (m), position along the segment 0..1]. */
function lathe(profile: [number, number][], segments = 16): THREE.BufferGeometry {
  return new THREE.LatheGeometry(profile.map(([r, t]) => new THREE.Vector2(r, t)), segments)
}

function tube(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 10).translate(0, 0.5, 0), mat)
  placeTube(mesh, a, b)
  return mesh
}

/** Two-bone IK: the middle joint for a chain root→end, bending towards `pole`. */
function solveJoint(root: THREE.Vector3, end: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3): THREE.Vector3 {
  const d = Math.min(root.distanceTo(end), l1 + l2 - 1e-3)
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
  const h = Math.sqrt(Math.max(0, l1 * l1 - along * along))
  const dir = end.clone().sub(root).normalize()
  const perp = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize()
  return root.clone().addScaledVector(dir, along).addScaledVector(perp, h)
}

interface Leg {
  side: number
  thigh: THREE.Mesh
  knee: THREE.Mesh
  calf: THREE.Mesh
  shoe: THREE.Mesh
  pedal: THREE.Mesh
}

export class RiderAvatar {
  readonly group = new THREE.Group()
  private wheels: THREE.Object3D[] = []
  private crank = new THREE.Group()
  private legs: Leg[] = []
  private crankAngle = 0
  private wheelAngle = 0

  constructor() {
    const mat = {
      frame: new THREE.MeshStandardMaterial({ color: 0x1d2430, roughness: 0.35, metalness: 0.5 }),
      accent: new THREE.MeshStandardMaterial({ color: 0xd8dde4, roughness: 0.3, metalness: 0.7 }),
      tyre: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.95 }),
      rim: new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.4, metalness: 0.6 }),
      spoke: new THREE.LineBasicMaterial({ color: 0x9aa0a8 }),
      jersey: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }),
      sleeve: new THREE.MeshStandardMaterial({ color: 0xf2642a, roughness: 0.75 }),
      shorts: new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.85 }),
      skin: new THREE.MeshStandardMaterial({ color: 0xc98f6b, roughness: 0.65 }),
      glove: new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.8 }),
      shoe: new THREE.MeshStandardMaterial({ color: 0xf1f1f1, roughness: 0.5 }),
      helmet: new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.35 }),
      helmetTrim: new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.5 }),
      lens: new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.1, metalness: 0.8 }),
    }

    this.buildBike(mat)
    this.buildUpperBody(mat)

    const thighGeo = lathe([[0, 0], [0.085, 0.02], [0.088, 0.25], [0.074, 0.65], [0.056, 0.98], [0, 1]])
    const calfGeo = lathe([[0, 0], [0.047, 0.03], [0.057, 0.28], [0.05, 0.5], [0.034, 0.85], [0.03, 1], [0, 1.02]])
    for (const side of [-1, 1]) {
      const thigh = new THREE.Mesh(thighGeo, mat.shorts)
      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.052, 14, 10), mat.skin)
      const calf = new THREE.Mesh(calfGeo, mat.skin)
      // Shoe: rounded, longer than wide, toe slightly down; positioned on the pedal every frame.
      const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.17, 6, 12).rotateX(Math.PI / 2 - 0.12).scale(0.85, 0.75, 1), mat.shoe)
      const pedal = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.015, 0.06), mat.frame)
      this.legs.push({ side, thigh, knee, calf, shoe, pedal })
      this.group.add(thigh, knee, calf, shoe, pedal)
    }
    this.poseLegs()
  }

  private buildBike(mat: Record<string, THREE.Material>) {
    for (const z of [-0.5, 0.5]) {
      const wheel = new THREE.Group()
      wheel.position.set(0, WHEEL_R, z)
      const tyre = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_R - 0.012, 0.014, 10, 48), mat.tyre)
      const rim = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_R - 0.04, 0.02, 8, 48), mat.rim)
      rim.scale.set(1, 1, 0.6)
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.1, 12).rotateX(Math.PI / 2), mat.accent)
      const spokePts: number[] = []
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2
        const hubSide = i % 2 ? 0.035 : -0.035
        spokePts.push(Math.cos(a) * 0.02, Math.sin(a) * 0.02, hubSide, Math.cos(a) * (WHEEL_R - 0.05), Math.sin(a) * (WHEEL_R - 0.05), 0)
      }
      const spokes = new THREE.LineSegments(
        new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(spokePts, 3)),
        mat.spoke,
      )
      const spin = new THREE.Group() // wheel plane is local x-y; turn it into the bike's y-z plane
      spin.rotation.y = Math.PI / 2
      spin.add(tyre, rim, hub, spokes)
      wheel.add(spin)
      this.wheels.push(wheel)
      this.group.add(wheel)
    }

    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
    const seatTop = v(0, 0.86, -0.15)
    const headTop = v(0, 0.9, 0.43)
    const headBottom = v(0, 0.76, 0.47)
    const stem = v(0, 0.95, 0.5)
    this.group.add(
      tube(BB, seatTop, 0.02, mat.frame), // seat tube
      tube(seatTop, headTop, 0.018, mat.frame), // top tube
      tube(BB, headBottom, 0.024, mat.frame), // down tube
      tube(headBottom, headTop, 0.022, mat.frame), // head tube
      tube(headTop, stem, 0.015, mat.frame),
      tube(seatTop, v(0, 0.97, -0.2), 0.012, mat.accent), // seat post
    )
    for (const side of [-1, 1]) {
      const hub = v(0.05 * side, WHEEL_R, -0.5)
      this.group.add(
        tube(hub, BB.clone().setX(0.02 * side), 0.011, mat.frame), // chainstay
        tube(hub, seatTop.clone().setX(0.012 * side), 0.009, mat.frame), // seatstay
        tube(v(0.045 * side, WHEEL_R, 0.5), headBottom.clone().setX(0.02 * side), 0.012, mat.frame), // fork blade
      )
    }
    // Saddle: a long, narrow rounded shape.
    const saddle = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), mat.frame)
    saddle.scale.set(0.065, 0.022, 0.14)
    saddle.position.set(0, 0.985, -0.19)
    this.group.add(saddle)
    // Drop handlebar: tops, then forward to the hoods and curving down/back into the drops.
    for (const side of [-1, 1]) {
      const x = 0.2 * side
      const curve = new THREE.CatmullRomCurve3([
        v(0, 0.955, 0.5), v(x * 0.6, 0.955, 0.5), v(x, 0.955, 0.52), v(x, 0.955, 0.58),
        v(x, 0.9, 0.63), v(x, 0.84, 0.6), v(x, 0.84, 0.53),
      ])
      this.group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.012, 8), mat.frame))
      const hood = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.05, 4, 8).rotateX(Math.PI / 2), mat.frame)
      hood.position.set(x, 0.97, 0.58)
      this.group.add(hood)
    }
    // Chainring and crank arms (pedals are placed with the feet).
    this.crank.position.copy(BB)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.008, 6, 40).rotateY(Math.PI / 2), mat.accent)
    ring.position.x = -0.06
    this.crank.add(ring)
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.014, CRANK_R, 0.03).translate(0, CRANK_R / 2, 0), mat.accent)
      arm.position.x = 0.085 * side
      if (side < 0) arm.rotation.x = Math.PI // left arm opposite the right one
      this.crank.add(arm)
    }
    this.group.add(this.crank)
  }

  private buildUpperBody(mat: Record<string, THREE.Material>) {
    // Torso from hips to shoulders, flattened front-to-back; darker side panels.
    const torsoGeo = lathe([[0, 0], [0.12, 0.02], [0.125, 0.25], [0.118, 0.45], [0.135, 0.72], [0.14, 0.86], [0.1, 0.98], [0, 1.03]], 24)
    const normals = torsoGeo.getAttribute('normal')
    const colors = new Float32Array(normals.count * 3)
    const orange = new THREE.Color(0xf2642a)
    const panel = new THREE.Color(0x23262d)
    for (let i = 0; i < normals.count; i++) {
      const c = Math.abs(normals.getX(i)) > 0.95 ? panel : orange
      colors.set([c.r, c.g, c.b], i * 3)
    }
    torsoGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    const torso = new THREE.Mesh(torsoGeo, mat.jersey)
    placeTube(torso, HIP, SHOULDER, 1.35, 0.85)
    const pelvis = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), mat.shorts)
    pelvis.scale.set(0.155, 0.1, 0.13)
    pelvis.position.copy(HIP).add(new THREE.Vector3(0, 0.02, 0.02))
    this.group.add(torso, pelvis)

    // Neck, head and helmet: head tilted up to look down the road.
    const neck = new THREE.Mesh(lathe([[0.058, 0], [0.05, 0.6], [0.055, 1]]), mat.skin)
    placeTube(neck, SHOULDER.clone().add(new THREE.Vector3(0, 0.02, 0.02)), HEAD)
    const head = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), mat.skin)
    head.scale.set(0.078, 0.1, 0.095)
    head.position.copy(HEAD).add(new THREE.Vector3(0, 0.01, 0.03))
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), mat.helmet)
    helmet.scale.set(0.1, 0.095, 0.15)
    helmet.position.copy(HEAD).add(new THREE.Vector3(0, 0.04, 0.0))
    helmet.rotation.x = 0.25
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 6, 32, Math.PI), mat.helmetTrim)
    stripe.scale.set(0.1, 0.1, 0.15)
    stripe.rotation.set(0.25, Math.PI / 2, 0)
    stripe.position.copy(helmet.position)
    const glasses = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.016, 6, 20, Math.PI * 0.9), mat.lens)
    glasses.rotation.set(Math.PI / 2 - 0.1, 0, Math.PI * 0.05)
    glasses.scale.set(1, 1.15, 0.6)
    glasses.position.copy(HEAD).add(new THREE.Vector3(0, 0.015, 0.02))
    this.group.add(neck, head, helmet, stripe, glasses)

    // Arms: shoulder → elbow (bent out and down) → hand on the brake hoods.
    const upperGeo = lathe([[0, 0], [0.055, 0.03], [0.052, 0.4], [0.043, 0.97], [0, 1]])
    const foreGeo = lathe([[0, 0], [0.04, 0.03], [0.042, 0.25], [0.03, 0.9], [0.028, 1], [0, 1.02]])
    for (const side of [-1, 1]) {
      const s = SHOULDER.clone().add(new THREE.Vector3(0.17 * side, -0.03, -0.01))
      const hand = new THREE.Vector3(0.2 * side, 0.985, 0.575)
      const elbow = solveJoint(s, hand, UPPER_ARM, FOREARM, new THREE.Vector3(0.5 * side, -1, -0.2))
      const shoulderBall = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 10), mat.sleeve)
      shoulderBall.position.copy(s)
      const upper = new THREE.Mesh(upperGeo, mat.sleeve)
      placeTube(upper, s, elbow)
      const elbowBall = new THREE.Mesh(new THREE.SphereGeometry(0.041, 12, 8), mat.skin)
      elbowBall.position.copy(elbow)
      const fore = new THREE.Mesh(foreGeo, mat.skin)
      placeTube(fore, elbow, hand)
      const glove = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), mat.glove)
      glove.scale.set(0.03, 0.035, 0.05)
      glove.position.copy(hand)
      this.group.add(shoulderBall, upper, elbowBall, fore, glove)
    }
  }

  update(dtS: number, speedMs: number, cadenceRpm: number) {
    this.wheelAngle += (speedMs / WHEEL_R) * dtS
    for (const w of this.wheels) w.rotation.x = this.wheelAngle
    this.crankAngle += ((cadenceRpm / 60) * Math.PI * 2) * dtS
    this.crank.rotation.x = this.crankAngle
    this.poseLegs()
  }

  private poseLegs() {
    for (const { side, thigh, knee, calf, shoe, pedal } of this.legs) {
      // Right crank (side +1) is at crankAngle, the left one half a turn behind.
      const a = this.crankAngle + (side > 0 ? 0 : Math.PI)
      const pedalPos = new THREE.Vector3(0.125 * side, BB.y + CRANK_R * Math.cos(a), BB.z + CRANK_R * Math.sin(a))
      pedal.position.copy(pedalPos)
      // Heel drops a little on the downstroke, as in a real pedal stroke.
      const heel = 0.12 * Math.sin(a)
      const footPos = pedalPos.clone().setX(0.115 * side)
      shoe.position.copy(footPos).add(new THREE.Vector3(0, 0.035, 0.015))
      shoe.rotation.x = heel
      const ankle = footPos.clone().add(ANKLE_OFFSET)
      const hip = new THREE.Vector3(0.095 * side, HIP.y, HIP.z)
      const kneePos = solveJoint(hip, ankle, THIGH, SHIN, new THREE.Vector3(0.12 * side, 0, 1))
      placeTube(thigh, hip, kneePos)
      knee.position.copy(kneePos)
      placeTube(calf, kneePos, ankle)
    }
  }

  dispose() {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
        o.geometry.dispose()
        ;(o.material as THREE.Material).dispose()
      }
    })
  }
}
