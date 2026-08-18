import { describe, expect, it } from 'vitest'
import { foldTopN, rank } from './page-data'

const ROWS = [
  { period: '2026-06', groups: { ServiceName: 'RDS' }, cost: 100 },
  { period: '2026-06', groups: { ServiceName: 'EC2' }, cost: 80 },
  { period: '2026-06', groups: { ServiceName: 'S3' }, cost: 5 },
  { period: '2026-07', groups: { ServiceName: 'RDS' }, cost: 120 },
  { period: '2026-07', groups: { ServiceName: 'Lambda' }, cost: 3 },
]

describe('foldTopN', () => {
  it('keeps the largest groups and relabels the rest', () => {
    const folded = foldTopN(ROWS, 'ServiceName', 2, 'Other')
    expect(rank(folded, 'ServiceName')).toEqual([
      { key: 'RDS', cost: 220 },
      { key: 'EC2', cost: 80 },
      { key: 'Other', cost: 8 },
    ])
  })

  it('preserves the period on a folded row', () => {
    // Folding by rewriting the group key rather than by summing keeps every row
    // in its own bucket, so a stacked chart still has one Other band per period.
    const folded = foldTopN(ROWS, 'ServiceName', 1, 'Other')
    expect(folded.filter((r) => r.groups['ServiceName'] === 'Other').map((r) => r.period)).toEqual([
      '2026-06',
      '2026-06',
      '2026-07',
    ])
  })

  it('conserves the total', () => {
    // The fold is presentational. If it changed the sum, every headline on the
    // page would disagree with its own chart.
    const sum = (rows: readonly { cost: number }[]) => rows.reduce((a, r) => a + r.cost, 0)
    expect(sum(foldTopN(ROWS, 'ServiceName', 2, 'Other'))).toBeCloseTo(sum(ROWS))
  })

  it('leaves the rows alone when everything fits', () => {
    expect(foldTopN(ROWS, 'ServiceName', 10, 'Other')).toEqual(ROWS)
  })
})
