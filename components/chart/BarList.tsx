'use client'

import { formatPercent } from '@/lib/format'
import { useFormatters } from '@/lib/i18n/client'

export interface BarListItem {
  readonly key: string
  readonly label: string
  readonly value: number
  readonly color?: string
  /** Optional right-hand annotation, e.g. a share or a count. */
  readonly note?: string
  readonly href?: string
}

/**
 * A ranked list where the bar is the magnitude and the label is always readable.
 *
 * Ranked categories carry no natural order, so every bar takes the same colour
 * unless the caller supplies an identity colour — darkening bars by size would
 * double-encode length as hue and burn the only free channel on information the
 * chart already shows.
 */
export function BarList({
  items,
  currency,
  emptyMessage = 'Nothing to show.',
  showShare = true,
}: {
  items: readonly BarListItem[]
  currency: string
  emptyMessage?: string
  showShare?: boolean
}) {
  const fmt = useFormatters(currency)
  if (items.length === 0) {
    return <p style={{ color: 'var(--ink-muted)', fontSize: 13, margin: 0 }}>{emptyMessage}</p>
  }

  const max = Math.max(...items.map((i) => Math.abs(i.value)), 1)
  const total = items.reduce((sum, i) => sum + Math.abs(i.value), 0)

  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 11 }}>
      {items.map((item) => (
        <li key={item.key}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: 14,
              alignItems: 'baseline',
              marginBottom: 5,
            }}
          >
            <span
              style={{
                fontSize: 13,
                fontWeight: 520,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={item.label}
            >
              {item.label}
            </span>
            <span
              style={{
                fontSize: 12.5,
                fontVariantNumeric: 'tabular-nums',
                color: 'var(--ink-2)',
                whiteSpace: 'nowrap',
              }}
            >
              {fmt.currency(item.value)}
              {item.note ? (
                <span style={{ color: 'var(--ink-muted)', marginLeft: 8 }}>{item.note}</span>
              ) : showShare && total > 0 ? (
                <span style={{ color: 'var(--ink-muted)', marginLeft: 8 }}>
                  {formatPercent(Math.abs(item.value) / total, 0)}
                </span>
              ) : null}
            </span>
          </div>
          <div style={{ height: 7, background: 'var(--grid)', borderRadius: 100 }}>
            <div
              style={{
                width: `${Math.max(1.5, (Math.abs(item.value) / max) * 100)}%`,
                height: '100%',
                background: item.color ?? 'var(--series-1)',
                borderRadius: 100,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}
