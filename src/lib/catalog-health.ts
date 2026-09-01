import type { CatalogHealth } from '../types'

export const CATALOG_STALE_AFTER_MS = 12 * 60 * 60 * 1000

function ageLabel(ageMs: number) {
  const hours = Math.floor(ageMs / (60 * 60 * 1000))
  if (hours < 1) return 'less than 1 hour ago'
  if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.floor(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

export function presentCatalogHealth(
  health: CatalogHealth,
  now = Date.now(),
) {
  const lastSuccessfulUpdate = Date.parse(health.lastSuccessfulUpdate)
  const hasValidTimestamp = Number.isFinite(lastSuccessfulUpdate)
  const ageMs = hasValidTimestamp
    ? Math.max(0, now - lastSuccessfulUpdate)
    : Number.POSITIVE_INFINITY
  const status =
    ageMs > CATALOG_STALE_AFTER_MS ? ('stale' as const) : health.status
  const updated = hasValidTimestamp ? ageLabel(ageMs) : 'at an unknown time'
  const prefix =
    status === 'stale'
      ? 'Data stale'
      : status === 'degraded'
        ? 'Feeds degraded'
        : 'Data updated'

  return {
    status,
    label: `${prefix} · ${updated}`,
    title: health.message
      ? `${health.message} Last successful update: ${health.lastSuccessfulUpdate}.`
      : `Last successful update: ${health.lastSuccessfulUpdate}.`,
  }
}
