import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

test('Home keeps the primary action visible and filters Training with the keyboard', async () => {
  const userData = await mkdtemp(path.join(tmpdir(), 'switchback-home-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, SPINROAD_USER_DATA: userData, VITE_DEV_SERVER_URL: '' } })
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Skip setup' }).click()
    for (const [width, height] of [[1280, 720], [1440, 847]]) {
      await app.evaluate(({ BrowserWindow }, bounds) => BrowserWindow.getAllWindows()[0].setContentSize(...bounds), [width, height] as [number, number])
      await expect(page.getByRole('button', { name: 'Start demo ride' })).toBeInViewport({ ratio: 1 })
    }
    await page.locator('.route-card', { hasText: "Alpe d'Huez" }).click()
    await expect(page.getByText('Alpe d’Huez · 7.0 km')).toBeVisible()
    const training = page.getByRole('link', { name: 'Training', exact: true })
    await training.focus()
    await page.keyboard.press('Enter')
    const duration = page.getByLabel('Workout duration')
    await expect(duration).toHaveValue('0')
    const cards = page.locator('.workout-card')
    await expect(cards.first()).toBeVisible()
    const count = await cards.count()
    await duration.selectOption('3')
    await expect(duration).toHaveValue('3')
    await expect.poll(() => cards.count()).toBeLessThan(count)
    await duration.selectOption('0')
    await expect(cards).toHaveCount(count)
  } finally {
    await app.close()
    await rm(userData, { recursive: true, force: true })
  }
})
