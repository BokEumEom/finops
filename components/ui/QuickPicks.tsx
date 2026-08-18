'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTransition } from 'react'
import { useLocale } from '@/lib/i18n/client'
import { yearOf } from '@/lib/ranges'

/**
 * The reference report's 빠른 선택 row: one click, no dropdown.
 *
 * Chips rather than a `<select>` because these are the picks people make
 * constantly and a dropdown costs two interactions to do it. The precise
 * `기간` control stays a pair of dates for the times a chip is not enough.
 *
 * Which years exist is discovered from the dataset. The reference hard-codes
 * "2025년 / 2026년", which is correct for a report generated once and wrong for
 * a dashboard that will still be running next January.
 */
export function QuickPicks({ options, active }: { options: readonly string[]; active: string }) {
  const { t } = useLocale()
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [isPending, startTransition] = useTransition()

  function pick(id: string) {
    const next = new URLSearchParams(params.toString())
    next.set('range', id)
    // A quick pick changes the window, so a period selected inside the old one
    // is no longer meaningful. Dropping it beats silently showing a month the
    // new range does not contain.
    next.delete('period')
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }))
  }

  return (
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
  )
}
