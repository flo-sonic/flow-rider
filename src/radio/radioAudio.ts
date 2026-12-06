// The sound of a team radio earpiece: narrow band, a little overdriven and compressed, with
// hiss under the voice and the squelch of the push-to-talk at both ends. The narrow band is
// also what hides most of a synthetic voice's artefacts.

import type { Urgency } from './director'

let ctx: AudioContext | null = null
let noise: AudioBuffer | null = null

export function audioContext(): AudioContext {
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

function noiseBuffer(c: AudioContext): AudioBuffer {
  if (noise) return noise
  noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
  const d = noise.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return noise
}

function softClip(amount: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(1024)
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1
    curve[i] = Math.tanh(amount * x) / Math.tanh(amount)
  }
  return curve
}

/** The earpiece: band-pass, presence peak, saturation, compression. Returns its input node. */
function radioChain(c: AudioContext, out: AudioNode): AudioNode {
  const hp = new BiquadFilterNode(c, { type: 'highpass', frequency: 380, Q: 0.8 })
  const lp = new BiquadFilterNode(c, { type: 'lowpass', frequency: 3300, Q: 0.9 })
  const presence = new BiquadFilterNode(c, { type: 'peaking', frequency: 1900, Q: 1.2, gain: 5 })
  const drive = new WaveShaperNode(c, { curve: softClip(2.2), oversample: '2x' })
  const comp = new DynamicsCompressorNode(c, { threshold: -24, ratio: 6, attack: 0.003, release: 0.15, knee: 6 })
  hp.connect(lp).connect(presence).connect(drive).connect(comp).connect(out)
  return hp
}

/** Band-limited noise from `start` for `durS`, shaped by `gain` (a squelch burst or the hiss bed). */
function hiss(c: AudioContext, out: AudioNode, start: number, durS: number, level: number, fadeS = 0.02): void {
  const src = new AudioBufferSourceNode(c, { buffer: noiseBuffer(c), loop: true, loopStart: Math.random() })
  const band = new BiquadFilterNode(c, { type: 'bandpass', frequency: 2200, Q: 0.6 })
  const g = new GainNode(c, { gain: 0 })
  g.gain.setValueAtTime(0, start)
  g.gain.linearRampToValueAtTime(level, start + fadeS)
  g.gain.setValueAtTime(level, start + Math.max(fadeS, durS - fadeS))
  g.gain.linearRampToValueAtTime(0, start + durS)
  src.connect(band).connect(g).connect(out)
  src.start(start)
  src.stop(start + durS + 0.05)
}

const VOLUME: Record<Urgency, number> = { calm: 0.75, firm: 0.85, urgent: 1 }

/** Plays a rendered line through the radio; resolves when the squelch tail has finished, or at once when aborted. */
export function playRadio(buffer: AudioBuffer, urgency: Urgency, signal?: AbortSignal): Promise<void> {
  const c = audioContext()
  const master = new GainNode(c, { gain: VOLUME[urgency] })
  master.connect(c.destination)
  const t0 = c.currentTime + 0.05
  const keyUp = 0.12 // push-to-talk: a burst of squelch, then the voice
  hiss(c, master, t0, keyUp, 0.35, 0.005)
  const voiceAt = t0 + keyUp + 0.06
  const voice = new AudioBufferSourceNode(c, { buffer })
  voice.connect(radioChain(c, master))
  voice.start(voiceAt)
  const end = voiceAt + buffer.duration
  hiss(c, master, t0 + keyUp, end - t0 - keyUp + 0.05, 0.025) // the open channel under the voice
  hiss(c, master, end + 0.05, 0.18, 0.3, 0.005) // release: squelch tail
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      master.disconnect()
      resolve()
    }
    const timer = setTimeout(finish, (end + 0.3 - c.currentTime) * 1000)
    signal?.addEventListener('abort', finish, { once: true })
  })
}

/** Squelch only, around a line spoken by the browser's speech engine (which Web Audio can't filter). */
export function squelch(): void {
  const c = audioContext()
  const g = new GainNode(c, { gain: 0.6 })
  g.connect(c.destination)
  hiss(c, g, c.currentTime + 0.02, 0.12, 0.35, 0.005)
}
