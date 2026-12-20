// Context bridge: the only surface the renderer has into the main process.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('bridge', {
  onBleDevices: (cb) => {
    const listener = (_e, devices) => cb(devices)
    ipcRenderer.on('ble:devices', listener)
    return () => ipcRenderer.removeListener('ble:devices', listener)
  },
  selectBleDevice: (deviceId) => ipcRenderer.send('ble:select', deviceId),
  bleUserGesture: () => ipcRenderer.invoke('ble:user-gesture'),
  saveFit: (bytes, defaultName) => ipcRenderer.invoke('fit:save', bytes, defaultName),
  saveVideo: (bytes, defaultName) => ipcRenderer.invoke('video:save', bytes, defaultName),
  captureScreen: () => ipcRenderer.invoke('screen:capture'),
  saveScreenshots: (jpegs, baseName) => ipcRenderer.invoke('screenshots:save', jpegs, baseName),
  revealFile: (filePath) => ipcRenderer.invoke('file:reveal', filePath),
  keepAwake: (on) => ipcRenderer.invoke('power:keep-awake', on),
  loadSettings: () => ipcRenderer.invoke('settings:load'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  loadRides: () => ipcRenderer.invoke('rides:load'),
  saveRides: (rides) => ipcRenderer.invoke('rides:save', rides),
  cacheRead: (key) => ipcRenderer.invoke('cache:read', key),
  cacheWrite: (key, text) => ipcRenderer.invoke('cache:write', key, text),
  landCoverBlock: (name, col, row) => ipcRenderer.invoke('landcover:block', name, col, row),
  stravaStatus: () => ipcRenderer.invoke('strava:status'),
  stravaConnect: (clientId, clientSecret) => ipcRenderer.invoke('strava:connect', clientId, clientSecret),
  stravaDisconnect: () => ipcRenderer.invoke('strava:disconnect'),
  stravaUpload: (bytes, meta) => ipcRenderer.invoke('strava:upload', bytes, meta),
  stravaExploreSegments: (boxes) => ipcRenderer.invoke('strava:explore-segments', boxes),
  stravaKnownSegments: (bounds, ids) => ipcRenderer.invoke('strava:known-segments', bounds, ids),
  stravaSegmentRecords: (ids) => ipcRenderer.invoke('strava:segment-records', ids),
  openStravaActivity: (activityId) => ipcRenderer.invoke('strava:open-activity', activityId),
  phoneStatus: () => ipcRenderer.invoke('phone:status'),
  phonePair: () => ipcRenderer.invoke('phone:pair'),
  phoneIncludeRoutes: (enabled) => ipcRenderer.invoke('phone:include-routes', enabled),
  phoneSync: (snapshot) => ipcRenderer.invoke('phone:sync', snapshot),
  phoneDisable: () => ipcRenderer.invoke('phone:disable'),
  friendsStatus: () => ipcRenderer.invoke('friends:status'),
  friendsJoin: (server, name, invite) => ipcRenderer.invoke('friends:join', server, name, invite),
  friendsLeave: () => ipcRenderer.invoke('friends:leave'),
  friendsSubmit: (routeKey, ride) => ipcRenderer.invoke('friends:submit', routeKey, ride),
  friendsLeaderboard: (routeKey) => ipcRenderer.invoke('friends:leaderboard', routeKey),
  friendsGhost: (routeKey, riderId) => ipcRenderer.invoke('friends:ghost', routeKey, riderId),
  ttsVoices: () => ipcRenderer.invoke('tts:voices'),
  ttsRender: (text, voice, rate) => ipcRenderer.invoke('tts:render', text, voice, rate),
})
