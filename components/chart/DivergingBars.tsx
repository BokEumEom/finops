'use client'

import { formatPercent } from '@/lib/format'
import { useFormatters } from '@/lib/i18n/client'

export interface DivergingItem {
  readonly key: string
  readonly label: string
  /** Signed. Negative extends left of the zero line, positive right. */
  readonly value: number
}

/**
 * Signed contributions against a zero line — the reference report's 가로 막대.
 *
 * Zero-centred rather than magnitude-only because direction is the first thing
 * read here, and a left-aligned bar makes "up $124" and "down $268" the same
 * shape in two colours. Colour then confirms the direction the geometry already
 * shows, instead of being the only thing that carries it.
 *
 * This replaced a waterfall. A waterfall has to anchor its axis on the opening
 * and closing totals, so on a bill that moved 1.8% every step drew as a sliver
 * against two full-height columns — correct, reconciling, and unreadable. The
 * totals it anchored on are stated as figures above the chart instead, where
 * they cost no vertical range.
 */
export function DivergingBars({
  items,
  currency,
  emptyMessage = 'Nothing to show.',
}: {
  items: readonly DivergingItem[]
  currency: string
  emptyMessage?: string
}) {
  const fmt = useFormatters(currency)

  if (items.length === 0) {
    return <p style={{ color: 'var(--ink-muted)', fontSize: 13, margin: 0 }}>{emptyMessage}</p>
  }

  const max = Math.max(...items.map((i) => Math.abs(i.value)), 1e-9)
  const gross = items.reduce((sum, i) => sum + Math.abs(i.value), 0)

  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 11 }}>
      {items.map((item) => {
        const extent = (Math.abs(item.value) / max) * 50
        const up = item.value >= 0

        return (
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
                  whiteSpace: 'nowrap',
                  color: up ? 'var(--critical)' : 'var(--delta-good)',
                  fontWeight: 600,
                }}
              >
                {up ? '+' : ''}
                {fmt.currency(item.value)}
                <span style={{ color: 'var(--ink-muted)', marginLeft: 8, fontWeight: 400 }}>
                  {formatPercent(Math.abs(item.value) / gross, 0)}
                </span>
              </span>
            </div>

            <div
              style={{
                position: 'relative',
                height: 8,
                background: 'var(--grid)',
                borderRadius: 100,
              }}
            >
              {/* The zero line, drawn over the track so a tiny bar is still placed. */}
              <div
                aria-hidden
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: -3,
                  bottom: -3,
                  width: 1,
                  background: 'var(--axis)',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: up ? '50%' : `${50 - extent}%`,
                  width: `${Math.max(0.4, extent)}%`,
                  height: '100%',
                  background: up ? 'var(--series-8)' : 'var(--series-1)',
                  borderRadius: 100,
                }}
              />
            </div>
          </li>
        )
      })}
    </ul>
  )
}
