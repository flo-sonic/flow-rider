import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

// Smoke test of the whole app in demo mode: first launch → Home → a demo ride in the 3D world
// → end it → summary. No trainer, no network needed (preset routes ship with the app).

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

test('first launch, a demo ride and its summary', async () => {
  // First launch: the setup can be skipped entirely.
  await page.getByRole('button', { name: 'Skip setup' }).click()
  await expect(page.getByRole('heading', { name: 'Free ride' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Training', exact: true })).toBeInViewport()
  await expect(page.getByRole('button', { name: 'Start demo ride' })).toBeInViewport({ ratio: 1 })

  // Pick a climb; the preview shows its profile and the demo option (no trainer connected).
  const freeRide = page.locator('section[aria-labelledby="free-ride-title"]')
  await freeRide.locator('.route-card', { hasText: "Alpe d'Huez" }).click()
  await expect(freeRide.locator('.route-preview')).toContainText("Alpe d'Huez")
  // The target-time preview and the ride share one wind snapshot.
  let weatherRequests = 0
  await page.route('https://api.open-meteo.com/**', async (request) => {
    weatherRequests++
    await request.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { current: { weather_code: 0, wind_speed_10m: 6, wind_direction_10m: 90 } },
    })
  })
  await freeRide.getByRole('radio', { name: 'Target time' }).click()
  await expect(freeRide.getByText('Uses current wind, fixed for this ride.', { exact: false })).toBeVisible()
  await freeRide.getByRole('button', { name: 'Start demo ride' }).click()

  // Cold asset decoding and shader preparation finish behind the loading screen.
  // Wait for that lifecycle before checking the running ride or sending controls.
  await expect(page.locator('canvas.world-canvas')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('progressbar', { name: 'Loading the ride' })).toBeHidden({ timeout: 30_000 })
  await expect(page.getByText('Start pedalling to begin')).toBeHidden({ timeout: 20_000 })
  // The time ridden runs top left; T hides it and brings it back.
  await expect.poll(() => rideSeconds(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(5)
  expect(weatherRequests).toBe(1)
  await expect(page.locator('.hud-pacer')).toBeVisible()
  const clock = page.locator('.hud-top-item', { hasText: 'Time' })
  await page.keyboard.press('t')
  await expect(clock).toBeHidden()
  await page.keyboard.press('t')
  await expect(clock).toBeVisible()
  // The ride controls sit beside it, clear of the panels down the sides.
  await page.mouse.move(400, 400)
  const controls = await page.getByRole('button', { name: 'Controls' }).boundingBox()
  const time = await clock.boundingBox()
  expect(controls!.x).toBeGreaterThan(time!.x + time!.width)
  expect(controls!.y + controls!.height).toBeLessThan(96) // above the side column (.hud-side)
  const fps = await page.evaluate(() => new Promise<number>((resolve) => {
    let frames = 0
    const t0 = performance.now()
    const step = () => (++frames, performance.now() - t0 < 1000 ? requestAnimationFrame(step) : resolve(frames))
    requestAnimationFrame(step)
  }))
  expect(fps, 'frames rendered in one second').toBeGreaterThan(10)

  // A screenshot for Strava with the S key.
  await page.keyboard.press('s')
  await expect(page.getByText('Screenshot taken')).toBeVisible()

  // End it: Esc asks, Enter confirms.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'End ride?' })).toBeVisible()
  await expect(page.getByText("Demo rides aren't saved to your history.")).toBeVisible()
  await page.keyboard.press('Enter')

  // Summary: real numbers from the ride.
  await expect(page.getByRole('heading', { name: 'Ride complete' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save demo FIT file' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Upload to Strava' })).toHaveCount(0)
  const stat = (label: string) => page.locator('.stat', { hasText: label })
  await expect(stat('Moving time')).not.toContainText('00:00')
  expect(Number(await stat('Avg power').locator('.stat-value').textContent().then((t) => t?.match(/\d+/)?.[0]))).toBeGreaterThan(50)
  await expect(page.getByText('Demo ride, not saved to your history')).toBeVisible()

  // The screenshot waits on the summary, to be saved and added to the activity in Strava.
  const shots = page.locator('.summary-card', { has: page.getByRole('heading', { name: 'Screenshots' }) }).locator('img')
  await expect(shots).toHaveCount(1)
  expect(await shots.evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth))).toBeGreaterThan(500)

  // Demo rides stay out of the history file.
  const rides = await readFile(path.join(userData, 'rides.json'), 'utf8').catch(() => '[]')
  expect(JSON.parse(rides)).toEqual([])
})

test('GPX import lets the rider select a continuous section without adding the gap', async () => {
  const skipSetup = page.getByRole('button', { name: 'Skip setup' })
  const home = page.getByRole('link', { name: 'Home', exact: true })
  await expect(skipSetup.or(home)).toBeVisible()
  if (await skipSetup.isVisible()) await skipSetup.click()
  else await home.click()
  await page.getByRole('button', { name: 'Import a route…' }).click()
  const xml = '<gpx><trk><name>Test road</name>' + [0, 0.1].map((lon) =>
    `<trkseg><trkpt lat="0" lon="${lon}"><ele>10</ele></trkpt><trkpt lat="0" lon="${lon + 0.01}"><ele>10</ele></trkpt></trkseg>`,
  ).join('') + '</trk></gpx>'
  await page.locator('input[type=file]').setInputFiles({ name: 'test.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(xml) })
  const modal = page.getByRole('dialog', { name: 'Import a route' })
  await expect(modal.getByText('This file contains 2 separate sections.', { exact: false })).toBeVisible()
  await modal.getByRole('button', { name: /Section 2.*1.11 km/ }).click()
  await expect(modal).toBeHidden()
  const preview = page.getByRole('complementary', { name: 'Selected route' })
  await expect(preview.getByRole('heading', { name: 'Test road · Section 2' })).toBeVisible()
  await expect(preview.getByText(/1.1 km/).first()).toBeVisible()
})

/** The ride clock in the HUD (mm:ss or h:mm:ss) in seconds. */
async function rideSeconds(p: Page): Promise<number> {
  const text = (await p.locator('.hud-top-item', { hasText: 'Time' }).locator('.hud-value').textContent()) ?? '0:00'
  return text.split(':').reduce((acc, n) => acc * 60 + Number(n), 0)
}
