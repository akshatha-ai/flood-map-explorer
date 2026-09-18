import type {
  Bounds,
  FloodCatalog,
  FloodEvent,
  Observation,
  ProductKey,
} from '../types'

function isBounds(value: unknown): value is Bounds {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value.every((coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate))
  )
}

function isCenter(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate))
  )
}

function isSafeUrl(value: unknown) {
  if (typeof value !== 'string' || value.length === 0) return false
  if (value.startsWith('data/')) return true
  try {
    const url = new URL(value)
    return url.protocol === 'https:'
  } catch {
    return false
  }
}

function isObservation(value: unknown, product: ProductKey): value is Observation {
  if (!value || typeof value !== 'object') return false
  const observation = value as Partial<Observation>
  return (
    observation.product === product &&
    typeof observation.id === 'string' &&
    typeof observation.label === 'string' &&
    typeof observation.resolutionMeters === 'number' &&
    isBounds(observation.bounds) &&
    isSafeUrl(observation.sourceUrl) &&
    Array.isArray(observation.layers) &&
    observation.layers.every(
      (layer) =>
        (layer.kind === 'image' || layer.kind === 'tilejson' || layer.kind === 'cog') &&
        isSafeUrl(layer.url) &&
        (!layer.bounds || isBounds(layer.bounds)) &&
        (!layer.sourceUrl || isSafeUrl(layer.sourceUrl)) &&
        (layer.kind !== 'cog' || (isBounds(layer.bounds) && typeof layer.crs === 'number' && Number.isInteger(layer.crs) &&
          (layer.crs === 4326 || layer.crs === 3857 || (layer.crs >= 32601 && layer.crs <= 32660)) &&
          Number.isFinite(layer.noData))),
    ) &&
    Array.isArray(observation.legend)
  )
}

function isEvent(value: unknown): value is FloodEvent {
  if (!value || typeof value !== 'object') return false
  const event = value as Partial<FloodEvent>
  if (
    typeof event.id !== 'string' ||
    typeof event.name !== 'string' ||
    typeof event.country !== 'string' ||
    !isBounds(event.bounds) ||
    !isCenter(event.center) ||
    !Array.isArray(event.zones) ||
    !Array.isArray(event.dates) ||
    !Array.isArray(event.news) ||
    !isSafeUrl(event.sourceUrl)
  ) {
    return false
  }
  if (
    !event.zones.every(
      (zone) =>
        typeof zone.id === 'string' &&
        typeof zone.name === 'string' &&
        isCenter(zone.center),
    ) ||
    !event.news.every(
      (item) =>
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        isSafeUrl(item.url),
    )
  ) {
    return false
  }
  return event.dates.every((entry) => {
    if (typeof entry.date !== 'string' || !entry.observations) return false
    return (['sar', 'viirs'] as ProductKey[]).every((product) => {
      const observation = entry.observations[product]
      return !observation || isObservation(observation, product)
    })
  })
}

export function parseCatalog(value: unknown): FloodCatalog {
  if (!value || typeof value !== 'object') {
    throw new Error('The flood catalog is not an object.')
  }

  const catalog = value as Partial<FloodCatalog>
  if (
    catalog.schemaVersion !== 1 ||
    typeof catalog.generatedAt !== 'string' ||
    !catalog.health ||
    typeof catalog.health.checkedAt !== 'string'
  ) {
    throw new Error('The flood catalog metadata is invalid.')
  }
  if (!Array.isArray(catalog.events) || catalog.events.length === 0) {
    throw new Error('The catalog does not contain any flood events.')
  }
  const eventIds = new Set<string>()
  for (const event of catalog.events) {
    if (!isEvent(event) || eventIds.has(event.id)) {
      throw new Error('The catalog contains an invalid or duplicate event.')
    }
    eventIds.add(event.id)
  }
  const events = catalog.events.filter(event => event.country === 'United States')
  if (!events.length) throw new Error('The catalog does not contain any U.S. events.')
  return { ...catalog, events } as FloodCatalog
}

export async function loadCatalog(signal?: AbortSignal): Promise<FloodCatalog> {
  const localUrl = new URL('data/catalog.json', document.baseURI).href
  const remoteUrl =
    import.meta.env.VITE_CATALOG_URL ||
    'https://pub-f93f7d9aa0c645bdaff6605e5c450bdd.r2.dev/derived/catalog.json'
  let remoteError = ''
  try {
    const response = await fetch(remoteUrl, { signal, cache: 'no-store' })
    if (response.ok) {
      const remote = parseCatalog(await response.json())
      // A new release's pinned national example must survive an older live catalog.
      if (!remote.events.some(event => event.id === 'us-daily')) {
        try {
          const bundled = await fetch(localUrl, { signal })
          if (bundled.ok) {
            const national = parseCatalog(await bundled.json()).events.find(event => event.id === 'us-daily')
            if (national) remote.events.push(national)
          }
        } catch (reason) { if (signal?.aborted) throw reason }
      }
      return remote
    }
    remoteError = `HTTP ${response.status}`
  } catch (reason) {
    if (signal?.aborted) throw reason
    remoteError = reason instanceof Error ? reason.message : 'network error'
  }
  const fallback = await fetch(localUrl, { signal, cache: 'no-store' })
  if (!fallback.ok) {
    throw new Error(
      `Could not load flood data (remote: ${remoteError}; local: HTTP ${fallback.status}).`,
    )
  }
  return parseCatalog(await fallback.json())
}
