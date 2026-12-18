import type { Waypoint } from './RouteBuilder'

export interface GpxSection {
  name: string | null
  waypoints: Waypoint[]
}

export interface ParsedGpx {
  name: string | null
  sections: GpxSection[]
}

const prefix = '(?:[\\w.-]+:)?'
const tag = (name: string) => prefix + name

function elements(text: string, name: string) {
  const pattern = tag(name)
  return [...text.matchAll(new RegExp(`<${pattern}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</${pattern}\\s*>)`, 'g'))]
}

const attr = (attrs: string, name: string) => {
  const m = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']+)["']`))
  return m?.[1].trim() ? Number(m[1]) : NaN
}

const unescape = (s: string) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim()

function readPoints(text: string, pointTag: string): Waypoint[] {
  const points: Waypoint[] = []
  for (const [, attrs, content] of elements(text, pointTag)) {
    const lat = attr(attrs, 'lat')
    const lon = attr(attrs, 'lon')
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) {
      throw new Error('The GPX file contains a point with invalid coordinates')
    }
    const last = points.at(-1)
    if (last?.lat === lat && last.lon === lon) continue
    const elevation = elements(content ?? '', 'ele')[0]?.[2]?.trim()
    const elevationM = elevation ? Number(elevation) : NaN
    points.push(Number.isFinite(elevationM) ? { lat, lon, elevationM } : { lat, lon })
  }
  return points
}

function readName(text: string): string | null {
  return unescape(elements(text, 'name')[0]?.[2] ?? '') || null
}

/** Preserve every track segment and route as a separate continuous section. */
export function parseGpx(text: string): ParsedGpx {
  const gpx = elements(text.replace(/<!--[\s\S]*?-->/g, ''), 'gpx')[0]?.[2]
  if (gpx === undefined) throw new Error("This doesn't look like a GPX file")
  const sections: GpxSection[] = []
  const tracks = elements(gpx, 'trk')
  for (const [, , content = ''] of tracks) {
    const name = readName(content)
    const segments = elements(content, 'trkseg')
    for (const segment of segments.length ? segments.map((segment) => segment[2] ?? '') : [content]) {
      const waypoints = readPoints(segment, 'trkpt')
      if (waypoints.length > 1) sections.push({ name, waypoints })
    }
  }
  for (const [, , content = ''] of elements(gpx, 'rte')) {
    const waypoints = readPoints(content, 'rtept')
    if (waypoints.length > 1) sections.push({ name: readName(content), waypoints })
  }
  if (!sections.length) throw new Error('The GPX file has no track or route with at least two distinct points')
  return { name: sections[0].name ?? readName(elements(gpx, 'metadata')[0]?.[2] ?? '') ?? readName(gpx), sections }
}
