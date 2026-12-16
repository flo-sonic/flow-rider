import * as THREE from 'three'
import data from './assets/scanned-rock.json'
import albedoUrl from './assets/rock-albedo.jpg?url'
import normalUrl from './assets/rock-normal.jpg?url'

export async function loadScannedRock() {
  // Decode both images before allocating textures, so partial network/decode
  // failure cannot strand an already-created GPU resource.
  const images = await Promise.all([albedoUrl, normalUrl].map(async url => {
    const image = new Image(); image.src = url; await image.decode(); return image
  }))
  const [albedo, normal] = images.map(image => {
    const texture = new THREE.Texture(image)
    texture.flipY = false
    texture.anisotropy = 4
    texture.needsUpdate = true
    return texture
  })
  albedo.colorSpace = THREE.SRGBColorSpace
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.POSITION, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(data.NORMAL, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(data.TEXCOORD_0, 2))
  geometry.setIndex(data.index)
  const material = new THREE.MeshStandardMaterial({ map: albedo, normalMap: normal,
    normalScale: new THREE.Vector2(0.65, 0.65), roughness: 0.94 })
  return { geometry, createMaterial() {
    const clone = material.clone()
    clone.map = albedo.clone(); clone.normalMap = normal.clone()
    return clone
  }, dispose() { geometry.dispose(); material.dispose(); albedo.dispose(); normal.dispose() } }
}
export type ScannedRock = Awaited<ReturnType<typeof loadScannedRock>>
