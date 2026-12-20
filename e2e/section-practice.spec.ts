import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

test('finishes at a custom section boundary and repeats as a fresh ride', async () => {
  const userData = await mkdtemp(path.join(tmpdir(), 'switchback-section-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, SPINROAD_USER_DATA: userData, VITE_DEV_SERVER_URL: '' } })
  try {
    const page = await app.firstWindow()
    await page.getByRole('button', { name: 'Skip setup' }).click()
    const sectionPicker = page.getByText('Practice a section', { exact: true })
    await expect(sectionPicker).toHaveCSS('appearance', 'none')
    await sectionPicker.click()
    await expect(page.getByLabel('Start (km)')).toHaveValue('0.000')
    await expect(page.getByRole('button', { name: 'Select final 4 km' })).toHaveCount(0)
    await page.getByLabel('Start (km)').fill('0')
    await page.getByLabel('Finish (km)').fill('0.12')
    await page.getByRole('button', { name: 'Start demo section' }).click()
    await expect(page.getByText('to section finish', { exact: false })).toBeVisible({ timeout: 45_000 })
    await expect(page.getByRole('heading', { name: 'Ride complete' })).toBeVisible({ timeout: 40_000 })
    await expect(page.getByRole('heading', { name: 'Section practice' })).toBeVisible()
    await expect(page.locator('.stat', { hasText: 'Distance' })).toContainText('0.12')
    await page.getByRole('button', { name: 'Ride this section again' }).click()
    await expect(page.getByText('to section finish', { exact: false })).toBeVisible({ timeout: 45_000 })
    await expect(page.getByRole('heading', { name: 'Ride complete' })).toBeHidden()
  } finally {
    await app.close()
    await rm(userData, { recursive: true, force: true })
  }
})
