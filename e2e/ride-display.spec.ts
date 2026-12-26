import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

// Settings → Ride display: the Minimal preset plus one field, then a demo ride that shows just those.

let app: ElectronApplication
let page: Page
let userData: string

test.beforeAll(async () => {
  userData = await mkdtemp(path.join(tmpdir(), 'spinroad-e2e-'))
  app = await electron.launch({ args: ['.'], env: { ...process.env, SPINROAD_USER_DATA: userData, VITE_DEV_SERVER_URL: '' } })
  page = await app.firstWindow()
  page.on('pageerror', (e) => { throw e })
})

test.afterAll(async () => {
  await app?.close()
  await rm(userData, { recursive: true, force: true })
})

test('the ride shows only the chosen fields', async () => {
  await page.getByRole('button', { name: 'Skip setup' }).click()
  await page.getByRole('link', { name: 'Settings' }).click()
  const minimal = page.getByRole('button', { name: 'Minimal' })
  const standard = page.getByRole('button', { name: 'Standard' })
  await expect(standard).toHaveAttribute('aria-pressed', 'true')
  await minimal.click()
  await expect(minimal).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('checkbox', { name: 'Heart rate' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Cadence' })).not.toBeChecked()
  // One more field makes it the rider's own mix: neither preset.
  await page.getByRole('checkbox', { name: 'Climbed' }).check()
  await expect(minimal).toHaveAttribute('aria-pressed', 'false')
  await expect(standard).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(async () => JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8')).hudHidden).not.toContain('climbed')

  await page.getByRole('link', { name: 'Home' }).click()
  const freeRide = page.locator('section[aria-labelledby="free-ride-title"]')
  await freeRide.locator('.route-card', { hasText: "Alpe d'Huez" }).click()
  await freeRide.getByRole('button', { name: 'Scripted intervals' }).click()
  await expect(page.locator('canvas.world-canvas')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('progressbar', { name: 'Loading the ride' })).toBeHidden({ timeout: 60_000 })

  await expect(page.locator('.hud-panel.left .hud-big')).toBeVisible()
  await expect(page.locator('.hud-panel.left .hud-row .hud-label')).toHaveText(['Heart rate'])
  await expect(page.locator('.hud-panel.right .hud-big')).toBeVisible()
  await expect(page.locator('.hud-panel.right .hud-row .hud-label')).toHaveText(['Gradient'])
  await expect(page.locator('.hud-profile')).toHaveCount(0)
  await expect(page.locator('.hud-top .hud-label')).toHaveText(['Climbed'])
  // Alone in the top bar, it still sits on the right.
  const climbed = (await page.locator('.hud-top-item.right').boundingBox())!
  const width = await page.evaluate(() => window.innerWidth)
  expect(climbed.x).toBeGreaterThan(width / 2)

  // T still brings the ride time back.
  await page.keyboard.press('t')
  await expect(page.locator('.hud-top .hud-label')).toHaveText(['Time', 'Climbed'])
})
