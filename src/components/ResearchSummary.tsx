import type { EventDate, SeattleResearchPackage } from '../types'

interface ResearchSummaryProps {
  entry: EventDate
  research: SeattleResearchPackage
}

function area(value: number) {
  return `${value.toFixed(2)} km²`
}

function coverageLabel(value: number) {
  if (value === 0) return '0%'
  if (value < 0.1) return '<0.1%'
  return `${value.toFixed(1)}%`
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
  const coverage = metric.coObservedCoveragePercent
  const coverageThreshold =
    research.analysisArea.headlineComparisonMinimumCoveragePercent
  const comparisonUnavailable = metric.coObservedAreaKm2 === 0
  const comparisonLimited =
    !comparisonUnavailable && coverage < coverageThreshold
  const showHeadlineAgreement = coverage >= coverageThreshold
  const sar = entry.observations.sar
  const viirs = entry.observations.viirs

  return (
    <section className="research-card" aria-labelledby="research-summary-title">
      <div className="research-heading">
        <div>
          <span className="eyebrow">Preliminary research analysis</span>
          <h2 id="research-summary-title">Seattle research summary</h2>
          <p>
            Exploratory date-linked measurements for the Snoqualmie Valley
            research window. The methods require further review; these results
            are not a ground-truth accuracy test.
          </p>
        </div>
        <span className="method-chip">
          Preliminary · {research.analysisArea.commonGridMeters} m grid
        </span>
      </div>

      <div className="research-section-heading">
        <h3>Product observations</h3>
        <p>
          SIENA covers the whole analysis area. VIIRS estimates use only valid
          optical cells, so these values do not share the same spatial support.
        </p>
      </div>
      <div className="research-metrics">
        <article>
          <span>SIENA · whole AOI</span>
          <strong>{area(metric.sienaDetectedAreaKm2)}</strong>
          <small>
            Binary SAR classification across {area(metric.aoiAreaKm2)}. Within
            the co-observed mask: {area(metric.sienaComparableDetectedAreaKm2)}.
          </small>
        </article>
        <article>
          <span>VIIRS · valid optical coverage</span>
          <strong>
            {comparisonUnavailable
              ? 'Not estimable'
              : area(metric.viirsFractionalAreaKm2)}
          </strong>
          <small>
            {comparisonUnavailable
              ? 'No valid co-observed cells on this date.'
              : `${area(metric.viirsFractionalAreaKm2)} fraction-weighted floodwater detected within ${area(metric.coObservedAreaKm2)} (${coverageLabel(coverage)}) valid coverage.`}
            {metric.viirsDetectedAreaUnknownFractionKm2 > 0
              ? ` An additional ${area(metric.viirsDetectedAreaUnknownFractionKm2)} was detected without a retrievable fraction.`
              : ''}
          </small>
        </article>
      </div>

      <div
        className={`comparison-assessment ${
          comparisonUnavailable
            ? 'unavailable'
            : comparisonLimited
              ? 'limited'
              : 'available'
        }`}
      >
        <div className="research-section-heading">
          <h3>Inter-product agreement</h3>
          {comparisonUnavailable ? (
            <p role="status">
              Comparison unavailable—no valid co-observed cells.
            </p>
          ) : comparisonLimited ? (
            <p role="status">
              Headline agreement withheld. Only {area(metric.coObservedAreaKm2)}{' '}
              ({coverageLabel(coverage)} of the AOI) is comparable; any agreement
              result would describe only that limited subset.
            </p>
          ) : (
            <p>
              Agreement is reported only within {area(metric.coObservedAreaKm2)}{' '}
              of valid co-observed coverage.
            </p>
          )}
        </div>
        {showHeadlineAgreement && (
          <div className="agreement-metrics">
            <article>
              <span>Shared detection</span>
              <strong>{area(metric.sharedDetectedAreaKm2)}</strong>
              <small>Binary detection by both products</small>
            </article>
            <article>
              <span>Different detections</span>
              <strong>{area(disagreement)}</strong>
              <small>Binary detection by only one product</small>
            </article>
            <article>
              <span>Detection overlap</span>
              <strong>
                {metric.floodDetectionOverlapPercent === null
                  ? 'Not estimable'
                  : `${metric.floodDetectionOverlapPercent.toFixed(1)}%`}
              </strong>
              <small>Intersection ÷ union within comparable cells</small>
            </article>
          </div>
        )}
        <small className="comparison-rule">
          Reporting rule: withhold headline agreement below{' '}
          {coverageThreshold}% AOI coverage.
        </small>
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
          <span>
            {area(metric.coObservedAreaKm2)} · {coverageLabel(coverage)} of the
            AOI
          </span>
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
