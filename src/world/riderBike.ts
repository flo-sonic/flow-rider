import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { surfaceNets } from './riderHand'

// The rider's bike: a white carbon race frame with black finishing kit. The frame, fork, seatpost,
// cockpit, hoods, saddle and rear derailleur are sculpted as signed distance fields and meshed with
// surface nets, so the tubes flow into each other like a moulded frame; the wheels are lathed, the
// chainrings and cranks extruded. No logos or wordmarks.
// Bike frame: +z forward, +y up, +x to the rider's left (the drive side is -x). Metres.

export const WHEEL_R = 0.34
export const CRANK_R = 0.17
export const BB = new THREE.Vector3(0, 0.3, 0)
export const HOOD_X = 0.185 // narrow, modern bar width at the hoods
export const REAR_AXLE_Z = -0.41 // 410 mm chainstays
export const FRONT_AXLE_Z = 0.61 // the fork rakes the front wheel well ahead of the head tube

type T3 = readonly [number, number, number]
type Field = (x: number, y: number, z: number) => number

const add = (p: T3, q: T3, s = 1): T3 => [p[0] + q[0] * s, p[1] + q[1] * s, p[2] + q[2] * s]
const dot = (p: T3, q: T3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
const len = (p: T3) => Math.sqrt(dot(p, p))
const norm = (p: T3): T3 => add([0, 0, 0], p, 1 / len(p))
const cross = (p: T3, q: T3): T3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]
const lerp3 = (p: T3, q: T3, t: number) => add(p, add(q, p, -1), t)
const X3: T3 = [1, 0, 0], Y3: T3 = [0, 1, 0], Z3: T3 = [0, 0, 1]

const smin = (a: number, b: number, k: number) => {
  const gap = a > b ? a - b : b - a
  if (gap >= k) return a < b ? a : b
  const h = (k - gap) / k
  return (a < b ? a : b) - h * h * k * 0.25
}
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k)
const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * A tube from a to b with an elliptical section: half-width `w` along `side` (made square to the
 * axis), half-depth `d` across it, both tapering from a to b. Ends are rounded, or cut flat.
 */
/** Packed in one array (one element kind keeps the field fast): a, e, u, v, lo, hi, w0 w1 d0 d1, length, flat ends. */
type Tube = Float64Array

function tube(a: T3, b: T3, w: [number, number], d: [number, number], opt: { side?: T3; flat?: [boolean, boolean] } = {}): Tube {
  const length = len(add(b, a, -1)), e = norm(add(b, a, -1)), side = opt.side ?? X3
  const u = norm(add(side, e, -dot(side, e))), r = Math.max(...w, ...d), [flatA, flatB] = opt.flat ?? [false, false]
  const lo = [0, 1, 2].map(k => Math.min(a[k], b[k]) - r), hi = [0, 1, 2].map(k => Math.max(a[k], b[k]) + r)
  return Float64Array.from([...a, ...e, ...u, ...cross(e, u), ...lo, ...hi, ...w, ...d, length, +flatA, +flatB])
}

function tubeSdf(x: number, y: number, z: number, t: Tube): number {
  // Far from its bounding box, the distance to the box is enough: past the widest blend (k ≤ 0.05)
  // the exact value changes nothing.
  const bx = t[12] - x > 0 ? t[12] - x : x - t[15] > 0 ? x - t[15] : 0
  const by = t[13] - y > 0 ? t[13] - y : y - t[16] > 0 ? y - t[16] : 0
  const bz = t[14] - z > 0 ? t[14] - z : z - t[17] > 0 ? z - t[17] : 0
  if (bx > 0.06 || by > 0.06 || bz > 0.06) return Math.sqrt(bx * bx + by * by + bz * bz)
  const px = x - t[0], py = y - t[1], pz = z - t[2], L = t[22]
  const s = (px * t[3] + py * t[4] + pz * t[5]) / L
  const sc = s < 0 ? 0 : s > 1 ? 1 : s, along = sc * L
  const qx = px - t[3] * along, qy = py - t[4] * along, qz = pz - t[5] * along
  const W = t[18] + (t[19] - t[18]) * sc, D = t[20] + (t[21] - t[20]) * sc, m = W < D ? W : D
  const pu = (qx * t[6] + qy * t[7] + qz * t[8]) / W, pv = (qx * t[9] + qy * t[10] + qz * t[11]) / D
  let k2 = pu * pu + pv * pv
  const over = (s - sc) * L
  if (over < 0 && t[23]) return Math.max((Math.sqrt(k2) - 1) * m, -over)
  if (over > 0 && t[24]) return Math.max((Math.sqrt(k2) - 1) * m, over)
  if (over !== 0) k2 += (over / m) * (over / m)
  return (Math.sqrt(k2) - 1) * m
}

/** A tube through several points (one segment each), blended at the joints. */
function chain(points: T3[], w: number[], d: number[], opt: { side?: T3 } = {}): Tube[] {
  return points.slice(1).map((p, i) => tube(points[i], p, [w[i], w[i + 1]], [d[i], d[i + 1]], opt))
}
const chainSdf = (x: number, y: number, z: number, tubes: Tube[], k: number) =>
  tubes.reduce((v, t) => smin(v, tubeSdf(x, y, z, t), k), Infinity)

