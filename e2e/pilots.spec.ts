import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Which regional assets each world loads: near fir and scanned rock in the mountains, broadleaf views below them.
const ROUTES: [name: string, checkpoint: string, assets: { fir: boolean; rock: boolean; broadleaf: boolean }, pavingPreviewM?: number][] = [
  ["Alpe d'Huez", 'Preview lower switchbacks', { fir: true, rock: true, broadleaf: true }],
  ['Flemish Ardennes', 'Preview kwaremont cobbles', { fir: false, rock: false, broadleaf: true }, 1700],
  ['Richmond Park', 'Preview woodland and verges', { fir: false, rock: false, broadleaf: true }],
  ['Monte Zoncolan', 'Preview forest walls', { fir: true, rock: true, broadleaf: false }],
  ['Col du Tourmalet', 'Preview barèges', { fir: true, rock: true, broadleaf: true }],
  ['Mont Ventoux', 'Preview chalet reynard', { fir: true, rock: true, broadleaf: true }],
  ['Chiantigiana', 'Preview vineyards and olives', { fir: false, rock: true, broadleaf: true }],
  ['Sa Calobra', 'Preview lower hairpins', { fir: false, rock: true, broadleaf: true }],
  ['Oosterscheldekering', 'Preview storm barrier', { fir: false, rock: false, broadleaf: true }],
  ['Nürburgring', 'Preview karussell', { fir: false, rock: false, broadleaf: true }],
  ['Mosel Cycle Path', 'Preview cochem old town', { fir: false, rock: false, broadleaf: true }, 31100],
  ['Paris–Roubaix Finale', 'Preview roubaix velodrome', { fir: false, rock: false, broadleaf: true }, 15900],
]

for (const [name, checkpoint, expected, pavingPreviewM] of ROUTES) {
  test(`${name} loads enhanced scenery in a checkpoint ride`, async () => {
    test.setTimeout(90000)
    const profile = await mkdtemp(join(tmpdir(), 'switchback-pilot-'))
    const app = await electron.launch({ args: ['.'], env: { ...process.env, SPINROAD_USER_DATA: profile, VITE_DEV_SERVER_URL: '' } })
    try {
      const page = await app.firstWindow()
      const issues: string[] = []
      const canopies = new Set<string>()
      const assets = new Set<string>()
      page.on('response', response => {
        const asset = /\/(fir|broadleaf)-views[^/]*\.png/.exec(response.url())
        if (asset && response.ok()) canopies.add(asset[1])
        const detail = /\/(fir-near|rock-albedo|rock-normal|terrain-chroma|terrain-detail)[^/]*\.(png|jpg|glb)/.exec(response.url())
        if (detail && response.ok()) assets.add(detail[1])
      })
      page.on('pageerror', e => issues.push(e.message))
      page.on('console', m => { if (/using procedural terrain|using elevation colours|optional landscape asset|shader error|context lost/i.test(m.text())) issues.push(m.text()) })
      await page.getByRole('button', { name: 'Skip setup' }).click()
      await page.getByRole('link', { name: 'Settings' }).click()
      await page.getByRole('checkbox', { name: /Live time and weather/ }).uncheck()
      await page.getByRole('link', { name: 'Home' }).click()
      await page.locator('section[aria-labelledby="free-ride-title"] .route-card', { hasText: name }).click()
      await expect(page.getByRole('checkbox', { name: /Enhanced scenery/ })).toHaveCount(0)
      await page.getByRole('button', { name: new RegExp(checkpoint, 'i') }).click()
      await expect(page.locator('canvas.world-canvas')).toBeVisible({ timeout: 30000 })
      await expect(page.getByText('Start pedalling to begin')).toBeHidden({ timeout: 30000 })
      await page.waitForTimeout(3000)
      await page.keyboard.press('d')
      await expect(page.locator('.debug-overlay')).toContainText(/m \/ \d+/)
      const chunks = page.locator('.debug-overlay').getByText('regional paving chunks')
      if (pavingPreviewM !== undefined) {
        await expect(chunks.locator('..').locator('b')).toHaveText(/^[1-9]\d*$/)
        const location = await page.locator('.debug-overlay').getByText('distance / index').locator('..').locator('b').innerText()
        expect(parseFloat(location)).toBeGreaterThanOrEqual(pavingPreviewM)
        expect(parseFloat(location)).toBeLessThan(pavingPreviewM + 180)
      } else {
        await expect(chunks).toHaveCount(0)
      }
      const venue = page.locator('.debug-overlay').getByText('gates / turbines / tracks / finishes')
      if (name === 'Oosterscheldekering') {
        await expect(venue.locator('..').locator('b')).toHaveText('62 / 22 / 0 / 1')
        const location = await page.locator('.debug-overlay').getByText('distance / index').locator('..').locator('b').innerText()
        expect(parseFloat(location)).toBeGreaterThanOrEqual(4200)
        expect(parseFloat(location)).toBeLessThan(4380)
      } else if (name === 'Paris–Roubaix Finale') {
        await expect(venue.locator('..').locator('b')).toHaveText('0 / 0 / 1 / 1')
        await expect(page.locator('.finish-card')).toHaveCount(0)
        await expect(page.locator('.finish-card')).toHaveText(/Finish!/, { timeout: 40000 })
        const location = page.locator('.debug-overlay').getByText('distance / index').locator('..').locator('b')
        await expect.poll(async () => parseFloat(await location.innerText())).toBeLessThan(100)
        await page.keyboard.press('Escape')
        await page.keyboard.press('Enter')
        await expect(page.getByRole('heading', { name: 'Ride complete' })).toBeVisible()
      } else await expect(venue).toHaveCount(0)
      if (name === 'Nürburgring') {
        const overlay = page.locator('.debug-overlay')
        await expect(overlay.getByText('kerbs / fence panels / marshal posts').locator('..').locator('b'))
          .toHaveText(/^[1-9]\d+ \/ [1-9]\d+ \/ [1-9]\d*$/)
        await expect(overlay.getByText('pits / stands').locator('..').locator('b')).toHaveText('1 / 2')
        const location = await overlay.getByText('distance / index').locator('..').locator('b').innerText()
        expect(parseFloat(location)).toBeGreaterThanOrEqual(16860)
        expect(parseFloat(location)).toBeLessThan(17040)
      }
      const vines = page.locator('.debug-overlay').getByText('vine pieces / posts')
      // Only routes with staged vineyard parcels build vines. Counts depend on the checkpoint: Chianti 12 km has none within 110 m.
      await expect(vines).toHaveCount(['Chiantigiana', 'Mosel Cycle Path'].includes(name) ? 1 : 0)
      expect(issues).toEqual([])
      expect(canopies.has('broadleaf')).toBe(expected.broadleaf)
      for (const asset of ['terrain-detail', 'terrain-chroma']) expect(assets.has(asset), asset).toBe(true)
      expect(assets.has('fir-near'), 'fir-near').toBe(expected.fir)
      for (const asset of ['rock-albedo', 'rock-normal']) expect(assets.has(asset), asset).toBe(expected.rock)
      expect(canopies.has('fir')).toBe(expected.fir)
    } finally {
      await app.close()
      await rm(profile, { recursive: true, force: true })
    }
  })
}
