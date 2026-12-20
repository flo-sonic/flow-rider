import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

test('target time uses automatic pacing conditions and starts an interactive demo', async () => {
  const userData = await mkdtemp(path.join(tmpdir(), 'switchback-pacing-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, SPINROAD_USER_DATA: userData, VITE_DEV_SERVER_URL: '' } })
  try {
    const page = await app.firstWindow()
    await page.route('https://api.open-meteo.com/**', (route) => route.abort())
    await page.getByRole('button', { name: 'Skip setup' }).click()
    await page.getByRole('radio', { name: 'Target time' }).click()
    await expect(page.getByText('Wind unavailable.', { exact: false })).toBeVisible()
    await expect(page.getByLabel('Wind for this plan')).toHaveCount(0)
    await expect(page.getByLabel('Maximum target (W)')).toHaveCount(0)
    await expect(page.getByText('Estimated finish', { exact: false })).toBeVisible()
    const interactive = page.getByRole('button', { name: 'I set the power', exact: false })
    const target = page.getByLabel('Target time (minutes, m:ss or h:mm:ss)')
    await expect(interactive).toBeEnabled()
    await target.fill('25:00:00')
    await expect(page.getByText('Enter a target time up to 24 hours.')).toBeVisible()
    await expect(interactive).toBeDisabled()
    await target.fill('1')
    await expect(interactive).toBeDisabled()
    await page.getByRole('button', { name: 'Use the estimated finish' }).click()
    await interactive.click()
    await expect(page.locator('canvas.world-canvas')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('progressbar', { name: 'Loading the ride' })).toBeHidden({ timeout: 45_000 })
    await page.keyboard.press('d')
    const debug = page.locator('.debug-overlay')
    await expect(debug).toContainText('mock (interactive)')
    await page.keyboard.press('ArrowUp')
    await expect(debug).toContainText('160 W /')
  } finally {
    await app.close()
    await rm(userData, { recursive: true, force: true })
  }
})