/**
 * Meshes a field: surface nets, each vertex moved onto the surface, normals from the gradient, and
 * optionally a colour darkened where the surface is occluded (in the creases between tubes).
 */
function sdfGeometry(f: Field, lo: T3, hi: T3, cell: number, color?: THREE.Color): THREE.BufferGeometry {
  const { pos, index } = surfaceNets(f, lo, hi, cell)
  const count = pos.length / 3, normals = new Float32Array(count * 3), colors = new Float32Array(count * 3)
  const e = cell * 0.15, c = new THREE.Color()
  const grad = (x: number, y: number, z: number): T3 => {
    const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), d = f(x - e, y + e, z - e), g = f(x + e, y + e, z + e)
    return norm([a - b - d + g || 1e-9, -a - b + d + g, -a + b - d + g])
  }
  for (let i = 0; i < count; i++) {
    let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]
    const n = grad(x, y, z), step = Math.max(-cell / 2, Math.min(cell / 2, f(x, y, z)))
    x -= n[0] * step; y -= n[1] * step; z -= n[2] * step
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z
    normals.set(n, i * 3)
    if (!color) continue
    let occ = 0
    for (let s = 1; s <= 2; s++) {
      const h = 0.006 * s
      occ += (Math.max(0, h - f(x + n[0] * h, y + n[1] * h, z + n[2] * h)) / h) / (2 * s)
    }
    c.copy(color).multiplyScalar(1 - 0.55 * Math.min(1, occ)).toArray(colors, i * 3)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  if (color) g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  g.setIndex(index)
  return g
}

/** Mirror image across x (the other side's hood), its faces turned back outwards. */
function mirrored(geo: THREE.BufferGeometry) {
  const g = geo.clone()
  for (const name of ['position', 'normal']) {
    const a = g.getAttribute(name)
    for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i))
  }
  const idx = g.getIndex()!
  for (let i = 0; i < idx.count; i += 3) { const b = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, b) }
  return g
}

// Frame. Points on the centre plane unless noted.
const HEAD_ANGLE = (73 * Math.PI) / 180
const HEAD_DOWN: T3 = [0, -Math.sin(HEAD_ANGLE), Math.cos(HEAD_ANGLE)] // down the steering axis
const HT_TOP: T3 = [0, 0.908, 0.421]
const HT_BOTTOM = add(HT_TOP, HEAD_DOWN, 0.172)
const BB3: T3 = [0, BB.y, BB.z]
const ST_TOP: T3 = [0, 0.785, -0.142] // the seat tube ends just above the top tube; the post runs on
const SEAT_DIR = norm(add(ST_TOP, BB3, -1))
const STAYS_MEET = lerp3(BB3, ST_TOP, 0.64) // dropped seatstays
const DROPOUT_X = 0.068

const FRAME = {
  down: tube(BB3, add(HT_BOTTOM, HEAD_DOWN, -0.016), [0.026, 0.021], [0.033, 0.026]),
  head: tube(add(HT_BOTTOM, HEAD_DOWN, 0.012), HT_TOP, [0.024, 0.02], [0.031, 0.026], { flat: [true, true] }),
  // Meets the seat tube a few centimetres below its top, which stands up as a short mast.
  top: tube(lerp3(BB3, ST_TOP, 0.94), add(HT_TOP, HEAD_DOWN, 0.028), [0.016, 0.018], [0.0105, 0.0128]),
  // A web under the top tube where it sweeps into the head tube.
  gusset: tube([0, 0.852, 0.335], add(HT_TOP, HEAD_DOWN, 0.07), [0.011, 0.016], [0.005, 0.014]),
  seat: tube(BB3, ST_TOP, [0.02, 0.016], [0.022, 0.0185], { flat: [false, true] }),
  bb: tube([0, BB.y, 0], [0.043, BB.y, 0], [0.024, 0.024], [0.024, 0.024], { side: Y3, flat: [false, true] }),
  chainstay: tube([0.03, 0.296, -0.035], [0.066, WHEEL_R, REAR_AXLE_Z + 0.012], [0.011, 0.0065], [0.017, 0.0095]),
  seatstay: tube([0.066, WHEEL_R + 0.008, REAR_AXLE_Z + 0.008], add(STAYS_MEET, [0.011, 0, -0.012]), [0.0062, 0.0075], [0.0085, 0.011]),
  dropout: tube([DROPOUT_X - 0.007, WHEEL_R, REAR_AXLE_Z], [DROPOUT_X, WHEEL_R, REAR_AXLE_Z], [0.012, 0.012], [0.016, 0.016], { side: Y3, flat: [false, true] }),
  crown: tube(add(HT_BOTTOM, HEAD_DOWN, 0.008), add(HT_BOTTOM, HEAD_DOWN, 0.036), [0.027, 0.038], [0.03, 0.022], { flat: [true, false] }),
  blade: tube(add([0.036, 0, 0], add(HT_BOTTOM, HEAD_DOWN, 0.035)), [0.054, WHEEL_R, FRONT_AXLE_Z], [0.012, 0.0075], [0.022, 0.0125]),
  forkEnd: tube([0.048, WHEEL_R, FRONT_AXLE_Z], [0.058, WHEEL_R, FRONT_AXLE_Z], [0.011, 0.011], [0.014, 0.014], { side: Y3, flat: [false, true] }),
}

