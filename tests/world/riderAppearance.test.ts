import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { RiderAvatar } from '../../src/world/RiderAvatar'

describe('rider visual detail', () => {
  it('keeps animated parts independent and all skin weights and matrices valid', () => {
    const rider = new RiderAvatar()
    let draws = 0, skins = 0
    rider.group.traverse(o => {
      if (o instanceof THREE.Mesh) draws++
      if (!(o instanceof THREE.SkinnedMesh)) return
      skins++
      const a = o.geometry.attributes
      expect(a.uv.count).toBe(a.position.count)
      for (let i = 0; i < a.skinWeight.count; i++) expect(a.skinWeight.getX(i) + a.skinWeight.getY(i)).toBeCloseTo(1, 6)
    })
    expect(draws).toBeLessThan(64)
    expect(skins).toBe(5)
    rider.drink()
    for (let i = 0; i < 180; i++) {
      rider.update(1 / 30, 8, 85, 8, Math.sin(i / 30) * 0.18, i > 90, 1.2)
      rider.group.updateMatrixWorld(true)
      rider.group.traverse(o => expect(o.matrixWorld.elements.every(Number.isFinite)).toBe(true))
    }
    rider.dispose()
  }, 15_000) // ~1.7 s alone (the first avatar sculpts the bike and hands); past the 5 s default when every core is busy
  it('keeps the compact helmet close to head width while retaining shell clearance', () => {
    const rider = new RiderAvatar()
    rider.group.updateMatrixWorld(true)
    const helmet = new THREE.Box3().setFromObject(rider.group.getObjectByName('rider-helmet')!)
    const head = new THREE.Box3().setFromObject(rider.group.getObjectByName('rider-head')!)
    const width = helmet.max.x - helmet.min.x, headWidth = head.max.x - head.min.x
    expect(width).toBeGreaterThan(headWidth + 0.008)
    expect(width).toBeLessThan(0.205)
    expect(width / headWidth).toBeLessThan(1.18)
    expect(helmet.max.y).toBeGreaterThan(head.max.y)
    rider.dispose()
  })
  it('releases the shared cloth and hair textures exactly once each', () => {
    const rider = new RiderAvatar(), maps = new Set<THREE.Texture>()
    rider.group.traverse(o => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial && o.material.normalMap) maps.add(o.material.normalMap)
    })
    expect(maps.size).toBe(2)
    const disposed = vi.fn()
    for (const map of maps) map.addEventListener('dispose', disposed)
    rider.dispose()
    expect(disposed).toHaveBeenCalledTimes(2)
  })
})
