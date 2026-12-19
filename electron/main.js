// Electron main process: window, Web Bluetooth device selection, FIT save, settings, ride history + cache I/O,
// Strava connection and upload.
const { app, BrowserWindow, Menu, ipcMain, dialog, session, shell, safeStorage, powerSaveBlocker } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const http = require('node:http')
const crypto = require('node:crypto')

const DEV_URL = process.env.VITE_DEV_SERVER_URL
// The app was called Spinroad. Electron names the data folder (settings, history) and the Keychain
// entry that encrypts the Strava and friends tokens after the app's name at startup, so start
// under the old name to keep them, then switch to the new one (see the ready handler).
app.setName('Spinroad')
// End-to-end tests run against a throwaway profile (settings, history, cache).
if (process.env.SPINROAD_USER_DATA) app.setPath('userData', process.env.SPINROAD_USER_DATA)
let mainWindow = null

// Electron has no built-in Bluetooth chooser. When the renderer calls
// navigator.bluetooth.requestDevice(), Chromium emits `select-bluetooth-device`
// repeatedly with the growing device list. We forward the list to the renderer's
// own picker and resolve the pending callback when the user chooses (or cancels with '').
let bluetoothCallback = null

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#0e1116',
    title: 'Switchback',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // The ride must keep counting while the window is covered or minimized (the rider
      // is still pedalling): don't throttle timers or pause the page in the background.
      backgroundThrottling: false,
    },
  })

  mainWindow.webContents.on('select-bluetooth-device', (event, devices, callback) => {
    event.preventDefault()
    bluetoothCallback = callback
    mainWindow.webContents.send(
      'ble:devices',
      devices.map((d) => ({ id: d.deviceId, name: d.deviceName || 'Unknown device' })),
    )
  })

  // If the page crashes (e.g. the GPU process dies mid-ride), load it again instead of leaving a
  // blank window: Home then offers to recover the ride. At most once a minute, so it can't loop.
  let lastReloadMs = 0
  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit' || Date.now() - lastReloadMs < 60_000) return
    lastReloadMs = Date.now()
    mainWindow.reload()
  })

  // Keep the window on the app: a new window or another page would get the preload, and with it
  // the bridge (Strava upload, file writes). https links open in the browser instead.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  const page = (url) => url.split('#')[0] // the app routes by hash
  mainWindow.webContents.on('will-navigate', (event) => {
    if (page(event.url) !== page(mainWindow.webContents.getURL())) event.preventDefault()
  })

  if (DEV_URL) loadDevServer(DEV_URL, 0)
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
}

// `npm run dev` starts Vite and Electron together; retry until Vite is listening.
function loadDevServer(url, attempt) {
  mainWindow.loadURL(url).catch(() => {
    if (attempt < 40) setTimeout(() => loadDevServer(url, attempt + 1), 250)
  })
}

ipcMain.on('ble:select', (_e, deviceId) => {
  if (bluetoothCallback) {
    bluetoothCallback(deviceId || '')
    bluetoothCallback = null
  }
})

// navigator.bluetooth.requestDevice() needs a user gesture. Reconnecting remembered devices
// happens without one, so the renderer asks us to run its pending scan with one.
ipcMain.handle('ble:user-gesture', async (e) => {
  await e.sender.executeJavaScript('window.__spinroadGesture?.()', true)
})

ipcMain.handle('fit:save', async (_e, bytes, defaultName) => {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Save ride as FIT',
    defaultPath: path.join(app.getPath('documents'), defaultName),
    filters: [{ name: 'FIT activity', extensions: ['fit'] }],
  })
  if (canceled || !filePath) return null
  await fs.writeFile(filePath, Buffer.from(bytes))
  return filePath
})

ipcMain.handle('video:save', async (_e, bytes, defaultName) => {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Save flyover video',
    defaultPath: path.join(app.getPath('videos'), defaultName),
    filters: [{ name: 'MP4 video', extensions: ['mp4'] }],
  })
  if (canceled || !filePath) return null
  await fs.writeFile(filePath, Buffer.from(bytes))
  return filePath
})

