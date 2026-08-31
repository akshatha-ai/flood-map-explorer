import type { FloodDate, FloodManifest, ProductKey } from '../types'

interface ProductGuideProps {
  entry: FloodDate
  legends: FloodManifest['legends']
  onOpenGuide: () => void
}

const dateTimeFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
  timeZoneName: 'short',
})

function ProductLegend({
  product,
  legends,
}: {
  product: ProductKey
  legends: FloodManifest['legends']
}) {
  return (
    <div className="legend-list">
      {legends[product].map((item) => (
        <div className="legend-item" key={`${product}-${item.value}`}>
          <span className="legend-swatch" style={{ background: item.color }} />
          <span>{item.label}</span>
        </div>
      ))}
    </div>
  )
}

function formatAcquisition(value: string | null) {
  return value ? dateTimeFormatter.format(new Date(value)) : 'Time unavailable'
}

export function ProductGuide({
  entry,
  legends,
  onOpenGuide,
}: ProductGuideProps) {
  return (
    <aside className="guide" aria-label="Product guide and map legend">
      <div className="guide-heading">
        <span className="eyebrow">Reading the map</span>
        <h2>Two sensors, two views of water</h2>
        <p>
          Pan or zoom either map; its partner follows. Hover to place a matching
          location marker on both maps.
        </p>
      </div>

      <article className="product-card siena-card">
        <div className="product-title">
          <span className="product-mark">S1</span>
          <div>
            <h3>SIENA Sentinel-1 SAR</h3>
            <span>Sharper detail · 30 m pixels</span>
          </div>
        </div>
        <p>
          Radar sends microwave pulses to the ground, so it can observe through
          clouds and at night. It captures one satellite pass rather than a
          daily composite.
        </p>
        <ProductLegend product="siena" legends={legends} />
        <div className="source-meta">
          <span>{formatAcquisition(entry.siena.acquiredAt)}</span>
          <a href={entry.siena.url} target="_blank" rel="noreferrer">
            SIENA source archive ↗
          </a>
        </div>
      </article>

      <article className="product-card viirs-card">
        <div className="product-title">
          <span className="product-mark">V</span>
          <div>
            <h3>NOAA/JPSS VIIRS</h3>
            <span>Daily overview · 375 m pixels</span>
          </div>
        </div>
        <p>
          VIIRS uses visible and infrared light. Its daily composite covers a
          wider area, but clouds and winter shadows can obscure the surface.
        </p>
        <ProductLegend product="viirs" legends={legends} />
        <div className="source-meta">
          <span>Composite starts {formatAcquisition(entry.viirs.acquiredAt)}</span>
          <a href={entry.viirs.url} target="_blank" rel="noreferrer">
            Archived VIIRS GeoTIFF ↗
          </a>
        </div>
      </article>

      <details className="interpretation-note">
        <summary>Why don’t the flood shapes match exactly?</summary>
        <p>
          A single VIIRS pixel is about 156 times the area of a 30 m SIENA
          pixel. VIIRS reports the estimated flooded fraction inside that larger
          cell, while SIENA classifies finer radar pixels during a specific
          overpass. Timing, clouds, vegetation, terrain, and each algorithm’s
          water baseline also affect the result.
        </p>
      </details>
      <button type="button" className="learn-more-button" onClick={onOpenGuide}>
        <span aria-hidden="true">?</span>
        Open the novice guide, FAQ & glossary
      </button>
    </aside>
  )
}
