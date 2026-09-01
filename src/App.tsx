import { useCallback, useEffect, useMemo, useState } from 'react'
import { CoverageStatus } from './components/CoverageStatus'
import { EventRail } from './components/EventRail'
import { FloodMap } from './components/FloodMap'
import { GaugeHydrograph } from './components/GaugeHydrograph'
import {
  GlobalSearch,
  type GlobalSearchResult,
} from './components/GlobalSearch'
import { LearningCenter } from './components/LearningCenter'
import { NewsPanel } from './components/NewsPanel'
import { ObservationTimeline } from './components/ObservationTimeline'
import { ProcessingProvenance } from './components/ProcessingProvenance'
import { ProductGuide } from './components/ProductGuide'
import { ResearchSummary } from './components/ResearchSummary'
import { presentCatalogHealth } from './lib/catalog-health'
import { eventAtPoint } from './lib/geography'
import { loadCatalog } from './lib/manifest'
import { loadResearchPackage } from './lib/research'
import type {
  EventDate,
  FloodCatalog,
  FloodEvent,
  SeattleResearchPackage,
} from './types'

function initialParameter(name: string) {
  return new URLSearchParams(window.location.search).get(name) ?? ''
}

function defaultDate(event: FloodEvent) {
  const paired = [...event.dates]
    .reverse()
    .find(
      (entry) =>
        entry.observations.sar?.status === 'available' &&
        entry.observations.viirs?.status === 'available',
    )
  return paired?.date ?? event.dates.at(-1)?.date ?? event.startDate
}

function eventHasCoverage(event: FloodEvent) {
  return event.dates.some((entry) =>
    Object.values(entry.observations).some(
      (observation) => observation?.status === 'available',
    ),
  )
}

