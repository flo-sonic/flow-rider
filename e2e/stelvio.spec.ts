import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

test('Stelvio starts at a bounded world resolution with old scenery preferences', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'switchback-stelvio-'))
  await writeFile(path.join(profile, 'settings.json'), JSON.stringify({
    legacyWorlds: ['stelvio'], landscapePerformance: true, liveWorld: false,
  }))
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
    await expect(page.getByRole('checkbox', { name: /Detailed scenery performance mode/ })).toHaveCount(0)
    await page.getByRole('link', { name: 'Home' }).click()
    const freeRide = page.locator('section[aria-labelledby="free-ride-title"]')
    await freeRide.locator('.route-card', { hasText: 'Stelvio' }).click()
    await freeRide.getByRole('button', { name: 'Preview forest from km 8.0' }).click()
    const canvas = page.locator('canvas.world-canvas')
    await expect(canvas).toBeVisible({ timeout: 20000 })
    await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) => {
      const ratio = 1
      return el.width === Math.floor(el.clientWidth * ratio) &&
        el.height === Math.floor(el.clientHeight * ratio) &&
        el.getContext('webgl2')?.getContextAttributes()?.antialias === true
    })).toBe(true)
    await expect(page.getByText('Start pedalling to begin')).toBeHidden({ timeout: 20000 })
    await expect(page.getByText('32 % of the distance done')).toBeVisible()
    await page.keyboard.press('d')
    await expect(page.locator('.debug-overlay')).toContainText(/80\d\d\.\d m \/ \d+/)
    // A compact viewport fits the full native buffer in the same pixel budget.
    // Change only the container so this also exercises the live ResizeObserver.
    await canvas.evaluate(el => {
      const parent = el.parentElement!
      parent.style.setProperty('width', '600px', 'important')
      parent.style.setProperty('height', '400px', 'important')
    })
    await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) => {
      const native = Math.min(devicePixelRatio, 2)
      return el.width === Math.floor(600 * native) && el.height === Math.floor(400 * native) &&
        el.clientWidth === 600 && el.clientHeight === 400
    })).toBe(true)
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
