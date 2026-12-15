import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

for (const [name, checkpoint] of [["Alpe d'Huez", 'Preview lower switchbacks'], ['Flemish Ardennes', 'Preview kwaremont cobbles']]) {
  test(`${name} offers enhanced scenery, rollback and a working checkpoint ride`, async () => {
    test.setTimeout(90000)
    const profile = await mkdtemp(join(tmpdir(), 'switchback-pilot-'))
    const app = await electron.launch({ args: ['.'], env: { ...process.env, SPINROAD_USER_DATA: profile, VITE_DEV_SERVER_URL: '' } })
    try {
      const page = await app.firstWindow()
      const issues: string[] = []
      const canopies = new Set<string>()
      page.on('response', response => {
        const asset = /\/(fir|broadleaf)-views[^/]*\.png/.exec(response.url())
        if (asset && response.ok()) canopies.add(asset[1])
      })
      page.on('pageerror', e => issues.push(e.message))
      page.on('console', m => { if (/using procedural terrain|using elevation colours|shader error|context lost/i.test(m.text())) issues.push(m.text()) })
      await page.getByRole('button', { name: 'Skip setup' }).click()
      await page.getByRole('link', { name: 'Settings' }).click()
      await page.getByRole('checkbox', { name: /Detailed scenery performance mode/ }).check()
      await page.getByRole('checkbox', { name: /Live time and weather/ }).uncheck()
      await page.getByRole('link', { name: 'Home' }).click()
      await page.locator('section[aria-labelledby="free-ride-title"] .route-card', { hasText: name }).click()
      const scenery = page.getByRole('checkbox', { name: 'Enhanced scenery (preview)' })
      await expect(scenery).toBeChecked()
      await scenery.uncheck()
      await expect(scenery).not.toBeChecked()
      await page.getByRole('link', { name: 'Settings' }).click()
      await page.getByRole('link', { name: 'Home' }).click()
      await page.locator('section[aria-labelledby="free-ride-title"] .route-card', { hasText: name }).click()
      await expect(scenery).not.toBeChecked()
      await scenery.check()
      await page.getByRole('button', { name: new RegExp(checkpoint, 'i') }).click()
      await expect(page.locator('canvas.world-canvas')).toBeVisible({ timeout: 30000 })
      await expect(page.getByText('Start pedalling to begin')).toBeHidden({ timeout: 30000 })
      await page.waitForTimeout(3000)
      await page.keyboard.press('d')
      await expect(page.locator('.debug-overlay')).toContainText(/m \/ \d+/)
      expect(issues).toEqual([])
      expect(canopies.has('broadleaf')).toBe(name === 'Flemish Ardennes')
      expect(canopies.has('fir')).toBe(name === "Alpe d'Huez")
    } finally {
      await app.close()
      await rm(profile, { recursive: true, force: true })
    }
  })
}
