import proj4 from 'proj4'
import { colorForPixel } from './rasterStyles'
import type { Bounds, ProductKey, RasterSource } from '../types'

export interface RenderedRaster {
  objectUrl: string
  bounds: Bounds
  width: number
  height: number
}

const MAX_CANVAS_EDGE = 1200

function intersection(first: Bounds, second: Bounds): Bounds | null {
  const bounds: Bounds = [
    Math.max(first[0], second[0]),
    Math.max(first[1], second[1]),
    Math.min(first[2], second[2]),
    Math.min(first[3], second[3]),
  ]
  return bounds[0] < bounds[2] && bounds[1] < bounds[3] ? bounds : null
}

function latitudeToMercator(latitude: number): number {
  const limited = Math.max(-85, Math.min(85, latitude))
  return Math.log(Math.tan(Math.PI / 4 + (limited * Math.PI) / 360))
}

function mercatorToLatitude(value: number): number {
  return (Math.atan(Math.sinh(value)) * 180) / Math.PI
}

function canvasSize(bounds: Bounds): [number, number] {
  const longitudeSpan = bounds[2] - bounds[0]
  const latitudeSpan =
    latitudeToMercator(bounds[3]) - latitudeToMercator(bounds[1])
  if (longitudeSpan >= latitudeSpan) {
    return [
      MAX_CANVAS_EDGE,
      Math.max(320, Math.round(MAX_CANVAS_EDGE * (latitudeSpan / longitudeSpan))),
    ]
  }
  return [
    Math.max(320, Math.round(MAX_CANVAS_EDGE * (longitudeSpan / latitudeSpan))),
    MAX_CANVAS_EDGE,
  ]
}

function sourceProjection(projectedCode?: number, geographicCode?: number) {
  if (!projectedCode || projectedCode === 4326) {
    return (longitude: number, latitude: number): [number, number] => [
      longitude,
      latitude,
    ]
  }

  if (projectedCode >= 32601 && projectedCode <= 32660) {
    const zone = projectedCode - 32600
    const definition = `+proj=utm +zone=${zone} +datum=WGS84 +units=m +no_defs`
    return (longitude: number, latitude: number): [number, number] =>
      proj4('EPSG:4326', definition, [longitude, latitude])
  }

  if (projectedCode >= 32701 && projectedCode <= 32760) {
    const zone = projectedCode - 32700
    const definition = `+proj=utm +zone=${zone} +south +datum=WGS84 +units=m +no_defs`
    return (longitude: number, latitude: number): [number, number] =>
      proj4('EPSG:4326', definition, [longitude, latitude])
  }

  if (geographicCode === 4326) {
    return (longitude: number, latitude: number): [number, number] => [
      longitude,
      latitude,
    ]
  }

  throw new Error(`Unsupported source projection EPSG:${projectedCode}.`)
}

function geographicGrid(bounds: Bounds): Array<[number, number]> {
  const result: Array<[number, number]> = []
  for (let y = 0; y <= 4; y += 1) {
    for (let x = 0; x <= 4; x += 1) {
      result.push([
        bounds[0] + ((bounds[2] - bounds[0]) * x) / 4,
        bounds[1] + ((bounds[3] - bounds[1]) * y) / 4,
      ])
    }
  }
  return result
}

function toBlob(canvas: HTMLCanvasElement, signal: AbortSignal): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (signal.aborted) {
        reject(new DOMException('Raster rendering was cancelled.', 'AbortError'))
      } else if (blob) {
        resolve(blob)
      } else {
        reject(new Error('The browser could not create the map image.'))
      }
    }, 'image/png')
  })
}

export async function renderRaster(
  source: RasterSource,
  product: ProductKey,
  areaBounds: Bounds,
  signal: AbortSignal,
): Promise<RenderedRaster> {
  const displayBounds = intersection(source.bounds, areaBounds)
  if (!displayBounds) {
    throw new Error(`${source.product} does not cover the selected map area.`)
  }

  const { fromUrl } = await import('geotiff')
  const tiff = await fromUrl(
    source.url,
    {
      maxRanges: 8,
      allowFullFile: true,
    },
    signal,
  )

  try {
    const image = await tiff.getImage()
    const geoKeys = image.getGeoKeys() ?? {}
    const project = sourceProjection(
      geoKeys.ProjectedCSTypeGeoKey,
      geoKeys.GeographicTypeGeoKey,
    )
    const [originX, originY] = image.getOrigin()
    const [resolutionX, resolutionY] = image.getResolution()
    const sourcePoints = geographicGrid(displayBounds).map(([longitude, latitude]) =>
      project(longitude, latitude),
    )
    const pixelPoints = sourcePoints.map(([x, y]) => [
      (x - originX) / resolutionX,
      (y - originY) / resolutionY,
    ])
    const pixelXs = pixelPoints.map(([x]) => x)
    const pixelYs = pixelPoints.map(([, y]) => y)
    const window = [
      Math.max(0, Math.floor(Math.min(...pixelXs))),
      Math.max(0, Math.floor(Math.min(...pixelYs))),
      Math.min(image.getWidth(), Math.ceil(Math.max(...pixelXs))),
      Math.min(image.getHeight(), Math.ceil(Math.max(...pixelYs))),
    ]
    if (window[0] >= window[2] || window[1] >= window[3]) {
      throw new Error(`${source.product} has no readable pixels in this area.`)
    }

    const [width, height] = canvasSize(displayBounds)
    const values = (await image.readRasters({
      window,
      width,
      height,
      interleave: true,
      signal,
    })) as unknown as ArrayLike<number>

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas rendering is unavailable.')
    const imageData = context.createImageData(width, height)
    const mercatorNorth = latitudeToMercator(displayBounds[3])
    const mercatorSouth = latitudeToMercator(displayBounds[1])
    const sourceWindowWidth = window[2] - window[0]
    const sourceWindowHeight = window[3] - window[1]

    for (let canvasY = 0; canvasY < height; canvasY += 1) {
      const vertical = (canvasY + 0.5) / height
      const latitude = mercatorToLatitude(
        mercatorNorth + (mercatorSouth - mercatorNorth) * vertical,
      )
      for (let canvasX = 0; canvasX < width; canvasX += 1) {
        const horizontal = (canvasX + 0.5) / width
        const longitude =
          displayBounds[0] + (displayBounds[2] - displayBounds[0]) * horizontal
        const [sourceX, sourceY] = project(longitude, latitude)
        const pixelX = (sourceX - originX) / resolutionX
        const pixelY = (sourceY - originY) / resolutionY
        const readX = Math.max(
          0,
          Math.min(
            width - 1,
            Math.round(((pixelX - window[0]) / sourceWindowWidth) * (width - 1)),
          ),
        )
        const readY = Math.max(
          0,
          Math.min(
            height - 1,
            Math.round(((pixelY - window[1]) / sourceWindowHeight) * (height - 1)),
          ),
        )
        const [red, green, blue, alpha] = colorForPixel(
          product,
          values[readY * width + readX],
        )
        const outputIndex = (canvasY * width + canvasX) * 4
        imageData.data[outputIndex] = red
        imageData.data[outputIndex + 1] = green
        imageData.data[outputIndex + 2] = blue
        imageData.data[outputIndex + 3] = alpha
      }
    }

    context.putImageData(imageData, 0, 0)
    const blob = await toBlob(canvas, signal)
    return {
      objectUrl: URL.createObjectURL(blob),
      bounds: displayBounds,
      width,
      height,
    }
  } finally {
    await tiff.close()
  }
}
