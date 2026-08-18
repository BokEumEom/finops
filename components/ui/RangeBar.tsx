'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTransition } from 'react'
import { useLocale } from '@/lib/i18n/client'
import { yearOf } from '@/lib/ranges'
import { MonthRange } from './MonthRange'

/**
 * The reference report's filter row: 빠른 선택 chips, then an explicit 기간.
 *
 * Both, not either. Chips are one click for the windows people ask for
 * constantly; the month pair is the only way to say "March through October".
 * Shipping the chips alone left the row unable to express most real questions.
 *
 * Which years exist is discovered from the dataset. The reference hard-codes
 * "2025년 / 2026년", which is correct for a report generated once and wrong for
 * a dashboard that will still be running next January.
 */
export function RangeBar({
  options,
  active,
  months,
  bounds,
}: {
  options: readonly string[]
  active: string
  months: readonly string[]
  bounds: { readonly from: string; readonly to: string }
}) {
  const { t } = useLocale()
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [isPending, startTransition] = useTransition()

  function pick(id: string) {
    const next = new URLSearchParams(params.toString())
    next.set('range', id)
    // A quick pick changes the window, so an explicit month pair and a period
    // selected inside the old window are both stale. Dropping them beats
    // silently showing a month the new range does not contain.
    next.delete('from')
    next.delete('to')
    next.delete('period')
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }))
  }

  return (
    <div className="rangebar">
      <div className="fgroup" aria-busy={isPending}>
        <span className="control-label">{t.filtersExtra.quickPick}</span>
        <div className="chips" role="group" aria-label={t.filtersExtra.quickPick}>
          {options.map((id) => {
            const year = yearOf(id)
            return (
              <button
                key={id}
                type="button"
                className="chip"
                aria-pressed={active === id}
                onClick={() => pick(id)}
              >
                {year ? t.filtersExtra.year(year) : t.ranges[id as keyof typeof t.ranges]}
              </button>
            )
          })}
        </div>
      </div>

      <span className="fdiv" aria-hidden />

      <MonthRange months={months} from={bounds.from} to={bounds.to} />
    </div>
  )
}
