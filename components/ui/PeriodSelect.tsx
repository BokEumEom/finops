'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTransition } from 'react'
import { useLocale, useFormatters } from '@/lib/i18n/client'

/**
 * Which period the change analysis is scoped to — the reference's 비교 기준.
 *
 * Every option is a *pair*, rendered as "2026-06 → 2026-07", because the thing
 * being chosen is a comparison and naming only its second half is how people
 * end up arguing about which two months a number covers.
 *
 * Redundant with clicking a bar in the chart, deliberately: the chart is faster
 * once you know it is clickable, and nothing on screen says that it is.
 */
export function PeriodSelect({
  options,
  active,
  grain,
}: {
  /** `[previous, current]` pairs, oldest first. */
  options: readonly (readonly [string, string])[]
  active?: string
  grain: 'daily' | 'monthly'
}) {
  const { t } = useLocale()
  const fmt = useFormatters()
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [isPending, startTransition] = useTransition()

  if (options.length === 0) return null

  function choose(period: string) {
    const next = new URLSearchParams(params.toString())
    next.set('period', period)
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }))
  }

  return (
    <label className="control" aria-busy={isPending}>
      <span className="control-label">{t.filtersExtra.compareBasis}</span>
      <select value={active ?? ''} onChange={(e) => choose(e.target.value)}>
        {options.map(([previous, current]) => (
          <option key={current} value={current}>
            {fmt.period(previous, grain)} → {fmt.period(current, grain)}
          </option>
        ))}
      </select>
    </label>
  )
}
