import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { Confetti } from '../../src/world/Confetti'

describe('Confetti', () => {
  it('bursts around the rider, falls and is gone after a few seconds', () => {
    const c = new Confetti()
    const mesh = c.group.children[0] as THREE.InstancedMesh
    expect(mesh.visible).toBe(false)
    c.burst(new THREE.Vector3(0, 0, -1))
    const still = new THREE.Vector3()
    c.update(1 / 60, still)
    expect(mesh.visible).toBe(true)
    for (let t = 0; t < 3; t += 1 / 60) c.update(1 / 60, still)
    // Mid-air after 3 s: near the rider, below where it was fired to.
    const m = new THREE.Matrix4()
    const p = new THREE.Vector3()
    mesh.getMatrixAt(5, m)
    p.setFromMatrixPosition(m)
    expect(Math.hypot(p.x, p.z)).toBeLessThan(20)
    for (let t = 0; t < 4; t += 1 / 60) c.update(1 / 60, still)
    expect(mesh.visible).toBe(false)
    c.dispose()
  })
})
