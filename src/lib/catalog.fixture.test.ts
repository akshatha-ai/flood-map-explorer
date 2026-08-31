import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseCatalog } from './manifest'

describe('published launch catalog', () => {
  it('contains the source-linked Nepal event and paired acquisition gap', async () => {
    const catalog = parseCatalog(
      JSON.parse(
        await readFile(
          resolve(process.cwd(), 'public/data/catalog.json'),
          'utf8',
        ),
      ),
    )
    const nepal = catalog.events.find(
      (event) => event.id === 'gdacs-fl-1104124',
    )
    expect(nepal?.source).toBe('GDACS')
    expect(nepal?.sourceUrl).toContain('eventid=1104124')
    expect(nepal?.news[0]?.url).toMatch(/^https:\/\//)
    expect(nepal?.caveat).toContain('VIIRS pixels are coarse')

    const comparison = nepal?.dates.find(
      (entry) => entry.date === '2026-08-29',
    )
    expect(comparison?.observations.sar?.provider).toBe('gfm')
    expect(comparison?.observations.viirs?.provider).toBe('viirs')
    const gap =
      new Date(comparison!.observations.sar!.acquiredAt!).getTime() -
      new Date(comparison!.observations.viirs!.acquiredAt!).getTime()
    expect(gap).toBeGreaterThan(48 * 60 * 60 * 1000)
  })
})