/** Frame and fork (left-right symmetric). The seat tube is cut away round the rear tyre. */
export function frameSdf(x: number, y: number, z: number): number {
  const ax = Math.abs(x), F = FRAME
  let d = tubeSdf(ax, y, z, F.down)
  d = smin(d, tubeSdf(ax, y, z, F.head), 0.03)
  d = smin(d, smin(tubeSdf(ax, y, z, F.top), tubeSdf(ax, y, z, F.gusset), 0.025), 0.022)
  const tyre = 0.354 - Math.sqrt((y - WHEEL_R) ** 2 + (z - REAR_AXLE_Z) ** 2)
  d = smin(d, smax(tubeSdf(ax, y, z, F.seat), tyre, 0.008), 0.025)
  d = smin(d, tubeSdf(ax, y, z, F.bb), 0.02)
  d = smin(d, tubeSdf(ax, y, z, F.chainstay), 0.02)
  d = smin(d, tubeSdf(ax, y, z, F.seatstay), 0.014)
  d = smin(d, tubeSdf(ax, y, z, F.dropout), 0.01)
  let fork = smin(tubeSdf(ax, y, z, F.crown), tubeSdf(ax, y, z, F.blade), 0.025)
  fork = smin(fork, tubeSdf(ax, y, z, F.forkEnd), 0.008)
  return smin(d, fork, 0.004)
}

// Black finishing kit.
const POST_TOP: T3 = add(ST_TOP, SEAT_DIR, 0.17)
const SEATPOST = [
  tube(add(ST_TOP, SEAT_DIR, -0.03), POST_TOP, [0.0128, 0.0125], [0.021, 0.02], { flat: [true, false] }),
  tube(add(POST_TOP, [0, 0.004, -0.028]), add(POST_TOP, [0, 0.004, 0.026]), [0.017, 0.017], [0.008, 0.008], { side: X3 }), // rail clamp
]
const seatpostSdf: Field = (x, y, z) => smin(tubeSdf(x, y, z, SEATPOST[0]), tubeSdf(x, y, z, SEATPOST[1]), 0.012)

const BAR_CENTRE: T3 = [0, 0.955, 0.53]
const STEERER_TOP = add(HT_TOP, HEAD_DOWN, -0.03)
const COCKPIT = [
  tube(HT_TOP, add(HT_TOP, HEAD_DOWN, -0.012), [0.0228, 0.0222], [0.031, 0.03], { flat: [true, true] }), // headset cover
  tube(add(HT_TOP, HEAD_DOWN, -0.012), STEERER_TOP, [0.019, 0.019], [0.025, 0.025], { flat: [true, false] }),
  tube(add(STEERER_TOP, [0, -0.004, 0.006]), add(BAR_CENTRE, [0, 0, -0.012]), [0.0185, 0.0165], [0.017, 0.0125]), // stem
]
// Flat, wing-shaped tops: chord along z, thin in y, rounding off where the tape starts.
const TOPS = chain([[0, 0.955, 0.528], [0.11, 0.956, 0.535], [0.155, 0.956, 0.549]], [0.021, 0.018, 0.0128], [0.0085, 0.009, 0.0125], { side: Z3 })
function cockpitSdf(x: number, y: number, z: number): number {
  const ax = Math.abs(x)
  let d = Infinity
  for (const t of COCKPIT) d = smin(d, tubeSdf(ax, y, z, t), 0.01)
  return smin(d, chainSdf(ax, y, z, TOPS, 0.02), 0.022)
}

/** Left hood (x > 0): the body over the bar, a rounded peak in front, the lever blade below it. */
const HOOD = [
  tube([HOOD_X, 0.962, 0.548], [HOOD_X, 0.972, 0.614], [0.0148, 0.0138], [0.0165, 0.0158]),
  tube([HOOD_X, 0.972, 0.612], [HOOD_X, 0.98, 0.624], [0.0115, 0.0095], [0.0105, 0.009]),
]
const LEVER = chain([[HOOD_X, 0.962, 0.626], [HOOD_X, 0.93, 0.636], [HOOD_X + 0.004, 0.895, 0.636], [HOOD_X + 0.012, 0.864, 0.622]],
  [0.0058, 0.0055, 0.005, 0.0045], [0.011, 0.0095, 0.0085, 0.007])
const hoodSdf: Field = (x, y, z) => smin(smin(tubeSdf(x, y, z, HOOD[0]), tubeSdf(x, y, z, HOOD[1]), 0.012), chainSdf(x, y, z, LEVER, 0.008), 0.008)