// Ride screenshots: the window as shown (3D world and HUD), at most 1920 px wide, as JPEG.
const SCREENSHOT_MAX_WIDTH = 1920
ipcMain.handle('screen:capture', async () => {
  let image = await mainWindow.webContents.capturePage()
  if (image.getSize().width > SCREENSHOT_MAX_WIDTH) image = image.resize({ width: SCREENSHOT_MAX_WIDTH, quality: 'best' })
  return new Uint8Array(image.toJPEG(90))
})

// Saves the screenshots as <baseName>-1.jpg, -2.jpg ... in a folder the athlete picks; returns the first file.
ipcMain.handle('screenshots:save', async (_e, jpegs, baseName) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Save screenshots to folder',
    buttonLabel: 'Save here',
    defaultPath: app.getPath('pictures'),
    properties: ['openDirectory', 'createDirectory'],
  })
  if (canceled || !filePaths[0]) return null
  const files = jpegs.map((_, i) => path.join(filePaths[0], `${baseName}-${i + 1}.jpg`))
  await Promise.all(jpegs.map((jpeg, i) => fs.writeFile(files[i], Buffer.from(jpeg))))
  return files[0]
})

// During a ride: no display sleep or screen saver (the rider isn't touching the Mac).
let keepAwakeId = null
ipcMain.handle('power:keep-awake', (_e, on) => {
  if (on && keepAwakeId === null) keepAwakeId = powerSaveBlocker.start('prevent-display-sleep')
  if (!on && keepAwakeId !== null) {
    powerSaveBlocker.stop(keepAwakeId)
    keepAwakeId = null
  }
})

ipcMain.handle('file:reveal', (_e, filePath) => shell.showItemInFolder(filePath))

const settingsPath = () => path.join(app.getPath('userData'), 'settings.json')

ipcMain.handle('settings:load', async () => {
  try {
    return JSON.parse(await fs.readFile(settingsPath(), 'utf8'))
  } catch {
    return null
  }
})

ipcMain.handle('settings:save', async (_e, settings) => {
  await fs.writeFile(settingsPath(), JSON.stringify(settings, null, 2))
})

// Response cache for Overpass / elevation lookups. Keys are sanitised to a flat file name.
const cachePath = (key) =>
  path.join(app.getPath('userData'), 'cache', String(key).replace(/[^a-zA-Z0-9_-]/g, '_') + '.json')

ipcMain.handle('cache:read', async (_e, key) => {
  try {
    return await fs.readFile(cachePath(key), 'utf8')
  } catch {
    return null
  }
})

// Temp file + rename: a crash mid-write (e.g. the ride-recovery snapshot) can't leave half a file.
ipcMain.handle('cache:write', async (_e, key, text) => {
  const file = cachePath(key)
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(`${file}.tmp`, text)
  await fs.rename(`${file}.tmp`, file)
})

// Land cover for imported routes' landscapes (see landcover.mjs). Compressed blocks stay on disk.
const landCoverApi = import('./landcover.mjs')
const landCoverPath = (key) => path.join(app.getPath('userData'), 'cache', 'landcover', String(key).replace(/[^a-zA-Z0-9_-]/g, '_') + '.bin')
let readLandCover = null
ipcMain.handle('landcover:block', async (_e, name, col, row) => {
  readLandCover ??= (await landCoverApi).landCoverReader(
    async (url, offset, length) => {
      const res = await fetch(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, signal: AbortSignal.timeout(30_000) })
      if (res.status === 404 || res.status === 403) return null
      if (res.status !== 206) throw new Error(`Land cover answered ${res.status}`)
      return new Uint8Array(await res.arrayBuffer())
    },
    {
      read: async (key) => { try { return new Uint8Array(await fs.readFile(landCoverPath(key))) } catch { return null } },
      write: async (key, bytes) => {
        const file = landCoverPath(key)
        await fs.mkdir(path.dirname(file), { recursive: true })
        await fs.writeFile(`${file}.tmp`, bytes)
        await fs.rename(`${file}.tmp`, file)
      },
    },
  )
  return readLandCover(String(name), Number(col), Number(row))
})

