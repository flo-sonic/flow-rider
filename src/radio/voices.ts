export interface Voice { name: string; lang: string }

// macOS novelty voices (robotic by design), and the old formant voices (Eloquence, PlainTalk).
const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|wobble|deranged|fred|good news|hysterical|jester|junior|organ|pipe organ|superstar|ralph|trinoids|whisper|zarvox)\b/i
const FORMANT = /^(eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|kathy|bruce|agnes|princess|vicki|victoria)\b/i

/**
 * How natural a voice sounds: 3 premium / neural, 2 enhanced, 1 standard, 0 formant,
 * -1 novelty (never picked automatically). Names are as the OS lists them, localized.
 */
export function voiceQuality(name: string): number {
  if (NOVELTY.test(name)) return -1
  if (/premium|natural|neural/i.test(name)) return 3
  if (/enhanced|erweitert|améliorée|mejorada|migliorata|verbeterd|aprimorada/i.test(name)) return 2
  if (FORMANT.test(name)) return 0
  return 1
}

/** English voices, most natural first; British and Irish voices first among equals (a European team car). */
export function rankVoices(voices: Voice[]): Voice[] {
  const english = voices.filter((v) => /^en[-_]/i.test(v.lang) && voiceQuality(v.name) >= 0)
  const accent = (v: Voice) => (/^en[-_](GB|IE)/i.test(v.lang) ? 1 : 0)
  return english.sort((a, b) => voiceQuality(b.name) - voiceQuality(a.name) || accent(b) - accent(a) || a.name.localeCompare(b.name))
}
