import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { routeFingerprint } from '../src/route/fingerprint'
import { buildRoute } from '../src/route/RouteBuilder'

test('plans a fixed finish and loads road progress from saved activities', async () => {
  const userData = await mkdtemp(path.join(tmpdir(), 'switchback-planner-'))
  const route = JSON.parse(await readFile('src/route/presets/richmond-park.json', 'utf8'))
  const points = buildRoute(route.points)
  const lengthM = points.at(-1)!.distanceFromStartM
  const endM = lengthM - 40
  await writeFile(path.join(userData, 'rides.json'), JSON.stringify([{
    id: 'richmond-outing',
    startedAt: 1_767_225_600,
    routeName: route.name,
    summary: { movingTimeS: 1500, distanceM: endM },
    routeProgress: { routeId: route.id, fingerprint: await routeFingerprint(points), lengthM, startM: 0, endM },
  }]))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, SPINROAD_USER_DATA: userData, VITE_DEV_SERVER_URL: '' } })
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Skip setup' }).click()
    await page.getByText('Plan a ride by time', { exact: true }).click()
    await expect(page.getByText(/Pick a route below/)).toHaveCount(0)
    for (const label of ['Time available (min)', 'Steady power (W)']) {
      const field = page.getByRole('spinbutton', { name: label })
      await field.focus()
      await expect(field).toHaveCSS('appearance', 'textfield')
    }
    const planner = page.locator('.ride-planner')
    await expect(planner.getByText('40 min of riding at 150 W, with 5 min in reserve.')).toBeVisible()
    await expect(planner.getByRole('button', { name: 'Saved position' })).toBeVisible()
    await page.getByRole('spinbutton', { name: 'Time available (min)' }).fill('4')
    await expect(planner.getByText('Enter a time from 5 to 360 min.')).toBeVisible()
    await planner.getByRole('button', { name: '45', exact: true }).click()
    await expect(page.getByRole('spinbutton', { name: 'Time available (min)' })).toHaveValue('45')
    await page.locator('.route-card', { hasText: "Alpe d'Huez" }).click()
    const preview = page.getByRole('complementary', { name: 'Selected route' })
    await expect(preview.getByText('Bend 14 · about 39 min')).toBeVisible()
    await planner.getByRole('button', { name: 'To the finish' }).click()
    await expect(preview.getByText(/Route finish · about 40 min/)).toBeVisible()

    await page.getByRole('button', { name: 'View saved position on Richmond Park' }).click()
    await page.getByText('Show road covered').click()
    await expect(preview.getByRole('img', { name: /Map of Richmond Park, with the stretches/ })).toBeVisible()
    await expect(preview.getByRole('button', { name: /^Demo from 10\./ })).toBeVisible()
    await planner.getByRole('button', { name: 'Saved position' }).click()
    await expect(preview.getByText('Route finish · about 1 min')).toBeVisible()
    await preview.getByRole('button', { name: 'Start planned demo' }).click()
    await expect(page.getByText('to planned finish', { exact: false })).toBeVisible({ timeout: 45_000 })
    await expect(page.getByRole('heading', { name: 'Reached your planned finish' })).toBeVisible({ timeout: 40_000 })
    await expect(page.locator('.stat', { hasText: 'Distance' })).toContainText('0.04')
    await expect(page.getByText(/Demo ride, not saved/)).toBeVisible()
  } finally {
    await app.close()
    await rm(userData, { recursive: true, force: true })
  }
})
