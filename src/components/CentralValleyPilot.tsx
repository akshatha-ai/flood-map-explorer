import { useEffect, useState } from 'react'
interface Pilot {
  statistics: {
    eligibleCells: number
    nativeCells: number
    eligiblePercent: number
  }
  timing: { gapToCompositeHours: number }
}
const base = import.meta.env.BASE_URL + 'research/central-valley/'
export function CentralValleyPilot() {
  const [result, setResult] = useState<Pilot | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetch(base + 'result.json', { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error('Pilot unavailable')
        return r.json()
      })
      .then((r) => {
        if (r.schemaVersion !== 1 || !r.statistics || !r.timing)
          throw Error('Invalid pilot')
        setResult(r)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [])
  if (!result)
    return (
      <section className="national-evidence">
        <h2>Central Valley research pilot</h2>
        <p>
          {failed
            ? 'The pilot record could not be loaded.'
            : 'Loading the historical pilot…'}
        </p>
        <a href={base + 'proposal.md'}>Read the research proposal</a>
      </section>
    )
  return (
    <section className="national-evidence" aria-labelledby="valley-pilot-title">
      <span className="eyebrow">Research pilot · January 14, 2026</span>
      <h2 id="valley-pilot-title">
        Central Valley: compare only what the observations support
      </h2>
      <p>
        This fixed historical experiment is separate from the selected map date.
        It tests a small area using one SIENA acquisition and a VIIRS daily
        composite. SIENA is aggregated onto native VIIRS cells, with missing
        observations and reference water excluded.
      </p>
      <p>
        <strong>
          {result.statistics.eligibleCells.toLocaleString()} of{' '}
          {result.statistics.nativeCells.toLocaleString()} cells (
          {result.statistics.eligiblePercent.toFixed(1)}%) have eligible spatial
          support.
        </strong>{' '}
        These are neighboring cells from one scene, not independent validation
        samples.
      </p>
      <p>
        <strong>Headline comparison withheld:</strong> the SAR pass ends{' '}
        {result.timing.gapToCompositeHours.toFixed(1)} hours before the VIIRS
        composite interval. That exceeds the pilot’s illustrative six-hour gate.
        Contributing times for individual VIIRS pixels are unavailable.
      </p>
      <details>
        <summary>Explore the pilot, methods and proposal</summary>
        <img
          src={base + 'comparison.png'}
          alt="Exploratory SAR and VIIRS water fractions on the same native VIIRS grid, with excluded cells shown in gray and eligible support shown separately."
          loading="lazy"
          style={{ width: '100%', height: 'auto' }}
        />
        <p>
          The image illustrates spatial differences; it is not an accuracy
          assessment. GDAL weighted averages approximate footprint aggregation.
          The thresholds and water definitions need validation before a paper
          experiment.
        </p>
        <p>
          SIENA crop, merge and reprojection checks passed on the source scene.
          A small ESA WorldCover sample was read using the provider’s ancillary
          tile index. No flood detector or uncertainty model was trained.
        </p>
        <ul>
          <li>
            <a href={base + 'proposal.md'} target="_blank" rel="noreferrer">
              Read the research proposal and questions for Henry
            </a>
          </li>
          <li>
            <a href={base + 'central-valley.ipynb'} download>
              Download the reproducible notebook
            </a>
          </li>
          <li>
            <a href={base + 'result.json'} target="_blank" rel="noreferrer">
              Source checksums, timing and method record
            </a>
          </li>
          <li>
            <a href={base + 'pairs.csv'} download>
              Download diagnostic cell pairs (CSV)
            </a>
          </li>
        </ul>
      </details>
    </section>
  )
}
