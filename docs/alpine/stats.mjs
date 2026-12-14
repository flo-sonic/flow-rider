// node docs/alpine/stats.mjs docs/alpine/{live,fixed}
import { readFileSync, readdirSync } from 'node:fs'
const mean = a => a.reduce((x, y) => x + y, 0) / a.length
const pct = (a, p) => a[Math.ceil(a.length * p / 100) - 1]
const sort = a => a.sort((x, y) => x - y)
const round = x => Math.round(x * 100) / 100
for (const dir of process.argv.slice(2)) {
  const stations = readdirSync(dir).filter(name => /^\d+\.json$/.test(name))
    .map(name => parseInt(name, 10)).sort((a, b) => a - b)
  if (readdirSync(dir).includes('stress.json')) stations.push('stress')
  const results = stations.map(m => {
    const { frames, gpu = [] } = JSON.parse(readFileSync(dir + '/' + m + '.json'))
    const dt = sort(frames.slice(1).map(([time], i) => time - frames[i][0]))
    const col = i => sort(frames.map(f => f[i]))
    const times = label => sort(gpu.filter(([k]) => k === label).map(a => a[1]))
    const world = times('world'), shadow = times('shadow')
    return {
      m, n: dt.length, fps: round(1000 / mean(dt)),
      low: round(1000 / mean(dt.slice(-Math.ceil(dt.length / 100)))),
      ms: round(mean(dt)), p50: round(pct(dt, 50)), p95: round(pct(dt, 95)), p99: round(pct(dt, 99)),
      worst: round(dt.at(-1)), calls: pct(col(3), 50), tris: pct(col(4), 50),
      tick50: round(pct(col(1), 50)), tick95: round(pct(col(1), 95)),
      ...(world.length ? { gpuN: world.length, gpu50: round(pct(world, 50)), gpu95: round(pct(world, 95)),
        shadowN: shadow.length, shadow50: shadow.length ? round(pct(shadow, 50)) : undefined } : {}),
    }
  })
  console.log(dir)
  console.table(results)
}
