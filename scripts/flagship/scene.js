// Loaded only by the disposable Vite benchmark. Never bundled in the ride.
import { PRESETS } from './src/route/presets'
import { loadLandscape } from './src/world/Landscape'
import { loadBuildings } from './src/world/buildings'
import { loadSkyline } from './src/world/skyline'
import { WorldScene } from './src/world/WorldScene'

const canvas = document.querySelector('canvas')
let world
window.prepare = async ({ id, expected, off, start, width, height }) => {
  world?.dispose()
  let seed = 30125
  Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296
  const t = performance.now()
  const route = PRESETS.find(r => r.id === id)
  const { points } = route
  const map = await loadLandscape(id, points)
  if (!map) throw Error('Missing landscape')
  if (expected && !map.scenery) throw Error('Missing flagship settings')
  if (off === 'road') map.scenery.features.road = false
  const w = world = window.auditWorld = new WorldScene(canvas, { size: { width, height } })
  w.setRoute(points, route, map, start)
  await w.prepare(start, { skyline: loadSkyline(points, id), buildings: loadBuildings(id, points) })
  if (!w.skyline || !w.buildings) throw Error('Incomplete environment')
  if (off === 'grass') {
    w.ground.group.visible = false
    w.ground.update = () => {}
  }
  if (off === 'treeShadows') w.scenery.group.traverse(o => { o.castShadow = false })
  const gl = w.renderer.getContext()
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  const circuit = {}
  w.roadside.traverse(o => {
    if (o.name.startsWith('circuit-')) circuit[o.name] = (circuit[o.name] ?? 0) + o.count
  })
  return { circuit, facilities: w.buildings.userData.facilities, loadMs: performance.now() - t, length: w.path.length, seed: 30125,
    width: gl.drawingBufferWidth, height: gl.drawingBufferHeight, features: map.scenery?.features,
    renderer: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
    aa: gl.getParameter(gl.SAMPLES), visibility: document.visibilityState, shadowSize: w.sun.shadow.mapSize.x }

}
window.capture = d => {
  const w = world
  w.camReady = false
  for (let i = -40; i <= 0; i++) {
    w.tick(50, { distanceM: d + i * 0.4, speedMs: 8, cadence: 85 })
  }
  return {
    actualM: w.lastDistanceM, camera: [...w.camera.position.toArray(), ...w.camera.quaternion.toArray()],
    jpg: canvas.toDataURL('image/jpeg', 0.96).split(',')[1],
  }
}
window.captureDrone = d => {
  const w = world
  w.camReady = false
  w.tick(100, { distanceM: d, speedMs: 8, cadence: 85 }, 'flyover')
  return canvas.toDataURL('image/jpeg', 0.96).split(',')[1]
}
window.reviewSun = async (m, direction) => {
  const { computeLighting } = await import('./src/world/lighting')
  const heading = world.heading(m)
  const azimuth = Math.atan2(heading.x, -heading.z) * 180/Math.PI
  world.setLighting(computeLighting(14, azimuth + (direction === 'behind' ? 180 : 0), null))
  for (let i = 0; i < 180; i++) world.easeLighting(0.1)
}
window.captureReview = d => {
  const w = world
  const start = Math.max(0, d - 16)
  const p = w.lanePoint(w.pacing.at(start))
  w.terrain.update(p.x,p.z,Infinity)
  w.tick(0,{distanceM:start,speedMs:0,cadence:0})
  if (typeof w.scenery.cells?.size === 'number') w.scenery.update(start,w.camera,Infinity)
  const rider = window.capture(d)
  return {rider:rider.jpg,drone:window.captureDrone(d)}
}

