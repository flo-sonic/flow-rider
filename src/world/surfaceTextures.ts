import * as THREE from 'three'
import { rng, valueNoise } from './noise'

// Bake the detail once. Wrap strokes at both edges so mipmaps and anisotropic
// filtering work across tiles without extra runtime texture lookups.
function surface(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, rand: () => number) => void) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!, rng(w * 37 + h))
  const map = new THREE.CanvasTexture(c)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.anisotropy = 8
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

function grain(g: CanvasRenderingContext2D, rand: () => number, contrast: number) {
  const { width, height } = g.canvas
  const pixels = g.getImageData(0, 0, width, height)
  const data = pixels.data
  for (let i = 0; i < data.length; i += 4) {
    const n = (rand() + rand() - 1) * contrast
    for (let j = 0; j < 3; j++) data[i + j] += n
  }
  g.putImageData(pixels, 0, 0)
}

function chips(g: CanvasRenderingContext2D, rand: () => number, count: number, size: number) {
  const { width, height } = g.canvas
  for (let i = 0; i < count; i++) {
    const x = rand() * width, y = rand() * height, r = size * (0.1 + rand() ** 3)
    g.fillStyle = rand() < 0.45 ? 'rgba(32,26,23,.16)' : 'rgba(255,249,230,.12)'
    g.fillRect(x, y, r, r * 0.7)
    if (x + r > width) g.fillRect(x - width, y, r, r * 0.7)
    if (y + r > height) g.fillRect(x, y - height, r, r * 0.7)
  }
}

export function passAsphalt(unmarked = false) {
  return surface(512, 2048, (g, rand) => {
    const gradient = g.createLinearGradient(0, 0, 512, 0)
    // Toned aggregate with scuffed wheel paths and accumulated grit near the edges.
    for (let i = 0; i <= 2; i++) {
      const o = 0.5 * i
      gradient.addColorStop(o, i === 1 || unmarked ? '#837e76' : '#a0968a')
      if (i === 2) break
      for (const [k, color] of [[0.065, '#817b74'], [0.14, '#756f6b'], [0.25, '#827d78'],
        [0.36, '#76726f'], [0.44, '#807b75']] as const) gradient.addColorStop(o + k, color)
    }
    g.fillStyle = gradient
    g.fillRect(0, 0, 512, 2048)
    if (unmarked) {
      // The paint shader owns the lines. The tile contains aggregate and repair seams only.
      g.fillStyle = '#14233659'
      g.fillRect(0, 0, 512, 2048)
      for (let i = 0; i < 140; i++) {
        const x = rand() * 512, y = rand() * 2048, w = 3 + rand() ** 2 * 80, h = 12 + rand() * 160
        g.fillStyle = rand() < 0.6 ? '#22262d12' : '#cbb89c0d'
        for (const u of [x, x - 512]) for (const v of [y, y - 2048]) g.fillRect(u, v, w, h)
      }
      for (let i = 0; i < 28; i++) {
        let x = 25 + rand() * 462, y = rand() * 1800
        g.beginPath()
        g.moveTo(x, y)
        for (let k = 0; k < 15; k++) { x += (rand() - 0.5) * 16; y += rand() * 14; g.lineTo(x, y) }
        g.lineWidth = 0.6 + rand() * 1.6
        g.strokeStyle = '#1c202845'
        g.stroke()
      }
      chips(g, rand, 44000, 3)
      grain(g, rand, 31)
      return
    }
    for (const x of [18, 256, 494]) {
      for (let y = 0; y < 2048; y++) {
        if (x === 256 && y % 512 >= 256) continue
        g.fillStyle = rand() < 0.075 ? '#bcb9ad' : '#dedbd0'
        g.fillRect(x - 5 + rand(), y, 9 + rand(), 1)
      }
    }
    // Scour the road margins, break up paint and leave fines in the gutter.
    for (let i = 0; i < 14500; i++) {
      const x = rand() ** 2 * 29
      g.fillStyle = rand() < 0.6 ? '#564f4852' : '#f7e9c759'
      g.fillRect(rand() < 0.5 ? x : 512 - x, rand() * 2048, 0.8 + rand() * 2.4, 1 + rand() * 4)
    }
    chips(g, rand, 44000, 3)
    grain(g, rand, 25)
  })
}

export function shoulder() {
  return surface(128, 512, (g, rand) => {
    const gradient = g.createLinearGradient(0, 0, 128, 0)
    gradient.addColorStop(0, '#716d65')
    gradient.addColorStop(0.18, '#b6ac98')
    gradient.addColorStop(0.46, '#a49a85')
    gradient.addColorStop(0.65, '#776e61')
    gradient.addColorStop(1, '#948a76')
    g.fillStyle = gradient
    g.fillRect(0, 0, 128, 512)
    chips(g, rand, 6900, 6)
    grain(g, rand, 75)
  })
}

