import { useId, useMemo } from 'react'
import { CoverageStatus } from './CoverageStatus'
import type { EventDate, Observation, ProductKey } from '../types'

export interface ObservationTimelineProps {
  dates: readonly EventDate[]
  selectedDate?: string | null
  onSelectDate: (date: EventDate) => void
  heading?: string
  order?: 'provided' | 'ascending' | 'descending'
  locale?: string
  timeZone?: string
  showSourceLinks?: boolean
  emptyMessage?: string
  className?: string
}

const PRODUCT_LABELS: Record<ProductKey, string> = {
  sar: 'SAR',
  viirs: 'VIIRS',
}

function dateValue(value: string) {
  const timestamp = new Date(value).getTime()
  return Number.isNaN(timestamp) ? 0 : timestamp
}

function safeExternalUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.toString()
      : null
  } catch {
    return null
  }
}

function ObservationDetails({
  product,
  observation,
  formatDateTime,
  showSourceLink,
}: {
  product: ProductKey
  observation?: Observation
  formatDateTime: (value: string) => string
  showSourceLink: boolean
}) {
  const productLabel = PRODUCT_LABELS[product]
  if (!observation) {
    return (
      <div className="observation-timeline__product">
        <CoverageStatus
          status="unavailable"
          label={productLabel}
          detail="No observation"
          compact
        />
      </div>
    )
  }

  const sourceUrl = safeExternalUrl(observation.sourceUrl)
  const acquisition = observation.acquiredAt
    ? formatDateTime(observation.acquiredAt)
    : 'Acquisition time unavailable'

  return (
    <div className="observation-timeline__product">
      <CoverageStatus
        status={observation.status}
        label={productLabel}
        detail={`${observation.resolutionMeters} m`}
        compact
      />
      <span className="observation-timeline__acquisition">{acquisition}</span>
      {showSourceLink && sourceUrl && (
        <a
          href={sourceUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={`Source for ${observation.label} (opens in a new tab)`}
        >
          Source <span aria-hidden="true">↗</span>
        </a>
      )}
    </div>
  )
}

export function ObservationTimeline({
  dates,
  selectedDate,
  onSelectDate,
  heading = 'Observation timeline',
  order = 'provided',
  locale = 'en',
  timeZone = 'UTC',
  showSourceLinks = true,
  emptyMessage = 'No observations are available for this event.',
  className,
}: ObservationTimelineProps) {
  const headingId = useId()
  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone,
      }),
    [locale, timeZone],
  )
  const dateTimeFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZone,
        timeZoneName: 'short',
      }),
    [locale, timeZone],
  )
  const orderedDates = useMemo(() => {
    if (order === 'provided') return [...dates]
    return [...dates].sort((left, right) => {
      const difference = dateValue(left.date) - dateValue(right.date)
      return order === 'ascending' ? difference : -difference
    })
  }, [dates, order])

  const formatDate = (value: string) => {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : dateFormatter.format(date)
  }
  const formatDateTime = (value: string) => {
    const date = new Date(value)
    return Number.isNaN(date.getTime())
      ? value
      : dateTimeFormatter.format(date)
  }

  return (
    <section
      className={['observation-timeline', className].filter(Boolean).join(' ')}
      aria-labelledby={headingId}
    >
      <h2 id={headingId}>{heading}</h2>
      {orderedDates.length === 0 ? (
        <p className="observation-timeline__empty">{emptyMessage}</p>
      ) : (
        <ol className="observation-timeline__list">
          {orderedDates.map((entry) => {
            const selected = entry.date === selectedDate
            return (
              <li
                key={entry.date}
                className={[
                  'observation-timeline__item',
                  selected ? 'observation-timeline__item--selected' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <span
                  className="observation-timeline__marker"
                  aria-hidden="true"
                />
                <article>
                  <button
                    type="button"
                    className="observation-timeline__select"
                    aria-pressed={selected}
                    onClick={() => onSelectDate(entry)}
                  >
                    <time dateTime={entry.date}>{formatDate(entry.date)}</time>
                    <strong>{entry.label}</strong>
                  </button>
                  <div className="observation-timeline__products">
                    <ObservationDetails
                      product="sar"
                      observation={entry.observations.sar}
                      formatDateTime={formatDateTime}
                      showSourceLink={showSourceLinks}
                    />
                    <ObservationDetails
                      product="viirs"
                      observation={entry.observations.viirs}
                      formatDateTime={formatDateTime}
                      showSourceLink={showSourceLinks}
                    />
                  </div>
                </article>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
