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
const { catalogue, PHOTO_WIDTHS } = await import('data:text/javascript;base64,' + Buffer.from(module.code).toString('base64'))

await build({
  configFile: false, root: path.join(root, 'companion'),
  resolve: { dedupe: ['react', 'react-dom'] },
  build: { outDir: dist, emptyOutDir: true },
})
await writeFile(path.join(dist, 'catalogue.json'), JSON.stringify(catalogue))
await mkdir(path.join(dist, 'assets'), { recursive: true })
for (const { id } of catalogue.routes) {
  for (const width of PHOTO_WIDTHS) {
    const file = `route-${id}-${width}.webp`
    await copyFile(path.join(root, 'companion/route-photos', file), path.join(dist, 'assets', file))
  }
}
await copyFile(path.join(root, '../src/assets/switchback-icon.svg'), path.join(dist, 'assets/switchback.svg'))
