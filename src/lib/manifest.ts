import type { Bounds, FloodManifest } from '../types'

function isBounds(value: unknown): value is Bounds {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value.every((coordinate) => typeof coordinate === 'number')
  )
}

export function parseManifest(value: unknown): FloodManifest {
  if (!value || typeof value !== 'object') {
    throw new Error('The flood-map manifest is not an object.')
  }

  const manifest = value as Partial<FloodManifest>
  if (
    !manifest.area ||
    !isBounds(manifest.area.bounds) ||
    !Array.isArray(manifest.area.center) ||
    manifest.area.center.length !== 2
  ) {
    throw new Error('The manifest is missing a valid map area.')
  }
  if (!Array.isArray(manifest.dates) || manifest.dates.length === 0) {
    throw new Error('The manifest does not contain any flood-map dates.')
  }
  if (!manifest.legends?.siena || !manifest.legends.viirs) {
    throw new Error('The manifest is missing product legends.')
  }

  for (const entry of manifest.dates) {
    if (
      typeof entry.date !== 'string' ||
      !entry.siena?.url ||
      !entry.viirs?.url ||
      !entry.siena.previewUrl ||
      !entry.viirs.previewUrl ||
      !isBounds(entry.siena.bounds) ||
      !isBounds(entry.viirs.bounds)
    ) {
      throw new Error(`Invalid data entry for ${entry.date || 'unknown date'}.`)
    }
  }

  return manifest as FloodManifest
}

export async function loadManifest(signal?: AbortSignal): Promise<FloodManifest> {
  const url = new URL('data/manifest.json', document.baseURI)
  const response = await fetch(url, { signal, cache: 'no-store' })
  if (!response.ok) {
    throw new Error(`Could not load map data (HTTP ${response.status}).`)
  }
  return parseManifest(await response.json())
}
