// Build the self-contained steps 5A / 5B review from local Electron runs.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { distribution } from '../../docs/alpine/soak.mjs'

const dir = process.argv[2] || 'reports/flagship-5ab'
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const previews = json('src/world/environment/previews.json')
const rows = [], sections = [], details = [], stalls = []
const summary = { runs: [], sweeps: [], clips: [], stalls }
const versions = new Map()
let renderer
const fixed = n => Number.isFinite(n) ? n.toFixed(1) : '–'
const image = file => 'data:image/jpeg;base64,' + readFileSync(join(dir, file + '.jpg')).toString('base64')
const get = (key, version) => {
  const r = json(join(dir, key + '.json'))
  if (!r.sourceHash || (versions.has(version) && versions.get(version) !== r.sourceHash)) {
    throw Error('Different source builds in ' + key)
  }
  versions.set(version, r.sourceHash)
  if (r.errors.length) throw Error('Renderer error in ' + key)
  return r
}
function hud(stage, id, m) {
  const build = stage === 'before' ? 'base' : 'candidate'
  const key = stage + '/' + [build,id,m,1,1].join('-')
  const r = get(key, stage === 'repeat' ? 'final' : stage)
  const { setup, samples, summary: s } = r
  if (r.mode !== 'hud' || r.automatic || !r.breakdown || r.seconds !== 30 || r.warm !== 10 || setup.live ||
    r.scale !== 1 || r.off || !(r.end.m > samples[0]?.m) || s.gap.n * s.gap.mean < 29000 ||
    setup.samples !== 4 || !samples.length || r.station !== m || r.id !== id ||
    [setup.start, r.end, ...samples.filter(x => x.resources).map(x => x.resources)]
      .some(x => x.width !== 1440 || x.height !== 847 || x.visibility !== 'visible')) throw Error('Invalid HUD sample ' + key)
  renderer ??= setup.gpu
  if (setup.gpu !== renderer) throw Error('Different GPU in ' + key)
  const long = samples.filter(x => x.gap > 100)
  for (const x of long) stalls.push({ key, m:x.m, ms:x.gap })
  const stats = { key, start:samples[0].m, end:r.end.m, loadMs:r.loadMs, calls95:s.calls.p95,
    fps:s.fps, p95:s.gap.p95, p99:s.gap.p99,
    gpu:s.gpu.p50, cpu:s.cpu.p95, shadowSize:setup.shadow, shadow:s.shadow.p50, color:s.color.p50,
    forest95:distribution(samples.map(x => x.costs.forest)).p95, peak:s.gap.max,
    gaps:long.length, issues:r.issues, within:s.fps >= 30 && s.gap.p95 <= 33.3 && s.gap.p99 <= 50 && !r.issues.length }
  summary.runs.push(stats)
  return stats
}
const captions = {
  180:'Look left for timber balconies and right for the paved drainage strip. The building footprints are unchanged.',
  8100:'Small patches of undergrowth break up the grass behind the pasture fence. The effect here is subtle.',
  16140:'Lower shrubs follow breaks in the tree cover. More haze separates the far ridges.',
  22140:'Layered rock shelves follow the slope on the left. The distant mountain outlines still use the original elevation grid.'
}
for (const id of ['stelvio','nurburgring']) {
  const name = id === 'stelvio' ? 'Stelvio' : 'Nürburgring'
  for (const {m, label} of previews[id]) {
    const current = [hud('final',id,m)]
    if ([16140,16860,17040,22140].includes(m)) {
      current.push(hud('repeat',id,m))
      const baseline = hud('before',id,m), a = m === 22140 ? null : hud('phase-a',id,m)
      const values = [baseline,a,...current]
      if (['start','end'].some(k => values.some(v => v && Math.abs(v[k]-baseline[k]) > 5))) {
        throw Error('HUD samples cover different approaches at ' + label)
      }
      details.push(`<tr><th>${label}</th>${values.map(r=>r ? `<td>${fixed(r.fps)} / ${fixed(r.p95)}</td>` : '<td>—</td>').join('')}
        <td>${fixed(baseline.forest95)} → ${fixed(current[0].forest95)} → ${fixed(current[1].forest95)}</td>
        <td>${fixed(baseline.gpu)} → ${fixed(current[0].gpu)} → ${fixed(current[1].gpu)}</td></tr>`)
    }
    const ok = current.every(r=>r.within)
    rows.push({ok, html:`<tr><th>${label}<small>${name} · ${(m/1000).toFixed(2)} km</small></th>
      <td>${current.length}</td><td>${fixed(Math.min(...current.map(r=>r.fps)))}</td>
      <td>${fixed(Math.max(...current.map(r=>r.p95)))}</td><td>${fixed(Math.max(...current.map(r=>r.p99)))}</td>
      <td>${current.reduce((n,r)=>n+r.gaps,0)}</td><td class="${ok?'ok':'review'}">${ok?'Within budget':'Review'}</td></tr>`})
    if (id !== 'stelvio') continue
    const base = 'before-candidate-stelvio-' + m + '-1-1', after = 'visual/candidate-stelvio-' + m + '-1-1'
    const b = get(base,'before'), c = get(after,'final')
    if ([b,c].some(r=>r.id !== id || r.actualM !== m || r.aa !== 4 || r.off || r.renderer !== b.renderer ||
      r.width !== 1440 || r.height !== 847 || r.seed !== 30125 || r.camera.length !== 7 ||
      r.camera.some((v,i)=>Math.abs(v-b.camera[i])>1e-6))) throw Error('Mismatched station ' + label)
    if (m !== 180) for (const speed of [3,8,20]) {
      const key = (speed === 20 ? 'motion' : 'motion-' + speed) + '/candidate-stelvio-' + m + '-1-1'
      if (!existsSync(join(dir,key+'.json'))) continue
      const r = get(key,'final')
      if (r.mode !== 'motion' || r.station !== m || r.speed !== speed || !existsSync(join(dir,key+'.webm'))) {
        throw Error('Mismatched clip ' + key)
      }
      summary.clips.push({ key, station:m, speed, ...r.motion })
    }
    sections.push(`<section><div class="over">Stelvio · ${(m/1000).toFixed(2)} km</div>
      <h2>${label}</h2><p>${captions[m]}</p>
      <div class="pair"><img src="${image(after)}" alt="Updated ${label}"><img class="before" src="${image(base)}" alt="Previous ${label}">
      <span>Step 5</span><span>5A + 5B</span><i></i>
      <input type="range" min="0" max="100" value="50" aria-label="Compare ${label}" oninput="this.parentNode.style.setProperty('--cut',this.value+'%')"></div></section>`)
  }
  const key = 'sweep/candidate-' + id + '-0-1-1'
  if (existsSync(join(dir,key+'.json'))) {
    const r = get(key,'final')
    const finish = r.samples.at(-2).m
    if (r.mode !== 'sweep' || r.id !== id || r.step !== 4 || Math.abs(finish-r.length) > 0.1 || r.end.m !== 0 ||
      r.samples.length !== Math.ceil(r.length/r.step) + 2) throw Error('Incomplete sweep ' + id)
    summary.sweeps.push({id, step:r.step, length:r.length, finish, restart:r.end.m, issues:r.issues})
  }
}
summary.renderer = renderer
summary.sources = Object.fromEntries(versions)
summary.lifecycle = get('lifecycle/candidate-stelvio-22140-1-1','final').checks
summary.within = rows.filter(r=>r.ok).length
const { shadowBefore, shadowAfter, minimum, before, after } = summary.lifecycle
const missing = summary.sweeps.reduce((n,r) => n + r.issues.length, 0)
const stable = summary.clips.filter(r => r.stable && !r.gaps.length).length
const pauses = summary.clips.reduce((n,r) => n + r.slowFrames.length, 0)
summary.controls = []
for (const clip of summary.clips.filter(r => r.slowFrames.length)) {
  const folder = clip.station === 8100 ? 'forest-control' : 'treeline-control-' + clip.speed
  const key = folder + '/candidate-stelvio-' + clip.station + '-1-1'
  if (!existsSync(join(dir,key+'.json'))) continue
  const r = get(key,'final')
  // The replay stops on the first frame at or beyond the clip end.
  if (r.mode !== 'bench' || !r.centered || r.speed !== clip.speed || r.seconds !== 12 || r.station !== clip.station ||
      r.samples[0].m !== clip.start || r.end.m < clip.end || r.samples.at(-2).m >= clip.end || r.off || r.issues.length) throw Error('Invalid replay ' + key)
  const gaps = r.samples.filter(x=>x.gap>100).map(({m,gap})=>({m,gap}))
  summary.controls.push({key, start:clip.start, end:r.end.m, speed:r.speed, gaps, timing:r.summary.gap})
}
const control = summary.controls.map(c =>
  `The unrecorded replay at ${c.speed} m/s from ${(c.start/1000).toFixed(3)} to ${(c.end/1000).toFixed(3)} km had ${c.gaps.length} such gaps and a longest frame of ${fixed(c.timing.max)} ms.`
).join(' ')
const coverage = summary.sweeps.length === 2
  ? `Both routes reached the finish and restarted at zero. The accelerated 4 m sweeps found ${missing} missing terrain tiles under the rider.`
  : 'The two route sweeps are incomplete.'