/** Short-nosed race saddle: a wide flat back, a crowned top, rounded edges, carbon rails. */
const SADDLE = { rear: -0.31, nose: -0.048, top: 1.003 }
const RAILS = chain([[0.021, 0.988, -0.282], [0.024, 0.96, -0.252], [0.022, 0.958, -0.12], [0.012, 0.985, -0.075]], [0.0035, 0.0035, 0.0035, 0.0035], [0.0035, 0.0035, 0.0035, 0.0035])
function saddleSdf(x: number, y: number, z: number): number {
  const L = SADDLE.nose - SADDLE.rear, t = (z - SADDLE.rear) / L, tc = Math.max(0, Math.min(1, t))
  const half = (0.066 - 0.05 * smoothstep(0.3, 0.78, tc)) * Math.sqrt(Math.min(1, tc / 0.1 + 0.2)) * Math.sqrt(Math.min(1, (1 - tc) / 0.03 + 0.4))
  const plan = Math.max(Math.abs(x) - half, Math.max(-t, t - 1) * L)
  const top = SADDLE.top + 0.006 * (1 - smoothstep(0, 0.3, tc)) - 0.005 * smoothstep(0.7, 1, tc) - 0.006 * (x / Math.max(half, 0.01)) ** 2
  const thick = 0.024 - 0.008 * tc
  const shell = smax(plan, Math.abs(y - (top - thick / 2)) - thick / 2, 0.012)
  return smin(shell, chainSdf(Math.abs(x), y, z, RAILS, 0.004), 0.004)
}

/** Electronic rear derailleur on the drive side: knuckle on the hanger, parallelogram, cage. */
export const JOCKEYS = { upper: [-0.42, 0.27] as const, lower: [-0.395, 0.186] as const, r: 0.0263 } // (z, y)
export const CHAIN_X = -0.046
const DERAILLEUR = [
  tube([-0.071, WHEEL_R - 0.002, REAR_AXLE_Z - 0.008], [-0.077, WHEEL_R - 0.018, REAR_AXLE_Z - 0.03], [0.007, 0.009], [0.01, 0.011]), // hanger, knuckle
  tube([-0.08, WHEEL_R - 0.022, REAR_AXLE_Z - 0.078], [-0.076, WHEEL_R - 0.027, REAR_AXLE_Z - 0.02], [0.014, 0.0135], [0.017, 0.015]), // motor body
  tube([-0.074, WHEEL_R - 0.03, REAR_AXLE_Z - 0.025], [-0.064, WHEEL_R - 0.058, REAR_AXLE_Z - 0.008], [0.011, 0.01], [0.012, 0.011]), // to the cage pivot
  tube([CHAIN_X - 0.0075, JOCKEYS.upper[1], JOCKEYS.upper[0]], [CHAIN_X - 0.0075, JOCKEYS.lower[1], JOCKEYS.lower[0]], [0.0028, 0.0028], [0.014, 0.019]), // outer cage plate
]
const derailleurSdf: Field = (x, y, z) => DERAILLEUR.reduce((d, t) => smin(d, tubeSdf(x, y, z, t), 0.012), Infinity)

/** Front derailleur: a slim cage over the big ring, its motor body on the seat tube. */
const FRONT_MECH = [
  tube([-0.026, 0.445, -0.06], [-0.045, 0.418, -0.066], [0.012, 0.01], [0.015, 0.011], { side: X3 }),
  ...chain([[-0.053, 0.4, -0.07], [-0.053, 0.415, -0.042], [-0.053, 0.4215, -0.01]], [0.0025, 0.0025, 0.0025], [0.009, 0.0095, 0.008], { side: X3 }),
]
const frontMechSdf: Field = (x, y, z) => FRONT_MECH.reduce((d, t) => smin(d, tubeSdf(x, y, z, t), 0.01), Infinity)

const built = new Map<string, THREE.BufferGeometry>()
/** Sampling a field takes a while: every rider shares one build of each part (each gets a copy). */
function shared(key: string, build: () => THREE.BufferGeometry) {
  if (!built.has(key)) built.set(key, build())
  return built.get(key)!.clone()
}

const PAINT = new THREE.Color(0xe9e9e6) // gloss white
export const bikeFrame = () => shared('frame', () => sdfGeometry(frameSdf, [-0.085, 0.255, -0.44], [0.085, 0.93, 0.64], 0.005, PAINT))
export const bikeSeatpost = () => shared('seatpost', () => sdfGeometry(seatpostSdf, [-0.03, 0.74, -0.235], [0.03, 0.975, -0.105], 0.0042))
export const bikeCockpit = () => shared('cockpit', () => sdfGeometry(cockpitSdf, [-0.175, 0.875, 0.37], [0.175, 0.985, 0.575], 0.004))
export const bikeSaddle = () => shared('saddle', () => sdfGeometry(saddleSdf, [-0.08, 0.945, -0.325], [0.08, 1.025, -0.035], 0.0045))
export const bikeHood = (side: number) => {
  const left = shared('hood', () => sdfGeometry(hoodSdf, [HOOD_X - 0.025, 0.85, 0.52], [HOOD_X + 0.03, 1.0, 0.66], 0.0032))
  return side > 0 ? left : mirrored(left)
}
export const bikeDerailleur = () => shared('derailleur', () => sdfGeometry(derailleurSdf, [-0.1, 0.15, -0.52], [-0.04, 0.36, -0.36], 0.0032))
export const bikeFrontMech = () => shared('frontMech', () => sdfGeometry(frontMechSdf, [-0.07, 0.38, -0.09], [-0.005, 0.475, 0.01], 0.0032))

