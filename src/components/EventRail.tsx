import { useId } from 'react'
import { CoverageStatus } from './CoverageStatus'
import type {
  CoverageStatus as CoverageState,
  EventSeverity,
  EventStatus,
  FloodEvent,
  ProductKey,
} from '../types'

export interface EventRailProps {
  events: readonly FloodEvent[]
  selectedEventId?: string | null
  onSelectEvent: (event: FloodEvent) => void
  showArchived?: boolean
  heading?: string
  emptyMessage?: string
  className?: string
}

const STATUS_ORDER: readonly EventStatus[] = [
  'active',
  'monitoring',
  'archive',
]

const STATUS_LABELS: Record<EventStatus, string> = {
  active: 'Active events',
  monitoring: 'Monitoring',
  archive: 'Archive',
}

const SEVERITY_LABELS: Record<EventSeverity, string> = {
  red: 'Severe',
  orange: 'Significant',
  green: 'Lower severity',
  unknown: 'Severity unknown',
}

const PRODUCT_LABELS: Record<ProductKey, string> = {
  sar: 'SAR',
  viirs: 'VIIRS',
}

const dateFormatter = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : dateFormatter.format(date)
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

function summarizeProduct(event: FloodEvent, product: ProductKey) {
  const observations = event.dates.flatMap((date) => {
    const observation = date.observations[product]
    return observation ? [observation] : []
  })
  const availableCount = observations.filter(
    (observation) => observation.status === 'available',
  ).length

  let status: CoverageState
  if (observations.length === 0) {
    status = 'unavailable'
  } else if (
    observations.some((observation) => observation.status === 'processing')
  ) {
    status = 'processing'
  } else if (availableCount > 0) {
    status = 'available'
  } else if (
    observations.some((observation) => observation.status === 'stale')
  ) {
    status = 'stale'
  } else {
    status = 'unavailable'
  }

  return {
    status,
    detail: `${availableCount}/${event.dates.length} dates`,
  }
}

function EventCard({
  event,
  selected,
  onSelect,
}: {
  event: FloodEvent
  selected: boolean
  onSelect: () => void
}) {
  const sourceUrl = safeExternalUrl(event.sourceUrl)

  return (
    <article
      className={[
        'event-rail__card',
        selected ? 'event-rail__card--selected' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-event-status={event.status}
      data-event-severity={event.severity}
    >
      <button
        type="button"
        className="event-rail__select"
        aria-pressed={selected}
        onClick={onSelect}
      >
        <span className="event-rail__card-header">
          <span
            className={`event-rail__severity event-rail__severity--${event.severity}`}
          >
            <span aria-hidden="true" />
            {SEVERITY_LABELS[event.severity]}
          </span>
          <time dateTime={event.updatedAt}>
            Updated {formatDate(event.updatedAt)}
          </time>
        </span>
        <strong>{event.name}</strong>
        <span className="event-rail__location">
          {event.region}, {event.country}
        </span>
        <span className="event-rail__summary">{event.summary}</span>
      </button>

      <div
        className="event-rail__coverage"
        aria-label={`${event.name} data coverage`}
      >
        {(['sar', 'viirs'] as const).map((product) => {
          const coverage = summarizeProduct(event, product)
          return (
            <CoverageStatus
              key={product}
              status={coverage.status}
              label={PRODUCT_LABELS[product]}
              detail={coverage.detail}
              compact
            />
          )
        })}
      </div>

      <div className="event-rail__meta">
        <time dateTime={event.startDate}>
          Started {formatDate(event.startDate)}
        </time>
        {sourceUrl ? (
          <a
            href={sourceUrl}
            target="_blank"
            rel="noreferrer"
            aria-label={`${event.source} (opens in a new tab)`}
          >
            {event.source} <span aria-hidden="true">↗</span>
          </a>
        ) : (
          <span>{event.source}</span>
        )}
      </div>
    </article>
  )
}

export function EventRail({
  events,
  selectedEventId,
  onSelectEvent,
  showArchived = true,
  heading = 'Flood events',
  emptyMessage = 'No flood events are available.',
  className,
}: EventRailProps) {
  const headingId = useId()
  const visibleStatuses = showArchived
    ? STATUS_ORDER
    : STATUS_ORDER.filter((status) => status !== 'archive')
  const visibleEvents = events.filter(
    (event) => showArchived || event.status !== 'archive',
  )

  return (
    <aside
      className={['event-rail', className].filter(Boolean).join(' ')}
      aria-labelledby={headingId}
    >
      <h2 id={headingId}>{heading}</h2>
      {visibleEvents.length === 0 && (
        <p className="event-rail__empty">{emptyMessage}</p>
      )}

      {visibleStatuses.map((status) => {
        const statusEvents = visibleEvents.filter(
          (event) => event.status === status,
        )
        if (statusEvents.length === 0) return null

        return (
          <section
            key={status}
            className={`event-rail__group event-rail__group--${status}`}
            aria-labelledby={`${headingId}-${status}`}
          >
            <h3 id={`${headingId}-${status}`}>
              {STATUS_LABELS[status]}
              <span aria-label={`${statusEvents.length} events`}>
                {statusEvents.length}
              </span>
            </h3>
            <div className="event-rail__cards">
              {statusEvents.map((event) => (
                <EventCard
                  key={event.id}
                  event={event}
                  selected={event.id === selectedEventId}
                  onSelect={() => onSelectEvent(event)}
                />
              ))}
            </div>
          </section>
        )
      })}
    </aside>
  )
}
