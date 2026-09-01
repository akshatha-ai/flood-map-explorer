import type { EventDate, SeattleResearchPackage } from '../types'

interface ResearchSummaryProps {
  entry: EventDate
  research: SeattleResearchPackage
}

function area(value: number) {
  return `${value.toFixed(2)} km²`
}

function acquisitionTime(value: string | null | undefined) {
  if (!value) return 'time unavailable'
  return new Date(value).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
}

export function ResearchSummary({
  entry,
  research,
}: ResearchSummaryProps) {
  const metric = research.metrics.find((item) => item.date === entry.date)
  if (!metric) return null
  const disagreement = Math.max(
    0,
    metric.unionDetectedAreaKm2 - metric.sharedDetectedAreaKm2,
  )
  const sar = entry.observations.sar
  const viirs = entry.observations.viirs

  return (
    <section className="research-card" aria-labelledby="research-summary-title">
      <div className="research-heading">
        <div>
          <span className="eyebrow">Observations × river conditions</span>
          <h2 id="research-summary-title">Seattle research summary</h2>
          <p>
            A date-linked comparison for the Snoqualmie Valley research window.
            These are product measurements, not a ground-truth accuracy test.
          </p>
        </div>
        <span className="method-chip">
          {research.analysisArea.commonGridMeters} m comparison grid
        </span>
      </div>

      <div className="research-metrics">
        <article>
          <span>SIENA detected flood</span>
          <strong>{area(metric.sienaDetectedAreaKm2)}</strong>
          <small>Binary SAR classification</small>
        </article>
        <article>
          <span>VIIRS floodwater</span>
          <strong>{area(metric.viirsFractionalAreaKm2)}</strong>
          <small>
            Fraction-weighted optical estimate
            {metric.viirsDetectedAreaUnknownFractionKm2 > 0
              ? `; + ${area(metric.viirsDetectedAreaUnknownFractionKm2)} detected without a retrievable fraction`
              : ''}
          </small>
        </article>
        <article>
          <span>Shared detection</span>
          <strong>{area(metric.sharedDetectedAreaKm2)}</strong>
          <small>
            {metric.floodDetectionOverlapPercent === null
              ? 'No valid flood-detection union'
              : `${metric.floodDetectionOverlapPercent.toFixed(1)}% intersection ÷ union`}
          </small>
        </article>
        <article>
          <span>Different detections</span>
          <strong>{area(disagreement)}</strong>
          <small>Detected by only one product</small>
        </article>
      </div>

      <div className="research-context">
        <div>
          <strong>Acquisition timing</strong>
          <span>SAR: {acquisitionTime(sar?.acquiredAt)}</span>
          <span>VIIRS: {acquisitionTime(viirs?.acquiredAt)}</span>
          <small>{metric.acquisitionGapHours} hours apart</small>
        </div>
        <div>
          <strong>Comparable coverage</strong>
          <span>{metric.coObservedCoveragePercent.toFixed(1)}% of the AOI</span>
          <small>Cloud and invalid VIIRS cells are excluded.</small>
        </div>
        <div>
          <strong>Interpret with care</strong>
          <span>
            Resolution, timing, sensor physics, and cloud can all cause
            disagreement.
          </span>
          <small>{research.analysisArea.purpose}</small>
        </div>
      </div>
    </section>
  )
}