// Exercise export and route changes on the same renderer. No additional preset
// is loaded. A short unconfigured section plays the part of an ordinary import.
window.checkLifecycle = async id => {
  const w = world
  const route = PRESETS.find(r => r.id === id)
  const isMarked = () => !!w.road.children[0].children[0].geometry.attributes.marking
  const near = w.lastDistanceM
  const first = w.furniture?.group
  if (!isMarked() || !first?.children.length) throw Error('Missing opted-in route content')
  const field = w.terrain.field
  const clearance = []
  for (let m = near; m <= near + 240; m += 8) {
    w.tick(100, {distanceM:m,speedMs:8,cadence:85}, 'flyover')
    const p = w.camera.position.clone().sub(w.world.position)
    clearance.push(p.y - field.heightAt(p.x,p.z))
  }
  const exportSize = [canvas.width,canvas.height]
  const shadowBefore = w.sun.shadow.map.width
  const originalTerrain = w.terrain
  const update = originalTerrain.update.bind(originalTerrain)
  let seeks = 0
  originalTerrain.update = (x,z,budget) => {
    if (budget === 400) seeks++
    return update(x,z,budget)
  }
  const tick = (distanceM,speedMs=8) => w.tick(100,{distanceM,speedMs,cadence:85})
  const preload = () => originalTerrain.preloadRestart(w.restartStart.x,w.restartStart.z,Infinity)
  const covered = m => {
    const p = w.lanePoint(w.pacing.at(m))
    return originalTerrain.tiles.has(Math.floor(p.x/200)+','+Math.floor(p.z/200))
  }
  tick(w.path.length - 2)
  preload()
  w.celebrateFinish()
  tick(0.5)
  if (seeks || !covered(0.5) || !covered(50.5) || originalTerrain.restart || !w.confetti.mesh.visible) {
    throw Error('A real restart did not reuse the prepared terrain')
  }
  tick(w.path.length - 2)
  preload()
  tick(near,0)
  if (seeks !== 1 || !covered(near) || originalTerrain.restart) throw Error('Manual seek bypassed its rebuild')
  tick(w.path.length - 1)
  preload()
  const snow = w.precipitation.snow
  if (snow.visible || w.precipitation.kind !== 'none') throw Error('Weather became visible during preparation')
  w.setRoute(route.points.slice(0,100))
  if (first.children.length || w.furniture || w.resolution || isMarked() ||
      originalTerrain.restart || originalTerrain.tiles.size || originalTerrain.group.children.length || w.restartStart) {
    throw Error('Stale route state')
  }
  if (canvas.width !== exportSize[0] || canvas.height !== exportSize[1]) throw Error('Export size changed')
  w.tick(16, {distanceM:0,speedMs:0,cadence:0})
  const shadowAfter = w.sun.shadow.map.width
  if (shadowBefore !== 2560 || shadowAfter !== 4096) throw Error('Shadow target was not restored')
  w.dispose()
  const wrapper = document.createElement('div')
  wrapper.style.cssText = 'width:1440px;height:847px'
  document.body.appendChild(wrapper)
  const live = document.createElement('canvas')
  wrapper.appendChild(live)
  const ride = new WorldScene(live)
  const landscape = await loadLandscape(id, route.points)
  ride.setRoute(route.points, route, landscape, near)
  const before = ride.renderer.getPixelRatio()
  ride.setRoute(route.points.slice(0,100))
  const after = ride.renderer.getPixelRatio()
  const expected = Math.min(devicePixelRatio,2)
  if (before !== 1 || after !== expected || ride.furniture || ride.resolution) throw Error('Stale live settings')
  ride.dispose()
  const minimum = Math.min(...clearance)
  if (minimum < 7.99) throw Error('Drone clearance fell to ' + minimum)
  return { before, after, expected, exportSize, shadowBefore, shadowAfter, minimum, cleared: true,
    manualRebuilds:seeks,restartCovered:true,snowHidden:true }
}

// Exercise the real transition on a stationary camera. Advance the easing
// clock between draws to keep this untimed review separate from HUD timings.
// With clip set, draw every 0.3 s of easing and return labelled frames.
window.weatherViews = async (m, clip) => {
  const { computeLighting } = await import('./src/world/lighting')
  window.captureReview(m)
  const w = world
  w.camReady = false
  const sky = w.sky.material
  const original = sky.uniforms.clouds.value
  const version = sky.version
  const results = []
  // JPEG capture flattens the canvas and can hide holes that expose a white
  // page underneath. Inspect the resolved framebuffer before encoding.
  const gl = w.renderer.getContext()
  const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
  const every = clip ? 3 : 15
  const view = clip && Object.assign(document.createElement('canvas'), { width: 960, height: 564 }).getContext('2d', { alpha: false })
  const still = text => {
    view.drawImage(canvas, 0, 0, 960, 564)
    view.fillStyle = '#06110ec9'; view.fillRect(12, 12, 200, 30)
    view.fillStyle = 'white'; view.font = 'bold 17px monospace'; view.fillText(text, 22, 33)
    return view.canvas.toDataURL('image/jpeg', 0.86).split(',')[1]
  }
  for (const [label, elevation, azimuth, cloudCover] of [
    ['morning', 22, 105, 0.22], ['overcast', 60, 180, 1], ['sunset', 4, 260, 0.28],
    ['rain', 26, 170, 0.87], ['fog', 26, 170, 0.85], ['snow', 26, 170, 0.94], ['night', -18, 290, 0.23],
  ]) {
    const precipitation = ['rain','snow'].includes(label) ? label : 'none'
    const weather = { cloudCover, precipitation, precipitationMmH: precipitation === 'none' ? 0 : 2,
      windSpeedMs: 4, windFromDeg: 210, fog: label === 'fog' }
    w.setLighting(computeLighting(elevation, azimuth, weather))
    w.setPrecipitation(precipitation, weather.precipitationMmH)
    w.setWind(weather)
    let last = sky.uniforms.cover.value
    const frames = []
    for (let i = 0; i < 180; i++) {
      if (i % every === 0 || i === 179) {
        w.tick(100, {distanceM:m,speedMs:0,cadence:0})
        if (clip) frames.push(still(label + ' ' + (i / 10).toFixed(1) + ' s'))
      } else w.easeLighting(0.1)
      const cover = sky.uniforms.cover.value
      if (Math.abs(cover - last) > 0.04 || sky.version !== version || sky.uniforms.clouds.value !== original) {
        throw Error('Discontinuous sky or shader change at ' + label)
      }
      last = cover
    }
    if (Math.abs(last - cloudCover) > 0.001 || (label === 'night') !== (w.lights.level > 0) ||
        w.precipitation.kind !== precipitation) throw Error('Weather mismatch at ' + label)
    gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    let translucentPixels = 0
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 255) translucentPixels++
    results.push({ label, elevation, azimuth, weather, cover:last, lamps:w.lights.level, translucentPixels,
      programs:w.renderer.info.programs.length, jpg:canvas.toDataURL('image/jpeg',0.93).split(',')[1], frames })
  }
  return results
}