export function groundGrain() {
  return surface(512, 512, (g, rand) => {
    // Periodic turf and mineral mottling, down to individual blades.
    const pixels = g.createImageData(512, 512)
    for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
      let shade = 0
      for (let period = 128; period >= 4; period /= 2) {
        const u = x / period, v = y / period, n = 512 / period
        const a = valueNoise(u, v), b = valueNoise(u - n, v)
        const c = valueNoise(u, v - n), d = valueNoise(u - n, v - n)
        shade += (a + (b - a) * x / 512) * (1 - y / 512) + (c + (d - c) * x / 512) * y / 512
      }
      const l = 198 + shade * 28 + (rand() - 0.5) * 85
      pixels.data.set([l, l, l - 5, 255], 4 * (y * 512 + x))
    }
    g.putImageData(pixels, 0, 0)
    chips(g, rand, 9000, 4)
    chips(g, rand, 28000, 2)
  })
}

export function masonry(varied = false) {
  const w = varied ? 1024 : 512
  return surface(w, 256, (g, rand) => {
    g.fillStyle = '#615c56'
    g.fillRect(0, 0, w, 256)
    for (let j = 0; j < 8; j++) {
      const n = 6 + Math.floor(rand() * 4)
      let x = -rand() * 60
      for (let i = 0; i < n; i++) {
        const w = i === n - 1 ? 512 - x : (512 - x) / (n - i) * (0.76 + 0.44 * rand())
        const v = 120 + Math.floor(rand() * 52)
        g.fillStyle = `rgb(${v + 6},${v + 2},${v - 6})`
        g.beginPath()
        g.roundRect(x, j * 32, w - 2, 30, 2 + rand() * 5)
        g.fill()
        g.fillStyle = '#ffffff38'
        g.fillRect(x + 4, j * 32 + 1, w - 10, 2)
        x += w
      }
    }
    // Lighter coping over a weather-stained joint.
    g.fillStyle = '#35291870'
    g.fillRect(0, 146, 512, 7)
    for (let x = 0; x < 512; x += 64) {
      g.fillStyle = 'rgba(242,232,210,' + (0.25 + 0.19 * rand()) + ')'
      g.fillRect(x, 120, 62, 26)
    }
    chips(g, rand, 8200, 5)
    grain(g, rand, 48)
    if (varied) {
      for (let y = 0; y < 256; y += 32) {
        const widths = Array.from({ length: 10 + Math.floor(rand() * 5) }, () => 37 + rand() * 85)
        const sum = widths.reduce((a, b) => a + b, 0)
        const offset = rand() * w
        let x = offset
        for (const width of widths) {
          const dx = width * w / sum
          const l = 119 + Math.floor(rand() * 61)
          for (const start of [x, x - w]) {
            g.fillStyle = '#655e56'
            g.fillRect(start, y, dx, 32)
            g.fillStyle = `rgb(${l + 6},${l + 2},${l - 6})`
            g.beginPath()
            g.roundRect(start, y + 1, dx - 2, 29, 1 + rand() * 3)
            g.fill()
          }
          x += dx
        }
      }
      chips(g, rand, 14000, 5)
      grain(g, rand, 59)
    }
  })
}