function App() {
  const [catalog, setCatalog] = useState<FloodCatalog | null>(null)
  const [selectedEventId, setSelectedEventId] = useState(() =>
    initialParameter('event'),
  )
  const [selectedDate, setSelectedDate] = useState(() =>
    initialParameter('date'),
  )
  const [focus, setFocus] = useState<{
    center: [number, number]
    zoom: number
    label: string
    hasCoverage: boolean
  } | null>(null)
  const [showGuide, setShowGuide] = useState(
    () => window.location.hash === '#how-to-read',
  )
  const [shareState, setShareState] = useState('Share event')
  const [error, setError] = useState('')
  const [research, setResearch] = useState<SeattleResearchPackage | null>(null)
  const [researchError, setResearchError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    loadCatalog(controller.signal)
      .then((result) => {
        setCatalog(result)
        const requestedEventId = initialParameter('event')
        const requestedDate = initialParameter('date')
        const requested = result.events.find(
          (event) => event.id === requestedEventId,
        )
        const defaultEvent =
          result.events.find((event) => event.id === 'seattle-2025') ??
          result.events.find(
            (event) => event.status === 'active' && eventHasCoverage(event),
          ) ??
          result.events.find(eventHasCoverage) ??
          result.events[0]
        const event = requested ?? defaultEvent
        setSelectedEventId(event.id)
        if (!event.dates.some((entry) => entry.date === requestedDate)) {
          setSelectedDate(defaultDate(event))
        } else {
          setSelectedDate(requestedDate)
        }
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        setError(
          reason instanceof Error ? reason.message : 'Could not load map data.',
        )
      })
    return () => controller.abort()
  }, [])

  const selectedEvent = useMemo(
    () => catalog?.events.find((event) => event.id === selectedEventId),
    [catalog, selectedEventId],
  )

  useEffect(() => {
    const controller = new AbortController()
    loadResearchPackage(selectedEventId, controller.signal)
      .then((result) => {
        setResearch(result)
        setResearchError('')
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        setResearchError(
          reason instanceof Error
            ? reason.message
            : 'The research package could not be loaded.',
        )
      })
    return () => controller.abort()
  }, [selectedEventId])

  const selectedEntry = useMemo<EventDate | null>(() => {
    if (!selectedEvent) return null
    return (
      selectedEvent.dates.find((entry) => entry.date === selectedDate) ?? {
        date: selectedEvent.startDate,
        label: 'Awaiting satellite coverage',
        observations: {},
      }
    )
  }, [selectedDate, selectedEvent])

  useEffect(() => {
    if (!selectedEvent || !selectedEntry) return
    const url = new URL(window.location.href)
    url.searchParams.set('event', selectedEvent.id)
    url.searchParams.set('date', selectedEntry.date)
    if (focus) {
      url.searchParams.set('lat', focus.center[0].toFixed(5))
      url.searchParams.set('lon', focus.center[1].toFixed(5))
      url.searchParams.set('zoom', String(focus.zoom))
    } else {
      url.searchParams.delete('lat')
      url.searchParams.delete('lon')
      url.searchParams.delete('zoom')
    }
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  }, [focus, selectedEntry, selectedEvent])

  const selectEvent = useCallback((event: FloodEvent) => {
    setSelectedEventId(event.id)
    setSelectedDate(defaultDate(event))
    setFocus(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  const selectPlace = useCallback(
    (label: string, center: [number, number], zoom = 9) => {
      if (!catalog) return
      const matchingEvent = eventAtPoint(
        catalog.events,
        center[0],
        center[1],
      )
      if (matchingEvent) {
        setSelectedEventId(matchingEvent.id)
        setSelectedDate(defaultDate(matchingEvent))
      }
      setFocus({
        center,
        zoom,
        label,
        hasCoverage: Boolean(matchingEvent),
      })
    },
    [catalog],
  )

  const selectSearchResult = useCallback(
    (result: GlobalSearchResult) => {
      if (result.kind === 'event') {
        selectEvent(result.event)
        return
      }
      if (result.kind === 'zone') {
        setSelectedEventId(result.event.id)
        setSelectedDate(defaultDate(result.event))
        setFocus({
          center: result.zone.center,
          zoom: result.zone.zoom,
          label: result.zone.name,
          hasCoverage: true,
        })
        return
      }
      selectPlace(result.label, result.center)
    },
    [selectEvent, selectPlace],
  )

  const openGuide = useCallback(() => {
    window.history.replaceState(null, '', '#how-to-read')
    setShowGuide(true)
  }, [])

  const closeGuide = useCallback(() => {
    const url = new URL(window.location.href)
    url.hash = ''
    window.history.replaceState(null, '', `${url.pathname}${url.search}`)
    setShowGuide(false)
  }, [])

  const shareEvent = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setShareState('Link copied')
    } catch {
      setShareState('Copy unavailable')
    }
    window.setTimeout(() => setShareState('Share event'), 1800)
  }

  if (error) {
    return (
      <main className="fatal-state">
        <span className="eyebrow">FloodLens global explorer</span>
        <h1>Flood data is unavailable</h1>
        <p>{error}</p>
        <button type="button" onClick={() => window.location.reload()}>
          Try again
        </button>
      </main>
    )
  }

  if (!catalog || !selectedEvent || !selectedEntry) {
    return (
      <main className="app-loading" aria-live="polite">
        <span className="brand-symbol">≈</span>
        <p>Loading current global flood events…</p>
      </main>
    )
  }

  const observationCount = Object.keys(selectedEntry.observations).length
  const catalogHealth = presentCatalogHealth(catalog.health)

  return (
    <div className="app-shell">
      <header className="site-header">
        <a className="brand" href="./" aria-label="FloodLens home">
          <span className="brand-symbol">≈</span>
          <span>
            <strong>FloodLens</strong>
            <small>Global satellite flood explorer</small>
          </span>
        </a>
        <div className="header-actions">
          <span
            className={`catalog-health ${catalogHealth.status}`}
            title={catalogHealth.title}
          >
            <i />
            {catalogHealth.label}
          </span>
          <button type="button" className="guide-link" onClick={openGuide}>
            <span aria-hidden="true">?</span>
            How to read this map
          </button>
        </div>
      </header>

      <main>
        <section className="global-intro">
          <div>
            <span className="eyebrow">Flood events × satellite evidence</span>
            <h1>Explore floods anywhere they are reported.</h1>
            <p>
              Search an event or place, then compare radar and optical flood
              observations at the same location.
            </p>
          </div>
          <GlobalSearch
            events={catalog.events}
            onSelect={selectSearchResult}
          />
        </section>

        <EventRail
          events={catalog.events}
          selectedEventId={selectedEvent.id}
          onSelectEvent={selectEvent}
        />

        <section className="event-overview" aria-labelledby="event-title">
          <div>
            <span className={`severity-pill ${selectedEvent.severity}`}>
              {selectedEvent.severity} alert
            </span>
            <span className={`event-status-pill ${selectedEvent.status}`}>
              {selectedEvent.status}
            </span>
            <h2 id="event-title">{selectedEvent.name}</h2>
            <p>{selectedEvent.summary}</p>
            <div className="event-provenance">
              <span>
                Updated{' '}
                {new Date(selectedEvent.updatedAt).toLocaleString('en-US', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </span>
              <a
                href={selectedEvent.sourceUrl}
                target="_blank"
                rel="noreferrer"
              >
                Source: {selectedEvent.source} ↗
              </a>
            </div>
          </div>
          <div className="event-actions">
            <strong>{selectedEvent.region}</strong>
            <span>
              {selectedEvent.country} · {observationCount}/2 products on this
              date
            </span>
            <button type="button" onClick={shareEvent}>
              {shareState}
            </button>
          </div>
        </section>

        <section className="coverage-overview" aria-label="Observation availability">
          {(['sar', 'viirs'] as const).map((product) => {
            const observation = selectedEntry.observations[product]
            return (
              <CoverageStatus
                key={product}
                status={observation?.status ?? 'unavailable'}
                label={product === 'sar' ? 'SAR' : 'VIIRS'}
                detail={
                  observation
                    ? `${observation.label} · ${observation.resolutionMeters} m`
                    : 'No observation on this date'
                }
                ariaLive="polite"
              />
            )
          })}
        </section>

        <ObservationTimeline
          dates={selectedEvent.dates}
          selectedDate={selectedEntry.date}
          onSelectDate={(date) => setSelectedDate(date.date)}
        />

        <div className="workspace">
          <FloodMap
            event={selectedEvent}
            entry={selectedEntry}
            focus={focus}
            research={
              research?.eventId === selectedEvent.id ? research : null
            }
          />
          <ProductGuide
            event={selectedEvent}
            entry={selectedEntry}
            onOpenGuide={openGuide}
          />
        </div>

        {research?.eventId === selectedEvent.id && (
          <div className="research-workspace">
            <ResearchSummary entry={selectedEntry} research={research} />
            <GaugeHydrograph entry={selectedEntry} research={research} />
            <ProcessingProvenance
              entry={selectedEntry}
              research={research}
            />
          </div>
        )}
        {researchError && selectedEvent.id === 'seattle-2025' && (
          <p className="research-error" role="status">
            Research details unavailable: {researchError}
          </p>
        )}

        <section className="event-caveat">
          <span className="takeaway-icon" aria-hidden="true">
            i
          </span>
          <div>
            <strong>Event-specific limitation</strong>
            <p>{selectedEvent.caveat}</p>
          </div>
        </section>

        <NewsPanel items={selectedEvent.news} />

        <section className="takeaway">
          <span className="takeaway-icon" aria-hidden="true">
            !
          </span>
          <div>
            <strong>Satellite evidence is not an emergency alert.</strong>
            <p>
              FloodLens cannot determine water depth, road safety, building
              damage, casualties, or rescue needs. Follow local authorities.
            </p>
          </div>
        </section>
      </main>

      <footer>
        <span>
          Catalog checked{' '}
          {new Date(catalog.health.checkedAt).toLocaleString('en-US')}
        </span>
        <div>
          <button type="button" className="footer-guide-link" onClick={openGuide}>
            Glossary & FAQ
          </button>
          <a
            href="https://www.gdacs.org/"
            target="_blank"
            rel="noreferrer"
          >
            GDACS events
          </a>
          <a
            href="https://global-flood.emergency.copernicus.eu/"
            target="_blank"
            rel="noreferrer"
          >
            Copernicus GFM
          </a>
        </div>
      </footer>
      {showGuide && <LearningCenter onClose={closeGuide} />}
    </div>
  )
}

export default App
