import { describe, it, expect } from 'vitest'
// @ts-expect-error ingestion scripts are native JavaScript
import { retainDates, attachNational } from './national-catalog.mjs'
it('retains exactly 14 UTC days plus the pinned study day', () => {
  const dates = [
    '2026-01-14',
    '2026-09-03',
    '2026-09-04',
    '2026-09-17',
    '2026-09-18',
  ]
  expect(retainDates(dates, new Date('2026-09-17T23:59:59Z'))).toEqual([
    '2026-01-14',
    '2026-09-04',
    '2026-09-17',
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
      new Date('2026-09-17'),
    )
    expect(result.events[0].dates.map((d: { date: string }) => d.date)).toEqual(
      ['2026-01-14', '2026-09-17'],
    )
  })
})
