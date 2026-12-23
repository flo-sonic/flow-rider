import * as THREE from 'three'

// The rider's hands: open on the hoods, or a fist round the drop bar or the bottle. Each is sculpted
// as a signed distance field (palm, thumb pad, knuckles, three-boned fingers, the thumb) and meshed
// with surface nets. Hand frame, left hand (the right is its mirror image): origin at the centre of
// the wrist, +y along the back of the hand towards the fingers, +z out of the palm, +x towards the
// little finger.

type T3 = readonly [number, number, number]

const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}

/** Approximate distance to an ellipsoid (exact on its surface). */
function ell(x: number, y: number, z: number, c: T3, r: T3) {
  const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2]
  const qx = px / r[0], qy = py / r[1], qz = pz / r[2]
  const k0 = Math.sqrt(px * px + py * py + pz * pz), k1 = Math.sqrt(qx * qx + qy * qy + qz * qz)
  return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -r[1]
}

/** Capsule from a to b whose radius goes from r1 to r2. */
function cone(x: number, y: number, z: number, a: T3, b: T3, r1: number, r2: number) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2]
  const px = x - a[0], py = y - a[1], pz = z - a[2]
  const h = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)))
  const dx = px - bx * h, dy = py - by * h, dz = pz - bz * h
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (r1 + (r2 - r1) * h)
}

interface Bone { a: T3; b: T3; r1: number; r2: number }
interface Digit { bones: Bone[]; centre: T3; reach: number; nail: T3 }

