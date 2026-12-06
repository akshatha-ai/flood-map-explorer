import { SourceReferences } from './components/SourceReferences'
import { DailyUpdateStatus } from './components/DailyUpdateStatus'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { NationalEvidence } from './components/NationalEvidence'
import { FloodMap } from './components/FloodMap'
import { GaugeHydrograph } from './components/GaugeHydrograph'
import {
  GlobalSearch,
  type GlobalSearchResult,
} from './components/GlobalSearch'
import { LearningCenter } from './components/LearningCenter'
import { NewsPanel } from './components/NewsPanel'
import { ProcessingProvenance } from './components/ProcessingProvenance'
import { ProductGuide } from './components/ProductGuide'
import { CentralValleyPilot } from './components/CentralValleyPilot'
import { FloodLossModel } from './components/FloodLossModel'
import { ResearchSummary } from './components/ResearchSummary'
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

function defaultRange(event: FloodEvent) {
  if (event.id === 'seattle-2025') return { from: '2025-12-14', to: '2025-12-19' }
  return { from: event.startDate, to: event.endDate ?? event.dates.at(-1)?.date ?? event.startDate }
}

function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}

function eventHasCoverage(event: FloodEvent) {
  return event.dates.some((entry) =>
    Object.values(entry.observations).some(
      (observation) => observation?.status === 'available',
    ),
  )
}

const SECTIONS = [
  { id: 'events', label: 'Events', icon: 'layers' },
  { id: 'maps', label: 'Explore maps', icon: 'map' },
  { id: 'research', label: 'Research', icon: 'chart' },
  { id: 'sources', label: 'Sources & methods', icon: 'layers' },
  { id: 'help', label: 'Help', icon: 'help' },
] as const

type Section = (typeof SECTIONS)[number]['id']
function initialSection(): Section {
  if (window.location.hash === '#how-to-read') return 'help'
  const requested = initialParameter('view')
  return SECTIONS.find((item) => item.id === requested)?.id ?? 'maps'
}

function NavIcon({ kind }: { kind: string }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === 'map' ? <><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3Z" /><path d="M9 3v15M15 6v15" /></> :
      kind === 'chart' ? <><path d="M4 3v17h17M7 14l4-5 4 3 5-7" /></> :
      kind === 'layers' ? <><path d="m12 3 10 5-10 5L2 8ZM2 12l10 5 10-5M2 16l10 5 10-5" /></> :
      <><circle cx="12" cy="12" r="9" /><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4M12 17h.01" /></>}
  </svg>
}

