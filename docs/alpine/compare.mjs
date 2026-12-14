// node docs/alpine/compare.mjs <before-dir> <after-dir> <output.html> --route <id>
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { relative, dirname } from 'node:path'
import { positional, routeName, routeId, plan } from './tool-options.mjs'
const [before, after, out] = positional
if (!before || !after || !out) throw Error('Supply before, after and output HTML paths')
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const base = relative(dirname(out), before), final = relative(dirname(out), after)
const setups = await Promise.all([before, after].map(async d => JSON.parse(await readFile(d + '/setup.json'))))
const keys = ['size','dpr','samples','shadowSize','liveLighting','gpu']
const incomplete = keys.some(k => setups[0][k] === undefined || setups[1][k] === undefined)
const mismatch = keys.filter(k => JSON.stringify(setups[0][k]) !== JSON.stringify(setups[1][k]))
const rows=[]
for(const station of plan) for(const [label,dir] of [['Before',before],['After',after]]) {
  try {
    const {frames}=JSON.parse(await readFile(`${dir}/${Math.max(0,station.m-100)}.json`))
    const dt=frames.slice(1).map((f,i)=>f[0]-frames[i][0]).sort((a,b)=>a-b)
    const mean=a=>a.reduce((x,y)=>x+y,0)/a.length
    rows.push(`<tr><td>${esc(station.label)}</td><td>${label}</td><td>${(1000/mean(dt)).toFixed(1)}</td><td>${(1000/mean(dt.slice(-Math.ceil(dt.length*.01)))).toFixed(1)}</td><td>${dt[Math.ceil(dt.length*.95)-1].toFixed(1)}</td></tr>`)
  }catch{ /* Fixed-camera-only runs may have no timing. */ }
}
const buttons=plan.map(s=>`<button data-m="${s.m}">${esc(s.label)} · ${(s.m/1000).toFixed(2)} km</button>`).join('')
await mkdir(dirname(out),{recursive:true})
await writeFile(out,`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(routeName)} comparison</title><style>
body{font:16px/1.5 system-ui;background:#eef0e9;color:#20332d;margin:0 auto;padding:32px;max-width:1200px}h1{font-size:clamp(25px,4vw,48px)}nav{display:flex;gap:12px;flex-wrap:wrap}a{color:#375d44}button{padding:10px;border:1px solid #9faea1;background:transparent;cursor:pointer}button[aria-pressed=true]{background:#244534;color:white}#scene{position:relative;aspect-ratio:2880/1694;margin-top:24px;overflow:hidden}img{width:100%;display:block}#old{position:absolute;inset:0;clip-path:inset(0 calc(100% - var(--cut)) 0 0)}#divider{position:absolute;left:var(--cut);top:0;bottom:0;background:white;width:2px}.tag{position:absolute;top:15px;background:#20332ddb;padding:4px 12px;color:white}#b{left:15px}#a{right:15px}input{width:100%;margin:16px 0}table{border-collapse:collapse;width:100%;margin:24px 0}td,th{text-align:left;padding:9px;border-bottom:1px solid #b5c3b9}small{color:#54685c}footer{margin-top:30px}
</style><a href="../index.html">Pilot review</a><h1>${esc(routeName)}</h1><p>Matched route stations, camera settings and fixed morning sun direction. Drag the slider or use the arrow keys.</p><nav>${buttons}</nav><div id="scene" style="--cut:50%"><img id="new" alt="Updated world"><img id="old" alt="Previous world"><span class="tag" id="b">Before</span><span class="tag" id="a">After</span><div id="divider"></div></div><input type="range" min="0" max="100" value="50" step="0.1" aria-label="Before image coverage"><p><a id="left">Open before image</a> · <a id="right">Open after image</a></p><p>${incomplete?'Rendering metadata is incomplete. Use the timing harness to record a matched setup.':mismatch.length?'Rendering settings differ in '+esc(mismatch.join(', '))+'. Treat timing as unmatched.':'Rendering configuration matches across the recorded setup fields.'}</p><small>${esc(setups[1].gpu ?? '')} · ${esc(JSON.stringify(setups[1].size))} pixels</small><table><thead><tr><th>Scene</th><th>Build</th><th>FPS</th><th>1% low</th><th>p95 ms</th></tr></thead><tbody>${rows.join('')}</tbody></table><footer>Short sampled rides provide indicative timing. See the report for sustained tests and remaining limitations.</footer><script>
const scene=document.querySelector('#scene'),slider=document.querySelector('input');slider.oninput=()=>scene.style.setProperty('--cut',slider.value+'%');
for(const button of document.querySelectorAll('button'))button.onclick=()=>{for(const b of document.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b===button));const m=button.dataset.m;document.querySelector('#old').src=document.querySelector('#left').href=${JSON.stringify(base)}+'/'+m+'-view.jpg';document.querySelector('#new').src=document.querySelector('#right').href=${JSON.stringify(final)}+'/'+m+'-view.jpg'};
document.querySelector('button').click();
function drag(e){const r=scene.getBoundingClientRect();slider.value=(e.clientX-r.left)/r.width*100;slider.oninput()}
scene.onpointerdown=e=>{scene.setPointerCapture(e.pointerId);drag(e)};scene.onpointermove=e=>{if(scene.hasPointerCapture(e.pointerId))drag(e)};
</script></html>`)
console.log(routeId,out)
