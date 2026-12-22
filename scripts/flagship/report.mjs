import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { distribution } from '../../docs/alpine/soak.mjs'

const root = process.argv[2] || 'reports/flagship'
const json = path => JSON.parse(readFileSync(path))
const previews = json('src/world/environment/previews.json')
function records(dir) {
  const path = join(root, dir)
  return existsSync(path) ? readdirSync(path).filter(x => x.endsWith('.json')).map(file => {
    const row = json(join(path, file))
    row.path = dir + '/' + file
    return row
  }) : []
}
const runs = records('pairs')
const scales = records('scales')
const hud = records('hud').sort((a,b) => a.id.localeCompare(b.id) || a.station - b.station)
const rechecks = records('hud-check').sort((a,b) => a.station - b.station || a.name.localeCompare(b.name))
const sweeps = records('sweep')
const diagnostics = ['control','road','grass','treeShadows','reduced'].flatMap(test =>
  records('diagnose-' + test).map(r => ({
    test, path: r.path, fps:r.summary.fps, gap:r.summary.gap, gpu:r.summary.gpu, tick:r.summary.cpu,
    phases:Object.fromEntries(['terrain', 'forest', 'ground', 'render'].map(key =>
      [key, distribution(r.samples.map(row => row.costs[key]))])),
  })))
const clips = [3, 8, 20].flatMap(speed => records('motion-' + speed))
const num = n => Number.isFinite(n) ? n.toFixed(1) : '–'
const count = n => Math.round(n).toLocaleString('en-US')
const median = values => distribution(values).p50
const image = record => 'data:image/jpeg;base64,' + readFileSync(join(root, record.path.replace('.json','.jpg'))).toString('base64')
const valid = r => !r.errors.length && !r.issues.length && r.samples.length > 1 && !r.setup.live
const achieved = r => valid(r) && r.summary.gap.p95 <= 33.3 && r.summary.gap.p99 <= 50 &&
  r.summary.fps >= 30 && r.setup.start.width >= 1440 && r.setup.start.height >= 847
const stations = []
const defects = []
const hashes = new Set(runs.filter(r => r.name === 'candidate').map(r => r.sourceHash))
if (hashes.size > 1) throw Error('Mixed builds in pairs')
for (const r of [...runs, ...hud, ...rechecks, ...scales, ...sweeps]) {
  if (!valid(r)) defects.push({ path:r.path, errors:r.errors, gaps:r.issues })
  if (!r.sweep) for (const sample of r.samples) {
    if (sample.gap > 100) defects.push({ path:r.path, m:sample.m, stallMs:sample.gap })
  }
}
function aggregate(rows) {
  return {
    executions:rows.length, fps:median(rows.map(r => r.summary.fps)),
    worst95:Math.max(...rows.map(r => r.summary.gap.p95)), worst99:Math.max(...rows.map(r => r.summary.gap.p99)),
    gpu:median(rows.map(r => r.summary.gpu.p50)), tick:median(rows.map(r => r.summary.cpu.p95)),
    load:median(rows.map(r => r.loadMs)), calls:Math.max(...rows.map(r => r.summary.calls.max)),
    color:median(rows.map(r => r.summary.color.p50)), shadow:median(rows.map(r => r.summary.shadow.p50)),
    stalls:rows.reduce((n,r) => n + r.samples.filter(s => s.gap > 100).length,0),
    pass:rows.length === 3 && rows.every(achieved),
  }
}
const views = []
const short = id => id === 'stelvio' ? 'Stelvio' : 'Nürburgring'
for (const id of ['stelvio','nurburgring']) for (const { m, label } of previews[id]) {
  const here = runs.filter(r => r.id === id && r.station === m)
  if (here.length !== 6) continue
  const get = name => here.filter(r => r.name === name)
  const before = get('base'), after = get('candidate')
  const reference = before[0]
  if (!here.every(r => r.actualM === m && r.seed === reference.seed && r.width === 1440 && r.height === 847 &&
    r.camera.every((x,i) => Math.abs(x - reference.camera[i]) < 1e-6) &&
    r.warm === 10 && r.seconds === 30 && r.speed === 8 && r.setup.start.m === m &&
    Math.abs(r.end.m - (m + 240)) < 1)) throw Error('Unmatched view at ' + id + ' ' + m)
  const a = aggregate(before), b = aggregate(after)
  const review = []
  if (a.gpu != null && b.gpu - a.gpu > 1) review.push('GPU time')
  if (b.tick - a.tick > 1) review.push('CPU tick')
  if (b.load > 1.1 * a.load) review.push('load time')
  if (b.stalls) review.push('long gaps')
  stations.push({ id, m, label, base:a, candidate:b, review })
  const values = (title, row) => `<tr><th>${title}</th><td>${num(row.fps)}</td><td>${num(row.worst95)}</td><td>${num(row.worst99)}</td><td>${num(row.gpu)}</td><td>${num(row.tick)}</td><td>${num(row.load/1000)}</td><td>${count(row.calls)}</td><td>${count(row.color)}</td><td>${count(row.shadow)}</td></tr>`
  views.push(`<section id="${id}-${m}"><div class="over">${short(id)} · ${(m/1000).toFixed(2)} km</div>
    <h2>${label}</h2>
    <div class="compare"><img alt="Updated ride" src="${image(after[0])}"><img class="before" alt="Original ride" src="${image(reference)}">
    <span>Original</span><span>Updated</span><i></i>
    <input type="range" min="0" max="100" value="50" aria-label="Show original or updated ${label}" oninput="this.parentNode.style.setProperty('--split',this.value+'%')"></div>
    <div class="scroll"><table><thead><tr><th>At 1×</th><th>fps</th><th>p95 ms</th><th>p99 ms</th><th>GPU ms</th><th>CPU p95</th><th>Load s</th><th>Peak calls</th><th>Colour △</th><th>Shadow △</th></tr></thead>
    <tbody>${values('Original',a)}${values('Updated',b)}</tbody></table></div>
    <p class="${b.pass ? 'yes' : 'no'}">${b.pass ? 'All three render samples within budget' : 'Frame budget missed'}${review.length ? ' · Review ' + review.join(', ') : ''}</p>
    </section>`)
}
const compact = rows => rows.map(r => ({ path:r.path, sourceHash:r.sourceHash, id:r.id, build:r.name, station:r.station,
  preview:r.actualM, from:r.samples[0].m, to:r.end.m, width:r.setup.start.width, height:r.setup.start.height, fps:r.summary.fps,
  p95:r.summary.gap.p95, p99:r.summary.gap.p99, pass:achieved(r) }))
