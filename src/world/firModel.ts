import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export interface FirModel {
  wood: THREE.BufferGeometry
  bark: THREE.Texture
  dispose(): void
}

/** Load the offline LOD once, before scene preparation. Wood materials are
 * combined after applying their UV transforms. The canopy volume uses the
 * same full-source atlas as the distant representation to preserve coverage. */
export async function loadFirModel(url: string): Promise<FirModel> {
  const { scene } = await new GLTFLoader().loadAsync(url)
  const wood: THREE.BufferGeometry[] = []
  const materials = new Set<THREE.MeshStandardMaterial>(), textures = new Set<THREE.Texture>()
  let bark: THREE.Texture | undefined
  let combinedWood: THREE.BufferGeometry | undefined
  try {
    scene.updateMatrixWorld(true)
    scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return
      const material = object.material as THREE.MeshStandardMaterial
      if (!material.isMeshStandardMaterial || !material.map) throw Error('Unsupported fir material')
      const map = material.map
      if (material.alphaTest > 0) return
      const geometry = object.geometry.clone().applyMatrix4(object.matrixWorld)
      wood.push(geometry)
      const uv = geometry.getAttribute('uv'), p = new THREE.Vector2()
      if (!uv) throw Error('Missing fir UVs')
      map.updateMatrix()
      for (let i = 0; i < uv.count; i++) {
        p.fromBufferAttribute(uv, i).applyMatrix3(map.matrix)
        uv.setXY(i, p.x, p.y)
      }
      if (!bark) bark = map.clone()
    })
    if (!bark || !wood.length) throw Error('Incomplete fir wood LOD')
    combinedWood = mergeGeometries(wood) ?? undefined
    if (!combinedWood) throw Error('Incompatible fir wood geometry')
    bark.offset.set(0, 0); bark.repeat.set(1, 1); bark.center.set(0, 0); bark.rotation = 0
    bark.updateMatrix(); bark.needsUpdate = true
    bark.anisotropy = 4
    const geometry = combinedWood, texture = bark
    return { wood: geometry, bark: texture,
      dispose() { geometry.dispose(); texture.dispose() } }
  } catch (error) {
    bark?.dispose(); combinedWood?.dispose()
    throw error
  } finally {
    for (const geometry of wood) geometry.dispose()
    // Release every source even when a malformed mesh aborts traversal early.
    scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return
      object.geometry.dispose()
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material)
        for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value)
      }
    })
    for (const material of materials) material.dispose()
    for (const texture of textures) texture.dispose()
  }
}
