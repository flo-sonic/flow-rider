import { routeId, routeName, worldMode, plan, selected, positional, worldTransform } from './tool-options.mjs'
// Paired A/B timing in one session: replays the same 100 m from FROM (default 8000) at
// 10 m/s (DURATION s, default 10) for each named config in turn, ROUNDS times. Each config is JS run with w = WorldScene, f = Forest.
// CONFIGS='{"full":"","noNear":"f.nearRange.value = 0"}' node docs/alpine/ab.mjs --diagnostic [--performance]
// Instrument only a disposable production build. Leave the app, dist and rider profile alone.
import { build } from 'vite'
import { _electron } from '@playwright/test'
import { mkdtemp, mkdir, writeFile, cp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const diagnostic = process.argv.includes('--diagnostic')
const trace = process.argv.includes('--trace')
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
        // window.useBuildings(variant) swaps in the buildings built as `variant` ('dressed',
        // 'plain', or one dressing feature left out: noQuoins, noApron, noSurround, noSill,
        // noBalcony, noRoofEdge, noChimney, noGardens), built once and kept. window.unplant()
        // takes the garden trees and hedges out of the forest until the next config.
        if (id.endsWith('/world/WorldScene.ts')) {
          return code.replace('this.renderer.autoClear = false', '$&; window.auditWorld = this')
            .replace('setBuildings(file: BuildingFile) {', '$& window.buildingFile = file;') + `
window.useBuildings = (variant) => {
  const w = window.auditWorld, cache = (window.buildingVariants ??= { dressed: w.buildings })
  if (!cache[variant]) {
    window.buildVariant = variant
    const points = w.routePoints, mid = points[Math.floor(points.length / 2)]
    cache[variant] = buildBuildings(decodeBuildings(window.buildingFile, points), w.terrain.field, regionAt(mid.lat, mid.lon)).group
    w.useStructureDepth(cache[variant])
    window.buildVariant = undefined
  }
  for (const group of Object.values(cache)) w.world.remove(group)
  w.world.add(cache[variant])
  w.buildings = cache[variant]
}
window.unplant = () => {
  const f = window.auditWorld.scenery
  window.planted ??= [...f.planted.values()].flat()
  f.setBuildings(f.blocked, [])
}
// Reuse the same landscape, placement, lighting and renderer for alternating
// comparisons of the painted and baked canopies. Used only in this temporary build.
window.useFir = (name) => {
  const w = window.auditWorld, current = w.scenery
  const cache = (window.firVariants ??= { natural: current })
  if (!cache[name]) {
    const map = Object.assign(Object.create(Object.getPrototypeOf(current.map)), current.map, { firViews: undefined, firTwig: undefined, broadleafViews: undefined, firModel: undefined })
    const f = new Forest(w.points, w.terrain.field, map, w.wind, current.frameRange)
    f.applyTextures()
    f.setBuildings(current.blocked, [...current.planted.values()].flat())
    f.setLight(current.crowns.find(m => !m.userData.canopyExposure).color.r)
    cache[name] = f
  }
  w.world.remove(current.group)
  w.scenery = cache[name]
  w.world.add(w.scenery.group)
}
window.useTreeDetail = (name) => {
  const w = window.auditWorld, current = w.scenery
  const cache = (window.treeDetails ??= { detailed: current })
  if (!cache[name]) {
    const map = Object.assign(Object.create(Object.getPrototypeOf(current.map)), current.map, { firModel: undefined }, name === 'baseline' ? { rock: undefined } : {})
    const f = new Forest(w.points, w.terrain.field, map, w.wind, current.frameRange)
    f.applyTextures()
    f.setBuildings(current.blocked, [...current.planted.values()].flat())
    f.setLight(current.crowns.find(m => !m.userData.canopyExposure).color.r)
    cache[name] = f
  }
  w.world.remove(current.group)
  w.scenery = cache[name]
  w.world.add(w.scenery.group)
}
window.useAcceptance = (name) => {
  window.useTreeDetail(name === 'baseline' ? 'baseline' : 'detailed')
  const ground = window.auditWorld.ground, mesh = ground.meshes[2]
  const cache = (window.groundRockVariants ??= { detailed: { geometry: mesh.geometry, material: mesh.material }, baseline: window.makeLegacyGroundRock() })
  const chosen = cache[name === 'baseline' ? 'baseline' : 'detailed']
  mesh.geometry = chosen.geometry; mesh.material = chosen.material
  mesh.computeBoundingSphere()
  window.surfaceColourFlag.value = name === 'baseline' ? 0 : 1
  window.shoulderBlendFlag.value = name === 'baseline' ? 0 : window.auditWorld.terrain.field.landscape.assets.shoulderBlend
}`
        }
        if (id.endsWith('/route/RouteStore.ts')) return code + '\nwindow.auditRoute = RouteStore'
        if (id.endsWith('/world/GroundDetail.ts')) return code + '\nwindow.makeLegacyGroundRock = () => ({ geometry: kindGeometry("boulder", true), material: new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true}) })'
        if (id.endsWith('/world/TerrainMesh.ts')) return code.replace('shader.uniforms.hasSurfaceColour = { value: Number(!!field.landscape!.surfaceColour) }', '$&; window.surfaceColourFlag = shader.uniforms.hasSurfaceColour; window.shoulderBlendFlag = shader.uniforms.shoulderBlend')
        // window.composeOff restores the forest layout without stands, glades and understory.
        // window.patterns.value = 0 skips the building surface patterns at runtime.
        if (id.endsWith('/world/BuildingMesh.ts')) {
          const not = (name) => `window.buildVariant !== '${name}'`
          return code.replace('field.landscape ? dressing(', `field.landscape && ${not('plain')} ? dressing(`)
            .replace("if (dress?.surround != null && plan.kind === 'house') {", `if (dress?.surround != null && plan.kind === 'house' && ${not('noQuoins')}) {`)
            .replace('if (dress) apron(', `if (dress && ${not('noApron')}) apron(`)
            .replace('if (dress?.surround != null) {', `if (dress?.surround != null && ${not('noSurround')}) {`)
            .replace('if (dress && !door) {', `if (dress && !door && ${not('noSill')}) {`)
            .replace('if (dress?.balconies.has(i))', `if (dress?.balconies.has(i) && ${not('noBalcony')})`)
            .replace('    if (!dress) continue\n', `    if (!dress || !(${not('noRoofEdge')})) continue\n`)
            .replace("if (dress && (plan.kind === 'house'", `if (dress && ${not('noChimney')} && (plan.kind === 'house'`)
            .replace('for (const home of homes) {', `for (const home of ${not('noGardens')} ? homes : []) {`)
            .replace('uniform highp sampler2DArray surfaceAtlas;', 'uniform highp sampler2DArray surfaceAtlas;\nuniform float uPatterns;')
            .replace('if (id < 0.5) return colour;', 'if (id < 0.5 || uPatterns < 0.5) return colour;')
            .replace('shader.uniforms.surfaceAtlas = { value: atlas }', 'shader.uniforms.surfaceAtlas = { value: atlas }; shader.uniforms.uPatterns = (window.patterns ??= { value: 1 })')
        }
        if (id.endsWith('/world/Forest.ts')) {
          return code.replace('const stand = valueNoise(', 'const stand = window.composeOff ? 0 : valueNoise(')
            .replace('const glade = Math.min(', 'const glade = window.composeOff ? 0 : Math.min(')
            .replace('if (tree && forest > 0.5 && clearance > 12', 'if (!window.composeOff && tree && forest > 0.5 && clearance > 12')
            // window.forestRadius (m) draws only cells within it; set f.last = NaN to apply.
            .replace('if (range > RADIUS + STEP + 1) continue', 'if (range > (window.forestRadius ?? RADIUS) + STEP + 1) continue')
        }
      },
    }],
  })
  app = await _electron.launch({ args: [dir], env: { ...process.env,
    SPINROAD_USER_DATA: join(dir, 'profile'), VITE_DEV_SERVER_URL: '' } })
  const p = await app.firstWindow()
  p.on('pageerror', console.error)
  p.on('console', m => { if (m.type() === 'error') console.error(m.text().slice(-800)) })
  await p.getByRole('button', { name: 'Skip setup' }).click({ timeout: 15000 })
  await p.locator('section[aria-labelledby="free-ride-title"] .route-card', { hasText: routeName }).click()
  await p.getByRole('button', { name: 'Start demo ride' }).click()
  await p.waitForFunction(() => window.auditWorld?.skyline && window.auditWorld.buildings && window.auditRoute.getState().currentDistanceM > 0)

  const configs = JSON.parse(process.env.CONFIGS)
  const rounds = Number(process.env.ROUNDS || 4)
  const start = Number(process.env.FROM ?? selected?.[0] ?? plan[0]?.m ?? 0)
  await p.evaluate(d => { const r = window.auditRoute.getState(); r.advance(d - r.currentDistanceM) }, start)
  await p.waitForTimeout(5000)
  if (process.env.PREPARE) {
    await p.evaluate(code => new Function(code)(), process.env.PREPARE)
    await p.waitForTimeout(5000)
  }
  const results = {}
  for (let round = 0; round < rounds; round++) for (const name of Object.keys(configs)) {
    const [frames, tris, gpu] = await p.evaluate(async ([code, d, duration]) => {
      const w = window.auditWorld, f = w.scenery
      f.nearRange.value = f.frameRange; f.contact.visible = true; window.useBuildings('dressed'); w.buildings.visible = true
      if (window.planted && !f.planted.size) f.setBuildings(f.blocked, window.planted)
      if (window.patterns) window.patterns.value = 1
      if (window.composeOff) { window.composeOff = false; f.cells.clear(); f.last = NaN }
      new Function('w', 'f', code)(w, f)
      const render = w.tick.bind(w)
      const draw = w.render.bind(w), gl = w.renderer.getContext()
      const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2')
      const pending = [], gpu = []
      let drawn = 0
      w.render = () => {
        if (!timer || ++drawn % 6) return draw()
        const query = gl.createQuery()
        gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
        draw()
        gl.endQuery(timer.TIME_ELAPSED_EXT)
        pending.push(query)
      }
      const pos = w.lanePoint(d)
      w.terrain.update(pos.x, pos.z, Infinity)
      w.cornering.reset(d); w.lastDistanceM = d; w.camReady = false
      let t0 = 0, last = 0
      const times = []
      return await new Promise(resolve => {
        w.tick = (dt, frame) => {
          const now = performance.now()
          if (!t0) t0 = now; else times.push(now - last)
          last = now
          const t = (now - t0) / 1000
          render(dt, { ...frame, distanceM: d + 10 * t, speedMs: 10 })
          while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
            const query = pending.shift()
            if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6)
            gl.deleteQuery(query)
          }
          if (t > duration) {
            w.tick = render
            w.render = draw
            pending.forEach(query => gl.deleteQuery(query))
            resolve([times, w.buildings.children.reduce((n, c) => n + c.geometry.getAttribute('position').count / 3, 0), gpu])
          }
        }
      })
    }, [configs[name], start, Number(process.env.DURATION || 10)])
    const warm = frames.slice(20)
    const mean = warm.reduce((a, b) => a + b, 0) / warm.length
    ;(results[name] ??= []).push(+mean.toFixed(2))
    gpu.sort((a, b) => a - b)
    console.log(round, name, mean.toFixed(2), 'ms', 'GPU p50', gpu.length ? gpu[Math.floor(gpu.length / 2)].toFixed(2) : 'unavailable', 'ms', gpu.length, 'queries', 'building triangles', tris)
  }
  for (const [name, list] of Object.entries(results)) {
    const avg = list.reduce((a, b) => a + b, 0) / list.length
    console.log(name.padEnd(12), list.join(' '), '→', avg.toFixed(2), 'ms', (1000 / avg).toFixed(1), 'FPS')
  }
} finally {
  await app?.close()
  await rm(dir, {recursive:true, force:true})
}
