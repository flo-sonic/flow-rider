import * as THREE from 'three'

// The rider's hand on the hoods, sculpted as a signed distance field (palm, thumb pad, knuckles,
// three-boned fingers curled down round the front of the hood, the thumb along its inner side) and
// meshed with surface nets. Hand frame, right hand: origin at the centre of the wrist, +y along
// the back of the hand towards the fingers, +z out of the palm, +x towards the little finger.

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

/** A digit from its base: segment lengths, bend of each from +y towards the palm, sideways drift. */
function digit(base: T3, lengths: number[], bends: number[], drift: number, r: number, taper = 0.84): Digit {
  const bones: Bone[] = []
  let p = base
  lengths.forEach((l, i) => {
    const a = bends[i]
    const q: T3 = [p[0] + drift * l, p[1] + Math.cos(a) * l, p[2] + Math.sin(a) * l]
    const r1 = r * (1 - ((1 - taper) * i) / lengths.length), r2 = r * (1 - ((1 - taper) * (i + 1)) / lengths.length)
    bones.push({ a: p, b: q, r1, r2 })
    p = q
  })
  // Bounds, to skip the digit where it is far away; the nail sits on the back of the last bone.
  const xs = bones.flatMap(b => [b.a, b.b])
  const centre: T3 = [0, 1, 2].map(k => xs.reduce((s, v) => s + v[k], 0) / xs.length) as unknown as T3
  const reach = Math.max(...xs.map(v => Math.hypot(v[0] - centre[0], v[1] - centre[1], v[2] - centre[2]))) + r
  const last = bones[bones.length - 1], a = bends[bends.length - 1], back = [0, Math.sin(a), -Math.cos(a)]
  const nail: T3 = [0, 1, 2].map(k => last.a[k] * 0.35 + last.b[k] * 0.65 + back[k] * last.r2) as unknown as T3
  return { bones, centre, reach, nail }
}

// Index to little finger across the knuckles; the thumb from the heel of the hand.
const FINGERS: Digit[] = [
  digit([-0.026, 0.092, 0.004], [0.042, 0.025, 0.02], [0.62, 1.55, 2.15], -0.06, 0.0099),
  digit([-0.008, 0.096, 0.004], [0.046, 0.028, 0.021], [0.82, 1.85, 2.5], -0.015, 0.0101),
  digit([0.01, 0.093, 0.004], [0.043, 0.027, 0.021], [0.88, 1.95, 2.6], 0.025, 0.0097),
  digit([0.027, 0.085, 0.004], [0.034, 0.021, 0.019], [0.95, 2.08, 2.7], 0.065, 0.0087),
]
const THUMB: Digit = (() => {
  const pts: T3[] = [[-0.026, 0.018, 0.01], [-0.04, 0.05, 0.026], [-0.036, 0.078, 0.038], [-0.027, 0.098, 0.044]]
  const radii = [0.0125, 0.0105, 0.0095, 0.0082]
  const bones = pts.slice(1).map((b, i) => ({ a: pts[i], b, r1: radii[i], r2: radii[i + 1] }))
  return { bones, centre: [-0.034, 0.058, 0.027], reach: 0.06, nail: [-0.029, 0.093, 0.035] }
})()

const DIGITS = [...FINGERS, THUMB]
const WRIST: T3 = [0, 0, 0], WRIST_R: T3 = [0.027, 0.03, 0.02]
// Back along the forearm, which meets the hand at the wrist's bend: blends the hand into the arm.
export const WRIST_BEND = 0.5
const FOREARM_END: T3 = [0, -0.04 * Math.cos(WRIST_BEND), -0.04 * Math.sin(WRIST_BEND)]
const PALM: T3 = [0, 0.052, 0.005], PALM_R: T3 = [0.041, 0.052, 0.0135]
const KNUCKLES: T3 = [0, 0.09, 0.004], KNUCKLES_R: T3 = [0.043, 0.016, 0.0125]
const THENAR: T3 = [-0.022, 0.035, 0.012], THENAR_R: T3 = [0.017, 0.028, 0.012]
const HYPOTHENAR: T3 = [0.026, 0.04, 0.01], HYPOTHENAR_R: T3 = [0.012, 0.03, 0.01]
const KNUCKLE_BUMP_R: T3 = [0.008, 0.008, 0.006]
const BUMPS: T3[] = FINGERS.map(f => [f.bones[0].a[0], f.bones[0].a[1], -0.006])

