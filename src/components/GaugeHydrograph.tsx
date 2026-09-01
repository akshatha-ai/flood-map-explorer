import { useId } from 'react'
import type { EventDate, SeattleResearchPackage } from '../types'

interface GaugeHydrographProps {
  entry: EventDate
  research: SeattleResearchPackage
}

const WIDTH = 900
const HEIGHT = 320
const MARGIN = { top: 26, right: 28, bottom: 48, left: 70 }

function formatCfs(value: number) {
  return `${Math.round(value).toLocaleString('en-US')} ft³/s`
}

export function GaugeHydrograph({
  entry,
  research,
}: GaugeHydrographProps) {
  const titleId = useId()
  const descriptionId = useId()
  const gauge = research.gauge
  const times = gauge.observations.map((item) => Date.parse(item.time))
  const start = Math.min(...times)
  const end = Math.max(...times)
  const yMaximum =
    Math.ceil(
      (Math.max(gauge.peak.valueCfs, gauge.floodFlowCfs) * 1.12) / 5_000,
    ) * 5_000
  const x = (time: number) =>
    MARGIN.left +
    ((time - start) / (end - start)) *
      (WIDTH - MARGIN.left - MARGIN.right)
  const y = (value: number) =>
    HEIGHT -
    MARGIN.bottom -
    (value / yMaximum) * (HEIGHT - MARGIN.top - MARGIN.bottom)
  const path = gauge.observations
    .map(
      (item, index) =>
        `${index === 0 ? 'M' : 'L'} ${x(Date.parse(item.time)).toFixed(2)} ${y(item.valueCfs).toFixed(2)}`,
    )
    .join(' ')
  const tickDays = [7, 9, 11, 13, 15, 17, 19]
  const selectedInputs = research.provenance.inputs.filter(
    (input) => input.date === entry.date,
  )
  const peakDate = new Date(gauge.peak.time)

  return (
    <section className="research-card hydrograph-card" aria-labelledby={titleId}>
      <div className="research-heading">
        <div>
          <span className="eyebrow">Nearby river gauge</span>
          <h2 id={titleId}>{gauge.name}</h2>
          <p>
            River discharge shows how much water passed the gauge. It does not
            directly map where water spread across the landscape.
          </p>
        </div>
        <a href={gauge.sourceUrl} target="_blank" rel="noreferrer">
          USGS {gauge.siteId.replace('USGS-', '')} ↗
        </a>
      </div>

      <div className="hydrograph-summary" aria-live="polite">
        <span>
          Event peak <strong>{formatCfs(gauge.peak.valueCfs)}</strong> on{' '}
          {peakDate.toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          })}
        </span>
        <span>
          Reference flow <strong>{formatCfs(gauge.floodFlowCfs)}</strong>
        </span>
        <span>
          Selected satellite date <strong>{entry.date}</strong>
        </span>
      </div>

      <div
        className="hydrograph-scroll"
        tabIndex={0}
        aria-label="Scrollable Snoqualmie River discharge chart"
      >
        <svg
          className="hydrograph"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
          aria-labelledby={`${titleId} ${descriptionId}`}
        >
          <desc id={descriptionId}>
            Hourly maximum river discharge from December 7 through 19, 2025.
            The peak was {formatCfs(gauge.peak.valueCfs)}. Vertical markers show
            the selected SIENA and VIIRS satellite acquisition times.
          </desc>
          {[0, gauge.floodFlowCfs, yMaximum].map((value) => (
            <g key={value}>
              <line
                className={
                  value === gauge.floodFlowCfs
                    ? 'hydrograph__reference'
                    : 'hydrograph__grid'
                }
                x1={MARGIN.left}
                x2={WIDTH - MARGIN.right}
                y1={y(value)}
                y2={y(value)}
              />
              <text
                className="hydrograph__axis-label"
                x={MARGIN.left - 10}
                y={y(value) + 4}
                textAnchor="end"
              >
                {Math.round(value / 1_000)}k
              </text>
            </g>
          ))}
          {tickDays.map((day) => {
            const time = Date.UTC(2025, 11, day)
            return (
              <g key={day}>
                <line
                  className="hydrograph__grid hydrograph__grid--vertical"
                  x1={x(time)}
                  x2={x(time)}
                  y1={MARGIN.top}
                  y2={HEIGHT - MARGIN.bottom}
                />
                <text
                  className="hydrograph__axis-label"
                  x={x(time)}
                  y={HEIGHT - MARGIN.bottom + 23}
                  textAnchor="middle"
                >
                  Dec {day}
                </text>
              </g>
            )
          })}
          <path className="hydrograph__area" d={`${path} L ${x(end)} ${y(0)} L ${x(start)} ${y(0)} Z`} />
          <path className="hydrograph__line" d={path} />
          <circle
            className="hydrograph__peak"
            cx={x(Date.parse(gauge.peak.time))}
            cy={y(gauge.peak.valueCfs)}
            r="5"
          />
          {selectedInputs.map((input) => {
            const time = Date.parse(input.acquiredAt)
            return (
              <g key={`${input.date}-${input.product}`}>
                <line
                  className={`hydrograph__acquisition hydrograph__acquisition--${input.product}`}
                  x1={x(time)}
                  x2={x(time)}
                  y1={MARGIN.top}
                  y2={HEIGHT - MARGIN.bottom}
                />
                <text
                  className={`hydrograph__marker-label hydrograph__marker-label--${input.product}`}
                  x={x(time)}
                  y={input.product === 'siena' ? 17 : 33}
                  textAnchor="middle"
                >
                  {input.product === 'siena' ? 'SAR' : 'VIIRS'}
                </text>
              </g>
            )
          })}
          <text
            className="hydrograph__unit"
            transform={`translate(17 ${HEIGHT / 2}) rotate(-90)`}
            textAnchor="middle"
          >
            Discharge (thousand ft³/s)
          </text>
        </svg>
      </div>

      <div className="hydrograph-legend" aria-hidden="true">
        <span className="flow">USGS discharge</span>
        <span className="reference">20,000 ft³/s reference</span>
        <span className="sar">SAR acquisition</span>
        <span className="viirs">VIIRS acquisition</span>
      </div>
      <p className="research-footnote">
        {gauge.aggregation}. USGS status:{' '}
        {gauge.approvalStatus.join(', ') || 'not reported'}. The 20,000 ft³/s
        line is a documented flood-flow reference for context, not a universal
        damage threshold.{' '}
        <a href={gauge.floodFlowSourceUrl} target="_blank" rel="noreferrer">
          NOAA/NWS reference ↗
        </a>
      </p>
    </section>
  )
}