const traversals = sweeps.map(r => ({ id:r.id, build:r.name, sourceHash:r.sourceHash, length:r.length, step:r.step,
  maxM:Math.max(...r.samples.map(x=>x.m)), restart:r.end.m, gaps:r.issues, errors:r.errors,
  peakCalls:r.summary.calls.max, peakAt:r.samples.find(x => x.calls === r.summary.calls.max).m }))
const evidence = { candidate:[...hashes][0], stations, sweeps:traversals, hud:compact(hud), rechecks:compact(rechecks),
  scales:compact(scales), diagnostics, lifecycle:records('lifecycle').map(r => r.checks), clips:clips.map(r=>({path:r.path, ...r.motion})), defects }
writeFileSync(join(root,'summary.json'), JSON.stringify(evidence,null,2))
const extra = (name,rows) => !rows.length ? '' : `<h2>${name}</h2>
  <div class="scroll"><table><thead><tr><th>Route</th><th>Build</th><th>Requested m</th><th>Measured m</th><th>Buffer</th><th>fps</th><th>p95 ms</th><th>p99 ms</th></tr></thead><tbody>
  ${rows.map(r => `<tr><th>${short(r.id)}</th><td>${r.build === 'candidate' ? 'Updated' : 'Original'}</td><td>${r.station}</td><td>${num(r.from)} – ${num(r.to)}</td><td>${r.width} × ${r.height}</td><td>${num(r.fps)}</td><td class="${r.p95 > 33.3 ? 'no' : ''}">${num(r.p95)}</td><td class="${r.p99 > 50 ? 'no' : ''}">${num(r.p99)}</td></tr>`).join('')}</tbody></table></div>`
const names = { control:'Unchanged', road:'Original road', grass:'Ground detail off', treeShadows:'Forest shadows off', reduced:'0.8× scale' }
const findings = !diagnostics.length ? '' : `<h2>Hohe Acht diagnostics</h2>
  <p>Additional isolated runs at 17.04 km with a single setting changed per run. Phase timings show the 95th percentile of CPU wall time inside each method. Render time includes waits on the graphics driver. One run per setting cannot establish the cause of an intermittent stall.</p>
  <div class="scroll"><table><thead><tr><th>Setting</th><th>fps</th><th>p95 ms</th><th>p99 ms</th><th>GPU ms</th><th>Forest</th><th>Ground</th><th>Terrain</th><th>Render</th></tr></thead>
  <tbody>${diagnostics.map(d => `<tr><th>${names[d.test]}</th><td>${num(d.fps)}</td><td>${num(d.gap.p95)}</td><td>${num(d.gap.p99)}</td><td>${num(d.gpu.p50)}</td><td>${num(d.phases.forest.p95)}</td><td>${num(d.phases.ground.p95)}</td><td>${num(d.phases.terrain.p95)}</td><td>${num(d.phases.render.p95)}</td></tr>`).join('')}</tbody></table></div>`
