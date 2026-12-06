import { useEffect, useId, useState } from 'react'
import { money } from '../lib/money'

const base = import.meta.env.BASE_URL + 'research/flood-loss/'

interface CurvePoint {
  returnPeriod: number
  loss: number
}

interface HistoryPoint {
  waterYear: number
  loss: number
  returnPeriod: number
}

interface CountCheck {
  label: string
  observed: number
  zeroInflatedLognormal: number
  negativeBinomial: number
  poisson: number
}

interface Sensitivity {
  frequency: string
  severity: string
  expectedAnnualLoss: number
  loss100: number
  tvar99: number
  worstYearReturnPeriod: number | null
}

interface LossRegion {
  region: string
  name: string
  shortName: string
  window: [number, number]
  data: {
    paidClaims: number
    largestYear: { waterYear: number; loss: number; claims: number }
    meanClaimBigYears: number
    meanClaimSmallYears: number | null
  }
  frequency: { check: CountCheck[]; cap: number }
  severity: { observedMedian: number; countSeverityCorrelation: number }
  simulation: {
    years: number
    metrics: { expectedAnnualLoss: number; var99: number; tvar99: number }
    returnPeriodLosses: Record<string, number>
    curve: CurvePoint[]
    horizon: { years: number; p99Total: number }
    backtest: { returnPeriod: number; model: number; history: number }[]
    tailCheck: { modelReturnPeriod: number | null; probabilityInRecord: number }
    sensitivity: Sensitivity[]
  }
  history: { meanAnnualLoss: number; meanStandardError: number; ranked: HistoryPoint[] }
  hazard: { gauge: { id: string; label: string; url: string } }
  parametric: {
    triggerFlow: number
    payout: number
    premium: number
    years: [number, number]
    hits: number[]
    misses: number[]
    falseTriggers: number[]
    spearmanPeakVsLoss: number
    bootstrap: { grossTvar99: number; netTvar99: number }
  }
  takeup: { rate: number; rateSfha: number; asOfDate: string }
}

interface LossModel {
  schemaVersion: 1
  baseYear: number
  regions: LossRegion[]
}

const finite = (...values: unknown[]) => values.every((v) => typeof v === 'number' && Number.isFinite(v))
const years = (v: unknown) => Array.isArray(v) && v.every((y) => Number.isInteger(y))

function isRegion(r: LossRegion): boolean {
  const s = r?.simulation
  return (
    typeof r?.region === 'string' &&
    typeof r.shortName === 'string' &&
    typeof r.name === 'string' &&
    finite(
      r.data?.paidClaims,
      r.data?.largestYear?.loss,
      r.data?.largestYear?.waterYear,
      r.data?.meanClaimBigYears,
      s?.metrics?.expectedAnnualLoss,
      s?.metrics?.tvar99,
      s?.returnPeriodLosses?.['10'],
      s?.returnPeriodLosses?.['100'],
      s?.horizon?.p99Total,
      r.history?.meanAnnualLoss,
      r.history?.meanStandardError,
      r.parametric?.triggerFlow,
      r.parametric?.payout,
      r.parametric?.premium,
      r.parametric?.bootstrap?.grossTvar99,
      r.parametric?.bootstrap?.netTvar99,
      r.takeup?.rate,
      r.takeup?.rateSfha,
      r.severity?.observedMedian,
    ) &&
    Array.isArray(s.curve) &&
    s.curve.length > 1 &&
    s.curve.every((p) => finite(p.returnPeriod, p.loss) && p.returnPeriod >= 1 && p.loss >= 0) &&
    Array.isArray(r.history.ranked) &&
    r.history.ranked.every((p) => finite(p.returnPeriod, p.loss, p.waterYear) && p.loss >= 0) &&
    Array.isArray(r.frequency?.check) &&
    Array.isArray(s.backtest) &&
    Array.isArray(s.sensitivity) &&
    years(r.parametric.hits) &&
    years(r.parametric.misses) &&
    years(r.parametric.falseTriggers) &&
    typeof r.hazard?.gauge?.label === 'string'
  )
}

function isLossModel(value: LossModel): value is LossModel {
  return (
    value?.schemaVersion === 1 &&
    finite(value.baseYear) &&
    Array.isArray(value.regions) &&
    value.regions.length > 0 &&
    value.regions.every(isRegion)
  )
}

const tickMoney = (value: number) =>
  value >= 1e9 ? `$${value / 1e9}B` : value >= 1e6 ? `$${value / 1e6}M` : `$${value / 1e3}k`
