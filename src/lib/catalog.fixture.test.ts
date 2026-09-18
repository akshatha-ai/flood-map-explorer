import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseCatalog } from './manifest'

describe('U.S. catalog and national day', () => {
  it('preserves Seattle and Yukon while publishing every selected source with provenance', async () => {
    const read = async (path: string) =>
      JSON.parse(await readFile(resolve(process.cwd(), path), 'utf8'))
    const catalog = parseCatalog(await read('public/data/catalog.json'))
    expect(catalog.events.every((e) => e.country === 'United States')).toBe(
      true,
    )
    for (const id of ['seattle-2025', 'yukon-2026'])
      expect(catalog.events.some((e) => e.id === id)).toBe(true)
    expect(
      catalog.events
        .find((e) => e.id === 'yukon-2026')!
        .dates.map((d) => d.date),
    ).toEqual(['2026-06-23', '2026-06-24', '2026-06-25'])
    const day = catalog.events
      .find((e) => e.id === 'us-daily')!
      .dates.find((d) => d.date === '2026-01-14')!
    const manifest = await read('public/data/national/2026-01-14/manifest.json')
    for (const product of ['sar', 'viirs'] as const) {
      const layers = day.observations[product]!.layers
      expect(layers).toHaveLength(product === 'sar' ? 68 : 22)
      expect(layers.map((s) => s.sourceFile).sort()).toEqual(
        manifest.sources[product]
          .map((s: { sourceFile: string }) => s.sourceFile)
          .sort(),
      )
      expect(
        layers.every(
          (s) =>
            s.kind === 'cog' &&
            s.crs &&
            s.noData === (product === 'sar' ? 255 : 1) &&
            s.acquiredAt?.startsWith('2026-01-14'),
        ),
      ).toBe(true)
      for (const source of manifest.sources[product]) {
        expect(source.losslessVerified).toBe(true)
        expect(source.sourceSha256).toMatch(/^[a-f0-9]{64}$/)
        expect(
          Object.values(source.classCounts).reduce(
            (sum: number, n) => sum + Number(n),
            0,
          ),
        ).toBe(source.width * source.height)
      }
    }
    expect(
      manifest.statistics.viirs.cogBytes /
        manifest.statistics.viirs.sourceBytes,
    ).toBeLessThan(0.1)
  })
})