const motion = !clips.length ? '' : `<h2>Stelvio motion checks</h2>
  <p>These 12-second clips show approaches from the rider camera. Open the report in its original folder to play them. A separate backwards seek checks whether the same rocks return in the same positions.</p>
  ${clips.map(r=>`<details><summary>${r.station / 1000} km · ${r.speed} m/s · ${r.motion.stable && !r.motion.gaps.length ? 'Stable rock positions' : 'Review placement'}</summary>
    <video controls preload="none" style="width:100%" src="${r.path.replace('.json','.webm')}"></video></details>`).join('')}`
const passed = stations.filter(s => s.candidate.pass).length
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Switchback · Flagship route comparison</title><style>
*{box-sizing:border-box}body{background:#121819;color:#f4f4ea;font:16px/1.55 system-ui;margin:0 auto;padding:48px 4vw 100px;max-width:1340px}
h1,h2{letter-spacing:-.04em;line-height:1.08;margin:.22em 0 .58em}h1{font-size:clamp(38px,6vw,76px)}h2{font-size:clamp(28px,4vw,48px)}
p{max-width:78ch;color:#b9c9c6}.yes,.over,a{color:#8ad9ba}.no{color:#ffc282}.over{font-weight:650;font-size:13px;text-transform:uppercase;letter-spacing:.11em}
nav{display:flex;flex-wrap:wrap;gap:8px}a{padding:7px 12px;border:1px solid #435858;border-radius:20px;text-decoration:none}a:hover{background:#294340}
section{padding:46px 0 24px;border-bottom:1px solid #3b4848}.compare{position:relative;--split:50%;border-radius:8px;overflow:hidden}
img{display:block;width:100%}.before{position:absolute;inset:0;clip-path:inset(0 calc(100% - var(--split)) 0 0)}
i{position:absolute;top:0;bottom:0;left:var(--split);width:2px;background:#fff}i::after{content:'↔';position:absolute;top:50%;transform:translate(-50%,-50%);background:#fff;color:#15201f;border-radius:50%;padding:7px 10px}
span{position:absolute;top:12px;left:12px;padding:4px 11px;background:#121819cc;border-radius:5px;font-size:13px}span+span{left:auto;right:12px}
input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:ew-resize;margin:0}.compare:focus-within{outline:2px solid #8ad9ba}
.scroll{overflow:auto}table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums;white-space:nowrap;margin:16px 0}
th,td{text-align:right;border-bottom:1px solid #354142;padding:9px}th:first-child{text-align:left}thead{color:#a6bcb5}footer{margin-top:42px}footer h2{margin-top:42px}summary{cursor:pointer;padding:12px 0;color:#8ad9ba}
</style><main><div class="over">Switchback · Steps 01–05 · Intel Iris Plus 645</div><h1>Two rides, nine views</h1>
<p>Drag across each screenshot to compare the original build and the updated ride at the same camera position. All images come from Electron at 1440 × 847 in fixed daylight.</p>
<p><strong>${passed} of ${stations.length} measured stations</strong> met the frame targets on every isolated run. ${hud.length ? '<strong>' + evidence.hud.filter(r=>r.pass).length + ' of ' + hud.length + ' HUD previews</strong> met the same frame targets with automatic resolution.' : ''} The two-route release gate remains closed.</p>
<nav>${stations.map(s=>`<a href="#${s.id}-${s.m}">${s.label}</a>`).join('')}</nav>
<p>Three alternating pairs per station. Each run warmed for 10 seconds, then covered 240 m at 8 m/s. Frame p95 and p99 show the worst of three runs. Other timing and triangle figures show medians. Draw calls show the maximum. The targets are 33.3 ms at p95 and 50 ms at p99.</p>
${views.join('')}
<footer>${findings}${extra('Higher resolutions', evidence.scales)}${extra('Scripted rides with HUD',evidence.hud)}
${extra('Fixed 1× HUD rechecks',evidence.rechecks)}
<p>HUD distances follow the scripted sensors. The forest preview starts at 8,000 m. Fixed comparisons use 8,100 m. Accelerated route sweeps check tile availability beneath the rider and restart behavior. They cannot establish real-time performance or rule out visible defects.</p>
${motion}
<p>Baseline 63b6300 · Candidate source ${evidence.candidate?.slice(0,12)} · 4× MSAA · 4096² shadow map</p></footer></main></html>`
writeFileSync(join(root,'index.html'), html)
console.log(stations.length, 'complete stations,', passed, 'within render budget,', defects.length, 'logged issues')
