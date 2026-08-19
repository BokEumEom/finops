import 'server-only'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { BusinessMetric } from '@finops/core'
import { BusinessMetricsError, parseBusinessMetrics } from './business-metrics'

/**
 * Load business metrics, or explain why there are none.
 *
 * Absent is a normal state, not an error: a deployment with no metrics file is
 * every deployment until somebody wires their orders export up, and the screen
 * says how to do that instead of showing a stack trace. A *malformed* file is
 * the opposite — somebody tried, and the useful thing is to say which row.
 *
 * The seeded demo writes its file to the same default path and is read by this
 * same function, so the demo exercises the real ingestion path. A parser that
 * breaks breaks the demo too, which is the only reliable way to keep the two
 * from diverging.
 */

const DEFAULT_METRICS_PATH = 'data/metrics.csv'

export type MetricsResult =
  | { readonly ok: true; readonly metrics: readonly BusinessMetric[]; readonly path: string }
  | { readonly ok: false; readonly reason: string; readonly path: string; readonly malformed: boolean }

/** Resolved once per process; the file is small and read on demand. */
function metricsPath(): string {
  const configured = process.env['FINOPS_METRICS_PATH']?.trim()
  return resolve(process.cwd(), configured && configured.length > 0 ? configured : DEFAULT_METRICS_PATH)
}

export async function readBusinessMetrics(): Promise<MetricsResult> {
  const path = metricsPath()

  let contents: string
  try {
    contents = await readFile(path, 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') {
      return {
        ok: false,
        path,
        malformed: false,
        reason:
          'No business-metric file is configured, so cost per unit cannot be computed. ' +
          `Write one to ${DEFAULT_METRICS_PATH}, or point FINOPS_METRICS_PATH at it.`,
      }
    }
    return {
      ok: false,
      path,
      malformed: false,
      reason: `Could not read the metrics file: ${error instanceof Error ? error.message : String(error)}`,
    }
  }

  try {
    const metrics = parseBusinessMetrics(contents)
    if (metrics.length === 0) {
      return {
        ok: false,
        path,
        malformed: false,
        reason: 'The metrics file has a header but no rows.',
      }
    }
    return { ok: true, metrics, path }
  } catch (error) {
    if (error instanceof BusinessMetricsError) {
      return { ok: false, path, malformed: true, reason: error.message }
    }
    throw error
  }
}
