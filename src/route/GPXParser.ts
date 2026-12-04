import type { Waypoint } from './RouteBuilder'

export interface ParsedGpx { name: string | null; waypoints: Waypoint[] }

const attr = (attrs: string, name: string) => {
  const m = attrs.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`))
  return m ? Number(m[1]) : NaN
}

const unescape = (s: string) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim()

/**
 * Track points (or, without a track, route points) of a GPX file, with elevation where the
 * file has it. Plain text matching instead of an XML parser, so it also runs outside a browser.
 */
export function parseGpx(text: string): ParsedGpx {
  if (!/<gpx[\s>]/i.test(text)) throw new Error("This doesn't look like a GPX file")
  const points = (tag: string) => {
    const out: Waypoint[] = []
    const re = new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g')
    for (const m of text.matchAll(re)) {
      const lat = attr(m[1], 'lat')
      const lon = attr(m[1], 'lon')
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
      const ele = m[2]?.match(/<ele>\s*([-\d.eE+]+)\s*<\/ele>/)
      const elevationM = ele ? Number(ele[1]) : undefined
      out.push(Number.isFinite(elevationM) ? { lat, lon, elevationM } : { lat, lon })
    }
    return out
  }
  let waypoints = points('trkpt')
  if (waypoints.length < 2) waypoints = points('rtept')
  if (waypoints.length < 2) throw new Error('The GPX file has no track or route with at least two points')
  // Drop repeated points (paused recordings), which would give zero-length segments.
  waypoints = waypoints.filter((w, i) => i === 0 || w.lat !== waypoints[i - 1].lat || w.lon !== waypoints[i - 1].lon)
  const name = text.match(/<(?:trk|rte)\b[^>]*>[\s\S]*?<name>([\s\S]*?)<\/name>/)?.[1] ?? text.match(/<name>([\s\S]*?)<\/name>/)?.[1]
  return { name: name ? unescape(name) || null : null, waypoints }
}
