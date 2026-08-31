import { parseManifest } from './manifest'

const validManifest = {
  generatedAt: '2026-08-31T00:00:00Z',
  area: {
    name: 'Seattle',
    center: [47.6, -122.3],
    bounds: [-123.5, 46.5, -121, 49],
  },
  dates: [
    {
      date: '2025-12-14',
      eventLabel: 'Early event',
      siena: {
        product: 'SIENA',
        resolutionMeters: 30,
        filename: 'siena.tif',
        url: 'https://example.com/siena.tif',
        previewUrl: 'data/previews/siena.png',
        bounds: [-123, 47, -121, 49],
        acquiredAt: '2025-12-14T14:13:24Z',
      },
      viirs: {
        product: 'VIIRS',
        resolutionMeters: 375,
        filename: 'viirs.tif',
        url: 'https://example.com/viirs.tif',
        previewUrl: 'data/previews/viirs.png',
        bounds: [-135, 45, -120, 60],
        acquiredAt: '2025-12-14T18:21:32Z',
      },
    },
  ],
  legends: {
    siena: [{ label: 'Flood', color: '#f00', value: '3' }],
    viirs: [{ label: 'Flood', color: '#f00', value: '100–200' }],
  },
}

describe('parseManifest', () => {
  it('accepts a complete manifest', () => {
    expect(parseManifest(validManifest).dates[0].date).toBe('2025-12-14')
  })

  it('rejects invalid geographic bounds', () => {
    expect(() =>
      parseManifest({
        ...validManifest,
        area: { ...validManifest.area, bounds: [-123, 47] },
      }),
    ).toThrow('valid map area')
  })

  it('rejects entries without both source URLs', () => {
    const invalid = structuredClone(validManifest)
    invalid.dates[0].viirs.url = ''
    expect(() => parseManifest(invalid)).toThrow('Invalid data entry')
  })
})
