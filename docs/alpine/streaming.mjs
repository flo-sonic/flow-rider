// What streams in late: the start of a Stelvio demo ride, then a timed replay.
// node docs/alpine/streaming.mjs <new-output-directory>
// FROM (m, default 7600), SPEED (m/s, default 12), DURATION (s, default 40), SHOT (s between captures, default 4).
// Writes start.json (the first 20 s after "Start demo ride", every 250 ms), ride.json
// (per frame: distance, frame ms, terrain holes in view, tile builds) and JPEG captures.
// A "hole" is a terrain tile within 600 m, within 60° of the view direction, not yet built.
import { build } from 'vite'
import { _electron } from '@playwright/test'
import { mkdtemp, mkdir, writeFile, cp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const out = process.argv[2]
await mkdir(out, { recursive: true })
const dir = await mkdtemp(join(tmpdir(), 'switchback-stream-'))
let app
try {
  await cp('electron', join(dir, 'electron'), { recursive: true })
  await cp('package.json', join(dir, 'package.json'))
  await mkdir(join(dir, 'profile'))
  await build({
    logLevel: 'error', build: { outDir: join(dir, 'dist') },
    plugins: [{
      name: 'observe-demo', enforce: 'pre',
      transform(code, id) {
        if (id.endsWith('/settings/SettingsStore.ts')) {
          return code.replace('liveWorld: true', 'liveWorld: false').replace('landscapePerformance: false', 'landscapePerformance: true')
        }
        if (id.endsWith('/world/WorldScene.ts')) return code.replace('this.renderer.autoClear = false', '$&; window.auditWorld = this')
        if (id.endsWith('/route/RouteStore.ts')) return code + '\nwindow.auditRoute = RouteStore'
      },
    }],
  })
  app = await _electron.launch({ args: [dir], env: { ...process.env, SPINROAD_USER_DATA: join(dir, 'profile'), VITE_DEV_SERVER_URL: '' } })
  const p = await app.firstWindow()
  p.on('pageerror', console.error)
  p.on('console', m => { if (m.type() === 'error') console.error(m.text().slice(-800)) })
  await p.getByRole('button', { name: 'Skip setup' }).click({ timeout: 15000 })
  await p.locator('section[aria-labelledby="free-ride-title"] .route-card', { hasText: 'Stelvio' }).click()
  // Helpers live in the page from before the ride starts.
  await p.evaluate(() => {
    window.holes = (w, d) => {
      const t = w.terrain
      if (!t) return { holes: -1, tiles: 0, missing: -1 }
      const pos = w.lanePoint(d), dir = new pos.constructor()
      w.camera.getWorldDirection(dir)
      const h = Math.hypot(dir.x, dir.z) || 1
      let holes = 0, missing = 0
      const r = Math.ceil(700 / 200)
      for (let i = Math.floor(pos.x / 200) - r; i <= Math.floor(pos.x / 200) + r; i++)
        for (let j = Math.floor(pos.z / 200) - r; j <= Math.floor(pos.z / 200) + r; j++) {
          const x = (i + 0.5) * 200 - pos.x, z = (j + 0.5) * 200 - pos.z, dist = Math.hypot(x, z)
          if (dist > 700 || t.tiles.has(i + ',' + j)) continue
          missing++
          // Nearest point of the tile to the rider, and its bearing.
          const near = Math.max(0, dist - 141)
          if (near < 600 && (x * dir.x + z * dir.z) / h > Math.cos(Math.PI / 3) * dist - 141) holes++
        }
      return { holes, tiles: t.tiles.size, missing }
    }
  })
  const t0 = Date.now()
  await p.getByRole('button', { name: 'Start demo ride' }).click()
  const start = []
  while (Date.now() - t0 < 20000) {
    start.push(await p.evaluate(t => {
      const w = window.auditWorld, r = window.auditRoute?.getState()
      const d = r?.currentDistanceM ?? 0
      const forest = w?.scenery?.group?.children?.reduce((n, o) => n + (o.count ?? 0), 0) ?? 0
      return { t, d, ...(w ? window.holes(w, d) : {}), skyline: !!w?.skyline, buildings: !!w?.buildings, forest,
        overlay: !!document.querySelector('[data-loading]') }
    }, Date.now() - t0))
    const last = start[start.length - 1]
    if (last.overlay && !start.shot && last.t > 2500) start.shot = await p.screenshot({ path: join(out, 'loading.jpg'), quality: 80, type: 'jpeg' })
    await p.waitForTimeout(250)
  }
  await writeFile(join(out, 'start.json'), JSON.stringify(start))

  const from = Number(process.env.FROM || 7600), speed = Number(process.env.SPEED || 12)
  const duration = Number(process.env.DURATION || 40), every = Number(process.env.SHOT || 4)
  await p.evaluate(d => { const r = window.auditRoute.getState(); r.advance(d - r.currentDistanceM) }, from)
  await p.waitForTimeout(1500)
  const [frames, shots] = await p.evaluate(async ([d0, speed, duration, every]) => {
    const w = window.auditWorld
    const render = w.tick.bind(w)
    const t0 = performance.now()
    const rows = [], shots = []
    return await new Promise(resolve => {
      let last = t0, next = 0
      w.tick = (dt, frame) => {
        const now = performance.now()
        const t = (now - t0) / 1000, d = d0 + speed * t
        const built = w.terrain.tiles.size
        render(dt, { ...frame, distanceM: d, speedMs: speed })
        rows.push({ t, d, ms: now - last, work: performance.now() - now, built: w.terrain.tiles.size - built, ...window.holes(w, d) })
        last = now
        if (t >= next) {
          shots.push([Math.round(t), w.renderer.domElement.toDataURL('image/jpeg', 0.85).split(',')[1]])
          next += every
        }
        if (t > duration) { w.tick = render; resolve([rows, shots]) }
      }
    })
  }, [from, speed, duration, every])
  for (const [t, jpg] of shots) await writeFile(join(out, 'ride-' + String(t).padStart(3, '0') + '.jpg'), Buffer.from(jpg, 'base64'))
  await writeFile(join(out, 'ride.json'), JSON.stringify(frames))
  const holes = frames.filter(f => f.holes > 0)
  console.log('start: tiles at 1/3/10/20 s', [1, 3, 10, 19.5].map(s => start.find(r => r.t >= s * 1000)).map(r => r && `${r.tiles}/${r.tiles + r.missing}${r.skyline ? ' sky' : ''}${r.buildings ? ' bld' : ''}`).join(' | '))
  console.log(`ride: ${frames.length} frames, ${holes.length} with holes in view (max ${Math.max(0, ...frames.map(f => f.holes))}), mean frame ${(frames.reduce((a, f) => a + f.ms, 0) / frames.length).toFixed(1)} ms, worst ${Math.max(...frames.map(f => f.ms)).toFixed(0)} ms`)
} finally {
  await app?.close()
  await rm(dir, { recursive: true, force: true })
}
