import { classLabel, classColor, evidenceStatus } from './raster-evidence'
import { project } from './cog-layer'
import { fromFile } from 'geotiff'
import { readFileSync } from 'node:fs'

describe('native raster evidence', () => {
  it('keeps unknown and weather-obscured classes distinct from dry ground', () => {
    for (const value of [0, 1, 255])
      expect(evidenceStatus('viirs', value)).toBe('missing')
    for (const value of [20, 27, 30, 38, 50])
      expect(evidenceStatus('viirs', value)).toBe('obscured')
    expect(classLabel('viirs', 150)).toContain('50%')
    expect(classColor('viirs', 30)[3]).toBe(255)
    expect(classColor('sar', 255)[3]).toBe(0)
    expect(classLabel('sar', 3)).toMatch(/flood/i)
  })
  it('projects control points accurately and rejects unsupported CRSs', () => {
    const [x, y] = project(32610, -123, 0)
    expect(x).toBeCloseTo(500000, 4)
    expect(y).toBeCloseTo(0, 4)
    const [e, n] = project(32610, -121.4944, 38.5816)
    expect(e).toBeGreaterThan(631000)
    expect(e).toBeLessThan(632000)
    expect(n).toBeGreaterThan(4271000)
    expect(n).toBeLessThan(4272000)
    expect(() => project(9999, 0, 0)).toThrow('Unsupported')
  })
  it('decodes the shipped native COG and its ungeoreferenced overviews', async () => {
    const m = JSON.parse(
      readFileSync('public/data/national/2026-01-14/manifest.json', 'utf8'),
    )
    const tiff = await fromFile('public/' + m.sources.sar[0].url)
    try {
      const base = await tiff.getImage(),
        overview = await tiff.getImage(1)
      expect(() => overview.getOrigin()).toThrow('affine transformation')
      expect(overview.getResolution(base)[0]).toBeCloseTo(60, 0)
      expect(base.getOrigin().every(Number.isFinite)).toBe(true)
      const pixel = await overview.readRasters({
        window: [0, 0, 1, 1],
        samples: [0],
        interleave: true,
      })
      expect(pixel).toHaveLength(1)
    } finally {
      await tiff.close()
    }
  })
})

it('uses the declared source encoding instead of silently changing class meanings', () => {
  expect(evidenceStatus('sar', 2)).toBe('unclassified')
  expect(evidenceStatus('sar', 2, 'siena-rgb-flood-2')).toBe('observed')
  expect(classColor('sar', 2, 'siena-rgb-flood-2')).toEqual(classColor('sar', 3))
  expect(classLabel('viirs', 130)).toContain('30%')
  expect(classLabel('viirs', 30)).toMatch(/cloud/i)
})