// Race radio voice: macOS renders speech to a WAV with `say`, so the renderer can play it
// through its earpiece effect. Other platforms return nothing and the renderer falls back to
// the browser's speech engine.
const { execFile } = require('node:child_process')
const os = require('node:os')

const runSay = (args) =>
  new Promise((resolve, reject) =>
    execFile('say', args, { timeout: 20_000, maxBuffer: 1 << 20 }, (err, out) => (err ? reject(err) : resolve(out))))

ipcMain.handle('tts:voices', async () => {
  if (process.platform !== 'darwin') return []
  const out = await runSay(['-v', '?'])
  return out.split('\n').flatMap((line) => {
    const m = /^(.*?)\s+([a-z]{2,3}_[A-Za-z0-9]+)\s+#/.exec(line)
    return m ? [{ name: m[1].trim(), lang: m[2] }] : []
  })
})

ipcMain.handle('tts:render', async (_e, text, voice, rate) => {
  if (process.platform !== 'darwin' || typeof text !== 'string' || text.length > 2000) return null
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spinroad-tts-'))
  try {
    const input = path.join(dir, 'line.txt')
    const output = path.join(dir, 'line.wav')
    await fs.writeFile(input, text)
    const wpm = Math.round(Math.max(100, Math.min(320, Number(rate) || 185)))
    const args = ['-r', String(wpm), '-f', input, '-o', output, '--file-format=WAVE', '--data-format=LEI16@24000']
    if (typeof voice === 'string' && voice) args.unshift('-v', voice)
    await runSay(args)
    return new Uint8Array(await fs.readFile(output))
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

// Ride history: userData/rides.json (see rides.mjs). The renderer owns the list logic.
const ridesApi = import('./rides.mjs')
const ridesPath = () => path.join(app.getPath('userData'), 'rides.json')

ipcMain.handle('rides:load', async () => (await ridesApi).readRides(ridesPath()))
ipcMain.handle('rides:save', async (_e, rides) => (await ridesApi).writeRides(ridesPath(), rides))

// ── Strava ────────────────────────────────────────────────────────────────────────────
// The athlete's own Strava API application (client ID + secret) and the OAuth tokens live
// here, encrypted with the macOS Keychain via safeStorage. The renderer never sees them: it
// can only ask for the connection status, connect, disconnect, upload and look up segments.
const stravaApi = import('./strava.mjs')
const stravaPath = () => path.join(app.getPath('userData'), 'strava.bin')

async function loadStrava() {
  try {
    return JSON.parse(safeStorage.decryptString(await fs.readFile(stravaPath())))
  } catch {
    return {}
  }
}

async function saveStrava(data) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage (Keychain) is not available')
  await fs.writeFile(stravaPath(), safeStorage.encryptString(JSON.stringify(data)))
}

const stravaStatus = (d) => ({
  configured: Boolean(d.clientId && d.clientSecret),
  clientId: d.clientId ?? '',
  connected: Boolean(d.tokens?.refreshToken),
  athlete: d.tokens?.athlete?.name ?? null,
  // Connections made before segments were added only granted uploads.
  segments: Boolean(d.tokens?.refreshToken && d.readSegments),
})

/**
 * Authorization-code flow in the athlete's own browser: a one-shot HTTP listener on
 * 127.0.0.1 (always allowed as a Strava redirect) receives the code. Resolves with the code
 * and the scopes the athlete granted.
 */
function authorizeInBrowser(api, clientId) {
  return new Promise((resolve, reject) => {
    const state = crypto.randomBytes(16).toString('hex')
    const page = (msg) => `<!doctype html><meta charset="utf-8"><title>Switchback</title>` +
      `<body style="font:16px system-ui;background:#0e0e10;color:#f2f2f5;display:grid;place-items:center;height:90vh">` +
      `<p>${msg}</p></body>`
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1')
      if (url.pathname !== '/callback') return res.writeHead(404).end()
      const ok = url.searchParams.get('state') === state && url.searchParams.get('code')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(page(ok ? 'Strava is connected. You can close this tab and return to Switchback.' : 'Strava was not connected. You can close this tab.'))
      finish(ok ? null : new Error(url.searchParams.get('error') === 'access_denied' ? 'Strava access was denied' : 'Strava sign-in failed'),
        { code: url.searchParams.get('code'), scope: url.searchParams.get('scope') })
    })
    const timer = setTimeout(() => finish(new Error('Strava sign-in timed out')), 5 * 60_000)
    let done = false
    function finish(err, value) {
      if (done) return
      done = true
      clearTimeout(timer)
      server.close()
      mainWindow?.focus()
      if (err) reject(err)
      else resolve(value)
    }
    server.on('error', (e) => finish(e))
    server.listen(0, '127.0.0.1', () => {
      const redirectUri = `http://127.0.0.1:${server.address().port}/callback`
      void shell.openExternal(api.authorizeUrl(clientId, redirectUri, state))
    })
  })
}

