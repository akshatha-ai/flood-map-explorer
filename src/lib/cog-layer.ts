import L from 'leaflet'
import { fromUrl, type GeoTIFF, type GeoTIFFImage } from 'geotiff'
import proj4 from 'proj4'
import type { Bounds, ObservationLayer, ProductKey } from '../types'
import { classColor, classLabel, evidenceStatus } from './raster-evidence'

// Native classes are sampled at pixel centers; never interpolate categorical labels.
const projections = new Map<number, proj4.Converter>()
export function project(
  crs: number,
  lon: number,
  lat: number,
): [number, number] {
  if (crs === 4326) return [lon, lat]
  let transform = projections.get(crs)
  if (!transform) {
    const definition =
      crs === 3857
        ? 'EPSG:3857'
        : crs >= 32601 && crs <= 32660
          ? `+proj=utm +zone=${crs - 32600} +datum=WGS84 +units=m +no_defs`
          : null
    if (!definition) throw new Error(`Unsupported source projection ${crs}`)
    transform = proj4('EPSG:4326', definition)
    projections.set(crs, transform)
  }
  return transform.forward([lon, lat]) as [number, number]
}
const overlaps = (a: Bounds, b: Bounds) =>
  a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
const files = new Map<string, Promise<GeoTIFF>>()
async function open(source: ObservationLayer) {
  const url = new URL(source.url, document.baseURI).href
  let promise = files.get(url)
  if (!promise) {
    // A range-ignorant server must fail, never silently download a country-wide file.
    promise = fromUrl(
      url,
      Object.assign(
        { allowFullFile: false },
        { blockSize: 65536, cacheSize: 32 },
      ),
    )
    files.set(url, promise)
    promise.catch(() => files.delete(url))
    if (files.size > 8) files.delete(files.keys().next().value!)
  }
  return promise
}
let active = 0
const waiting: Array<() => void> = []
async function limited<T>(signal: AbortSignal, run: () => Promise<T>) {
  if (active >= 3) await new Promise<void>((resolve) => waiting.push(resolve))
  active++
  try {
    signal.throwIfAborted()
    return await run()
  } finally {
    active--
    waiting.shift()?.()
  }
}
async function sampleGrid(
  source: ObservationLayer,
  lon: Float64Array,
  lat: Float64Array,
  signal: AbortSignal,
) {
  const tiff = await open(source)
  signal.throwIfAborted()
  const base = await tiff.getImage()
  const crs = source.crs ?? 4326
  const px = new Float64Array(lon.length),
    py = new Float64Array(lon.length)
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  for (let i = 0; i < lon.length; i++) {
    const p = project(crs, lon[i], lat[i])
    px[i] = p[0]
    py[i] = p[1]
    minX = Math.min(minX, p[0])
    maxX = Math.max(maxX, p[0])
    minY = Math.min(minY, p[1])
    maxY = Math.max(maxY, p[1])
  }
  let img: GeoTIFFImage = base
  const count = await tiff.getImageCount()
  const wanted = Math.min((maxX - minX) / 256, (maxY - minY) / 256)
  for (let j = 1; j < count; j++) {
    const candidate = await tiff.getImage(j)
    if (Math.abs(candidate.getResolution(base)[0]) <= wanted) img = candidate
  }
  // GDAL COG overviews inherit the base image's origin; their IFDs omit tiepoints.
  const [ox, oy] = base.getOrigin(),
    [rx, ry] = img.getResolution(base)
  const x0 = Math.max(0, Math.floor((minX - ox) / rx)),
    x1 = Math.min(img.getWidth(), Math.ceil((maxX - ox) / rx) + 1)
  const y0 = Math.max(0, Math.floor((maxY - oy) / ry)),
    y1 = Math.min(img.getHeight(), Math.ceil((minY - oy) / ry) + 1)
  const output = new Uint8Array(lon.length).fill(255)
  if (x1 <= x0 || y1 <= y0) return output
  const values = (await img.readRasters({
    window: [x0, y0, x1, y1],
    samples: [0],
    interleave: true,
    signal,
  })) as Uint8Array
  for (let i = 0; i < lon.length; i++) {
    const x = Math.floor((px[i] - ox) / rx),
      y = Math.floor((py[i] - oy) / ry)
    if (x >= x0 && x < x1 && y >= y0 && y < y1)
      output[i] = values[(y - y0) * (x1 - x0) + x - x0]
  }
  return output
}
export interface PointEvidence {
  product: ProductKey
  label: string
  status: string
  value: number | null
  acquiredAt?: string | null
  periodEnd?: string | null
  sourceUrl?: string
  sourceFile?: string
}
export async function inspectPoint(
  sources: ObservationLayer[],
  product: ProductKey,
  lat: number,
  lon: number,
  signal: AbortSignal,
): Promise<PointEvidence[]> {
  const candidates = sources.filter(
    (s) =>
      s.kind === 'cog' &&
      s.bounds &&
      lon >= s.bounds[0] &&
      lon <= s.bounds[2] &&
      lat >= s.bounds[1] &&
      lat <= s.bounds[3],
  )
  const rows: PointEvidence[] = []
  for (const source of candidates) {
    await limited(signal, async () => {
      const tiff = await open(source),
        img = await tiff.getImage()
      const p = project(source.crs ?? 4326, lon, lat)
      const [ox, oy] = img.getOrigin(),
        [rx, ry] = img.getResolution()
      const x = Math.floor((p[0] - ox) / rx),
        y = Math.floor((p[1] - oy) / ry)
      if (x < 0 || y < 0 || x >= img.getWidth() || y >= img.getHeight()) return
      const v = (await img.readRasters({
        window: [x, y, x + 1, y + 1],
        samples: [0],
        interleave: true,
        signal,
      })) as Uint8Array
      rows.push({
        product,
        value: v[0],
        label: classLabel(product, v[0], source.encoding),
        status: evidenceStatus(product, v[0], source.encoding),
        acquiredAt: source.acquiredAt,
        periodEnd: source.periodEnd,
        sourceUrl: source.sourceUrl,
        sourceFile: source.sourceFile,
      })
    })
  }
  return rows.length
    ? rows
    : [
        {
          product,
          value: null,
          label: 'No source observation at this point',
          status: 'missing',
        },
      ]
}
export function createCogLayer(
  sources: ObservationLayer[],
  product: ProductKey,
  opacity: number,
) {
  const lifetime = new AbortController()
  const controllers = new WeakMap<HTMLElement, AbortController>()
  const Grid = L.GridLayer.extend({
    createTile(coords: L.Coords, done: L.DoneCallback) {
      const tile = document.createElement('canvas')
      tile.width = tile.height = 256
      tile.className = 'flood-cog-tile'
      const c = new AbortController()
      controllers.set(tile, c)
      const abort = () => c.abort()
      lifetime.signal.addEventListener('abort', abort, { once: true })
      const scale = 2 ** coords.z
      const longitude = (x: number) =>
        ((coords.x + x / 256) / scale) * 360 - 180
      const latitude = (y: number) =>
        (Math.atan(
          Math.sinh(Math.PI * (1 - (2 * (coords.y + y / 256)) / scale)),
        ) *
          180) /
        Math.PI
      const bounds: Bounds = [
        longitude(0),
        latitude(256),
        longitude(256),
        latitude(0),
      ]
      const needed = sources
        .filter((s) => s.bounds && overlaps(s.bounds, bounds))
        .sort(
          (a, b) =>
            (a.acquiredAt ?? '').localeCompare(b.acquiredAt ?? '') ||
            a.url.localeCompare(b.url),
        )
      const run = async () => {
        const lon = new Float64Array(65536),
          lat = new Float64Array(65536)
        for (let y = 0; y < 256; y++)
          for (let x = 0; x < 256; x++) {
            const i = y * 256 + x
            lon[i] = longitude(x + 0.5)
            lat[i] = latitude(y + 0.5)
          }
        const rgba = new Uint8ClampedArray(65536 * 4)
        for (const source of needed) {
          const values = await limited(c.signal, () =>
            sampleGrid(source, lon, lat, c.signal),
          )
          for (let i = 0; i < values.length; i++)
            if (values[i] !== 255 && values[i] !== source.noData)
              rgba.set(classColor(product, values[i], source.encoding), i * 4)
        }
        c.signal.throwIfAborted()
        tile.getContext('2d')!.putImageData(new ImageData(rgba, 256, 256), 0, 0)
        tile.dataset.loaded = 'true'
        tile.dataset.sources = String(needed.length)
        done(undefined, tile)
      }
      // Leaflet registers the tile after createTile returns, including empty tiles.
      queueMicrotask(
        () =>
          void run()
            .catch((error) => {
              if (!c.signal.aborted) {
                console.error('Flood raster tile failed', error)
                done(error, tile)
              }
            })
            .finally(() => lifetime.signal.removeEventListener('abort', abort)),
      )
      return tile
    },
  })
  const grid = new (Grid as new (options: L.GridLayerOptions) => L.GridLayer)({
    tileSize: 256,
    opacity,
    minZoom: 6,
    maxZoom: 16,
    keepBuffer: 0,
    updateWhenIdle: true,
    updateWhenZooming: false,
    noWrap: true,
    attribution:
      product === 'sar' ? 'SIENA / Copernicus Sentinel-1' : 'NOAA/JPSS VIIRS',
  }) as L.GridLayer
  grid.on('tileunload', (e) => controllers.get(e.tile)?.abort())
  grid.on('remove', () => lifetime.abort())
  return grid
}