// Keep the gutters close to the average frame colour. White padding bled
// into narrow panes as filtering switched mip levels at oblique angles.
export function openings(windows?: HTMLImageElement, joinery?: HTMLImageElement, northernWindows?: HTMLImageElement) {
  const map = surface(512, 256, (g, rand) => {
    for (let i = 0; i < 4; i++) {
      const door = i === 3
      g.fillStyle = door ? '#4c3627' : '#736d61'
      g.fillRect(i * 128, 0, 128, 256)
      g.save()
      g.translate(i * 128 + 8, 24)
      if (door && joinery) {
        g.drawImage(joinery, 0, 0, joinery.width / 2 - 3, joinery.height, 0, 0, 112, 208)
      } else if (door) {
        // 112 × 208 px for a 1.04 × 2.1 m door: a jamb round the top and sides only, so it
        // meets the step; a panelled leaf with a small glazed light, a handle and a kick plate.
        // (Drawn on past the foot, so filtering never bleeds the white page into it.)
        g.fillStyle = '#3a2b21'
        g.fillRect(0, 0, 112, 230)
        g.fillStyle = '#7a5235'
        g.fillRect(8, 8, 96, 222)
        for (let j = 0; j < 9; j++) {
          g.fillStyle = `rgba(${j % 2 ? '40,24,14' : '255,226,180'},0.07)`
          g.fillRect(8 + j * 10.7, 8, 10.7, 200)
        }
        const panel = (x: number, y: number, w: number, h: number) => {
          g.fillStyle = '#5a3a24'
          g.fillRect(x, y, w, h)
          g.fillStyle = '#9a6c47'
          g.fillRect(x + 3, y + 3, w - 6, h - 6)
          g.fillStyle = '#86593a'
          g.fillRect(x + 7, y + 7, w - 14, h - 14)
        }
        // Glazed light with a cross bar.
        g.fillStyle = '#4a3020'
        g.fillRect(22, 18, 68, 44)
        const glass = g.createLinearGradient(0, 22, 0, 58)
        glass.addColorStop(0, '#8fa6b0')
        glass.addColorStop(1, '#2b363c')
        g.fillStyle = glass
        g.fillRect(26, 22, 60, 36)
        g.fillStyle = '#4a3020'
        g.fillRect(54, 22, 4, 36)
        panel(18, 74, 34, 56)
        panel(60, 74, 34, 56)
        panel(18, 138, 34, 52)
        panel(60, 138, 34, 52)
        // Handle and lock plate, kick plate along the foot.
        g.fillStyle = '#2b2520'
        g.fillRect(88, 116, 8, 22)
        g.fillStyle = '#d8b06a'
        g.fillRect(84, 118, 16, 4)
        g.fillStyle = '#4b3324'
        g.fillRect(8, 196, 96, 34)
        // Shadow under the head of the jamb.
        g.fillStyle = '#00000040'
        g.fillRect(8, 8, 96, 6)
      } else if (windows || northernWindows) {
        // Northern routes replace the two timber variants with a painted
        // sash and transom casement. Keep the centre white casement.
        const northern = northernWindows && (i !== 1 || !windows)
        const sheet = northern ? northernWindows : windows!
        const tile = northern ? (i === 0 ? 2 : 3) : i
        const half = sheet.width / 2
        g.drawImage(sheet, (tile % 2) * half + 4, Math.floor(tile / 2) * half + 4,
          half - 8, half - 8, 0, 0, 112, 208)
        const shadow = g.createLinearGradient(0, 0, 0, 208)
        shadow.addColorStop(0, '#170f0ac0')
        shadow.addColorStop(0.24, '#170f0a25')
        shadow.addColorStop(1, '#170f0a00')
        g.fillStyle = shadow
        g.fillRect(0, 0, 112, 208)
      } else {
        g.fillStyle = '#b7ac95'
        g.fillRect(0, 0, 112, 208)
        g.fillStyle = '#4c3a2f'
        g.fillRect(6, 6, 100, 196)
        const glass = g.createLinearGradient(0, 0, 0, 200)
        glass.addColorStop(0, '#a3bcc9')
        glass.addColorStop(0.52, '#425863')
        glass.addColorStop(1, '#222a32')
        g.fillStyle = glass
        g.fillRect(11, 10, 90, 184)
        // A broken treeline reflection and the shadow from the window reveal.
        g.fillStyle = '#18292cb0'
        g.beginPath()
        g.moveTo(11, 194)
        for (let x = 11; x <= 101; x += 2) g.lineTo(x, 94 + i * 7 + Math.sin(x / 16) * 13 + rand() * 11)
        g.lineTo(101, 194)
        g.fill()
        // Soft folds seen through the glazing. Keep the sash in front of the fabric.
        if (i !== 0) {
          for (let x = 11; x < 101; x += 2) {
            const edge = Math.min(x - 11, 101 - x)
            const length = i === 1 ? 64 + Math.sin(x) * 2 : 184
            if (i === 2 && edge > 20) continue
            g.fillStyle = `rgba(232,222,199,${0.46 + 0.18 * Math.sin(x * 0.77)})`
            g.fillRect(x, 10, 2, length)
          }
        }
        g.fillStyle = '#17151090'
        g.fillRect(10, 9, 8, 184)
        g.fillRect(11, 9, 91, 13)
        g.fillStyle = '#d1c5aa'
        g.fillRect(53, 8, 6, 190)
        g.fillRect(10, 74, 92, 6)
        g.fillStyle = '#32282255'
        g.fillRect(7, 5, 97, 23 + i * 12)
        g.fillStyle = '#938573'
        g.fillRect(0, 198, 112, 9)
      }
      g.restore()
    }
    grain(g, rand, 9)
  })
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping
  return map
}

