import { timingSafeEqual } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import {
  buildDigest,
  groupByExpiry,
  quickWins,
  summarizeOptimizations,
  type Digest,
  type DigestInput,
} from '@finops/core'
import { DEFAULT_COST_METRIC } from '@finops/focus'
import { renderDigestText } from '@/lib/digest-render'
import {
  resolveDigestPeriod,
  volumeInRange,
  type DigestPeriodId,
  type Range,
} from '@/lib/digest-source'
import { createFormatters } from '@/lib/format'
import { getDictionary } from '@/lib/i18n/server'
import { isLocale, DEFAULT_LOCALE } from '@/lib/i18n/locales'
import { readBusinessMetrics } from '@/lib/metrics-source'
import { getSource, getSourceMeta } from '@/lib/source'

export const dynamic = 'force-dynamic'

/**
 * The one route that sends data *out*.
 *
 * Everything else here answers a request; this one takes a cloud bill and posts
 * it somewhere. Three rules follow from that, and each is a guard below:
 *
 *  1. **The destination is never taken from the request.** It comes from
 *     `FINOPS_DIGEST_WEBHOOK_URL` and nowhere else. Accepting a URL from a
 *     caller would turn this into an open relay that reads an organization's
 *     spend and posts it wherever it is told — an SSRF with the bill attached.
 *  2. **No secret, no route.** With `FINOPS_DIGEST_SECRET` unset this returns
 *     404 and does nothing. An unauthenticated endpoint that emails the bill is
 *     worse than no endpoint, and defaulting it open is how that happens.
 *  3. **A failed read sends nothing.** A digest reporting $0 because Cost
 *     Explorer refused the call is worse than a digest that did not arrive: the
 *     first is believed.
 *
 * There is deliberately no stored state. A digest for a named period is a pure
 * function of that period, so the schedule is the only state there is — see the
 * note in `packages/core/src/digest.ts`.
 */

const PERIOD_IDS: readonly DigestPeriodId[] = ['last-week', 'last-month']

/** Enough for a webhook that is up; short enough not to hang a cron run. */
const DELIVERY_TIMEOUT_MS = 10_000

/**
 * The same three the Overview asks for.
 *
 * Coverage is "carries every required tag", so the answer depends entirely on
 * which tags are required. A digest that asked about a different set would
 * report a different untagged figure than the screen, which is the class of
 * disagreement this whole change exists to remove.
 */
const REQUIRED_TAGS = ['team', 'service', 'env'] as const

function configuredSecret(): string | undefined {
  const secret = process.env['FINOPS_DIGEST_SECRET']?.trim() || process.env['CRON_SECRET']?.trim()
  return secret && secret.length > 0 ? secret : undefined
}

/** Constant-time, and length-safe: comparing lengths first leaks the length. */
function secretMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  if (a.length !== b.length) {
    // Still do the work, against a buffer of the right size, so the failure
    // takes the same time whether the length was wrong or the bytes were.
    timingSafeEqual(b, b)
    return false
  }
  return timingSafeEqual(a, b)
}

function authorize(request: NextRequest): { ok: true } | { ok: false; status: number } {
  const expected = configuredSecret()
  // Not 401: an unconfigured route should not advertise that it exists.
  if (expected === undefined) return { ok: false, status: 404 }

  const header = request.headers.get('authorization') ?? ''
  const provided = header.startsWith('Bearer ') ? header.slice(7) : ''

  return secretMatches(provided, expected) ? { ok: true } : { ok: false, status: 401 }
}

function readPeriodId(request: NextRequest): DigestPeriodId {
  const requested = request.nextUrl.searchParams.get('period')
  return (PERIOD_IDS as readonly string[]).includes(requested ?? '')
    ? (requested as DigestPeriodId)
    : 'last-week'
}

