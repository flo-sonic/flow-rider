import { describe, expect, it } from 'vitest'
import { rankVoices } from '../../src/radio/voices'

describe('rankVoices', () => {
  it('puts premium and enhanced English voices first and drops novelty voices', () => {
    const ranked = rankVoices([
      { name: 'Albert', lang: 'en_US' }, { name: 'Daniel', lang: 'en_GB' }, { name: 'Eddy (Englisch (UK))', lang: 'en_GB' },
      { name: 'Zoe (Premium)', lang: 'en_US' }, { name: 'Anna', lang: 'de_DE' }, { name: 'Evan (Erweitert)', lang: 'en_US' },
      { name: 'Samantha', lang: 'en_US' },
    ]).map((v) => v.name)
    expect(ranked).toEqual(['Zoe (Premium)', 'Evan (Erweitert)', 'Daniel', 'Samantha', 'Eddy (Englisch (UK))'])
  })
})
