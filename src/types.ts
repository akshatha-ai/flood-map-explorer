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
  encoding?: string
  crs?: number
  noData?: number | null
  acquiredAt?: string | null
  periodEnd?: string | null
  sourceUrl?: string
  sourceFile?: string
  bytes?: number
  kind: 'image' | 'tilejson' | 'cog'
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
  revision?: string
  preparedAt?: string
  manifestUrl?: string
  provisional?: boolean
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
  mode?: "national"
  minZoom?: number
  domains?: Bounds[]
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

export interface ResearchMetric {
  date: string
  commonGridMeters: number
  aoiAreaKm2: number
  sienaDetectedAreaKm2: number
  sienaComparableDetectedAreaKm2: number
  viirsFractionalAreaKm2: number
  viirsDetectedAreaUnknownFractionKm2: number
  coObservedAreaKm2: number
  sharedDetectedAreaKm2: number
  unionDetectedAreaKm2: number
  floodDetectionOverlapPercent: number | null
  coObservedCoveragePercent: number
  acquisitionGapHours: number
  interpretation: string
}

export interface GaugeObservation {
  time: string
  valueCfs: number
}

export interface GaugeSeries {
  siteId: string
  name: string
  center: [latitude: number, longitude: number]
  parameterCode: string
  unit: string
  floodFlowCfs: number
  periodStart: string
  periodEnd: string
  aggregation: string
  approvalStatus: string[]
  peak: GaugeObservation
  observations: GaugeObservation[]
  sourceUrl: string
  apiUrl: string
  floodFlowSourceUrl: string
}

export interface ModelReference {
  id: string
  name: string
  kind: 'wms'
  url: string
  layers: string
  bounds: Bounds
  attribution: string
  sourceUrl: string
  description: string
  limitation: string
}

export interface ResearchInput {
  date: string
  product: 'siena' | 'viirs'
  sourceUrl: string
  acquiredAt: string
  periodEnd: string | null
  bytes: number
  sha256: string
}

export interface ProcessingStep {
  id: string
  label: string
  kind: 'human' | 'provider' | 'deterministic' | 'ai-assisted'
  detail: string
}

export interface SeattleResearchPackage {
  schemaVersion: 1
  eventId: 'seattle-2025'
  generatedAt: string
  analysisArea: {
    name: string
    bounds: Bounds
    crs: string
    commonGridMeters: number
    headlineComparisonMinimumCoveragePercent: number
    purpose: string
  }
  metrics: ResearchMetric[]
  gauge: GaugeSeries
  modelReference: ModelReference
  provenance: {
    methodVersion: string
    generatedAt: string
    inputs: ResearchInput[]
    steps: ProcessingStep[]
  }
}
