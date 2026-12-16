// Isolate each production tree at fixed projected size. This makes foliage
// loss during a distance transition measurable instead of hiding it in motion.
import { build } from 'vite'
import { _electron } from '@playwright/test'
import { cp, mkdir, mkdtemp, writeFile, rm, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const out = process.argv[2]
if (!out) throw Error('Provide an output directory')
await mkdir(out, { recursive: true })
const dir = await mkdtemp(join(tmpdir(), 'tree-transition-'))
let app
try {
  await cp('electron', join(dir, 'electron'), { recursive: true })
  await cp('package.json', join(dir, 'package.json'))
  await mkdir(join(dir, 'profile'))
  await build({ logLevel: 'error', build: { outDir: join(dir, 'dist') }, plugins: [{
    name: 'tree-transition', enforce: 'pre', transform(_code, id) {
      if (id.endsWith('/main.tsx')) return `
        import * as THREE from 'three';
        import {Forest} from './world/Forest';
        import {loadLandscape} from './world/Landscape';
        import {TerrainField} from './world/TerrainMesh';
        import {Wind} from './world/sway';
        import {PRESETS} from './route/presets';
        window.treeTest={THREE,Forest,loadLandscape,TerrainField,Wind,PRESETS};`
    },
  }] })
  app = await _electron.launch({ args: [dir], env: { ...process.env,
    SPINROAD_USER_DATA: join(dir, 'profile'), VITE_DEV_SERVER_URL: '' } })
  const page = await app.firstWindow()
  const issues = []
  page.on('pageerror', error => issues.push(error.message))
  page.on('console', message => { if (message.type() === 'error') issues.push(message.text().slice(0, 1500)) })
  await page.waitForFunction(() => window.treeTest)
  const matrix = process.argv.includes('--matrix')
  const cases = matrix ? [
    { route: 'stelvio', range: 54, eye: 5.5 },
    { route: 'stelvio', range: 54, eye: 1.65 },
    { route: 'stelvio', range: 72, eye: 1.2, perspective: true },
    { route: 'alpe-dhuez', range: 54, eye: 1.65 },
    { route: 'alpe-dhuez', range: 72, eye: 1.2, perspective: true },
    { route: 'flanders', range: 54, eye: 1.65 },
    { route: 'flanders', range: 72, eye: 1.2, perspective: true },
    { route: 'richmond-park', range: 54, eye: 1.65 },
    { route: 'richmond-park', range: 72, eye: 1.2, perspective: true },
  ] : [{ route: 'stelvio', range: 54, eye: process.argv.includes('--rider-eye') ? 1.65 : 5.5 }]
  const selectedRoutes = process.argv.includes('--routes') ? process.argv[process.argv.indexOf('--routes') + 1].split(',') : null
  if (selectedRoutes) for (let i = cases.length - 1; i >= 0; i--) if (!selectedRoutes.includes(cases[i].route)) cases.splice(i, 1)
  if (!cases.length) throw Error('No matching foliage cases')
  const allRows = []
  for (const [caseIndex, test] of cases.entries()) {
  const result = await page.evaluate(async ({ test, matrix }) => {
    const { THREE, Forest, loadLandscape, TerrainField, Wind, PRESETS } = window.treeTest
    const points = PRESETS.find(p => p.id === test.route).points
    const map = await loadLandscape(test.route, points)
    const forest = new Forest(points, new TerrainField(points, map), map, new Wind(), test.range)
    forest.applyTextures()
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true })
    renderer.setSize(256, 256, false)
    renderer.setClearColor(0, 0)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    const scene = new THREE.Scene()
    const hemi = new THREE.HemisphereLight(0xc9dceb, 0x6a6648, 1.52)
    const sun = new THREE.DirectionalLight(0xffebcc, 3.2)
    sun.position.set(-30, 50, 20)
    scene.add(forest.group, hemi, sun, new THREE.AmbientLight(0xffffff, 0.32))
    const camera = test.perspective ? new THREE.PerspectiveCamera(55, 1, 0.1, 200) : new THREE.OrthographicCamera(-7, 7, 7, -7, 0.1, 200)
    camera.position.set(0, test.eye, 0)
    const distances = matrix ? Array.from({ length: 71 }, (_, i) => 80 - i) : [70, 55, 45, 38, 34, 30, 26, 22, 18, 14, 10]
    const kinds = ['spruce', 'larch', 'broadleaf'], angles = [0, 0.65, 1.3, 2, 2.7, 3.4, 4.1, 4.8, 5.5, 0.31, Math.PI / 8, 0.47]
    const atlas = document.createElement('canvas')
    atlas.width = (matrix ? 10 : distances.length) * 256; atlas.height = kinds.length * 3 * 280
    const context = atlas.getContext('2d')
    context.fillStyle = '#b7c1bc'; context.fillRect(0, 0, atlas.width, atlas.height)
    const rows = []
    for (const [k, kind] of kinds.entries()) for (const [a, angle] of angles.entries()) {
      const coverage = []
      for (const [column, distance] of distances.entries()) {
        for (const child of forest.group.children) {
          child.count = [kind, kind + '-frame', kind + '-near'].includes(child.name) ? 1 : 0
          if (child.count) {
            child.setMatrixAt(0, test.perspective ? new THREE.Matrix4().makeRotationY(0.4).scale(new THREE.Vector3(1.05, 1, 0.82)) : new THREE.Matrix4())
            child.setColorAt(0, new THREE.Color(1, 1, 1))
            child.instanceMatrix.needsUpdate = child.instanceColor.needsUpdate = true
            child.frustumCulled = false
          }
        }
        forest.group.position.set(Math.sin(angle) * distance, 0, -Math.cos(angle) * distance)
        camera.lookAt(forest.group.position.x, 5.5, forest.group.position.z)
        if (test.perspective) {
          camera.zoom = camera.position.distanceTo(forest.group.position.clone().add(new THREE.Vector3(0, 5.5, 0))) * Math.tan(55 * Math.PI / 360) / 7
          camera.updateProjectionMatrix()
        }
        renderer.render(scene, camera)
        const cell = document.createElement('canvas'); cell.width = cell.height = 256
        const c = cell.getContext('2d'); c.drawImage(renderer.domElement, 0, 0)
        const rgba = c.getImageData(0, 0, 256, 256).data
        let pixels = 0
        // Exclude the trunk's bottom third: this measures leafy crown coverage.
        for (let y = 0; y < 175; y++) for (let x = 0; x < 256; x++) if (rgba[(y * 256 + x) * 4 + 3] > 127) pixels++
        coverage.push(pixels)
        if (a < 3 && (!matrix || column % 8 === 0)) {
          const row = k * 3 + a
          context.drawImage(cell, (matrix ? column / 8 : column) * 256, row * 280)
          context.fillStyle = '#142820'; context.font = '16px sans-serif'
          context.fillText(kind + ' ' + distance + 'm ' + angle.toFixed(2), (matrix ? column / 8 : column) * 256 + 5, row * 280 + 274)
        }
      }
      rows.push({ ...test, kind, angle, distances, coverage })
    }
    forest.dispose(); map.disposeRelief(); renderer.dispose()
    return { rows, png: atlas.toDataURL('image/png').split(',')[1] }
  }, { test, matrix })
  const prefix = matrix ? `${caseIndex}-${test.route}-${test.range}-${test.eye}` : ''
  await writeFile(join(out, prefix ? prefix + '.png' : 'trees.png'), Buffer.from(result.png, 'base64'))
  allRows.push(...result.rows)
  const worst = result.rows.reduce((min, row) => Math.min(min, Math.min(...row.coverage) / row.coverage[0]), 1)
  console.log(prefix || 'Stelvio', 'minimum crown coverage ratio', worst.toFixed(4))
  }
  await writeFile(join(out, 'coverage.json'), JSON.stringify(allRows, null, 2))
  if (issues.length) throw Error(issues.join('\n'))
  if (process.argv.includes('--assert')) {
    const profiles = JSON.parse(await readFile('src/world/environment/profiles.json', 'utf8'))
    const failures = []
    for (const row of allRows) {
      // Legacy cards and a volume have different silhouettes. Require their
      // transition to stay inside the two stable endpoints, with a small
      // raster/alpha allowance; this detects a hole in the handover itself.
      const minEndpoint = Math.min(row.coverage[0], row.coverage.at(-1))
      const minRatio = Math.min(...row.coverage) / minEndpoint
      if (minEndpoint < 100 || minRatio < 0.85) failures.push({ ...row, reason: 'handover coverage', minRatio })
      if (profiles.styles[profiles.routes[row.route].style].assets.closeConiferM > 0 && row.kind === 'spruce' && Math.min(...row.coverage) / row.coverage[0] < .85)
        failures.push({ ...row, reason: 'authored fir crown loss' })
      if (matrix) for (let i = 1; i < row.coverage.length; i++) {
        const jump = Math.abs(row.coverage[i] - row.coverage[i - 1]) / Math.max(row.coverage[i], row.coverage[i - 1])
        if (jump > .12) failures.push({ ...row, reason: 'one-metre coverage jump', distance: row.distances[i], jump })
      }
    }
    await writeFile(join(out, 'assertions.json'), JSON.stringify({ cases: cases.length, rows: allRows.length,
      samples: allRows.reduce((n, row) => n + row.coverage.length, 0), failures }, null, 2))
    if (failures.length) throw Error(`${failures.length} foliage transition assertions failed; see assertions.json`)
  }
} finally {
  await app?.close()
  await rm(dir, { recursive: true, force: true })
}
