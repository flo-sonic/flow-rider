import { batchRigid, cyclingShoe, knitNormal } from './riderAppearance'
import { HAIR_COLOR, HEAD_CENTRE, hairNormal, headSurface, onHead, riderHead } from './riderHead'
import { type HandShape, WRIST_BEND, grasp, riderHand } from './riderHand'
import * as THREE from 'three'

// Rider on a road bike. The bike is built from primitives; the body (torso, arms, legs) is
// made of smooth skinned tubes whose bones are posed every frame with two-bone IK, so
// joints bend without visible seams.
// Local frame: +z forward, +y up, +x to the rider's left. Metres, sized for a ~1.80 m rider.

const WHEEL_R = 0.34
const CRANK_R = 0.17
const BB = new THREE.Vector3(0, 0.3, 0)
const HIP = new THREE.Vector3(0, 1.0, -0.19)
const SHOULDER = new THREE.Vector3(0, 1.36, 0.21)
const HEAD = new THREE.Vector3(0, 1.48, 0.32)
const TORSO = HIP.distanceTo(SHOULDER) // the torso mesh is built this long; poses keep it
const THIGH = 0.45
const SHIN = 0.45
const UPPER_ARM = 0.29
const FOREARM = 0.27
const SHOULDER_HALF_WIDTH = 0.155
const HIP_HALF_WIDTH = 0.088 // hip joints either side of the pelvis centre
const HOOD_X = 0.185 // narrow, modern bar width at the hoods
// Foot on the pedal, in a frame that turns with the foot (toe down = +angle about x): the ball
// of the foot over the axle, the ankle above and behind it.
const ANKLE_OFFSET = new THREE.Vector3(0, 0.085, -0.075)
const LEG_REACH = THIGH + SHIN - 0.015 // hip to ankle with the knee all but straight
// Out of the saddle: hips up and forward over the bottom bracket, shoulders over the bars.
const STAND_HIP = new THREE.Vector3(0, 0.13, 0.19)
const STAND_SHOULDER = new THREE.Vector3(0, 0.05, 0.1)
const STAND_BOB = 0.026 // m: the hips drop onto each downstroke
const STAND_SWAY = [0.06, 0.06] // rad: bike rocks under the rider, easy .. hard (low cadence, high power)
// Seated, a good rider's upper body is quiet: the pelvis stays on the saddle and only rolls a
// little, the pushing side's shoulder dips and comes forward a touch as that hand pulls on the
// bar. Amplitudes when grinding (high torque); spinning easily leaves a small share of them.
const SEAT_PELVIS_ROLL = 0.035 // rad
const SEAT_SHOULDER_ROLL = 0.03 // rad
const SEAT_SHOULDER_TWIST = 0.025 // rad, pushing side forward
const SEAT_SHOULDER_SHIFT = 0.004 // m, sideways against the hips
const SEAT_SHOULDER_PULSE = 0.002 // m, drawn down onto each downstroke
const PUSH_LAG = 0.25 // rad of crank: the body answers the pedal force a little late
// Hand positions on the bars (bike frame), and how the shoulders follow them.
const GRIPS = {
  hoods: { x: HOOD_X, y: 0.987, z: 0.575, shoulder: new THREE.Vector3(0, 0, 0) },
  tops: { x: 0.1, y: 0.968, z: 0.55, shoulder: new THREE.Vector3(0, 0.03, -0.01) },
  drops: { x: HOOD_X + 0.02, y: 0.858, z: 0.57, shoulder: new THREE.Vector3(0, -0.08, 0.03) },
}
type Grip = keyof typeof GRIPS
// Centre line of the drop bar under the drops grip; it runs straight forward there.
const DROP_BAR = { x: HOOD_X + 0.02, y: 0.845, z: 0.565 }
const HAND_REACH = 0.045 // from the wrist to the end of the forearm bone (the grip spot)
const WRIST_TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -WRIST_BEND) // open hand on the hood
const GRIP_MOVE_S = 0.4 // one hand to the new position
const GRIP_HOLD_S = 6 // stays in a position at least this long
const TUCK_SHOULDER = new THREE.Vector3(0, -0.05, 0.04) // lower still, freewheeling fast downhill
// Head: gaze a little down the road, quick glances now and then (bike computer, verges, behind).
const GAZE_PITCH = 0.04 // rad, + is down
const GLANCE_EVERY_S: [number, number] = [6, 20]
const BLEND = 0.05 // half-width (m) of the skin weight blend around a joint
// Drinking: the right hand reaches down for the bottle, brings it up, drinks with the head
// tipped back, puts it back and returns to the hood. Times in seconds from the start.
const DRINK = { reach: 0.9, lift: 1.8, drink: 3.8, lower: 4.8, done: 5.6 }
const DRINK_EVERY_S: [number, number] = [240, 480] // a sip every 4-8 minutes of riding
const BOTTLE_GRIP = 0.04 // hand above the bottle's centre, along its axis
const DRINK_DIP = 0.12 // shoulders drop (m) to reach the bottle on the down tube
const DRINK_EYES_UP = 0.3 // rad: reaching down, the rider tips the head back to keep watching the road
const DRINK_HEAD_TILT = 0.35 // rad, head tipped back while drinking
const MOUTH = new THREE.Vector3(0, -0.055, 0.115) // relative to the head group
const SIP_DIR = new THREE.Vector3(0, -0.45, -1).normalize() // bottle cap towards the mouth

const Y = new THREE.Vector3(0, 1, 0)
const X = new THREE.Vector3(1, 0, 0)
const Z = new THREE.Vector3(0, 0, 1)
const tmp = new THREE.Vector3()
const bx = new THREE.Vector3()
const by = new THREE.Vector3()
const bz = new THREE.Vector3()
const basis = new THREE.Matrix4()

/** Smooth hump of width w centred on c: 1 at c, ~0 two widths away. */
const bump = (v: number, c: number, w: number) => Math.exp(-(((v - c) / w) ** 2))

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Critically damped spring: eases to its target without overshoot, carrying its speed along. */
export class Spring {
  v = 0
  constructor(public x = 0) {}
  step(target: number, dtS: number, omega: number): number {
    for (let left = dtS; left > 1e-9; left -= 1 / 120) {
      const h = Math.min(1 / 120, left)
      this.v += (omega * omega * (target - this.x) - 2 * omega * this.v) * h
      this.x += this.v * h
    }
    return this.x
  }
}

/** Slow, irregular drift in -1..1 (a few incommensurate sines): keeps the head from looking frozen. */
const drift = (t: number, k: number) =>
  0.55 * Math.sin(0.53 * t + k) + 0.3 * Math.sin(1.37 * t + 2.1 * k) + 0.15 * Math.sin(2.9 * t + 3.3 * k)

const rand = (a: number, b: number) => a + Math.random() * (b - a)

/**
 * Foot angle (rad, toe down) through the stroke at crank angle `pa` (0 top, π/2 forward):
 * flattest pushing over the top, toe furthest down pulling through the bottom. Out of the
 * saddle the heel drops more as the rider's weight lands on the pedal.
 */
export function footAngle(pa: number, standing: number): number {
  return 0.3 - 0.18 * standing - (0.15 + 0.06 * standing) * Math.cos(pa - 1.25)
}

/** Stretches a unit-height mesh (built along +y) between a and b; sx/sz scale its cross-section. */
function placeTube(mesh: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, sx = 1, sz = 1) {
  const len = a.distanceTo(b)
  mesh.position.copy(a)
  mesh.quaternion.setFromUnitVectors(Y, tmp.copy(b).sub(a).normalize())
  mesh.scale.set(sx, len, sz)
}

/** Places a bone at a, its +y towards b and its +x as close to `side` as possible (no twist). */
function orient(obj: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, side = X) {
  by.copy(b).sub(a).normalize()
  bx.copy(side).addScaledVector(by, -side.dot(by)).normalize()
  bz.crossVectors(bx, by)
  obj.quaternion.setFromRotationMatrix(basis.makeBasis(bx, by, bz))
  obj.position.copy(a)
}

/** Body segment of unit length: profile is [radius (m), position along the segment 0..1]. */
function lathe(profile: [number, number][], segments = 16): THREE.BufferGeometry {
  return new THREE.LatheGeometry(profile.map(([r, t]) => new THREE.Vector2(r, t)), segments)
}

/** Aero tube from a to b: `width` across the bike, `depth` along it (elliptical section). */
function aeroTube(a: THREE.Vector3, b: THREE.Vector3, width: number, depth: number, mat: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 16).translate(0, 0.5, 0), mat)
  orient(mesh, a, b)
  mesh.scale.set(width, a.distanceTo(b), depth)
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

interface TubeSpec {
  /** Bone lengths; in the bind pose the chain runs straight up +y from the origin. */
  lengths: number[]
  /**
   * [distance along the chain (m), half-width along bone x, half-depth along bone z]; ends at 0.
   * It may start before 0: that part reaches back past the root joint, into the body it hangs from.
   */
  profile: [number, number, number][]
  /** Colour at distance s for the surface direction (cx, cz) around the bone axis. */
  color: (s: number, cx: number, cz: number) => THREE.Color
  /** Distances where the colour changes: extra rings there keep the edge crisp. */
  breaks?: number[]
  fabric?: (s: number) => number
  zone?: number
  /** Radius multiplier at distance s in direction (cx, cz): muscle and anatomy the profile alone can't give. */
  shape?: (s: number, cx: number, cz: number) => number
  /** Vertices around the tube (default 24). */
  segs?: number
}

