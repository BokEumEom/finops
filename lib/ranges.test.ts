import { describe, expect, it } from 'vitest'
import {
  lastCompleteMonthEnd,
  monthBounds,
  rangeLength,
  monthsIn,
  quickPicks,
  resolveMonthRange,
  resolveRangeId,
  resolveViewRange,
  yearOf,
} from './ranges'

/** Thirteen months of Cost Explorer history, read on 18 August. */
const DATASET = { startDate: '2025-08-01', endDate: '2026-08-18' }

describe('lastCompleteMonthEnd', () => {
  it('stops at the month boundary, excluding the month in progress', () => {
    // On the 18th, August held eighteen days of charges and drew as a collapse
    // next to twelve full months. Every month-over-month figure inherited it.
    expect(lastCompleteMonthEnd(DATASET)).toBe('2026-08-01')
  })

  it('leaves an already-complete end alone', () => {
    expect(lastCompleteMonthEnd({ startDate: '2025-01-01', endDate: '2026-08-01' })).toBe(
      '2026-08-01',
    )
  })

  it('keeps the partial month when it is all there is', () => {
    // Dropping it would resolve to an empty window, which Cost Explorer rejects
    // outright — worse than a short first bar.
    expect(lastCompleteMonthEnd({ startDate: '2026-08-03', endDate: '2026-08-18' })).toBe(
      '2026-08-18',
    )
  })
})

describe('resolveRangeId', () => {
  it('gives every monthly preset whole calendar months', () => {
    for (const id of ['6m', '12m', 'all'] as const) {
      const { range } = resolveRangeId(id, DATASET)
      expect(range.start.endsWith('-01'), `${id} start -> ${range.start}`).toBe(true)
      expect(range.end, `${id} end`).toBe('2026-08-01')
    }
  })

  it('counts months rather than days', () => {
    // 365 days back from 18 August lands on 18 August, which put a partial
    // bucket at each end. Twelve months back from the boundary does not.
    expect(resolveRangeId('12m', DATASET).range.start).toBe('2025-08-01')
    expect(resolveRangeId('6m', DATASET).range.start).toBe('2026-02-01')
  })

  it('leaves a daily range on the exact day, month-to-date included', () => {
    // Snapping would silently widen "last 7 days" to as much as five weeks, and
    // the daily presets are the only place month-to-date is still visible.
    expect(resolveRangeId('7d', DATASET).range).toEqual({
      start: '2026-08-11',
      end: '2026-08-18',
    })
    expect(resolveRangeId('30d', DATASET).range.start).toBe('2026-07-19')
  })

  it('resolves a calendar year to its own bounds', () => {
    const { range, grain } = resolveRangeId('y2026', DATASET)
    expect(range.start).toBe('2026-01-01')
    expect(grain).toBe('monthly')
  })

  it('clamps a year to what the dataset actually holds', () => {
    // Asking a provider for a year outside the window returns an empty chart,
    // which reads as "you spent nothing" rather than "that is out of range".
    expect(resolveRangeId('y2025', DATASET).range.start).toBe('2025-08-01')
    expect(resolveRangeId('y2026', DATASET).range.end).toBe('2026-08-01')
  })

  it('falls back rather than emitting an empty range for a year outside the data', () => {
    // start === end is not a narrow window, it is a 400 from Cost Explorer.
    expect(resolveRangeId('y2030', DATASET).id).toBe('6m')
  })

  it('falls back to the default for an unknown id', () => {
    expect(resolveRangeId('nonsense', DATASET).id).toBe('6m')
    expect(resolveRangeId(undefined, DATASET).id).toBe('6m')
  })

  it('defaults to a monthly window', () => {
    // A daily default made the change analysis offer "16 Aug → 17 Aug" as its
    // comparison: arithmetically correct, and useless in a cost review.
    expect(resolveRangeId(undefined, DATASET).grain).toBe('monthly')
  })
})

describe('monthsIn', () => {
  it('lists every finished month, oldest first', () => {
    const months = monthsIn(DATASET)
    expect(months[0]).toBe('2025-08')
    expect(months[months.length - 1]).toBe('2026-07')
    expect(months).toHaveLength(12)
  })

  it('offers the partial month only when no month has finished', () => {
    expect(monthsIn({ startDate: '2026-08-03', endDate: '2026-08-18' })).toEqual(['2026-08'])
  })
})

