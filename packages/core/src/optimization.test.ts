import { describe, expect, it } from 'vitest'
import {
  QUICK_WIN_EFFORTS,
  quickWins,
  summarizeOptimizations,
  type Optimization,
} from './optimization'

const item = (over: Partial<Optimization> = {}): Optimization => ({
  id: 'r1',
  accountId: '111122223333',
  region: 'ap-northeast-2',
  resourceId: 'vol-abc',
  resourceType: 'EbsVolume',
  action: 'Delete',
  monthlySavings: 100,
  monthlyCost: 100,
  effort: 'VeryLow',
  restartNeeded: false,
  rollbackPossible: true,
  ...over,
})

describe('summarizeOptimizations', () => {
  it('totals the identified savings', () => {
    const summary = summarizeOptimizations([
      item({ id: 'a', monthlySavings: 100 }),
      item({ id: 'b', monthlySavings: 250 }),
    ])

    expect(summary.totalMonthlySavings).toBe(350)
  })

  it('groups by action so the kinds of waste are separable', () => {
    const summary = summarizeOptimizations([
      item({ id: 'a', action: 'Delete', monthlySavings: 100 }),
      item({ id: 'b', action: 'Delete', monthlySavings: 50 }),
      item({ id: 'c', action: 'Rightsize', monthlySavings: 400 }),
    ])

    const del = summary.byAction.find((a) => a.action === 'Delete')
    expect(del).toEqual({ action: 'Delete', count: 2, monthlySavings: 150 })
  })

  it('ranks actions by savings, not alphabetically', () => {
    const summary = summarizeOptimizations([
      item({ id: 'a', action: 'Delete', monthlySavings: 10 }),
      item({ id: 'b', action: 'Rightsize', monthlySavings: 900 }),
    ])

    expect(summary.byAction[0]?.action).toBe('Rightsize')
  })

  it('counts resources, not recommendations, when one resource repeats', () => {
    const summary = summarizeOptimizations([
      item({ id: 'a', resourceId: 'vol-1' }),
      item({ id: 'b', resourceId: 'vol-1' }),
    ])

    expect(summary.resourceCount).toBe(1)
  })

  it('is empty rather than undefined for no recommendations', () => {
    const summary = summarizeOptimizations([])

    expect(summary.totalMonthlySavings).toBe(0)
    expect(summary.byAction).toEqual([])
  })
})

describe('quickWins', () => {
  /**
   * Sorting by savings alone puts a VeryHigh-effort Graviton migration at the
   * top of the list, which is the recommendation least likely to be acted on
   * this quarter. The point of a quick-wins view is the opposite: what can be
   * done this week.
   */
  it('prefers a smaller saving that can actually be taken', () => {
    const wins = quickWins([
      item({ id: 'hard', monthlySavings: 5000, effort: 'VeryHigh' }),
      item({ id: 'easy', monthlySavings: 400, effort: 'VeryLow' }),
    ])

    expect(wins[0]?.id).toBe('easy')
  })

  it('excludes anything above the effort ceiling entirely', () => {
    const wins = quickWins([
      item({ id: 'high', monthlySavings: 9000, effort: 'High' }),
      item({ id: 'medium', monthlySavings: 10, effort: 'Low' }),
    ])

    expect(wins.map((w) => w.id)).toEqual(['medium'])
  })

  it('agrees with the exported effort list, so the screen can explain itself', () => {
    expect(QUICK_WIN_EFFORTS).toContain('VeryLow')
    expect(QUICK_WIN_EFFORTS).not.toContain('High')
  })

  /**
   * A change that cannot be undone is not a quick win however cheap it looks.
   * Deleting a volume that turns out to have been needed is a different kind of
   * afternoon from resizing an instance back.
   */
  it('drops a recommendation that cannot be rolled back', () => {
    const wins = quickWins([
      item({ id: 'oneway', rollbackPossible: false }),
      item({ id: 'safe', rollbackPossible: true }),
    ])

    expect(wins.map((w) => w.id)).toEqual(['safe'])
  })

  it('still allows one that needs a restart, which is a schedule and not a risk', () => {
    const wins = quickWins([item({ id: 'restart', restartNeeded: true })])

    expect(wins.map((w) => w.id)).toEqual(['restart'])
  })

  /**
   * Effort is the filter, not the sort.
   *
   * Ranking by effort tier first put a $10 VeryLow item above a $5,000 Low one,
   * which is not what "quick wins" means to anyone holding a week. Everything
   * past the filter is already quick; among quick things, rank by what they are
   * worth.
   */
  it('ranks by savings within the effort ceiling, not by effort tier', () => {
    const wins = quickWins([
      item({ id: 'tiny-but-easiest', monthlySavings: 10, effort: 'VeryLow' }),
      item({ id: 'large-and-easy', monthlySavings: 5000, effort: 'Low' }),
    ])

    expect(wins.map((w) => w.id)).toEqual(['large-and-easy', 'tiny-but-easiest'])
  })

  it('breaks a tie on savings so the order is stable', () => {
    const wins = quickWins([
      item({ id: 'small', monthlySavings: 10 }),
      item({ id: 'large', monthlySavings: 900 }),
    ])

    expect(wins.map((w) => w.id)).toEqual(['large', 'small'])
  })

  it('keeps only the requested number', () => {
    const wins = quickWins(
      Array.from({ length: 10 }, (_, i) => item({ id: `r${i}`, monthlySavings: i })),
      3,
    )

    expect(wins).toHaveLength(3)
  })
})