/** A closed, smoothly skinned tube along a chain of bones (bones are returned unparented). */
function skinnedTube(spec: TubeSpec, material: THREE.Material): { mesh: THREE.SkinnedMesh; bones: THREE.Bone[] } {
  const { lengths, profile, color, breaks = [], segs = 24 } = spec
  const end = profile[profile.length - 1][0]
  const ringSet = new Set<number>(profile.map((p) => p[0]))
  for (let s = profile[0][0]; s < end; s += segs > 24 ? 0.011 : 0.015) ringSet.add(s)
  for (const b of breaks) ringSet.add(b - 0.002).add(b + 0.002)
  const rings = [...ringSet].sort((a, b) => a - b)

  const starts = [0]
  for (const l of lengths.slice(0, -1)) starts.push(starts[starts.length - 1] + l)
  const joints = starts.slice(1)

  const pos: number[] = []
  const col: number[] = []
  const uv: number[] = [], fabric: number[] = [], zone: number[] = []
  const skinIndex: number[] = []
  const skinWeight: number[] = []
  const section = (s: number): [number, number] => {
    let k = 0
    while (k < profile.length - 2 && profile[k + 1][0] < s) k++
    const [s0, x0, z0] = profile[k]
    const [s1, x1, z1] = profile[k + 1]
    const f = s1 > s0 ? Math.min(1, Math.max(0, (s - s0) / (s1 - s0))) : 0
    return [x0 + (x1 - x0) * f, z0 + (z1 - z0) * f]
  }
  // Distance of each vertex from the axis, to find hollows between muscles and in creases.
  const radii: number[] = []
  for (const s of rings) {
    const [rx, rz] = section(s)
    // Blend between the two bones of the nearest joint.
    let j = 0
    for (let i = 1; i < joints.length; i++) if (Math.abs(s - joints[i]) < Math.abs(s - joints[j])) j = i
    const t = joints.length ? smoothstep(joints[j] - BLEND, joints[j] + BLEND, s) : 0
    for (let q = 0; q <= segs; q++) {
      const th = (q / segs) * Math.PI * 2
      const cx = Math.cos(th)
      const cz = Math.sin(th)
      // Irregular cloth wrinkles (whole multiples of th, so they close around the tube) and shaped
      // muscle sections stay in the skinning mesh.
      const cloth = spec.fabric?.(s) ?? 1
      const fold = cloth * 0.0017 * Math.sin(s * 47 + 3 * th + 0.8 * Math.sin(s * 13)) * Math.sin(s * 19 - 2 * th + 1.3)
      const m = spec.shape?.(s, cx, cz) ?? 1
      pos.push(cx * (rx * m + fold), s, cz * (rz * m + fold))
      uv.push(q / segs, s * 8)
      fabric.push(cloth)
      zone.push(spec.zone ?? 0)
      radii.push(m * Math.hypot(cx * rx, cz * rz))
      // Bare skin varies a little in tone.
      const tone = cloth > 0.5 ? 1 : 1 + 0.045 * Math.sin(s * 37 + 3 * th) * Math.sin(s * 11 - 2 * th + 0.7)
      const c = color(s, cx, cz).clone().multiplyScalar(tone)
      col.push(c.r, c.g, c.b)
      skinIndex.push(j, Math.min(j + 1, lengths.length - 1), 0, 0)
      skinWeight.push(1 - t, t, 0, 0)
    }
  }
  // Baked shading: darker in hollows (between muscles, behind the knee, in creases), a touch lighter
  // over the bulges, against the radius two rings along and two segments around.
  const at = (r: number, q: number) => radii[Math.max(0, Math.min(rings.length - 1, r)) * (segs + 1) + ((q + segs) % segs)]
  for (let r = 0; r < rings.length; r++) for (let q = 0; q <= segs; q++) {
    const i = r * (segs + 1) + q, own = radii[i]
    const cavity = own > 0.008 ? ((at(r - 2, q) + at(r + 2, q) + at(r, q - 2) + at(r, q + 2)) / 4 - own) / own : 0
    const shade = 1 - Math.min(0.35, Math.max(0, cavity * 6)) + Math.min(0.06, Math.max(0, -cavity * 2))
    for (let k = 0; k < 3; k++) col[i * 3 + k] *= shade
  }
  const index: number[] = []
  for (let r = 0; r < rings.length - 1; r++)
    for (let q = 0; q < segs; q++) {
      const a = r * (segs + 1) + q
      const b = a + 1
      index.push(a, a + segs + 1, b, b, a + segs + 1, b + segs + 1)
    }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setAttribute('garmentZone', new THREE.Float32BufferAttribute(zone, 1))
  geo.setAttribute('fabric', new THREE.Float32BufferAttribute(fabric, 1))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4))
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4))
  geo.setIndex(index)
  geo.computeVertexNormals()
  const normals = geo.getAttribute('normal'), seam = new THREE.Vector3()
  for (let r = 0; r < rings.length; r++) {
    const a = r * (segs + 1), b = a + segs
    seam.fromBufferAttribute(normals, a).add(tmp.fromBufferAttribute(normals, b)).normalize()
    normals.setXYZ(a, seam.x, seam.y, seam.z); normals.setXYZ(b, seam.x, seam.y, seam.z)
  }

  const bones = lengths.map(() => new THREE.Bone())
  const inverses = starts.map((s) => new THREE.Matrix4().makeTranslation(0, -s, 0))
  const mesh = new THREE.SkinnedMesh(geo, material)
  mesh.bind(new THREE.Skeleton(bones, inverses), new THREE.Matrix4())
  mesh.frustumCulled = false // bounds are computed for the bind pose
  return { mesh, bones }
}

// Head-relative frame (metres): +z forward, +y up; the head ellipsoid is centred at (0, 0.01, 0.03).
// Sits on the forehead in front (edge well above the eyes) and lower at the back.
const HELMET_POS = new THREE.Vector3(0, 0.035, 0.02)
const HELMET_TILT = new THREE.Euler(-0.35, 0, 0)
const HELMET_R = new THREE.Vector3(0.095, 0.083, 0.128) // shell half-extents
const HELMET_EDGE = 0.58 * Math.PI // polar angle of the shell's lower edge

/** Helmet surface in unit-sphere terms, with a short aero tail stretched out at the back. */
function helmetUnit(u: THREE.Vector3): THREE.Vector3 {
  if (u.z < 0) u.z *= 1 + 0.06 * -u.z
  return u
}

/** Point on the helmet shell (helmet frame) at unit coords (ux, uz) on the top, lifted by `lift`. */
function helmetSurface(ux: number, uz: number, lift = 0): { pos: THREE.Vector3; normal: THREE.Vector3 } {
  const u = helmetUnit(new THREE.Vector3(ux, Math.sqrt(Math.max(0, 1 - ux * ux - uz * uz)), uz))
  const normal = new THREE.Vector3(u.x / HELMET_R.x, u.y / HELMET_R.y, u.z / HELMET_R.z).normalize()
  return { pos: u.multiply(HELMET_R).addScaledVector(normal, lift), normal }
}

/**
 * Aero road helmet: compact rounded shell with a short tail, a dark EPS rim, aero-cover
 * ridges along the top, a few large front vents and rear exhausts, and chin straps.
 */
function buildHelmet(mat: Record<string, THREE.Material>): THREE.Group {
  const helmet = new THREE.Group()
  helmet.position.copy(HELMET_POS)
  helmet.rotation.copy(HELMET_TILT)
  const deform = (geo: THREE.BufferGeometry) => {
    const p = geo.getAttribute('position')
    const v = new THREE.Vector3()
    for (let i = 0; i < p.count; i++) p.setXYZ(i, ...helmetUnit(v.fromBufferAttribute(p, i)).multiply(HELMET_R).toArray())
    geo.computeVertexNormals()
    return geo
  }
  const shell = new THREE.Mesh(deform(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, HELMET_EDGE)), mat.helmet)
  // Rim band along the lower edge of the shell.
  const edgeR = Math.sin(HELMET_EDGE)
  const rim = new THREE.Mesh(
    deform(new THREE.TorusGeometry(edgeR, 0.028, 6, 64).rotateX(Math.PI / 2).scale(1, 1.6, 1).translate(0, Math.cos(HELMET_EDGE) + 0.03, 0)),
    mat.helmetDark,
  )
  helmet.add(shell, rim)
  // Aero-cover ridges running front to back.
  for (const ux of [-0.2, 0.2]) {
    const pts: THREE.Vector3[] = []
    for (let uz = 0.86; uz >= -0.86; uz -= 0.06) pts.push(helmetSurface(ux, uz, 0.002).pos)
    helmet.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.0035, 6), mat.helmetRidge))
  }
  // Vents: large openings at the front, exhausts at the back (dark flattened ovals on the shell).
  const ventGeo = new THREE.SphereGeometry(1, 16, 8)
  const vents: [number, number, number, number][] = [ // ux, uz, half-width, half-length
    [-0.1, 0.8, 0.007, 0.03], [0.1, 0.8, 0.007, 0.03], [-0.38, 0.7, 0.007, 0.026], [0.38, 0.7, 0.007, 0.026],
    [-0.44, 0.18, 0.009, 0.047], [0.44, 0.18, 0.009, 0.047],
    [-0.16, -0.22, 0.008, 0.042], [0.16, -0.22, 0.008, 0.042],
    [-0.24, -0.76, 0.006, 0.028], [0.24, -0.76, 0.006, 0.028],
  ]
  for (const [ux, uz, w, l] of vents) {
    const { pos, normal } = helmetSurface(ux, uz, 0.001)
    const vent = new THREE.Mesh(ventGeo, mat.helmetDark)
    vent.position.copy(pos)
    vent.quaternion.setFromUnitVectors(Y, normal)
    vent.scale.set(w, 0.003, l)
    helmet.add(vent)
  }
  // Dark EPS liner: seen from below, the shell has thickness instead of being hollow.
  helmet.add(new THREE.Mesh(shell.geometry, mat.helmetLiner))
  // Chin straps (head frame): from the rim in front of and behind each ear, joining below it, then
  // along the underside of the jaw to a buckle under the chin. They lie on the skin.
  const straps = new THREE.Group()
  const strap = (pts: THREE.Vector3[]) =>
    straps.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0022, 5), mat.helmetDark))
  const along = (a: THREE.Vector3, b: THREE.Vector3, n: number) => {
    const da = a.clone().sub(HEAD_CENTRE).normalize(), db = b.clone().sub(HEAD_CENTRE).normalize()
    return Array.from({ length: n }, (_, k) => headSurface(da.clone().lerp(db, (k + 1) / n), 0.003))
  }
  const buckle = onHead(new THREE.Vector3(0, -0.1, 0.085), 0.003)
  for (const side of [-1, 1]) {
    const junction = onHead(new THREE.Vector3(side * 0.062, -0.048, 0.02), 0.003)
    for (const back of [0.35, -0.2]) {
      const anchor = new THREE.Vector3(side * edgeR * Math.sqrt(1 - back * back), Math.cos(HELMET_EDGE), back)
        .multiply(HELMET_R).applyEuler(HELMET_TILT).add(HELMET_POS)
      strap([anchor, ...along(anchor, junction, 5)])
    }
    strap([junction, ...along(junction, buckle.clone().setX(side * 0.004), 8)])
  }
  const clip = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.006, 0.012), mat.helmetDark)
  clip.position.copy(buckle)
  straps.add(clip)
  const group = new THREE.Group()
  group.name = 'rider-helmet'
  group.add(helmet, straps)
  return group
}

