import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { distribution } from '../../docs/alpine/soak.mjs'

// Installed only in a temporary Electron build. The app still advances its real
// route, clocks, partner, weather, HUD, snapshots, screenshots and lap logic.
export function enduranceFixture(s, id) {
  function change(from, to) {
    if (!s.includes(from)) throw Error('Missing fixture hook in ' + id)
    s = s.replace(from, to)
  }
  if (id.endsWith('/ride/RideEngine.ts')) {
    change('if (motion.state !== \'riding\') speedMs = 0', '$&; else speedMs = window.climbSpeed')
  }
  if (id.endsWith('/ui/RideScreen.tsx')) {
    if (process.env.REPLAY_M) {
      change('route.load(route.points, route.name, route.meta, preview)', 'route.load(route.points, route.name, route.meta, window.climbStart)')
    }
    change('activeEngine.start()', 'window.climbStop = () => activeEngine.stop(); window.climbObserve(world); activeEngine.start()')
    change('world.setGhost(', `const length = route.points.at(-1).distanceFromStartM
      PacerStore.setState({ pacer: {kind:'ghost', label:'Reference', trace:{
        routeLengthM:length, stepS:5, distanceM:Array.from({length:Math.ceil((window.climbLaps+1)*length/(5*window.climbSpeed))+1},(_,i)=>startM+5+window.climbSpeed*5*i)
      }}})
      window.climbState = () => ({lap:RouteStore.getState().lap, length, elapsed:RideStore.getState().elapsedS,
        shots:ScreenshotStore.getState().shots.length})
      window.climbWeather = (precipitation, fog = false) => WeatherStore.getState().useSnapshot({
        cloudCover:0.65, precipitation, precipitationMmH:1.5, windSpeedMs:4, windFromDeg:210, fog
      })
      world.setGhost(`)
    change('if (snapshot === undefined) void WeatherStore.getState().load(at.lat, at.lon)', "if (snapshot === undefined) window.climbWeather('rain')")
    change('sunPosition(new Date(), at.lat, at.lon)', "sunPosition(new Date('2026-06-21T11:00:00Z'), at.lat, at.lon)")
  }
  return s
}

function observe({speed,limit,startM,laps,traceRestart,snowFromM,fogFromM}) {
  window.climbStart = startM
  window.climbSpeed = speed
  window.climbLaps = laps
  window.climbObserve = w => {
    const gl = w.renderer.getContext(), tick = w.tick
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    let last, first, phase, lap, fogged = false, block = 0, rows = [], pending = Promise.resolve(), closed = false
    const transitions = [], crossings = []
    let drawCalls
    if (traceRestart) {
      const renderBuffer = w.renderer.renderBufferDirect
      w.renderer.renderBufferDirect = function(...args) {
        if (!drawCalls) return renderBuffer.apply(this, args)
        const start = performance.now()
        try { return renderBuffer.apply(this, args) } finally {
          const duration = performance.now() - start
          if (duration > 0.5) {
            const [, , geometry, material, object] = args
            drawCalls.push({duration, geometry:geometry.id, material:material.type, object:object.name || object.type,
              parent:object.parent?.name || object.parent?.type})
          }
        }
      }
    }
    const resources = () => ({m:w.lastDistanceM, ms:performance.now()-first,
      ...window.climbState(), heap:performance.memory?.usedJSHeapSize,
      ...w.renderer.info.memory, tiles:w.terrain.tiles.size, cells:w.scenery.cells.size,
      width:gl.drawingBufferWidth, height:gl.drawingBufferHeight, aa:gl.getParameter(gl.SAMPLES),
      shadow:w.sun.shadow.mapSize.x, precipitation:w.precipitation.kind, drops:w.precipitation.count,
      gpu:debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)})
    const issues = []
    const costs = {}
    for (const [o,key,label] of [[w.terrain,'update','terrain'],[w.scenery,'update','forest'],[w.ground,'update','ground'],[w,'render','draw']]) {
      const orig = o[key]
      o[key] = function(...args) {
        const start = performance.now()
        const res = orig.apply(this,args)
        costs[label] += performance.now()-start
        return res
      }
    }
    const check = (d) => {
      const p = w.lanePoint(w.pacing.at(d))
      return w.terrain.tiles.has(Math.floor(p.x/200)+','+Math.floor(p.z/200))
    }
    w.tick = function(dt,frame,...rest) {
      const now = performance.now()
      if (closed) return tick.call(w,dt,frame,...rest)
      const m = frame.distanceM
      const kind = m >= snowFromM ? 'snow' : 'rain'
      const fog = m >= fogFromM
      const state = window.climbState()
      const crossing = lap !== undefined && lap !== state.lap
      if (crossing && traceRestart) drawCalls = []
      if (w.precipitation.kind !== kind || fogged !== fog) {
        window.climbWeather(kind, fog)
        fogged = fog
      }
      const start = performance.now()
      costs.terrain=costs.forest=costs.ground=costs.draw=0
      tick.call(w,dt,frame,...rest)
      const cpu = performance.now()-start
      if (crossing) crossings.push({m,ms:now-first,terrain:costs.terrain,draw:costs.draw,
        newLap:state.lap,celebration:w.confetti.mesh.visible, rider:check(m), ahead:check(m+50),
        ghost:w.ghost?.group.visible, precipitation:w.precipitation.kind, drawCalls})
      drawCalls = undefined
      lap = state.lap
      if (phase !== kind + fog) transitions.push({m,kind,fog,fogDensity:w.lightingTarget?.fogDensity,cpu,draw:costs.draw,rendered:w.precipitation[kind].visible})
      phase = kind + fog
      if (first === undefined) {
        first = last = now
        window.climbInitial = resources()
        return
      }
      const elapsed = now-first
      if (document.hidden || gl.isContextLost() || !w.ghost?.group.visible || !w.lighting ||
          w.precipitation.kind !== kind || !w.precipitation.count || !check(m) || !check(Math.min(m+50,state.length)) ||
          gl.drawingBufferWidth!==1440 || gl.drawingBufferHeight!==847) {
        if(issues.length < 50) issues.push({m,elapsed,hidden:document.hidden,lost:gl.isContextLost(),
          ghost:w.ghost?.group.visible,weather:w.precipitation.kind,live:!!w.lighting,tile:check(m),ahead:check(Math.min(m+50,state.length))})
      }
      // The interval ending here includes the previous frame's CPU work.
      rows.push([elapsed,m,now-last,cpu,costs.terrain,costs.forest,costs.ground,costs.draw,frame.speedMs,state.lap,state.shots])
      last=now
      const end = limit ? elapsed >= limit*1000 : state.lap >= laps && m >= 810
      if(elapsed >= (block+1)*30000 || end) {
        const data = {block:block++, resources:resources(), rows, issues:issues.splice(0)}
        rows = []
        pending = pending.then(()=>window.saveClimb(data))
        if (end) {
          closed = true
          pending.then(()=>{window.climbDone={transitions,crossings}})
        }
      }
    }
  }
}

