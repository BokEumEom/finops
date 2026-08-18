'use client'

import { useFormatters, useLocale } from '@/lib/i18n/client'
import type { SeriesDef, StackDatum } from './types'

/**
 * Every chart ships a table twin.
 *
 * Three of the light-mode categorical slots sit below 3:1 against the surface,
 * which the palette gate permits only when the values are also reachable without
 * colour. This is that path — and it doubles as the answer for screen readers,
 * print, and anyone who just wants the number.
 */
export function TableView({
  data,
  series,
  currency,
  grain,
  caption,
}: {
  data: readonly StackDatum[]
  series: readonly SeriesDef[]
  currency: string
  grain: 'daily' | 'monthly'
  caption: string
}) {
  const fmt = useFormatters(currency)
  const { t } = useLocale()
  if (data.length === 0) return null

  return (
    <details className="disclosure">
      <summary>{t.common.tableView}</summary>
      <div className="disclosure-body table-wrap">
        <table className="data">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{t.common.period}</th>
              {series.map((s) => (
                <th key={s.key} scope="col" style={{ textAlign: 'right' }}>
                  {s.key}
                </th>
              ))}
              <th scope="col" style={{ textAlign: 'right' }}>
                {t.common.total}
              </th>
            </tr>
          </thead>
          <tbody>
            {data.map((row) => {
              const total = series.reduce((sum, s) => sum + (row.values[s.key] ?? 0), 0)
              return (
                <tr key={row.period}>
                  <td className="name">{fmt.period(row.period, grain)}</td>
                  {series.map((s) => (
                    <td key={s.key} className="num">
                      {fmt.currency(row.values[s.key] ?? 0)}
                    </td>
                  ))}
                  <td className="num" style={{ fontWeight: 600 }}>
                    {fmt.currency(total)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </details>
  )
}
