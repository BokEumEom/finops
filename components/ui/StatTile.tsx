import type { ReactNode } from 'react'
import { formatSignedPercent } from '@/lib/format'

/**
 * Label · value · optional delta.
 *
 * Values use proportional figures: `tabular-nums` gives every digit the width of
 * a zero, which makes a number like 121 look loose at display sizes. Tabular
 * figures are reserved for columns that align vertically.
 */
export function StatTile({
  label,
  value,
  delta,
  deltaLabel,
  /** Cost going up is bad, so the default direction sense is inverted. */
  upIsGood = false,
  foot,
}: {
  label: string
  value: string
  delta?: number
  deltaLabel?: string
  upIsGood?: boolean
  foot?: ReactNode
}) {
  const hasDelta = delta !== undefined && Number.isFinite(delta)
  const isFlat = hasDelta && Math.abs(delta) < 0.001
  const isGood = hasDelta && (delta > 0 ? upIsGood : !upIsGood)

  return (
    <div className="stat">
      <p className="stat-label">{label}</p>
      <div className="stat-value">{value}</div>
      {(hasDelta || foot) && (
        <div className="stat-foot">
          {hasDelta ? (
            <span
              className={`delta ${isFlat ? 'delta-flat' : isGood ? 'delta-down' : 'delta-up'}`}
            >
              <span aria-hidden>{isFlat ? '→' : delta > 0 ? '↑' : '↓'}</span>
              {formatSignedPercent(delta)}
            </span>
          ) : null}
          {deltaLabel ? <span>{deltaLabel}</span> : null}
          {foot}
        </div>
      )}
    </div>
  )
}
