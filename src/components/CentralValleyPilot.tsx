import { useEffect, useState } from 'react'
interface Pilot {
  schemaVersion: 3
  date: string
  viirs: { date: string }
  statistics: {
    eligibleCells: number
    nativeCells: number
    eligiblePercent: number
  }
  timing: {
    minimumIntervalSeparationHours: number
    maximumIntervalSeparationHours: number
    illustrativeGateHours: number
    headlineComparisonEligible: boolean
  }
}
const base = import.meta.env.BASE_URL + 'research/central-valley/'
export function CentralValleyPilot() {
  const [result, setResult] = useState<Pilot | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetch(base + 'result.json', { signal: controller.signal, cache: 'no-cache' })
      .then((r) => {
        if (!r.ok) throw Error('Pilot unavailable')
        return r.json()
      })
      .then((r) => {
        if (
          r.schemaVersion !== 3 ||
          typeof r.date !== 'string' ||
          typeof r.viirs?.date !== 'string' ||
          !Number.isFinite(r.statistics?.eligibleCells) ||
          !Number.isFinite(r.statistics?.nativeCells) ||
          !Number.isFinite(r.statistics?.eligiblePercent) ||
          !Number.isFinite(r.timing?.minimumIntervalSeparationHours) ||
          !Number.isFinite(r.timing?.maximumIntervalSeparationHours) ||
          !Number.isFinite(r.timing?.illustrativeGateHours) ||
          r.timing.minimumIntervalSeparationHours < 0 ||
          r.timing.maximumIntervalSeparationHours < r.timing.minimumIntervalSeparationHours ||
          r.timing.illustrativeGateHours < 0 ||
          r.timing.headlineComparisonEligible !==
            (r.timing.maximumIntervalSeparationHours <= r.timing.illustrativeGateHours)
        )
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
        SAR acquisition: {result.date}. Nearest VIIRS daily composite:{' '}
        {result.viirs.date}. Pairing uses observation intervals, not matching
        calendar dates.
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
        <strong>
          {result.timing.headlineComparisonEligible
            ? 'Illustrative timing gate passed:'
            : 'Headline comparison withheld:'}
        </strong>{' '}
        possible separation across the reported intervals is{' '}
        {result.timing.minimumIntervalSeparationHours.toFixed(2)}–
        {result.timing.maximumIntervalSeparationHours.toFixed(2)} hours. The
        conservative timing rule compares the maximum with an illustrative{' '}
        {result.timing.illustrativeGateHours}-hour gate.
        Contributing times for individual VIIRS pixels are unavailable.
        Passing this gate would not establish accuracy.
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
          SIENA cropping and merging feed the fraction calculation. Its ancillary
          discovery and nearest-neighbor reprojection provide WorldCover 2020
          land-cover context at each VIIRS cell center. Land cover is not reference
          truth. No flood detector or uncertainty model was trained.
        </p>
        <p>
          Clear-land pixels are plotted as zero only for the naive diagnostic.
          A separate 0–30% sensitivity scenario explores the unresolved VIIRS
          reporting range; it is not a verified measurement bound.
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
