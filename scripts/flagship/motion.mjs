// Diagnostic playback. Record outside the benchmark so encoding cannot affect frame statistics.
export async function playback({ station, speed, seconds }) {
  const w = window.auditWorld
  const stream = w.renderer.domElement.captureStream(24)
  const video = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 5_000_000 })
  const chunks = []
  video.ondataavailable = e => chunks.push(e.data)
  const done = new Promise((resolve, reject) => {
    video.onstop = resolve
    video.onerror = e => reject(e.error)
  })
  const frame = distanceM => ({ distanceM, speedMs: speed, cadence: 85 })
  const start = station - speed * seconds / 2
  // Replay the approach. At the end, seek backwards by more than 100 m to
  // exercise the lap reset, then check the actual matrices of returning rocks.
  const approach = () => {
    w.tick(100, frame(Math.max(0, start - 135)))
    for (let i = 40; i >= 0; i--) w.tick(50, frame(start - speed * i / 20))
    // The original 63b6300 world has no boulder layer. Its clips record no rocks.
    const rock = w.ground.group.getObjectByName('boulder')
    return rock ? rock.instanceMatrix.array.slice(0, rock.count * 16) : []
  }
  const first = approach()
  const gaps = [], slowFrames = []
  let frames = 0
  try {
    // Let queued GPU work from the seek drain before starting the encoder.
    w.renderer.getContext().finish()
    for (let i = 0; i < 12; i++) {
      await new Promise(resolve => requestAnimationFrame(resolve))
      w.tick(16, frame(start))
    }
    video.start()
    let last = performance.now()
    const begin = last
    for (;;) {
      await new Promise(resolve => requestAnimationFrame(resolve))
      const now = performance.now()
      const elapsed = Math.min(seconds, (now - begin) / 1000)
      frames++
      if (now - last > 100) slowFrames.push({ m: w.lastDistanceM, ms: now - last })
      w.tick(now - last, frame(start + elapsed * speed))
      last = now
      const p = w.lanePoint(w.pacing.at(w.lastDistanceM))
      if (!w.terrain.tiles.has(Math.floor(p.x / 200) + ',' + Math.floor(p.z / 200))) gaps.push(w.lastDistanceM)
      if (elapsed === seconds) break
    }
    // A final still lets MediaRecorder flush the last moving frames.
    await new Promise(resolve => setTimeout(resolve, 250))
    video.stop()
    await done
  } finally { stream.getTracks().forEach(t => t.stop()) }
  const end = w.lastDistanceM
  const next = approach()
  const stable = first.length === next.length && first.every((v, i) => v === next[i])
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = () => resolve(reader.result.split(',')[1])
    reader.readAsDataURL(new Blob(chunks, { type: 'video/webm' }))
  })
  return { data, stable, frames, slowFrames, rocks: first.length / 16, start, end, gaps }
}
