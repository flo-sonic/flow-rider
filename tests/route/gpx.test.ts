import { describe, expect, it } from 'vitest'
import { haversineM } from '../../src/route/RouteBuilder'
import { parseGpx } from '../../src/route/GPXParser'

const gpx = (body: string) => `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`

describe('parseGpx', () => {
  it('reads track points with elevation and the track name', () => {
    const r = parseGpx(gpx(`
      <metadata><name>Export</name></metadata>
      <trk><name>Col &amp; Lake</name><trkseg>
        <trkpt lat="45.1" lon="6.1"><ele>700.5</ele><time>2026-01-01T00:00:00Z</time></trkpt>
        <trkpt lon="6.2" lat="45.2"><ele>710</ele></trkpt>
        <trkpt lat='45.3' lon='6.3'><ele>720</ele></trkpt>
      </trkseg></trk>`))
    expect(r.name).toBe('Col & Lake')
    expect(r.sections[0].waypoints).toEqual([
      { lat: 45.1, lon: 6.1, elevationM: 700.5 },
      { lat: 45.2, lon: 6.2, elevationM: 710 },
      { lat: 45.3, lon: 6.3, elevationM: 720 },
    ])
  })

  it('falls back to route points and leaves missing elevation empty', () => {
    const r = parseGpx(gpx('<rte><rtept lat="1" lon="2"/><rtept lat="1.1" lon="2.1"></rtept></rte>'))
    expect(r.name).toBeNull()
    expect(r.sections[0].waypoints).toEqual([{ lat: 1, lon: 2 }, { lat: 1.1, lon: 2.1 }])
  })

  it('drops repeated points and rejects files without a usable track', () => {
    const r = parseGpx(gpx('<trk><trkseg><trkpt lat="1" lon="2"/><trkpt lat="1" lon="2"/><trkpt lat="1.1" lon="2"/></trkseg></trk>'))
    expect(r.sections[0].waypoints).toHaveLength(2)
    expect(() => parseGpx(gpx('<wpt lat="1" lon="2"/>'))).toThrow(/no track/)
    expect(() => parseGpx('{"not": "gpx"}')).toThrow(/GPX/)
  })

  it('keeps disconnected track segments and separate tracks apart', () => {
    const points = (a: number, b: number) => `<trkseg><trkpt lat="0" lon="${a}"/><trkpt lat="0" lon="${b}"/></trkseg>`
    const { sections } = parseGpx(gpx(
      `<trk><name>Test road</name>${points(0, 0.01)}${points(0.1, 0.11)}</trk><trk>${points(0.2, 0.21)}</trk>`,
    ))
    expect(sections.map((s) => s.waypoints.map((w) => w.lon))).toEqual([[0, 0.01], [0.1, 0.11], [0.2, 0.21]])
    for (const { waypoints } of sections) expect(haversineM(waypoints[0], waypoints[1])).toBeCloseTo(1111.95, 1)
  })

  it('keeps route entries apart and accepts namespace prefixes', () => {
    const { sections } = parseGpx('<g:gpx xmlns:g="http://www.topografix.com/GPX/1/1">' +
      '<g:rte><g:rtept lat="1" lon="2"/><g:rtept lat="1.1" lon="2.1"/></g:rte>' +
      '<g:rte><g:rtept lat="3" lon="4"/><g:rtept lat="3.1" lon="4.1"/></g:rte></g:gpx>')
    expect(sections.map((s) => s.waypoints.map((p) => p.lat))).toEqual([[1, 1.1], [3, 3.1]])
    expect(() => parseGpx(gpx('<rte><rtept lat="91" lon="2"/><rtept lat="1" lon="2"/></rte>'))).toThrow(/invalid coordinates/)
  })
})