/** Drop bar under the tape: from the end of the flat tops forward, round the hood and down into the drops. */
export function barTape(side: number): THREE.BufferGeometry {
  const x = HOOD_X * side, flare = 0.02 * side
  const v = (a: number, b: number, c: number) => new THREE.Vector3(a, b, c)
  const curve = new THREE.CatmullRomCurve3([
    v(x * 0.84, 0.956, 0.549), v(x, 0.955, 0.565), v(x, 0.955, 0.59),
    v(x + flare * 0.5, 0.9, 0.63), v(x + flare, 0.845, 0.605), v(x + flare, 0.845, 0.535),
  ])
  const plug = new THREE.CylinderGeometry(0.0128, 0.0128, 0.004, 16).rotateX(Math.PI / 2).translate(x + flare, 0.845, 0.534)
  return mergeGeometries([new THREE.TubeGeometry(curve, 48, 0.0128, 12), plug])!
}

/** Lathe around the bike's x axis (the axle) from (radius, x) profile points. */
function lathe(profile: [number, number][], segments: number): THREE.BufferGeometry {
  return new THREE.LatheGeometry(profile.map(([r, a]) => new THREE.Vector2(r, a)), segments).rotateZ(-Math.PI / 2)
}

const RIM_R = 0.3112 // bead seat of a 622 mm rim
/** Deep carbon rim: straight sides out of the tyre, a blunt toroidal nose at the spoke bed. */
export function rimGeometry(depth: number): THREE.BufferGeometry {
  return shared(`rim${depth}`, () => {
    const W = 0.0148, side: [number, number][] = []
    for (let i = 0; i <= 14; i++) {
      const s = i / 14
      side.push([RIM_R - depth * s, W * (1 + 0.05 * Math.sin(Math.PI * s)) * Math.sqrt(Math.max(0, 1 - s ** 3))])
    }
    // Counter-clockwise round the section (radius across, axle along), so the faces look outwards.
    const profile: [number, number][] = [[RIM_R - 0.001, 0.011], ...side, ...side.slice(0, -1).reverse().map(([r, w]) => [r, -w] as [number, number]), [RIM_R - 0.001, -0.011]]
    return lathe(profile, 72)
  })
}

const TAN = new THREE.Color(0xcba672), TREAD = new THREE.Color(0x1c1c1c)
/** 28 mm tyre with tan sidewalls and a black tread band. */
export function tyreGeometry(): THREE.BufferGeometry {
  return shared('tyre', () => {
    const half = new THREE.SplineCurve([[RIM_R - 0.0002, 0.0108], [0.315, 0.0133], [0.321, 0.0146], [0.328, 0.0142], [0.334, 0.0118], [0.3378, 0.0078], [0.3396, 0.0036], [WHEEL_R, 0]].map(([r, a]) => new THREE.Vector2(r, a)))
    const pts = half.getSpacedPoints(12).map(p => [p.x, p.y] as [number, number])
    const profile = [...pts.map(([r, a]) => [r, -a] as [number, number]), ...pts.slice(0, -1).reverse()]
    const g = lathe(profile, 72)
    const p = g.getAttribute('position'), col = new Float32Array(p.count * 3), c = new THREE.Color()
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getY(i), p.getZ(i))
      c.copy(TAN).lerp(TREAD, smoothstep(0.3305, 0.3325, r)).toArray(col, i * 3)
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    return g
  })
}

/** Bladed spokes, 24 per wheel, two-cross: thin flat blades from the hub flanges to the spoke bed. */
export function spokeGeometry(depth: number, flanges: [number, number]): THREE.BufferGeometry {
  return shared(`spokes${depth}`, () => {
    const parts: THREE.BufferGeometry[] = [], end = RIM_R - depth + 0.003, hubR = 0.022
    const m = new THREE.Matrix4(), bx = new THREE.Vector3(), by = new THREE.Vector3(), bz = new THREE.Vector3()
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, flange = flanges[i % 2], lead = ((i >> 1) % 2 ? 1 : -1) * 0.9
      const hub = new THREE.Vector3(flange, hubR * Math.cos(a + lead), hubR * Math.sin(a + lead))
      const rim = new THREE.Vector3(0, end * Math.cos(a), end * Math.sin(a))
      const L = hub.distanceTo(rim)
      by.copy(rim).sub(hub).normalize()
      bx.set(1, 0, 0).addScaledVector(by, -by.x).normalize()
      bz.crossVectors(bx, by)
      m.makeBasis(bx, by, bz).setPosition(hub)
      parts.push(new THREE.BoxGeometry(0.0011, L, 0.0024).translate(0, L / 2, 0).applyMatrix4(m).toNonIndexed())
    }
    return mergeGeometries(parts)!
  })
}

