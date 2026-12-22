import { parseArgs } from 'node:util'
import { readFileSync } from 'node:fs'

const args = parseArgs({ options: { route: { type: 'string' }, world: { type: 'string' }, stations: { type: 'string' } }, strict: false, allowPositionals: true })
export const routeId = args.values.route ?? 'stelvio'
export const worldMode = args.values.world ?? 'current'
if (!['current', 'candidate', 'legacy'].includes(worldMode)) throw Error('Use --world current, candidate or legacy')
const route = JSON.parse(readFileSync(`src/route/presets/${routeId}.json`))
export const routeName = route.name
const plans = JSON.parse(readFileSync('src/world/environment/previews.json'))
const radians=n=>n*Math.PI/180
const length=route.points.slice(1).reduce((sum,p,i)=>{const a=route.points[i],x=radians(p.lat-a.lat),y=radians(p.lon-a.lon);return sum+12742017.6*Math.asin(Math.sqrt(Math.sin(x/2)**2+Math.cos(radians(a.lat))*Math.cos(radians(p.lat))*Math.sin(y/2)**2))},0)
export const plan = plans[routeId] ?? [0.02,0.3,0.6,0.9].map((t,i)=>({m:Math.round(t*length),label:['Start','Lower section','Middle section','Upper section'][i]}))
export const positional = args.positionals
export const selected = args.values.stations?.split(',').map(Number)
if (selected?.some(n => !Number.isFinite(n) || n < 0)) throw Error('Invalid stations')
/** Change only a disposable audit build. Route inputs and user settings stay on disk. */
export function worldTransform(code, id) {
  if (id.endsWith('/world/environment/profiles.json') && (worldMode !== 'current' || process.argv.includes('--asset-baseline'))) {
    const data = JSON.parse(code)
    if (worldMode !== 'current') data.routes[routeId].enabled = worldMode === 'candidate'
    if (process.argv.includes('--asset-baseline')) {
      const style = data.styles[data.routes[routeId].style]
      style.surfaceReliefM = 0
      Object.assign(style.assets, { closeConiferM: 0, scannedRocks: false, groundDetail: false, groundColour: false, shoulderBlend: 0 })
      if (routeId === 'alpe-dhuez') style.assets.broadleafViews = false
      if (routeId === 'richmond-park') data.routes[routeId].enabled = false
    }
    return JSON.stringify(data)
  }
  // Match AA and shadow configuration for performance-mode comparisons with legacy.
  if (id.endsWith('/ui/RideScreen.tsx') && process.argv.includes('--performance'))
    return code.replace('!!landscape && SettingsStore.getState().landscapePerformance', 'SettingsStore.getState().landscapePerformance')
}
