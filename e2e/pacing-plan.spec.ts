import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

test('the packaged renderer calculates a capped plan and handles unavailable wind', async () => {
  const userData = await mkdtemp(path.join(tmpdir(), 'switchback-pacing-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, SPINROAD_USER_DATA: userData, VITE_DEV_SERVER_URL: '' } })
  try {
    const page = await app.firstWindow()
    await page.route('https://api.open-meteo.com/**', (route) => route.abort())
    await page.getByRole('button', { name: 'Skip setup' }).click()
    await page.getByRole('radio', { name: 'Power budget' }).click()
    await expect(page.getByText('Wind unavailable.', { exact: false })).toBeVisible()
    await page.getByLabel('Wind for this plan').selectOption('calm')
    await page.getByLabel('Maximum target (W)').fill('175')
    await page.getByLabel('Base power (W)').fill('170')
    await expect(page.getByText('Estimated finish', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start demo ride' })).toBeEnabled()
    await page.getByRole('radio', { name: 'Target time' }).click()
    await page.getByLabel('Target time (minutes, m:ss or h:mm:ss)').fill('1')
    await expect(page.getByRole('button', { name: 'Start demo ride' })).toBeDisabled()
    await page.getByRole('button', { name: 'Use the estimated finish' }).click()
    await expect(page.getByRole('button', { name: 'Start demo ride' })).toBeEnabled()
  } finally {
    await app.close()
    await rm(userData, { recursive: true, force: true })
  }
})