/** Hub shell with its two spoke flanges. */
export function hubGeometry(flanges: [number, number], width: number): THREE.BufferGeometry {
  return shared(`hub${flanges}`, () => {
    const [a, b] = flanges
    const g = lathe([[0.008, -width], [0.015, -width], [0.016, a - 0.004], [0.024, a - 0.002], [0.024, a + 0.002], [0.017, a + 0.005],
      [0.017, b - 0.005], [0.024, b - 0.002], [0.024, b + 0.002], [0.016, b + 0.004], [0.015, width], [0.008, width]], 32)
    return g
  })
}

/** 12-speed cassette, 11-30: stacked cogs with dark gaps between them; largest inboard. */
export const COGS = [11, 12, 13, 14, 15, 16, 17, 19, 21, 24, 27, 30]
const COG_X = (k: number) => -0.0585 + 0.0033 * k // k = 0 is the 11-tooth cog, outboard
const pitchR = (teeth: number) => 0.0127 / (2 * Math.sin(Math.PI / teeth))
export function cassetteGeometry(): THREE.BufferGeometry {
  return shared('cassette', () => {
    const profile: [number, number][] = [[0.017, COG_X(0) - 0.002]]
    COGS.forEach((t, k) => {
      const tip = pitchR(t) + 0.003, groove = Math.max(0.02, pitchR(Math.min(t, COGS[k + 1] ?? t)) - 0.007)
      profile.push([tip, COG_X(k) - 0.0008], [tip, COG_X(k) + 0.0008], [groove, COG_X(k) + 0.0011], [groove, COG_X(k) + 0.0022])
    })
    profile.push([0.017, COG_X(COGS.length - 1) + 0.003])
    const g = lathe(profile, 48), p = g.getAttribute('position'), col = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      const k = Math.max(0, Math.min(COGS.length - 1, Math.round((p.getX(i) - COG_X(0)) / 0.0033)))
      const c = Math.hypot(p.getY(i), p.getZ(i)) > pitchR(COGS[k]) - 0.002 ? 1 : 0.3
      col.fill(c, i * 3, i * 3 + 3)
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    return g
  })
}

/** Disc rotor: a braking band with two staggered rows of holes on a six-armed centre-lock spider. */
export function rotorGeometry(radius: number): { band: THREE.BufferGeometry; spider: THREE.BufferGeometry } {
  const band = shared(`rotor${radius}`, () => {
    const circle = (r: number, n: number, cw: boolean) => new THREE.Path().absarc(0, 0, r, 0, Math.PI * 2, cw).getSpacedPoints(n)
    const inner = radius - 0.017, shape = new THREE.Shape(circle(radius, 64, false))
    shape.holes.push(new THREE.Path(circle(inner, 48, true)))
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2, r = inner + 0.0085 + (i % 2 ? 0.0035 : -0.0035)
      shape.holes.push(new THREE.Path().absarc(r * Math.cos(a), r * Math.sin(a), 0.0019, 0, Math.PI * 2, true))
    }
    return new THREE.ExtrudeGeometry(shape, { depth: 0.0018, bevelEnabled: false, curveSegments: 8 }).rotateY(Math.PI / 2)
  })
  const spider = shared(`spider${radius}`, () => {
    const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.026, 0.026, 0.004, 24).rotateZ(Math.PI / 2).toNonIndexed()]
    for (let i = 0; i < 6; i++) {
      const arm = new THREE.BoxGeometry(0.003, radius - 0.017 - 0.02 + 0.004, 0.008).translate(0, 0.02 + (radius - 0.037 + 0.004) / 2, 0)
      parts.push(arm.rotateX((i / 6) * Math.PI * 2).toNonIndexed())
    }
    return mergeGeometries(parts)!
  })
  return { band, spider }
}

/** Flat-mount brake caliper. */
export const caliperGeometry = () => shared('caliper', () => new RoundedBoxGeometry(0.026, 0.03, 0.056, 2, 0.007))

/** Outline of a chainring's teeth (shape plane), `teeth` around the pitch circle. */
function teethOutline(path: THREE.Path, teeth: number) {
  const R = pitchR(teeth), root = R - 0.004, tip = R + 0.0042, step = (Math.PI * 2) / teeth
  for (let i = 0; i < teeth; i++) {
    const a = i * step
    for (const [r, f] of [[root, -0.5], [root + 0.001, -0.3], [tip, -0.1], [tip, 0.1], [root + 0.001, 0.3]] as const) {
      const x = r * Math.cos(a + f * step), y = r * Math.sin(a + f * step)
      if (i === 0 && f === -0.5) path.moveTo(x, y)
      else path.lineTo(x, y)
    }
  }
  path.closePath()
}

/** Annular window between two spider arms (angles a0..a1), corners rounded. */
function window(a0: number, a1: number, r0: number, r1: number): THREE.Path {
  const p = new THREE.Path(), c = 0.006
  const at = (r: number, a: number): [number, number] => [r * Math.cos(a), r * Math.sin(a)]
  const da0 = c / r1, db0 = c / r0
  p.moveTo(...at(r1 - c, a0))
  p.quadraticCurveTo(...at(r1, a0), ...at(r1, a0 + da0))
  p.absarc(0, 0, r1, a0 + da0, a1 - da0, false)
  p.quadraticCurveTo(...at(r1, a1), ...at(r1 - c, a1))
  p.lineTo(...at(r0 + c, a1))
  p.quadraticCurveTo(...at(r0, a1), ...at(r0, a1 - db0))
  p.absarc(0, 0, r0, a1 - db0, a0 + db0, true)
  p.quadraticCurveTo(...at(r0, a0), ...at(r0 + c, a0))
  p.closePath()
  return p
}