ipcMain.handle('strava:status', async () => stravaStatus(await loadStrava()))

ipcMain.handle('strava:connect', async (_e, clientId, clientSecret) => {
  const api = await stravaApi
  const d = await loadStrava()
  const creds = {
    clientId: String(clientId || d.clientId || '').trim(),
    clientSecret: String(clientSecret || d.clientSecret || '').trim(),
  }
  if (!/^\d+$/.test(creds.clientId)) throw new Error('The Client ID is the number shown on strava.com/settings/api')
  if (!creds.clientSecret) throw new Error('Enter the Client Secret from strava.com/settings/api')
  const { code, scope } = await authorizeInBrowser(api, creds.clientId)
  if (!api.grantedUpload(scope)) throw new Error('Switchback needs permission to upload activities. Connect again and keep that box ticked.')
  const tokens = await api.exchangeCode(fetch, creds, code)
  const data = { ...creds, tokens, readSegments: api.grantedRead(scope) }
  await saveStrava(data)
  return stravaStatus(data)
})

ipcMain.handle('strava:disconnect', async () => {
  const api = await stravaApi
  const d = await loadStrava()
  if (d.tokens?.accessToken) await api.deauthorize(fetch, d.tokens.accessToken).catch(() => {}) // best effort
  const { tokens: _dropped, readSegments: _read, ...creds } = d
  await saveStrava(creds)
  return stravaStatus(creds)
})

/** A valid access token, refreshed (and saved) when it is about to expire. */
async function stravaAccessToken(api) {
  const d = await loadStrava()
  if (!d.tokens) throw new Error('Strava is not connected')
  const tokens = await api.freshTokens(fetch, d, d.tokens)
  if (tokens !== d.tokens) await saveStrava({ ...d, tokens })
  return tokens
}

ipcMain.handle('strava:upload', async (_e, bytes, meta) => {
  const api = await stravaApi
  const tokens = await stravaAccessToken(api)
  const uploadId = await api.startUpload(fetch, tokens.accessToken, {
    bytes: Buffer.from(bytes),
    name: String(meta.name).slice(0, 255),
    description: String(meta.description ?? ''),
    externalId: String(meta.externalId),
  })
  return api.waitForActivity(fetch, tokens.accessToken, uploadId)
})

// Segment lookup: one explore call per box, one record call per matched segment. Calls run
// one after another; Strava allows about 100 per 15 minutes.
const MAX_SEGMENT_CALLS = 60

