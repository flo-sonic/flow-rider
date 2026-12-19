// Race radio during a ride: asks the director once a second what to say, renders it with the
// most natural voice on this computer and plays it through the earpiece effect.
//
// In the desktop app the main process renders speech to audio (macOS `say`), so it can go
// through Web Audio. Elsewhere the browser's speech engine speaks directly; Web Audio can't
// reach it, so those lines get the squelch but not the earpiece filter.

import { create } from 'zustand'
import { bridge } from '../bridge'
import { PacerStore, pacerTimeAt } from '../ride/PacerStore'
import { planPowerAt } from '../ride/pacing'
import { RideStore } from '../ride/RideStore'
import { RouteStore } from '../route/RouteStore'
import { resolveReading } from '../sensors/DeviceStore'
import { SettingsStore } from '../settings/SettingsStore'
import { WeatherStore } from '../weather/WeatherStore'
import { WorkoutStore, currentTargetW } from '../workout/WorkoutStore'
import { findClimbs } from './climbs'
import { Director, type RadioLine, type Urgency } from './director'
import { audioContext, playRadio, squelch } from './radioAudio'
import { rankVoices, voiceQuality, type Voice } from './voices'

// Words per minute: a director talks faster when it matters. A little jitter per line keeps
// repeated lines from sounding identical.
const RATE: Record<Urgency, number> = { calm: 182, firm: 194, urgent: 212 }
const BREATH_MS: Record<Urgency, [number, number]> = { calm: [220, 380], firm: [160, 280], urgent: [90, 170] }

let voicesPromise: Promise<{ voices: Voice[]; rendered: boolean }> | null = null

/** Voices this computer offers, most natural first. `rendered`: they go through the earpiece effect. */
export function radioVoices(): Promise<{ voices: Voice[]; rendered: boolean }> {
  voicesPromise ??= (async () => {
    if (bridge) {
      try {
        const voices = await bridge.ttsVoices()
        if (voices.length) return { voices: rankVoices(voices), rendered: true }
      } catch (e) {
        console.warn('Speech voices unavailable:', e)
      }
    }
    return { voices: rankVoices(await browserVoices()), rendered: false }
  })()
  return voicesPromise
}

function browserVoices(): Promise<Voice[]> {
  if (typeof speechSynthesis === 'undefined') return Promise.resolve([])
  const list = () => speechSynthesis.getVoices().map((v) => ({ name: v.name, lang: v.lang }))
  if (list().length) return Promise.resolve(list())
  return new Promise((resolve) => {
    speechSynthesis.addEventListener('voiceschanged', () => resolve(list()), { once: true })
    setTimeout(() => resolve(list()), 1500)
  })
}

/** The best installed voice is "not very natural": worth pointing the rider at a premium voice. */
export const voiceIsBasic = (v: Voice | undefined) => !v || voiceQuality(v.name) < 2

async function chosenVoice(): Promise<{ voice: Voice | undefined; rendered: boolean }> {
  const { voices, rendered } = await radioVoices()
  const wanted = SettingsStore.getState().radioVoice
  return { voice: voices.find((v) => v.name === wanted) ?? voices[0], rendered }
}

const between = ([lo, hi]: [number, number]) => Math.round(lo + Math.random() * (hi - lo))

/** Whether the radio speaks in the current ride: starts from the setting, the rider can mute it mid-ride. */
export const RadioStore = create<{ on: boolean }>(() => ({ on: false }))

/** Mutes or unmutes the radio for this ride only; muting cuts off the line being spoken. */
export function setRadioOn(on: boolean): void {
  RadioStore.setState({ on })
  if (!on) stopSpeaking()
}

let current: { cancel: () => void } | null = null

/** Speaks one line over the radio; resolves when it's done (or cancelled). */
export async function speak(line: Pick<RadioLine, 'text' | 'urgency'>): Promise<void> {
  const { voice, rendered } = await chosenVoice()
  const rate = RATE[line.urgency] * (0.96 + Math.random() * 0.08)
  const parts = line.text.split('|').map((p) => p.trim()).filter(Boolean)
  let cancelled = false
  const abort = new AbortController()
  current = { cancel: () => { cancelled = true; abort.abort() } }

  if (rendered && bridge) {
    // macOS speech commands: a breath between bursts.
    const text = parts.join(` [[slnc ${between(BREATH_MS[line.urgency])}]] `)
    try {
      const wav = await bridge.ttsRender(text, voice?.name ?? '', rate)
      if (wav && !cancelled) {
        const buffer = await audioContext().decodeAudioData(wav.slice().buffer)
        if (!cancelled) await playRadio(buffer, line.urgency, abort.signal)
        return
      }
    } catch (e) {
      console.warn('Speech rendering failed:', e)
    }
    if (cancelled) return
  }

  if (typeof speechSynthesis === 'undefined') return
  squelch()
  await new Promise<void>((resolve) => {
    const u = new SpeechSynthesisUtterance(parts.join(', '))
    const v = speechSynthesis.getVoices().find((sv) => sv.name === voice?.name)
    if (v) u.voice = v
    u.rate = rate / 180
    u.onend = u.onerror = () => resolve()
    current = { cancel: () => { speechSynthesis.cancel(); resolve() } }
    setTimeout(() => speechSynthesis.speak(u), 150)
  })
  squelch()
}

function stopSpeaking(): void {
  current?.cancel()
  current = null
}

/**
 * Starts the radio for the ride on the RouteStore; returns a stop function. The director
 * follows the whole ride even while muted, so unmuting carries on in context instead of
 * replaying what was missed.
 */
export function startRaceRadio(speedMs: () => number): () => void {
  RadioStore.setState({ on: SettingsStore.getState().raceRadio })
  const points = RouteStore.getState().points
  const climbs = findClimbs(points)
  const director = new Director()
  const lapLengthM = points.length ? points[points.length - 1].distanceFromStartM : 0
  let speaking = false
  let stopped = false

  const timer = setInterval(() => {
    const ride = RideStore.getState()
    if (speaking || stopped || ride.status !== 'riding' || speedMs() < 1) return
    const route = RouteStore.getState()
    const pacer = PacerStore.getState().pacer
    const pacerT = pacer ? pacerTimeAt(pacer, route.totalDistanceM) : null
    const workout = WorkoutStore.getState()
    const weather = WeatherStore.getState().weather
    const targetW = pacer?.kind === 'plan' && route.lap === 0
      ? planPowerAt(pacer.plan, pacer.points, route.currentDistanceM)
      : workout.workout && !workout.ergActive ? currentTargetW() : null

    const line = director.update({
      nowS: ride.elapsedS,
      routeM: route.currentDistanceM,
      lap: route.lap,
      lapLengthM,
      points,
      climbs,
      wind: weather ? { speedMs: weather.windSpeedMs, fromDeg: weather.windFromDeg } : null,
      gapS: pacerT === null ? null : pacerT - ride.elapsedS,
      pacerKind: pacer?.kind ?? null,
      powerW: resolveReading('power')?.value ?? 0,
      targetW,
      units: SettingsStore.getState().units,
    })
    if (!line || !RadioStore.getState().on) return
    speaking = true
    void speak(line).finally(() => { speaking = false })
  }, 1000)

  return () => {
    stopped = true
    clearInterval(timer)
    stopSpeaking()
  }
}
