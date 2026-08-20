import { describe, expect, it } from 'vitest'
import { summarizePanels } from './panels'
import type { SeriesDef, StackDatum } from './types'

const series: readonly SeriesDef[] = [
  { key: 'CloudWatch', color: 'var(--series-1)' },
  { key: 'Lambda', color: 'var(--series-2)' },
  { key: 'S3', color: 'var(--series-3)' },
]

const data: readonly StackDatum[] = [
  { period: '2026-06', values: { CloudWatch: 9_000, Lambda: 100 } },
  { period: '2026-07', values: { CloudWatch: 8_000, Lambda: 400, S3: 50 } },
]

describe('summarizePanels', () => {
  /**
   * The ordering is not cosmetic.
   *
   * Once every panel is scaled to its own peak, height carries no information
   * about size — position is the only thing left that does. A panel list in
   * input order would put a $150 service above a $17,000 one and nothing on the
   * chart would contradict it.
   */
  it('orders panels by period total, largest first', () => {
    expect(summarizePanels(data, series).map((p) => p.series.key)).toEqual([
      'CloudWatch',
      'Lambda',
      'S3',
    ])
  })

  it('reports each series peak, which is the axis top printed on its panel', () => {
    const [cloudwatch, lambda] = summarizePanels(data, series)

    expect(cloudwatch?.peak).toBe(9_000)
    // Lambda's peak is its own $400, not CloudWatch's $9,000. Getting this wrong
    // would silently redraw every panel on the largest series' scale, which is
    // the shared axis again wearing this chart's clothes.
    expect(lambda?.peak).toBe(400)
  })

  it('treats a bucket the series did not appear in as zero, not as a gap', () => {
    const [, , s3] = summarizePanels(data, series)

    // S3 charged nothing in June. A line that skips the bucket would slope
    // between July and nowhere; a zero says the service was not running.
    expect(s3?.points).toEqual([0, 50])
    expect(s3?.total).toBe(50)
  })

  it('gives a series that never charged a zero peak rather than -Infinity', () => {
    // `Math.max()` of an empty list is -Infinity, which would put the baseline
    // above the panel and draw nothing at all.
    const [only] = summarizePanels([], series)

    expect(only?.peak).toBe(0)
    expect(only?.points).toEqual([])
  })
})
