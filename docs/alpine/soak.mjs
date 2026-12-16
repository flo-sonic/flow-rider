// Imported by measure.mjs --soak. Synthetic rendering only: no route, physics,
// telemetry or persisted quality changes. Teleports and GC are outside timings.
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export function distribution(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  const percentile = p => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? null
  return { n: sorted.length, mean: sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : null,
    p50: percentile(.5), p95: percentile(.95), p99: percentile(.99), max: sorted.at(-1) ?? null }
}
function frameSummary(frames, gpu) {
  const gaps = frames.slice(1).map((f, i) => f[0] - frames[i][0])
  const timing = distribution(gaps), slow = gaps.toSorted((a, b) => b - a).slice(0, Math.max(1, Math.ceil(gaps.length * .01)))
  return { fps: 1000 / timing.mean, onePercentLowFps: 1000 / distribution(slow).mean,
    frameMs: timing, cpuSubmitMs: distribution(frames.map(f => f[1])),
    calls: distribution(frames.map(f => f[3])), triangles: distribution(frames.map(f => f[4])),
    gpuWorldMs: distribution(gpu.filter(r => r[0] === 'world').map(r => r[1])),
    gpuShadowMs: distribution(gpu.filter(r => r[0] === 'shadow').map(r => r[1])) }
}
export async function runSoak({ page, app, out, setup, routeId }) {
  const seconds = Number(process.env.SOAK_SECONDS ?? 45)
  if (!Number.isFinite(seconds) || seconds < 5) throw Error('SOAK_SECONDS must be at least 5')
  const stations = routeId === 'stelvio' ? [180, 8000, 16100, 22100, 8000, 180] : setup.stations
  const cdp = await page.context().newCDPSession(page)
  const processMemory = () => app.evaluate(({ app }) => app.getAppMetrics().map(m => ({ type: m.type, pid: m.pid, memory: m.memory })))
  const snapshot = () => page.evaluate(() => {
    const w = window.auditWorld, r = w.renderer, gl = r.getContext()
    return { heap: performance.memory?.usedJSHeapSize, ...r.info.memory, tiles: w.terrain.tiles.size,
      quality: { size: [gl.drawingBufferWidth, gl.drawingBufferHeight], dpr: devicePixelRatio,
        samples: gl.getParameter(gl.SAMPLES), shadowSize: w.sun.shadow.mapSize.x,
        forestRange: w.scenery.frameRange, visibility: document.visibilityState }, lost: gl.isContextLost() }
  })
  const phases = []
  for (const [index, startM] of stations.entries()) {
    // Collection is diagnostic, outside the timed interval. The test still
    // records natural GC stalls while riding; no collection occurs in that loop.
    await cdp.send('HeapProfiler.collectGarbage')
    const processBefore = await processMemory()
    const result = await page.evaluate(async ({ startM, seconds }) => {
      const w = window.auditWorld, render = (window.soakTick ??= w.tick.bind(w))
      const pos = w.lanePoint(startM)
      w.terrain.update(pos.x, pos.z, Infinity)
      w.cornering.reset(startM); w.lastDistanceM = startM; w.camReady = false
      let began = 0, recording = false, missing = 0, sample = 0
      const memory = [], speeds = startM === 180 ? 10 : 20
      return await new Promise(resolve => {
        w.tick = (dt, frame) => {
          const now = performance.now()
          if (!began) began = now
          const elapsed = (now - began) / 1000
          // Five stationary seconds settle the camera/streaming after teleport.
          const moving = Math.max(0, elapsed - 5)
          if (elapsed >= 5 && !recording) {
            window.samples = []; window.gpuTimes = []; recording = true
          }
          render(dt, { ...frame, distanceM: startM + moving * speeds, speedMs: speeds })
          if (recording) {
            const p = w.lanePoint(startM + moving * speeds + 50)
            if (!w.terrain.tiles.has(Math.floor(p.x / 200) + ',' + Math.floor(p.z / 200))) missing++
            if (moving >= sample) {
              memory.push({ seconds: moving, heap: performance.memory?.usedJSHeapSize,
                ...w.renderer.info.memory, tiles: w.terrain.tiles.size, hidden: document.hidden })
              sample++
            }
          }
          if (moving >= seconds) {
            w.tick = () => {}
            resolve({ frames: window.samples, gpu: window.gpuTimes, memory, missing,
              startM, endM: startM + moving * speeds, speedMs: speeds, seconds: moving })
          }
        }
      })
    }, { startM, seconds })
    const natural = await snapshot()
    await cdp.send('HeapProfiler.collectGarbage')
    const afterGC = await snapshot(), processAfter = await processMemory()
    afterGC.cdpHeap = await cdp.send('Runtime.getHeapUsage')
    afterGC.heap = afterGC.cdpHeap.usedSize
    const summary = { index, startM, endM: result.endM, seconds: result.seconds, speedMs: result.speedMs,
      ...frameSummary(result.frames, result.gpu), missingAheadFrames: result.missing,
      natural, afterGC, processBefore, processAfter }
    phases.push(summary)
    await writeFile(join(out, `soak-${index}.json`), JSON.stringify(result))
    await writeFile(join(out, 'soak-summary.json'), JSON.stringify({ setup, target: { frameP95Ms: 1000 / 60, onePercentLowFps: 55 },
      absolutePerformanceTargetMet: phases.every(p => p.frameMs.p95 <= 1000 / 60 && p.onePercentLowFps >= 55), phases }, null, 2))
    console.log('soak', index, startM, 'fps', summary.fps.toFixed(2), 'p95', summary.frameMs.p95.toFixed(2), 'postGC MB', (afterGC.heap / 1048576).toFixed(2))
    const q = afterGC.quality
    if (afterGC.lost || q.visibility !== 'visible' || result.memory.some(m => m.hidden) ||
      JSON.stringify(q.size) !== JSON.stringify(setup.size) || q.dpr !== setup.dpr ||
      q.samples !== setup.samples || q.shadowSize !== setup.shadowSize || q.forestRange !== setup.forestRange) throw Error('Rendering quality or visibility changed during soak')
    if (result.missing) throw Error('Terrain unavailable 50 m ahead during soak')
  }
  await page.evaluate(() => { window.auditWorld.tick = window.soakTick })
  await cdp.detach()
  return phases
}
