import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

test('Home keeps demo actions secondary and filters Training with the keyboard', async () => {
  const userData = await mkdtemp(path.join(tmpdir(), 'switchback-home-'))
  await writeFile(path.join(userData, 'rides.json'), JSON.stringify([{
    id: 'completed-alpe', startedAt: 1_767_225_600, routeName: "Alpe d'Huez",
    summary: { movingTimeS: 3415, distanceM: 13870, elevationGainM: 1014 },
    ghost: { routeLengthM: 13870, stepS: 3415, distanceM: [0, 13870] },
  }]))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, SPINROAD_USER_DATA: userData, VITE_DEV_SERVER_URL: '' } })
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Skip setup' }).click()
    for (const [width, height] of [[1280, 720], [1440, 847]]) {
      await app.evaluate(({ BrowserWindow }, bounds) => BrowserWindow.getAllWindows()[0].setContentSize(...bounds), [width, height] as [number, number])
      await expect(page.getByRole('button', { name: 'Start demo ride' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Scripted intervals' })).toHaveClass(/secondary-button/)
      await expect(page.getByRole('button', { name: 'I set the power', exact: false })).toBeEnabled()
    }
    await page.locator('.route-card', { hasText: "Alpe d'Huez" }).click()
    const preview = page.getByRole('complementary', { name: 'Selected route' })
    await expect(preview.locator('.preview-profile')).toBeVisible()
    await expect(preview.locator('img')).toHaveCount(0)
    await expect(preview.getByText('Climb chapters')).toHaveCount(0)
    await expect(preview.getByRole('radio', { name: 'Power budget' })).toHaveCount(0)
    await expect(preview.getByLabel('Ride to race')).toHaveValue('completed-alpe')
    await expect(page.getByRole('heading', { name: 'Last completed route' })).toHaveCount(0)
    const training = page.getByRole('link', { name: 'Training', exact: true })
    await training.focus()
    await page.keyboard.press('Enter')
    const duration = page.getByLabel('Workout duration')
    await expect(duration).toHaveValue('0')
    await expect(duration).toHaveCSS('appearance', 'none')
    const cards = page.locator('.workout-card')
    await expect(cards.first()).toBeVisible()
    const count = await cards.count()
    await duration.selectOption('3')
    await expect(duration).toHaveValue('3')
    await expect.poll(() => cards.count()).toBeLessThan(count)
    await duration.selectOption('0')
    await expect(cards).toHaveCount(count)
    await page.getByRole('button', { name: /Choose a route/ }).click()
    await page.locator('.route-card', { hasText: "Alpe d'Huez" }).click()
    await expect(preview.getByText('Alpe d’Huez · 7.0 km')).toBeVisible()
  } finally {
    await app.close()
    await rm(userData, { recursive: true, force: true })
  }
})
