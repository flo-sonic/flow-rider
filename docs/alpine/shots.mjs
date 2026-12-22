import { routeId, routeName, worldMode, plan, selected, positional, worldTransform } from './tool-options.mjs'
// Fixed-camera captures for visual iteration, no timing.
// node docs/alpine/shots.mjs <new-output-directory> [metres...]
// Each station is rendered offline after a 16 m lead-in, like measure.mjs.
// STANDARD=1 uses standard mode; VERBOSE=1 prints page logs and forest batch counts;
// MARK_SKYLINE=1 tints the far mountain mesh red to show where local tiles end.
import { build } from 'vite'
import { _electron } from '@playwright/test'
import { mkdtemp, mkdir, writeFile, cp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const out = positional[0]
const given = selected ?? positional.slice(1).map(Number).filter(Number.isFinite)
const stations = given.length ? given : plan.map(s => s.m)
await mkdir(out, { recursive: true })
const dir = await mkdtemp(join(tmpdir(), 'switchback-shots-'))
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
        const changed = worldTransform(code, id)
        if (changed !== undefined) return changed
        if (id.endsWith('/settings/SettingsStore.ts')) {
          return code.replace('liveWorld: true', 'liveWorld: false')
            .replace('landscapePerformance: false', 'landscapePerformance: ' + !process.env.STANDARD)
        }
        if (id.endsWith('/world/WorldScene.ts')) {
          return code.replace('this.renderer.autoClear = false', '$&; window.auditWorld = this')
        }
        if (id.endsWith('/route/RouteStore.ts')) return code + '\nwindow.auditRoute = RouteStore'
      },
    }],
  })
  app = await _electron.launch({ args: [dir], env: { ...process.env,
    SPINROAD_USER_DATA: join(dir, 'profile'), VITE_DEV_SERVER_URL: '' } })
  const p = await app.firstWindow()
  p.on('pageerror', console.error)
  p.on('console', m => { if (m.type() === 'error' || process.env.VERBOSE) console.error(m.text().slice(-800)) })
  await p.getByRole('button', { name: 'Skip setup' }).click({ timeout: 15000 })
  await p.locator('section[aria-labelledby="free-ride-title"] .route-card', { hasText: routeName }).click()
  await p.getByRole('button', { name: 'Start demo ride' }).click()
  await p.waitForFunction(() => window.auditWorld?.skyline && window.auditWorld.buildings && window.auditRoute.getState().currentDistanceM > 0)
  const setup = await p.evaluate(() => {
    const w = window.auditWorld, r = w.renderer, gl = r.getContext(), debug = gl.getExtension('WEBGL_debug_renderer_info')
    return { gpu: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), size: [r.domElement.width, r.domElement.height], dpr: r.getPixelRatio(), samples: gl.getContextAttributes().antialias ? 1 : 0, shadowSize: w.sun.shadow.mapSize.x, liveLighting: !!w.lighting }
  })
  await writeFile(join(out, 'setup.json'), JSON.stringify({ ...setup, routeId, worldMode, stations, date: new Date().toISOString() }, null, 2))
  if (process.env.MARK_SKYLINE) await p.evaluate(() => { window.markSkyline = true })
  for (const station of stations) {
    await p.evaluate(d => {
      const route = window.auditRoute.getState()
      route.advance(d - 60 - route.currentDistanceM)
    }, station)
    await p.waitForTimeout(3500)
    const jpg = await p.evaluate(d => {
      const w = window.auditWorld
      const tick = w.tick.bind(w)
      if (window.markSkyline) w.skyline.traverse(o => o.material?.emissive?.setRGB(0.6, 0, 0))
      w.tick = () => {}
      w.cornering.reset(d - 16)
      w.camReady = false
      w.lastDistanceM = d - 16
      const pos = w.lanePoint(d - 16)
      w.terrain.update(pos.x, pos.z, Infinity)
      for (let i = -50; i <= 0; i++) tick(40, { distanceM: d + i * 0.32, speedMs: 8, cadence: 85 })
      const data = w.renderer.domElement.toDataURL('image/jpeg', 0.93).split(',')[1]
      w.tick = tick
      console.log(w.scenery.group.children.map(o => o.name + ':' + o.count).join(' '))
      return data
    }, station)
    await writeFile(join(out, station + '.jpg'), Buffer.from(jpg, 'base64'))
    console.log('captured', station)
  }
} finally {
  await app?.close()
  await rm(dir, { recursive: true, force: true })
}
