import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import type { RideSample } from '../ride/MetricsBuffer'
import { summarize } from '../ride/summary'
import type { RoutePoint } from '../route/RouteBuilder'
import type { RouteMeta } from '../route/RouteStore'
import { SettingsStore, type Settings } from '../settings/SettingsStore'
import { computeLighting } from '../world/lighting'
import { loadBuildings } from '../world/buildings'
import { loadSkyline } from '../world/skyline'
import { sunPosition } from '../world/sun'
import { loadLandscape } from '../world/Landscape'
import { WorldScene } from '../world/WorldScene'
import { OVERLAY_FONTS, drawOverlay, profileOf } from './overlay'
import { FPS, VIDEO_HEIGHT, VIDEO_WIDTH, flyoverTimeline } from './timeline'

// H.264 High, then Main, then Baseline (level 4.0 covers 1080×1920 at 30 fps). Strava and phones play all three.
const CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.420028']
const BITRATE = 8_000_000 // about 15 MB for the 15 s
const KEYFRAME_EVERY = 2 * FPS
const MAX_QUEUE = 8 // frames waiting in the encoder before rendering waits for it

export interface FlyoverInput {
  samples: RideSample[]
  route: { name: string; points: RoutePoint[]; meta: RouteMeta }
  units: Settings['units']
  liveWorld: boolean // the ride had the real sun; the video gets the sun at the ride's start
}

export function canRenderFlyover(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined'
}

/**
 * The ride as a 15 s portrait MP4: the 3D world seen from a drone following the rider, with
 * the ride's numbers over it. Rendered offline, frame by frame, so it is smooth however slow
 * the GPU; `onProgress` gets 0..1.
 */
export async function renderFlyover(input: FlyoverInput, onProgress: (done: number) => void, signal: AbortSignal): Promise<Uint8Array> {
  const { samples, route } = input
  const codec = await pickCodec()
  const lapM = route.points[route.points.length - 1].distanceFromStartM
  const frames = flyoverTimeline(samples, lapM)
  const summary = summarize(samples)
  const info = {
    routeName: route.name,
    date: new Date(samples[0].timestampS * 1000),
    summary,
    units: input.units,
    profile: profileOf(samples),
    totalM: samples[samples.length - 1].distanceM,
  }

  const world = new WorldScene(document.createElement('canvas'), { size: { width: VIDEO_WIDTH, height: VIDEO_HEIGHT } })
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: VIDEO_WIDTH, height: VIDEO_HEIGHT, frameRate: FPS },
    fastStart: 'in-memory', // index at the front, as uploads and phones expect
  })
  let failure: unknown = null
  const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => (failure = e) })
  try {
    encoder.configure({ codec, width: VIDEO_WIDTH, height: VIDEO_HEIGHT, bitrate: BITRATE, framerate: FPS, avc: { format: 'avc' } })
    world.setRoute(route.points, { name: route.name, ...route.meta }, SettingsStore.getState().legacyWorlds.includes(route.meta.id ?? '') ? undefined : await loadLandscape(route.meta.id, route.points))
    const buildings = await loadBuildings(route.meta.id, route.points)
    if (buildings) world.setBuildings(buildings)
    const grid = await loadSkyline(route.points, route.meta.id)
    if (grid) world.setSkyline(grid, route.points)
    if (input.liveWorld) {
      const sun = sunPosition(info.date, route.points[0].lat, route.points[0].lon)
      world.setLighting(computeLighting(sun.elevationDeg, sun.azimuthDeg, null))
    }
    await Promise.all(OVERLAY_FONTS.map((f) => document.fonts.load(f)))

    const out = document.createElement('canvas')
    out.width = VIDEO_WIDTH
    out.height = VIDEO_HEIGHT
    const ctx = out.getContext('2d')!
    for (let i = 0; i < frames.length; i++) {
      if (signal.aborted) throw new DOMException('Flyover cancelled', 'AbortError')
      if (failure) throw failure
      const f = frames[i]
      world.tick(1000 / FPS, { distanceM: f.routeM, speedMs: f.speedMs, cadence: f.cadence }, 'flyover')
      ctx.drawImage(world.renderer.domElement, 0, 0) // same task as the render, so the drawing buffer is still there
      drawOverlay(ctx, f, info)
      const frame = new VideoFrame(out, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) })
      encoder.encode(frame, { keyFrame: i % KEYFRAME_EVERY === 0 })
      frame.close()
      onProgress((i + 1) / frames.length)
      // Let the page repaint (progress, cancel) and the encoder catch up.
      do await new Promise((r) => setTimeout(r, 0))
      while (encoder.encodeQueueSize > MAX_QUEUE)
    }
    await encoder.flush()
    if (failure) throw failure
    muxer.finalize()
    return new Uint8Array(muxer.target.buffer)
  } finally {
    if (encoder.state !== 'closed') encoder.close()
    world.dispose()
  }
}

async function pickCodec(): Promise<string> {
  if (!canRenderFlyover()) throw new Error('This version of the app cannot encode video.')
  for (const codec of CODECS) {
    const { supported } = await VideoEncoder.isConfigSupported({ codec, width: VIDEO_WIDTH, height: VIDEO_HEIGHT, bitrate: BITRATE, framerate: FPS })
    if (supported) return codec
  }
  throw new Error('No H.264 video encoder is available on this computer.')
}