const add = (p: T3, q: T3, s = 1): T3 => [p[0] + q[0] * s, p[1] + q[1] * s, p[2] + q[2] * s]
const dot = (p: T3, q: T3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
const norm = (p: T3): T3 => add([0, 0, 0], p, 1 / Math.sqrt(dot(p, p)))
const Y3: T3 = [0, 1, 0], Z3: T3 = [0, 0, 1]

/** Direction of a digit's bone bent by `a` from u towards v, drifting sideways (along x). */
const along = (a: number, drift: number, u: T3, v: T3): T3 => [drift + Math.cos(a) * u[0] + Math.sin(a) * v[0], Math.cos(a) * u[1] + Math.sin(a) * v[1], Math.cos(a) * u[2] + Math.sin(a) * v[2]]

/** A digit from its base: bone lengths and the bend of each from u towards v. */
function digit(base: T3, lengths: number[], bends: number[], drift: number, r: number, u = Y3, v = Z3, taper = 0.84): Digit {
  const bones: Bone[] = []
  let p = base
  lengths.forEach((l, i) => {
    const q = add(p, along(bends[i], drift, u, v), l)
    bones.push({ a: p, b: q, r1: r * (1 - ((1 - taper) * i) / lengths.length), r2: r * (1 - ((1 - taper) * (i + 1)) / lengths.length) })
    p = q
  })
  return withBounds(bones, add(add([0, 0, 0], u, Math.sin(bends[bends.length - 1])), v, -Math.cos(bends[bends.length - 1])))
}

/** Bounds, to skip the digit where it is far away; the nail sits on the `back` of the last bone. */
function withBounds(bones: Bone[], back: T3): Digit {
  const xs = bones.flatMap(b => [b.a, b.b])
  const centre = [0, 1, 2].map(k => xs.reduce((s, v) => s + v[k], 0) / xs.length) as unknown as T3
  const reach = Math.max(...xs.map(v => Math.hypot(v[0] - centre[0], v[1] - centre[1], v[2] - centre[2]))) + bones[0].r1
  const last = bones[bones.length - 1]
  return { bones, centre, reach, nail: add(add(add([0, 0, 0], last.a, 0.35), last.b, 0.65), back, last.r2) }
}

/**
 * Bends that wrap a digit round a cylinder (axis through c along d): each bone bends on until its
 * end lies `rho` from the axis, which is the cylinder's radius plus the digit's.
 */
function wrapBends(base: T3, lengths: number[], drift: number, c: T3, d: T3, rho: number, u = Y3, v = Z3): number[] {
  const bends: number[] = []
  let p = base, a0 = 0
  const fromAxis = (q: T3) => { const w = add(q, c, -1); return Math.sqrt(Math.max(0, dot(w, w) - dot(w, d) ** 2)) }
  for (const l of lengths) {
    const f = (a: number) => fromAxis(add(p, along(a, drift, u, v), l)) - rho
    let best = a0, bestF = Infinity
    for (let k = 1; k <= 40; k++) {
      const lo = a0 + (k - 1) * 0.08, hi = a0 + k * 0.08, fh = f(hi)
      if (Math.abs(fh) < bestF) { bestF = Math.abs(fh); best = hi }
      if (f(lo) > 0 && fh <= 0) {
        let a = lo, b = hi
        for (let i = 0; i < 20; i++) { const m = (a + b) / 2; if (f(m) > 0) a = m; else b = m }
        best = b
        break
      }
    }
    bends.push(best)
    p = add(p, along(best, drift, u, v), l)
    a0 = best
  }
  return bends
}

/** What the hand holds: the open hand on the hood, a fist round the drop bar, or round the bottle. */
export type HandShape = 'hood' | 'bar' | 'bottle'

interface Pose { fingers: Digit[]; thumb: Digit; digits: Digit[]; stub: boolean }

// Index to little finger across the knuckles: base, bone lengths, drift, radius.
const FINGER_SPECS: [T3, number[], number, number][] = [
  [[-0.026, 0.092, 0.004], [0.042, 0.025, 0.02], -0.06, 0.0099],
  [[-0.008, 0.096, 0.004], [0.046, 0.028, 0.021], -0.015, 0.0101],
  [[0.01, 0.093, 0.004], [0.043, 0.027, 0.021], 0.025, 0.0097],
  [[0.027, 0.085, 0.004], [0.034, 0.021, 0.019], 0.065, 0.0087],
]
const THUMB_BASE: T3 = [-0.026, 0.018, 0.01]
const THUMB_R = [0.0125, 0.0105, 0.0095, 0.0082]

function pose(fingers: Digit[], thumb: Digit, stub: boolean): Pose {
  return { fingers, thumb, digits: [...fingers, thumb], stub }
}

/** On the hood: palm on top, fingers curled down over its front, thumb along its inner side. */
function hoodPose(): Pose {
  const bends = [[0.62, 1.55, 2.15], [0.82, 1.85, 2.5], [0.88, 1.95, 2.6], [0.95, 2.08, 2.7]]
  const pts: T3[] = [THUMB_BASE, [-0.04, 0.05, 0.026], [-0.036, 0.078, 0.038], [-0.027, 0.098, 0.044]]
  const thumb = withBounds(pts.slice(1).map((b, i) => ({ a: pts[i], b, r1: THUMB_R[i], r2: THUMB_R[i + 1] })), [0, 0.5, -1])
  return pose(FINGER_SPECS.map(([base, lengths, drift, r], i) => digit(base, lengths, bends[i], drift, r)), thumb, true)
}

// A fist round a cylinder lying across the palm, from its heel to the base of the index finger.
const GRASP_AXIS = norm([-0.78, 0.63, 0])
const RADIUS: Record<Exclude<HandShape, 'hood'>, number> = { bar: 0.0125, bottle: 0.035 }
const graspCentre = (radius: number): T3 => [0, 0.066, 0.0175 + radius]

/** Fingers wrapped round the cylinder; the thumb round its other side from the heel of the hand. */
function fistPose(radius: number): Pose {
  const c = graspCentre(radius)
  const fingers = FINGER_SPECS.map(([base, lengths, drift, r]) =>
    digit(base, lengths, wrapBends(base, lengths, drift, c, GRASP_AXIS, radius + r * 0.92), drift, r))
  const knuckle: T3 = [-0.044, 0.048, 0.03], across: T3 = [0.63, 0.78, 0] // across the palm, towards the fingers
  const bends = wrapBends(knuckle, [0.032, 0.028], 0, c, GRASP_AXIS, radius + 0.009, Z3, across)
  const rest = digit(knuckle, [0.032, 0.028], bends, 0, THUMB_R[1], Z3, across, 0.8)
  const thumb = withBounds([{ a: THUMB_BASE, b: knuckle, r1: THUMB_R[0], r2: THUMB_R[1] }, ...rest.bones], add(add([0, 0, 0], Z3, Math.sin(bends[1])), across, -Math.cos(bends[1])))
  return pose(fingers, thumb, false)
}

const POSES: Record<HandShape, Pose> = { hood: hoodPose(), bar: fistPose(RADIUS.bar), bottle: fistPose(RADIUS.bottle) }

/**
 * Where a fist holds its cylinder, in the hand frame of `side`: a point on the axis and the axis
 * towards the index finger.
 */
export function grasp(shape: Exclude<HandShape, 'hood'>, side: number) {
  const c = graspCentre(RADIUS[shape])
  return { centre: new THREE.Vector3(c[0], c[1], c[2]), axis: new THREE.Vector3(GRASP_AXIS[0] * side, GRASP_AXIS[1], GRASP_AXIS[2]) }
}

const WRIST: T3 = [0, 0, 0], WRIST_R: T3 = [0.027, 0.03, 0.02]
// On the hood the wrist is bent back by this much; the forearm runs back from it and blends in.
export const WRIST_BEND = 0.5
const FOREARM_END: T3 = [0, -0.04 * Math.cos(WRIST_BEND), -0.04 * Math.sin(WRIST_BEND)]
const PALM: T3 = [0, 0.052, 0.005], PALM_R: T3 = [0.041, 0.052, 0.0135]
const KNUCKLES: T3 = [0, 0.09, 0.004], KNUCKLES_R: T3 = [0.043, 0.016, 0.0125]
const THENAR: T3 = [-0.022, 0.035, 0.012], THENAR_R: T3 = [0.017, 0.028, 0.012]
const HYPOTHENAR: T3 = [0.026, 0.04, 0.01], HYPOTHENAR_R: T3 = [0.012, 0.03, 0.01]
const KNUCKLE_BUMP_R: T3 = [0.008, 0.008, 0.006]
const BUMPS: T3[] = FINGER_SPECS.map(([base]) => [base[0], base[1], -0.006])

function digitSdf(x: number, y: number, z: number, d: Digit) {
  let v = Infinity
  for (const b of d.bones) v = smin(v, cone(x, y, z, b.a, b.b, b.r1, b.r2), 0.003)
  return v
}

/** Negative inside the hand. */
function handSdf(x: number, y: number, z: number, p: Pose): number {
  let palm = ell(x, y, z, WRIST, WRIST_R)
  if (p.stub) palm = smin(palm, cone(x, y, z, WRIST, FOREARM_END, 0.0235, 0.024), 0.012)
  palm = smin(palm, ell(x, y, z, PALM, PALM_R), 0.02)
  palm = smin(palm, ell(x, y, z, KNUCKLES, KNUCKLES_R), 0.012)
  palm = smin(palm, ell(x, y, z, HYPOTHENAR, HYPOTHENAR_R), 0.01)
  if (y > 0.07 && y < 0.115 && z < 0.015) for (const c of BUMPS) palm = smin(palm, ell(x, y, z, c, KNUCKLE_BUMP_R), 0.006) // only near them
  // Each digit blends into the palm, but not into its neighbours.
  let d = palm
  for (const f of p.digits) {
    const fx = x - f.centre[0], fy = y - f.centre[1], fz = z - f.centre[2]
    const far = Math.sqrt(fx * fx + fy * fy + fz * fz) - f.reach
    if (far > palm + 0.01) continue
    d = Math.min(d, smin(palm, digitSdf(x, y, z, f), f === p.thumb ? 0.012 : 0.008))
  }
  return smin(d, ell(x, y, z, THENAR, THENAR_R), 0.014)
}

/** Surface nets over a box: one vertex per cell the surface crosses, one quad per crossed edge. */
export function surfaceNets(f: (x: number, y: number, z: number) => number, min: T3, max: T3, cell: number) {
  const [nx, ny, nz] = [0, 1, 2].map(k => Math.ceil((max[k] - min[k]) / cell) + 1)
  const sy = nx, sz = nx * ny // index strides: i + sy * j + sz * k
  // The field on every fourth sample first; samples far from the surface there keep that value
  // (only their sign matters), so the full field is evaluated in a band round the surface.
  const values = new Float32Array(nx * ny * nz), S = 4, far = 4.5 * cell
  for (let k = 0; k < nz; k = k === nz - 1 ? nz : Math.min(nz - 1, k + S)) for (let j = 0; j < ny; j = j === ny - 1 ? ny : Math.min(ny - 1, j + S))
    for (let i = 0; i < nx; i = i === nx - 1 ? nx : Math.min(nx - 1, i + S)) values[i + sy * j + sz * k] = f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell)
  // The coarse sample nearest each sample, along each axis.
  const snap = (n: number) => Int32Array.from({ length: n }, (_, i) => Math.min(n - 1, Math.round(i / S) * S))
  const snapX = snap(nx), snapY = snap(ny), snapZ = snap(nz)
  for (let k = 0; k < nz; k++) {
    const z = min[2] + k * cell, coarseK = sz * snapZ[k]
    for (let j = 0; j < ny; j++) {
      const y = min[1] + j * cell, coarseJ = coarseK + sy * snapY[j], row = sy * j + sz * k
      for (let i = 0; i < nx; i++) {
        const coarse = values[coarseJ + snapX[i]]
        values[row + i] = coarse > far || coarse < -far ? coarse : f(min[0] + i * cell, y, z)
      }
    }
  }
  const pos: number[] = [], vertexOf = new Int32Array(nx * ny * nz).fill(-1)
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]]
  const offsets = Int32Array.from(corners, ([a, b, c]) => a + sy * b + sz * c)
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]
  // Which samples are inside, as bytes, so cells away from the surface are skipped cheaply.
  const neg = new Uint8Array(values.length)
  for (let n = 0; n < values.length; n++) neg[n] = values[n] < 0 ? 1 : 0
  const v = new Float32Array(8)
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0, base = sy * j + sz * k; i < nx - 1; i++, base++) {
    const inside = neg[base] + neg[base + 1] + neg[base + sy] + neg[base + sy + 1]
      + neg[base + sz] + neg[base + sz + 1] + neg[base + sz + sy] + neg[base + sz + sy + 1]
    if (inside === 0 || inside === 8) continue
    for (let c = 0; c < 8; c++) v[c] = values[base + offsets[c]]
    let px = 0, py = 0, pz = 0, m = 0
    for (const [a, b] of edges) {
      if ((v[a] < 0) === (v[b] < 0)) continue
      const t = v[a] / (v[a] - v[b])
      px += corners[a][0] + (corners[b][0] - corners[a][0]) * t
      py += corners[a][1] + (corners[b][1] - corners[a][1]) * t
      pz += corners[a][2] + (corners[b][2] - corners[a][2]) * t
      m++
    }
    vertexOf[base] = pos.length / 3
    pos.push(min[0] + (i + px / m) * cell, min[1] + (j + py / m) * cell, min[2] + (k + pz / m) * cell)
  }
  // Each crossed grid edge joins the four cells around it; wound so the face looks outwards.
  const index: number[] = []
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    if (flip) index.push(a, d, c, a, c, b)
    else index.push(a, b, c, a, c, d)
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1, c = 1 + sy * j + sz * k; i < nx - 1; i++, c++) {
    const n0 = neg[c]
    if (n0 !== neg[c + 1]) quad(vertexOf[c - sy - sz], vertexOf[c - sz], vertexOf[c], vertexOf[c - sy], n0 === 0)
    if (n0 !== neg[c + sy]) quad(vertexOf[c - 1 - sz], vertexOf[c - 1], vertexOf[c], vertexOf[c - sz], n0 === 0)
    if (n0 !== neg[c + sz]) quad(vertexOf[c - 1 - sy], vertexOf[c - sy], vertexOf[c], vertexOf[c - 1], n0 === 0)
  }
  return { pos, index }
}