function App() {
  const [catalog, setCatalog] = useState<FloodCatalog | null>(null)
  const [selectedEventId, setSelectedEventId] = useState(() =>
    initialParameter('event'),
  )
  const [selectedDate, setSelectedDate] = useState(() =>
    initialParameter('date'),
  )
  const [range, setRange] = useState({ from: '', to: '' })
  const [focus, setFocus] = useState<{
    center: [number, number]
    zoom: number
    label: string
    hasCoverage: boolean
  } | null>(null)
  const [section, setSection] = useState<Section>(initialSection)
  const [mapView,setMapView] = useState<{eventId:string;center:[number,number];zoom:number}|null>(null)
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
        const from = initialParameter('from')
        const to = initialParameter('to')
        const nextRange = validDate(from) && validDate(to) && from <= to ? { from, to } : defaultRange(event)
        setRange(nextRange)
        setSelectedDate(requestedDate || defaultDate(event))
        const lat=Number(initialParameter('lat')),lon=Number(initialParameter('lon')),zoom=Number(initialParameter('zoom'))
        if(initialParameter('lat')&&initialParameter('lon')&&Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=85&&Math.abs(lon)<=180)
          setFocus({center:[lat,lon],zoom:Math.max(6,Math.min(16,zoom||9)),label:'Shared location',hasCoverage:true})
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

  const availableEntries = useMemo(() => selectedEvent?.dates.filter((entry) =>
    entry.date >= range.from && entry.date <= range.to &&
    Object.values(entry.observations).some((observation) => observation?.status === 'available'),
  ).sort((a, b) => a.date.localeCompare(b.date)) ?? [], [selectedEvent, range])

  const selectedEntry = useMemo<EventDate | null>(() => {
    if (!selectedEvent) return null
    return availableEntries.find((entry) => entry.date === selectedDate) ?? availableEntries.at(-1) ?? {
      date: range.from || selectedEvent.startDate,
      label: 'No observations in this date range',
      observations: {},
    }
  }, [selectedDate, selectedEvent, availableEntries, range.from])

  useEffect(() => {
    if (!selectedEvent || !selectedEntry) return
    const url = new URL(window.location.href)
    url.searchParams.set('event', selectedEvent.id)
    url.searchParams.set('date', selectedEntry.date)
    url.searchParams.set('view', section)
    url.searchParams.set('from', range.from)
    url.searchParams.set('to', range.to)
    if (url.hash === '#how-to-read' && section !== 'help') url.hash = ''
    const sharedView=mapView?.eventId===selectedEvent.id?mapView:focus
    if (sharedView) {
      url.searchParams.set('lat', sharedView.center[0].toFixed(5))
      url.searchParams.set('lon', sharedView.center[1].toFixed(5))
      url.searchParams.set('zoom', String(sharedView.zoom))
    } else {
      url.searchParams.delete('lat')
      url.searchParams.delete('lon')
      url.searchParams.delete('zoom')
    }
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  }, [focus, selectedEntry, selectedEvent, section, range, mapView])

  const selectEvent = useCallback((event: FloodEvent) => {
    setSection('maps')
    setSelectedEventId(event.id)
    setSelectedDate(defaultDate(event)); setRange(defaultRange(event))
    setFocus(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  const selectPlace = useCallback(
    (label: string, center: [number, number], zoom = 9) => {
      if (!catalog) return
      setSection('maps')
      const matchingEvent = eventAtPoint(
        [...(selectedEvent?.mode === 'national' ? [selectedEvent] : []), ...catalog.events],
        center[0],
        center[1],
      )
      if (matchingEvent && matchingEvent.id !== selectedEvent?.id) {
        setSelectedEventId(matchingEvent.id)
        setSelectedDate(defaultDate(matchingEvent)); setRange(defaultRange(matchingEvent))
      }
      setFocus({
        center,
        zoom,
        label,
        hasCoverage: Boolean(matchingEvent),
      })
    },
    [catalog, selectedEvent],
  )

  const selectSearchResult = useCallback(
    (result: GlobalSearchResult) => {
      if (result.kind === 'event') {
        selectEvent(result.event)
        return
      }
      if (result.kind === 'zone') {
        setSection('maps')
        setSelectedEventId(result.event.id)
        if(result.event.id !== selectedEvent?.id) {setSelectedDate(defaultDate(result.event)); setRange(defaultRange(result.event))}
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
    [selectEvent, selectPlace, selectedEvent?.id],
  )

  const navigate = useCallback((next: Section) => {
    const url = new URL(window.location.href)
    url.searchParams.set('view', next)
    url.hash = ''
    window.history.pushState(null, '', `${url.pathname}${url.search}`)
    setSection(next)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [])
  const openGuide = useCallback(() => navigate('help'), [navigate])
  useEffect(() => {
    const onPopState = () => setSection(initialSection())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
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
        <span className="eyebrow">FloodLens U.S. explorer</span>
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
        <p>Loading U.S. satellite observations…</p>
      </main>
    )
  }

  const orderedEvents = [...catalog.events].sort((a, b) => b.startDate.localeCompare(a.startDate) || a.name.localeCompare(b.name))
  const currentResearch = research?.eventId === selectedEvent.id ? research : null
  const sectionTitle = SECTIONS.find((item) => item.id === section)!.label
  const formatDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  })

  return (
    <div className="dashboard-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <aside className="app-sidebar" aria-label="FloodLens navigation">
        <a className="brand" href="./" aria-label="FloodLens home">
          <span className="brand-symbol">≈</span>
          <span><strong>FloodLens</strong><small>Satellite flood explorer</small></span>
        </a>
        <nav className="section-nav" aria-label="Main sections">
          {catalog.events.find(e=>e.mode==='national') && <button onClick={()=>selectEvent(catalog.events.find(e=>e.mode==='national')!)}><NavIcon kind="map"/><span>U.S. daily view</span></button>}
          {SECTIONS.map((item) => (
            <button key={item.id} type="button" aria-current={section === item.id ? 'page' : undefined}
              onClick={() => navigate(item.id)}>
              <NavIcon kind={item.icon} /><span>{item.label}</span>
            </button>
          ))}
        </nav>
      </aside>

      <div className="dashboard-main">
        <header className="dashboard-topbar">
          <span className="section-breadcrumb">{sectionTitle}</span>
          <GlobalSearch events={catalog.events} onSelect={selectSearchResult} />
          <button type="button" className="share-button" onClick={shareEvent}>{shareState}</button>
        </header>
        <main id="main-content" className="dashboard-content" tabIndex={-1}>
          {section !== 'help' && <header className="page-heading">
            <div>
              {section !== 'events' && <div className="event-context"><span>{selectedEvent.country}</span><span> / </span><span>{selectedEvent.mode === 'national' ? 'Daily satellite observations' : selectedEvent.status === 'archive' ? 'Past event' : selectedEvent.status}</span></div>}
              <h1>{section === 'maps' ? selectedEvent.name : sectionTitle}</h1>
              {section !== 'maps' && <p>{section === 'events' ? 'Flood events, newest first. Select an event to explore its map.' : selectedEvent.name}</p>}
            </div>
            {section !== 'events' && selectedEvent.severity !== 'unknown' && <span className={`severity-pill ${selectedEvent.severity}`}>{selectedEvent.severity} alert</span>}
          </header>}

          {section !== 'help' && section !== 'events' && <div className="date-toolbar" aria-label="Study period and observations">
            <div className="date-range-field">
              <label htmlFor="date-from" className="date-picker-label">From</label>
              <input id="date-from" type="date" className="observation-date-picker" value={range.from}
                onChange={(change) => {
                  const from = change.target.value
                  if (validDate(from)) setRange({ from, to: from > range.to ? from : range.to })
                }} />
            </div>
            <div className="date-range-field">
              <label htmlFor="date-to" className="date-picker-label">To</label>
              <input id="date-to" type="date" className="observation-date-picker" value={range.to}
                onChange={(change) => {
                  const to = change.target.value
                  if (validDate(to)) setRange({ from: to < range.from ? to : range.from, to })
                }} />
            </div>
            <div className="date-range-field">
              <label htmlFor="observation-date" className="date-picker-label">Observation date</label>
              <select id="observation-date" className="observation-date-picker"
                value={availableEntries.length ? selectedEntry.date : ''} disabled={!availableEntries.length}
                onChange={(change) => setSelectedDate(change.target.value)}>
                {availableEntries.length ? availableEntries.map((entry) =>
                  <option key={entry.date} value={entry.date}>{formatDate(entry.date)}</option>,
                ) : <option value="">No observations</option>}
              </select>
            </div>
            <span className="date-availability" role="status">{availableEntries.length
              ? `${availableEntries.length} observation date${availableEntries.length === 1 ? '' : 's'} in range · Maps show the selected date.`
              : 'No observations in this date range.'}</span>
          </div>}

          {section === 'events' && <section className="event-directory" aria-label="Flood events, newest first">
            <div className="event-directory-heading"><span>Event</span><span>Start date</span></div>
            {orderedEvents.map((event) => <button type="button" className="event-directory-row"
              key={event.id} onClick={() => selectEvent(event)}>
              <span className="event-directory-info"><strong>{event.name}</strong><span>{event.region} · {event.country}</span></span>
              <time dateTime={event.startDate}>{formatDate(event.startDate)}</time>
              <span className="event-directory-arrow" aria-hidden="true">↗</span>
            </button>)}
          </section>}

          <div className="section-panel map-page" hidden={section !== 'maps'}>
            <FloodMap event={selectedEvent} entry={selectedEntry} focus={focus}
              research={currentResearch} active={section === 'maps'} onViewChange={setMapView} />
            <div className="map-footnote">
              <span>Compare the same location and date. Transparent areas are not necessarily dry.</span>
              <button type="button" onClick={openGuide}>How to read the map ↗</button>
            </div>
          </div>

          {section === 'research' && <div className="section-panel research-page">
            <p className="page-description">Connect the satellite observations to river conditions and comparable coverage.</p>
            {selectedEvent.mode === 'national' ? <><CentralValleyPilot /><FloodLossModel /><NationalEvidence entry={selectedEntry} /></> : currentResearch ? <>
              <GaugeHydrograph entry={selectedEntry} research={currentResearch} />
              <ResearchSummary entry={selectedEntry} research={currentResearch} />
              {selectedEvent.id === 'seattle-2025' && <FloodLossModel initialRegion="king" />}
            </> : <div className="section-empty" role="status">
              <NavIcon kind="chart" />
              <h2>{researchError && selectedEvent.id === 'seattle-2025' ? 'Research details unavailable' : selectedEvent.id === 'seattle-2025' ? 'Loading research…' : 'No research package for this event'}</h2>
              <p>{researchError && selectedEvent.id === 'seattle-2025' ? researchError : 'The Seattle archive includes a USGS hydrograph and a comparison of the two satellite products.'}</p>
              {selectedEvent.id !== 'seattle-2025' && <button type="button" onClick={() => {
                const event = catalog.events.find((item) => item.id === 'seattle-2025')
                if (event) { setSelectedEventId(event.id); setSelectedDate(defaultDate(event)); setRange(defaultRange(event)); setFocus(null) }
              }}>View Seattle research</button>}
            </div>}
          </div>}

          {section === 'sources' && <div className="section-panel sources-page">
            <p className="page-description">Review the products, original files, processing steps, and event reports.</p>
            {selectedEvent.mode === 'national' && <NationalEvidence entry={selectedEntry} />}
            <SourceReferences />
            {selectedEvent.mode === 'national' && <DailyUpdateStatus />}
            <ProductGuide event={selectedEvent} entry={selectedEntry} onOpenGuide={openGuide} />
            {currentResearch && <ProcessingProvenance entry={selectedEntry} research={currentResearch} />}
            <section className="source-event-note">
              <h2>Event context</h2><p>{selectedEvent.summary}</p>
              <p>{selectedEvent.caveat}</p>
              <a href={selectedEvent.sourceUrl} target="_blank" rel="noreferrer">{selectedEvent.source} ↗</a>
              <span>Updated {new Date(selectedEvent.updatedAt).toLocaleDateString('en-US')}</span>
            </section>
            <NewsPanel items={selectedEvent.news} />
          </div>}

          {section === 'help' && <LearningCenter embedded onClose={() => navigate('maps')} />}
        </main>
      </div>
    </div>
  )
}

export default App
