import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

// A demo training at the smallest window: the training panel stays compact in the middle, the
// steps ahead run down the left, and nothing overlaps.

let app: ElectronApplication
let page: Page
let userData: string

test.beforeAll(async () => {
  userData = await mkdtemp(path.join(tmpdir(), 'spinroad-e2e-'))
  app = await electron.launch({ args: ['.'], env: { ...process.env, SPINROAD_USER_DATA: userData, VITE_DEV_SERVER_URL: '' } })
  page = await app.firstWindow()
  page.on('pageerror', (e) => { throw e })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1024, 640))
})

test.afterAll(async () => {
  await app?.close()
  await rm(userData, { recursive: true, force: true })
})

const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

test('training: compact panel in the middle, the steps ahead on the left', async () => {
  await page.getByRole('button', { name: 'Skip setup' }).click()
  await page.getByRole('link', { name: 'Training', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Choose a route →' })).toBeInViewport({ ratio: 1 })
  const training = page.locator('section[aria-labelledby="training-title"]')
  await training.locator('.workout-card', { hasText: '4 × 5 min VO2max' }).click()
  await training.getByRole('button', { name: 'Choose a route →' }).click()
  await training.locator('.route-card', { hasText: "Alpe d'Huez" }).click()
  await training.getByRole('button', { name: 'Follow the training' }).click()
  const loading = page.getByRole('progressbar', { name: 'Loading the ride' })
  await expect(loading).toBeVisible({ timeout: 20_000 })
  await expect(loading).toBeHidden({ timeout: 60_000 })
  await expect(page.getByText('Start pedalling to begin')).toBeHidden({ timeout: 20_000 })

  // Warm-up, then 4 intervals with 3 recoveries between them, then the cool-down: 9 steps.
  const steps = page.getByRole('list', { name: 'Training steps' }).getByRole('listitem')
  await expect(steps).toHaveCount(4)
  await expect(steps.nth(0)).toContainText('Warm-up')
  await expect(steps.nth(1)).toContainText('Interval 1 of 4')
  await expect(steps.nth(1)).toContainText('5:00')
  await expect(page.locator('.steps-more')).toContainText('+ 5 more steps')
  await expect(page.locator('.steps-more')).toContainText('left in total')
  // The step's time left is in the training panel only.
  await expect(steps.nth(0)).not.toContainText(/\d:\d\d/)
  await expect(page.locator('.hud-workout .wk-time')).toHaveText(/\d\d:\d\d/)

  const panel = (await page.locator('.hud-workout').boundingBox())!
  const list = (await page.locator('.hud-steps').boundingBox())!
  const power = (await page.locator('.hud-panel.left').boundingBox())!
  expect(panel.height, 'training panel height').toBeLessThan(200)
  // The three columns start on one line.
  const side = (await page.locator('.hud-side').boundingBox())!
  expect(list.y, 'step list top').toBe(panel.y)
  expect(side.y, 'side column top').toBe(panel.y)
  expect(overlap(list, panel), 'step list vs training panel').toBe(false)
  expect(overlap(list, power), 'step list vs power panel').toBe(false)

  // N skips to the next step: the list moves up one.
  await page.keyboard.press('n')
  await expect(steps.nth(0)).toContainText('Interval 1 of 4')
  await expect(page.locator('.steps-more')).toContainText('+ 4 more steps')
})
