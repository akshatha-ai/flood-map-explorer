import { useEffect, useMemo, useState } from 'react'
import { FloodMap } from './components/FloodMap'
import { LearningCenter } from './components/LearningCenter'
import { ProductGuide } from './components/ProductGuide'
import { loadManifest } from './lib/manifest'
import type { FloodManifest } from './types'

function App() {
  const [manifest, setManifest] = useState<FloodManifest | null>(null)
  const [selectedDate, setSelectedDate] = useState('')
  const [error, setError] = useState('')
  const [showGuide, setShowGuide] = useState(
    () => window.location.hash === '#how-to-read',
  )

  useEffect(() => {
    const controller = new AbortController()
    loadManifest(controller.signal)
      .then((result) => {
        setManifest(result)
        setSelectedDate(result.dates[0].date)
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        setError(
          reason instanceof Error ? reason.message : 'Could not load map data.',
        )
      })
    return () => controller.abort()
  }, [])

  const entry = useMemo(
    () => manifest?.dates.find((item) => item.date === selectedDate),
    [manifest, selectedDate],
  )

  const openGuide = () => {
    window.history.replaceState(null, '', '#how-to-read')
    setShowGuide(true)
  }

  const closeGuide = () => {
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${window.location.search}`,
    )
    setShowGuide(false)
  }

  if (error) {
    return (
      <main className="fatal-state">
        <span className="eyebrow">Flood map explorer</span>
        <h1>Map data is unavailable</h1>
        <p>{error}</p>
        <button type="button" onClick={() => window.location.reload()}>
          Try again
        </button>
      </main>
    )
  }

  if (!manifest || !entry) {
    return (
      <main className="app-loading" aria-live="polite">
        <span className="brand-symbol">≈</span>
        <p>Loading the Seattle flood event…</p>
      </main>
    )
  }

  return (
    <div className="app-shell">
      <header className="site-header">
        <a className="brand" href="./" aria-label="FloodLens home">
          <span className="brand-symbol">≈</span>
          <span>
            <strong>FloodLens</strong>
            <small>Satellite map comparison</small>
          </span>
        </a>
        <div className="header-actions">
          <button type="button" className="guide-link" onClick={openGuide}>
            <span aria-hidden="true">?</span>
            How to read this map
          </button>
          <div className="event-badge">
            <span className="event-dot" />
            Seattle-area event · Dec 2025
          </div>
        </div>
      </header>

      <main>
        <section className="intro">
          <div>
            <span className="eyebrow">SIENA × NOAA VIIRS</span>
            <h1>See the flood from two different satellites.</h1>
          </div>
          <p>
            Compare a detailed radar snapshot with a broad daily optical map.
            The maps stay on the same place as you pan and zoom, making
            agreements—and important differences—visible.
          </p>
        </section>

        <section className="date-panel" aria-labelledby="date-heading">
          <div>
            <span className="control-label" id="date-heading">
              Observation date
            </span>
            <div className="date-options">
              {manifest.dates.map((dateEntry) => (
                <button
                  key={dateEntry.date}
                  type="button"
                  className={selectedDate === dateEntry.date ? 'active' : ''}
                  onClick={() => setSelectedDate(dateEntry.date)}
                  aria-pressed={selectedDate === dateEntry.date}
                >
                  <span>
                    {new Date(`${dateEntry.date}T12:00:00Z`).toLocaleDateString(
                      'en-US',
                      { month: 'short', day: 'numeric', timeZone: 'UTC' },
                    )}
                  </span>
                  <small>{dateEntry.eventLabel}</small>
                </button>
              ))}
            </div>
          </div>
          <p className="date-context">
            <strong>{entry.eventLabel}</strong>
            {entry.date === '2025-12-14'
              ? ' — compare conditions as the event develops.'
              : ' — compare conditions three days later.'}
          </p>
        </section>

        <div className="workspace">
          <FloodMap entry={entry} areaBounds={manifest.area.bounds} />
          <ProductGuide
            entry={entry}
            legends={manifest.legends}
            onOpenGuide={openGuide}
          />
        </div>

        <section className="takeaway">
          <span className="takeaway-icon" aria-hidden="true">
            i
          </span>
          <div>
            <strong>Use this as a comparison—not an emergency alert.</strong>
            <p>
              Satellite classifications may contain false detections or miss
              flooded areas. Follow local authorities and the National Weather
              Service for safety decisions.
            </p>
          </div>
        </section>
      </main>

      <footer>
        <span>Educational demo · Optimized previews served with this site.</span>
        <div>
          <button type="button" className="footer-guide-link" onClick={openGuide}>
            Glossary & FAQ
          </button>
          <a
            href="https://www.star.nesdis.noaa.gov/jpss/flood.php"
            target="_blank"
            rel="noreferrer"
          >
            NOAA VIIRS Flood Mapping
          </a>
        </div>
      </footer>
      {showGuide && <LearningCenter onClose={closeGuide} />}
    </div>
  )
}

export default App