const motion = summary.clips.length
  ? `${stable} of ${summary.clips.length} recorded approaches had terrain under the rider and matching boulder transforms after seeking back. There were ${pauses} gaps above 100 ms while encoding video. ${control}`
  : ''
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Switchback · Flagship refinement</title><style>
*{box-sizing:border-box}body{max-width:1260px;background:#111919;color:#ecf0e9;padding:48px 4vw;margin:auto;font:16px/1.5 system-ui}
h1,h2{letter-spacing:-.045em;line-height:1.04;margin:12px 0}h1{font-size:clamp(38px,6vw,74px)}h2{font-size:clamp(26px,4vw,42px)}
p{max-width:82ch;color:#c0cfcb;margin:14px 0 24px}small{display:block;color:#a6bbb5;font-weight:450}.over,.ok{color:#7fe2b9}.over{letter-spacing:.1em;font-size:13px;font-weight:bold;text-transform:uppercase}
.review{color:#ffb57d}.scroll{overflow:auto}table{width:100%;border-collapse:collapse;white-space:nowrap;font-variant-numeric:tabular-nums;font-size:14px}
th,td{text-align:right;border-bottom:1px solid #354442;padding:10px 8px}th:first-child{text-align:left}thead{color:#aac0bb}
section{margin:54px 0}img{display:block;width:100%}.pair{position:relative;--cut:50%;border-radius:8px;overflow:hidden}
.before{position:absolute;inset:0;clip-path:inset(0 calc(100% - var(--cut)) 0 0)}
i{position:absolute;top:0;bottom:0;left:var(--cut);width:2px;background:white}i:after{content:'↔';position:absolute;top:60%;transform:translate(-50%,-50%);background:white;color:#14201f;border-radius:50%;padding:7px 10px}
span{position:absolute;top:12px;left:12px;background:#111d1dce;padding:4px 11px;border-radius:4px}span+span{left:auto;right:12px}
input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:ew-resize;margin:0}.pair:focus-within{outline:2px solid #7fe2b9}
</style><main><div class="over">Switchback · Steps 5A and 5B · ${renderer?.includes('Iris(TM) Plus Graphics 645') ? 'Intel Iris Plus 645' : 'Electron'}</div>
<h1>Flagship ride review</h1><p><strong>${summary.within} of ${rows.length} previews</strong> met the frame targets in every sampled run on the combined build. Full-route acceptance remains open. Drag each image to compare the previous ride with the new one.</p>
<h2>Three stress tests and the high pass</h2><p>Each pair shows average fps / p95 frame time in milliseconds. The arrows show forest update and GPU times in the same order as Before → 5A + 5B → Repeat. Each run uses the app with its HUD and scripted sensors. For the high pass, the baseline and repeat were measured back to back after the first combined run.</p>
<div class="scroll"><table><thead><tr><th>Location</th><th>Before</th><th>5A only</th><th>5A + 5B</th><th>Repeat</th><th>Forest p95 ms</th><th>GPU median ms</th></tr></thead><tbody>${details.join('')}</tbody></table></div>
<p>5A spends less time rebuilding forest batches and simplifies trees beyond 310 m. The smaller shadow map keeps the same detail around the rider, with shorter shadow coverage in the distance. 5B adds local detail only on Stelvio. The entrance designs and rock placements are illustrative.</p>
${sections.join('')}
<h2>Live ride timing</h2><p>1440 × 847 · 4× MSAA · fixed daylight. Each run warmed for 10 seconds before measuring 30 seconds. The table shows the lowest average fps, highest p95 and p99 and total gaps above 100 ms. Targets are 30 fps, 33.3 ms at p95 and 50 ms at p99.</p>
<div class="scroll"><table><thead><tr><th>Preview</th><th>Runs</th><th>fps</th><th>p95 ms</th><th>p99 ms</th><th>Long gaps</th><th>Result</th></tr></thead>
<tbody>${rows.map(r=>r.html).join('')}</tbody></table></div>
<p>The forest shortcut starts at 8,000 m. Screenshot comparisons use exact route distances, matched cameras, seed and dimensions. Scripted rides advance during warm-up. These short tests cannot establish sustained frame rates. Use the high-pass baseline and repeat to assess the cost of the new rocks. The table retains the first combined run to show run-to-run variation.</p>
<h2>Coverage and route changes</h2>
<p>${coverage} ${motion} These checks cannot judge visual continuity for the entire ride.</p>
<p>Minimum drone clearance was ${minimum.toFixed(2)} m over the 240 m high-pass sample. Switching to an unconfigured segment restored the shadow map from ${shadowBefore}² to ${shadowAfter}² and the live resolution from ${before}× to ${after}×. The fixed export stayed at 1440 × 847.</p>
<small>Source digests · Step 5 ${versions.get('before').slice(0,12)} · 5A ${versions.get('phase-a').slice(0,12)} · 5A + 5B ${versions.get('final').slice(0,12)}</small></main></html>`
writeFileSync(join(dir,'summary.json'),JSON.stringify(summary,null,2))
writeFileSync(join(dir,'index.html'),html)
console.log(summary.within, 'within budget;', stalls.length, 'long frame gaps across the HUD runs')
