import type { RideSample } from '../ride/MetricsBuffer'
import type { RideSummary } from '../ride/summary'
import {
  type Settings, distanceUnit, elevationUnit, fmtDistance, fmtDuration, fmtElevation,
} from '../settings/SettingsStore'
import { type FlyoverFrame, VIDEO_HEIGHT as H, VIDEO_WIDTH as W } from './timeline'

const DISPLAY = "'Space Grotesk', system-ui, sans-serif"
const BODY = "'DM Sans', system-ui, sans-serif"
const MONO = "'JetBrains Mono', ui-monospace, monospace"
export const OVERLAY_FONTS = [`700 72px ${DISPLAY}`, `500 32px ${BODY}`, `500 26px ${MONO}`]

const ACCENT = '#ff8a52'
const FG = '#f2f2f5'
const FG_DIM = 'rgba(242, 242, 245, 0.72)'
const PAD = 72
const PROFILE_TOP = 1440
const PROFILE_H = 150
const STATS_Y = 1690

export interface OverlayInfo {
  routeName: string
  date: Date
  summary: RideSummary
  units: Settings['units']
  profile: { distanceM: number; elevationM: number }[] // the ride's elevation, thinned out
  totalM: number
}

/** Elevation every ~1/400 of the ride, for the profile strip. */
export function profileOf(samples: RideSample[]): OverlayInfo['profile'] {
  const step = Math.max(1, Math.floor(samples.length / 400))
  const out = samples.filter((_, i) => i % step === 0).map((s) => ({ distanceM: s.distanceM, elevationM: s.elevationM }))
  const last = samples[samples.length - 1]
  if (last && out[out.length - 1] !== last) out.push({ distanceM: last.distanceM, elevationM: last.elevationM })
  return out
}

/** Title, live numbers and elevation profile over the 3D frame; the ride's totals at the finish. */
export function drawOverlay(ctx: CanvasRenderingContext2D, f: FlyoverFrame, info: OverlayInfo) {
  const u = info.units
  shade(ctx, 0, 420, 0.6, 0)
  shade(ctx, PROFILE_TOP - 260, H, 0, 0.75)

  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = ACCENT
  ctx.font = `500 26px ${MONO}`
  spaced(ctx, 'SWITCHBACK', PAD, 132, 6)
  ctx.fillStyle = FG
  ctx.font = `700 72px ${DISPLAY}`
  ctx.fillText(info.routeName, PAD, 216, W - 2 * PAD) // long names are squeezed to fit
  ctx.fillStyle = FG_DIM
  ctx.font = `500 32px ${BODY}`
  ctx.fillText(info.date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }), PAD, 268)

  drawProfile(ctx, f, info)

  const live: [string, string, string][] = [
    ['Time', fmtDuration(f.rideS), ''],
    ['Distance', fmtDistance(f.distanceM, u).toFixed(1), distanceUnit(u)],
    ['Power', String(Math.round(f.power)), 'W'],
    f.heartRate > 0 ? ['Heart rate', String(Math.round(f.heartRate)), 'bpm'] : ['Grade', f.gradient.toFixed(1), '%'],
  ]
  statRow(ctx, live, STATS_Y, 1 - f.finish)

  if (f.finish > 0) finishCard(ctx, info, f.finish)
}