/** Fold a FOCUS result set into cost-by-service for one range. */
async function costByService(range: Range): Promise<ReadonlyMap<string, number>> {
  const result = await getSource().queryCosts({
    range,
    metric: DEFAULT_COST_METRIC,
    // Daily rather than monthly: a weekly range does not start on the 1st, and
    // Cost Explorer refuses a monthly query that does not begin on a boundary.
    grain: 'daily',
    groupBy: ['ServiceName'],
    filters: [],
  })

  const totals = new Map<string, number>()
  for (const row of result.rows) {
    const key = row.groups['ServiceName'] ?? '(unknown)'
    totals.set(key, (totals.get(key) ?? 0) + row.cost)
  }
  return totals
}

async function assembleDigest(periodId: DigestPeriodId, now: Date): Promise<Digest> {
  const { range, label, comparison } = resolveDigestPeriod(periodId, now)
  const previousRange = comparison.range

  /**
   * The three signals the digest did not have, and what they cost.
   *
   * `buildFindings` reads eight sources and the digest could only supply five,
   * so a week whose largest fact was an expiry cliff read as quiet here and as
   * news on the dashboard. Closing that means fetching what the Overview
   * fetches.
   *
   * It is not free, and the number is worth writing down: tag coverage is one
   * Cost Explorer query per required tag and the commitment report adds coverage
   * and utilization calls, taking a run from roughly two billed requests to
   * roughly eight — about $0.06 at $0.01 each. On a weekly schedule that is a
   * few dollars a year, which is the right trade for the two surfaces agreeing.
   * The Optimization Hub is free.
   *
   * Each is caught on its own. A failure costs the findings that read it and
   * nothing else — the same rule the Overview holds, and the reason the report
   * still goes out when one API is having a bad day.
   */
  const [current, previous, anomalies, budgets, coverage, commitmentReport, optimizationReport, metrics, meta] =
    await Promise.all([
      costByService(range),
      costByService(previousRange),
      getSource().listAnomalies(),
      getSource().listBudgets(),
      getSource()
        .tagCoverage(range, DEFAULT_COST_METRIC, REQUIRED_TAGS)
        .catch(() => null),
      // Daily for the same reason `costByService` is: a weekly range does not
      // start on the 1st, and a monthly query that does not begin on a boundary
      // is refused.
      getSource()
        .commitments(range, 'daily')
        .catch(() => null),
      getSource()
        .optimizations()
        .catch(() => null),
      readBusinessMetrics(),
      getSourceMeta(),
    ])

  const total = [...current.values()].reduce((sum, v) => sum + v, 0)
  const previousTotal = [...previous.values()].reduce((sum, v) => sum + v, 0)

  /**
   * The unit line, only when the metric covers both windows completely.
   *
   * A partly-covered window divides a whole period of cost by part of its
   * volume. On a screen that is marked and the reader can click through; in a
   * message there is nowhere to click, so it is left out rather than qualified.
   */
  let unitCost: DigestInput['unitCost']
  if (metrics.ok) {
    const metric = metrics.metrics[0]
    if (metric) {
      const now_ = volumeInRange(metric, range)
      const before = volumeInRange(metric, previousRange)
      if (now_.complete && now_.volume > 0) {
        unitCost = {
          label: metric.label,
          unit: metric.unit,
          current: total / now_.volume,
          // Not rendered anywhere; it is what puts a fraction-of-a-cent move on
          // the same scale as a budget overrun when the findings are ranked.
          volume: now_.volume,
          ...(before.complete && before.volume > 0
            ? { previous: previousTotal / before.volume }
            : {}),
        }
      }
    }
  }

  const optimization =
    optimizationReport === null || optimizationReport.optimizations.length === 0
      ? undefined
      : {
          identifiedMonthly: summarizeOptimizations(optimizationReport.optimizations)
            .totalMonthlySavings,
          quickWinMonthly: quickWins(optimizationReport.optimizations).reduce(
            (sum, win) => sum + win.monthlySavings,
            0,
          ),
        }

  return buildDigest(
    {
      period: { ...range, label },
      comparison: { ...previousRange, label: comparison.label },
      currency: meta.currency,
      current,
      previous,
      anomalies,
      budgets,
      ...(coverage
        ? {
            coverage: {
              totalCost: coverage.totalCost,
              fullyTaggedCost: coverage.fullyTaggedCost,
            },
          }
        : {}),
      // Counted from the end of the data, not from today: an expiry is measured
      // against the last day the provider can speak for, the same as on screen.
      ...(commitmentReport
        ? { expiry: groupByExpiry(commitmentReport.commitments, meta.endDate) }
        : {}),
      ...(optimization ? { optimization } : {}),
      ...(unitCost ? { unitCost } : {}),
    },
    now,
  )
}

