'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTransition } from 'react'

/**
 * One labelled select bound to one search param.
 *
 * Lives beside the card it scopes rather than in the filter bar. A control in
 * the filter bar reads as scoping the page; this one changes a single chart, and
 * putting it there would have been a quiet lie about what it does.
 */
export function ParamSelect({
  param,
  label,
  value,
  options,
}: {
  param: string
  label: string
  value: string
  options: readonly { readonly value: string; readonly label: string }[]
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [isPending, startTransition] = useTransition()

  if (options.length === 0) return null

  function choose(next: string) {
    const query = new URLSearchParams(params.toString())
    query.set(param, next)
    startTransition(() => router.replace(`${pathname}?${query.toString()}`, { scroll: false }))
  }

  return (
    <label className="control" aria-busy={isPending}>
      <span className="control-label">{label}</span>
      <select value={value} onChange={(e) => choose(e.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}
