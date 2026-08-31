import { useId, useMemo } from 'react'
import type { NewsItem } from '../types'

export interface NewsPanelProps {
  items: readonly NewsItem[]
  heading?: string
  locale?: string
  timeZone?: string
  maxItems?: number
  emptyMessage?: string
  className?: string
}

const KIND_LABELS: Record<NewsItem['kind'], string> = {
  official: 'Official update',
  humanitarian: 'Humanitarian update',
  news: 'News report',
}

function publicationValue(item: NewsItem) {
  const timestamp = new Date(item.publishedAt).getTime()
  return Number.isNaN(timestamp) ? 0 : timestamp
}

function safeExternalUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.toString()
      : null
  } catch {
    return null
  }
}

export function NewsPanel({
  items,
  heading = 'Latest updates',
  locale = 'en',
  timeZone = 'UTC',
  maxItems,
  emptyMessage = 'No news updates are available for this event.',
  className,
}: NewsPanelProps) {
  const headingId = useId()
  const formatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZone,
        timeZoneName: 'short',
      }),
    [locale, timeZone],
  )
  const visibleItems = useMemo(() => {
    const ordered = [...items].sort(
      (left, right) => publicationValue(right) - publicationValue(left),
    )
    return maxItems === undefined
      ? ordered
      : ordered.slice(0, Math.max(0, maxItems))
  }, [items, maxItems])

  const formatPublication = (value: string) => {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : formatter.format(date)
  }

  return (
    <section
      className={['news-panel', className].filter(Boolean).join(' ')}
      aria-labelledby={headingId}
    >
      <h2 id={headingId}>{heading}</h2>
      {visibleItems.length === 0 ? (
        <p className="news-panel__empty">{emptyMessage}</p>
      ) : (
        <ol className="news-panel__list">
          {visibleItems.map((item) => {
            const sourceUrl = safeExternalUrl(item.url)
            return (
              <li key={item.id} className="news-panel__item">
                <article>
                  <span className={`news-panel__kind news-panel__kind--${item.kind}`}>
                    {KIND_LABELS[item.kind]}
                  </span>
                  <h3>{item.title}</h3>
                  <div className="news-panel__meta">
                    {sourceUrl ? (
                      <a
                        href={sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`${item.source} (opens in a new tab)`}
                      >
                        {item.source}
                        <span aria-hidden="true"> ↗</span>
                      </a>
                    ) : (
                      <span>{item.source}</span>
                    )}
                    <time dateTime={item.publishedAt}>
                      {formatPublication(item.publishedAt)}
                    </time>
                  </div>
                </article>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
