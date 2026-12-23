import * as THREE from 'three'
import { ROAD_HALF_WIDTH } from './RoadMesh'
import type { RoutePath } from './RoutePath'
import type { Language } from './roadside'

const POST_OFFSET = ROAD_HALF_WIDTH + 0.8
const POST_FOOT = 3 // posts reach this far below the road, so they meet the ground on an embankment
const BANNER_TOP = 6.4
const BANNER_H = 1.3
const LINE_DEPTH = 1 // the checkered line, along the road
const SQUARE_M = 0.5
const PX_PER_M = 256

const WORD: Record<Language, string> = { fr: 'ARRIVÉE', it: 'ARRIVO', other: 'FINISH' }

const checker = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, size: number) => {
  g.fillStyle = '#f4f4f0'
  g.fillRect(x, y, w, h)
  g.fillStyle = '#141416'
  for (let r = 0; r * size < h; r++)
    for (let c = 0; c * size < w; c++) if ((r + c) % 2) g.fillRect(x + c * size, y + r * size, size, size)
}

/** Checkered squares across the road, slightly worn like the painted line of a race finish. */
function lineTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas')
  cv.width = Math.round(2 * ROAD_HALF_WIDTH * PX_PER_M / 4)
  cv.height = Math.round(LINE_DEPTH * PX_PER_M / 4)
  const g = cv.getContext('2d')!
  checker(g, 0, 0, cv.width, cv.height, (SQUARE_M * PX_PER_M) / 4)
  g.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 120; i++) {
    g.fillStyle = `rgba(0,0,0,${0.1 + Math.random() * 0.3})`
    g.beginPath()
    g.arc(Math.random() * cv.width, Math.random() * cv.height, 1 + Math.random() * 4, 0, Math.PI * 2)
    g.fill()
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** The banner: the word in white on the app's orange, a checkered band at either end. */
function bannerTexture(word: string, w: number): THREE.CanvasTexture {
  const cv = document.createElement('canvas')
  cv.width = Math.round(w * PX_PER_M / 2)
  cv.height = Math.round(BANNER_H * PX_PER_M / 2)
  const g = cv.getContext('2d')!
  const W = cv.width
  const H = cv.height
  g.fillStyle = '#e5531f'
  g.fillRect(0, 0, W, H)
  const band = H * 0.8
  const sq = H / 4
  checker(g, 0, 0, band, H, sq)
  checker(g, W - band, 0, band, H, sq)
  g.fillStyle = '#ffffff'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  let size = H * 0.62
  do g.font = `800 ${size}px "Space Grotesk", "DM Sans", "Helvetica Neue", Arial, sans-serif`
  while (g.measureText(word).width > W - 2 * band - H * 0.6 && --size > 8)
  g.fillText(word, W / 2, H * 0.54)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/**
 * A finish gantry over the road at `atM` (the end of the route; on a loop also its start):
 * two posts, a banner reading FINISH (ARRIVÉE / ARRIVO where the signs are French or Italian)
 * and a checkered line across the road. Its `userData.center` lets the scene hide it far away.
 */
export function buildFinishLine(path: RoutePath, atM: number, lang: Language, velodrome = false): THREE.Group {
  const pos = new THREE.Vector3()
  const tan = new THREE.Vector3()
  path.sample(atM, pos, tan)
  const fwd = tan.setY(0).normalize()
  const group = new THREE.Group()
  group.name = 'Finish'
  group.position.copy(pos)
  group.lookAt(pos.clone().sub(fwd)) // +z faces the oncoming rider, x across the road
  group.userData.center = pos.clone()

  const line = new THREE.Mesh(
    new THREE.PlaneGeometry(2 * ROAD_HALF_WIDTH, LINE_DEPTH).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      map: lineTexture(), transparent: true, depthWrite: false, roughness: 0.8,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }),
  )
  line.position.y = 0.045
  line.receiveShadow = true
  group.add(line)

  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2c31, metalness: 0.6, roughness: 0.45 })
  const postH = BANNER_TOP + POST_FOOT
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, postH, 0.32), steel)
    post.position.set(side * POST_OFFSET, postH / 2 - POST_FOOT, 0)
    post.castShadow = true
    group.add(post)
  }
  const span = 2 * POST_OFFSET + 0.32
  const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 0.22, 0.32), steel)
  beam.position.y = BANNER_TOP + 0.11
  beam.castShadow = true
  group.add(beam)

  // The same face both ways: from behind (a drone, the next lap) it still reads the right way round.
  const face = new THREE.MeshLambertMaterial({ map: bannerTexture(velodrome ? 'ROUBAIX  ·  ARRIVÉE' : WORD[lang], span) })
  const edge = new THREE.MeshLambertMaterial({ color: 0xc43d12 })
  const banner = new THREE.Mesh(new THREE.BoxGeometry(span, BANNER_H, 0.12), [edge, edge, edge, edge, face, face])
  banner.position.y = BANNER_TOP - BANNER_H / 2
  banner.castShadow = true
  group.add(banner)
  return group
}
