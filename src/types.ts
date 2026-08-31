export type Bounds = [west: number, south: number, east: number, north: number]
export type ProductKey = 'sar' | 'viirs'
export type ProductProvider = 'siena' | 'gfm' | 'viirs'
export type CoverageStatus =
  | 'available'
  | 'processing'
  | 'stale'
  | 'unavailable'
export type EventSeverity = 'green' | 'orange' | 'red' | 'unknown'
export type EventStatus = 'active' | 'monitoring' | 'archive'

export interface LegendItem {
  label: string
  color: string
  value: string
}

export interface ObservationLayer {
  kind: 'image' | 'tilejson'
  url: string
  bounds?: Bounds
  attribution?: string
}

export interface Observation {
  id: string
  product: ProductKey
  provider: ProductProvider
  label: string
  resolutionMeters: number
  status: CoverageStatus
  bounds: Bounds
  acquiredAt: string | null
  periodEnd?: string | null
  sourceUrl: string
  sourceOwned: boolean
  layers: ObservationLayer[]
  legend: LegendItem[]
  qualityNote?: string
}

export interface EventDate {
  date: string
  label: string
  observations: Partial<Record<ProductKey, Observation>>
}

export interface Zone {
  id: string
  name: string
  description: string
  center: [latitude: number, longitude: number]
  zoom: number
  keywords?: string[]
}

export interface NewsItem {
  id: string
  title: string
  source: string
  url: string
  publishedAt: string
  kind: 'official' | 'humanitarian' | 'news'
}

export interface FloodEvent {
  id: string
  name: string
  country: string
  region: string
  status: EventStatus
  severity: EventSeverity
  source: string
  sourceUrl: string
  updatedAt: string
  startDate: string
  endDate?: string | null
  bounds: Bounds
  center: [latitude: number, longitude: number]
  zoom: number
  summary: string
  caveat: string
  zones: Zone[]
  dates: EventDate[]
  news: NewsItem[]
}

export interface CatalogHealth {
  status: 'healthy' | 'degraded' | 'stale'
  checkedAt: string
  lastSuccessfulUpdate: string
  message?: string
}

export interface FloodCatalog {
  schemaVersion: 1
  generatedAt: string
  health: CatalogHealth
  events: FloodEvent[]
}