/**
 * Large single-shield sports sunglasses: one wraparound mirrored lens (rose to violet),
 * white frame along the top and bottom edges, arms tucked under the helmet.
 */
function buildEyewear(mat: Record<string, THREE.Material>): THREE.Group {
  const glasses = new THREE.Group()
  glasses.position.set(0, 0.018, 0.034)
  glasses.rotation.x = 0.1 // pantoscopic tilt: bottom of the lens closer to the cheeks
  const R = new THREE.Vector3(0.088, 1, 0.104) // wrap radii (x, -, z) around the head centre
  const H = 0.05 // lens height at the centre
  const span = 0.74 * Math.PI
  // Straight top edge; the lens gets shallower towards the temples (bottom edge sweeps up), with a
  // cut-out at the centre for the nose.
  const height = (a: number) => H * (1 - 0.45 * (a / (span / 2)) ** 2) - 0.019 * Math.exp(-((a / 0.14) ** 4))
  const lensGeo = new THREE.CylinderGeometry(1, 1, H, 120, 6, true, -span / 2, span)
  const lp = lensGeo.getAttribute('position')
  for (let i = 0; i < lp.count; i++) {
    const a = Math.atan2(lp.getX(i), lp.getZ(i))
    lp.setY(i, H / 2 - (H / 2 - lp.getY(i)) * (height(a) / H))
  }
  lensGeo.scale(R.x, 1, R.z)
  lensGeo.computeVertexNormals()
  // Mirror gradient, top to bottom; slightly deeper at the centre of the lens.
  const top = new THREE.Color(0xe2925e)
  const mid = new THREE.Color(0xb04a86)
  const bottom = new THREE.Color(0x3a46a8)
  const p = lensGeo.getAttribute('position')
  const col = new Float32Array(p.count * 3)
  const cc = new THREE.Color()
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) - H / 2) / height(Math.atan2(p.getX(i) / R.x, p.getZ(i) / R.z)) + 1 // 0 bottom .. 1 top
    if (t > 0.5) cc.copy(mid).lerp(top, (t - 0.5) * 2)
    else cc.copy(bottom).lerp(mid, t * 2)
    cc.multiplyScalar(0.85 + 0.15 * Math.abs(p.getX(i)) / R.x)
    cc.toArray(col, i * 3)
  }
  lensGeo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  glasses.add(new THREE.Mesh(lensGeo, mat.lens))
  // Frame: slim dark top bar, finer bottom rim, along the lens edges.
  const edge = (y: (a: number) => number, scale: number) => {
    const pts: THREE.Vector3[] = []
    for (let k = 0; k <= 96; k++) {
      const a = -span / 2 + (span * k) / 96
      pts.push(new THREE.Vector3(Math.sin(a) * R.x * scale, y(a), Math.cos(a) * R.z * scale))
    }
    return new THREE.CatmullRomCurve3(pts)
  }
  glasses.add(
    new THREE.Mesh(new THREE.TubeGeometry(edge(() => H / 2, 1.01), 48, 0.002, 6), mat.eyewearFrame),
    new THREE.Mesh(new THREE.TubeGeometry(edge((a) => H / 2 - height(a), 1.005), 160, 0.0012, 6), mat.eyewearFrame),
  )
  // Arms from the lens ends back to the ears, below the helmet's rim.
  for (const side of [-1, 1]) {
    const a = (side * span) / 2
    const start = new THREE.Vector3(Math.sin(a) * R.x * 1.01, H / 2 - height(a) * 0.8, Math.cos(a) * R.z * 1.01)
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 1, 6).translate(0, 0.5, 0), mat.eyewearFrame)
    placeTube(arm, start, new THREE.Vector3(side * 0.08, -0.055, -0.045)) // under the helmet rim, over the ear
    arm.scale.x = arm.scale.z = 1.4
    glasses.add(arm)
  }
  return glasses
}

const c = (hex: number) => new THREE.Color(hex)
const FLUSH = c(0xb0644a) // warmer skin over the knees
const SKIN_SHEEN = c(0x5a2a1c)
/** GLSL: 3D value noise in 0..1, and bump mapping by a height's screen derivatives (Mikkelsen). */
const SKIN_NOISE = `
float skinHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float skinNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(skinHash(i), skinHash(i + vec3(1, 0, 0)), f.x), mix(skinHash(i + vec3(0, 1, 0)), skinHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(skinHash(i + vec3(0, 0, 1)), skinHash(i + vec3(1, 0, 1)), f.x), mix(skinHash(i + vec3(0, 1, 1)), skinHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
vec3 skinBump(vec3 surfPos, vec3 n, vec2 dHdxy, float faceDir) {
  vec3 sx = dFdx(surfPos), sy = dFdy(surfPos);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * faceDir;
  return normalize(abs(det) * n - sign(det) * (dHdxy.x * r1 + dHdxy.y * r2));
}
`
const SKIN_SHEEN_LINEAR = SKIN_SHEEN.toArray().map(v => v.toFixed(4)).join(', ')
// Minimal kit: plain sky-blue jersey (side panels, pocket trims, collar and cuffs only a shade
// deeper), black bibs with leg grippers, white socks. Deliberately no logos or wordmarks.
const KIT = {
  jersey: c(0x94b9d6), pocket: c(0x8aafcc), panel: c(0x86abc8), collar: c(0x7c9fbc),
  bibs: c(0x1b1c1f), gripper: c(0x111214), skin: c(0xa97556),
  sock: c(0xf1f1ee),
}

interface Leg {
  side: number
  bones: THREE.Bone[]
  shoe: THREE.Mesh
  pedal: THREE.Mesh
}

/** One hand on the bars: moving from one grip to another (t 0..1; 1 = settled). */
interface Arm {
  side: number; bones: THREE.Bone[]; from: Grip; to: Grip; t: number
  hands: Record<HandShape, THREE.Mesh>
  /** Forearm direction last frame: the fist's wrist is placed from it. */
  fore: THREE.Vector3
}

/** A fist round the drop bar or the bottle: how far into it (0..1), a point on the axis and the axis towards the index finger (body frame). */
interface Fist { shape: Exclude<HandShape, 'hood'>; weight: number; at: THREE.Vector3; axis: THREE.Vector3 }

/**
 * Turn (hand frame to body frame) of a fist holding a cylinder along `axis`, rolled about it so the
 * wrist lies towards the forearm coming in along `fore`. `handAxis` and `centre` are the fist's own.
 */
function fistTurn(handAxis: THREE.Vector3, centre: THREE.Vector3, axis: THREE.Vector3, fore: THREE.Vector3): THREE.Quaternion {
  const off = centre.clone().negate()
  off.addScaledVector(handAxis, -off.dot(handAxis)).normalize()
  const back = fore.clone().negate()
  back.addScaledVector(axis, -back.dot(axis))
  if (back.lengthSq() < 1e-8) back.set(0, 1, 0).addScaledVector(axis, -axis.y)
  back.normalize()
  const hand = new THREE.Matrix4().makeBasis(handAxis, off, handAxis.clone().cross(off))
  const body = new THREE.Matrix4().makeBasis(axis, back, axis.clone().cross(back))
  return new THREE.Quaternion().setFromRotationMatrix(body.multiply(hand.transpose()))
}

interface Glance { yaw: number; pitch: number; leftS: number }

const gripSpot = (g: Grip, side: number) => new THREE.Vector3(GRIPS[g].x * side, GRIPS[g].y, GRIPS[g].z)

export class RiderAvatar {
  /** Placed and turned along the road by the scene. */
  readonly group = new THREE.Group()
  /** Bike and rider; leans into corners. */
  private body = new THREE.Group()
  /** The bike alone: rocks under the rider out of the saddle. */
  private bike = new THREE.Group()
  private sway = new THREE.Quaternion() // the bike's rock, bike frame → body frame
  private wheels: THREE.Object3D[] = []
  private crank = new THREE.Group()
  private legs: Leg[] = []
  private arms: Arm[] = []
  private torsoBones: THREE.Bone[] = []
  private neck: THREE.Mesh
  private head = new THREE.Group()
  private crankAngle = 0 // crank of the +x leg; 0 = top, π/2 = forward
  private crank0 = new Spring() // parks the cranks level when freewheeling
  private wheelAngle = 0
  private stand = new Spring() // 0 seated .. 1 out of the saddle
  private standTarget = false
  private lean = 0
  private timeS = Math.random() * 100
  private effort = 0 // smoothed power / FTP
  private torque = 0 // 0 spinning easily .. 1 grinding (high effort at low cadence)
  private breathPhase = 0
  private tuck = new Spring()
  private grip: Grip = 'hoods'
  private gripHeldS = 0
  private headYaw = new Spring()
  private headPitch = new Spring(GAZE_PITCH)
  private headRoll = new Spring()
  private glance: Glance | null = null
  private nextGlanceS = rand(...GLANCE_EVERY_S)
  private skeletons: THREE.Skeleton[] = []
  private environmentMaterials = new Set<THREE.MeshStandardMaterial>()
  private bottle!: THREE.Mesh
  private cagePos = new THREE.Vector3()
  private cageQuat = new THREE.Quaternion()
  private sipQuat = new THREE.Quaternion().setFromUnitVectors(Y, SIP_DIR)
  private drinkS = -1 // seconds into a drink, -1 when not drinking
  private nextDrinkS = DRINK_EVERY_S[0] + Math.random() * (DRINK_EVERY_S[1] - DRINK_EVERY_S[0])

