// Starts Electron for `npm run dev`. Extra arguments are passed on to Electron.
//
// On macOS, Electron must not be a child of the terminal: macOS holds the terminal app
// responsible for the child's Bluetooth use, and since the terminal declares no Bluetooth
// usage description, it kills Electron (SIGABRT) the moment `requestDevice()` scans.
// Launching through LaunchServices (`open`) makes Electron.app its own responsible
// process, so macOS asks for Bluetooth permission instead. Its output comes back through
// a FIFO; `open -W` exits when the app does, so `concurrently -k` still stops Vite.
import { spawn, spawnSync } from 'node:child_process'
import { createReadStream, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectDir = path.resolve(import.meta.dirname, '..')
const electronBin = createRequire(import.meta.url)('electron') // path to the Electron binary
const devUrl = 'http://localhost:5173'
const extraArgs = process.argv.slice(2)

if (process.platform !== 'darwin') {
  const child = spawn(electronBin, [projectDir, ...extraArgs], {
    stdio: 'inherit',
    env: { ...process.env, VITE_DEV_SERVER_URL: devUrl },
  })
  child.on('exit', (code) => process.exit(code ?? 0))
} else {
  const appBundle = electronBin.slice(0, electronBin.indexOf('.app/') + 4)
  const dir = mkdtempSync(path.join(tmpdir(), 'spinroad-dev-'))
  const fifo = path.join(dir, 'out')
  spawnSync('mkfifo', [fifo])
  createReadStream(fifo).pipe(process.stdout)

  const open = spawn('open', [
    '-W', '-n', '-a', appBundle,
    '--env', `VITE_DEV_SERVER_URL=${devUrl}`,
    '--stdout', fifo, '--stderr', fifo,
    '--args', projectDir, ...extraArgs,
  ], { stdio: 'inherit' })

  // Killing `open` does not stop the app it launched: quit Electron ourselves.
  const quit = () => {
    spawnSync('pkill', ['-f', `${appBundle}/Contents/MacOS/Electron ${projectDir}`])
    rmSync(dir, { recursive: true, force: true })
    process.exit(0)
  }
  process.on('SIGINT', quit)
  process.on('SIGTERM', quit)
  open.on('exit', quit)
}
