import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

test('Stelvio loads its local landscape and respects the explicit performance setting', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'switchback-stelvio-'))
  const app = await electron.launch({
    args: ['.'], env: { ...process.env, SPINROAD_USER_DATA: profile, VITE_DEV_SERVER_URL: '' },
  })
  try {
    const page = await app.firstWindow()
    const issues: string[] = []
    page.on('pageerror', e => issues.push(e.message))
    page.on('console', m => {
      if (/using procedural terrain|using elevation colours|shader error|context lost/i.test(m.text())) issues.push(m.text())
    })
    await page.getByRole('button', { name: 'Skip setup' }).click()
    await page.getByRole('link', { name: 'Settings' }).click()
    const toggle = page.getByRole('checkbox', { name: /Detailed scenery performance mode/ })
    await expect(toggle).not.toBeChecked()
    await toggle.check()
    await page.getByRole('checkbox', { name: /Live time and weather/ }).uncheck()
    await page.getByRole('link', { name: 'Home' }).click()
    const freeRide = page.locator('section[aria-labelledby="free-ride-title"]')
    await freeRide.locator('.route-card', { hasText: 'Stelvio' }).click()
    await freeRide.getByRole('button', { name: 'Preview forest from km 8.0' }).click()
    const canvas = page.locator('canvas.world-canvas')
    await expect(canvas).toBeVisible({ timeout: 20000 })
    await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) => {
      const ratio = Math.min(devicePixelRatio, 2)
      return el.width === Math.floor(el.clientWidth * ratio) &&
        el.height === Math.floor(el.clientHeight * ratio) &&
        el.getContext('webgl2')?.getContextAttributes()?.antialias === false
    })).toBe(true)
    await expect(page.getByText('Start pedalling to begin')).toBeHidden({ timeout: 20000 })
    await expect(page.getByText('32 % of the distance done')).toBeVisible()
    await page.keyboard.press('d')
    await expect(page.locator('.debug-overlay')).toContainText(/80\d\d\.\d m \/ \d+/)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('heading', { name: 'End ride?' })).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: 'Ride complete' })).toBeVisible()
    expect(issues).toEqual([])
  } finally {
    await app.close()
    await rm(profile, { recursive: true, force: true })
  }
})