// Bake branch structure and self-shading once. Colour varies along each
// bough, with light catching the upper sprays and exposed ends.
export function crown(species: 'spruce' | 'larch' | 'broadleaf') {
  const larch = species === 'larch'
  const broad = species === 'broadleaf'
  const map = surface(512, 1024, g => {
    const rand = rng(larch ? 451 : broad ? 81 : 119)
    const stroke = (x: number, y: number, u: number, v: number, width: number, color: string) => {
      g.strokeStyle = color
      g.lineWidth = width
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(u, v)
      g.stroke()
    }
    const palette = Array.from({ length: 64 }, (_, i) => {
      const k = 0.18 + i / 40
      const rgb = broad ? [126,145,67] : larch ? [122,129,72] : [82,100,73]
      return 'rgb(' + rgb.map(c => Math.round(c * k)).join(',') + ')'
    })
    for (let i = 0; i < 80; i++) {
      stroke(256, i * 13, 256, i * 13 + 14, 2 + i * 0.22, '#574331')
    }
    const layers = broad ? 98 : larch ? 44 : 85
    for (let i = layers; i > 0; i--) {
      const t = i / layers
      const y = 8 + t * (broad ? 650 : larch ? 740 : 820)
      const reach = broad ? Math.sin(Math.PI * (0.03 + t * 0.91)) : Math.pow(t, 0.72)
      const drift = (rand() - 0.55) * 55 + (larch ? -22 : 0)
      const length = (i % 2 ? 1 : -1) * (8 + reach * (92 + rand() * 124))
      const fall = broad ? -50 : drift + length * length * 0.0015
      const lit = rand() * 22 + (1 - t) * 11
      stroke(256, y, 256 + length, y + fall, 2.4, '#463929')
      for (let j = 0; j < 35; j++) {
        const u = rand(), x = 256 + length * u, z = y + fall * u
        const dx = (rand() - 0.37) * 58 + length * 0.06
        const dy = (broad ? -55 : larch ? 22 : 44) * (1.3 - u * 0.6) * rand()
        const shade = lit + rand() * 17 + u * 18
        for (let k = 0; k < 8; k++) {
          const f = k / 10, a = x + f * dx, b = z + f * dy
          stroke(a, b, a + (rand() - 0.5) * 23, b + (rand() - 0.32) * 28,
            broad ? 8 : 2 + rand() * 3, palette[Math.min(63, Math.floor(shade + rand() * 10))])
        }
      }
    }
  })
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping
  map.anisotropy = 1
  return map
}

export function meadow(pass = false) {
  const map = surface(512, 128, (g, rand) => {
    for (let i = 0; i < 480; i++) {
      const x = rand() * 512
      const tuft = Math.sin(x * 0.064) * 0.15 + Math.sin(x * 0.13) * 0.12
      const height = Math.sin(Math.PI * x / 512) ** 0.42 * (0.66 + tuft)
      const y = 124 - height * (30 + 110 * rand())
      const k = 0.55 + rand() * 0.75
      g.fillStyle = `rgb(${165*k},${168*k},${102*k})`
      g.beginPath()
      g.moveTo(x, 128)
      if (pass) {
        const lean = 28 * Math.sin(x * .042) + 60 * (rand() - .5)
        g.quadraticCurveTo(x + lean * .12, (128 + y) * .5, x + lean, y)
        if (i % 11 === 0) {
          g.lineTo(x + lean + 2.3, y + 7)
          g.lineTo(x + lean * .78, y + 11)
        }
        g.quadraticCurveTo(x + 3 + lean * .12, (128 + y) * .5, x + 3, 128)
      } else g.lineTo(x + 65 * (rand() - 0.5), y)
      g.lineTo(x + rand() * 4, 128)
      g.fill()
    }
    g.globalCompositeOperation = 'source-atop'
    const shade = g.createLinearGradient(0, 56, 0, 128)
    shade.addColorStop(0, '#241d0700')
    shade.addColorStop(1, '#70633684')
    g.fillStyle = shade
    g.fillRect(0, 0, 512, 128)
  })
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping
  map.anisotropy = 1
  return map
}

/** Broken mineral seams and spalls, reused across all exposed rock faces. */
export function strata() {
  return surface(512, 512, (g, rand) => {
    g.fillStyle = '#cbc6bc'
    g.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 1200; i++) {
      const x = rand() * 512, y = rand() * 512
      const length = 6 + 146 * rand() ** 3
      for (const offset of [0, -512]) {
        g.beginPath()
        g.moveTo(x + offset, y)
        g.lineTo(x + offset + length, y + rand() * 6)
        g.lineTo(x + offset + length * 0.35, y + 1 + rand() ** 3 * 28)
        g.fillStyle = i % 3 ? '#30272144' : '#f9f8ef66'
        g.fill()
      }
    }
    chips(g, rand, 15000, 4)
    grain(g, rand, 98)
  })
}

/** Layered sprays of low alpine scrub. Keep the lower stems in shade. */
export function underbrush() {
  const map = surface(384, 192, (g, rand) => {
    for (let i = 0; i < 95; i++) {
      const t = rand() * 2 - 1
      const x = 192 + t * 170
      const height = (132 + 38 * rand()) * (1 - 0.63 * Math.abs(t)) * (0.4 + rand() * 0.6)
      const foot = 192 + t * 98
      g.strokeStyle = '#524025'
      g.lineWidth = 2
      g.beginPath()
      g.moveTo(foot, 192)
      g.lineTo(x, 192 - height)
      g.stroke()
      for (let j = 0; j < 80; j++) {
        const f = rand(), side = rand() * 2 - 1
        const u = foot + (x - foot) * f + 15 * side
        const v = 186 - height * f - 8 * rand()
        const light = (0.64 + rand() * 0.54) * (1.56 - v / 165)
        g.fillStyle = 'rgb(' + [119, 142, 58].map(c => Math.round(c * light)).join(',') + ')'
        g.beginPath()
        g.ellipse(u, v, 2 + rand(), 4 + 5 * rand(), side * 1.3, 0, Math.PI * 2)
        g.fill()
      }
    }
  })
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping
  map.anisotropy = 1
  return map
}

