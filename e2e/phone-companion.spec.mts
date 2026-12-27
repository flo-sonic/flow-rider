import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createNodeServer } from '../server/node.mjs'

test('browse the catalogue and pair into private Mac history on a phone-sized screen', async () => {
  const userData = await mkdtemp(path.join(tmpdir(), 'switchback-phone-'))
  const now = Math.floor(Date.now() / 1000)
  await writeFile(path.join(userData, 'rides.json'), JSON.stringify([{
    id: 'ride-1', startedAt: now, routeName: "Alpe d'Huez", ftpW: 250,
    summary: { movingTimeS: 3415, distanceM: 13870, elevationGainM: 1014, avgPower: 220, normalizedPower: 231, avgHeartRate: 143 },
    zones: {
      timeS: [0, 0, 3415, 0, 0, 0, 0], distanceM: [0, 0, 13870, 0, 0, 0, 0], gainM: [0, 0, 1014, 0, 0, 0, 0],
    },
    training: {
      id: 'rehearsal', name: 'Climb rehearsal', completed: true, ftpW: 250,
      efforts: [{ label: 'Interval 1', durationS: 300, targetW: 225, avgPower: 220, avgHeartRate: 143 }],
    },
    chapters: {
      revision: 'test-course', conditions: 'Calm', splits: [{ label: 'Bend 16', distanceM: 3000, elapsedS: 650, avgPowerW: 220, powerCoverage: 1 }],
    },
  }, {
    id: 'ride-2', startedAt: now - 14 * 86400, routeName: 'Richmond Park',
    summary: { movingTimeS: 1700, distanceM: 10810, elevationGainM: 90, avgPower: 175, normalizedPower: 180 },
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
    await phone.emulateMedia({ colorScheme: 'dark' })
    await phone.getByRole('heading', { name: "Alpe d'Huez", exact: true }).first().waitFor()
    const manifestLink = phone.locator('link[rel="manifest"]')
    const manifestResponse = await fetch(await manifestLink.evaluate((link: HTMLLinkElement) => link.href))
    expect(manifestResponse.headers.get('content-type')).toContain('application/manifest+json')
    const manifest = await manifestResponse.json() as { icons: { src: string; sizes: string }[] }
    expect(manifest.icons.map(({ sizes }) => sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']))
    const touchIcon = phone.locator('link[rel="apple-touch-icon"]')
    await expect(touchIcon).toHaveAttribute('sizes', '180x180')
    const touchIconUrl = await touchIcon.evaluate((link: HTMLLinkElement) => link.href)
    for (const { src, sizes } of [{ src: touchIconUrl, sizes: '180x180' }, ...manifest.icons]) {
      const response = await fetch(new URL(src, origin))
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe('image/png')
      const png = Buffer.from(await response.arrayBuffer())
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(sizes)
    }
    await expect(phone.locator('.route-card')).toHaveCount(13)
    const routeCardBackground = await phone.locator('.route-card').first().evaluate((card) => getComputedStyle(card).backgroundColor)
    const headerBackground = await phone.locator('.top').evaluate((header) => getComputedStyle(header).backgroundColor)
    await expect(phone.locator('.route-card img[srcset*="1920w"]')).toHaveCount(13)
    await expect.poll(() => phone.locator('.hero img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await phone.evaluate(() => innerWidth))
    await phone.locator('.hero').click()
    const map = phone.getByRole('img', { name: "Map of Alpe d'Huez" })
    await expect(map).toBeVisible()
    await expect(map.locator('.route-map-hairpin text').first()).toHaveText('21')
    await expect(map.locator('.route-map-summit')).toBeVisible()
    await expect(phone.locator('.detail-photo')).toBeVisible()
    await expect(phone.getByRole('img', { name: 'Elevation profile' })).toBeVisible()
    await phone.getByRole('link', { name: 'All routes' }).click()
    for (const [id, name] of [
      ['nurburgring', 'Nürburgring'],
      ['mosel', 'Mosel Cycle Path'],
      ['paris-roubaix', 'Paris–Roubaix Finale'],
    ]) {
      await phone.locator(`a[href="#routes/${id}"]`).click()
      await expect(phone.getByRole('heading', { name, exact: true })).toBeVisible()
      await expect(phone.getByRole('img', { name: `Map of ${name}` })).toBeVisible()
      await expect(phone.getByRole('img', { name: 'Elevation profile' })).toBeVisible()
      await expect.poll(() => phone.locator('.detail-photo').evaluate((photo: HTMLImageElement) => photo.naturalWidth)).toBeGreaterThan(0)
      await expect(phone.getByRole('link', { name: 'Try this route in the 3D demo' })).toHaveAttribute('href', new RegExp(`route=${id}$`))
      await phone.getByRole('link', { name: 'All routes' }).click()
    }
    await phone.getByRole('searchbox', { name: 'Search routes' }).fill('calobra')
    await expect(phone.locator('.route-card')).toHaveCount(1)
    await expect.poll(() => phone.locator('.route-card img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    await phone.getByRole('link', { name: 'Training', exact: true }).click()
    const catalogue = await (await fetch(origin + '/catalogue.json')).json()
    await expect(phone.locator('.workout-card')).toHaveCount(catalogue.workouts.length)
    const ramp = phone.locator('.workout-card', { hasText: 'Ramp FTP Test' })
    const rampColors = await ramp.locator('polygon').evaluateAll((bars) => bars.map((bar) => getComputedStyle(bar).fill))
    expect(new Set(rampColors).size).toBeGreaterThan(3)
    await ramp.click()
    await expect(phone.getByRole('heading', { name: 'Intervals', exact: true })).toBeVisible()
    expect(await phone.locator('.interval-zone').evaluateAll((dots) =>
      dots.map((dot) => getComputedStyle(dot).backgroundColor))).toEqual(rampColors)
    expect(await phone.locator('.workout-chart polygon').evaluateAll((bars) =>
      bars.map((bar) => getComputedStyle(bar).fill))).toEqual(rampColors)
    await phone.getByRole('link', { name: 'All training', exact: false }).click()
    await phone.getByLabel('Duration').selectOption('long')
    await expect.poll(() => phone.locator('.workout-card').count()).toBeLessThan(catalogue.workouts.length)
    await phone.getByRole('link', { name: /2 × 20 min Threshold/ }).click()
    const intervals = phone.locator('.rows li')
    await expect(intervals).toHaveCount(5)
    const columnEnds = await intervals.evaluateAll((rows) => rows.map((row) =>
      Array.from(row.children).slice(1).map((cell) => {
        const content = document.createRange()
        content.selectNodeContents(cell)
        return content.getBoundingClientRect().right
      })))
    for (const ends of columnEnds) expect(ends).toEqual(columnEnds[0])
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await phone.evaluate(() => innerWidth))
    await phone.getByRole('link', { name: 'History', exact: true }).click()
    await expect(phone.getByRole('heading', { name: 'Pair your phone' })).toBeVisible()
    await expect(phone.locator('.pair-form')).toHaveCSS('background-color', routeCardBackground)
    await expect(phone.locator('.top')).toHaveCSS('background-color', headerBackground)

    await desktop.getByRole('button', { name: 'Skip setup' }).click()
    await desktop.evaluate(() => localStorage.setItem('spinroad.routes', JSON.stringify([{
      id: 'my-import', name: 'My rehearsal route', subtitle: 'GPX import',
      waypoints: [{ lat: 45, lon: 6, elevationM: 500 }, { lat: 45.01, lon: 6, elevationM: 550 }],
    }])))
    await desktop.reload()
    await desktop.getByRole('link', { name: 'Training', exact: true }).click()
    const macRamp = desktop.locator('.workout-card', { hasText: 'Ramp FTP Test' })
    await expect(macRamp).toBeVisible()
    expect(await macRamp.locator('polygon').evaluateAll((bars) =>
      bars.map((bar) => getComputedStyle(bar).fill))).toEqual(rampColors)
    await desktop.getByRole('link', { name: 'History', exact: true }).click()
    await desktop.getByRole('button', { name: 'Set a weekly goal' }).click()
    await desktop.getByLabel('Goal type').selectOption('distance')
    await desktop.getByLabel('Weekly target').fill('30')
    await desktop.getByRole('button', { name: 'Save', exact: true }).click()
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
    await expect(phone.getByRole('heading', { name: 'Last 12 weeks' })).toBeVisible()
    await expect(desktop.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(phone.locator('.progress-card').first()).toHaveCSS('background-color', routeCardBackground)
    await desktop.getByRole('link', { name: 'History', exact: true }).click()
    await expect(desktop.getByRole('heading', { name: 'Fitness and form' })).toBeVisible()
    for (const selector of ['.weekly-goal-value', '.progress-caption', '.fitness-stats', '.week-title', '.history-alltime']) {
      const expected = await desktop.locator(selector).first().textContent()
      await expect(phone.locator(selector).first()).toHaveText(expected!)
    }
    await expect(phone.locator('.ride-list .ride-row')).toHaveCount(2)
    await expect(phone.locator('.weekly-goal-legend')).toContainText('Z3')
    await expect(phone.locator('.week-gap')).toBeVisible()
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await phone.evaluate(() => innerWidth))
    await phone.getByRole('button', { name: 'Climbing', exact: true }).click()
    await expect(phone.getByRole('button', { name: 'Climbing', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await phone.getByRole('searchbox', { name: 'Search rides' }).fill('rehearsal')
    await expect(phone.locator('.ride-row')).toHaveCount(1)
    await phone.getByRole('link', { name: "Alpe d'Huez", exact: false }).click()
    await expect(phone.getByRole('heading', { name: 'Climb chapters' })).toHaveCount(0)
    await expect(phone.locator('.effort-table')).toContainText('220 W')
    await expect(phone.locator('.effort-table')).not.toContainText('143 bpm')
    await phone.reload()
    await expect(phone.locator('.effort-table')).toContainText('220 W')
    await expect(phone.locator('.detail-card').first()).toHaveCSS('background-color', routeCardBackground)
    await desktop.getByRole('link', { name: 'Settings', exact: true }).click()
    await phone.getByRole('link', { name: 'Routes', exact: true }).click()
    await expect(phone.locator('.route-card')).toHaveCount(13)
    await desktop.getByRole('checkbox', { name: 'Include my imported routes', exact: false }).check()
    await expect.poll(async () => {
      const data = await phone.evaluate(async () => (await fetch('/v1/phone/history')).json())
      return data.snapshot?.routes.map((route: { name: string }) => route.name)
    }).toEqual(['My rehearsal route'])
    await phone.reload()
    await expect(phone.locator('.route-card')).toHaveCount(14)

    await desktop.getByRole('link', { name: 'History', exact: true }).click()
    const alpe = desktop.locator('.ride-row', { hasText: "Alpe d'Huez" })
    await alpe.getByRole('button', { name: 'Delete ride' }).click()
    await alpe.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect.poll(async () => {
      const data = await phone.evaluate(async () => (await fetch('/v1/phone/history')).json())
      return data.snapshot?.rides.map((ride: { id: string }) => ride.id)
    }).toEqual(['ride-2'])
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
