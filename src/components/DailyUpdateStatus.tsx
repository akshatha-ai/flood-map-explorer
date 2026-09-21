import { useEffect, useState } from 'react'
interface Report {
  checkedAt: string
  windowStart: string
  windowEnd: string
  days: { date: string; status: string; reason?: string }[]
}
const URL =
  'https://pub-f93f7d9aa0c645bdaff6605e5c450bdd.r2.dev/derived/update-status.json'
export function DailyUpdateStatus() {
  const [report, setReport] = useState<Report | null>(null)
  useEffect(() => {
    const c = new AbortController()
    fetch(URL, { signal: c.signal, cache: 'no-store' })
      .then((r) => {
        if (!r.ok) throw Error()
        return r.json()
      })
      .then((r) => {
        if (typeof r.checkedAt === 'string' && Array.isArray(r.days))
          setReport(r)
      })
      .catch(() => {})
    return () => c.abort()
  }, [])
  return (
    <details className="national-evidence">
      <summary>Daily updates & permanent examples</summary>
      <p>
        Scheduled once daily at 10:43 UTC. The recent window covers seven
        completed UTC days. January 14, 2026, Seattle and Yukon remain permanent
        examples. Source delivery may lag; missing dates are not replaced with
        other observations.
      </p>
      <p>
        SIENA archives can change for one–two days. The pipeline rechecks source
        contents, validates new rasters and publishes only after their uploads
        pass. A failed date retains its last successful version while it remains
        in the recent window.
      </p>
      {report ? (
        <>
          <p>
            Last source check: {new Date(report.checkedAt).toLocaleString()} ·
            Window: {report.windowStart} – {report.windowEnd}
          </p>
          <ul>
            {report.days.map((d) => (
              <li key={d.date}>
                {d.date}:{' '}
                {d.status === 'prepared'
                  ? 'updated'
                  : d.status === 'unchanged'
                    ? 'checked, unchanged'
                    : d.status === 'failed'
                      ? 'processing failed; previous version retained if available'
                      : 'awaiting source data'}
                {d.status === 'pending' && d.reason ? ` — ${d.reason}` : ''}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>
          Live update status is unavailable. Check the observation dates before
          interpreting freshness.
        </p>
      )}
      <a
        href="https://github.com/akshatha-ai/flood-map-explorer/actions/workflows/rolling-national.yml"
        target="_blank"
        rel="noreferrer"
      >
        Maintainer update history (GitHub access required) ↗
      </a>
    </details>
  )
}