ipcMain.handle('strava:explore-segments', async (_e, boxes) => {
  const api = await stravaApi
  const { accessToken } = await stravaAccessToken(api)
  const found = new Map()
  for (const box of boxes.slice(0, MAX_SEGMENT_CALLS)) {
    if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite)) continue
    try {
      for (const seg of await api.exploreSegments(fetch, accessToken, box)) found.set(seg.id, seg)
    } catch (e) {
      // Strava refuses explore for some API applications (401 with no reason) while every
      // other read works: skip it, starred segments still come through.
      if (e.status !== 401) throw e
      console.warn('Strava segment explore refused (401); using starred segments only')
      break
    }
  }
  return [...found.values()]
})

// Segments known without explore: the athlete's starred ride segments that start and end
// inside `bounds` ([south, west, north, east]) plus the given ids (built into preset routes).
// Their shapes and records, one call per segment.
ipcMain.handle('strava:known-segments', async (_e, bounds, ids) => {
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite)) return { candidates: [], records: [] }
  const api = await stravaApi
  const { accessToken } = await stravaAccessToken(api)
  const [south, west, north, east] = bounds
  const inside = ([lat, lon]) => lat >= south && lat <= north && lon >= west && lon <= east
  const starred = (await api.starredSegments(fetch, accessToken)).filter((s) => inside(s.start) && inside(s.end)).map((s) => s.id)
  const all = [...new Set([...(Array.isArray(ids) ? ids.filter(Number.isInteger) : []), ...starred])]
  const candidates = []
  const records = []
  for (const id of all.slice(0, MAX_SEGMENT_CALLS)) {
    const d = await api.segmentDetails(fetch, accessToken, id)
    if (d.candidate) candidates.push(d.candidate)
    records.push(d.records)
  }
  return { candidates, records }
})

ipcMain.handle('strava:segment-records', async (_e, ids) => {
  const api = await stravaApi
  const { accessToken } = await stravaAccessToken(api)
  const out = []
  for (const id of ids.slice(0, MAX_SEGMENT_CALLS)) {
    if (Number.isInteger(id)) out.push(await api.segmentRecords(fetch, accessToken, id))
  }
  return out
})

ipcMain.handle('strava:open-activity', async (_e, activityId) => {
  if (/^\d+$/.test(String(activityId))) await shell.openExternal(`https://www.strava.com/activities/${activityId}`)
})

// ── Friends server ────────────────────────────────────────────────────────────────────
// Shared ghosts and per-route leaderboards on a small self-hosted server (server/). The
// server address and the rider's token live here, encrypted with the macOS Keychain; the
// renderer only sees the address and rider name.
const friendsApi = import('./friends.mjs')
const friendsPath = () => path.join(app.getPath('userData'), 'friends.bin')
async function loadFriends() {
  try {
    return JSON.parse(safeStorage.decryptString(await fs.readFile(friendsPath())))
  } catch {
    return {}
  }
}
async function saveFriends(data) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage (Keychain) is not available')
  await fs.writeFile(friendsPath(), safeStorage.encryptString(JSON.stringify(data)))
}
const friendsStatus = (d) => ({ joined: Boolean(d.token), server: d.server ?? '', name: d.rider?.name ?? null })
async function friendsSession() {
  const d = await loadFriends()
  if (!d.token) throw new Error('Join a friends server in Settings first')
  return { api: await friendsApi, base: d.server, token: d.token }
}

// Account changes and phone sync are serialized so a pending write cannot undo a revocation.
let friendsWrites = Promise.resolve()
function friendsWrite(work) {
  const write = friendsWrites.then(work, work)
  friendsWrites = write.catch(() => {})
  return write
}

