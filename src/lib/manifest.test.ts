import { parseCatalog } from './manifest'

const observation = {
  id: 'event-1-sar-2026-08-29',
  product: 'sar',
  provider: 'gfm',
  label: 'Copernicus GFM',
  resolutionMeters: 20,
  status: 'available',
  bounds: [84.5, 26.8, 85.9, 28.6],
  acquiredAt: '2026-08-29T00:27:16Z',
  sourceUrl: 'https://example.com/source.tif',
  sourceOwned: false,
  layers: [
    {
      kind: 'tilejson',
      url: 'https://example.com/tilejson.json',
    },
  ],
  legend: [{ label: 'Flood', color: '#f00', value: '1' }],
}

const validCatalog = {
  schemaVersion: 1,
  generatedAt: '2026-08-31T00:00:00Z',
  health: {
    status: 'healthy',
    checkedAt: '2026-08-31T00:00:00Z',
    lastSuccessfulUpdate: '2026-08-31T00:00:00Z',
  },
  events: [
    {
      id: 'event-1',
      name: 'Example flood',
      country: 'United States',
      region: 'Rasuwa',
      status: 'active',
      severity: 'orange',
      source: 'GDACS',
      sourceUrl: 'https://example.com/event',
      updatedAt: '2026-08-31T00:00:00Z',
      startDate: '2026-08-26',
      bounds: [84.5, 26.8, 85.9, 28.6],
      center: [27.9, 85.3],
      zoom: 8,
      summary: 'Example summary',
      caveat: 'Example caveat',
      zones: [
        {
          id: 'zone-1',
          name: 'Rasuwa',
          description: 'Example zone',
          center: [28.1, 85.3],
          zoom: 10,
        },
      ],
      dates: [
        {
          date: '2026-08-29',
          label: 'Latest radar',
          observations: { sar: observation },
        },
      ],
      news: [
        {
          id: 'news-1',
          title: 'Official update',
          source: 'GDACS',
          url: 'https://example.com/report',
          publishedAt: '2026-08-31T00:00:00Z',
          kind: 'official',
        },
      ],
    },
  ],
}

describe('parseCatalog', () => {
  it('accepts a complete U.S. event catalog', () => {
    expect(parseCatalog(validCatalog).events[0].country).toBe('United States')
  })

  it('rejects a catalog with no U.S. events', () => {
    const foreign = structuredClone(validCatalog)
    foreign.events[0].country = 'Nepal'
    expect(() => parseCatalog(foreign)).toThrow('any U.S. events')
  })

  it('rejects duplicate event identifiers', () => {
    expect(() =>
      parseCatalog({
        ...validCatalog,
        events: [...validCatalog.events, validCatalog.events[0]],
      }),
    ).toThrow('invalid or duplicate event')
  })

  it('rejects unsafe provider URLs', () => {
    const invalid = structuredClone(validCatalog)
    invalid.events[0].dates[0].observations.sar.sourceUrl =
      'javascript:alert(1)'
    expect(() => parseCatalog(invalid)).toThrow('invalid or duplicate event')
  })
})
