import { describe, expect, it } from 'vitest'
import type { BusinessMetric } from '@finops/core'
import { daysBetween, precedingRange, resolveDigestPeriod, volumeInRange } from './digest-source'

function metric(points: { date: string; value: number }[], aggregation: 'sum' | 'average' = 'sum'): BusinessMetric {
  return { id: 'orders', label: 'Orders', unit: 'order', aggregation, points }
}

function daily(from: string, days: number, value: number) {
  const start = Date.parse(`${from}T00:00:00Z`)
  return Array.from({ length: days }, (_, i) => ({
    date: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
    value,
  }))
}

describe('daysBetween', () => {
  it('counts an exclusive end', () => {
    expect(daysBetween({ start: '2026-08-10', end: '2026-08-17' })).toBe(7)
  })

  it('returns zero for an inverted range rather than a negative count', () => {
    expect(daysBetween({ start: '2026-08-17', end: '2026-08-10' })).toBe(0)
  })
})

describe('precedingRange', () => {
  it('is the window of equal length immediately before', () => {
    expect(precedingRange({ start: '2026-08-10', end: '2026-08-17' })).toEqual({
      start: '2026-08-03',
      end: '2026-08-10',
    })
  })

  it('crosses a month boundary without special-casing it', () => {
    expect(precedingRange({ start: '2026-08-01', end: '2026-08-08' })).toEqual({
      start: '2026-07-25',
      end: '2026-08-01',
    })
  })
})

describe('volumeInRange', () => {
  it('sums a flow metric over the range', () => {
    const out = volumeInRange(metric(daily('2026-08-10', 7, 100)), {
      start: '2026-08-10',
      end: '2026-08-17',
    })

    expect(out.volume).toBe(700)
    expect(out.complete).toBe(true)
  })

  it('averages a stock metric instead of summing it', () => {
    const out = volumeInRange(metric(daily('2026-08-10', 7, 100), 'average'), {
      start: '2026-08-10',
      end: '2026-08-17',
    })

    expect(out.volume).toBe(100)
  })

  it('ignores points outside the range', () => {
    const out = volumeInRange(
      metric([...daily('2026-08-01', 9, 999), ...daily('2026-08-10', 7, 100)]),
      { start: '2026-08-10', end: '2026-08-17' },
    )

    expect(out.volume).toBe(700)
  })

  /**
   * The check that keeps a lagging export from inventing an efficiency collapse.
   *
   * A message is worse than a screen for this: nobody can click into a Slack
   * post to find out why the number moved.
   */
  it('reports a range the metric does not fully cover as incomplete', () => {
    const out = volumeInRange(metric(daily('2026-08-10', 4, 100)), {
      start: '2026-08-10',
      end: '2026-08-17',
    })

    expect(out.complete).toBe(false)
    expect(out.coveredDays).toBe(4)
    expect(out.expectedDays).toBe(7)
  })

  it('does not count a duplicated row as extra coverage', () => {
    const out = volumeInRange(
      metric([
        { date: '2026-08-10', value: 1 },
        { date: '2026-08-10', value: 1 },
      ]),
      { start: '2026-08-10', end: '2026-08-12' },
    )

    expect(out.coveredDays).toBe(1)
    expect(out.complete).toBe(false)
  })
})

describe('resolveDigestPeriod', () => {
  const now = new Date('2026-08-19T00:00:00Z')

  /** Today is excluded: billing data for it is still landing. */
  it('gives the seven whole days ending yesterday', () => {
    expect(resolveDigestPeriod('last-week', now).range).toEqual({
      start: '2026-08-12',
      end: '2026-08-19',
    })
  })

  it('compares a week against the seven days before it', () => {
    expect(resolveDigestPeriod('last-week', now).comparison.range).toEqual({
      start: '2026-08-05',
      end: '2026-08-12',
    })
  })

  it('gives the previous whole calendar month', () => {
    const { range, label } = resolveDigestPeriod('last-month', now)

    expect(range).toEqual({ start: '2026-07-01', end: '2026-08-01' })
    expect(label).toBe('2026-07')
  })

  /**
   * Months are not all the same length, so "the 31 days before July" is not
   * June — it is one day of May plus all of June. A month is compared against a
   * month, or the figure describes a window nobody has a name for.
   */
  it('compares a month against the previous calendar month, not the days before it', () => {
    const { comparison } = resolveDigestPeriod('last-month', now)

    expect(comparison.range).toEqual({ start: '2026-06-01', end: '2026-07-01' })
    expect(comparison.label).toBe('2026-06')
  })

  it('rolls the year back in January without a special case', () => {
    const { range, comparison } = resolveDigestPeriod('last-month', new Date('2026-01-15T00:00:00Z'))

    expect(range).toEqual({ start: '2025-12-01', end: '2026-01-01' })
    expect(comparison.range).toEqual({ start: '2025-11-01', end: '2025-12-01' })
  })

  /** The end is exclusive, so a label naming it would claim a day it excludes. */
  it('labels a range by the last day it actually covers', () => {
    expect(resolveDigestPeriod('last-week', now).label).toBe('2026-08-12 → 2026-08-18')
  })

  it('never returns a period that includes today', () => {
    for (const id of ['last-week', 'last-month'] as const) {
      expect(resolveDigestPeriod(id, now).range.end <= '2026-08-19').toBe(true)
    }
  })
})