/** A trained vine canopy seen from the side: dense leaves with a ragged top, repeating along the row. */
export function vineLeaves() {
  const map = surface(256, 128, (g, rand) => {
    for (let i = 0; i < 1500; i++) {
      const x = rand() * 256
      const top = 10 + 16 * (0.5 + 0.5 * valueNoise(x / 19, 0, 61)) + 8 * rand()
      const y = top + (128 - top) * rand() ** 0.8
      const light = (0.62 + rand() * 0.5) * (1.28 - 0.5 * y / 128)
      const rx = 3 + 3 * rand(), ry = 2.4 + 2.6 * rand(), turn = rand() * 3.1
      g.fillStyle = 'rgb(' + [112, 142, 56].map(c => Math.round(c * light)).join(',') + ')'
      // Wrap leaves at both ends so neighbouring pieces of a row join.
      for (const u of [x - 256, x, x + 256]) {
        g.beginPath()
        g.ellipse(u, y, rx, ry, turn, 0, Math.PI * 2)
        g.fill()
      }
    }
  })
  map.wrapT = THREE.ClampToEdgeWrapping
  map.anisotropy = 4
  return map
}

/** One foliage spray for the near crowns, base on the left and tip on the
 * right: needles along side twigs for conifers, overlapping leaves for
 * broadleaf. Hue and highlights only; the geometry adds inner shade. */
export function spray(species: 'spruce' | 'larch' | 'broadleaf') {
  const larch = species === 'larch', broad = species === 'broadleaf'
  const map = surface(256, 256, g => {
    const rand = rng(larch ? 313 : broad ? 271 : 197)
    const rgb = broad ? [118, 140, 62] : larch ? [128, 138, 70] : [74, 98, 64]
    const tone = (k: number) => 'rgb(' + rgb.map(c => Math.min(255, Math.round(c * k))).join(',') + ')'
    g.lineCap = 'round'
    if (broad) {
      for (let i = 0; i < 260; i++) {
        const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 104
        const x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r * 0.86
        g.fillStyle = tone(0.62 + rand() * 0.62 + (128 - y) / 420)
        g.beginPath()
        g.ellipse(x, y, 5 + rand() * 4, 9 + rand() * 6, rand() * 3.14, 0, Math.PI * 2)
        g.fill()
      }
      return
    }
    // Main twig from base to tip, side twigs alternating, needles around each.
    const twigs: number[][] = [[10, 128, 246, 128 + (rand() - 0.5) * 10]]
    for (let i = 0; i < (larch ? 9 : 14); i++) {
      const x = 26 + i * (larch ? 22 : 15) + rand() * 6, side = i % 2 ? 1 : -1
      const length = (larch ? 44 : 78) * (1 - x / 330) * (0.7 + rand() * 0.4)
      twigs.push([x, 128, x + length * 0.8, 128 + side * length])
    }
    for (const [x0, y0, x1, y1] of twigs) {
      g.strokeStyle = '#4a3a28'
      g.lineWidth = 2
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke()
      const n = larch ? 44 : 70
      for (let j = 0; j < n; j++) {
        const f = rand(), x = x0 + (x1 - x0) * f, y = y0 + (y1 - y0) * f
        if (larch) {
          // Soft tufts of short needles.
          for (let k = 0; k < 12; k++) {
            const a = rand() * Math.PI * 2, l = 6 + rand() * 9
            g.strokeStyle = tone(0.8 + rand() * 0.6)
            g.lineWidth = 1.4
            g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke()
          }
          continue
        }
        const side = rand() < 0.5 ? -1 : 1, l = 7 + rand() * 9
        g.strokeStyle = tone(0.6 + rand() * 0.55 + (side < 0 ? 0.18 : -0.05))
        g.lineWidth = 1.8 + rand() * 1.2
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + l * 0.45, y + side * l); g.stroke()
      }
    }
  })
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping
  map.anisotropy = 4
  return map
}

/** Near-crown atlas: the painted crown on the left half, one spray top right. */
export function nearAtlas(species: 'spruce' | 'larch' | 'broadleaf', canopy?: HTMLImageElement, photoTwig?: HTMLImageElement) {
  const painted = crown(species), twig = spray(species)
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 1024
  const g = c.getContext('2d')!
  if (canopy) g.drawImage(canopy, 0, 0, canopy.width / 4, canopy.height / 2, 0, 0, 512, 1024)
  else g.drawImage(painted.image as HTMLCanvasElement, 0, 0, 512, 1024)
  g.drawImage(photoTwig ?? twig.image as HTMLCanvasElement, 512, 0, 512, 512)
  painted.dispose()
  twig.dispose()
  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}

