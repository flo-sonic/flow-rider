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

/** A shaped jaw, nose and ears, combined into the head's existing draw. */
export function anatomicalHead() {
  const face = new THREE.SphereGeometry(1, 24, 18)
  const p = face.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), jaw = y < -0.12 ? 0.79 + 0.21 * (y + 1) / 0.88 : 1
    p.setXYZ(i, p.getX(i) * 0.078 * jaw, y * 0.1 + 0.01, p.getZ(i) * 0.095 + 0.03)
  }
  face.computeVertexNormals()
  const pieces = [face]
  for (const sign of [-1, 1]) pieces.push(new THREE.SphereGeometry(1, 12, 8).scale(0.014, 0.026, 0.016).translate(sign * 0.075, -0.009, 0.025))
  pieces.push(new THREE.SphereGeometry(1, 12, 8).scale(0.012, 0.022, 0.024).translate(0, -0.018, 0.118))
  const result = mergeGeometries(pieces)!
  pieces.forEach(g => g.dispose())
  return result
}

/** White road shoe with a dark sole, tongue and two closure dials. */
export function cyclingShoe() {
  const pieces: THREE.BufferGeometry[] = []
  function part(geometry: THREE.BufferGeometry, hex: number) {
    const color = new THREE.Color(hex), colors = new Float32Array(geometry.getAttribute('position').count * 3)
    for (let i = 0; i < colors.length; i += 3) colors.set([color.r, color.g, color.b], i)
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    pieces.push(geometry)
  }
  part(new THREE.CapsuleGeometry(0.042, 0.17, 6, 12).rotateX(Math.PI / 2).scale(0.85, 0.75, 1), 0xeeeeea)
  part(new THREE.CapsuleGeometry(0.039, 0.169, 3, 12).rotateX(Math.PI / 2).scale(0.85, 0.2, 1).translate(0, -0.027, 0), 0x20262b)
  for (const z of [-0.043, 0.005]) part(new THREE.CylinderGeometry(0.008, 0.008, 0.005, 10).translate(0.012, 0.03, z), 0x353c43)
  const result = mergeGeometries(pieces)!
  pieces.forEach(g => g.dispose())
  return result
}
