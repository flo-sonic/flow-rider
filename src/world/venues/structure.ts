import * as THREE from 'three'
import { BuildingIndex, insideRing, type Footprint, type XZ } from '../buildings'
import type { RoutePath } from '../RoutePath'

export function frame(path: RoutePath, d: number) {
  const p = new THREE.Vector3(), f = new THREE.Vector3()
  path.sample(d, p, f)
  return local(p, f)
}

export function local(p: THREE.Vector3, f: THREE.Vector3) {
  f.setY(0).normalize()
  const at = (u: number, v: number, h = 0) =>
    new THREE.Vector3(p.x + u * f.x - v * f.z, p.y + h, p.z + u * f.z + v * f.x)
  return { p, f, at, yaw: Math.atan2(-f.z, f.x) }
}

export class Venue {
  chunks: THREE.Group[] = []
  reserved = new BuildingIndex([])
  private replacements: XZ[][] = []
  update?: (dt: number) => void

  chunk(center: THREE.Vector3, radius: number) {
    const group = new THREE.Group()
    group.userData = { center, radius }
    this.chunks.push(group)
    return group
  }

  replace(ring: XZ[]) {
    this.reserved.add(ring)
    this.replacements.push(ring)
  }

  // Require containment of the packed footprint in one surveyed envelope.
  // Never delete neighbours just because they share a reservation or a tag.
  replaces(fp: Footprint) {
    return ['yes','service','grandstand'].includes(fp.tag) && fp.ring.length >= 3 &&
      this.replacements.some(ring => fp.ring.every(p => insideRing(ring, p.x, p.z)))
  }

  blocked = (x: number, z: number, margin: number) => this.reserved.blocked(x, z, margin)
}

// One draw per visibility chunk for steelwork, piers, rails and seats.
export class Structure {
  private parts: { matrix: THREE.Matrix4; color: number }[] = []

  box(p: THREE.Vector3, yaw: number, length: number, height: number, width: number, color: number) {
    const matrix = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(length, height, width)).setPosition(p)
    this.parts.push({ matrix, color })
  }

  beam(a: THREE.Vector3, b: THREE.Vector3, height: number, width: number, color: number) {
    const delta = b.clone().sub(a)
    const yaw = Math.atan2(-delta.z, delta.x)
    const pitch = Math.atan2(delta.y, Math.hypot(delta.x, delta.z))
    const matrix = new THREE.Matrix4().makeRotationY(yaw).multiply(new THREE.Matrix4().makeRotationZ(pitch))
      .scale(new THREE.Vector3(delta.length() + 0.015, height, width)).setPosition(a.clone().lerp(b, 0.5))
    this.parts.push({ matrix, color })
  }

  addTo(group: THREE.Group) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), this.parts.length)
    this.parts.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix)
      mesh.setColorAt(i, new THREE.Color(color))
    })
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
}
