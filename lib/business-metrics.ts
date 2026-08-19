import { z } from 'zod'
import type { BusinessMetric, BusinessMetricPoint, MetricAggregation } from '@finops/core'

/**
 * Where business volume comes from.
 *
 * A CSV file the operator supplies, not a write API. Two reasons, in order:
 *
 *  1. **A write endpoint would make authentication a prerequisite.** This
 *     dashboard has no authorization model (STATE.md §4), so an open POST that
 *     sets the denominator of every efficiency KPI is a way to make the numbers
 *     say anything. A file is written by whoever can already reach the host.
 *  2. It is what the data already looks like. `SELECT day, count(*) FROM orders
 *     GROUP BY day` is a CSV, and every BI tool exports one.
 *
 * Long format — one row per metric per day — because that is what a GROUP BY
 * produces. Metadata repeats on every row rather than living in a second config
 * file; the parser checks that the repetitions agree, which turns the redundancy
 * into a consistency check instead of a burden.
 */

const REQUIRED_COLUMNS = ['metric', 'date', 'value'] as const

const AGGREGATIONS: readonly MetricAggregation[] = ['sum', 'average']

const rowSchema = z.object({
  metric: z.string().min(1),
  label: z.string().min(1).optional(),
  unit: z.string().min(1).default('unit'),
  aggregation: z.enum(['sum', 'average']).default('sum'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD'),
  value: z.coerce.number().nonnegative().finite(),
})

/** `orders` → `Orders`, `active_users` → `Active users`. */
function labelFrom(id: string): string {
  const spaced = id.replace(/[_-]+/g, ' ').trim()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

function splitRow(line: string): string[] {
  return line.split(',').map((cell) => cell.trim())
}

export class BusinessMetricsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BusinessMetricsError'
  }
}

/**
 * Parse the metrics file.
 *
 * Refuses rather than guesses. A file this small is hand-maintained or produced
 * by a one-line query, so a malformed row is a mistake somebody can fix in
 * seconds once they are told which row — and a KPI derived from a
 * silently-dropped row is wrong in a way nobody will ever notice.
 */
export function parseBusinessMetrics(csv: string): readonly BusinessMetric[] {
  const lines = csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

  const header = lines[0]
  if (header === undefined) return []

  const columns = splitRow(header)
  const missing = REQUIRED_COLUMNS.filter((name) => !columns.includes(name))
  if (missing.length > 0) {
    throw new BusinessMetricsError(
      `The metrics file is missing the ${missing.join(', ')} column${missing.length > 1 ? 's' : ''}. ` +
        `Expected a header naming at least: ${REQUIRED_COLUMNS.join(', ')}.`,
    )
  }

  const grouped = new Map<
    string,
    { unit: string; aggregation: MetricAggregation; label?: string; points: BusinessMetricPoint[] }
  >()

  lines.slice(1).forEach((line, index) => {
    // Row numbers are 1-based and count the header, so they match what an editor
    // shows. "Row 2" has to mean the second line of the file or it is useless.
    const rowNumber = index + 2
    const cells = splitRow(line)
    const raw = Object.fromEntries(
      columns.map((column, i) => [column, cells[i] ?? '']).filter(([, value]) => value !== ''),
    )

    const parsed = rowSchema.safeParse(raw)
    if (!parsed.success) {
      throw new BusinessMetricsError(
        `The metrics file is malformed at row ${rowNumber}. ${z.prettifyError(parsed.error)}`,
      )
    }

    const row = parsed.data
    const existing = grouped.get(row.metric)

    if (existing === undefined) {
      grouped.set(row.metric, {
        unit: row.unit,
        aggregation: row.aggregation,
        ...(row.label ? { label: row.label } : {}),
        points: [{ date: row.date, value: row.value }],
      })
      return
    }

    // Half a file saying "sum" and half saying "average" makes one of the two
    // readings wrong by the number of days in a period. There is no safe default
    // to pick between them.
    if (existing.aggregation !== row.aggregation) {
      throw new BusinessMetricsError(
        `Metric "${row.metric}" declares aggregation "${existing.aggregation}" earlier in the file ` +
          `and "${row.aggregation}" at row ${rowNumber}. One of the two readings would be wrong by ` +
          'the length of a period; pick one.',
      )
    }
    if (existing.unit !== row.unit) {
      throw new BusinessMetricsError(
        `Metric "${row.metric}" declares unit "${existing.unit}" earlier in the file and ` +
          `"${row.unit}" at row ${rowNumber}.`,
      )
    }

    existing.points.push({ date: row.date, value: row.value })
  })

  return [...grouped.entries()].map(([id, metric]) => ({
    id,
    label: metric.label ?? labelFrom(id),
    unit: metric.unit,
    aggregation: metric.aggregation,
    // A shuffled export is normal; charting depends on order.
    points: [...metric.points].sort((a, b) => a.date.localeCompare(b.date)),
  }))
}

/** Declared for the docs and the error message; the schema is the source of truth. */
export const SUPPORTED_AGGREGATIONS = AGGREGATIONS
