// node scripts/flagship/run.mjs OUT [shots|bench|sweep|hud|pairs|motion|lifecycle|traverse|endurance]
import { createHash } from 'node:crypto'
import { build } from 'vite'
import { _electron } from '@playwright/test'
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { distribution } from '../../docs/alpine/soak.mjs'
import { playback } from './motion.mjs'
import { endurance, enduranceFixture } from './endurance.mjs'
import { encode, traverse } from './traverse.mjs'
import { probe } from './probe.mjs'

const [out, mode = 'shots'] = process.argv.slice(2)
if (!out || !['shots','bench','sweep','hud','pairs','motion','lifecycle','traverse','endurance'].includes(mode)) throw Error('Use OUT [shots|bench|sweep|hud|pairs|motion|lifecycle|traverse|endurance]')
const env = process.env
const plans = JSON.parse(await readFile('src/world/environment/previews.json'))
const longRide = mode === 'endurance'
if (mode === 'traverse' && !env.ROUTE) throw Error('Set ROUTE for traverse')
if (longRide && !env.ROUTE) throw Error('Set ROUTE for endurance')
const routes = env.ROUTE ? [env.ROUTE] : ['stelvio','nurburgring']
// Allow road-transfer reviews without changing the joint qualification queue.
const allowed = ['stelvio','nurburgring']
if (['shots','motion','bench'].includes(mode)) allowed.push('mosel','flanders','paris-roubaix','oosterschelde')
// Steps 13 and 14 review the remaining presets as still images only.
if (mode === 'shots' && env.VIEWS) allowed.push(...Object.keys(plans).filter(id => !allowed.includes(id)))
if (routes.some(id => !allowed.includes(id))) throw Error('Unsupported route for ' + mode)
const config = { mode, seconds: Number(env.SECONDS_TEST || 30), warm: Number(env.WARM || 10),
  speed: Number(env.SPEED || 8), step: Number(env.STEP || 4), sweep: mode === 'sweep' }
const reviewViews = env.VIEWS?.split(',').map(Number)
if (reviewViews && (mode !== 'shots' || routes.length !== 1 ||
    reviewViews.some(m => !Number.isFinite(m) || m < 0))) throw Error('VIEWS requires a single route in shots mode')
if (env.WEATHER && !reviewViews) throw Error('WEATHER requires VIEWS')
const finishFrom = env.FINISH_FROM_M === undefined ? undefined : Number(env.FINISH_FROM_M)
if (finishFrom !== undefined && (mode !== 'motion' || env.FIXED_MOTION !== '1' || routes.length !== 1 ||
    !Number.isFinite(finishFrom) || finishFrom < 0)) throw Error('FINISH_FROM_M requires single-route fixed motion')
