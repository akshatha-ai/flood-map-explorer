import type { CoverageStatus as CoverageState } from '../types'

export interface CoverageStatusProps {
  status: CoverageState
  label?: string
  detail?: string
  compact?: boolean
  ariaLive?: 'off' | 'polite' | 'assertive'
  className?: string
}

const STATUS_LABELS: Record<CoverageState, string> = {
  available: 'Available',
  processing: 'Processing',
  stale: 'Stale',
  unavailable: 'Unavailable',
}

export function CoverageStatus({
  status,
  label,
  detail,
  compact = false,
  ariaLive = 'off',
  className,
}: CoverageStatusProps) {
  const statusLabel = STATUS_LABELS[status]
  const classes = [
    'coverage-status',
    `coverage-status--${status}`,
    compact ? 'coverage-status--compact' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <span
      className={classes}
      data-coverage-status={status}
      role={ariaLive === 'off' ? undefined : 'status'}
      aria-live={ariaLive === 'off' ? undefined : ariaLive}
      aria-label={`${label ? `${label}: ` : ''}${statusLabel}${detail ? `, ${detail}` : ''}`}
    >
      <span className="coverage-status__indicator" aria-hidden="true" />
      {label && <span className="coverage-status__label">{label}</span>}
      <span className="coverage-status__value">{statusLabel}</span>
      {detail && <span className="coverage-status__detail">{detail}</span>}
    </span>
  )
}
