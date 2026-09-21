import { expect, it } from 'vitest'
// @ts-expect-error native publication module
import {
  ownedRevisionPath,
  retiredObjects,
  retirementCandidates,
} from './rolling-publication.mjs'
const base = 'https://example.org/derived'
const revision = 'a'.repeat(24)
const url = (date: string, file = 'scene.tif') =>
  `${base}/national/${date}/revisions/${revision}/${file}`
const catalog = (urls: string[]) => ({
  events: [
    {
      dates: [
        {
          observations: {
            sar: { layers: urls.map((url) => ({ kind: 'cog', url })) },
          },
        },
      ],
    },
  ],
})
it('never retires permanent cases, foreign URLs or non-revision objects', () => {
  for (const u of [
    url('2026-01-14'),
    base + '/events/yukon-2026/a.tif',
    base + '/national/2026-09-19/scene.tif',
    url('2026-09-19').replace('example.org', 'other.org'),
  ])
    expect(ownedRevisionPath(u, base)).toBeNull()
})
it('retires only unreferenced files and protects a shared live manifest', () => {
  const retired = retiredObjects(
    catalog([
      url('2026-09-19', 'a.tif'),
      url('2026-09-19', 'b.tif'),
      url('2026-01-14'),
    ]),
    catalog([url('2026-09-19', 'b.tif'), url('2026-01-14')]),
    base,
  )
  expect(retired).toEqual([`national/2026-09-19/revisions/${revision}/a.tif`])
})
it('retires the manifest only when all of a revision is unreferenced', () => {
  expect(
    retiredObjects(catalog([url('2026-09-19')]), catalog([]), base),
  ).toHaveLength(2)
})

it('remembers expired revisions removed by another catalog writer without touching live or pinned assets', () => {
  const relative = (u: string) => u.slice(base.length + 1)
  const old = relative(url('2026-09-10'))
  const oldManifest = relative(url('2026-09-10', 'manifest.json'))
  const current = catalog([url('2026-09-19')])
  expect(
    retirementCandidates(
      current,
      current,
      [
        old,
        oldManifest,
        relative(url('2026-09-19')),
        relative(url('2026-09-19', 'manifest.json')),
        relative(url('2026-01-14')),
        '../events/seattle.tif',
      ],
      base,
    ),
  ).toEqual([oldManifest, old].sort())
})