function digitSdf(x: number, y: number, z: number, d: Digit) {
  let v = Infinity
  for (const b of d.bones) v = smin(v, cone(x, y, z, b.a, b.b, b.r1, b.r2), 0.003)
  return v
}

/** Negative inside the hand. */
export function handSdf(x: number, y: number, z: number): number {
  let palm = smin(ell(x, y, z, WRIST, WRIST_R), cone(x, y, z, WRIST, FOREARM_END, 0.0235, 0.024), 0.012)
  palm = smin(palm, ell(x, y, z, PALM, PALM_R), 0.02)
  palm = smin(palm, ell(x, y, z, KNUCKLES, KNUCKLES_R), 0.012)
  palm = smin(palm, ell(x, y, z, HYPOTHENAR, HYPOTHENAR_R), 0.01)
  for (const c of BUMPS) palm = smin(palm, ell(x, y, z, c, KNUCKLE_BUMP_R), 0.006)
  // Each digit blends into the palm, but not into its neighbours.
  let d = palm
  for (const f of DIGITS) {
    const fx = x - f.centre[0], fy = y - f.centre[1], fz = z - f.centre[2]
    const far = Math.sqrt(fx * fx + fy * fy + fz * fz) - f.reach
    if (far > palm + 0.01) continue
    d = Math.min(d, smin(palm, digitSdf(x, y, z, f), f === THUMB ? 0.012 : 0.008))
  }
  return smin(d, ell(x, y, z, THENAR, THENAR_R), 0.014)
}

/** Surface nets over a box: one vertex per cell the surface crosses, one quad per crossed edge. */
function surfaceNets(f: (x: number, y: number, z: number) => number, min: T3, max: T3, cell: number) {
  const n = [0, 1, 2].map(k => Math.ceil((max[k] - min[k]) / cell) + 1)
  const [nx, ny, nz] = n, at = (i: number, j: number, k: number) => i + nx * (j + ny * k)
  // The field on every fourth sample first; samples far from the surface there keep that value
  // (only their sign matters), so the full field is evaluated in a band round the surface.
  const values = new Float32Array(nx * ny * nz), S = 4, snap = (i: number, n: number) => Math.min(n - 1, Math.round(i / S) * S)
  for (let k = 0; k < nz; k = k === nz - 1 ? nz : Math.min(nz - 1, k + S)) for (let j = 0; j < ny; j = j === ny - 1 ? ny : Math.min(ny - 1, j + S))
    for (let i = 0; i < nx; i = i === nx - 1 ? nx : Math.min(nx - 1, i + S)) values[at(i, j, k)] = f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell)
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const coarse = values[at(snap(i, nx), snap(j, ny), snap(k, nz))]
    values[at(i, j, k)] = Math.abs(coarse) > 2 * S * cell ? coarse : f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell)
  }
  const pos: number[] = [], vertexOf = new Int32Array(nx * ny * nz).fill(-1)
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]]
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]
  const v = new Float32Array(8)
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let inside = 0
    for (let c = 0; c < 8; c++) { v[c] = values[at(i + corners[c][0], j + corners[c][1], k + corners[c][2])]; if (v[c] < 0) inside++ }
    if (inside === 0 || inside === 8) continue
    let sx = 0, sy = 0, sz = 0, m = 0
    for (const [a, b] of edges) {
      if ((v[a] < 0) === (v[b] < 0)) continue
      const t = v[a] / (v[a] - v[b])
      sx += corners[a][0] + (corners[b][0] - corners[a][0]) * t
      sy += corners[a][1] + (corners[b][1] - corners[a][1]) * t
      sz += corners[a][2] + (corners[b][2] - corners[a][2]) * t
      m++
    }
    vertexOf[at(i, j, k)] = pos.length / 3
    pos.push(min[0] + (i + sx / m) * cell, min[1] + (j + sy / m) * cell, min[2] + (k + sz / m) * cell)
  }
  // Each crossed grid edge joins the four cells around it; wound so the face looks outwards.
  const index: number[] = []
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    if (flip) index.push(a, d, c, a, c, b)
    else index.push(a, b, c, a, c, d)
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v0 = values[at(i, j, k)] < 0
    if (v0 !== values[at(i + 1, j, k)] < 0)
      quad(vertexOf[at(i, j - 1, k - 1)], vertexOf[at(i, j, k - 1)], vertexOf[at(i, j, k)], vertexOf[at(i, j - 1, k)], !v0)
    if (v0 !== values[at(i, j + 1, k)] < 0)
      quad(vertexOf[at(i - 1, j, k - 1)], vertexOf[at(i - 1, j, k)], vertexOf[at(i, j, k)], vertexOf[at(i, j, k - 1)], !v0)
    if (v0 !== values[at(i, j, k + 1)] < 0)
      quad(vertexOf[at(i - 1, j - 1, k)], vertexOf[at(i, j - 1, k)], vertexOf[at(i, j, k)], vertexOf[at(i - 1, j, k)], !v0)
  }
  return { pos, index }
}

