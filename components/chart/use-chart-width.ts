'use client'

import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

/**
 * Measure the container so charts can be drawn in real pixels.
 *
 * The alternative — a fixed viewBox scaled by CSS — rescales stroke widths with
 * it, so the "2px line" and "2px surface gap" the mark spec calls for become
 * whatever the container happens to be. Measuring keeps those specs literal.
 */
export function useChartWidth(fallback = 720): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(fallback)

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const observer = new ResizeObserver(([entry]) => {
      const next = entry?.contentRect.width
      if (next && next > 0) setWidth(next)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return [ref, width]
}
