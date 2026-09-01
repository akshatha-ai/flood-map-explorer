import type { CatalogHealth } from '../types'
import {
  CATALOG_STALE_AFTER_MS,
  presentCatalogHealth,
} from './catalog-health'

const now = Date.parse('2026-09-01T12:00:00Z')

function health(lastSuccessfulUpdate: string): CatalogHealth {
  return {
    status: 'healthy',
    checkedAt: '2026-09-01T12:00:00Z',
    lastSuccessfulUpdate,
  }
}

describe('catalog health presentation', () => {
  it('reports the age of a recent successful update', () => {
    expect(
      presentCatalogHealth(health('2026-09-01T10:00:00Z'), now),
    ).toMatchObject({
      status: 'healthy',
      label: 'Data updated · 2 hours ago',
    })
  })

  it('marks a nominally healthy catalog stale after the fixed threshold', () => {
    const result = presentCatalogHealth(
      health(new Date(now - CATALOG_STALE_AFTER_MS - 1).toISOString()),
      now,
    )
    expect(result.status).toBe('stale')
    expect(result.label).toMatch(/^Data stale/)
  })

  it('treats a missing update timestamp as stale', () => {
    expect(presentCatalogHealth(health('unknown'), now)).toMatchObject({
      status: 'stale',
      label: 'Data stale · at an unknown time',
    })
  })
})
