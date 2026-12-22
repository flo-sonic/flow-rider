// Read complete local captures. Never use the film's elapsed time as a benchmark.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { timing } from './endurance.mjs'
import { distribution } from '../../docs/alpine/soak.mjs'
import { strict as assert } from 'node:assert'

const root=process.argv[2] || 'reports/stelvio-review'
const json=file=>JSON.parse(readFileSync(join(root,file),'utf8'))
const hud=json('endurance/run.json')
const film=json(`visual/candidate-${hud.id}-0-1-1.json`)
const copy={
  stelvio:{name:'Stelvio',title:'From Prato to the pass',ride:'climb',weather:'rain, wind and snow from 19 km',repeat:'Prato'},
  nurburgring:{name:'Nürburgring',title:'Grand Prix circuit and Nordschleife',ride:'lap',weather:'rain, wind and fog from 13 km',repeat:'the Grand Prix circuit'},
}[hud.id]
// The original traverse record also contains unused bench defaults at
// the top level. Only video.step and the fixed 100 ms tick drive traversal.
const {length}=film
const video={dtMs:100,speed:20,...film.video}
assert(copy && hud.id===film.id && film.mode==='traverse' && hud.mode==='endurance')
assert(!film.errors.length && !hud.errors.length && !hud.limit && hud.scale===1 && !hud.automatic)
assert(film.sourceHash && film.sourceHash===hud.sourceHash && hud.initial.length===length)
assert(video.count===Math.ceil(length/video.step)+1 && video.step===2 && video.markers.at(-1)===length)
assert(existsSync(join(root,'visual/climb.webm')))
for(const m of video.markers) assert(existsSync(join(root,'visual/frames',Math.round(m)+'.jpg')))
const issues=[], snapshots=[hud.initial]
const frames=hud.blocks.flatMap(({file},i)=>{
  const b=json('endurance/'+file)
  assert(b.block===i && b.rows.length)
  snapshots.push(b.resources)
  issues.push(...b.issues)
  return b.rows
})
const end=frames.at(-1)[0], warm=hud.warm*1000
assert(end>=1800000+warm && frames.at(-1)[9]===(hud.laps ?? 1) && frames.at(-1)[1]>=810)
assert(frames[0][1]<5 && hud.initial.m===0)
const stalls=[]
let last=0
for(const [i,r] of frames.entries()){
  assert(Math.abs(r[0]-last-r[2])<0.001 && r[2]>0)
  last=r[0]
  if(r[2]<=100) continue
  const p=frames[i-1]
  stalls.push({ms:r[0],m:r[1],lap:r[9],gap:r[2],previousCpu:p?.[3],terrain:p?.[4],forest:p?.[5],ground:p?.[6],draw:p?.[7],
    nearShot:frames.slice(Math.max(0,i-60),i+60).some(x=>Math.abs(x[0]-r[0])<600 && x[10]!==r[10]),
    nearBatch:r[0]%30000 < 300,warmup:r[0]<warm})
}
function summarize(rows) {
  const a=rows[0], b=rows.at(-1)
  const p95=k=>distribution(rows.map(r=>r[k])).p95
  return {start:a[0],end:b[0],from:a[1],to:b[1],lap:a[9],endLap:b[9],frames:rows.length,...timing(rows),
    cpu:p95(3),forest:p95(5),terrain:p95(4),draw:p95(7)}
}
const warmed=frames.filter(r=>r[0]>=warm)
const windows=[]
for(let start=warm;start+30000<=end;start+=30000){
  windows.push(summarize(warmed.filter(r=>r[0]>=start && r[0]<start+30000)))
}
// Cover the last few seconds in a separate overlapping window.
const tail=summarize(warmed.filter(r=>r[0]>end-30000))
const repeat=Array.from({length:(hud.laps ?? 1)+1},(_,lap)=>summarize(warmed.filter(r=>r[9]===lap && r[1]>=150 && r[1]<800)))
const invalid=snapshots.filter(s=>s.aa!==4 || s.width!==1440 || s.height!==847 || s.shadow!==2560 ||
  !s.drops || s.precipitation!==(s.m>=hud.conditions.snowFromM?'snow':'rain'))
