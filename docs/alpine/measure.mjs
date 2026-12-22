import { runSoak } from './soak.mjs'
import { routeId, routeName, worldMode, plan, selected, positional, worldTransform } from './tool-options.mjs'
// Run from repository root with node docs/alpine/measure.mjs <new-output-directory>
// Instrument only a disposable production build. Leave the app, dist and rider profile alone.
import { build } from 'vite'
import { _electron } from '@playwright/test'
import { mkdtemp, mkdir, writeFile, cp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const out = positional[0]
const diagnostic = process.argv.includes('--diagnostic')
const trace = process.argv.includes('--trace')
await mkdir(out, { recursive: true })
const dir = await mkdtemp(join(tmpdir(), 'switchback-audit-'))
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
        if (diagnostic && id.endsWith('/settings/SettingsStore.ts')) {
          const fixed = code.replace('liveWorld: true', 'liveWorld: false')
          return process.argv.includes('--performance')
            ? fixed.replace('landscapePerformance: false', 'landscapePerformance: true')
            : fixed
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
  const issues = []
  p.on('pageerror', error => { issues.push(error.message); console.error(error.message) })
  p.on('console', m => { if (m.type() === 'error') { issues.push(m.text().slice(-1500)); console.error(m.text().slice(-800)) } })
  await p.getByRole('button', { name: 'Skip setup' }).click({ timeout: 15000 })
  await p.locator('section[aria-labelledby="free-ride-title"] .route-card', { hasText: routeName }).click()
  await p.getByRole('button', { name: 'Start demo ride' }).click()
  await p.waitForFunction(() => window.auditWorld?.skyline && window.auditWorld.buildings && window.auditRoute.getState().currentDistanceM > 0)
  const setup = await p.evaluate(({ diagnostic, trace }) => {
    const w = window.auditWorld, r = w.renderer, gl = r.getContext()
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    r.info.autoReset = false
    const tick = w.tick.bind(w)
    window.draw = tick
    window.samples = []
    window.stalls = []
    if (trace) {
      // Identify which part of the production tick blocks, without GPU query probes.
      for (const [label, target, key] of [
        ['terrain', w.terrain, 'update'], ['plants', w.scenery, 'update'],
        ['ground', w.ground, 'update'], ['draw', r, 'render'],
        ['shadow', r.shadowMap, 'render'], ['submit', r, 'renderBufferDirect'],
      ]) {
        const original = target[key].bind(target)
        target[key] = (...args) => {
          const start = performance.now()
          const value = original(...args)
          const ms = performance.now() - start
          if (ms > 12) window.stalls.push({ label, start, ms, m: w.lastDistanceM,
            material: label === 'submit' ? args[3]?.type : null,
            object: label === 'submit' ? {
              name: ['buildings','roadside','scenery','terrain','ground','animals','rider','road']
                .find(k => w[k]?.group?.getObjectById(args[4].id) || w[k]?.getObjectById?.(args[4].id)),
              geo: args[2].type, count: args[2].attributes.position.count, instances: args[4].count,
              texture: args[3].map?.image?.width, mat: args[3].id,
              instanceType: w.scenery.group.children.indexOf(args[4]),
            } : undefined })
          return value
        }
      }
    }
    const timer = diagnostic && !trace && gl.getExtension('EXT_disjoint_timer_query_webgl2')
    const pending = []
    let frame = 0
    function measure(label, action) {
      const q = gl.createQuery()
      gl.beginQuery(timer.TIME_ELAPSED_EXT, q)
      action()
      gl.endQuery(timer.TIME_ELAPSED_EXT)
      pending.push({ q, label, rows: window.gpuTimes })
    }
    window.gpuTimes = []
    if (timer) {
      const shadow = r.shadowMap.render.bind(r.shadowMap)
      r.shadowMap.render = (...args) => {
        if (frame % 6 === 3 && r.shadowMap.needsUpdate) measure('shadow', () => shadow(...args))
        else shadow(...args)
      }
    }
    w.tick = (...args) => {
      frame++
      if (timer && pending.length) {
        if (gl.getParameter(timer.GPU_DISJOINT_EXT)) {
          for (const { q } of pending.splice(0)) gl.deleteQuery(q)
        }
        while (pending.length && gl.getQueryParameter(pending[0].q, gl.QUERY_RESULT_AVAILABLE)) {
          const { q, label, rows } = pending.shift()
          rows.push([label, gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6])
          gl.deleteQuery(q)
        }
      }
      r.info.reset()
      const start = performance.now()
      if (timer && frame % 6 === 0) measure('world', () => tick(...args))
      else tick(...args)
      const { calls, triangles } = r.info.render
      window.samples.push([start, performance.now() - start, args[1].distanceM, calls, triangles])
    }
    return { gpu: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
      forestRange: w.scenery.frameRange, shadowSize: w.sun.shadow.mapSize.x, timer: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'), dpr: devicePixelRatio,
      size: [gl.drawingBufferWidth, gl.drawingBufferHeight], samples: gl.getParameter(gl.SAMPLES),
      finish: w.points.at(-1), liveLighting: !!w.lighting, ua: navigator.userAgent,
      assets: { plan: w.terrain.field.landscape?.assets, closeFir: !!w.terrain.field.landscape?.firModel, rocks: !!w.terrain.field.landscape?.rock, groundDetail: !!w.terrain.field.landscape?.surfaceMap, groundColour: !!w.terrain.field.landscape?.surfaceColour },
      canopies: { fir: !!w.terrain.field.landscape?.firViews, broadleaf: !!w.terrain.field.landscape?.broadleafViews } }
  }, { diagnostic, trace })
  Object.assign(setup, { routeId, worldMode, stations: selected ?? plan.map(s => s.m) }); console.log(setup)
  await writeFile(join(out, 'setup.json'), JSON.stringify(setup, null, 2))
  if (process.argv.includes('--soak')) {
    for (const [setting, loaded] of [['closeConiferM', 'closeFir'], ['scannedRocks', 'rocks'], ['groundDetail', 'groundDetail'], ['groundColour', 'groundColour']]) {
      if (setup.assets.plan?.[setting] && !setup.assets[loaded]) throw Error('Expected asset unavailable: ' + setting)
    }
    await runSoak({ page: p, app, out, setup, routeId })
    if (issues.length) throw Error(issues.join('\n'))
  }
  const stations = process.argv.includes('--sweep') || process.argv.includes('--soak') ? [] : selected ?? (routeId === 'stelvio' ? (process.argv.includes('--forest') ? [8000] : trace ? [0, 8000] : process.argv.includes('--upper-only') ? [22100] : [0, 8000, 16100, 22100]) : plan.map(s => Math.max(0, s.m - 100)))
  for (const metres of stations) {
    if (metres) await p.evaluate(d => {
      const route = window.auditRoute.getState()
      route.advance(d - route.currentDistanceM)
    }, metres)
    await p.waitForTimeout(process.env.QUICK ? 4200 : 8000)
    const snapshot = () => p.evaluate(() => {
      const w = window.auditWorld
      window.samples = []
      window.gpuTimes = []
      return { distance: w.lastDistanceM, tiles: w.terrain.tiles.size,
        heap: performance.memory?.usedJSHeapSize, ...w.renderer.info.memory,
        trees: w.scenery.group.children.map(o => o.count), visible: document.visibilityState }
    })
    const before = await snapshot()
    console.log(metres, before)
    await p.waitForTimeout(process.env.QUICK ? 7500 : 25000)
    const [frames, gpu] = await p.evaluate(() => [window.samples, window.gpuTimes])
    const after = await snapshot()
    const results = { before, after, frames, gpu }
    await writeFile(join(out, metres + '.json'), JSON.stringify(results))
    console.log('frames', frames.length, frames.at(-1))
    const canvasJpg = await p.evaluate(() => window.auditWorld.renderer.domElement.toDataURL('image/jpeg', 0.92).split(',')[1])
    await writeFile(join(out, metres + '.jpg'), Buffer.from(canvasJpg, 'base64'))
    if (diagnostic && !process.argv.includes('--timing-only')) {
      // Separate, offline camera comparison. Replay identical positions with a 2s lead-in.
      const station = routeId === 'stelvio' && !selected ? [180, 8100, 16140, 22140][[0, 8000, 16100, 22100].indexOf(metres)] : metres + 100
      const movie = process.env.MOVIE
      const length = Number(process.env.CLIP_FRAMES || 75)
      await p.evaluate(d => {
        const w = window.auditWorld
        window.restoreTick = w.tick
        w.tick = () => {}
        w.cornering.reset(d - 16)
        w.camReady = false
        w.lastDistanceM = d - 16
        const pos = w.lanePoint(d - 16)
        w.terrain.update(pos.x, pos.z, Infinity)
        window.drawAt = (m) => window.draw(40, { distanceM: m, speedMs: 8, cadence: 85 })
        for (let i = -50; i < 0; i++) window.drawAt(d + i * 0.32)
      }, station)
      for (let i = 0; i < (movie ? length : 1); i++) {
        const data = await p.evaluate(d => {
          window.drawAt(d)
          return window.auditWorld.renderer.domElement.toDataURL('image/jpeg', 0.94).split(',')[1]
        }, station + i * 0.32)
        const jpg = Buffer.from(data, 'base64')
        if (!i) await writeFile(join(out, station + '-view.jpg'), jpg)
        if (movie) await writeFile(join(out, 'clip-' + (length * stations.indexOf(metres) + i) + '.jpg'), jpg)
      }
      await p.evaluate(() => { window.auditWorld.tick = window.restoreTick })
    }
  }
  // Geometry/streaming coverage, not a real-time test. Load the complete
  // neighbourhood at each station and submit a rider frame before moving on.
  if (process.argv.includes('--sweep')) {
    const rows = await p.evaluate(async () => {
      const w = window.auditWorld, rows = []
      const restore = w.tick
      w.tick = () => {}
      try {
        for (let i = 0; i <= Math.ceil(w.path.length / 100); i++) {
          const d = Math.min(w.path.length, i * 100)
          const pos = w.lanePoint(d)
          w.terrain.update(pos.x, pos.z, Infinity)
          w.camReady = false
          w.cornering.reset(d)
          w.lastDistanceM = d
          w.renderer.info.reset()
          window.draw(40, { distanceM: d, speedMs: 8, cadence: 85 })
          const key = Math.floor(pos.x / 200) + ',' + Math.floor(pos.z / 200)
          const info = w.renderer.info
          rows.push({ d, present: w.terrain.tiles.has(key), tiles: w.terrain.tiles.size,
            ...info.memory, triangles: info.render.triangles, calls: info.render.calls,
            counts: w.scenery.group.children.map(o => o.count),
            lost: w.renderer.getContext().isContextLost() })
          if (i % 5 === 0) await new Promise(resolve => requestAnimationFrame(resolve))
        }
      } finally {
        w.tick = restore
      }
      return rows
    })
    await writeFile(join(out, 'sweep.json'), JSON.stringify(rows))
    if (rows.some(row => !row.present || row.lost || !row.triangles)) throw Error('Route sweep failed')
  }
  if (trace) await writeFile(join(out, 'stalls.json'), JSON.stringify(await p.evaluate(() => window.stalls)))
  const corridor = process.argv.includes('--corridor')
  if (process.argv.includes('--stress') || corridor) {
    // Render-only synthetic speed test. Keep the demo engine, HUD and telemetry unchanged.
    const result = await p.evaluate(async ({ corridor, initial, seconds }) => {
      const w = window.auditWorld
      const render = w.tick.bind(w)
      const d = initial
      const pos = w.lanePoint(d)
      w.terrain.update(pos.x, pos.z, Infinity)
      w.cornering.reset(d)
      w.lastDistanceM = d
      w.camReady = false
      let start = 0
      let gaps = 0
      const tiles = []
      return await new Promise(resolve => {
        w.tick = (dt, frame) => {
          const now = performance.now()
          if (!start) {
            start = now
            window.samples = []
          }
          const t = (now - start) / 1000
          const travelled = d + (corridor ? 10 : 20) * t
          const at = travelled % w.routePoints.at(-1).distanceFromStartM
          render(dt, { ...frame, distanceM: at, speedMs: corridor ? 10 : 20 })
          const p = w.lanePoint((at + 50) % w.routePoints.at(-1).distanceFromStartM)
          const key = Math.floor(p.x / 200) + ',' + Math.floor(p.z / 200)
          if (!w.terrain.tiles.has(key)) gaps++
          if (t >= tiles.length) tiles.push(w.terrain.tiles.size)
          if (t >= seconds) {
            w.tick = render
            resolve({ frames: window.samples, gaps, tiles, speedMs: corridor ? 10 : 20, startM: d, seconds })
          }
        }
      })
    }, { corridor, initial: Number(process.env.STRESS_FROM ?? (routeId === 'stelvio' ? (corridor ? 8000 : 8140) : Math.min(plan[1].m, setup.finish.distanceFromStartM - 1000))), seconds: Number(process.env.STRESS_SECONDS ?? (corridor ? 40 : 45)) })
    await writeFile(join(out, 'stress.json'), JSON.stringify(result))
  }
} finally {
  await app?.close()
  await rm(dir, {recursive:true, force:true})
}
