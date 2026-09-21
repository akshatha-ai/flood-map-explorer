import type { EventDate } from '../types'

export function NationalEvidence({ entry }: { entry: EventDate }) {
  const sar = entry.observations.sar?.layers ?? [],
    viirs = entry.observations.viirs?.layers ?? []
  const bytes = [...sar, ...viirs].reduce((n, s) => n + (s.bytes ?? 0), 0)
  const first = [...sar, ...viirs][0]
  const manifest =
    first?.url.slice(0, first.url.lastIndexOf('/') + 1) + 'manifest.json'
  return (
    <section
      className="national-evidence"
      aria-label="National archive evidence"
    >
      <h2>What is available on {entry.date}</h2>
      {entry.provisional && <p>Provisional source archive: SIENA may revise this date for one–two days.</p>}
      <p>
        {sar.length} SAR scenes · {viirs.length} VIIRS tiles ·{' '}
        {(bytes / 1e6).toFixed(1)} MB prepared imagery
      </p>
      <p>
        Only the parts needed for your map are requested. Original class values,
        native projections, and missing-data values are preserved.
        Nearest-neighbor overviews support browsing; the point inspector reads
        the full-resolution source pixel.
      </p>
      <p>
        Each converted file was compared pixel for pixel with its source. This
        verifies faithful storage, not flood-detection accuracy. Overlapping SAR
        passes display the latest available class; inspect a point to see each
        acquisition.
      </p>
      {first && (
        <a href={manifest} target="_blank" rel="noreferrer">
          Download source inventory, checksums and compression measurements ↗
        </a>
      )}
      <details>
        <summary>Source files and observation intervals</summary>
        <ul className="national-source-list">
          {[...sar, ...viirs].map((s) => (
            <li key={s.url}>
              <a href={s.sourceUrl} target="_blank" rel="noreferrer">
                {s.sourceFile}
              </a>
              <span>
                {s.acquiredAt} → {s.periodEnd}
              </span>
              <a href={s.url}>Prepared GeoTIFF</a>
            </li>
          ))}
        </ul>
      </details>
      <h3>Comparison limits</h3>
      <p>
        A footprint is not continuous valid coverage. VIIRS cloud, snow, ice and
        missing pixels do not establish dry conditions. Its interval is not the
        acquisition time of a single pixel. The 30 m SAR and 375 m VIIRS pixels
        cannot be treated as equivalent measurements.
      </p>
      <p>
        The scheduled pipeline keeps seven completed UTC days, with January 14, Seattle and Yukon retained permanently. Recent archives can be revised for one–two days. No independent accuracy or calibrated uncertainty is implied by these processing checks.
      </p>
    </section>
  )
}
