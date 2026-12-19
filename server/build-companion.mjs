import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = path.dirname(fileURLToPath(import.meta.url))
const dist = path.join(root, 'dist')

// Build compact previews from the same catalogue the desktop renderer uses. Full geometry
// stays in the desktop app and the 3D demo.
const compiled = await build({
  configFile: false, root, logLevel: 'warn',
  build: { ssr: 'companion/catalogue.ts', write: false },
})
const module = compiled.output.find((file) => file.type === 'chunk' && file.isEntry)
if (!module) throw new Error('Companion catalogue did not build')
const { catalogue } = await import('data:text/javascript;base64,' + Buffer.from(module.code).toString('base64'))

await build({
  configFile: false, root: path.join(root, 'companion'),
  build: { outDir: dist, emptyOutDir: true },
})
await writeFile(path.join(dist, 'catalogue.json'), JSON.stringify(catalogue))
await mkdir(path.join(dist, 'assets'), { recursive: true })
for (const name of ['alpe', 'flanders', 'richmond', 'stelvio']) {
  await copyFile(path.join(root, '../src/assets/checkpoints', name + '.jpg'), path.join(dist, 'assets', `checkpoint-${name}.jpg`))
}
await copyFile(path.join(root, '../src/assets/switchback-icon.svg'), path.join(dist, 'assets/switchback.svg'))
