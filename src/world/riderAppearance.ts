import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** A tiny filtered knit normal map. Authored in code and shared across the kit. */
export function knitNormal() {
  const size = 128, bytes = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x * Math.PI / 2, v = y * Math.PI / 2
    const nx = Math.cos(u + 0.4 * Math.sin(v)) * 0.12
    const ny = Math.cos(v) * 0.08
    bytes.set([Math.round(128 + nx * 127), Math.round(128 + ny * 127), 254, 255], 4 * (y * size + x))
  }
  const map = new THREE.DataTexture(bytes, size, size)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

/** Bake only rigid direct children. Articulated parts are explicitly excluded. */
export function batchRigid(group: THREE.Object3D, moving = new Set<THREE.Object3D>()) {
  const buckets = new Map<THREE.Material, THREE.Mesh[]>()
  for (const child of group.children) {
    if (!(child instanceof THREE.Mesh) || child instanceof THREE.SkinnedMesh || moving.has(child) || Array.isArray(child.material)) continue
    const list = buckets.get(child.material) ?? []
    list.push(child); buckets.set(child.material, list)
  }
  for (const [material, meshes] of buckets) {
    if (meshes.length < 2) continue
    const geometries = meshes.map(mesh => {
      mesh.updateMatrix()
      const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrix)
      // Primitives have different indexed layouts. Normalise at construction.
      const flat = geometry.index ? geometry.toNonIndexed() : geometry
      if (flat !== geometry) geometry.dispose()
      return flat
    })
    const merged = mergeGeometries(geometries)
    geometries.forEach(g => g.dispose())
    if (!merged) continue
    merged.computeBoundingSphere()
    const mesh = new THREE.Mesh(merged, material)
    mesh.name = 'rider-rigid-batch'
    mesh.castShadow = meshes.some(m => m.castShadow)
    mesh.receiveShadow = meshes.some(m => m.receiveShadow)
    group.add(mesh)
    meshes.forEach(m => group.remove(m))
    // Dispose original geometry only once, including shared helmet vent shapes.
    new Set(meshes.map(m => m.geometry)).forEach(g => g.dispose())
  }
}

/**
 * White road shoe in the pedal's frame (origin on the axle, +z towards the toe, +y up): a lofted
 * upper that rises to a heel cup and collar around the ankle (so the sock disappears into it), a
 * dark sole and cleat, a light strap and two closure dials on top.
 */
export function cyclingShoe() {
  // z, half-width, sole height, top height
  const stations: [number, number, number, number][] = [
    [-0.14, 0.012, 0.03, 0.065], [-0.135, 0.028, 0.018, 0.088], [-0.12, 0.036, 0.013, 0.094], [-0.095, 0.04, 0.011, 0.088],
    [-0.07, 0.043, 0.01, 0.079], [-0.04, 0.045, 0.01, 0.076], [0, 0.048, 0.01, 0.068], [0.04, 0.05, 0.01, 0.058],
    [0.08, 0.048, 0.011, 0.048], [0.11, 0.042, 0.013, 0.04], [0.13, 0.032, 0.016, 0.036], [0.138, 0.02, 0.02, 0.032], [0.142, 0.006, 0.024, 0.028],
  ]
  const catmull = (a: number, b: number, c: number, d: number, t: number) =>
    0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
  const rings: number[][] = []
  for (let i = 0; i < stations.length - 1; i++) for (let k = 0; k < (i === stations.length - 2 ? 6 : 5); k++) {
    const t = k / 5, at = (j: number) => stations[Math.max(0, Math.min(stations.length - 1, j))]
    rings.push([0, 1, 2, 3].map(c => catmull(at(i - 1)[c], at(i)[c], at(i + 1)[c], at(i + 2)[c], t)))
  }
  const segs = 36, white = new THREE.Color(0xeeeeea), sole = new THREE.Color(0x20262b), strap = new THREE.Color(0xc9ccd0)
  const pos: number[] = [], col: number[] = [], uv: number[] = [], index: number[] = []
  rings.forEach(([z, w, yb, yt], r) => {
    for (let q = 0; q <= segs; q++) {
      const th = (q / segs) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th)
      const n = s >= 0 ? 2.4 : 5 // rounded upper, flat sole
      const x = w * Math.sign(c) * Math.abs(c) ** (2 / n), y = (yb + yt) / 2 + ((yt - yb) / 2) * Math.sign(s) * Math.abs(s) ** (2 / n)
      pos.push(x, y, z); uv.push(q / segs, r / rings.length)
      const band = z > 0.005 && z < 0.022 && y > yb + 0.02
      ;(y < yb + Math.min(0.007, 0.2 * (yt - yb)) ? sole : band ? strap : white).toArray(col, col.length)
    }
  })
  for (let r = 0; r < rings.length - 1; r++) for (let q = 0; q < segs; q++) {
    const a = r * (segs + 1) + q, b = a + 1
    index.push(a, b, a + segs + 1, b, b + segs + 1, a + segs + 1)
  }
  // Close both ends on their centres.
  for (const [r, flip] of [[0, false], [rings.length - 1, true]] as const) {
    const [z, , yb, yt] = rings[r], centre = pos.length / 3
    pos.push(0, (yb + yt) / 2, z); uv.push(0.5, r ? 1 : 0); white.toArray(col, col.length)
    for (let q = 0; q < segs; q++) {
      const a = r * (segs + 1) + q
      index.push(...(flip ? [centre, a, a + 1] : [centre, a + 1, a]))
    }
  }
  const upper = new THREE.BufferGeometry()
  upper.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  upper.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  upper.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  upper.setIndex(index)
  upper.computeVertexNormals()
  const pieces: THREE.BufferGeometry[] = [upper]
  function part(geometry: THREE.BufferGeometry, hex: number) {
    const color = new THREE.Color(hex), colors = new Float32Array(geometry.getAttribute('position').count * 3)
    for (let i = 0; i < colors.length; i += 3) colors.set([color.r, color.g, color.b], i)
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    pieces.push(geometry)
  }
  part(new THREE.BoxGeometry(0.05, 0.006, 0.065).translate(0, 0.009, 0.005), 0x16181b) // cleat
  for (const [z, y] of [[-0.035, 0.077], [0.03, 0.06]]) {
    part(new THREE.CylinderGeometry(0.009, 0.0095, 0.006, 14).rotateX(-0.25).translate(0.016, y, z), 0x30363c) // dial
  }
  const result = mergeGeometries(pieces)!
  pieces.forEach(g => g.dispose())
  return result
}
