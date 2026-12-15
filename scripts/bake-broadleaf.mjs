// Bake the existing deterministic broadleaf branch/foliage model into eight
// views. No external model or online service is required. Run from repo root.
import { _electron } from '@playwright/test'
import { build } from 'vite'
import { mkdtemp, cp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = await mkdtemp(join(tmpdir(), 'broadleaf-bake-'))
let app
try {
  await cp('electron', join(dir, 'electron'), { recursive: true })
  await cp('package.json', join(dir, 'package.json'))
  await mkdir(join(dir, 'profile'))
  await build({
    logLevel: 'error', build: { outDir: join(dir, 'dist') },
    plugins: [{ name: 'broadleaf-bake', enforce: 'pre', transform(_code, id) {
      if (id.endsWith('/main.tsx')) return `
        import * as THREE from 'three';
        import {treeFrame,crownCards} from './world/alpineGeometry';
        import {nearAtlas} from './world/surfaceTextures';
        window.bakeSource={THREE,treeFrame,crownCards,nearAtlas};`
    } }],
  })
  app = await _electron.launch({ args: [dir], env: { ...process.env,
    SPINROAD_USER_DATA: join(dir, 'profile'), VITE_DEV_SERVER_URL: '' } })
  const page = await app.firstWindow()
  page.on('pageerror', console.error)
  await page.waitForFunction(() => window.bakeSource)
  const result = await page.evaluate(() => {
    const { THREE, treeFrame, crownCards, nearAtlas } = window.bakeSource
    const tree = new THREE.Group()
    tree.add(new THREE.Mesh(treeFrame('broadleaf'), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })))
    const foliage = new THREE.MeshLambertMaterial({
      map: nearAtlas('broadleaf'), vertexColors: true, side: THREE.DoubleSide,
      alphaTest: 0.42, alphaToCoverage: true, color: new THREE.Color().setScalar(1.6),
    })
    // Match the near renderer's outward canopy normals on both card faces.
    foliage.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
    }
    tree.add(new THREE.Mesh(crownCards('broadleaf'), foliage))
    const box = new THREE.Box3().setFromObject(tree)
    // Keep the runtime reference height and trunk position, so near geometry
    // and the baked canopy share an envelope throughout the distance dissolve.
    const radius = Math.max(Math.abs(box.min.x), Math.abs(box.max.x), Math.abs(box.min.z), Math.abs(box.max.z)) * 1.15
    const height = 11
    const canvas = document.createElement('canvas'), atlas = document.createElement('canvas')
    atlas.width = atlas.height = 1024
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true })
    renderer.setSize(1024, 2048, false)
    renderer.setClearColor(0, 0)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    const scene = new THREE.Scene()
    scene.add(tree, new THREE.HemisphereLight(0xc9dceb, 0x6a6648, 2.1))
    const sun = new THREE.DirectionalLight(0xffefd5, 1.3)
    sun.position.set(-5, 12, 8)
    scene.add(sun)
    const camera = new THREE.OrthographicCamera(-radius, radius, height / 2, -height / 2, 0.1, 100)
    const context = atlas.getContext('2d')
    context.imageSmoothingQuality = 'high'
    for (let frame = 0; frame < 8; frame++) {
      const angle = frame * Math.PI / 4
      camera.position.set(Math.sin(angle) * 30, height / 2, Math.cos(angle) * 30)
      camera.lookAt(0, height / 2, 0)
      renderer.render(scene, camera)
      context.drawImage(canvas, frame % 4 * 256, Math.floor(frame / 4) * 512, 256, 512)
    }
    const pixels = context.getImageData(0, 0, 1024, 1024).data, outline = []
    for (let row = 0; row <= 8; row++) {
      let extent = 0
      for (let frame = 0; frame < 8; frame++) {
        for (let y = Math.max(0, row * 64 - 64); y < Math.min(512, row * 64 + 64); y++) {
          for (let x = 0; x < 256; x++) {
            const alpha = pixels[((Math.floor(frame / 4) * 512 + y) * 1024 + frame % 4 * 256 + x) * 4 + 3]
            if (alpha > 30) extent = Math.max(extent, Math.abs((x + 0.5) / 256 - 0.5) * 2)
          }
        }
      }
      outline.push(Math.min(1, extent + 0.065))
    }
    const output = { png: atlas.toDataURL('image/png').split(',')[1], dimensions: [radius * 2, height], outline,
      sourceTriangles: renderer.info.render.triangles }
    renderer.dispose()
    return output
  })
  await mkdir('src/world/assets', { recursive: true })
  await writeFile('src/world/assets/broadleaf-views.png', Buffer.from(result.png, 'base64'))
  await writeFile('src/world/assets/broadleaf-views.json', JSON.stringify({
    dimensions: result.dimensions, outline: result.outline, views: 8,
    source: 'Switchback deterministic broadleaf branches and foliage', sourceTriangles: result.sourceTriangles,
  }, null, 2) + '\n')
  console.log('Baked broadleaf', result.dimensions, result.sourceTriangles)
} finally {
  await app?.close()
  await rm(dir, { recursive: true, force: true })
}