const percent = (value: number) => `${(value * 100).toFixed(value < 0.1 ? 1 : 0)}%`
const yearList = (list: number[]) => (list.length ? list.join(', ') : 'none')
const oneIn = (value: number | null) => (value === null ? 'beyond the simulation' : `about 1 in ${Math.round(value)} years`)

export function FloodLossModel({ initialRegion }: { initialRegion?: string }) {
  const [model, setModel] = useState<LossModel | null>(null)
  const [failed, setFailed] = useState(false)
  const [selected, setSelected] = useState(initialRegion)
  const titleId = useId()

  useEffect(() => {
    const controller = new AbortController()
    fetch(base + 'result.json', { signal: controller.signal, cache: 'no-cache' })
      .then((r) => {
        if (!r.ok) throw Error('Loss model unavailable')
        return r.json()
      })
      .then((r) => {
        if (!isLossModel(r)) throw Error('Invalid loss model')
        setModel(r)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [])

  if (!model)
    return (
      <section className="research-card loss-model" aria-labelledby={titleId}>
        <span className="eyebrow">Actuarial model</span>
        <h2 id={titleId}>Flood insurance losses</h2>
        <p>{failed ? 'The loss model results could not be loaded.' : 'Loading the loss model…'}</p>
        <a href={base + 'method.md'}>Read how the model works</a>
      </section>
    )

  const region = model.regions.find((r) => r.region === selected) ?? model.regions[0]
  const sim = region.simulation
  const p = region.parametric

  return (
    <section className="research-card loss-model" aria-labelledby={titleId}>
      <div className="research-heading">
        <div>
          <span className="eyebrow">Actuarial model · frequency × severity Monte Carlo</span>
          <h2 id={titleId}>How much could floods cost insurers in a year?</h2>
          <p>
            Built from every flood insurance claim the NFIP paid in each region since 1979,
            restated in {model.baseYear} dollars, then simulated over{' '}
            {sim.years.toLocaleString('en-US')} possible years. These are insured losses only:
            just {percent(region.takeup.rate)} of homes in {region.name} have NFIP flood insurance.
          </p>
        </div>
        <a href={base + 'method.md'} target="_blank" rel="noreferrer">
          Method ↗
        </a>
      </div>

      <div className="loss-regions" role="group" aria-label="Study region">
        {model.regions.map((r) => (
          <button
            key={r.region}
            type="button"
            aria-pressed={r.region === region.region}
            onClick={() => setSelected(r.region)}
          >
            {r.shortName}
          </button>
        ))}
      </div>

      <div className="research-metrics loss-metrics">
        <article>
          <span>Expected annual loss</span>
          <strong>{money(sim.metrics.expectedAnnualLoss)}</strong>
          <small>
            The average year, or "pure premium". History: {money(region.history.meanAnnualLoss)} ±{' '}
            {money(region.history.meanStandardError)} a year.
          </small>
        </article>
        <article>
          <span>1-in-100-year loss</span>
          <strong>{money(sim.returnPeriodLosses['100'])}</strong>
          <small>Exceeded in 1% of simulated years (Value at Risk, 99%).</small>
        </article>
        <article>
          <span>Worst 1% of years, on average</span>
          <strong>{money(sim.metrics.tvar99)}</strong>
          <small>Tail Value at Risk (TVaR 99%): how bad it gets past the 1-in-100 line.</small>
        </article>
        <article>
          <span>Worst year on record</span>
          <strong>{money(region.data.largestYear.loss)}</strong>
          <small>
            Water year {region.data.largestYear.waterYear}, {region.data.largestYear.claims.toLocaleString('en-US')}{' '}
            claims. The model calls it {oneIn(sim.tailCheck.modelReturnPeriod)}.
          </small>
        </article>
      </div>

      <LossCurve region={region} />

      <div className="research-section-heading">
        <h3>How often, and how big</h3>
        <p>
          Most years bring a handful of claims; a few bring hundreds or thousands. The model
          draws each year's claim count from a zero-inflated lognormal distribution, which
          matches the record far better than the textbook Poisson or negative binomial models.
          Claims are also bigger in big years ({money(region.data.meanClaimBigYears)} on
          average, versus {region.data.meanClaimSmallYears === null ? 'n/a' : money(region.data.meanClaimSmallYears)}{' '}
          in smaller years), so each simulated year borrows claim sizes from real years of a
          similar size.
        </p>
      </div>
      <div className="loss-table-scroll">
        <table className="loss-table">
          <caption>
            Years by number of paid claims, {region.window[0]}–{region.window[1]}: observed and
            expected under each count model
          </caption>
          <thead>
            <tr>
              <th scope="col">Claims in the year</th>
              <th scope="col">Observed years</th>
              <th scope="col">Model used</th>
              <th scope="col">Negative binomial</th>
              <th scope="col">Poisson</th>
            </tr>
          </thead>
          <tbody>
            {region.frequency.check.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td>{row.observed}</td>
                <td>{row.zeroInflatedLognormal.toFixed(1)}</td>
                <td>{row.negativeBinomial.toFixed(1)}</td>
                <td>{row.poisson.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="research-section-heading">
        <h3>Would a river-gauge insurance trigger pay at the right time?</h3>
        <p>
          A parametric policy pays a fixed {money(p.payout)} whenever the {region.hazard.gauge.label}{' '}
          reaches its 10-year flow ({Math.round(p.triggerFlow).toLocaleString('en-US')} ft³/s),
          for a premium of about {money(p.premium)} a year. Basis risk is the gap between what
          the trigger pays and what was actually lost. Over {p.years[0]}–{p.years[1]}:
        </p>
      </div>
      <ul className="loss-basis">
        <li>
          <strong>Caught</strong> (damaging year, trigger paid): {yearList(p.hits)}
        </li>
        <li>
          <strong>Missed</strong> (damaging year, no payout): {yearList(p.misses)}
        </li>
        <li>
          <strong>Paid without a damaging year</strong>: {yearList(p.falseTriggers)}
        </li>
      </ul>
      <p className="loss-note">
        Replaying history with the policy in place, the average of the worst 1% of years moves
        from {money(p.bootstrap.grossTvar99)} to {money(p.bootstrap.netTvar99)}.{' '}
        {p.bootstrap.netTvar99 >= p.bootstrap.grossTvar99
          ? 'The trigger misses the worst year, so it does not reduce the worst case.'
          : 'The trigger catches enough bad years to soften the worst case.'}{' '}
        River peaks and insured losses have a rank correlation of{' '}
        {p.spearmanPeakVsLoss.toFixed(2)}.
      </p>

      <details className="loss-details">
        <summary>Model checks and sensitivity</summary>
        <p>
          The model is checked against the record: average loss, typical bad years, and how
          surprising the worst year is. A year that bad has a{' '}
          {percent(sim.tailCheck.probabilityInRecord)} chance of appearing in a record this
          long under the model. Simulated claim counts are capped at{' '}
          {region.frequency.cap.toLocaleString('en-US')} a year.
        </p>
        <div className="loss-table-scroll">
          <table className="loss-table">
            <caption>Model and historical losses at the same return periods</caption>
            <thead>
              <tr>
                <th scope="col">Return period</th>
                <th scope="col">Model</th>
                <th scope="col">History (nearest ranked year)</th>
              </tr>
            </thead>
            <tbody>
              {sim.backtest.map((row) => (
                <tr key={row.returnPeriod}>
                  <th scope="row">1 in {row.returnPeriod} years</th>
                  <td>{money(row.model)}</td>
                  <td>{money(row.history)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="loss-table-scroll">
          <table className="loss-table">
            <caption>Sensitivity: the same simulation with other modelling choices</caption>
            <thead>
              <tr>
                <th scope="col">Claim counts</th>
                <th scope="col" className="text">Claim sizes</th>
                <th scope="col">Expected annual loss</th>
                <th scope="col">1-in-100</th>
                <th scope="col">TVaR 99%</th>
                <th scope="col">Worst year looks like</th>
              </tr>
            </thead>
            <tbody>
              {sim.sensitivity.map((row) => (
                <tr key={`${row.frequency}-${row.severity}`}>
                  <th scope="row">{row.frequency}</th>
                  <td className="text">{row.severity}</td>
                  <td>{money(row.expectedAnnualLoss)}</td>
                  <td>{money(row.loss100)}</td>
                  <td>{money(row.tvar99)}</td>
                  <td>{row.worstYearReturnPeriod === null ? 'impossible' : `1 in ${Math.round(row.worstYearReturnPeriod)}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <p className="research-footnote">
        NFIP-paid claims (OpenFEMA), CPI-U (BLS via FRED) and USGS annual peaks. Insured losses
        only; not total damage, not a forecast, and not an official flood frequency. Exposure,
        premiums and climate have changed since 1979, so treat tail figures as ranges.{' '}
        <a href={base + 'summary.md'} target="_blank" rel="noreferrer">
          Results table ↗
        </a>{' '}
        <a href={base + 'result.json'} target="_blank" rel="noreferrer">
          Full output ↗
        </a>
      </p>
    </section>
  )
}

const WIDTH = 900
const HEIGHT = 340
const MARGIN = { top: 22, right: 96, bottom: 52, left: 70 }
const X_TICKS = [1, 2, 5, 10, 25, 50, 100, 250, 1000]

interface Tip {
  x: number
  y: number
  lines: string[]
}

function LossCurve({ region }: { region: LossRegion }) {
  const titleId = useId()
  const descriptionId = useId()
  const [tip, setTip] = useState<Tip | null>(null)
  const curve = region.simulation.curve
  const history = region.history.ranked.filter((p) => p.loss > 0)
  const positives = [...curve.map((p) => p.loss), ...history.map((p) => p.loss)].filter((v) => v > 0)
  const yMin = 10 ** Math.floor(Math.log10(Math.min(...positives)))
  const yMax = 10 ** Math.ceil(Math.log10(Math.max(...positives)))
  const plotW = WIDTH - MARGIN.left - MARGIN.right
  const plotH = HEIGHT - MARGIN.top - MARGIN.bottom
  const x = (rp: number) => MARGIN.left + (Math.log10(Math.max(rp, 1)) / 3) * plotW
  const y = (loss: number) =>
    MARGIN.top + plotH - ((Math.log10(Math.max(loss, yMin)) - Math.log10(yMin)) / (Math.log10(yMax) - Math.log10(yMin))) * plotH
  const path = curve
    .filter((p) => p.loss > 0)
    .map((p, i) => `${i ? 'L' : 'M'} ${x(p.returnPeriod).toFixed(1)} ${y(p.loss).toFixed(1)}`)
    .join(' ')
  const yTicks: number[] = []
  for (let v = yMin; v <= yMax * 1.0001; v *= 10) yTicks.push(v)
  const worst = history.reduce((a, b) => (b.loss > a.loss ? b : a), history[0])
  const end = curve[curve.length - 1]
  const loss100 = region.simulation.returnPeriodLosses['100']

  const curveTip = (rp: number): Tip => {
    const nearest = curve.reduce((a, b) =>
      Math.abs(Math.log(b.returnPeriod / rp)) < Math.abs(Math.log(a.returnPeriod / rp)) ? b : a,
    )
    return {
      x: x(nearest.returnPeriod),
      y: y(nearest.loss),
      lines: [`Model: 1-in-${Math.round(nearest.returnPeriod)}-year loss`, money(nearest.loss)],
    }
  }

  return (
    <figure className="loss-chart" aria-labelledby={titleId}>
      <figcaption id={titleId}>
        Annual insured loss by return period, {region.shortName} (both axes logarithmic)
      </figcaption>
      <div className="hydrograph-scroll">
        <svg
          className="hydrograph loss-chart__svg"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
          aria-labelledby={`${titleId} ${descriptionId}`}
          onPointerLeave={() => setTip(null)}
        >
          <desc id={descriptionId}>
            The line is the simulated loss exceeded once every so many years. Dots are actual
            years since {region.window[0]}, ranked from worst to best. The 1-in-100-year loss is{' '}
            {money(loss100)}; the worst recorded year, {worst.waterYear}, lost {money(worst.loss)}.
          </desc>
          {yTicks.map((v) => (
            <g key={v}>
              <line className="hydrograph__grid" x1={MARGIN.left} x2={MARGIN.left + plotW} y1={y(v)} y2={y(v)} />
              <text className="hydrograph__axis-label" x={MARGIN.left - 10} y={y(v) + 4} textAnchor="end">
                {tickMoney(v)}
              </text>
            </g>
          ))}
          {X_TICKS.map((t) => (
            <g key={t}>
              <line
                className="hydrograph__grid hydrograph__grid--vertical"
                x1={x(t)}
                x2={x(t)}
                y1={MARGIN.top}
                y2={MARGIN.top + plotH}
              />
              <text className="hydrograph__axis-label" x={x(t)} y={MARGIN.top + plotH + 20} textAnchor="middle">
                {t === 1 ? 'every year' : `1 in ${t}`}
              </text>
            </g>
          ))}
          <line className="loss-chart__marker" x1={x(100)} x2={x(100)} y1={MARGIN.top} y2={MARGIN.top + plotH} />
          <text className="hydrograph__unit" x={MARGIN.left + plotW / 2} y={HEIGHT - 8} textAnchor="middle">
            Return period (years)
          </text>
          <text className="hydrograph__unit" transform={`translate(16 ${MARGIN.top + plotH / 2}) rotate(-90)`} textAnchor="middle">
            Insured loss in a year
          </text>
          <rect
            className="loss-chart__hit"
            x={MARGIN.left}
            y={MARGIN.top}
            width={plotW}
            height={plotH}
            onPointerMove={(event) => {
              const svg = event.currentTarget.ownerSVGElement
              const box = svg?.getBoundingClientRect()
              if (!box || box.width === 0) return
              const px = ((event.clientX - box.left) / box.width) * WIDTH
              const rp = 10 ** (((px - MARGIN.left) / plotW) * 3)
              setTip(curveTip(rp))
            }}
          />
          <path className="loss-chart__line" d={path} />
          {tip && <line className="loss-chart__crosshair" x1={tip.x} x2={tip.x} y1={MARGIN.top} y2={MARGIN.top + plotH} />}
          {history.map((p) => {
            const lines = [
              `Water year ${p.waterYear}: ${money(p.loss)}`,
              `Ranked as a 1-in-${p.returnPeriod < 10 ? p.returnPeriod.toFixed(1) : Math.round(p.returnPeriod)}-year loss`,
            ]
            const show = () => setTip({ x: x(p.returnPeriod), y: y(p.loss), lines })
            return (
              <g
                key={p.waterYear}
                tabIndex={0}
                role="img"
                aria-label={lines.join('. ')}
                onPointerEnter={show}
                onFocus={show}
                onBlur={() => setTip(null)}
              >
                <circle className="loss-chart__hit-dot" cx={x(p.returnPeriod)} cy={y(p.loss)} r={12} />
                <circle className="loss-chart__dot" cx={x(p.returnPeriod)} cy={y(p.loss)} r={4.5} />
              </g>
            )
          })}
          <text className="loss-chart__label" x={x(end.returnPeriod) + 8} y={y(end.loss) + 4}>
            Model
          </text>
          <text className="loss-chart__label" x={x(worst.returnPeriod) + 10} y={y(worst.loss) - 9}>
            {worst.waterYear}
          </text>
          <text className="loss-chart__label loss-chart__label--muted" x={x(100) + 5} y={MARGIN.top + 11}>
            1-in-100
          </text>
          {tip && <TipBox tip={tip} />}
        </svg>
      </div>
      <div className="loss-legend" aria-hidden="true">
        <span className="model">Simulated loss curve</span>
        <span className="history">Actual years, {region.window[0]}–{region.window[1]}</span>
      </div>
      <details className="loss-details">
        <summary>Show the chart as a table</summary>
        <div className="loss-table-scroll">
          <table className="loss-table">
            <caption>Simulated loss by return period</caption>
            <thead>
              <tr>
                <th scope="col">Return period</th>
                <th scope="col">Loss exceeded</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(region.simulation.returnPeriodLosses).map(([t, v]) => (
                <tr key={t}>
                  <th scope="row">1 in {t} years</th>
                  <td>{money(v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="loss-table">
            <caption>Ten costliest years on record</caption>
            <thead>
              <tr>
                <th scope="col">Water year</th>
                <th scope="col">Insured loss</th>
                <th scope="col">Ranked as</th>
              </tr>
            </thead>
            <tbody>
              {region.history.ranked.slice(0, 10).map((p) => (
                <tr key={p.waterYear}>
                  <th scope="row">{p.waterYear}</th>
                  <td>{money(p.loss)}</td>
                  <td>1 in {p.returnPeriod < 10 ? p.returnPeriod.toFixed(1) : Math.round(p.returnPeriod)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  )
}

function TipBox({ tip }: { tip: Tip }) {
  const width = 210
  const height = 18 + tip.lines.length * 15
  const left = Math.min(Math.max(tip.x + 12, MARGIN.left), WIDTH - width - 4)
  const top = Math.max(tip.y - height - 10, 4)
  return (
    <g className="loss-chart__tip" pointerEvents="none">
      <circle className="loss-chart__focus" cx={tip.x} cy={tip.y} r={6} />
      <rect x={left} y={top} width={width} height={height} rx={6} />
      {tip.lines.map((line, i) => (
        <text key={line} x={left + 10} y={top + 20 + i * 15} className={i ? 'muted' : undefined}>
          {line}
        </text>
      ))}
    </g>
  )
}
