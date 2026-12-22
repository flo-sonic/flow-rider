// Self-contained so Playwright can install this on either the real ride or the fixed replay.
export async function probe({ mode, station, seconds, warm, speed, step, sweep, breakdown }) {
  const w = window.auditWorld, r = w.renderer, gl = r.getContext()
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const samples = [], pending = [], issues = []
  const snapshot = () => ({ m: w.lastDistanceM, visibility: document.visibilityState,
    width: gl.drawingBufferWidth, height: gl.drawingBufferHeight, tiles: w.terrain.tiles.size,
    heap: performance.memory?.usedJSHeapSize, ...r.info.memory })
  const setup = { gpu: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
    samples: gl.getParameter(gl.SAMPLES), shadow: w.sun.shadow.mapSize.x, dpr: devicePixelRatio,
    live: !!w.lighting, start: snapshot() }
  const tick = w.tick, shadow = r.shadowMap.render, auto = r.info.autoReset
  r.info.autoReset = false
  let depth = 0, begin, previous, disjoint = 0
  r.shadowMap.render = function (...args) {
    const n = r.info.render.triangles
    shadow.apply(this, args)
    depth += r.info.render.triangles - n
  }
  const restore = []
  let costs
  if (breakdown) {
    for (const [object, method, label] of [
      [w.scenery, 'update', 'forest'], [w.ground, 'update', 'ground'],
      [w.terrain, 'update', 'terrain'], [w, 'render', 'render'],
    ]) {
      const original = object[method]
      object[method] = function (...args) {
        const start = performance.now()
        const result = original.apply(this, args)
        if (costs) costs[label] = performance.now() - start
        return result
      }
      restore.push(() => { object[method] = original })
    }
  }
  const measure = (dt, frame) => {
    costs = breakdown ? {} : undefined
    const t = performance.now()
    const gap = t - previous
    previous = t
    if (ext && gl.getParameter(ext.GPU_DISJOINT_EXT)) {
      disjoint++
      for (const [q] of pending.splice(0)) gl.deleteQuery(q)
    }
    while (pending.length && gl.getQueryParameter(pending[0][0], gl.QUERY_RESULT_AVAILABLE)) {
      const [q, row] = pending.shift()
      row.gpu = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6
      gl.deleteQuery(q)
    }
    const query = ext && samples.length % 6 === 0 ? gl.createQuery() : null
    if (query) gl.beginQuery(ext.TIME_ELAPSED_EXT, query)
    r.info.reset()
    depth = 0
    const start = performance.now()
    tick.call(w, dt, frame)
    const cpu = performance.now() - start
    const row = { m: w.lastDistanceM, gap, cpu, costs, calls: r.info.render.calls,
      color: r.info.render.triangles - depth, shadow: depth }
    if (query) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push([query, row]) }
    if (samples.length % 120 === 0) row.resources = snapshot()
    samples.push(row)
    if (gl.isContextLost()) throw Error('Lost WebGL context')
    const p = w.lanePoint(w.pacing.at(w.lastDistanceM))
    if (!w.terrain.tiles.has(Math.floor(p.x / 200) + ',' + Math.floor(p.z / 200))) issues.push(w.lastDistanceM)
  }
  try {
    if (mode === 'hud') {
      await new Promise(resolve => setTimeout(resolve, warm * 1000))
      w.tick = measure
      await new Promise(resolve => setTimeout(resolve, seconds * 1000))
    } else if (sweep) {
      // Continuous spatial traversal, not a real-time throughput test.
      const end = w.path.length
      for (let m = 0; m < end; m += step) {
        measure(100, { distanceM: m, speedMs: speed, cadence: 85 })
        if (samples.length % 16 === 0) await new Promise(resolve => requestAnimationFrame(resolve))
      }
      measure(100, { distanceM: end, speedMs: speed, cadence: 85 })
      measure(100, { distanceM: 0, speedMs: speed, cadence: 85 })
    } else {
      const start = performance.now()
      for (;;) {
        await new Promise(resolve => requestAnimationFrame(resolve))
        const now = performance.now()
        if (!begin && now - start < warm * 1000) {
          tick.call(w, 16, { distanceM: station, speedMs: 0, cadence: 0 })
          continue
        }
        begin ??= now
        const elapsed = (now - begin) / 1000
        measure(previous ? now - previous : 16, { distanceM: station + elapsed * speed, speedMs: speed, cadence: 85 })
        if (elapsed >= seconds) break
      }
    }
  } finally {
    r.info.autoReset = auto
    r.shadowMap.render = shadow
    w.tick = tick
    for (const undo of restore) undo()
    for (const [q] of pending) gl.deleteQuery(q)
  }
  return { setup, end: snapshot(), disjoint, issues, samples }
}