/** Building surfaces: eleven periodic 256 px layers of an array texture, so the
 * GPU repeats and mipmaps them. Grey layers hold a brightness factor (×1.6 in
 * the shader); the flower and vegetable-bed layers hold colour. Layer order and sizes match
 * Pattern and TILE_M in BuildingMesh. */
export function buildingSurfaces(weathered = false, finishes?: HTMLImageElement, joinery?: HTMLImageElement, brickSlate?: HTMLImageElement) {
  const T = 240, LAYER = 256
  const layer = document.createElement('canvas')
  layer.width = layer.height = LAYER
  const out = layer.getContext('2d', { willReadFrequently: true })!
  const grey = (v: number, a = 1) => `rgba(${v | 0},${v | 0},${v | 0},${a})`
  const tiles: ((g: CanvasRenderingContext2D, rand: () => number, wrap: (draw: (dx: number, dy: number) => void) => void) => void)[] = [
    // 0 plaster, 3 m: soft blotches and thin rain streaks.
    (g, rand, wrap) => {
      g.fillStyle = grey(150); g.fillRect(0, 0, T, T)
      for (let i = 0; i < 70; i++) {
        const x = rand() * T, y = rand() * T, r = 12 + rand() * 46, v = rand() < 0.5 ? 120 : 172
        wrap((dx, dy) => {
          const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r)
          gr.addColorStop(0, grey(v, weathered ? 0.30 : 0.16)); gr.addColorStop(1, grey(v, 0))
          g.fillStyle = gr; g.fillRect(x + dx - r, y + dy - r, 2 * r, 2 * r)
        })
      }
      for (let i = 0; i < 14; i++) {
        const x = rand() * T, y = rand() * T, h = 30 + rand() * 90
        wrap((dx, dy) => { g.fillStyle = grey(118, weathered ? 0.22 : 0.12); g.fillRect(x + dx, y + dy, 1.5 + rand() * 2, h) })
      }
    },
    // 1 boards, 1.6 m: eight 20 cm boards with grain and dark seams.
    (g, rand) => {
      for (let i = 0; i < 8; i++) {
        g.fillStyle = grey(128 + rand() * 50); g.fillRect(i * 30, 0, 30, T)
        for (let j = 0; j < 7; j++) { g.fillStyle = grey(110 + rand() * 60, 0.35); g.fillRect(i * 30 + 3 + rand() * 24, 0, 1, T) }
        g.fillStyle = grey(55); g.fillRect(i * 30, 0, 2, T)
      }
    },
    // 2 stone, 2.4 × 1.92 m: six uneven courses of rubble in pale mortar.
    (g, rand, wrap) => {
      // Stagger the joints, wrapping the last stone of each course across the seam.
      g.fillStyle = grey(125); g.fillRect(0, 0, T, T)
      for (let row = 0; row < 6; row++) {
        const start = rand() * 45, count = 4 + Math.floor(rand() * 3)
        let x = start
        for (let i = 1; i <= count; i++) {
          const end = start + i * T / count + (i === count ? 0 : rand() * 16 - 8)
          const w = end - x, y = row * 40, tone = 117 + rand() * 64
          const points = [[1, 6], [6, 2], [w * 0.6, 1], [w - 5, 2], [w - 1, 7],
            [w - 2, 35], [w - 7, 38], [w * 0.35, 39], [4, 37], [1, 31]]
            .map(([u, v]) => [x + u + rand() * 2 - 1, y + v + rand() * 2 - 1])
          wrap((dx, dy) => {
            g.beginPath()
            for (const [u, v] of points) g.lineTo(u + dx, v + dy)
            g.closePath()
            const relief = g.createLinearGradient(0, y + dy, 0, y + dy + 40)
            relief.addColorStop(0, grey(tone * 0.58))
            relief.addColorStop(0.14, grey(tone * 0.88))
            relief.addColorStop(0.91, grey(tone))
            relief.addColorStop(1, grey(tone * 1.23))
            g.fillStyle = relief
            g.fill()
          })
          x = end
        }
      }
      for (let i = 0; i < 1600; i++) {
        const x = rand() * T, y = rand() * T, radius = 0.4 + rand() ** 3 * 5
        g.fillStyle = grey(rand() < 0.5 ? 220 : 46, 0.13)
        wrap((dx, dy) => {
          g.beginPath(); g.ellipse(x + dx, y + dy, radius, radius * 0.55, -0.3, 0, Math.PI * 2); g.fill()
        })
      }
    },
    // 3 shingles, 1.04 × 1.52 m: eight staggered rows, a shadow under each row's edge.
    (g, rand) => {
      for (let row = 0; row < 8; row++) for (let c = -1; c < 9; c++) {
        const x = c * 30 + (row % 2) * 15
        g.fillStyle = grey(118 + rand() * 62); g.fillRect(x + 1, row * 30, 28, 30)
        const sh = g.createLinearGradient(0, row * 30, 0, row * 30 + 9)
        sh.addColorStop(0, grey(50, 0.55)); sh.addColorStop(1, grey(50, 0))
        g.fillStyle = sh; g.fillRect(x, row * 30, 30, 9)
      }
    },
    // 4 slate, 2.4 × 1.68 m: larger plates, six rows.
    (g, rand) => {
      for (let row = 0; row < 6; row++) for (let c = -1; c < 9; c++) {
        const x = c * 30 + (row % 2) * 15
        g.fillStyle = grey(120 + rand() * 55); g.fillRect(x + 1, row * 40, 28, 40)
        const sh = g.createLinearGradient(0, row * 40, 0, row * 40 + 10)
        sh.addColorStop(0, grey(45, 0.6)); sh.addColorStop(1, grey(45, 0))
        g.fillStyle = sh; g.fillRect(x, row * 40, 30, 10)
      }
    },
    // 5 railing, 1.2 × 1.0 m: sawn boards with a cut-out and a top rail.
    (g, rand) => {
      for (let i = 0; i < 8; i++) {
        g.fillStyle = grey(130 + rand() * 40); g.fillRect(i * 30, 0, 30, T)
        g.fillStyle = grey(60); g.fillRect(i * 30, 0, 2, T)
        g.fillStyle = grey(35); g.beginPath(); g.ellipse(i * 30 + 15, T * 0.55, 5, 16, 0, 0, Math.PI * 2); g.fill()
      }
      g.fillStyle = grey(100); g.fillRect(0, T * 0.88, T, T * 0.12)
    },
    // 6 flowers, 0.8 m: geranium heads over leaves (colour, linear).
    (g, rand, wrap) => {
      g.fillStyle = 'rgb(40,66,22)'; g.fillRect(0, 0, T, T)
      for (let i = 0; i < 260; i++) {
        const x = rand() * T, y = rand() * T, r = 4 + rand() * 6
        const c = `rgb(${30 + rand() * 30 | 0},${55 + rand() * 45 | 0},${18 + rand() * 18 | 0})`
        wrap((dx, dy) => { g.fillStyle = c; g.beginPath(); g.arc(x + dx, y + dy, r, 0, Math.PI * 2); g.fill() })
      }
      for (let i = 0; i < 70; i++) {
        const x = rand() * T, y = rand() * T, pink = rand() < 0.25
        wrap((dx, dy) => {
          for (let k = 0; k < 7; k++) {
            g.fillStyle = pink ? 'rgb(190,70,110)' : `rgb(${150 + rand() * 40 | 0},10,14)`
            g.beginPath(); g.arc(x + dx + (rand() - 0.5) * 12, y + dy + (rand() - 0.5) * 12, 3 + rand() * 2, 0, Math.PI * 2); g.fill()
          }
        })
      }
    },
    // 7 gravel, 2 m: packed fines with scattered pebbles.
    (g, rand, wrap) => {
      g.fillStyle = grey(150); g.fillRect(0, 0, T, T)
      for (let i = 0; i < 900; i++) {
        const x = rand() * T, y = rand() * T, r = 0.8 + rand() * 2.6, v = 95 + rand() * 120
        wrap((dx, dy) => { g.fillStyle = grey(v, 0.7); g.beginPath(); g.arc(x + dx, y + dy, r, 0, Math.PI * 2); g.fill() })
      }
    },
    // 8 vegetable bed, 1.2 m: dark soil, three rows of greens along it (colour, linear).
    (g, rand, wrap) => {
      g.fillStyle = 'rgb(52,40,30)'; g.fillRect(0, 0, T, T)
      for (let i = 0; i < 500; i++) {
        const x = rand() * T, y = rand() * T, v = 30 + rand() * 40
        g.fillStyle = `rgba(${v + 18 | 0},${v + 6 | 0},${v | 0},0.8)`; g.fillRect(x, y, 2 + rand() * 3, 2 + rand() * 3)
      }
      for (const row of [0.17, 0.5, 0.83]) for (let i = 0; i < 9; i++) {
        const x = (i + 0.5 + (rand() - 0.5) * 0.3) * T / 9, y = row * T, kale = rand() < 0.4
        wrap((dx, dy) => {
          for (let k = 0; k < 9; k++) {
            g.fillStyle = kale ? `rgb(${40 + rand() * 20 | 0},${78 + rand() * 30 | 0},${62 + rand() * 20 | 0})` : `rgb(${70 + rand() * 40 | 0},${120 + rand() * 40 | 0},${30 + rand() * 20 | 0})`
            g.beginPath(); g.arc(x + dx + (rand() - 0.5) * 16, y + dy + (rand() - 0.5) * 16, 4 + rand() * 4, 0, Math.PI * 2); g.fill()
          }
        })
      }
    },
  ]
  // Running bond with a 22 × 7.5 cm course at the configured tile size.
  // The added layer shares the existing material and draw batches.
  tiles.push((g, rand) => {
    g.fillStyle = grey(91); g.fillRect(0, 0, T, T)
    const w = T / 6, h = T / 20
    for (let row = 0; row < 20; row++) for (let col = -1; col <= 6; col++) {
      const x = col * w + (row % 2) * w * 0.5, y = row * h
      g.fillStyle = grey(139 + rand() * 33)
      g.fillRect(x + 1.3, y + 1, w - 2.6, h - 2)
      g.fillStyle = grey(110, 0.3); g.fillRect(x + 1.3, y + 1, w - 2.6, 1)
    }
  })
  // A pair of framed louvred panels. U runs from the hinge to the free edge.
  tiles.push((g, rand) => {
    g.fillStyle = grey(91); g.fillRect(0, 0, T, T)
    g.fillStyle = grey(181); g.fillRect(4, 2, T - 8, T - 4)
    for (const y of [14, 127]) {
      g.fillStyle = grey(48); g.fillRect(28, y, 184, 99)
      for (let j = 0; j < 11; j++) {
        g.fillStyle = grey(136 + rand() * 26); g.fillRect(32, y + j * 9, 176, 7)
        g.fillStyle = grey(235); g.fillRect(32, y + j * 9 + 5, 176, 2)
      }
    }
    for (const y of [19, 215]) {
      g.fillStyle = grey(38); g.fillRect(0, y, 49, 6)
      g.fillStyle = grey(170); g.fillRect(34, y + 2, 6, 2)
    }
  })
  if (joinery) {
    // Preserve the existing layer indices for the railing and flower boxes.
    for (const index of [5, 6]) {
      tiles[index] = g => {
        const half = joinery.width / 2
        g.save()
        g.translate(0, T)
        g.scale(1, -1)
        g.drawImage(joinery, half + 3, index === 5 ? 3 : half + 3, half - 6, half - 6, 0, 0, T, T)
        g.restore()
        const pixels = g.getImageData(0, 0, T, T)
        const data = pixels.data
        for (let i = 0; i < data.length; i += 4) {
          if (index === 5) {
            data[i] = data[i + 1] = data[i + 2] = 1.36 * data[i + 1]
          } else {
            for (let j = i; j < i + 3; j++) data[j] = 235 * (data[j] / 255) ** 2.2
          }
        }
        g.putImageData(pixels, 0, 0)
      }
    }
  }
  // House-only layers. Convert the sheet to relative brightness so the
  // seeded plaster, timber, stone and tile colours still differ by property.
  const finish = (sheet: HTMLImageElement, col: number, row: number, mean: number, contrast: number, roof = false) =>
    (g: CanvasRenderingContext2D) => {
      const half = sheet.width / 2
      g.save()
      // The first scanline maps to the base of walls, or to the ridge on roofs.
      if (!roof) { g.translate(0, T); g.scale(1, -1) }
      g.drawImage(sheet, half * col + 3, half * row + 3, half - 6, half - 6, 0, 0, T, T)
      g.restore()
      const pixels = g.getImageData(0, 0, T, T)
      const data = pixels.data
      for (let i = 0; i < data.length; i += 4) {
        const tone = (data[i] + 2 * data[i + 1] + data[i + 2]) / 4
        data[i] = data[i + 1] = data[i + 2] = 155 + (tone - mean) * contrast
      }
      g.putImageData(pixels, 0, 0)
    }
  if (finishes) tiles.push(
    finish(finishes, 1, 0, 217, 1.15), finish(finishes, 0, 0, 110, 1.65),
    finish(finishes, 0, 1, 137, 1.55), finish(finishes, 1, 1, 125, 1.65, true),
  )
  if (brickSlate) {
    tiles[9] = finish(brickSlate, 0, 0, 110, 1.85)
    tiles[4] = finish(brickSlate, 1, 0, 91, 1.75, true)
  }
  const data = new Uint8Array(LAYER * LAYER * 4 * tiles.length)
  tiles.forEach((draw, i) => {
    const c = document.createElement('canvas')
    c.width = c.height = T
    const g = c.getContext('2d')!
    const rand = rng(911 + i * 37)
    // Shapes crossing an edge are drawn again on the opposite side.
    const wrap = (fn: (dx: number, dy: number) => void) => { for (const dx of [-T, 0, T]) for (const dy of [-T, 0, T]) fn(dx, dy) }
    draw(g, rand, wrap)
    grain(g, rand, 10)
    // Scale the periodic tile to the layer, its neighbours drawn round it so the edges wrap.
    const k = LAYER / T
    for (const dx of [-T, 0, T]) for (const dy of [-T, 0, T]) out.drawImage(c, dx * k, dy * k, LAYER, LAYER)
    data.set(out.getImageData(0, 0, LAYER, LAYER).data, i * LAYER * LAYER * 4)
  })
  const map = new THREE.DataArrayTexture(data, LAYER, LAYER, tiles.length)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.colorSpace = THREE.NoColorSpace
  map.needsUpdate = true
  return map
}
