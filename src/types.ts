export type Bounds = [west: number, south: number, east: number, north: number]
export type ProductKey = 'siena' | 'viirs'
export type ViewMode = 'compare' | ProductKey

export interface RasterSource {
  product: string
  resolutionMeters: number
  filename: string
  url: string
  bounds: Bounds
  acquiredAt: string | null
  width?: number
  height?: number
}

export interface FloodDate {
  date: string
  eventLabel: string
  siena: RasterSource
  viirs: RasterSource
}

export interface LegendItem {
  label: string
  color: string
  value: string
}

export interface FloodManifest {
  generatedAt: string
  area: {
    name: string
    center: [latitude: number, longitude: number]
    bounds: Bounds
  }
  dates: FloodDate[]
  legends: Record<ProductKey, LegendItem[]>
}
