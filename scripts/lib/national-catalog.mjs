import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { SAR_LEGEND, VIIRS_LEGEND } from '../data/launch-events.mjs'
export const PINNED_DATES = ['2026-01-14']
export function retainDates(dates, now = new Date(), days = 7) {
  const end = new Date(
    Date.parse(now.toISOString().slice(0, 10) + 'T00:00:00Z') - 86400000,
  )
    .toISOString()
    .slice(0, 10)
  const start = new Date(Date.parse(end + 'T00:00:00Z') - (days - 1) * 86400000)
    .toISOString()
    .slice(0, 10)
  return dates
    .filter((d) => PINNED_DATES.includes(d) || (d >= start && d <= end))
    .sort()
}
export async function nationalEvent(dataDirectory, now = new Date()) {
  const dir = resolve(dataDirectory, 'national')
  let names
  try {
    names = await readdir(dir)
  } catch {
    return null
  }
  const dates = []
  for (const date of retainDates(
    names.filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n)),
    now,
  )) {
    let text
    try {
      text = await readFile(resolve(dir, date, 'manifest.json'), 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') continue
      throw error
    }
    const m = JSON.parse(text)
    if (m.date !== date || m.schemaVersion !== 1)
      throw new Error(`Invalid day manifest: ${date}`)
    const observations = {}
    for (const product of ['sar', 'viirs']) {
      const sources = m.sources[product]
      if (!sources?.length) throw new Error(`Missing ${product}: ${date}`)
      const base = process.env.FLOODLENS_ASSET_BASE?.replace(/\/$/, '')
      const layers = sources.map((s) =>
        Object.fromEntries(
          [
            'kind',
            'url',
            'bounds',
            'attribution',
            'crs',
            'noData',
            'acquiredAt',
            'periodEnd',
            'sourceUrl',
            'sourceFile',
            'bytes',
            'encoding',
          ]
            .filter((k) => s[k] !== undefined)
            .map((k) => [
              k,
              k === 'url' && base
                ? base + '/' + s[k].replace(/^data\//, '')
                : s[k],
            ]),
        ),
      )
      const starts = sources
          .map((s) => s.acquiredAt)
          .filter(Boolean)
          .sort(),
        ends = sources
          .map((s) => s.periodEnd)
          .filter(Boolean)
          .sort()
      observations[product] = {
        id: `us-daily-${date}-${product}`,
        product,
        provider: product === 'sar' ? 'siena' : 'viirs',
        label:
          product === 'sar'
            ? 'SIENA Sentinel-1 SAR'
            : 'NOAA/JPSS VIIRS 1-day composite',
        resolutionMeters: product === 'sar' ? 30 : 375,
        status: 'available',
        bounds: [-180, 15, 180, 75],
        acquiredAt: starts[0] ?? null,
        periodEnd: ends.at(-1) ?? null,
        sourceUrl:
          product === 'sar'
            ? sources[0].sourceUrl
            : 'https://noaa-jpss.s3.amazonaws.com/index.html#JPSS_Blended_Products/VFM_1day_GLB/TIF/' +
              date.replaceAll('-', '/') +
              '/',
        sourceOwned: false,
        layers,
        legend: product === 'sar' ? SAR_LEGEND : VIIRS_LEGEND,
        qualityNote: `${sources.length} available source files intersect the CONUS/Alaska study domains. Full source pixels and CRS are retained. Footprints can include neighboring countries or ocean; available files do not imply continuous valid coverage. Use the point inspector for individual acquisition times and missing data.`,
      }
    }
    dates.push({
      date,
      revision: m.revision,
      preparedAt: m.preparedAt ? new Date(m.preparedAt).toISOString() : undefined,
      manifestUrl:
        m.sources.sar[0].url.slice(
          0,
          m.sources.sar[0].url.lastIndexOf('/') + 1,
        ) + 'manifest.json',
      label: 'Available U.S. satellite observations',
      observations,
    })
  }
  if (!dates.length) return null
  return {
    id: 'us-daily',
    mode: 'national',
    minZoom: 6,
    domains: [
      [-125, 24, -66, 50],
      [-180, 51, -129, 72],
      [172, 51, 180, 54],
    ],
    name: 'U.S. daily satellite view',
    country: 'United States',
    region: 'CONUS & Alaska',
    status: 'archive',
    severity: 'unknown',
    source: 'SIENA / NOAA JPSS',
    sourceUrl:
      'https://drive.google.com/drive/folders/1FOCIJxbiSSTJyViNOcZHk8pth8aN6kRA',
    updatedAt: now.toISOString(),
    startDate: dates[0].date,
    endDate: dates.at(-1).date,
    bounds: [-180, 24, 180, 72],
    center: [38.5816, -121.4944],
    zoom: 8,
    summary:
      'Available SIENA SAR and NOAA VIIRS daily composites across CONUS and Alaska, loaded on demand. Seven completed UTC days are refreshed daily; January 14 remains a permanent showcase.',
    caveat:
      'No classification is generated for unobserved areas. Optical composites combine observations over a time interval. Source footprints extend outside the U.S.; this study view is not a political-boundary mask. Only successfully processed paired days are published. Recent SIENA files can change for one–two days. Seattle, Yukon and January 14 remain permanent showcases alongside the seven-day window.',
    zones: [
      {
        id: 'sacramento',
        name: 'Sacramento',
        description: 'California',
        center: [38.5816, -121.4944],
        zoom: 9,
      },
      {
        id: 'alaska',
        name: 'Alaska',
        description: 'Yukon near Holy Cross',
        center: [62.2, -159.77],
        zoom: 8,
      },
      {
        id: 'florida',
        name: 'Florida',
        description: 'Central Florida',
        center: [28.5383, -81.3792],
        zoom: 8,
      },
    ],
    dates,
    news: [],
  }
}
export async function attachNational(catalog, dataDirectory, now = new Date()) {
  const national = await nationalEvent(dataDirectory, now)
  const events = catalog.events.filter(
    (e) => e.country === 'United States' && e.id !== 'us-daily',
  )
  const previous = catalog.events.find((e) => e.id === 'us-daily')
  if (national || previous) {
    const merged = { ...(previous ?? {}), ...(national ?? {}) }
    const entries = new Map(
      [...(previous?.dates ?? []), ...(national?.dates ?? [])].map((d) => [
        d.date,
        d,
      ]),
    )
    merged.dates = retainDates([...entries.keys()], now).map((d) =>
      entries.get(d),
    )
    merged.dates = merged.dates.map((d) => ({
      ...d,
      provisional:
        !PINNED_DATES.includes(d.date) &&
        Date.parse(now.toISOString().slice(0, 10)) - Date.parse(d.date) <=
          2 * 86400000,
    }))
    if (merged.dates.length) {
      merged.startDate = merged.dates[0].date
      merged.endDate = merged.dates.at(-1).date
      merged.status = merged.dates.some((d) => !PINNED_DATES.includes(d.date))
        ? 'monitoring'
        : 'archive'
      events.push(merged)
    }
  }
  return { ...catalog, events }
}
