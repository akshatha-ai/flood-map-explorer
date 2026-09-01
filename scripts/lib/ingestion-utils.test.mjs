import { describe, expect, it } from 'vitest'
import { normalizeObservationTimestamps } from './ingestion-utils.mjs'

describe('observation timestamp normalization', () => {
  it('converts provider offsets to catalog ISO timestamps', () => {
    expect(
      normalizeObservationTimestamps({
        id: 'gfm-example',
        acquiredAt: '2026-08-31T12:30:00+02:00',
        periodEnd: '2026-08-31T14:00:00+02:00',
      }),
    ).toMatchObject({
      id: 'gfm-example',
      acquiredAt: '2026-08-31T10:30:00.000Z',
      periodEnd: '2026-08-31T12:00:00.000Z',
    })
  })

  it('uses null instead of publishing malformed provider timestamps', () => {
    expect(
      normalizeObservationTimestamps({
        id: 'gfm-example',
        acquiredAt: 'not-a-timestamp',
      }),
    ).toEqual({
      id: 'gfm-example',
      acquiredAt: null,
    })
  })
})
