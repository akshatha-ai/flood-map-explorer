import { describe, it, expect } from 'vitest'
// @ts-expect-error ingestion scripts are native JavaScript
import { retainDates, attachNational } from './national-catalog.mjs'
it('retains seven completed UTC days plus the pinned study day', () => {
  const dates = [
    '2026-01-14',
    '2026-09-03',
    '2026-09-10',
    '2026-09-16',
    '2026-09-17',
    '2026-09-18',
  ]
  expect(retainDates(dates, new Date('2026-09-17T23:59:59Z'))).toEqual([
    '2026-01-14',
    '2026-09-10',
    '2026-09-16',
  ])
})
describe('national ingestion continuity', () => {
  it('retains already published rolling days when only pinned files are local', async () => {
    const catalog = {
      events: [
        {
          id: 'us-daily',
          country: 'United States',
          dates: [{ date: '2026-09-17', observations: { sar: {} } }],
        },
      ],
    }
    const result = await attachNational(
      catalog,
      'public/data',
      new Date('2026-09-18'),
    )
    expect(result.events[0].dates.map((d: { date: string }) => d.date)).toEqual(
      ['2026-01-14', '2026-09-17'],
    )
  })
})

// Staging directories can survive an interrupted conversion; they are never publication evidence.
it('ignores incomplete staging and preserves Seattle and Yukon', async () => {
  const { mkdtemp, mkdir, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = await mkdtemp(join(tmpdir(), 'floodlens-'))
  try {
    await mkdir(join(dir, 'national/2026-09-19/revisions/partial'), {
      recursive: true,
    })
    const events = ['seattle-2025', 'yukon-2025'].map((id) => ({
      id,
      country: 'United States',
      dates: [],
    }))
    const result = await attachNational(
      {
        events: [
          ...events,
          {
            id: 'us-daily',
            country: 'United States',
            dates: [
              { date: '2026-01-14' },
              { date: '2026-09-19' },
              { date: '2026-09-01' },
            ],
          },
        ],
      },
      dir,
      new Date('2026-09-21'),
    )
    expect(result.events.slice(0, 2)).toEqual(events)
    expect(result.events[2].dates.map((d: { date: string }) => d.date)).toEqual(
      ['2026-01-14', '2026-09-19'],
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