export function timing(rows) {
  const d=distribution(rows.map(r=>r[2]))
  const fps=1000/d.mean
  return {fps, p95:d.p95,p99:d.p99,peak:d.max,stalls:rows.filter(r=>r[2]>100).length,
    pass:fps>=30 && d.p95<=33.3 && d.p99<=50}
}

export async function endurance(page, out, record) {
  const limit=Number(process.env.SMOKE_SECONDS || 0)
  const startM=Number(process.env.REPLAY_M || 0)
  const laps=Number(process.env.LAPS || 1)
  if (!Number.isInteger(laps) || laps < 1 || laps > 5) throw Error('LAPS must be an integer from 1 to 5')
  const speed=13.5
  if (process.env.REPLAY_M && !(limit>0 && startM>=0 && limit<=1800)) {
    throw Error('A diagnostic replay needs SMOKE_SECONDS and a valid interval')
  }
  // Stelvio turns to snow at 19 km. On the circuit, fog joins the rain at 13 km.
  const weather=record.id==='stelvio' ? {snowFromM:19000} : {fogFromM:13000}
  const power = () => execFileSync('pmset',['-g','batt'],{encoding:'utf8'}).trim()
  const blocks=[]
  const started = Date.now()
  const startPower=power()
  await page.exposeFunction('saveClimb',async data=>{
    const file = 'block-'+String(data.block).padStart(3,'0')+'.json'
    await writeFile(join(out,file),JSON.stringify(data))
    const stats=timing(data.rows)
    if (!data.block && !data.rows.some(r=>r[8]===speed)) throw Error('Scripted speed fixture inactive')
    blocks.push({file,...stats,issues:data.issues.length,resources:data.resources})
    console.log(file,Math.round(data.resources.m),'m',stats.fps.toFixed(1),'fps',stats.p95.toFixed(1),'p95',stats.stalls,'stalls',data.issues.length,'issues')
  })
  const traceRestart=process.env.TRACE_RESTART==='1'
  await page.evaluate(observe,{speed,limit,startM,laps,traceRestart,...weather})
  const loadingStarted=Date.now()
  await page.getByRole('button',{name:'Scripted intervals'}).click()
  try {
    await page.waitForFunction(()=>window.climbInitial,null,{timeout:25000,polling:200})
  } catch (error) {
    const state=await page.evaluate(()=>({hidden:document.hidden,url:location.hash,
      loading:document.querySelector('[data-loading]')?.textContent,
      position:window.auditWorld?.lastDistanceM, stage:!!window.climbWeather, observing:!!window.climbStop}))
    throw new Error('The ride did not start: '+JSON.stringify(state),{cause:error})
  }
  const initial=await page.evaluate(()=>window.climbInitial)
  const loadMs=Date.now()-loadingStarted
  console.log(initial)
  if(Math.abs(initial.m-startM)>1 || startM>=initial.length || initial.width!==1440 || initial.height!==847 || initial.aa!==4 || !initial.drops) throw Error('Unexpected ride settings')
  const done=await page.waitForFunction(()=>window.climbDone,null,{timeout:limit ? (limit+90)*1000 : ((laps*initial.length+810)/speed+150)*1000,polling:500})
  const transitions=await done.jsonValue()
  const disposed=await page.evaluate(() => {
    window.climbStop()
    const world=window.auditWorld
    world.dispose()
    return {...world.renderer.info.memory,tiles:world.terrain.tiles.size}
  })
  Object.assign(record,{speed,limit,startM,laps,loadMs,disposed,...transitions,accumulateCosts:true,initial,blocks,startPower,endPower:power(),
    seconds:blocks.at(-1).resources.ms/1000, warm:10, breakdown:true, started,
    conditions:{windMs:4, windFromDeg:210, precipitationMmH:1.5, ...weather, ghostLeadM:5},
    columns:['elapsedMs','m','gapMs','cpuMs','terrainMs','forestMs','groundMs','drawMs','speedMs','lap','shots']})
}
