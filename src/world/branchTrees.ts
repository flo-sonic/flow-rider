import * as THREE from 'three'
import { rng } from './noise'
import type { Species } from './alpineGeometry'
import type { Wind } from './sway'

type V = THREE.Vector3
const point = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
interface Limb { a: V; b: V; r: number; tip: number }
interface Spray { root: V; axis: V; span: V; light: number; tile: number }
type Habit = 'pine' | 'cypress' | 'oak' | 'olive' | Species

/** Lobed, open-grown Mediterranean crowns, upright woodland trees and several
 * conifer forms. All dimensions in metres for an adult tree. */
function skeleton(habit: Habit) {
  const oak = habit === 'oak', olive = habit === 'olive'
  const pine = habit === 'pine', broad = habit === 'broadleaf' || oak || olive, larch = habit === 'larch'
  const random = rng(pine ? 431 : broad ? 981 : larch ? 553 : 625)
  const limbs: Limb[] = [], sprays: Spray[] = []
  const wood = (a: V, b: V, r: number, tip: number) => limbs.push({ a, b, r, tip })
  const radial = (azimuth: number, rise = 0) => point(Math.cos(azimuth), rise, Math.sin(azimuth))
  function spray(root: V, axis: V, roll: number, width: number, light: number) {
    const span = point(-axis.z, 0, axis.x).normalize().applyAxisAngle(axis.clone().normalize(), roll)
    sprays.push({ root, axis, span: span.multiplyScalar(width), light, tile: Math.floor(random() * 4) })
  }
  if (habit === 'cypress') {
    // A column of ascending sprays wrapped around a single central leader.
    wood(point(0, -.4, 0), point(0, 10.6, 0), .21, .018)
    for (let i = 0; i < 76; i++) {
      const t = i / 76, angle = 2.4 * i + .4 * random()
      const reach = (.78 + .23 * random()) * (1 - .86 * t ** 2.4)
      const root = point(0, .84 + t * 9.55, 0)
      const tip = root.clone().addScaledVector(radial(angle), reach * .75)
      tip.y += .48 + random() * .23
      wood(root, tip, .047 - t * .036, .01)
      for (let k = -1; k <= 1; k++) {
        const axis = radial(angle + .48 * k).multiplyScalar(reach * .49)
        axis.y = .79 + reach * (.85 + random() * .74)
        spray(root.clone().lerp(tip, .66), axis, k * 1.1, reach * 1.23, .62 + t * .27 + random() * .26)
      }
    }
  } else if (broad || pine) {
    const fork = point(pine ? .54 : .15, pine ? 2.85 : oak || olive ? 1.67 : 2.1, -.17)
    const knee = point(-.09, 1.07, .13)
    wood(point(0, -.54, 0), knee, oak || olive ? .52 : .27, oak || olive ? .38 : .186)
    wood(knee, fork, oak || olive ? .39 : .2, oak || olive ? .31 : .166)
    // Each scaffold forks twice. Foliage grows along the outer shoots,
    // leaving windows of sky between the main limbs.
    const trunk = [fork]
    for (let i = 1; i < 5; i++) {
      const joint = trunk[i - 1].clone().add(point(.21 * Math.sin(i * 4), .73, .22 * Math.cos(i * 2)))
      wood(trunk[i - 1], joint, .176 - .028 * i, .149 - .028 * i)
      trunk.push(joint)
    }
    const split = rng(251)
    for (let i = 0; i < 10; i++) {
      const t = i / 10, angle = i * 2.4 + random() * .52
      const length = (.88 + .25 * random()) * (1 - .68 * t) * (pine ? 3.55 : oak ? 4.38 : olive ? 3.74 : 3.05)
      const rise = (pine ? 2.24 : 1.15) + (pine ? 2.8 : olive ? 3.91 : 5.18) * t + .7 * random()
      const from = trunk[Math.floor(t * 5)]
      const elbow = from.clone().addScaledVector(radial(angle + .43), length * .41)
      elbow.y += (fork.y + rise - from.y) * (.44 + .34 * split())
      const head = fork.clone().addScaledVector(radial(angle), length)
      head.y += rise
      const bend = from.clone().lerp(elbow, .45).addScaledVector(radial(angle + 1.57), .47 * (split() - .5))
      wood(from, bend, (oak || olive ? .18 : .102) - .053 * t, .068 - .031 * t)
      wood(bend, elbow, .071 - .031 * t, .049)
      // Some side shoots break the otherwise clean line of the scaffold.
      const twig = elbow.clone().addScaledVector(radial(angle - 1.35, .29 + split()), 1.22)
      wood(elbow, twig, .034, .012)
      for (let j = 0; j < 3; j++) {
        const axis = radial(angle + j - 2.35, .31 + split() * .8).multiplyScalar(.95 + split() * .51)
        spray(twig.clone().lerp(elbow, .25), axis, 1.26 * j - 1.18, 1.32, .74 + .28 * split())
      }
      wood(elbow, head, .054, .026)
      for (let j = -1; j <= 1; j++) {
        const a = angle + j * 1.06 + random() * .38
        const base = j === 0 ? head : elbow.clone().lerp(head, .54 + .25 * random())
        const tip = base.clone().addScaledVector(radial(a, .43 + random()), .69 + .52 * random())
        wood(base, tip, .042, .014)
        for (let k = 0; k < (olive ? 4 : 6); k++) {
          const axis = radial(a + 2.4 * k, (pine ? .16 : .33) + 1.15 * random()).normalize()
          axis.multiplyScalar((pine ? 1.64 : 1.94) * (.69 + random() * .51))
          const root = base.clone().lerp(tip, .54 + random() * .48)
          spray(root, axis, (random() - .5) * 2.92, 1.29 + .61 * random(), .69 + .37 * random() + .2 * t)
        }
      }
    }
  } else {
    wood(point(0, -.45, 0), point(0, 3.7, 0), .191, .123)
    wood(point(0, 3.7, 0), point(0, 10.86, 0), .127, .011)
    // Dead snags below the live skirt, then whorls with drooping secondary
    // sprays. Narrow branches and gaps in the larch let more sky through.
    for (let i = 0; i < 14; i++) {
      const a = point(0, 1 + random() * 2.3, 0)
      wood(a, a.clone().addScaledVector(radial(i * 2.4, -.35 + random()), .12 + .59 * random()), .03, .006)
    }
    for (let i = 0; i < 54; i++) {
      const t = (i + random()) / 54, angle = i * 2.4 + random() * .71
      const y = 2.53 + 7.98 * t + .25 * random()
      const reach = (.31 + 2.18 * (1 - t)) * (.63 + .44 * random()) * (larch ? .87 : 1)
      const root = point(0, y, 0)
      const fall = (larch ? -.08 : -.36) + random() * .22 + .59 * t
      const axis = radial(angle, fall).multiplyScalar(reach)
      wood(root, root.clone().addScaledVector(axis, .8), .042 - .027 * t, .007)
      for (let k = -1; k <= 1; k++) {
        const base = root.clone().addScaledVector(axis, k === 0 ? .02 : .21)
        const branch = radial(angle + k * .36, fall + .04 + k * .14).multiplyScalar(reach * (k ? .85 : 1.19))
        spray(base, branch, k * (1 + .43 * random()), (.37 + .56 * reach) * (larch ? .72 : 1), .64 + .32 * random() + .29 * t)
      }
    }
  }
  return { limbs, sprays }
}