ipcMain.handle('friends:status', async () => friendsStatus(await loadFriends()))
ipcMain.handle('friends:join', (_e, server, name, invite) => friendsWrite(async () => {
  const api = await friendsApi
  const base = api.serverUrl(server)
  const rider = await api.join(fetch, base, String(name ?? ''), String(invite ?? ''))
  const data = { server: base, token: rider.token, rider: { id: rider.id, name: rider.name } }
  await saveFriends(data)
  return friendsStatus(data)
}))
ipcMain.handle('friends:leave', () => friendsWrite(async () => {
  const { api, base, token } = await friendsSession()
  // Deletes the rider and their ghosts on the server; a server that no longer knows the token is fine.
  await api.leave(fetch, base, token).catch((e) => { if (e.status !== 401) throw e })
  const data = { server: base }
  await saveFriends(data)
  return friendsStatus(data)
}))
ipcMain.handle('friends:submit', async (_e, routeKey, ride) => {
  const { api, base, token } = await friendsSession()
  return api.submitGhost(fetch, base, token, String(routeKey), {
    routeName: String(ride?.routeName ?? ''), startedAt: ride?.startedAt, trace: ride?.trace,
  })
})
ipcMain.handle('friends:leaderboard', async (_e, routeKey) => {
  const { api, base, token } = await friendsSession()
  return api.leaderboard(fetch, base, token, String(routeKey))
})
ipcMain.handle('friends:ghost', async (_e, routeKey, riderId) => {
  const { api, base, token } = await friendsSession()
  return api.ghost(fetch, base, token, String(routeKey), String(riderId))
})

const phoneStatus = (data) => ({
  enabled: Boolean(data.token && data.phone),
  includeRoutes: data.phone?.includeRoutes === true,
})
ipcMain.handle('phone:status', async () => phoneStatus(await loadFriends()))
ipcMain.handle('phone:pair', () => friendsWrite(async () => {
  const data = await loadFriends()
  if (!data.token) throw new Error('Join your friends server in Settings first')
  const api = await friendsApi
  const pair = await api.createPhonePair(fetch, data.server, data.token)
  if (!data.phone) await saveFriends({ ...data, phone: { includeRoutes: false } })
  return { ...pair, server: data.server }
}))
ipcMain.handle('phone:include-routes', (_e, includeRoutes) => friendsWrite(async () => {
  const data = await loadFriends()
  if (!data.token || !data.phone) throw new Error('Enable phone history first')
  const next = { ...data, phone: { includeRoutes: includeRoutes === true } }
  await saveFriends(next)
  return phoneStatus(next)
}))
ipcMain.handle('phone:sync', (_e, snapshot) => friendsWrite(async () => {
  const data = await loadFriends()
  if (!data.token || !data.phone) return null
  const api = await friendsApi
  return api.syncPhoneHistory(fetch, data.server, data.token, {
    ...snapshot, routes: data.phone.includeRoutes ? snapshot.routes : [],
  })
}))
ipcMain.handle('phone:disable', () => friendsWrite(async () => {
  const data = await loadFriends()
  if (data.token) {
    const api = await friendsApi
    await api.disablePhoneHistory(fetch, data.server, data.token)
    const { phone, ...account } = data
    await saveFriends(account)
  }
  return { enabled: false, includeRoutes: false }
}))

app.whenReady().then(() => {
  app.setName('Switchback')
  // Electron built its default menu under the old name ("Quit Spinroad"): build it again.
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ]))
  if (app.isPackaged) {
    // Strict CSP for the shipped app (the Vite dev server needs inline scripts, so dev is exempt).
    session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
      cb({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; " +
              'connect-src https://overpass-api.de https://overpass.kumi.systems https://overpass.private.coffee https://api.open-elevation.com https://api.open-meteo.com https://s3.amazonaws.com',
          ],
        },
      })
    })
  }
  // Overpass turns browser user agents away: identify the app, as its usage policy asks.
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://overpass-api.de/*', 'https://overpass.kumi.systems/*', 'https://overpass.private.coffee/*'] },
    (details, cb) => cb({ requestHeaders: { ...details.requestHeaders, 'User-Agent': `Switchback/${app.getVersion()} (indoor cycling; road and building lookups)` } }),
  )
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
