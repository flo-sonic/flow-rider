// Hardware-specific regression check. The 60 FPS ambition remains a separate
// absolute target; relative parity cannot establish that the target is met.
import { readFile } from 'node:fs/promises'
const [beforeFile, afterFile] = process.argv.slice(2)
if (!beforeFile || !afterFile) throw Error('Provide baseline and candidate soak-summary.json')
const [before, after] = await Promise.all([beforeFile, afterFile].map(async file => JSON.parse(await readFile(file, 'utf8'))))
for (const key of ['gpu', 'size', 'dpr', 'samples', 'shadowSize', 'forestRange', 'routeId', 'liveLighting']) {
  if (JSON.stringify(before.setup[key]) !== JSON.stringify(after.setup[key])) throw Error('Incompatible setup: ' + key)
}
if (before.phases.length !== after.phases.length) throw Error('Different phase counts')
const failures = [], rows = []
for (const [i, current] of after.phases.entries()) {
  const base = before.phases[i]
  if (current.startM !== base.startM || current.speedMs !== base.speedMs || Math.abs(current.seconds - base.seconds) > 1) throw Error('Incompatible phase ' + i)
  const limits = {
    frameP95: [current.frameMs.p95, base.frameMs.p95 * 1.05],
    frameP99: [current.frameMs.p99, base.frameMs.p99 * 1.05],
    cpuSubmitP95: [current.cpuSubmitMs.p95, base.cpuSubmitMs.p95 * 1.05],
    inverseOnePercentLow: [1 / current.onePercentLowFps, 1 / (base.onePercentLowFps * .95)],
    postGCHeap: [current.afterGC.heap, base.afterGC.heap + 8 * 1048576],
    postGCBackingStorage: [current.afterGC.cdpHeap.backingStorageSize, base.afterGC.cdpHeap.backingStorageSize + 8 * 1048576],
    geometries: [current.afterGC.geometries, base.afterGC.geometries + 4],
    textures: [current.afterGC.textures, base.afterGC.textures + 2],
  }
  for (const [metric, [actual, limit]] of Object.entries(limits)) {
    if (!Number.isFinite(actual) || actual > limit) failures.push({ phase: i, metric, actual, limit })
  }
  rows.push({ phase: i, startM: current.startM, frameP95ChangePercent: 100 * (current.frameMs.p95 / base.frameMs.p95 - 1),
    target60FPSMet: current.frameMs.p95 <= 1000 / 60 && current.onePercentLowFps >= 55 })
}
console.log(JSON.stringify({ rows, failures, budgets: { relativeFrameAndCpuPercent: 5, relativeOnePercentLowPercent: -5,
  postGCHeapAllowanceMiB: 8, backingStorageAllowanceMiB: 8, geometryAllowance: 4, textureAllowance: 2, absoluteTargetFrameMs: 1000 / 60, targetOnePercentLowFPS: 55 } }, null, 2))
if (failures.length) process.exitCode = 1
