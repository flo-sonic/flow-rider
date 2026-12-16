import { expect, it } from 'vitest'
import * as THREE from 'three'
import { canopyVolume } from '../../src/world/canopyVolume'
import firDimensions from '../../src/world/assets/fir-views.json'

it('keeps every fir triangle inside one fixed atlas tile, including at the seams', () => {
  const geometry = canopyVolume(firDimensions)
  const { uv } = geometry.attributes
  const indices = geometry.getIndex()!
  const frames = new Set<number>()
  for (let i = 0; i < indices.count; i += 3) {
    const triangle = [0, 1, 2].map(offset => {
      const vertex = indices.getX(i + offset)
      const u = uv.getX(vertex) * 4, v = uv.getY(vertex) * 2
      expect(u).toBeGreaterThan(0)
      expect(u).toBeLessThan(4)
      expect(v).toBeGreaterThan(0)
      expect(v).toBeLessThan(2)
      return Math.floor(u) + 4 * (1 - Math.floor(v))
    })
    expect(new Set(triangle).size).toBe(1)
    frames.add(triangle[0])
  }
  expect(frames).toEqual(new Set([0, 1, 3]))
  geometry.dispose()
})

it('spans the trunk at every height and viewing angle', () => {
  const geometry = canopyVolume(firDimensions)
  const { position } = geometry.attributes
  const rows = new Map<number, THREE.Vector3[]>()
  for (let i = 0; i < position.count; i += 2) {
    const left = new THREE.Vector3().fromBufferAttribute(position, i)
    const right = new THREE.Vector3().fromBufferAttribute(position, i + 1)
    expect(left.clone().lerp(right, 0.5).setY(0).length()).toBeLessThan(1e-5)
    if (!rows.has(left.y)) rows.set(left.y, [])
    rows.get(left.y)!.push(right.sub(left).normalize())
  }
  for (const axes of rows.values()) {
    for (let degrees = 0; degrees < 180; degrees += 5) {
      const angle = THREE.MathUtils.degToRad(degrees)
      const screen = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle))
      expect(Math.max(...axes.map(axis => Math.abs(screen.dot(axis))))).toBeGreaterThan(0.86)
    }
  }
  geometry.dispose()
})
