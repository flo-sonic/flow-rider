import * as THREE from 'three'

/** A circumscribed foliage envelope, textured from the authored canopy views.
 * It keeps the full crown's coverage while real wood supplies the close branches.
 * Splitting the original needles by triangle count destroys canopy density. */
export function canopyVolume(data: { dimensions: number[]; outline: number[] }) {
  const width = data.dimensions[0] * 11 / data.dimensions[1]
  const sides = 8, rows = data.outline.length - 3
  const position: number[] = [], normal: number[] = [], uv: number[] = [], color: number[] = [], index: number[] = []
  for (let row = 0; row <= rows; row++) {
    const sourceRow = rows - row
    const y = 11 * (1 - sourceRow / (data.outline.length - 1))
    const radius = width * 0.5 * Math.max(...data.outline.slice(Math.max(0, sourceRow - 1), sourceRow + 2)) / Math.cos(Math.PI / sides)
    for (let side = 0; side <= sides; side++) {
      const angle = side * Math.PI * 2 / sides
      position.push(Math.cos(angle) * radius, y, Math.sin(angle) * radius)
      normal.push(Math.cos(angle), 0.3, Math.sin(angle))
      uv.push(side / sides, y / 11)
      color.push(1, 1, 1)
      if (row < rows && side < sides) {
        const a = row * (sides + 1) + side, b = a + sides + 1
        index.push(a, b, a + 1, a + 1, b, b + 1)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3))
  geometry.setIndex(index)
  geometry.normalizeNormals()
  return { geometry, width, height: 11 }
}
