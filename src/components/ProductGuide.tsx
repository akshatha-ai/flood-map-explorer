import type {
  EventDate,
  FloodEvent,
  Observation,
  ProductKey,
} from '../types'

interface ProductGuideProps {
  event: FloodEvent
  entry: EventDate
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

function formatAcquisition(value: string | null | undefined) {
  return value ? dateTimeFormatter.format(new Date(value)) : 'Time unavailable'
}

function providerDescription(observation: Observation) {
  if (observation.provider === 'gfm') {
    return 'Copernicus GFM combines three flood-mapping algorithms over near-real-time Sentinel-1 radar scenes. Radar works through clouds and at night.'
  }
  if (observation.provider === 'siena' && observation.layers.some(layer=>layer.kind==='cog')) {
    return 'SIENA classifies radar pixels from the day’s available Sentinel-1 passes. Each scene has its own acquisition time.'
  }
  if (observation.provider === 'siena') {
    return 'SIENA classifies fine Sentinel-1 radar pixels from one satellite pass. Radar works through clouds and at night.'
  }
  return 'VIIRS estimates water-covered fractions from visible and infrared observations composited over a day. Clouds and shadows can limit the view.'
}

function ProductCard({
  product,
  observation,
}: {
  product: ProductKey
  observation?: Observation
}) {
  if (!observation) {
    return (
      <article className={`product-card ${product}-card unavailable-card`}>
        <div className="product-title">
          <span className="product-mark">{product === 'sar' ? 'SAR' : 'V'}</span>
          <div>
            <h3>{product === 'sar' ? 'Radar observation' : 'NOAA/JPSS VIIRS'}</h3>
            <span>Coverage pending or unavailable</span>
          </div>
        </div>
        <p>
          The event can appear before both satellite products are ready. No
          observation from another date is substituted.
        </p>
      </article>
    )
  }

  return (
    <article className={`product-card ${product}-card`}>
      <div className="product-title">
        <span className="product-mark">{product === 'sar' ? 'SAR' : 'V'}</span>
        <div>
          <h3>{observation.label}</h3>
          <span>
            {observation.resolutionMeters} m pixels · {observation.status}
          </span>
        </div>
      </div>
      <p>{providerDescription(observation)}</p>
      <div className="legend-list">
        {observation.legend.map((item) => (
          <div className="legend-item" key={`${item.value}-${item.label}`}>
            <span className="legend-swatch" style={{ background: item.color }} />
            <span>{item.label}</span>
          </div>
        ))}
      </div>
      {observation.qualityNote && (
        <p className="quality-note">{observation.qualityNote}</p>
      )}
      <div className="source-meta">
        <span>{observation.layers.some(layer=>layer.kind==='cog') ? `Source time span: ${formatAcquisition(observation.acquiredAt)} → ${formatAcquisition(observation.periodEnd)}` : formatAcquisition(observation.acquiredAt)}</span>
        <a href={observation.sourceUrl} target="_blank" rel="noreferrer">
          Open provider source ↗
        </a>
        <span>
          {observation.layers.some(layer=>layer.kind==='cog') ? 'Prepared copies in project storage; provider originals linked above' : observation.sourceOwned
            ? 'Archived in project-owned storage'
            : 'Served by the official provider'}
        </span>
      </div>
    </article>
  )
}

export function ProductGuide({
  event,
  entry,
  onOpenGuide,
}: ProductGuideProps) {
  const sar = entry.observations.sar
  const viirs = entry.observations.viirs
  const acquisitionGap =
    event.mode !== 'national' && sar?.acquiredAt && viirs?.acquiredAt
      ? Math.abs(
          new Date(sar.acquiredAt).getTime() -
            new Date(viirs.acquiredAt).getTime(),
        ) /
        (1000 * 60 * 60)
      : null

  return (
    <aside className="guide" aria-label="Product guide and map legend">
      <div className="guide-heading">
        <span className="eyebrow">Reading {event.region}</span>
        <h2>Two sensors, one event area</h2>
        <p>
          Pan or zoom either map; its partner follows. Observation times and
          availability can differ.
        </p>
        {event.mode === 'national' && <span className="time-gap">Acquisition times vary by source. Inspect a point for timestamps.</span>}
        {acquisitionGap !== null && (
          <span className="time-gap">
            Observations are {acquisitionGap.toFixed(1)} hours apart
          </span>
        )}
      </div>

      <ProductCard product="sar" observation={sar} />
      <ProductCard product="viirs" observation={viirs} />
      {viirs && <p className="viirs-reference-link"><a href="data/reference/VIIRs_375_tile_color.clr" download>Download VIIRS color lookup</a> · <a href="https://cimss.ssec.wisc.edu/cspp/viirs_flood_v2.0.shtml" target="_blank" rel="noreferrer">Provider class definitions ↗</a></p>}

      <details className="interpretation-note">
        <summary>Why don’t the flood shapes match exactly?</summary>
        <p>
          Pixel size, acquisition timing, clouds, vegetation, terrain, and each
          provider’s algorithm affect the result. Agreement shows consistency between
          products, not independent proof of accuracy. Disagreement calls for more evidence.
        </p>
      </details>
      <button type="button" className="learn-more-button" onClick={onOpenGuide}>
        <span aria-hidden="true">?</span>
        Open the novice guide, FAQ & glossary
      </button>
    </aside>
  )
}
