import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** Complete, intersecting crowns for both the colour and shadow passes.
 * Each panel spans the trunk. Even at grazing angles another panel covers
 * the centre, and the same branches stay attached as the camera passes. */
export function canopyVolume(data: { dimensions: number[]; outline: number[] }, distant = false) {
  const width = data.dimensions[0] * 11 / data.dimensions[1]
  // Distant panels use the same three views and UV projection. Enclose
  // every original row so no part of the silhouette disappears at the join.
  const rows = distant ? 2 : (data.outline.length - 1) / 2
  // Three planes 60° apart, using the nearest available 45° source views.
  const panels = [0, 1, 3].map((frame, k) => {
    const panel = new THREE.PlaneGeometry(width, 11, 1, rows).translate(0, 5.5, 0)
    const { position, uv } = panel.attributes
    for (let i = 0; i < position.count; i++) {
      const row = Math.floor(i / 2) * 2
      const extent = distant ? Math.max(...data.outline) : Math.max(...data.outline.slice(Math.max(0, row - 1), row + 2))
      position.setX(i, position.getX(i) * extent)
      const u = 0.5 + (uv.getX(i) - 0.5) * extent
      uv.setXY(i, (frame + 0.006 + 0.988 * u) / 4, (1.006 + 0.988 * uv.getY(i)) / 2)
    }
    return panel.rotateY(k * Math.PI / 3)
  })
  return mergeGeometries(panels)!
}