const full = longRide || config.sweep || mode === 'traverse' || !!reviewViews
if (env.OFF && !['road', 'grass', 'treeShadows'].includes(env.OFF)) throw Error('Unsupported layer')
if (env.OFF && mode !== 'bench') throw Error('Only bench supports individual layer checks')
config.off = env.OFF
config.breakdown = env.BREAKDOWN === '1'
// Replay the same route interval as a motion clip without MediaRecorder.
if (mode === 'bench' && env.CENTERED === '1') config.centered = true
const scales = (env.SCALES || '1').split(',').map(Number)
if (![...scales, config.seconds, config.warm, config.speed, config.step].every(n => Number.isFinite(n) && n > 0)) throw Error('Invalid settings')
const baseline = env.BASELINE || '63b6300'
const root = await mkdtemp(join(tmpdir(), 'switchback-flagships-'))
const snapshots = {}
const revision = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
await mkdir(out, { recursive: true })
async function bundle(name) {
  const dir = join(root, name)
  await mkdir(dir)
  await symlink(resolve('node_modules'), join(dir,'node_modules'))
  if (name === 'base' && !env.BASELINE_DIR) {
    const archive = join(dir,'baseline.tar')
    execFileSync('git',['archive','-o',archive,baseline,'src','index.html','electron','package.json'])
    execFileSync('tar',['-xf',archive,'-C',dir])
  } else {
    for (const file of ['src','index.html','electron','package.json']) await cp(join(name === 'base' ? env.BASELINE_DIR : '.', file),join(dir,file),{recursive:true})
  }
  const digest = createHash('sha256')
  const sources = execFileSync('find',['src','index.html','electron','package.json','-type','f'],{cwd:dir,encoding:'utf8'}).trim().split('\n')
  for (const path of sources.sort()) digest.update(path).update(await readFile(join(dir,path)))
  snapshots[name] = digest.digest('hex')
  const hud = longRide || mode === 'hud'
  if (!hud) {
    await cp('scripts/flagship/scene.js',join(dir,'scene.js'))
    await writeFile(join(dir,'index.html'), '<canvas style="width:100%;height:100%"></canvas><script type=module src="./scene.js"></script>')
    await writeFile(join(dir,'main.cjs'), `
      const {app,BrowserWindow}=require('electron')
      app.setPath('userData',process.env.SPINROAD_USER_DATA)
      app.whenReady().then(()=>{const w=new BrowserWindow({width:1440,height:875,show:false,webPreferences:{backgroundThrottling:false}});w.loadFile('dist/index.html')})
    `)
  }
  await build({root: dir, base: './', configFile: false, logLevel:'error', plugins: hud ? [
    (await import('@vitejs/plugin-react')).default(),
    {name:'observe', enforce:'pre',transform(s,id) {
      if (longRide && id.endsWith('/ride/RideEngine.ts')) return enduranceFixture(s,id)
      if (longRide && id.endsWith('/ui/RideScreen.tsx')) s = enduranceFixture(s,id)
      if (id.endsWith('/world/WorldScene.ts')) {
        // The baseline predates the fixed scale option. Override its world only.
        if (name === 'base' && !env.BASELINE_DIR) s = s.replace('options.size ? 1 : Math.min(window.devicePixelRatio, 2)',
          'options.size ? 1 : (window.auditScale ?? Math.min(window.devicePixelRatio, 2))')
        return s.replace('this.renderer.autoClear = false','$&; window.auditWorld = this')
      }
      if (id.endsWith('/ui/RideScreen.tsx')) return s.replace('new WorldScene(canvasRef.current!)', 'new WorldScene(canvasRef.current!, { scale: window.auditScale })')
    }},
  ] : []})
  return dir
}
function summary(samples) {
  const stats = key => distribution(samples.map(row => row[key]))
  const gap = stats('gap')
  return { fps: gap.mean ? 1000/gap.mean : null, gap, cpu: stats('cpu'), gpu: stats('gpu'),
    calls: stats('calls'), color: stats('color'), shadow: stats('shadow') }
}
async function run(dir, name, id, point, scale, index) {
  const profile = await mkdtemp(join(root,'profile-'))
  await writeFile(join(profile,'settings.json'),JSON.stringify({liveWorld:longRide,raceRadio:false}))
  const hud = longRide || mode === 'hud'
  const app = await _electron.launch({args:[hud ? dir : join(dir,'main.cjs')], cwd: dir,
    env:{ ...env, SPINROAD_USER_DATA:profile, VITE_DEV_SERVER_URL:'' }})
  const station = point.m
  const key = join(out,[name,id,station,scale,index].join('-'))
  try {
    const p = await app.firstWindow()
    const errors = [], decisions = []
    p.on('console', m => { if (m.text().startsWith('Ride resolution')) decisions.push(m.text()) })
    const issue = message => {
      errors.push(message)
      if (env.TRACE_RESTART === '1') console.error(message)
    }
    p.on('pageerror', e => issue(e.message))
    p.on('console', m => { if (m.type()==='error' || /shader error|context lost|using procedural terrain/i.test(m.text())) issue(m.text()) })
    const record = { revision: name === 'base' && !env.BASELINE_DIR ? baseline : revision, sourceHash: snapshots[name], name, id, station, scale, ...config }
    if (hud) {
      await p.getByRole('button',{name:'Skip setup'}).click()
      record.automatic = env.AUTO === '1'
      await p.evaluate(s => {window.auditScale=s}, record.automatic ? undefined : scale)
      const free=p.locator('section[aria-labelledby="free-ride-title"]')
      await free.locator('.route-card',{hasText:id==='stelvio'?'Stelvio':'Nürburgring'}).click()
      if (longRide) {
        if (scale!==1 || record.automatic || (name==='base' && !env.BASELINE_DIR)) {
          throw Error('Use fixed 1× and supply BASELINE_DIR for a working-tree baseline')
        }
        try {
          await endurance(p,out,record)
        } catch (error) {
          if (errors.length) throw new Error(errors.join('\n'), { cause: error })
          throw error
        }
        await writeFile(join(out,'run.json'),JSON.stringify({...record,errors,decisions},null,2))
        if(errors.length) throw Error(errors.join('\n'))
        return
      }
      const start=Date.now()
      await free.getByRole('button',{name:new RegExp('Preview '+point.label,'i')}).click()
      await p.waitForFunction(()=>window.auditWorld?.skyline && !document.querySelector('[data-loading]'),null,{timeout:90000})
      record.loadMs=Date.now()-start
      record.actualM=await p.evaluate(()=>window.auditWorld.lastDistanceM)
    } else {
      await p.waitForFunction(()=>window.prepare)
      Object.assign(record,await p.evaluate(args=>window.prepare(args),{id,off:config.off,expected:name==='candidate'&&existsSync(`src/route/presets/scenery/${id}.json`),start:full?0:station-16,
        width:Math.floor(1440*scale),height:Math.floor(847*scale)}))
      if (!full) {
        const {jpg,...view}=await p.evaluate(m=>window.capture(m),station)
        if (record.width!==Math.floor(1440*scale) || record.height!==Math.floor(847*scale)) throw Error('Wrong drawing buffer')
        if (view.actualM!==station) throw Error('Station mismatch')
        Object.assign(record,view)
        await writeFile(key+'.jpg',Buffer.from(jpg,'base64'))
      }
    }
    if (reviewViews) {
      for (const m of reviewViews) {
        if (m > record.length) throw Error('Review view exceeds route length')
        if (env.WEATHER === '1') {
          // With FFMPEG set, also encode every transition at 10 fps, three times real time.
          const views = await p.evaluate(([m, clip]) => window.weatherViews(m, clip), [m, !!env.FFMPEG])
          record.weather ??= []
          const clip = []
          for (const { jpg, frames, ...view } of views) {
            await writeFile(join(out,`${name}-${id}-${m}-${view.label}.jpg`), Buffer.from(jpg, 'base64'))
            record.weather.push({ m, ...view })
            clip.push(...frames)
          }
          if (clip.length) await encode(clip, join(out,`${name}-${id}-${m}-transitions.webm`), 10)
          continue
        }
        if (env.SUN) {
          if (!['ahead','behind'].includes(env.SUN)) throw Error('Use SUN=ahead or SUN=behind')
          await p.evaluate(([m, direction]) => window.reviewSun(m, direction), [m, env.SUN])
          record.sun = env.SUN
        }
        const { rider, drone } = await p.evaluate(m => window.captureReview(m), m)
        await writeFile(join(out,`${name}-${id}-${m}-rider.jpg`), Buffer.from(rider, 'base64'))
        await writeFile(join(out,`${name}-${id}-${m}-drone.jpg`), Buffer.from(drone, 'base64'))
      }
      record.views = reviewViews
    } else if (mode === 'traverse') {
      record.video = await traverse(p,out,record.length)
      Object.assign(record,{step:record.video.step, speed:record.video.speed, warm:3,
        seconds:(record.video.count-1)*record.video.dtMs/1000, actualM:record.length})
      if (record.video.gaps.length) errors.push('Terrain missing')
    } else if (mode === 'lifecycle') {
      record.checks = await p.evaluate(id => window.checkLifecycle(id), id)
    } else if (mode === 'motion' && env.FIXED_MOTION === '1') {
      // Offline fallback when MediaRecorder drops frames. Keep these out of
      // live motion and timing reports. Each image represents one 30 Hz tick.
      const fps = 30
      const start = finishFrom ?? station - config.speed * config.seconds / 2
      const count = finishFrom === undefined ? Math.round(config.seconds * fps)
        : Math.ceil((record.length - start)*fps/config.speed) + 1
      if (start < 0 || count < 1 || (finishFrom === undefined && start + config.speed * config.seconds > record.length)) throw Error('Invalid clip interval')
      await p.evaluate(m => window.capture(m), start)
      const frames = []
      for (let i = 0; i < count; i += 8) {
        frames.push(...await p.evaluate(({ i, count, fps, start, speed }) => {
          const w = window.auditWorld, batch = []
          for (let j = i; j < Math.min(count, i + 8); j++) {
            const distanceM = Math.min(w.path.length, start + speed * j / fps)
            w.tick(1000 / fps, { distanceM, speedMs: speed, cadence: 85 })
            const pos = w.lanePoint(w.pacing.at(distanceM))
            if (!w.terrain.tiles.has(Math.floor(pos.x / 200) + ',' + Math.floor(pos.z / 200)) ||
                w.renderer.getContext().isContextLost()) throw Error('Incomplete frame at ' + distanceM)
            batch.push(w.renderer.domElement.toDataURL('image/jpeg', 0.94).split(',')[1])
          }
          return batch
        }, { i, count, fps, start, speed: config.speed }))
      }
      await encode(frames, key + '.webm', fps)
      const end = await p.evaluate(() => window.auditWorld.lastDistanceM)
      if (finishFrom !== undefined && end !== record.length) throw Error('Missed finish')
      record.fixedMotion = { start, end, fps, count }
    } else if (mode === 'motion') {
      const { data, ...motion } = await p.evaluate(playback, { ...config, station })
      await writeFile(key+'.webm', Buffer.from(data, 'base64'))
      record.motion = motion
      if (!motion.stable || motion.gaps.length) errors.push('Unstable replay at ' + station)
    } else if (mode !== 'shots') {
      const startM = config.centered ? station - config.seconds * config.speed / 2 : station
      if (startM < 0 || (config.centered && startM + config.seconds * config.speed > record.length)) {
        throw Error('Replay exceeds route limits')
      }
      const data=await p.evaluate(probe,{...config,station:startM})
      Object.assign(record,data,{summary:summary(data.samples)})
      if (hud && !record.automatic && data.setup.start.width !== Math.floor(1440 * scale)) {
        errors.push('Unexpected HUD render resolution')
      }
    }
    record.errors=errors
    record.decisions=decisions
    await writeFile(key+'.json',JSON.stringify(record))
    console.log(key, record.summary ? [record.summary.fps?.toFixed(1),record.summary.gap.p95,record.issues.length] : record.actualM)
    if (errors.length) throw Error(errors.join('\n'))
  } finally { await app.close(); await rm(profile,{recursive:true,force:true}) }
}
try {
  const names = mode==='pairs' ? ['base','candidate'] : [env.BUILD==='base'?'base':'candidate']
  const dirs = {}
  for(const name of names) dirs[name]=await bundle(name)
  for(const id of routes) {
    const points=finishFrom !== undefined ? [{m:finishFrom}] : full?[{m:0}]:plans[id].filter(p=>!env.STATIONS||env.STATIONS.split(',').map(Number).includes(p.m))
    for(const point of points) for(const scale of scales) for(let i=1;i<=(mode==='pairs'?3:1);i++) {
      for(const name of names) await run(dirs[name],name,id,point,scale,i)
    }
  }
} finally { await rm(root,{recursive:true,force:true}) }
