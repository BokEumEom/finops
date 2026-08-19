import { describe, expect, it } from 'vitest'
import { parseBusinessMetrics } from './business-metrics'

const VALID = `metric,unit,aggregation,date,value
orders,order,sum,2026-06-01,1200
orders,order,sum,2026-06-02,1350
requests,request,sum,2026-06-01,980000
`

describe('parseBusinessMetrics', () => {
  it('groups rows into one metric per id', () => {
    const metrics = parseBusinessMetrics(VALID)

    expect(metrics.map((m) => m.id)).toEqual(['orders', 'requests'])
    expect(metrics[0]?.points).toHaveLength(2)
  })

  it('carries the unit through, because the view renders "cost per <unit>"', () => {
    const [orders] = parseBusinessMetrics(VALID)

    expect(orders?.unit).toBe('order')
    expect(orders?.aggregation).toBe('sum')
  })

  it('derives a readable label when the file does not supply one', () => {
    const [orders] = parseBusinessMetrics(VALID)

    expect(orders?.label).toBe('Orders')
  })

  it('prefers an explicit label column', () => {
    const metrics = parseBusinessMetrics(
      `metric,label,unit,aggregation,date,value
orders,주문 건수,order,sum,2026-06-01,1200
`,
    )

    expect(metrics[0]?.label).toBe('주문 건수')
  })

  it('accepts columns in any order, since an export decides them', () => {
    const metrics = parseBusinessMetrics(
      `date,value,metric,aggregation,unit
2026-06-01,1200,orders,sum,order
`,
    )

    expect(metrics[0]?.points[0]?.value).toBe(1200)
  })

  it('tolerates blank lines and surrounding whitespace', () => {
    const metrics = parseBusinessMetrics(`metric,unit,aggregation,date,value

  orders , order , sum , 2026-06-01 , 1200

`)

    expect(metrics[0]?.points[0]?.value).toBe(1200)
  })

  it('sorts points by date so a shuffled export still charts correctly', () => {
    const metrics = parseBusinessMetrics(
      `metric,unit,aggregation,date,value
orders,order,sum,2026-06-03,3
orders,order,sum,2026-06-01,1
orders,order,sum,2026-06-02,2
`,
    )

    expect(metrics[0]?.points.map((p) => p.value)).toEqual([1, 2, 3])
  })

  /**
   * The check that stops a silently wrong KPI.
   *
   * If half an export says orders are a flow and half says a stock, one of the
   * two readings is out by the number of days in the period. There is no safe
   * default to pick, so this refuses instead of choosing.
   */
  it('refuses a metric whose rows disagree about aggregation', () => {
    expect(() =>
      parseBusinessMetrics(
        `metric,unit,aggregation,date,value
orders,order,sum,2026-06-01,1200
orders,order,average,2026-06-02,1350
`,
      ),
    ).toThrow(/aggregation/i)
  })

  it('refuses a metric whose rows disagree about unit', () => {
    expect(() =>
      parseBusinessMetrics(
        `metric,unit,aggregation,date,value
orders,order,sum,2026-06-01,1200
orders,request,sum,2026-06-02,1350
`,
      ),
    ).toThrow(/unit/i)
  })

  it('names the row when a value is not a number', () => {
    expect(() =>
      parseBusinessMetrics(
        `metric,unit,aggregation,date,value
orders,order,sum,2026-06-01,twelve hundred
`,
      ),
    ).toThrow(/row 2/)
  })

  it('rejects a negative volume, which no business metric here can be', () => {
    expect(() =>
      parseBusinessMetrics(
        `metric,unit,aggregation,date,value
orders,order,sum,2026-06-01,-5
`,
      ),
    ).toThrow(/row 2/)
  })

  it('rejects a date that is not YYYY-MM-DD, rather than sorting it as text', () => {
    expect(() =>
      parseBusinessMetrics(
        `metric,unit,aggregation,date,value
orders,order,sum,01/06/2026,1200
`,
      ),
    ).toThrow(/row 2/)
  })

  it('names the missing column when the header is wrong', () => {
    expect(() => parseBusinessMetrics(`metric,date\norders,2026-06-01\n`)).toThrow(/value/)
  })

  it('returns nothing for an empty file instead of throwing', () => {
    expect(parseBusinessMetrics('')).toEqual([])
    expect(parseBusinessMetrics('metric,unit,aggregation,date,value\n')).toEqual([])
  })
})
