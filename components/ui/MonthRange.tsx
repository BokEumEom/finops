'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTransition } from 'react'
import { useFormatters, useLocale } from '@/lib/i18n/client'

/**
 * The reference report's `기간` control: two month pickers with a `~` between them.
 *
 * Distinct from the quick picks, not a duplicate of them. A chip answers "the
 * last six months"; this answers "March through October", which is the question
 * asked whenever a review is scoped to a project, a migration, or a contract
 * term. Neither can express the other.
 *
 * Options stop at the last finished month, because a month-to-date bucket
 * alongside twelve complete ones is not a shorter bar — it is a different
 * measure wearing the same encoding.
 */
export function MonthRange({
  months,
  from,
  to,
}: {
  /** Every selectable month, `YYYY-MM`, oldest first. */
  months: readonly string[]
  from: string
  to: string
}) {
  const { t } = useLocale()
  const fmt = useFormatters()
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [isPending, startTransition] = useTransition()

  if (months.length < 2) return null

  const first = months[0] as string
  const last = months[months.length - 1] as string

  // A daily preset can cover the month in progress, which is deliberately not an
  // option here. Clamping keeps the control showing a month inside the window it
  // describes rather than silently falling back to the oldest one.
  const clamp = (month: string) => (month < first ? first : month > last ? last : month)
  const current = { from: clamp(from), to: clamp(to) }

  function apply(next: { from: string; to: string }) {
    const query = new URLSearchParams(params.toString())
    query.set('from', next.from)
    query.set('to', next.to)
    // An explicit window is not any preset, and a period picked inside the old
    // one may not exist in the new one.
    query.delete('range')
    query.delete('period')
    startTransition(() => router.replace(`${pathname}?${query.toString()}`, { scroll: false }))
  }

  const label = (month: string) => fmt.period(`${month}-01`, 'monthly')

  return (
    <div className="fgroup" aria-busy={isPending}>
      <span className="control-label">{t.filtersExtra.rangeLabel}</span>

      <label className="control">
        <span className="sr-only">{t.filtersExtra.rangeFrom}</span>
        <select
          value={current.from}
          onChange={(e) => {
            const next = e.target.value
            // Dragging the start past the end is a slip, not an intent to invert
            // the window; carry the end along instead of rejecting the pick.
            apply({ from: next, to: next > current.to ? next : current.to })
          }}
        >
          {months.map((month) => (
            <option key={month} value={month}>
              {label(month)}
            </option>
          ))}
        </select>
      </label>

      <span aria-hidden style={{ color: 'var(--ink-muted)' }}>
        ~
      </span>

      <label className="control">
        <span className="sr-only">{t.filtersExtra.rangeTo}</span>
        <select
          value={current.to}
          onChange={(e) => {
            const next = e.target.value
            apply({ from: next < current.from ? next : current.from, to: next })
          }}
        >
          {months.map((month) => (
            <option key={month} value={month}>
              {label(month)}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
