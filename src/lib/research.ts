import type {
  Bounds,
  GaugeObservation,
  ModelReference,
  ProcessingStep,
  ResearchInput,
  ResearchMetric,
  SeattleResearchPackage,
} from '../types'

const RESEARCH_PACKAGES: Record<string, string> = {
  'seattle-2025': 'data/research/seattle-2025.json',
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
}

function isBounds(value: unknown): value is Bounds {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value.every(isFiniteNumber) &&
    value[0] < value[2] &&
    value[1] < value[3]
  )
}

function isUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value, window.location.href)
    return url.protocol === 'https:' || url.origin === window.location.origin
  } catch {
    return false
  }
}

function isGaugeObservation(value: unknown): value is GaugeObservation {
  return (
    isRecord(value) && isDate(value.time) && isFiniteNumber(value.valueCfs)
  )
}

function isMetric(value: unknown): value is ResearchMetric {
  if (!isRecord(value)) return false
  const overlap = value.floodDetectionOverlapPercent
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(String(value.date)) &&
    isFiniteNumber(value.commonGridMeters) &&
    isFiniteNumber(value.aoiAreaKm2) &&
    isFiniteNumber(value.sienaDetectedAreaKm2) &&
    isFiniteNumber(value.sienaComparableDetectedAreaKm2) &&
    isFiniteNumber(value.viirsFractionalAreaKm2) &&
    isFiniteNumber(value.viirsDetectedAreaUnknownFractionKm2) &&
    isFiniteNumber(value.coObservedAreaKm2) &&
    isFiniteNumber(value.sharedDetectedAreaKm2) &&
    isFiniteNumber(value.unionDetectedAreaKm2) &&
    (overlap === null || isFiniteNumber(overlap)) &&
    isFiniteNumber(value.coObservedCoveragePercent) &&
    isFiniteNumber(value.acquisitionGapHours) &&
    typeof value.interpretation === 'string'
  )
}

function isModelReference(value: unknown): value is ModelReference {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    value.kind === 'wms' &&
    isUrl(value.url) &&
    typeof value.layers === 'string' &&
    isBounds(value.bounds) &&
    typeof value.attribution === 'string' &&
    isUrl(value.sourceUrl) &&
    typeof value.description === 'string' &&
    typeof value.limitation === 'string'
  )
}

function isInput(value: unknown): value is ResearchInput {
  return (
    isRecord(value) &&
    /^\d{4}-\d{2}-\d{2}$/.test(String(value.date)) &&
    (value.product === 'siena' || value.product === 'viirs') &&
    isUrl(value.sourceUrl) &&
    isDate(value.acquiredAt) &&
    (value.periodEnd === null || isDate(value.periodEnd)) &&
    isFiniteNumber(value.bytes) &&
    /^[a-f0-9]{64}$/.test(String(value.sha256))
  )
}

function isStep(value: unknown): value is ProcessingStep {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.label === 'string' &&
    ['human', 'provider', 'deterministic', 'ai-assisted'].includes(
      String(value.kind),
    ) &&
    typeof value.detail === 'string'
  )
}

export function parseResearchPackage(
  value: unknown,
): SeattleResearchPackage {
  if (!isRecord(value)) throw new Error('Research package is not an object')
  if (
    value.schemaVersion !== 1 ||
    value.eventId !== 'seattle-2025' ||
    !isDate(value.generatedAt)
  ) {
    throw new Error('Research package identity is invalid')
  }
  if (
    !isRecord(value.analysisArea) ||
    typeof value.analysisArea.name !== 'string' ||
    !isBounds(value.analysisArea.bounds) ||
    typeof value.analysisArea.crs !== 'string' ||
    !isFiniteNumber(value.analysisArea.commonGridMeters) ||
    !isFiniteNumber(
      value.analysisArea.headlineComparisonMinimumCoveragePercent,
    ) ||
    typeof value.analysisArea.purpose !== 'string'
  ) {
    throw new Error('Research analysis area is invalid')
  }
  if (!Array.isArray(value.metrics) || !value.metrics.every(isMetric)) {
    throw new Error('Research metrics are invalid')
  }
  const gauge = value.gauge
  if (
    !isRecord(gauge) ||
    typeof gauge.siteId !== 'string' ||
    typeof gauge.name !== 'string' ||
    !Array.isArray(gauge.center) ||
    gauge.center.length !== 2 ||
    !gauge.center.every(isFiniteNumber) ||
    typeof gauge.parameterCode !== 'string' ||
    typeof gauge.unit !== 'string' ||
    !isFiniteNumber(gauge.floodFlowCfs) ||
    !isDate(gauge.periodStart) ||
    !isDate(gauge.periodEnd) ||
    typeof gauge.aggregation !== 'string' ||
    !Array.isArray(gauge.approvalStatus) ||
    !gauge.approvalStatus.every((item) => typeof item === 'string') ||
    !isGaugeObservation(gauge.peak) ||
    !Array.isArray(gauge.observations) ||
    gauge.observations.length < 2 ||
    !gauge.observations.every(isGaugeObservation) ||
    !isUrl(gauge.sourceUrl) ||
    !isUrl(gauge.apiUrl) ||
    !isUrl(gauge.floodFlowSourceUrl)
  ) {
    throw new Error('Research gauge series is invalid')
  }
  if (!isModelReference(value.modelReference)) {
    throw new Error('Research model reference is invalid')
  }
  const provenance = value.provenance
  if (
    !isRecord(provenance) ||
    typeof provenance.methodVersion !== 'string' ||
    !isDate(provenance.generatedAt) ||
    !Array.isArray(provenance.inputs) ||
    !provenance.inputs.every(isInput) ||
    !Array.isArray(provenance.steps) ||
    !provenance.steps.every(isStep)
  ) {
    throw new Error('Research provenance is invalid')
  }
  return value as unknown as SeattleResearchPackage
}

export async function loadResearchPackage(
  eventId: string,
  signal?: AbortSignal,
): Promise<SeattleResearchPackage | null> {
  const path = RESEARCH_PACKAGES[eventId]
  if (!path) return null
  const response = await fetch(`${import.meta.env.BASE_URL}${path}`, { signal })
  if (!response.ok) {
    throw new Error(`Research package returned HTTP ${response.status}`)
  }
  return parseResearchPackage(await response.json())
}