  constructor() {
    this.group.add(this.body)
    this.body.add(this.bike)
    const mat = {
      frame: new THREE.MeshStandardMaterial({ color: 0x24272c, roughness: 0.55, metalness: 0.35 }), // satin carbon
      gold: new THREE.MeshStandardMaterial({ color: 0xd4ab55, roughness: 0.35, metalness: 0.35 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.5, metalness: 0.4 }),
      rotor: new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.35, metalness: 0.3, side: THREE.DoubleSide }),
      tyre: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.95 }),
      rim: new THREE.MeshStandardMaterial({ color: 0x2e3135, roughness: 0.4, metalness: 0.2 }),
      spoke: new THREE.LineBasicMaterial({ color: 0x2a2c30 }),
      chain: new THREE.LineBasicMaterial({ color: 0x6d7177 }),
      bottle: new THREE.MeshStandardMaterial({ color: 0xe9eef2, roughness: 0.4 }),
      // Lycra sheen (fabric only, see the shader below) shows the form of the dark bibs.
      body: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.72, sheen: 1, sheenRoughness: 0.5, sheenColor: 0x5c6670 }),
      // Head and neck skin: a warm sheen stands in for light scattered under the skin.
      head: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, ior: 1.4, sheen: 1, sheenRoughness: 0.6, sheenColor: SKIN_SHEEN }),
      shoe: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }),
      helmet: new THREE.MeshStandardMaterial({ color: 0xeeefed, roughness: 0.38, metalness: 0.02 }), // white shell
      helmetRidge: new THREE.MeshStandardMaterial({ color: 0x8a8f95, roughness: 0.35, metalness: 0.35 }),
      helmetDark: new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.7 }), // vents, EPS rim, straps
      helmetLiner: new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.9, side: THREE.BackSide }),
      lens: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.1, clearcoat: 1, side: THREE.DoubleSide }),
      eyewearFrame: new THREE.MeshStandardMaterial({ color: 0x1c1e21, roughness: 0.35 }),
    }

    mat.body.normalMap = knitNormal()
    mat.body.normalScale.set(0.35, 0.35)
    mat.body.onBeforeCompile = shader => {
      shader.vertexShader = 'attribute float fabric; attribute float garmentZone; varying float vFabric; varying vec3 vTailor;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFabric = fabric; vTailor = vec3(uv, garmentZone);')
      shader.fragmentShader = 'varying float vFabric; varying vec3 vTailor;\n' + shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.55, 0.78, vFabric);')
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
          material.sheenColor = mix(vec3(${SKIN_SHEEN_LINEAR}), material.sheenColor, vFabric);`)
        .replace('#include <color_fragment>', `
          #include <color_fragment>
          if (vTailor.z < 0.5) {
            float s = vTailor.y / 8.0, x = cos(vTailor.x * 6.2831853), back = step(sin(vTailor.x * 6.2831853), -0.6);
            float pocket = smoothstep(${waist + 0.02}, ${waist + 0.027}, s) * (1.0 - smoothstep(${waist + 0.116}, ${waist + 0.123}, s));
            float seam = 1.0 - smoothstep(0.015, 0.038, abs(abs(x) - 0.36));
            float lip = 1.0 - smoothstep(0.001, 0.0035, abs(s - ${waist + 0.116}));
            diffuseColor.rgb *= 1.0 - back * pocket * max(seam * 0.22, lip * 0.32);
          }
        `)
        .replace('#include <normal_fragment_maps>', 'vec3 untexturedNormal = normal;\n#include <normal_fragment_maps>\nnormal = normalize(mix(untexturedNormal, normal, vFabric));')
    }

    // Head: hair strands (normal map) and a rougher, sheen-free surface where there is hair. Bare
    // skin gets pores, blotchy colour and, on the jaw, stubble, all from noise on the model-space
    // position (metres) and faded out once a pore is smaller than a pixel; nose, forehead and lips shine.
    mat.head.normalMap = hairNormal()
    mat.head.normalScale.set(0.9, 0.9)
    mat.head.onBeforeCompile = shader => {
      shader.vertexShader = 'attribute float hair; attribute vec2 face; varying float vHair; varying vec2 vFace; varying vec3 vSkin;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvHair = hair; vFace = face; vSkin = position;')
      shader.fragmentShader = 'varying float vHair; varying vec2 vFace; varying vec3 vSkin;\n' + SKIN_NOISE + shader.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          float skinFade = 1.0 - smoothstep(0.0004, 0.0012, length(fwidth(vSkin)));
          float bare = 1.0 - vHair;
          diffuseColor.rgb *= 1.0 + bare * (0.07 * (skinNoise(vSkin * 70.0) - 0.5) + 0.04 * (skinNoise(vSkin * 260.0) - 0.5));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 0.95, 0.93), bare * smoothstep(0.45, 0.8, skinNoise(vSkin * 35.0 + 7.0)) * 0.5);
          float stubble = vFace.y * mix(0.5, 0.25 + 0.75 * smoothstep(0.45, 0.8, skinNoise(vSkin * 2400.0)), skinFade);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.8, 0.81, 0.85), stubble);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.52 - 0.17 * vFace.x, 0.8, vHair);')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.sheenColor *= 1.0 - vHair;')
        .replace('#include <normal_fragment_maps>', `vec3 untexturedNormal = normal;
          #include <normal_fragment_maps>
          normal = normalize(mix(untexturedNormal, normal, vHair));
          float pore = 0.00004 * (1.0 - vHair) * skinFade * (smoothstep(0.35, 0.75, skinNoise(vSkin * 900.0)) + 0.5 * skinNoise(vSkin * 2600.0) - 0.4 * vFace.x);
          normal = skinBump(-vViewPosition, normal, vec2(dFdx(pore), dFdy(pore)), faceDirection);`)
    }

    this.buildBike(mat)

    // Torso: hips → lower back → shoulders, tapering to the waist, bibs below it, a dark hem,
    // contrast side panels, rear pockets and collar on the jersey.
    const mid = this.torsoMid(HIP, SHOULDER)
    const lowerBack = mid.distanceTo(HIP)
    const L = lowerBack + SHOULDER.distanceTo(mid)
    const torsoProfile: [number, number, number][] = (
      [[-0.12, 0, 0], [-0.1, 0.08, 0.065], [-0.05, 0.128, 0.096], [0, 0.142, 0.106], [0.08, 0.144, 0.108], [0.15, 0.14, 0.106], [0.32, 0.13, 0.098], [0.5, 0.126, 0.096],
        [0.72, 0.148, 0.104], [0.9, 0.172, 0.106], [1.0, 0.166, 0.098], [1.07, 0.11, 0.072], [1.12, 0.05, 0.045], [1.14, 0, 0]] as const
    ).map(([f, x, z]) => [f * L, x, z])
    const waist = 0.3 * L
    const hem = waist + 0.014
    const collar = 1.04 * L
    const torso = skinnedTube({
      lengths: [lowerBack, L - lowerBack + 0.2 * L],
      profile: torsoProfile,
      breaks: [waist, hem, waist + 0.025, waist + 0.115, waist + 0.121, collar],
      fabric: () => 1,
      // Bone +z points to the chest, so the back (what the camera sees) is -z.
      // Back (-z): a shallow spine groove, shoulder blades, glutes on the saddle. The seat reaches
      // below the hip joints so it covers the tops of the thighs.
      shape: (s, cx, cz) => {
        const f = s / L, back = Math.max(0, -cz)
        return 1 - 0.06 * back ** 4 * bump(cx, 0, 0.22) * smoothstep(0.35, 0.5, f) * (1 - smoothstep(0.88, 1, f))
          + 0.06 * back * bump(Math.abs(cx), 0.45, 0.22) * bump(f, 0.84, 0.1)
          + 0.06 * back * bump(Math.abs(cx), 0.5, 0.3) * bump(f, 0.02, 0.08)
      },
      color: (s, cx, cz) => s < hem ? (s < waist ? KIT.bibs : KIT.gripper)
        : s > collar ? KIT.collar
        : Math.abs(cx) > 0.96 ? KIT.panel
        : cz < -0.55 && s < waist + 0.12 && s > waist + 0.025
          ? (s > waist + 0.113 || Math.abs(Math.abs(cx) - 0.35) < 0.065 ? KIT.panel : KIT.pocket)
        : KIT.jersey,
    }, mat.body)
    const back = torso.mesh.geometry.getAttribute('position')
    for (let i = 0; i < back.count; i++) {
      const y = back.getY(i), z = back.getZ(i)
      if (z < -0.04 && y > waist + 0.025 && y < waist + 0.12) {
        const bulge = Math.sin(Math.PI * (y - waist - 0.025) / 0.095)
        back.setZ(i, z - 0.007 * bulge)
      }
    }
    torso.mesh.geometry.computeVertexNormals()
    const torsoNormals = torso.mesh.geometry.getAttribute('normal'), seamNormal = new THREE.Vector3(), otherNormal = new THREE.Vector3()
    for (let i = 0; i < back.count; i += 25) {
      seamNormal.fromBufferAttribute(torsoNormals, i).add(otherNormal.fromBufferAttribute(torsoNormals, i + 24)).normalize()
      torsoNormals.setXYZ(i, seamNormal.x, seamNormal.y, seamNormal.z)
      torsoNormals.setXYZ(i + 24, seamNormal.x, seamNormal.y, seamNormal.z)
    }
    this.torsoBones = torso.bones
    this.addSkinned(torso)

    // Neck and head (helmet, glasses) ride along with the shoulders.
    // Neck, in the head's material: the cropped hair continues down its upper back to the nape.
    // It is placed along its axis without twist, so its local -z is the back of the neck.
    const neckGeo = lathe([[0.058, 0], [0.057, 0.06], [0.056, 0.1], [0.0555, 0.13], [0.055, 0.16], [0.054, 0.2], [0.052, 0.35], [0.05, 0.5], [0.046, 0.72], [0.042, 1]], 24)
    const np = neckGeo.getAttribute('position'), neckHair = new Float32Array(np.count), neckColor = new Float32Array(np.count * 3)
    for (let i = 0; i < np.count; i++) {
      const x = np.getX(i), z = np.getZ(i), r = Math.hypot(x, z) || 1
      // Behind, the helmet covers all but the lowest fifth of it: the hairline sits in that band.
      const h = smoothstep(0.05, 0.11, np.getY(i) + 0.012 * Math.sin(9 * Math.atan2(x, z))) * smoothstep(0.35, -0.35, z / r)
      neckHair[i] = h
      KIT.skin.clone().lerp(HAIR_COLOR, 0.92 * h).toArray(neckColor, i * 3)
      // A slimmer throat: the front flattened to four fifths, the back left round.
      np.setZ(i, z * (0.9 - 0.1 * z / r))
    }
    neckGeo.computeVertexNormals()
    // The lathe's seam runs down the throat: share its normals so no line shows.
    const neckNormals = neckGeo.getAttribute('normal'), rows = np.count / 25, throatSeam = new THREE.Vector3()
    for (let j = 0; j < rows; j++) {
      throatSeam.fromBufferAttribute(neckNormals, j).add(tmp.fromBufferAttribute(neckNormals, 24 * rows + j)).normalize()
      neckNormals.setXYZ(j, throatSeam.x, throatSeam.y, throatSeam.z); neckNormals.setXYZ(24 * rows + j, throatSeam.x, throatSeam.y, throatSeam.z)
    }
    neckGeo.setAttribute('hair', new THREE.BufferAttribute(neckHair, 1))
    neckGeo.setAttribute('face', new THREE.BufferAttribute(new Float32Array(neckHair.length * 2), 2))
    neckGeo.setAttribute('color', new THREE.BufferAttribute(neckColor, 3))
    this.neck = new THREE.Mesh(neckGeo, mat.head)
    const head = new THREE.Mesh(riderHead(KIT.skin), mat.head)
    head.name = 'rider-head'
    this.head.add(head, buildHelmet(mat), buildEyewear(mat))
    this.body.add(this.neck, this.head)

    // Arms: long aero sleeve with a contrast cuff and bare forearm, ending inside the hand.
    const sleeveEnd = 0.225
    const cuff = sleeveEnd - 0.025
    const wrist = UPPER_ARM + FOREARM - HAND_REACH
    for (const side of [-1, 1]) {
      const arm = skinnedTube({
        lengths: [UPPER_ARM, FOREARM + 0.05],
        // Starts inside the torso: the top of the sleeve is a rounded shoulder, not a cap at the joint.
        profile: [[-0.05, 0, 0], [-0.04, 0.038, 0.042], [-0.015, 0.054, 0.056], [0.06, 0.055, 0.053], [0.2, 0.047, 0.046], [UPPER_ARM, 0.039, 0.037],
          [0.36, 0.042, 0.04], [wrist, 0.026, 0.021], [wrist + 0.01, 0.022, 0.017], [wrist + 0.016, 0, 0]],
        breaks: [cuff, sleeveEnd],
        zone: 1,
        segs: 32,
        // Bone +z is the biceps side. Deltoid, biceps, triceps, the point of the elbow, and the
        // forearm full below the elbow, most on its outer side.
        shape: (s, cx, cz) => {
          const d = (lat: number, front: number, p = 1) => Math.max(0, cx * side * lat + cz * front) ** p
          return 1 + 0.12 * bump(s, 0.03, 0.05) * d(1, 0) + 0.1 * bump(s, 0.16, 0.06) * d(0, 1, 1.5)
            + 0.08 * bump(s, 0.13, 0.07) * d(0, -1) + 0.07 * bump(s, UPPER_ARM, 0.02) * d(0, -1, 3)
            + 0.14 * bump(s, 0.35, 0.045) * d(0.7, 0.7, 0.8) + 0.08 * bump(s, 0.36, 0.05)
        },
        fabric: s => s < sleeveEnd ? 1 : 0,
        color: (s) => (s < cuff ? KIT.jersey : s < sleeveEnd ? KIT.collar : KIT.skin),
      }, mat.body)
      this.addSkinned(arm)
      // Hands, placed at the wrist every frame: open on the hoods and tops, a fist round the drop bar
      // or the bottle. One shows at a time.
      const hands = {} as Record<HandShape, THREE.Mesh>
      for (const shape of ['hood', 'bar', 'bottle'] as const) {
        hands[shape] = new THREE.Mesh(riderHand(side, KIT.skin, shape), mat.head)
        hands[shape].name = 'rider-hand'
        hands[shape].visible = shape === 'hood'
        this.body.add(hands[shape])
      }
      this.arms.push({ side, bones: arm.bones, from: 'hoods', to: 'hoods', t: 1, hands, fore: new THREE.Vector3(0, -0.55, 0.835) })
    }

    // Legs: bibs to just above the knee with a gripper band, bare skin, white socks.
    const gripper = 0.355
    const bibsEnd = 0.38
    const sockStart = 0.76
    for (const side of [-1, 1]) {
      const leg = skinnedTube({
        lengths: [THIGH, SHIN + 0.03],
        // Starts inside the pelvis: the top of the thigh rounds into the seat of the bibs.
        // It ends below the ankle, inside the shoe.
        profile: [[-0.06, 0, 0], [-0.048, 0.05, 0.055], [-0.015, 0.068, 0.074], [0.06, 0.072, 0.078], [0.2, 0.066, 0.071], [0.34, 0.056, 0.058],
          [0.42, 0.048, 0.05], [THIGH, 0.046, 0.05], [0.5, 0.046, 0.049], [0.6, 0.045, 0.048], [0.72, 0.036, 0.038], [0.82, 0.031, 0.032],
          [0.9, 0.03, 0.031], [0.935, 0.03, 0.031], [0.955, 0, 0]],
        breaks: [gripper, bibsEnd, sockStart],
        zone: 2,
        segs: 32,
        // Bone +z is the back of the leg, +x (times side) its outside.
        shape: (s, cx, cz) => {
          const d = (lat: number, back: number, p = 1) => Math.max(0, cx * side * lat + cz * back) ** p
          return 1
            // Thigh: vastus lateralis, rectus femoris, the teardrop above the inside of the knee,
            // hamstrings, and the groove of the IT band between them on the outside.
            + 0.1 * bump(s, 0.2, 0.1) * d(0.8, -0.6) + 0.07 * bump(s, 0.18, 0.12) * d(0, -1, 2)
            + 0.18 * bump(s, 0.37, 0.045) * d(-0.75, -0.66) + 0.07 * bump(s, 0.2, 0.1) * d(0, 1)
            - 0.05 * bump(s, 0.25, 0.12) * d(0.7, 0.7, 6)
            // Knee: kneecap in front, a hollow behind.
            + 0.1 * bump(s, 0.455, 0.022) * d(0, -1, 2) - 0.07 * bump(s, 0.45, 0.03) * d(0, 1, 2)
            // Shin: the calf's two heads (the inner one bigger and lower) with a groove between,
            // tibialis on the outer front, the flat inner face of the tibia.
            + 0.3 * bump(s, 0.57, 0.055) * d(-0.5, 0.87, 1.2) + 0.22 * bump(s, 0.55, 0.05) * d(0.5, 0.87, 1.2)
            - 0.05 * bump(s, 0.58, 0.06) * d(0, 1, 8) + 0.08 * bump(s, 0.58, 0.07) * d(0.6, -0.8, 2)
            - 0.06 * bump(s, 0.65, 0.12) * d(-0.6, -0.8, 2)
        },
        fabric: s => s < bibsEnd || s >= sockStart ? 1 : 0,
        color: (s, _cx, cz) => s < gripper ? KIT.bibs : s < bibsEnd ? KIT.gripper
          : s < sockStart ? KIT.skin.clone().lerp(FLUSH, 0.3 * bump(s, 0.455, 0.03) * Math.max(0, -cz)) : KIT.sock,
      }, mat.body)
      // Shoe: turned with the foot on the pedal every frame; the leg ends inside its collar.
      const shoe = new THREE.Mesh(cyclingShoe(), mat.shoe)
      const pedal = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.015, 0.06), mat.dark)
      this.legs.push({ side, bones: leg.bones, shoe, pedal })
      this.addSkinned(leg)
      this.bike.add(shoe, pedal) // clipped in: they rock with the bike
    }
    const moving = new Set<THREE.Object3D>([this.bottle, ...this.legs.flatMap(l => [l.shoe, l.pedal])])
    batchRigid(this.bike, moving)
    batchRigid(this.crank)
    const rigid: THREE.Object3D[] = []
    this.head.traverse(o => { if (o instanceof THREE.Group) rigid.push(o) })
    rigid.reverse().forEach(g => batchRigid(g))
    this.pose()
  }

  private addSkinned({ mesh, bones }: { mesh: THREE.SkinnedMesh; bones: THREE.Bone[] }) {
    this.skeletons.push(mesh.skeleton)
    this.body.add(mesh, ...bones)
  }

  /** Lower-back joint: between hip and shoulders, pushed up and back for a rounded back. */
  private torsoMid(hip: THREE.Vector3, shoulder: THREE.Vector3): THREE.Vector3 {
    const d = shoulder.clone().sub(hip).normalize()
    return hip.clone().lerp(shoulder, 0.45).add(new THREE.Vector3(0, d.z, -d.y).multiplyScalar(0.035))
  }

  /**
   * Modern aero race bike: truncated-aero tube shapes, deep head tube, sloping top tube,
   * dropped seatstays, aero seatpost, one-piece bar/stem with flat wing tops, deep carbon
   * wheels, disc rotors and a 2x drivetrain. Satin carbon with a few gold accents.
   */
  private buildBike(mat: Record<string, THREE.Material>) {
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
    for (const [z, depth] of [[-0.5, 0.06], [0.5, 0.05]]) {
      const wheel = new THREE.Group()
      wheel.position.set(0, WHEEL_R, z)
      const tyre = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_R - 0.014, 0.014, 10, 56), mat.tyre)
      // Deep-section rim: a torus flattened across the wheel (local z is the axle).
      const rim = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_R - 0.028 - depth / 2, depth / 2, 10, 56), mat.rim)
      rim.scale.set(1, 1, 0.013 / (depth / 2))
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.1, 12).rotateX(Math.PI / 2), mat.dark)
      const rotor = new THREE.Mesh(new THREE.RingGeometry(0.056, 0.08, 32), mat.rotor)
      rotor.position.z = 0.045 // rider's left side
      const spokePts: number[] = []
      const spokeEnd = WHEEL_R - 0.028 - depth
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2
        const hubSide = i % 2 ? 0.03 : -0.03
        spokePts.push(Math.cos(a) * 0.02, Math.sin(a) * 0.02, hubSide, Math.cos(a) * spokeEnd, Math.sin(a) * spokeEnd, 0)
      }
      const spokes = new THREE.LineSegments(
        new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(spokePts, 3)),
        mat.spoke,
      )
      const spin = new THREE.Group() // wheel plane is local x-y; turn it into the bike's y-z plane
      spin.rotation.y = Math.PI / 2
      spin.add(tyre, rim, hub, rotor, spokes)
      if (z < 0) {
        const cassette = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.035, 20).rotateX(Math.PI / 2), mat.rotor)
        cassette.position.z = -0.03 // drive side (rider's right)
        spin.add(cassette)
      }
      wheel.add(spin)
      this.wheels.push(wheel)
      this.bike.add(wheel)
    }

    const seatTop = v(0, 0.84, -0.14)
    const headTop = v(0, 0.9, 0.43)
    const headBottom = v(0, 0.73, 0.475)
    const saddleTop = v(0, 0.975, -0.195)
    const stays = BB.clone().lerp(seatTop, 0.75) // dropped seatstays meet the seat tube low
    this.bike.add(
      aeroTube(BB, seatTop, 0.036, 0.06, mat.frame), // seat tube
      aeroTube(seatTop.clone().add(v(0, 0, 0.01)), headTop, 0.032, 0.042, mat.frame), // sloping top tube
      aeroTube(BB, headBottom, 0.05, 0.075, mat.frame), // sculpted down tube
      aeroTube(headBottom.clone().add(v(0, -0.03, 0.004)), headTop.clone().add(v(0, 0.02, 0)), 0.042, 0.085, mat.frame), // deep head tube
      aeroTube(seatTop, saddleTop, 0.02, 0.045, mat.frame), // aero seatpost
      aeroTube(BB.clone().add(v(0, -0.02, 0)), BB.clone().add(v(0, 0.02, 0)), 0.09, 0.08, mat.frame), // BB shell
    )
    // Gold accent bands on the seat cluster and top of the head tube.
    for (const [p, w, d] of [[seatTop, 0.04, 0.064], [headTop, 0.046, 0.089]] as const) {
      this.bike.add(aeroTube(p.clone().add(v(0, -0.012, 0)), p.clone().add(v(0, -0.002, 0)), w, d, mat.gold))
    }
    for (const side of [-1, 1]) {
      const rearAxle = v(0.06 * side, WHEEL_R, -0.5)
      this.bike.add(
        aeroTube(rearAxle, BB.clone().setX(0.035 * side), 0.016, 0.03, mat.frame), // chainstay
        aeroTube(rearAxle, stays.clone().setX(0.014 * side), 0.012, 0.02, mat.frame), // dropped seatstay
        aeroTube(v(0.05 * side, WHEEL_R, 0.5), headBottom.clone().add(v(0.03 * side, 0.01, 0)), 0.016, 0.042, mat.frame), // fork blade
      )
    }
    this.bike.add(aeroTube(headBottom.clone().add(v(0, -0.02, 0)), headBottom.clone().add(v(0, 0.02, 0)), 0.09, 0.07, mat.frame)) // fork crown

    // Bottle on the down tube.
    const downTube = headBottom.clone().sub(BB).normalize()
    const bottle = new THREE.Mesh(new THREE.CapsuleGeometry(0.034, 0.13, 4, 12), mat.bottle)
    bottle.quaternion.setFromUnitVectors(Y, downTube)
    bottle.position.copy(BB).lerp(headBottom, 0.45).add(new THREE.Vector3(0, downTube.z, -downTube.y).multiplyScalar(0.06))
    this.bike.add(bottle)
    this.bottle = bottle
    this.cagePos.copy(bottle.position)
    this.cageQuat.copy(bottle.quaternion)

    // Short-nosed saddle on the aero post.
    const saddle = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 10), mat.dark)
    saddle.scale.set(0.07, 0.02, 0.125)
    saddle.position.set(0, 0.985, -0.18)
    this.bike.add(saddle)

    // One-piece cockpit: aero stem, flat wing-shaped tops, compact drops and hoods.
    const barCentre = v(0, 0.955, 0.53)
    this.bike.add(aeroTube(headTop.clone().add(v(0, 0.015, 0)), barCentre, 0.032, 0.03, mat.frame))
    const tops = new THREE.Mesh(new THREE.CapsuleGeometry(0.013, HOOD_X * 1.8, 4, 12).rotateZ(Math.PI / 2).scale(1, 0.5, 2.1), mat.frame)
    tops.position.copy(barCentre).add(v(0, 0, 0.02))
    this.bike.add(tops)
    for (const side of [-1, 1]) {
      const x = HOOD_X * side
      const flare = 0.02 * side
      const curve = new THREE.CatmullRomCurve3([
        v(x * 0.85, 0.955, 0.55), v(x, 0.955, 0.565), v(x, 0.955, 0.59),
        v(x + flare * 0.5, 0.9, 0.63), v(x + flare, 0.845, 0.605), v(x + flare, 0.845, 0.535),
      ])
      this.bike.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.012, 8), mat.frame))
      const hood = new THREE.Mesh(new THREE.CapsuleGeometry(0.017, 0.055, 4, 8).rotateX(Math.PI / 2), mat.dark)
      hood.position.set(x, 0.972, 0.58)
      this.bike.add(hood)
      // Brake lever blade hanging from the front of the hood, under the rider's fingers.
      const lever = new THREE.CatmullRomCurve3([v(x, 0.968, 0.612), v(x, 0.94, 0.628), v(x + 0.005 * side, 0.9, 0.632), v(x + 0.012 * side, 0.862, 0.618)])
      this.bike.add(new THREE.Mesh(new THREE.TubeGeometry(lever, 12, 0.0055, 6), mat.dark))
    }

    // Crankset: two chainrings with a power-meter spider, dark crank arms.
    this.crank.position.copy(BB)
    for (const [r, x] of [[0.105, -0.07], [0.085, -0.064]]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.006, 6, 40).rotateY(Math.PI / 2), mat.dark)
      ring.position.x = x
      this.crank.add(ring)
    }
    const spider = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 16).rotateZ(Math.PI / 2), mat.dark)
    spider.position.x = -0.066
    this.crank.add(spider)
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.014, CRANK_R, 0.028).translate(0, CRANK_R / 2, 0), mat.dark)
      arm.position.x = 0.085 * side
      if (side < 0) arm.rotation.x = Math.PI // left arm opposite the right one
      this.crank.add(arm)
    }
    this.bike.add(this.crank)

    // Chain (big ring to cassette) and rear derailleur on the drive side.
    const chainX = -0.07
    const chainPts = [
      v(chainX, BB.y + 0.105, BB.z), v(chainX, WHEEL_R + 0.05, -0.5),
      v(chainX, BB.y - 0.105, BB.z), v(chainX, WHEEL_R - 0.09, -0.49),
    ].flatMap((p) => [p.x, p.y, p.z])
    this.bike.add(new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(chainPts, 3)), mat.chain,
    ))
    const derailleur = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.09, 0.04), mat.dark)
    derailleur.position.set(chainX, WHEEL_R - 0.05, -0.49)
    derailleur.rotation.x = -0.3
    this.bike.add(derailleur)
  }

  setEnvironment(texture: THREE.Texture, intensity = 0.65) {
    this.group.traverse(o => {
      if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial)) return
      this.environmentMaterials.add(o.material)
      o.material.envMap = texture
      o.material.envMapIntensity = intensity
      o.material.needsUpdate = true
    })
  }

  setEnvironmentIntensity(intensity: number) {
    for (const material of this.environmentMaterials) material.envMapIntensity = intensity
  }

  /** Mounts an object on the bike (it leans and rocks with it), e.g. the lights. */
  attach(object: THREE.Object3D) {
    this.bike.add(object)
  }

  /** 0 seated .. 1 out of the saddle. */
  private get standing(): number {
    return Math.max(0, Math.min(1, this.stand.x))
  }

  /** Takes a drink from the bottle now (unless already drinking). */
  drink() {
    if (this.drinkS < 0) this.drinkS = 0
  }

  get drinking(): boolean {
    return this.drinkS >= 0
  }

  /**
   * `leanRad` > 0 leans bike and rider to the left (into a left-hand corner). `standing`: out of
   * the saddle or not, when the caller knows (the rider's own power and cadence); without it the
   * avatar stands on steep, slow pitches. `effort`: power / FTP, when known; it sets how much
   * the upper body works and how fast the rider breathes.
   */
  update(dtS: number, speedMs: number, cadenceRpm: number, gradientPercent = 0, leanRad = 0, standing?: boolean, effort?: number) {
    this.lean = leanRad
    this.timeS += dtS
    this.wheelAngle += (speedMs / WHEEL_R) * dtS
    for (const w of this.wheels) w.rotation.x = this.wheelAngle
    this.turnCranks(dtS, speedMs, cadenceRpm, leanRad)

    const pedalling = cadenceRpm > 20 && speedMs > 0.5
    const want = standing ?? (pedalling && (gradientPercent >= 10 ? cadenceRpm < 75 : this.standing > 0.5 && gradientPercent >= 8 && cadenceRpm < 80))
    // A rider gets up as a pedal comes over the top, to stand on its downstroke.
    const pastTop = ((this.crankAngle % Math.PI) + Math.PI) % Math.PI
    if (!want) this.standTarget = false
    else if (!this.standTarget && (cadenceRpm < 30 || (pastTop > 0.15 && pastTop < 0.9))) this.standTarget = true
    this.stand.step(this.standTarget ? 1 : 0, dtS, this.standTarget ? 7 : 6)

    const effortNow = cadenceRpm < 1 ? 0 : effort ?? Math.max(0.3, Math.min(1.2, 0.55 + 0.05 * gradientPercent))
    const k = 1 - Math.exp(-dtS / 1.5)
    this.effort += (effortNow - this.effort) * k
    const torqueNow = cadenceRpm < 1 ? 0 : smoothstep(0.6, 1.4, (effortNow * 85) / Math.max(40, cadenceRpm))
    this.torque += (torqueNow - this.torque) * k
    this.breathPhase += dtS * 2 * Math.PI * ((16 + 22 * Math.min(1.3, this.effort) / 1.3) / 60)
    const tuck = cadenceRpm < 1 && speedMs > 13 && gradientPercent < -3 && this.grip === 'drops'
    this.tuck.step(tuck ? 1 : 0, dtS, 3)

    // Drink every few minutes of riding, when seated on the hoods and not cornering.
    if (this.drinkS >= 0) {
      this.drinkS += dtS
      if (this.drinkS >= DRINK.done) {
        this.drinkS = -1
        this.nextDrinkS = DRINK_EVERY_S[0] + Math.random() * (DRINK_EVERY_S[1] - DRINK_EVERY_S[0])
      }
    } else if (speedMs > 2) {
      this.nextDrinkS -= dtS
      const onHoods = this.arms.every((a) => a.t >= 1 && a.to === 'hoods')
      if (this.nextDrinkS <= 0 && this.standing < 0.05 && !this.standTarget && onHoods && Math.abs(leanRad) < 0.1) this.drink()
    }
    this.moveHands(dtS, speedMs, gradientPercent, cadenceRpm < 1)
    this.moveHead(dtS, speedMs)
    this.pose()
  }

  /** Cranks turn at the ridden cadence; freewheeling, the rider parks them level (outside pedal down in a corner). */
  private turnCranks(dtS: number, speedMs: number, cadenceRpm: number, leanRad: number) {
    const spin = (cadenceRpm / 60) * Math.PI * 2
    if (cadenceRpm >= 1 || speedMs < 0.5) {
      this.crankAngle += spin * dtS
      this.crank0.x = this.crankAngle
      this.crank0.v = spin
    } else {
      // Level: the +x crank forward or back. Cornering: the outside crank down (+x crank at the
      // top in a left-hand corner).
      const a = this.crankAngle
      const base = Math.abs(leanRad) > 0.15 ? (leanRad > 0 ? 0 : Math.PI) : Math.PI / 2
      const period = Math.abs(leanRad) > 0.15 ? 2 * Math.PI : Math.PI
      const target = base + period * Math.round((a - base) / period)
      this.crankAngle = this.crank0.step(target, dtS, 5)
    }
    this.crank.rotation.x = this.crankAngle
  }

  /** Where the hands go: drops when fast or descending, tops on slow seated climbs, hoods otherwise. */
  private chooseGrip(speedMs: number, gradientPercent: number, coasting: boolean): Grip {
    if (this.standTarget || this.standing > 0.1) return 'hoods'
    const inDrops = this.grip === 'drops'
    if (speedMs > (inDrops ? 10.5 : 12.5) || (gradientPercent < (inDrops ? -2 : -3.5) && speedMs > 9)) return 'drops'
    const onTops = this.grip === 'tops'
    if (!coasting && gradientPercent > (onTops ? 3.5 : 5) && speedMs < (onTops ? 7 : 5.5)) return 'tops'
    return 'hoods'
  }

  /** Changes grip one hand at a time: the +x hand first, the other once it has nearly arrived. */
  private moveHands(dtS: number, speedMs: number, gradientPercent: number, coasting: boolean) {
    this.gripHeldS += dtS
    const settled = this.arms.every((a) => a.t >= 1)
    const want = this.chooseGrip(speedMs, gradientPercent, coasting)
    const urgent = want === 'hoods' && this.standTarget
    if (settled && this.drinkS < 0 && want !== this.grip && (this.gripHeldS >= GRIP_HOLD_S || urgent)) {
      this.grip = want
      this.gripHeldS = 0
      for (const a of this.arms) a.to = want
      this.arms.find((a) => a.side > 0)!.t = 0
    }
    const [first, second] = [...this.arms].sort((a, b) => b.side - a.side)
    const speed = dtS / (GRIP_MOVE_S * (urgent ? 0.6 : 1))
    if (first.t < 1) first.t = Math.min(1, first.t + speed)
    if (second.to !== second.from && second.t >= 1 && first.t > 0.7) second.t = 0
    else if (second.t < 1) second.t = Math.min(1, second.t + speed)
    for (const a of this.arms) if (a.t >= 1) a.from = a.to
  }

  /** Hand position on the bars (bike frame), lifted a little in an arc while it moves. */
  private handSpot(arm: Arm): THREE.Vector3 {
    const e = smoothstep(0, 1, arm.t)
    return gripSpot(arm.from, arm.side).lerp(gripSpot(arm.to, arm.side), e).add(new THREE.Vector3(0, 0.05 * Math.sin(Math.PI * arm.t), -0.02 * Math.sin(Math.PI * arm.t)))
  }

  /** Share of the hands on `g` (0..1), easing as they move. */
  private gripShare(g: Grip): number {
    let w = 0
    for (const a of this.arms) {
      const e = smoothstep(0, 1, a.t)
      w += (a.from === g ? 1 - e : 0) + (a.to === g ? e : 0)
    }
    return w / this.arms.length
  }

  /**
   * The head keeps its gaze down the road, looks into corners and, riding along calmly, now and
   * then glances at the bike computer, to the side or back over a shoulder.
   */
  private moveHead(dtS: number, speedMs: number) {
    const calm = this.drinkS < 0 && this.standing < 0.3 && Math.abs(this.lean) < 0.08 && speedMs > 1
    if (this.glance) {
      this.glance.leftS -= dtS
      if (this.glance.leftS <= 0 || !calm) this.glance = null
    } else if ((this.nextGlanceS -= dtS) <= 0) {
      this.nextGlanceS = rand(...GLANCE_EVERY_S)
      const side = Math.random() < 0.5 ? -1 : 1
      const r = Math.random()
      if (calm) {
        this.glance = r < 0.5 ? { yaw: rand(-0.04, 0.04), pitch: rand(0.4, 0.5), leftS: rand(0.6, 1.2) } // bike computer
          : r < 0.88 ? { yaw: side * rand(0.3, 0.6), pitch: rand(-0.06, 0.06), leftS: rand(0.9, 2.2) } // the verge
          : { yaw: side * rand(0.9, 1.05), pitch: -0.05, leftS: rand(0.5, 0.8) } // over the shoulder
      }
    }
    const t = this.timeS
    const g = this.glance
    const quiet = 1 - 0.6 * this.standing // out of the saddle the head is held steadier
    this.headYaw.step((g?.yaw ?? 0) + this.lean * 0.8 + 0.035 * quiet * drift(t, 0.3), dtS, g ? 11 : 8)
    this.headPitch.step(GAZE_PITCH + (g?.pitch ?? 0) - 0.04 * this.standing + 0.12 * this.tuck.x + 0.025 * quiet * drift(t, 1.7), dtS, g ? 12 : 8)
    // The head stays nearer upright than the leaning bike.
    this.headRoll.step(this.lean * 0.5 + 0.02 * quiet * drift(t, 4.1), dtS, 6)
  }

  /**
   * Right hand target while drinking (body frame), how far the shoulders dip towards the bottle
   * (0..1), how far the head is tipped back (0..1) and the bottle in hand (null: in its cage).
   */
  private drinkPose(head: THREE.Vector3, hood: THREE.Vector3): { hand: THREE.Vector3; dip: number; tilt: number; bottle: THREE.Quaternion | null } {
    const t = this.drinkS
    const { reach, lift, drink, lower, done } = DRINK
    const cageAxis = Y.clone().applyQuaternion(this.cageQuat)
    const grab = this.cagePos.clone().addScaledVector(cageAxis, BOTTLE_GRIP).applyQuaternion(this.sway)
    const sip = head.clone().add(MOUTH).addScaledVector(SIP_DIR, -(0.1 - BOTTLE_GRIP))
    const hand = t < reach ? hood.clone().lerp(grab, smoothstep(0, reach, t))
      : t < lift ? grab.clone().lerp(sip, smoothstep(reach, lift, t))
      : t < drink ? sip
      : t < lower ? sip.clone().lerp(grab, smoothstep(drink, lower, t))
      : grab.clone().lerp(hood, smoothstep(lower, done, t))
    // Shoulders dip while the hand is down at the cage.
    const dip = smoothstep(0, reach, t) * (1 - smoothstep(reach, lift, t)) + smoothstep(drink, lower, t) * (1 - smoothstep(lower, done, t))
    const up = smoothstep(reach, lift, t) * (1 - smoothstep(drink, lower, t))
    const tilt = smoothstep(lift - 0.4, lift + 0.2, t) * (1 - smoothstep(drink - 0.2, drink + 0.4, t))
    const holding = t >= reach && t < lower
    return { hand, dip, tilt, bottle: holding ? this.cageQuat.clone().slerp(this.sipQuat, up) : null }
  }

  private pose() {
    const a = this.crankAngle
    const st = this.standing
    const seated = 1 - st
    const push = Math.sin(a) // > 0 while the +x leg pushes down, < 0 for the other one
    const torque = this.torque
    // Seated upper-body work: a little even spinning easily, most when grinding; never quite the
    // same from one stroke to the next. It follows the pedal force a little late.
    const work = seated * (0.15 + 0.85 * torque) * (1 + 0.25 * drift(this.timeS, 5.3))
    const pushLate = Math.sin(a - PUSH_LAG)

    // Out of the saddle the bike rocks under the rider, away from the pushing leg, furthest just
    // past the middle of the downstroke; seated it barely moves. The rider's body does not rock
    // with it: only the hands and feet, which hold the bike, follow.
    const swayAngle = st * (STAND_SWAY[0] + STAND_SWAY[1] * torque) * Math.sin(a - 0.25) + seated * 0.012 * torque * push
    this.bike.rotation.z = swayAngle
    this.sway.setFromAxisAngle(Z, swayAngle)
    // Rolling about the tyre contact line (y = 0); +x is the rider's left, so a left lean is -z.
    this.body.rotation.z = -this.lean

    // Hips: still on the saddle, the pelvis rolling a touch towards the leg reaching the bottom;
    // standing, they move over the pushing pedal and drop onto each downstroke. Seated and pushing
    // hard, on the nose of the saddle.
    const bob = st * STAND_BOB * Math.cos(2 * (a - 0.3))
    const hip = HIP.clone().addScaledVector(STAND_HIP, st)
    hip.x = 0.001 * work * pushLate + 0.02 * push * st
    const pelvis = new THREE.Vector3(1, -SEAT_PELVIS_ROLL * work * pushLate, 0).normalize()
    hip.y += bob
    hip.z += 0.025 * smoothstep(0.9, 1.25, this.effort) * seated - 0.01 * this.tuck.x

    // Feet: the cleat on the pedal axle, the foot turning through the stroke (bike frame).
    const feet = this.legs.map(({ side }) => {
      const pa = a + (side > 0 ? 0 : Math.PI)
      const axle = new THREE.Vector3(0.125 * side, BB.y + CRANK_R * Math.cos(pa), BB.z + CRANK_R * Math.sin(pa))
      const turn = new THREE.Quaternion().setFromAxisAngle(X, footAngle(pa, st))
      return { axle, turn, ankle: ANKLE_OFFSET.clone().applyQuaternion(turn).add(axle).setX(0.115 * side).applyQuaternion(this.sway) }
    })
    // Never further from a pedal than the leg reaches: the hips settle onto the straight leg.
    this.legs.forEach(({ side }, i) => {
      const ankle = feet[i].ankle
      const flat = Math.hypot(hip.x + HIP_HALF_WIDTH * side - ankle.x, hip.z - ankle.z)
      if (flat < LEG_REACH) hip.y = Math.min(hip.y, ankle.y + Math.sqrt(LEG_REACH ** 2 - flat ** 2))
    })

    // Shoulders: where the hands are on the bars, a little breathing, and the pedalling rhythm:
    // seated, barely a sideways sway and a dip onto each downstroke; standing, they ride up and
    // down with the hips.
    const posture = new THREE.Vector3()
      .addScaledVector(GRIPS.tops.shoulder, this.gripShare('tops'))
      .addScaledVector(GRIPS.drops.shoulder, this.gripShare('drops'))
      .addScaledVector(TUCK_SHOULDER, this.tuck.x)
    const shoulder = SHOULDER.clone().addScaledVector(STAND_SHOULDER, st).add(posture)
    const breath = (0.0015 + 0.003 * Math.min(1.3, this.effort)) * Math.sin(this.breathPhase)
    const rock = new THREE.Vector3(-SEAT_SHOULDER_SHIFT * work * pushLate, -SEAT_SHOULDER_PULSE * work * pushLate ** 2 + 0.4 * bob, 0)
    shoulder.add(rock)
    // The back does not shorten: wherever the hips go, the shoulders stay as far from them.
    shoulder.sub(hip).setLength(TORSO).add(hip)
    shoulder.y += breath
    const hoodRest = (side: number) => this.handSpot(this.arms.find((x) => x.side === side)!).applyQuaternion(this.sway)
    const drink = this.drinkS >= 0 ? this.drinkPose(shoulder.clone().add(HEAD).sub(SHOULDER), hoodRest(-1)) : null
    // Reaching for the bottle: shoulders down, the right one lowest.
    const dip = drink?.dip ?? 0
    shoulder.y -= DRINK_DIP * dip
    // Shoulder line: seated, the pushing side dips and comes forward a little; standing, it tilts
    // with only part of the bike's rock (the arms take the rest).
    const rollAngle = -SEAT_SHOULDER_ROLL * work * pushLate + 0.3 * swayAngle * st + 0.6 * dip
    const twist = SEAT_SHOULDER_TWIST * work * pushLate
    const roll = new THREE.Vector3(1, rollAngle, twist).normalize()
    const mid = this.torsoMid(hip, shoulder)
    const [lower, upper] = this.torsoBones
    orient(lower, hip, mid, pelvis)
    orient(upper, mid, shoulder, roll)

    // Head: carried by the shoulders but held steadier than them, turned by the gaze.
    const headPos = shoulder.clone().add(HEAD).sub(SHOULDER).addScaledVector(rock, -0.6)
    headPos.y -= 0.03 * this.tuck.x
    this.head.position.copy(headPos)
    this.head.rotation.set(this.headPitch.x - DRINK_HEAD_TILT * (drink?.tilt ?? 0) - DRINK_EYES_UP * dip, this.headYaw.x, this.headRoll.x, 'YXZ')
    placeTube(this.neck, shoulder.clone().add(new THREE.Vector3(0, 0.02, 0.01)), headPos)

    // Arms: from the shoulders to the hands on the bars (the right one may be drinking).
    for (const arm of this.arms) {
      const { side, bones } = arm
      const s = shoulder.clone().addScaledVector(roll, SHOULDER_HALF_WIDTH * side).add(new THREE.Vector3(0, -0.055, -0.01))
      const hand = side < 0 && drink ? drink.hand.clone() : hoodRest(side)
      // A fist: the forearm reaches to the fist's wrist, placed round the bar or bottle.
      const fist = this.fist(arm, drink)
      const turn = fist && fistTurn(grasp(fist.shape, side).axis, grasp(fist.shape, side).centre, fist.axis, arm.fore)
      if (fist && turn) {
        const wristAt = fist.at.clone().sub(grasp(fist.shape, side).centre.applyQuaternion(turn))
        hand.lerp(wristAt.addScaledVector(arm.fore, HAND_REACH), fist.weight)
      }
      // Out of reach: the hand stops at the end of the straight arm (the bottle goes with it).
      const reach = UPPER_ARM + FOREARM - 1e-3
      if (s.distanceTo(hand) > reach) hand.sub(s).setLength(reach).add(s)
      const elbow = solveJoint(s, hand, UPPER_ARM, FOREARM, new THREE.Vector3(0.5 * side, -1, -0.2))
      orient(bones[0], s, elbow)
      orient(bones[1], elbow, hand)
      arm.fore.copy(hand).sub(elbow).normalize()
      const held = this.poseHand(arm, elbow, fist, turn)
      if (side < 0) this.poseBottle(held ?? hand, drink?.bottle ?? null)
    }

    this.legs.forEach(({ side, bones, shoe, pedal }, i) => {
      const { axle, turn, ankle } = feet[i]
      pedal.position.copy(axle)
      pedal.quaternion.copy(turn)
      shoe.position.copy(axle).setX(0.115 * side)
      shoe.quaternion.copy(turn)
      const legHip = hip.clone().setX(hip.x + HIP_HALF_WIDTH * side)
      const knee = solveJoint(legHip, ankle, THIGH, SHIN, new THREE.Vector3(0.05 * side, 0, 1))
      orient(bones[0], legHip, knee)
      orient(bones[1], knee, ankle)
    })
  }

  /**
   * The fist an arm makes, if any: round the bottle while drinking (closing as the hand reaches the
   * cage, opening once it is back), round the drop bar as the hand settles there.
   */
  private fist(arm: Arm, drink: ReturnType<RiderAvatar['drinkPose']> | null): Fist | null {
    if (arm.side < 0 && drink) {
      const t = this.drinkS, { reach, lower, done } = DRINK
      const weight = smoothstep(0.4 * reach, 0.9 * reach, t) * (1 - smoothstep(lower + 0.05, (lower + done) / 2, t))
      const axis = Y.clone().applyQuaternion(drink.bottle ?? this.sway.clone().multiply(this.cageQuat))
      return weight > 0 ? { shape: 'bottle', weight, at: drink.hand.clone(), axis } : null
    }
    const e = smoothstep(0, 1, arm.t)
    const weight = (arm.from === 'drops' ? 1 - e : 0) + (arm.to === 'drops' ? e : 0)
    if (weight <= 0) return null
    const at = new THREE.Vector3(DROP_BAR.x * arm.side, DROP_BAR.y, DROP_BAR.z).applyQuaternion(this.sway)
    return { shape: 'bar', weight, at, axis: new THREE.Vector3(0, 0, 1).applyQuaternion(this.sway) }
  }

  /**
   * The hand at the wrist: the open hand bent back on the forearm, turning into the fist. Returns
   * where the fist holds its bar or bottle.
   */
  private poseHand(arm: Arm, elbow: THREE.Vector3, fist: Fist | null, turn: THREE.Quaternion | null): THREE.Vector3 | null {
    const wrist = elbow.clone().addScaledVector(arm.fore, FOREARM - HAND_REACH)
    const q = arm.bones[1].quaternion.clone().multiply(WRIST_TURN)
    if (fist && turn) q.slerp(turn, fist.weight)
    const show: HandShape = fist && fist.weight > 0.5 ? fist.shape : 'hood'
    for (const shape of ['hood', 'bar', 'bottle'] as const) {
      const mesh = arm.hands[shape]
      mesh.visible = shape === show
      mesh.position.copy(wrist)
      mesh.quaternion.copy(q)
    }
    return fist ? grasp(fist.shape, arm.side).centre.applyQuaternion(q).add(wrist) : null
  }

  /** The bottle in the right hand (held a little below its cap; body frame) or back in its cage. */
  private poseBottle(hand: THREE.Vector3, held: THREE.Quaternion | null) {
    if (!held) {
      this.bottle.position.copy(this.cagePos)
      this.bottle.quaternion.copy(this.cageQuat)
      return
    }
    // The bottle hangs on the rocking bike: back into the bike's frame.
    const unsway = this.sway.clone().invert()
    this.bottle.quaternion.copy(unsway).multiply(held)
    this.bottle.position.copy(hand).addScaledVector(Y.clone().applyQuaternion(held), -BOTTLE_GRIP).applyQuaternion(unsway)
  }

  dispose() {
    for (const s of this.skeletons) s.dispose()
    const materials = new Set<THREE.Material>(), geometries = new Set<THREE.BufferGeometry>()
    this.group.traverse(o => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
        geometries.add(o.geometry)
        for (const m of [o.material].flat()) materials.add(m)
      }
    })
    geometries.forEach(g => g.dispose())
    for (const m of materials) {
      if (m instanceof THREE.MeshStandardMaterial) m.normalMap?.dispose()
      m.dispose()
    }
  }
}
