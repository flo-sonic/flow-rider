import * as THREE from 'three'

/** A low-resolution sky/ground light probe for the rider's PBR materials.
 * Generated once during loading. It needs no scene capture during a ride. */
export function riderEnvironment(renderer: THREE.WebGLRenderer) {
  const size = 32
  const top = new THREE.Color(0x9ab8d5), horizon = new THREE.Color(0xd3ddd9), ground = new THREE.Color(0x756b54)
  const directions = [
    (u: number, v: number) => new THREE.Vector3(1, -v, -u),
    (u: number, v: number) => new THREE.Vector3(-1, -v, u),
    (u: number, v: number) => new THREE.Vector3(u, 1, v),
    (u: number, v: number) => new THREE.Vector3(u, -1, -v),
    (u: number, v: number) => new THREE.Vector3(u, -v, 1),
    (u: number, v: number) => new THREE.Vector3(-u, -v, -1),
  ]
  const faces = directions.map(direction => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')!, pixels = ctx.createImageData(size, size)
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const h = direction((x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1).normalize().y
      const color = horizon.clone().lerp(h > 0 ? top : ground, Math.pow(Math.abs(h), 0.6)).convertLinearToSRGB()
      pixels.data.set([Math.round(color.r * 255), Math.round(color.g * 255), Math.round(color.b * 255), 255], 4 * (y * size + x))
    }
    ctx.putImageData(pixels, 0, 0)
    return canvas
  })
  const cube = new THREE.CubeTexture(faces)
  cube.colorSpace = THREE.SRGBColorSpace
  cube.needsUpdate = true
  const generator = new THREE.PMREMGenerator(renderer)
  const target = generator.fromCubemap(cube)
  generator.dispose()
  cube.dispose()
  return target
}
