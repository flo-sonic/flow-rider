import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createNodeServer } from '../server/node.mjs'

test('browse the catalogue and pair into private Mac history on a phone-sized screen', async () => {
  const userData = await mkdtemp(path.join(tmpdir(), 'switchback-phone-'))
  await writeFile(path.join(userData, 'rides.json'), JSON.stringify([{
    id: 'ride-1', startedAt: Math.floor(Date.now() / 1000), routeName: "Alpe d'Huez",
    summary: { movingTimeS: 3415, distanceM: 13870, elevationGainM: 1014, avgPower: 220, normalizedPower: 231 },
    chapters: {
      revision: 'test-course', conditions: 'Calm', splits: [{ label: 'Bend 16', distanceM: 3000, elapsedS: 650, avgPowerW: 220, powerCoverage: 1 }],
    },
  }]))
  const server = createNodeServer({ dbUrl: ':memory:', inviteCode: 'mac phone test invitation' })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const origin = `http://127.0.0.1:${typeof address === 'object' && address?.port}`
  const app = await electron.launch({ args: ['.'], env: { ...process.env, SPINROAD_USER_DATA: userData, VITE_DEV_SERVER_URL: '' } })
  try {
    const desktop = await app.firstWindow()
    const [phone] = await Promise.all([
      app.waitForEvent('window'),
      app.evaluate(({ BrowserWindow }, url) => {
        const window = new BrowserWindow({ width: 390, height: 844, webPreferences: { sandbox: true } })
        return window.loadURL(url)
      }, origin),
    ])
    await phone.getByRole('heading', { name: "Alpe d'Huez", exact: true }).first().waitFor()
    await expect(phone.locator('.route-card')).toHaveCount(10)
    await expect(phone.locator('.route-card img[srcset*="1920w"]')).toHaveCount(10)
    await expect.poll(() => phone.locator('.hero img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await phone.evaluate(() => innerWidth))
    await phone.getByRole('searchbox', { name: 'Search routes' }).fill('calobra')
    await expect(phone.locator('.route-card')).toHaveCount(1)
    await expect.poll(() => phone.locator('.route-card img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    await phone.getByRole('link', { name: 'Training', exact: true }).click()
    const catalogue = await (await fetch(origin + '/catalogue.json')).json()
    await expect(phone.locator('.workout-card')).toHaveCount(catalogue.workouts.length)
    await phone.getByLabel('Duration').selectOption('long')
    await expect.poll(() => phone.locator('.workout-card').count()).toBeLessThan(catalogue.workouts.length)
    await phone.getByRole('link', { name: 'History', exact: true }).click()
    await expect(phone.getByRole('heading', { name: 'Pair your phone' })).toBeVisible()

    await desktop.getByRole('button', { name: 'Skip setup' }).click()
    await desktop.evaluate(() => localStorage.setItem('spinroad.routes', JSON.stringify([{
      id: 'my-import', name: 'My rehearsal route', subtitle: 'GPX import',
      waypoints: [{ lat: 45, lon: 6, elevationM: 500 }, { lat: 45.01, lon: 6, elevationM: 550 }],
    }])))
    await desktop.reload()
    await desktop.getByRole('link', { name: 'Settings', exact: true }).click()
    const friends = desktop.locator('.settings-section', { has: desktop.getByRole('heading', { name: 'Friends leaderboard' }) })
    await friends.getByLabel('Server').fill(origin)
    await friends.getByLabel('Your name').fill('Companion tester')
    await friends.getByLabel('Invite code').fill('mac phone test invitation')
    await friends.getByRole('button', { name: 'Join', exact: true }).click()
    await desktop.getByRole('button', { name: 'Enable sync and pair phone' }).click()
    await expect(desktop.getByText('Last synced', { exact: false })).toBeVisible()
    const code = await desktop.getByLabel('Pairing code', { exact: false }).inputValue()
    await phone.getByLabel('Pairing code').fill(code)
    await phone.getByRole('button', { name: 'Pair phone', exact: true }).click()
    await expect(phone.getByRole('heading', { name: 'This week' })).toBeVisible()
    await phone.getByRole('link', { name: "Alpe d'Huez", exact: false }).click()
    await expect(phone.getByText('Bend 16')).toBeVisible()
    await expect(phone.getByText('220 W')).toBeVisible()
    await phone.reload()
    await expect(phone.getByText('Bend 16')).toBeVisible()
    await phone.getByRole('link', { name: 'Routes', exact: true }).click()
    await expect(phone.locator('.route-card')).toHaveCount(10)
    await desktop.getByRole('checkbox', { name: 'Include my imported routes', exact: false }).check()
    await expect.poll(async () => {
      const data = await phone.evaluate(async () => (await fetch('/v1/phone/history')).json())
      return data.snapshot?.routes.map((route: { name: string }) => route.name)
    }).toEqual(['My rehearsal route'])
    await phone.reload()
    await expect(phone.locator('.route-card')).toHaveCount(11)

    await desktop.getByRole('link', { name: 'History', exact: true }).click()
    await desktop.getByRole('button', { name: 'Delete ride' }).click()
    await desktop.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect.poll(async () => {
      const data = await phone.evaluate(async () => (await fetch('/v1/phone/history')).json())
      return data.snapshot?.rides.length
    }).toBe(0)
    await desktop.getByRole('link', { name: 'Settings', exact: true }).click()
    await desktop.getByRole('button', { name: 'Stop syncing' }).click()
    await desktop.getByRole('button', { name: 'Stop sync and remove phone history' }).click()
    await expect(desktop.getByRole('button', { name: 'Enable sync and pair phone' })).toBeVisible()
    await phone.reload()
    await phone.getByRole('link', { name: 'History', exact: true }).click()
    await expect(phone.getByRole('heading', { name: 'Pair your phone' })).toBeVisible()
  } finally {
    await app.close()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(userData, { recursive: true, force: true })
  }
})