const FLUSH = new THREE.Color(0xa8604a)
const NAIL = new THREE.Color(0xd3a596)
const near = (x: number, y: number, z: number, c: T3, r: number) =>
  Math.exp(-((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2) / (r * r))

function buildHand(skin: THREE.Color): THREE.BufferGeometry {
  const { pos, index } = surfaceNets(handSdf, [-0.058, -0.07, -0.05], [0.05, 0.15, 0.09], 0.0026)
  const count = pos.length / 3, normals = new Float32Array(count * 3), colors = new Float32Array(count * 3), uv = new Float32Array(count * 2)
  const e = 0.0007, c = new THREE.Color()
  for (let i = 0; i < count; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]
    let gx = handSdf(x + e, y, z) - handSdf(x - e, y, z), gy = handSdf(x, y + e, z) - handSdf(x, y - e, z), gz = handSdf(x, y, z + e) - handSdf(x, y, z - e)
    const l = Math.hypot(gx, gy, gz) || 1
    gx /= l; gy /= l; gz /= l
    normals.set([gx, gy, gz], i * 3)
    // Occlusion: how far the field falls short of free space just off the surface (between the
    // fingers, in the curl of the palm).
    let occ = 0
    for (let s = 1; s <= 4; s++) {
      const h = 0.003 * s
      occ += Math.max(0, h - handSdf(x + gx * h, y + gy * h, z + gz * h)) / h * 0.5 ** s
    }
    c.copy(skin)
    let flush = 0
    for (const b of BUMPS) flush += near(x, y, z, b, 0.012)
    for (const f of FINGERS) flush += 0.6 * near(x, y, z, f.bones[1].a, 0.008)
    c.lerp(FLUSH, Math.min(0.3, 0.3 * flush))
    let nail = 0
    for (const f of DIGITS) nail += near(x, y, z, f.nail, 0.0055)
    c.lerp(NAIL, Math.min(0.6, nail))
    c.multiplyScalar(1 - 0.45 * Math.min(1, occ))
    c.toArray(colors, i * 3)
    uv[i * 2] = x * 12; uv[i * 2 + 1] = y * 12
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setAttribute('hair', new THREE.BufferAttribute(new Float32Array(count), 1)) // the head's skin material
  g.setIndex(index)
  return g
}

/** The left hand: the right one mirrored across x, its faces turned back outwards. */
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

/** A hand for `side` (+1 right, -1 left) in its hand frame; every rider with this skin shares one build. */
export function riderHand(side: number, skin: THREE.Color): THREE.BufferGeometry {
  const right = `${skin.getHex()}:1`, key = `${skin.getHex()}:${side}`
  if (!built.has(right)) built.set(right, buildHand(skin))
  if (!built.has(key)) built.set(key, mirrored(built.get(right)!))
  return built.get(key)!.clone()
}