function woodGeometry(limbs: Limb[]) {
  const pos: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = []
  for (const { a, b, r, tip } of limbs) {
    const axis = b.clone().sub(a).normalize()
    const basis = point(1, 0, 0).cross(axis).normalize()
    const n = r > .12 ? 8 : r > .06 ? 5 : 3
    const start = pos.length / 3
    for (let j = 0; j < n; j++) {
      const u = basis.clone().applyAxisAngle(axis, 2 * Math.PI * j / n)
      pos.push(...a.clone().addScaledVector(u, r).addScaledVector(axis, -.63 * r).toArray(),
        ...b.clone().addScaledVector(u, tip).addScaledVector(axis, tip * .5).toArray())
      // Fold the bark around each ring. Adjacent facets agree at the seam.
      const uCoord = r * 2.7 * (1 - Math.cos(2 * Math.PI * j / n))
      uv.push(uCoord, a.y * .45, uCoord, b.y * .45)
      const shade = .55 + .44 * Math.abs(Math.sin(j * 3.71))
      for (const c of [shade, .85 * shade]) colors.push(.206 * c, .166 * c, .133 * c)
      const p = start + j * 2, q = start + ((j + 1) % n) * 2
      indices.push(p, q, p + 1, p + 1, q, q + 1)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function sprayGeometry(sprays: Spray[]) {
  const pos: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = []
  const tips: number[] = []
  for (const { root, axis, span, light, tile } of sprays) {
    const start = pos.length / 3
    for (const t of [0, 1]) for (const s of [0, 1]) {
      const p = root.clone().addScaledVector(axis, t).addScaledVector(span, s - .5)
      // Turn the two tips in different directions. Keep the centre of
      // the base attached, even as the shoot bends toward the light.
      if (t) p.y += (s - .5) * (.36 + .1 * tile) - .095
      tips.push(t)
      pos.push(...p.toArray())
      const strength = light * (.47 + t * .62)
      colors.push(strength, strength, strength)
      uv.push(((tile % 2) + s) / 2, (1 - (tile >> 1) + t) / 2)
    }
    indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setAttribute('tip', new THREE.Float32BufferAttribute(tips, 1))
  geo.setIndex(indices)
  return geo
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c.getContext('2d')!
}

function texture(g: CanvasRenderingContext2D) {
  const map = new THREE.CanvasTexture(g.canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

function barkGrain() {
  const g = canvas(128, 256)
  const random = rng(778)
  g.fillStyle = '#eceae8'
  g.fillRect(0, 0, 128, 256)
  for (let i = 0; i < 1450; i++) {
    const x = random() * 128, y = 309 * random() - 53
    g.strokeStyle = i % 3 ? '#211e1a58' : '#ffffff95'
    g.lineWidth = .6 + random() * 1.9
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x + 2.4 * random() - 1.2, y + random() * 52)
    g.stroke()
  }
  const map = texture(g)
  map.wrapT = map.wrapS = THREE.RepeatWrapping
  return map
}

// Four branch silhouettes. Local light varies by twig and by leaf so the
// smaller mip levels still carry clumps of highlights and interior shade.
const side = 256
function foliage(habit: Habit) {
  const broad = habit === 'broadleaf' || habit === 'oak' || habit === 'olive', pine = habit === 'pine', larch = habit === 'larch'
  const rgb = habit === 'olive' ? [131, 146, 111] : habit === 'cypress' ? [65, 87, 60]
    : broad ? [101, 125, 70] : pine ? [97, 113, 70] : larch ? [96, 116, 68] : [78, 99, 60]
  const g = canvas(2 * side, 2 * side), random = rng(8345)
  function twig(x: number, y: number, u: number, v: number, width: number) {
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(u, v)
    g.lineWidth = width
    g.strokeStyle = '#584537'
    g.stroke()
  }
  for (let tile = 0; tile < 4; tile++) {
    g.setTransform(1, 0, 0, 1, (tile % 2) * side, (tile >> 1) * side)
    const lean = 34 * (random() - .5)
    twig(128, 256, 128 + lean, 25, 3.2)
    for (let j = 0; j < 20; j++) {
      const t = (j + random()) / 20
      const x = 128 + lean * t, y = 247 - 216 * t, sign = j % 2 ? 1 : -1
      const length = (.48 + random() * .52) * (broad || pine ? 94 * Math.sin(.47 + t * 2.67) : 103 - 89 * t)
      const dx = sign * length, dy = -Math.min(y - 21, 19 + random() * 48)
      twig(x, y, x + dx, y + dy, 1.8)
      const lit = (.76 + .42 * random()) * (.83 + .23 * t)
      for (let k = 0; k < 10; k++) {
        const f = random()
        const ox = x + dx * f, oy = y + dy * f
        const a = (random() - .44) * 2.7
        const u = ox + Math.sin(a) * sign * 23, v = oy - Math.cos(a) * 21
        twig(ox, oy, u, v, 1.05)
        for (let l = 0; l < (broad ? 11 : 17); l++) {
          const s = random(), angle = a * sign + (random() - .5) * 2.4
          const px = ox + s * (u - ox) + 10 * (random() - .5), py = oy + s * (v - oy)
          if (px < 13 || px > 243 || py < 15) continue
          const c = lit * (.47 + random() * .91 + s * .13)
          g.fillStyle = 'rgb(' + rgb.map(n => Math.round(n * c)).join(',') + ')'
          g.beginPath()
          g.ellipse(px, py, broad ? 1.6 + random() * 2.2 : pine ? 1.46 : 1.25, (broad ? 3 : 5) + random() * 4, angle, 0, Math.PI * 2)
          g.fill()
        }
      }
    }
  }
  return g.canvas
}

// Separate roots and leaning stems avoid the star-shaped footprint of a
// single bush crossed through its centre. Share the local species' atlas.
export function scrubGeometry() {
  const random = rng(274)
  const sprays: Spray[] = []
  for (let i = 0; i < 13; i++) {
    const t = i / 13, a = i * 2.4, r = .84 * t
    const u = Math.cos(a), v = Math.sin(a)
    const root = point(u * r * .46, -.12, v * r * .46)
    const axis = point(u * r, 1.44 - .59 * t + .33 * random(), v * r)
    const span = point(-v, 0, u).multiplyScalar(1.03 + .49 * random())
    sprays.push({ root, axis, span, light: .87 + random() * .57, tile: i % 4 })
  }
  return sprayGeometry(sprays)
}

// Project the actual shoots once at load time. The same three projections
// provide cheap shadows and long-range silhouettes, even for an aerial view.
const height = 12
function projections(habit: Habit, tree: ReturnType<typeof skeleton>, leaves: HTMLCanvasElement) {
  const g = canvas(side * 3, side)
  const width = breadth(habit)
  for (let i = 0; i < 3; i++) {
    const angle = Math.PI * i / 3, c = Math.cos(angle), s = Math.sin(angle)
    const dx = (p: V) => (p.x * c - p.z * s) * side / width
    const dy = (p: V) => -p.y * side / height
    const x = (p: V) => (i + .5) * side + dx(p)
    const y = (p: V) => side + dy(p)
    g.save()
    g.beginPath()
    g.rect(side * i, 0, side, side)
    g.clip()
    g.fillStyle = '#4c4438'
    for (const { a, b, r, tip } of tree.limbs) {
      const w = r * side / width, t = tip * side / width
      g.beginPath()
      g.moveTo(x(a) - w, y(a))
      g.lineTo(x(a) + w, y(a))
      g.lineTo(x(b) + t, y(b))
      g.lineTo(x(b) - t, y(b))
      g.fill()
    }
    for (const { root, span, axis, tile } of tree.sprays) {
      const corner = root.clone().add(axis).addScaledVector(span, -.5)
      g.setTransform(dx(span) / side, dy(span) / side, -dx(axis) / side, -dy(axis) / side, x(corner), y(corner))
      g.drawImage(leaves, tile % 2 * side, (tile >> 1) * side, side, side, 0, 0, side, side)
    }
    g.restore()
  }
  return texture(g)
}

function breadth(habit: Habit) {
  if (habit === 'cypress') return 3.4
  if (habit === 'oak' || habit === 'olive') return 15
  return habit === 'pine' || habit === 'broadleaf' ? 12 : 6.6
}

function panels(habit: Habit, distant = false) {
  const width = breadth(habit)
  const pos: number[] = [], uv: number[] = [], indices: number[] = []
  for (let i = 0; i < 3; i++) {
    const angle = Math.PI * i / 3
    for (let j = 0; j <= 3; j += distant ? 3 : 1) {
      const t = j / 3
      const w = distant || (habit !== 'spruce' && habit !== 'larch') ? 1 : [1, 1, .77, .31][j]
      for (const s of [-.5, .5]) {
        pos.push(s * w * width * Math.cos(angle), t * height, -s * w * width * Math.sin(angle))
        uv.push((i + .5 + .99 * s * w) / 3, t)
      }
      const k = pos.length / 3 - 4
      if (j) indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  return geo
}

// Apply a continuous lean and variable crown width, keyed to the planted
// position. Trunk, limbs and shadows share the same deformation and wind.
const habitShader = /* glsl */ `
  vec2 seed = fract(instanceMatrix[3].xz * vec2(.7923, .5621));
  float h = max(0., transformed.y / 11.);
  transformed.xz *= 1. + (seed.y - .5) * .54 * smoothstep(.13, .52, h);
  transformed.y += (seed.x - .5) * transformed.x * .54 + (seed.y - .5) * transformed.z * .37;
  transformed.xz += (seed - .5) * h * (1.4 + h * .7);
`
export const branchRange = 95

export function branchTree(kind: Species, coast: boolean, wind: Wind, sun: { value: V }, horizon: number, form?: Habit) {
  const habit = form ?? (coast && kind === 'broadleaf' ? 'pine' : kind)
  const tree = skeleton(habit)
  const parts = [panels(habit), woodGeometry(tree.limbs), sprayGeometry(tree.sprays)]
  const [whole, wood, leaves] = parts.map((geo, part) => {
    const far = part === 0, bark = part === 1
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: !far, side: THREE.DoubleSide, alphaTest: bark ? 0 : far ? .31 : .26,
    })
    const mesh = new THREE.InstancedMesh(geo, mat, far ? 24000 : 1024)
    mesh.name = kind + ['', '-frame', '-near'][part]
    mesh.count = 0
    mesh.renderOrder = far ? 4 : bark ? 1 : 2
    mesh.setColorAt(0, new THREE.Color())
    mesh.castShadow = far
    mesh.frustumCulled = false
    mesh.onAfterRender = () => { mesh.frustumCulled = true }
    wind.sway(mesh, 10, .32)
    if (mesh.customDepthMaterial) {
      const depth = mesh.customDepthMaterial
      const bend = depth.onBeforeCompile
      depth.customProgramCacheKey = () => 'branch-shadow'
      depth.onBeforeCompile = function (shader, renderer) {
        bend.call(this, shader, renderer)
        shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + habitShader)
      }
    }
    const sway = mat.onBeforeCompile
    mat.customProgramCacheKey = () => 'branch-' + part
    mat.onBeforeCompile = function (shader, renderer) {
      sway.call(this, shader, renderer)
      shader.uniforms.treeSun = sun
      shader.vertexShader = (!far && !bark ? 'attribute float tip;\n' : '') + 'uniform vec3 treeSun; varying float vCoverage;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', `
          #include <begin_vertex>
          ${habitShader}
          ${!far && !bark ? `
            // The whole tree sways with the prevailing wind. Fine tips
            // also flutter out of phase without moving their attachment.
            float flutter = sin(uTime * 3.8 + dot(position, vec3(2., .7, 1.3)) + seed.x * 17.);
            transformed.xz += uWindDir * tip * flutter * (.013 + .049 * uWind);
          ` : ''}
          float rangeM = length(instanceMatrix[3].xz + modelMatrix[3].xz);
          float detail = smoothstep(${branchRange - 32}.0, ${branchRange}.0, rangeM + 12. * seed.x);
          ${far ? `
            float edge = ${horizon}.0 - 157. * seed.y;
            vCoverage = detail * (1. - smoothstep(edge - 124., edge, rangeM));
          ` : 'vCoverage = 1. - detail;'}
          if (vCoverage <= 0.) { gl_Position = vec4(2.,2.,2.,1.); return; }
          vec3 outward = mat3(instanceMatrix) * ${bark ? 'normal' : 'vec3(position.x, (position.y - 5.) * .57, position.z)'};
          float sunward = dot(treeSun, outward) * inversesqrt(.1 + dot(outward, outward));
          float exposure = ${bark ? '.67 + .39 * sunward' : '.57 + .46 * smoothstep(.16, .91, h) + .31 * sunward'};
          // Compress stand-level exposure. Dense woods retain reflected skylight.
          vColor.rgb *= exposure * ${far ? '1.29' : '1.54'} * inversesqrt(.12 + instanceColor.g);
          vColor.rgb *= mix(vec3(.91,.97,1.29), vec3(1.12,1.,.98), seed.x);
        `)
      shader.fragmentShader = 'varying float vCoverage;\n' + shader.fragmentShader.replace('#include <alphatest_fragment>', `
        #include <alphatest_fragment>
        // Soft shoulder on highlights preserves the shaded side of each shoot.
        diffuseColor.rgb /= 1. + 1.68 * diffuseColor.g;
        diffuseColor.rgb += diffuse * vec3(.003, .005, .006);
        if (vCoverage < 1.) {
          float coverage = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
          if (${far ? 'coverage >= vCoverage' : 'coverage < 1. - vCoverage'}) discard;
        }
      `)
    }
    return mesh
  })
  return {
    whole, wood, leaves,
    distant: panels(habit, true),
    applyTextures() {
      if (leaves.material.map) return
      const atlas = foliage(habit)
      wood.material.map = barkGrain()
      leaves.material.map = texture(atlas.getContext('2d')!)
      whole.material.map = projections(habit, tree, atlas)
    },
  }
}
