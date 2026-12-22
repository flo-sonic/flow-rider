// Fixed spatial sampling. Encode separately from the real-time HUD test.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

function encoder(file, fps) {
  return spawn(process.env.FFMPEG || 'ffmpeg', ['-loglevel','error','-f','image2pipe','-c:v','mjpeg','-framerate',String(fps),'-i','pipe:0',
    '-c:v','libvpx','-threads','2','-deadline','realtime','-cpu-used','6','-b:v','2800k','-pix_fmt','yuv420p','-y',file],{stdio:['pipe','ignore','inherit']})
}

// Encode base64 JPEG frames with the film settings.
export async function encode(frames, file, fps) {
  const ff = encoder(file, fps)
  const done = once(ff,'close')
  for (const data of frames) if (!ff.stdin.write(Buffer.from(data,'base64'))) await once(ff.stdin,'drain')
  ff.stdin.end()
  if ((await done)[0]!==0) throw Error('Video encoder failed')
}

export async function traverse(page, out, length) {
  const dir = join(out,'frames')
  await mkdir(dir,{recursive:true})
  const fps = 15, step = 2, count = Math.ceil(length/step)+1
  const ff = encoder(join(out,'climb.webm'), fps)
  const done = once(ff,'close')
  const gaps = [], markers = []
  let restart
  try {
    await page.evaluate(()=>{
      const view=document.createElement('canvas')
      view.width=960;view.height=564
      window.reviewCtx=view.getContext('2d',{alpha:false})
      for(let i=0;i<30;i++) window.auditWorld.tick(50,{distanceM:0,speedMs:0,cadence:0})
    })
    for(let i=0;i<count;i+=8){
      const frames=await page.evaluate(({i,step,length,count})=>{
        const w=window.auditWorld, ctx=window.reviewCtx, frames=[]
        for(let j=i;j<Math.min(i+8,count);j++) {
          const m=Math.min(length,j*step)
          w.tick(100,{distanceM:m,speedMs:step*10,cadence:85})
          if(Math.abs(w.lastDistanceM-m)>0.001 || w.renderer.getContext().isContextLost()) throw Error('Invalid capture at '+m)
          const p=w.lanePoint(w.pacing.at(m))
          const tile=w.terrain.tiles.has(Math.floor(p.x/200)+','+Math.floor(p.z/200))
          ctx.drawImage(w.renderer.domElement,0,0,960,564)
          ctx.fillStyle='#06110ec9';ctx.fillRect(12,12,126,30)
          ctx.fillStyle='white';ctx.font='bold 17px monospace'
          ctx.fillText((m/1000).toFixed(3)+' km',22,33)
          frames.push({m,tile,data:ctx.canvas.toDataURL('image/jpeg',0.86).split(',')[1]})
        }
        return frames
      },{i,step,length,count})
      for(const {m,tile,data} of frames){
        const bytes=Buffer.from(data,'base64')
        if(!tile) gaps.push(m)
        if(m%40===0 || m===length){
          markers.push(m)
          await writeFile(join(dir,Math.round(m)+'.jpg'),bytes)
          if(m%1000===0)console.log('Recorded',m)
        }
        if(!ff.stdin.write(bytes)) await once(ff.stdin,'drain')
      }
    }
    const { data, ...check } = await page.evaluate(() => {
      const w = window.auditWorld
      w.celebrateFinish()
      w.tick(100,{distanceM:0,speedMs:20,cadence:85})
      const covered = d => {
        const p = w.lanePoint(w.pacing.at(d))
        return w.terrain.tiles.has(Math.floor(p.x/200)+','+Math.floor(p.z/200))
      }
      return { rider:covered(0), ahead:covered(50), celebration:w.confetti.mesh.visible,
        data:w.renderer.domElement.toDataURL('image/jpeg', 0.94).split(',')[1] }
    })
    restart = check
    await writeFile(join(out,'restart.jpg'),Buffer.from(data,'base64'))
    if (!check.rider || !check.ahead || !check.celebration) throw Error('Incomplete restart frame')
  } finally {ff.stdin.end()}
  if((await done)[0]!==0) throw Error('Video encoder failed')
  return {fps,step,count,markers,gaps,restart,dtMs:100,speed:step*10}
}