const pass=windows.every(w=>w.pass) && tail.pass && !issues.length && !invalid.length
// Revisit the same metres with a 10 s run-up, leaving the full run intact.
const comparisons=[]
for(const startM of [3645,7290,18630,20250]){
  const dir='replay-'+startM+'/'
  if(!existsSync(join(root,dir,'run.json'))) continue
  const run=json(dir+'run.json')
  assert(run.sourceHash===hud.sourceHash && run.startM===startM && run.speed===hud.speed && run.scale===1)
  assert(!run.errors.length && run.blocks.every(b=>!b.issues) && run.initial.aa===4)
  const rows=run.blocks.flatMap(b=>json(dir+b.file).rows)
  const max=rows.at(-1)[1]
  for(const window of windows.filter(w=>w.endLap===0 && w.from>=startM+130 && w.to<=max && (!w.pass || startM===18630))) {
    const matched=rows.filter(r=>r[1]>=window.from && r[1]<=window.to)
    assert(matched.length && Math.abs(matched[0][1]-window.from)<4 && Math.abs(matched.at(-1)[1]-window.to)<4)
    comparisons.push({dir,original:window,replay:summarize(matched),gaps:matched.filter(r=>r[2]>100).map(r=>({m:r[1],gap:r[2]}))})
  }
}
const restartFile='replay-24400/'
let restart
if(existsSync(join(root,restartFile,'run.json'))){
  const run=json(restartFile+'run.json')
  assert(run.sourceHash===hud.sourceHash && run.accumulateCosts && !run.errors.length && run.blocks.every(b=>!b.issues))
  const rows=run.blocks.flatMap(b=>json(restartFile+b.file).rows)
  const crossing=rows.findIndex(r=>r[9]===1)
  assert(crossing>0 && crossing+1<rows.length)
  restart={cpu:rows[crossing][3],terrain:rows[crossing][4],draw:rows[crossing][7],gap:rows[crossing+1][2]}
}
const powerFile=join(root,'endurance/power-samples.txt')
const limits=existsSync(powerFile)?Array.from(readFileSync(powerFile,'utf8').matchAll(/CPU_Speed_Limit\s*=\s*(\d+)/g),a=>Number(a[1])):[]
const summary={restart,comparisons,limits,sourceHash:hud.sourceHash,started:new Date(hud.started),gpu:hud.initial.gpu, length,video,
  seconds:end/1000, speed:hud.speed, warmSeconds:hud.warm,conditions:hud.conditions,
  power:[hud.startPower,hud.endPower],invalid,issues,stalls,all:summarize(warmed),repeat,
  windows,tail,within:windows.filter(w=>w.pass).length,pass,snapshots}
writeFileSync(join(root,'summary.json'),JSON.stringify(summary,null,2))
console.log('Warmed windows',summary.within,windows.length,'tail',tail.pass,'stalls',stalls.length,'issues',issues.length,
  'frames',frames.length,'time',summary.seconds)
const review=json('observations.json')
assert(review.sourceHash===hud.sourceHash, 'Review notes do not match renderer')
const views=review.views.map(([m,name,text])=>{
  assert(video.markers.some(n=>Math.round(n)===m))
  const image='data:image/jpeg;base64,'+readFileSync(join(root,'visual/frames',m+'.jpg')).toString('base64')
  return {m,name,text,image}
})
const template=readFileSync(new URL('./review.html',import.meta.url),'utf8')
const model={summary,views,copy,verdict:review.verdict,notes:review.notes}
writeFileSync(join(root,'index.html'),template.replace('/*VERIFIED_DATA*/',()=>JSON.stringify(model).replaceAll('<','\\u003c')))