export const BIG_RING = 52, SMALL_RING = 36
export const RING_X = [-0.0465, -0.039] // big, small
/**
 * Chainrings in the crank's frame (it turns about x; angle 0 has the drive-side arm straight down):
 * the big ring carries the four spider arms, with windows between them showing the small ring behind.
 */
export function chainringGeometry(teeth: number): THREE.BufferGeometry {
  return shared(`ring${teeth}`, () => {
    const shape = new THREE.Shape()
    teethOutline(shape, teeth)
    const R = pitchR(teeth)
    if (teeth === BIG_RING) {
      const arms = [0.45, 1.95, 3.25, (3 * Math.PI) / 2] // in the ring's plane: 3π/2 is behind the drive-side crank
      arms.forEach((a, i) => shape.holes.push(window(a + 0.3, arms[(i + 1) % 4] + (i === 3 ? Math.PI * 2 : 0) - 0.3, 0.05, R - 0.017)))
    } else shape.holes.push(new THREE.Path().absarc(0, 0, R - 0.011, 0, Math.PI * 2, true))
    const depth = 0.0026
    return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.0005, bevelSize: 0.0005, bevelSegments: 1, curveSegments: 12 })
      .translate(0, 0, -depth / 2).rotateY(Math.PI / 2)
  })
}

/** Hollow crank arm pointing up (+y) from the spindle, with the boss that carries it on the spindle. */
export function crankArmGeometry(side: number): THREE.BufferGeometry {
  return shared(`crank${side}`, () => {
    const r1 = 0.0175, r2 = 0.0092, L = CRANK_R, b = Math.asin((r1 - r2) / L)
    const s = new THREE.Shape()
    s.moveTo(r1 * Math.cos(b), r1 * Math.sin(b))
    s.lineTo(r2 * Math.cos(b), L + r2 * Math.sin(b))
    s.absarc(0, L, r2, b, Math.PI - b, false)
    s.lineTo(-r1 * Math.cos(b), r1 * Math.sin(b))
    s.absarc(0, 0, r1, Math.PI - b, Math.PI * 2 + b, false)
    const depth = 0.007
    const arm = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.0035, bevelSize: 0.0032, bevelSegments: 3, curveSegments: 20 })
      .translate(0, 0, -depth / 2).rotateY(Math.PI / 2).translate(0.08 * side, 0, 0)
    const inner = side < 0 ? -0.05 : 0.044
    const boss = new THREE.CylinderGeometry(0.02, 0.02, Math.abs(0.08 * side - inner), 28).rotateZ(Math.PI / 2).translate((0.08 * side + inner) / 2, 0, 0)
    return mergeGeometries([arm, boss.toNonIndexed()])!
  })
}

/**
 * The chain's centre line round the big ring, the 15-tooth cog and both jockey wheels, in the bike's
 * (z, y) plane, starting on top of the ring and running back along the top: tangent lines between
 * the wheels and arcs round them. A positive radius wraps the chain round the outside of the loop,
 * a negative one is the reverse bend through the derailleur.
 */
export function chainPath(): THREE.Vector2[] {
  const wheels: { c: THREE.Vector2; r: number }[] = [
    { c: new THREE.Vector2(BB.z, BB.y), r: pitchR(BIG_RING) },
    { c: new THREE.Vector2(REAR_AXLE_Z, WHEEL_R), r: pitchR(15) },
    { c: new THREE.Vector2(...JOCKEYS.upper), r: -JOCKEYS.r },
    { c: new THREE.Vector2(...JOCKEYS.lower), r: JOCKEYS.r },
  ]
  // The tangent from wheel i to j touches both at angle θ (normal n), with (cj - ci)·n = ri - rj.
  const leave: number[] = [], arrive: number[] = []
  wheels.forEach((a, i) => {
    const b = wheels[(i + 1) % wheels.length], D = b.c.clone().sub(a.c), phi = Math.atan2(D.y, D.x)
    const spread = Math.acos((a.r - b.r) / D.length())
    for (const th of [phi + spread, phi - spread]) {
      const n = new THREE.Vector2(Math.cos(th), Math.sin(th)), travel = new THREE.Vector2(-n.y, n.x)
      const p = a.c.clone().addScaledVector(n, a.r), q = b.c.clone().addScaledVector(n, b.r)
      if (q.sub(p).dot(travel) > 0) { leave[i] = th; arrive[(i + 1) % wheels.length] = th }
    }
  })
  const pts: THREE.Vector2[] = []
  wheels.forEach((w, i) => {
    const a0 = arrive[i], dir = Math.sign(w.r), turn = Math.PI * 2
    const a1 = a0 + dir * ((((dir * (leave[i] - a0)) % turn) + turn) % turn)
    const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * Math.abs(w.r)) / 0.004))
    for (let k = 0; k <= n; k++) {
      const a = a0 + ((a1 - a0) * k) / n
      pts.push(w.c.clone().add(new THREE.Vector2(Math.cos(a), Math.sin(a)).multiplyScalar(w.r)))
    }
  })
  return pts.filter((p, i) => i === 0 || p.distanceToSquared(pts[i - 1]) > 1e-10)
}