const FLUSH = new THREE.Color(0xa8604a)
const NAIL = new THREE.Color(0xd3a596)
const near = (x: number, y: number, z: number, c: T3, r: number) =>
  Math.exp(-((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2) / (r * r))

function buildHand(skin: THREE.Color, shape: HandShape): THREE.BufferGeometry {
  const p = POSES[shape], sdf = (x: number, y: number, z: number) => handSdf(x, y, z, p)
  // Box round the palm and every digit.
  const lo = [-0.05, -0.06, -0.03], hi = [0.05, 0.115, 0.035]
  for (const f of p.digits) for (const b of f.bones) for (const q of [b.a, b.b]) for (let k = 0; k < 3; k++) {
    lo[k] = Math.min(lo[k], q[k] - b.r1 - 0.006); hi[k] = Math.max(hi[k], q[k] + b.r1 + 0.006)
  }
  const { pos, index } = surfaceNets(sdf, lo as unknown as T3, hi as unknown as T3, 0.003)
  const count = pos.length / 3, normals = new Float32Array(count * 3), colors = new Float32Array(count * 3), uv = new Float32Array(count * 2)
  const e = 0.0007, c = new THREE.Color()
  for (let i = 0; i < count; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]
    // Gradient from four samples at the corners of a tetrahedron.
    const a = sdf(x + e, y - e, z - e), b = sdf(x - e, y - e, z + e), d = sdf(x - e, y + e, z - e), f = sdf(x + e, y + e, z + e)
    let gx = a - b - d + f, gy = -a - b + d + f, gz = -a + b - d + f
    const l = Math.hypot(gx, gy, gz) || 1
    gx /= l; gy /= l; gz /= l
    normals.set([gx, gy, gz], i * 3)
    // Occlusion: how far the field falls short of free space just off the surface (between the
    // fingers, in the curl of the palm).
    let occ = 0
    for (let s = 1; s <= 3; s++) {
      const h = 0.0035 * s
      occ += Math.max(0, h - sdf(x + gx * h, y + gy * h, z + gz * h)) / h * 0.5 ** s
    }
    c.copy(skin)
    let flush = 0
    for (const k of BUMPS) flush += near(x, y, z, k, 0.012)
    for (const g of p.fingers) flush += 0.6 * near(x, y, z, g.bones[1].a, 0.008)
    c.lerp(FLUSH, Math.min(0.3, 0.3 * flush))
    let nail = 0
    for (const g of p.digits) nail += near(x, y, z, g.nail, 0.0055)
    c.lerp(NAIL, Math.min(0.6, nail))
    c.multiplyScalar(1 - 0.5 * Math.min(1, occ))
    c.toArray(colors, i * 3)
    uv[i * 2] = x * 12; uv[i * 2 + 1] = y * 12
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setAttribute('hair', new THREE.BufferAttribute(new Float32Array(count), 1)) // the head's skin material
  g.setAttribute('face', new THREE.BufferAttribute(new Float32Array(count * 2), 2))
  g.setIndex(index)
  return g
}

/** The right hand: the left one mirrored across x, its faces turned back outwards. */
function mirrored(right: THREE.BufferGeometry) {
  const g = right.clone()
  for (const name of ['position', 'normal']) {
    const a = g.getAttribute(name)
    for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i))
  }
  const idx = g.getIndex()!
  for (let i = 0; i < idx.count; i += 3) { const b = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, b) }
  return g
}

const built = new Map<string, THREE.BufferGeometry>()

/** A hand for `side` (+1 left, -1 right) holding `shape`; every rider with this skin shares one build. */
export function riderHand(side: number, skin: THREE.Color, shape: HandShape): THREE.BufferGeometry {
  const left = `${skin.getHex()}:${shape}:1`, key = `${skin.getHex()}:${shape}:${side}`
  if (!built.has(left)) built.set(left, buildHand(skin, shape))
  if (!built.has(key)) built.set(key, mirrored(built.get(left)!))
  return built.get(key)!.clone()
}