function drawProfile(ctx: CanvasRenderingContext2D, f: FlyoverFrame, info: OverlayInfo) {
  const pts = info.profile
  if (pts.length < 2) return
  const elev = pts.map((p) => p.elevationM)
  const lo = Math.min(...elev)
  const hi = Math.max(lo + 20, Math.max(...elev))
  const x = (d: number) => PAD + (d / Math.max(info.totalM, 1)) * (W - 2 * PAD)
  const y = (e: number) => PROFILE_TOP + PROFILE_H - ((e - lo) / (hi - lo)) * PROFILE_H
  const area = (upTo: number) => {
    ctx.beginPath()
    ctx.moveTo(x(pts[0].distanceM), PROFILE_TOP + PROFILE_H)
    for (const p of pts) {
      if (p.distanceM > upTo) break
      ctx.lineTo(x(p.distanceM), y(p.elevationM))
    }
    ctx.lineTo(x(Math.min(upTo, info.totalM)), y(f.distanceM >= upTo ? f.elevationM : pts[pts.length - 1].elevationM))
    ctx.lineTo(x(Math.min(upTo, info.totalM)), PROFILE_TOP + PROFILE_H)
    ctx.closePath()
    ctx.fill()
  }
  ctx.fillStyle = 'rgba(242, 242, 245, 0.18)'
  area(Infinity)
  ctx.fillStyle = 'rgba(51, 133, 255, 0.85)'
  area(f.distanceM)
  ctx.fillStyle = FG
  ctx.beginPath()
  ctx.arc(x(f.distanceM), y(f.elevationM), 12, 0, Math.PI * 2)
  ctx.fill()
}

function finishCard(ctx: CanvasRenderingContext2D, info: OverlayInfo, alpha: number) {
  const s = info.summary
  const u = info.units
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = 'rgba(10, 12, 18, 0.72)'
  ctx.beginPath()
  ctx.roundRect(PAD - 24, 330, W - 2 * PAD + 48, 640, 36)
  ctx.fill()
  ctx.fillStyle = ACCENT
  ctx.font = `500 26px ${MONO}`
  spaced(ctx, 'RIDE COMPLETE', PAD + 24, 416, 6)
  const rows: [string, string, string][][] = [
    [
      ['Distance', fmtDistance(s.distanceM, u).toFixed(1), distanceUnit(u)],
      ['Elevation', String(Math.round(fmtElevation(s.elevationGainM, u))), elevationUnit(u)],
    ],
    [
      ['Moving time', fmtDuration(s.movingTimeS), ''],
      ['Avg power', String(s.avgPower), 'W'],
    ],
    [
      ['Normalized', String(s.normalizedPower), 'W'],
      s.avgHeartRate ? ['Avg heart rate', String(s.avgHeartRate), 'bpm'] : ['Max power', String(s.maxPower), 'W'],
    ],
  ]
  rows.forEach((row, r) => statRow(ctx, row, 530 + r * 160, 1, PAD + 24, W - 2 * PAD - 48))
  ctx.restore()
}

/** Labelled numbers spread evenly across `width`. */
function statRow(ctx: CanvasRenderingContext2D, stats: [string, string, string][], top: number, alpha: number, left = PAD, width = W - 2 * PAD) {
  if (alpha <= 0) return
  ctx.save()
  ctx.globalAlpha *= alpha
  const col = width / stats.length
  stats.forEach(([label, value, unit], i) => {
    const x = left + i * col
    ctx.fillStyle = FG_DIM
    ctx.font = `500 24px ${MONO}`
    spaced(ctx, label.toUpperCase(), x, top, 3)
    ctx.fillStyle = FG
    let size = 64 // smaller when it doesn't fit its column (rides over an hour)
    do ctx.font = `700 ${size}px ${DISPLAY}`
    while (ctx.measureText(value).width > col - (unit ? 70 : 24) && (size -= 4) > 36)
    ctx.fillText(value, x, top + 76)
    if (unit) {
      const w = ctx.measureText(value).width
      ctx.fillStyle = FG_DIM
      ctx.font = `500 30px ${BODY}`
      ctx.fillText(unit, x + w + 10, top + 76)
    }
  })
  ctx.restore()
}

function shade(ctx: CanvasRenderingContext2D, from: number, to: number, a0: number, a1: number) {
  const g = ctx.createLinearGradient(0, from, 0, to)
  g.addColorStop(0, `rgba(0, 0, 0, ${a0})`)
  g.addColorStop(1, `rgba(0, 0, 0, ${a1})`)
  ctx.fillStyle = g
  ctx.fillRect(0, from, W, to - from)
}

function spaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number) {
  ctx.letterSpacing = `${spacing}px`
  ctx.fillText(text, x, y)
  ctx.letterSpacing = '0px'
}
