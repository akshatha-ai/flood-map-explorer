import type { EventDate, SeattleResearchPackage } from '../types'

interface ProcessingProvenanceProps {
  entry: EventDate
  research: SeattleResearchPackage
}

const STEP_KIND_LABELS = {
  human: 'Human decision',
  provider: 'Data provider',
  deterministic: 'Reproducible code',
  'ai-assisted': 'AI-assisted work',
} as const

export function ProcessingProvenance({
  entry,
  research,
}: ProcessingProvenanceProps) {
  const inputs = research.provenance.inputs.filter(
    (input) => input.date === entry.date,
  )

  return (
    <section className="processing-provenance" aria-labelledby="processing-title">
      <details>
        <summary>
          <span className="processing-summary-icon" aria-hidden="true">
            ↳
          </span>
          <span>
            <strong id="processing-title">How this event was processed</strong>
            <small>
              Scene selection, class handling, automation, checksums, and the AI
              boundary
            </small>
          </span>
          <span className="processing-summary-action">View methods</span>
        </summary>

        <div className="processing-body">
          <div className="processing-intro">
            <div>
              <span className="eyebrow">Selected date</span>
              <strong>{entry.label}</strong>
              <small>{entry.date}</small>
            </div>
            <div>
              <span className="eyebrow">Method</span>
              <strong>{research.provenance.methodVersion}</strong>
              <small>
                Generated{' '}
                {new Date(research.generatedAt).toLocaleString('en-US')}
              </small>
            </div>
            <div>
              <span className="eyebrow">Analysis window</span>
              <strong>{research.analysisArea.name}</strong>
              <small>
                {research.analysisArea.commonGridMeters} m ·{' '}
                {research.analysisArea.crs}
              </small>
            </div>
          </div>

          <ol className="processing-steps">
            {research.provenance.steps.map((step) => (
              <li key={step.id}>
                <span className={`processing-kind ${step.kind}`}>
                  {STEP_KIND_LABELS[step.kind]}
                </span>
                <strong>{step.label}</strong>
                <p>{step.detail}</p>
              </li>
            ))}
          </ol>

          <div className="processing-details">
            <article>
              <h3>Class interpretation</h3>
              <ul>
                <li>
                  SIENA class 3 is counted as flood detection; permanent water
                  remains separate.
                </li>
                <li>
                  VIIRS values 101–200 contribute their reported 1–100%
                  floodwater fraction; class 15 records floodwater where a
                  fraction could not be retrieved.
                </li>
                <li>
                  Cloud, shadow, snow, ice, and no-data cells are excluded from
                  the co-observed comparison.
                </li>
                <li>
                  Agreement means intersection ÷ union of product detections.
                  It does not mean either map is correct.
                </li>
              </ul>
            </article>
            <article>
              <h3>Selected source files</h3>
              {inputs.length ? (
                <ul className="source-file-list">
                  {inputs.map((input) => (
                    <li key={`${input.date}-${input.product}`}>
                      <a href={input.sourceUrl} target="_blank" rel="noreferrer">
                        {input.product === 'siena'
                          ? 'SIENA Sentinel-1 archive'
                          : 'NOAA VIIRS GeoTIFF'}{' '}
                        ↗
                      </a>
                      <span>
                        Acquired {new Date(input.acquiredAt).toLocaleString('en-US')}
                      </span>
                      <code title={input.sha256}>
                        SHA-256 {input.sha256.slice(0, 14)}…
                      </code>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No research source file is registered for this date.</p>
              )}
            </article>
          </div>

          <aside className="ai-boundary">
            <strong>What AI did—and did not do</strong>
            <p>
              AI tools helped explore documentation, write and review software,
              and design tests. SIENA and NOAA produced the satellite flood
              classes; deterministic code clips, aligns, summarizes, and
              displays them. No generative AI model labeled flood pixels or
              changed the provider classifications.
            </p>
          </aside>
        </div>
      </details>
    </section>
  )
}
