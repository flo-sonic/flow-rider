// Support: a small in-memory log of what happened (device connections, warnings, errors,
// messages shown to the rider) and a plain-text report the rider can copy into a bug report.
// Nothing is sent anywhere; the report only leaves the app when the rider pastes it.

import { version } from '../../package.json'
import { RouteStore } from '../route/RouteStore'
import { DeviceStore } from '../sensors/DeviceStore'
import { RememberedDevices } from '../sensors/RememberedDevices'
import { SettingsStore } from '../settings/SettingsStore'
import { ToastStore } from '../ui/toast'

const MAX_LINES = 300
const lines: string[] = []

export const APP_VERSION = version

export function logEvent(text: string): void {
  lines.push(`${new Date().toISOString().slice(11, 23)} ${text}`)
  if (lines.length > MAX_LINES) lines.shift()
}

const describe = (args: unknown[]) =>
  args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === 'string' ? a : safeJson(a))).join(' ')

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v)
  } catch {
    return String(v)
  }
}

let installed = false

/** Starts recording. Called once at startup. */
export function installDiagnostics(): void {
  if (installed) return
  installed = true
  for (const level of ['warn', 'error'] as const) {
    const original = console[level].bind(console)
    console[level] = (...args: unknown[]) => {
      logEvent(`${level}: ${describe(args)}`)
      original(...args)
    }
  }
  window.addEventListener('error', (e) => logEvent(`uncaught: ${e.message}`))
  window.addEventListener('unhandledrejection', (e) => logEvent(`unhandled rejection: ${describe([e.reason])}`))
  DeviceStore.subscribe((s, prev) => {
    if (s.sourceMode !== prev.sourceMode) logEvent(`source: ${s.sourceMode}`)
    for (const [type, d] of Object.entries(s.devices)) {
      const before = prev.devices[type as keyof typeof prev.devices]
      if (d.status !== before.status) logEvent(`${type}: ${d.status}${d.name ? ` (${d.name})` : ''}`)
    }
  })
  ToastStore.subscribe((s, prev) => {
    const known = new Set(prev.toasts.map((t) => t.id))
    for (const t of s.toasts) if (!known.has(t.id)) logEvent(`message (${t.kind}): ${t.text}`)
  })
}

/** Plain-text report for a bug report: versions, settings, devices, recent events. No secrets or personal data. */
export function diagnosticsReport(): string {
  const s = SettingsStore.getState()
  const d = DeviceStore.getState()
  const remembered = RememberedDevices.getState().devices
  const chrome = navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] ?? 'unknown'
  const electron = navigator.userAgent.match(/Electron\/[\d.]+/)?.[0] ?? 'not Electron'
  const out = [
    `Switchback ${APP_VERSION}`,
    `${electron} · ${chrome} · ${navigator.platform}`,
    `Report created ${new Date().toISOString()}`,
    '',
    '## Settings',
    `units ${s.units} · rider ${s.riderMassKg} kg · bike ${s.bikeMassKg} kg · position ${s.cdaPreset} · FTP ${s.ftpW} W · max HR ${s.maxHrBpm || 'not set'} · ERG ${s.ergMode ? 'on' : 'off'}`,
    '',
    '## Devices',
    `source: ${d.sourceMode}`,
    ...Object.entries(d.devices).map(([type, dev]) =>
      `${type}: ${dev.status}${dev.name ? ` · ${dev.name}` : ''}${remembered[type as keyof typeof remembered] ? ' · remembered' : ''}`),
    '',
    '## Ride',
    `route: ${RouteStore.getState().name || 'none'}`,
    '',
    `## Recent events (last ${MAX_LINES})`,
    ...(lines.length ? lines : ['none']),
  ]
  return out.join('\n')
}
