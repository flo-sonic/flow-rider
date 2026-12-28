import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { branchTree, scrubGeometry } from '../../src/world/branchTrees'
import { Wind } from '../../src/world/sway'
import { loadLandscape } from '../../src/world/Landscape'
import { PRESETS } from '../../src/route/presets'

describe('preset woodland', () => {
  it.each(PRESETS.map(p => p.id))('skips unused legacy tree downloads on %s', async id => {
    const preset = PRESETS.find(p => p.id === id)!
    const map = (await loadLandscape(id, preset.points))!
    expect(map.assets).toMatchObject({ coniferViews: false, broadleafViews: false, closeConiferM: 0 })
    map.disposeRelief()
  })

  it('builds different crowns with anchored shoots and finite texture coordinates', () => {
    const shapes = new Set<string>()
    for (const form of ['broadleaf', 'pine', 'spruce', 'larch', 'cypress', 'olive', 'oak'] as const) {
      const kind = form === 'cypress' || form === 'spruce' ? 'spruce' : form === 'olive' || form === 'larch' ? 'larch' : 'broadleaf'
      const tree = branchTree(kind, form === 'pine', new Wind(), { value: new THREE.Vector3() }, 652, form === 'pine' ? undefined : form)
      tree.leaves.geometry.computeBoundingBox()
      const box = tree.leaves.geometry.boundingBox!.getSize(new THREE.Vector3())
      if (form === 'cypress') expect(box.y).toBeGreaterThan(3 * box.x)
      if (form === 'oak') expect(box.x).toBeGreaterThan(box.y)
      const { position, uv, tip } = tree.leaves.geometry.attributes
      expect(position.array.every(Number.isFinite)).toBe(true)
      expect(uv.array.every(v => v >= 0 && v <= 1)).toBe(true)
      expect(tip.array.every((v, i) => v === (i % 4 < 2 ? 0 : 1))).toBe(true)
      const roots = new Set<string>()
      for (let i = 0; i < position.count; i += 4) {
        const a = new THREE.Vector3().fromBufferAttribute(position, i)
        const b = new THREE.Vector3().fromBufferAttribute(position, i + 1)
        roots.add(a.lerp(b, .5).toArray().map(n => n.toFixed(2)).join(','))
      }
      expect(roots.size).toBeGreaterThan(50)
      shapes.add(position.array.join(','))
      const wood = tree.wood.geometry
      wood.computeBoundingBox()
      expect(wood.boundingBox!.min.y).toBeLessThan(0)
      expect(wood.attributes.uv.count).toBe(wood.attributes.position.count)
      expect(tree.distant.index!.count).toBeLessThan(tree.whole.geometry.index!.count)
      tree.distant.dispose()
      for (const part of [tree.whole, tree.wood, tree.leaves]) {
        part.geometry.dispose()
        part.material.dispose()
        part.customDepthMaterial?.dispose()
        part.dispose()
      }
    }
    expect(shapes.size).toBe(7)
    const scrub = scrubGeometry()
    scrub.computeBoundingBox()
    expect(scrub.boundingBox!.min.y).toBeLessThan(0)
    scrub.dispose()
  })
})