describe('resolveMonthRange', () => {
  it('covers both named months inclusively', () => {
    const resolved = resolveMonthRange('2025-11', '2026-02', DATASET)
    expect(resolved?.range).toEqual({ start: '2025-11-01', end: '2026-03-01' })
    expect(resolved?.grain).toBe('monthly')
    expect(resolved?.id).toBe('custom')
  })

  it('treats reversed bounds as the window between them', () => {
    expect(resolveMonthRange('2026-02', '2025-11', DATASET)?.range).toEqual(
      resolveMonthRange('2025-11', '2026-02', DATASET)?.range,
    )
  })

  it('refuses a month the dataset does not hold', () => {
    // Substituting silently is worse than refusing: the numbers change and the
    // control still shows what you asked for.
    expect(resolveMonthRange('2024-01', '2026-02', DATASET)).toBeUndefined()
    expect(resolveMonthRange('2026-08', '2026-08', DATASET)).toBeUndefined()
    expect(resolveMonthRange('2026-13', '2026-02', DATASET)).toBeUndefined()
    expect(resolveMonthRange('nope', '2026-02', DATASET)).toBeUndefined()
  })
})

describe('resolveViewRange', () => {
  it('lets a valid month pair win over the preset', () => {
    const resolved = resolveViewRange({ range: '12m', from: '2025-11', to: '2026-02' }, DATASET)
    expect(resolved.id).toBe('custom')
  })

  it('falls back to the preset when the pair is unusable', () => {
    expect(resolveViewRange({ range: '12m', from: '2019-01', to: '2026-02' }, DATASET).id).toBe(
      '12m',
    )
    expect(resolveViewRange({ range: '12m', from: '2025-11' }, DATASET).id).toBe('12m')
  })
})

describe('monthBounds', () => {
  it('names the last covered month, not the exclusive end', () => {
    // `end` of 2026-08-01 covers through July. Reading it literally had the
    // control offering to show "through August" for a window that does not.
    expect(monthBounds({ start: '2025-08-01', end: '2026-08-01' })).toEqual({
      from: '2025-08',
      to: '2026-07',
    })
  })
})

describe('quickPicks', () => {
  it('derives the calendar years from the dataset rather than listing them', () => {
    // The reference report hard-codes "2025년 / 2026년" — correct for a report
    // generated once, wrong for a dashboard still running next January.
    expect(quickPicks(DATASET)).toEqual([
      '7d',
      '30d',
      '90d',
      '6m',
      '12m',
      'y2025',
      'y2026',
      'all',
    ])
    expect(quickPicks({ startDate: '2026-03-01', endDate: '2026-08-18' })).toEqual([
      '7d',
      '30d',
      '90d',
      '6m',
      '12m',
      'y2026',
      'all',
    ])
  })

  it('does not offer a year no monthly view can reach', () => {
    // On 5 January the dataset ends in 2027, but the last complete month is
    // December — a "2027" chip would resolve to nothing.
    expect(quickPicks({ startDate: '2026-01-01', endDate: '2027-01-05' })).not.toContain('y2027')
  })
})

describe('yearOf', () => {
  it('reads a year id and ignores a rolling one', () => {
    expect(yearOf('y2026')).toBe('2026')
    expect(yearOf('12m')).toBeUndefined()
  })
})

describe('rangeLength', () => {
  it('counts calendar months exactly, whatever length they are', () => {
    // February is 28 days and July is 31. Counting months by dividing days by an
    // average month would put both of these off by a fraction, and the label
    // sitting on the delta would stop matching the range control above it.
    expect(rangeLength({ start: '2026-02-01', end: '2026-08-01' }, 'monthly')).toBe(6)
    expect(rangeLength({ start: '2026-02-01', end: '2026-03-01' }, 'monthly')).toBe(1)
    expect(rangeLength({ start: '2025-09-01', end: '2026-09-01' }, 'monthly')).toBe(12)
  })

  it('counts days for a daily window', () => {
    expect(rangeLength({ start: '2026-07-21', end: '2026-08-20' }, 'daily')).toBe(30)
    expect(rangeLength({ start: '2026-08-13', end: '2026-08-20' }, 'daily')).toBe(7)
  })

  it('does not depend on how much of the window had charges', () => {
    // The point of the function. Both sources drop empty buckets -- the store by
    // GROUP BY, the Cost Explorer adapter by an explicit `if (amount !== 0)` --
    // so the row count shrinks on a quiet account while the window does not.
    // Deriving the length from the range is what keeps the sentence, the run
    // rate and the materiality floor describing the same span.
    expect(rangeLength({ start: '2026-07-21', end: '2026-08-20' }, 'daily')).toBe(30)
  })
})
