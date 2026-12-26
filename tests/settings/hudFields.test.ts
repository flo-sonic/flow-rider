import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HUD_PRESETS, sameFields, toggleField } from '../../src/settings/hudFields'
import { SettingsStore } from '../../src/settings/SettingsStore'

describe('ride display fields', () => {
  it('toggles one field and leaves the others', () => {
    expect(toggleField(['wind'], 'clock')).toEqual(['wind', 'clock'])
    expect(toggleField(['wind', 'clock'], 'wind')).toEqual(['clock'])
  })

  it('recognises a preset whatever order its fields were hidden in', () => {
    const minimal = HUD_PRESETS[0].hidden
    expect(sameFields(minimal, [...minimal].reverse())).toBe(true)
    expect(sameFields(minimal, toggleField(minimal, 'clock'))).toBe(false)
  })
})

describe('saved ride display', () => {
  let saved: string | null
  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => saved, setItem: (_: string, v: string) => { saved = v } })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('keeps the clock hidden for riders who hid it before the ride display settings', async () => {
    saved = JSON.stringify({ hideClock: true })
    await SettingsStore.getState().load()
    expect(SettingsStore.getState().hudHidden).toEqual(['clock'])
    // Shown again, it stays shown: the old setting is not saved back.
    SettingsStore.getState().update({ hudHidden: [] })
    await SettingsStore.getState().load()
    expect(SettingsStore.getState().hudHidden).toEqual([])
  })

  it('shows everything by default', async () => {
    saved = JSON.stringify({ hideClock: false, ftpW: 250 })
    await SettingsStore.getState().load()
    expect(SettingsStore.getState().hudHidden).toEqual([])
  })
})