async function render(digest: Digest): Promise<string> {
  const configured = process.env['FINOPS_DIGEST_LOCALE']?.trim()
  const locale = configured && isLocale(configured) ? configured : DEFAULT_LOCALE
  const t = getDictionary(locale)

  return renderDigestText(digest, {
    t,
    fmt: createFormatters(locale, digest.currency),
    // From the dictionary, not from `COST_METRICS[...].label`, which is the
    // FOCUS column's English name. A Korean digest headlined "Effective cost
    // ₩41,855" — every figure translated except the one naming what they are.
    // Same class of defect as the commitment gap notice in §9.
    metricLabel: t.metrics[DEFAULT_COST_METRIC],
    ...(process.env['FINOPS_DASHBOARD_URL']?.trim()
      ? { dashboardUrl: process.env['FINOPS_DASHBOARD_URL'].trim() }
      : {}),
  })
}

/** Preview. Computes and returns; never delivers. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = authorize(request)
  if (!auth.ok) return NextResponse.json({ error: 'not authorized' }, { status: auth.status })

  try {
    const digest = await assembleDigest(readPeriodId(request), new Date())
    return NextResponse.json(
      { text: await render(digest), digest },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    return failed(error)
  }
}

/** Compute and deliver. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const auth = authorize(request)
  if (!auth.ok) return NextResponse.json({ error: 'not authorized' }, { status: auth.status })

  const url = process.env['FINOPS_DIGEST_WEBHOOK_URL']?.trim()
  if (!url) {
    return NextResponse.json(
      { error: 'FINOPS_DIGEST_WEBHOOK_URL is not set, so there is nowhere to deliver to.' },
      { status: 503 },
    )
  }
  if (!url.startsWith('https://')) {
    return NextResponse.json(
      { error: 'FINOPS_DIGEST_WEBHOOK_URL must be https: this payload is an organization’s cloud bill.' },
      { status: 503 },
    )
  }

  let digest: Digest
  let text: string
  try {
    digest = await assembleDigest(readPeriodId(request), new Date())
    text = await render(digest)
  } catch (error) {
    // Nothing is sent. A digest reporting $0 because the read failed would be
    // believed, and that is worse than one that did not arrive.
    return failed(error)
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS)

  try {
    // `text` is what Slack, Teams, and Discord-compatible endpoints render;
    // `digest` is there for anything that wants the structure.
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, digest }),
      signal: controller.signal,
    })

    if (!response.ok) {
      return NextResponse.json(
        { error: `The webhook rejected the digest with ${response.status}.`, delivered: false },
        { status: 502 },
      )
    }

    // No retry, and no record that this was sent. Delivery is at-most-once per
    // call and the scheduler owns "when" — see packages/core/src/digest.ts.
    return NextResponse.json({ delivered: true, period: digest.period.label, quiet: digest.quiet })
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error && error.name === 'AbortError'
            ? `The webhook did not answer within ${DELIVERY_TIMEOUT_MS / 1000}s.`
            : 'The webhook could not be reached.',
        delivered: false,
      },
      { status: 502 },
    )
  } finally {
    clearTimeout(timeout)
  }
}

/** Never echoes the secret, and never reports a zero total as if it were real. */
function failed(error: unknown): NextResponse {
  return NextResponse.json(
    {
      error: 'Could not assemble the digest, so nothing was sent.',
      reason: error instanceof Error ? error.message : String(error),
      delivered: false,
    },
    { status: 500 },
  )
}
