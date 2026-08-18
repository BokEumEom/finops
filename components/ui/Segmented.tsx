'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTransition } from 'react'

/**
 * A two- or three-way view switch that lives in the URL.
 *
 * In the URL rather than in component state for the same reason the filters are:
 * "the thing I'm looking at" is the unit of collaboration in a cost review, and a
 * view mode you cannot paste into Slack does not survive one.
 */
export function Segmented({
  param,
  value,
  options,
  label,
}: {
  param: string
  value: string
  options: readonly { readonly value: string; readonly label: string }[]
  label: string
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [isPending, startTransition] = useTransition()

  function choose(next: string) {
    if (next === value) return
    const query = new URLSearchParams(params.toString())
    query.set(param, next)
    startTransition(() => router.replace(`${pathname}?${query.toString()}`, { scroll: false }))
  }

  return (
    <div className="segmented" role="group" aria-label={label} aria-busy={isPending}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => choose(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