export const LINK_PERIOD = 0.0254 // one inner and one outer link
/** The chain: a flat band (side plates, rollers between) along its path; u counts links along it. */
export function chainGeometry(): THREE.BufferGeometry {
  return shared('chain', () => {
    const path = chainPath(), n = path.length
    const halfH = 0.0042, halfW = 0.0028
    const pos: number[] = [], uv: number[] = [], index: number[] = []
    // A whole number of links round the loop, so the pattern closes without a seam.
    const total = path.reduce((sum, p, i) => sum + p.distanceTo(path[(i + 1) % n]), 0)
    const period = total / Math.round(total / LINK_PERIOD)
    let s = 0
    for (let i = 0; i <= n; i++) {
      const p = path[i % n], prev = path[(i - 1 + n) % n], next = path[(i + 1) % n]
      if (i > 0) s += p.distanceTo(prev)
      const t = next.clone().sub(prev).normalize(), out = new THREE.Vector2(t.y, -t.x) // away from the loop's inside
      // Four corners of the section: outer/inner edge, either side plate.
      for (const [h, w, v] of [[1, -1, 0], [-1, -1, 1], [-1, 1, 0], [1, 1, 1], [1, -1, 0]] as const) {
        pos.push(CHAIN_X + w * halfW, p.y + out.y * h * halfH, p.x + out.x * h * halfH)
        uv.push(s / period, v)
      }
    }
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
      const a = i * 5 + k, b = a + 5
      index.push(a, b, a + 1, a + 1, b, b + 1)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(index)
    g.computeVertexNormals()
    return g
  })
}

/** Link pattern, one period per u: figure-of-eight side plates, the outer pair over the inner, pins. */
export function chainTexture(): THREE.DataTexture {
  const w = 96, h = 24, bytes = new Uint8Array(w * h * 4)
  const P = 1.49 // a link's length in heights
  const plate = (x: number, y: number, x0: number) => {
    const u = x - x0
    if (Math.hypot(u, y) < 0.46 || Math.hypot(u - P, y) < 0.46) return true
    return u > 0 && u < P && Math.abs(y) < 0.46 - 0.15 * Math.sin((Math.PI * u) / P)
  }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = ((i + 0.5) / w) * 2 * P, y = (j + 0.5) / h - 0.5
    let c = 45 // the gap between the plates
    if (plate(x, y, P)) c = 150 // inner link
    if (plate(x, y, 0) || plate(x, y, 2 * P)) c = 205 // outer links
    for (const pin of [0, P, 2 * P]) if (Math.hypot(x - pin, y) < 0.13) c = 225
    bytes.set([c, c, c, 255], 4 * (j * w + i))
  }
  const t = new THREE.DataTexture(bytes, w, h)
  t.wrapS = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.colorSpace = THREE.SRGBColorSpace
  t.needsUpdate = true
  return t
}

// The bottle on the down tube: its centre and its axis (towards the cap), clear of the tube.
const DT_DIR: T3 = [FRAME.down[3], FRAME.down[4], FRAME.down[5]]
export const BOTTLE_AXIS = new THREE.Vector3(...DT_DIR)
export const BOTTLE_AT = new THREE.Vector3(...add(add(BB3, DT_DIR, 0.45 * FRAME.down[22]), [0, DT_DIR[2], -DT_DIR[1]], 0.072))

/** Bottle cage on the down tube, round a bottle at `centre` whose axis is `axis` (towards the cap). */
export function cageGeometry(centre: THREE.Vector3, axis: THREE.Vector3, towardTube: THREE.Vector3): THREE.BufferGeometry {
  const side = new THREE.Vector3().crossVectors(axis, towardTube).normalize(), parts: THREE.BufferGeometry[] = []
  const at = (along: number, across: number, toward: number) =>
    centre.clone().addScaledVector(axis, along).addScaledVector(side, across).addScaledVector(towardTube, toward)
  for (const s of [-1, 1]) {
    const rail = new THREE.CatmullRomCurve3([at(-0.06, s * 0.012, 0.036), at(-0.085, s * 0.022, 0.02), at(-0.07, s * 0.033, 0.006),
      at(0, s * 0.034, 0.006), at(0.045, s * 0.03, 0.016), at(0.05, s * 0.012, 0.034)])
    parts.push(new THREE.TubeGeometry(rail, 32, 0.0018, 6).toNonIndexed())
  }
  parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([at(-0.105, 0, 0.0), at(-0.104, 0, 0.02), at(-0.09, 0, 0.038)]), 12, 0.0025, 6).toNonIndexed())
  return mergeGeometries(parts)!
}
