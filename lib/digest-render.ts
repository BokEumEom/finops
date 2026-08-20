import type { Digest } from '@finops/core'
import { findingSentence } from './finding-sentence'
import type { Formatters } from './format'
import type { Dictionary } from './i18n/dictionaries/en'

/**
 * The digest as text.
 *
 * Plain text rather than HTML, because the two destinations that matter both
 * take it: a Slack or Teams incoming webhook renders `text`, and an email body
 * needs no styling to be read on a phone. HTML would double the surface for the
 * sake of formatting nobody asked for.
 *
 * Order is the argument. The unit-cost line sits above the service breakdown
 * because whichever number is read first frames everything under it: "spend rose
 * 17.6%" invites "we grew, of course it did", and "cost per order rose 4.8%"
 * does not. For the same reason "what stands out" precedes the movers, the
 * anomalies and the budgets it is a reading of — an interpretation printed after
 * its evidence is a footnote, which is the ordering the Overview card settled on
 * and the ordering a reader skimming on a phone actually gets.
 */

export interface DigestRenderOptions {
  /**
   * The whole dictionary, not just its `digest` section.
   *
   * Findings render from `overview.finding*`, because there is one set of
   * sentences for them and the surface they appear on does not change what a
   * cliff means.
   */
  readonly t: Dictionary
  readonly fmt: Formatters
  /** "Effective cost" — which metric the total is measured in. */
  readonly metricLabel: string
  readonly dashboardUrl?: string
}

/** Two spaces, so a mover reads as indented under its heading in every client. */
const INDENT = '  '

export function renderDigestText(digest: Digest, options: DigestRenderOptions): string {
  const { fmt } = options
  const t = options.t.digest
  const lines: string[] = [t.title(digest.period.label)]

  // Before any figure. A partial period makes every comparison below it unsafe,
  // and a warning underneath the number it invalidates arrives too late.
  if (!digest.periodComplete) {
    lines.push('', `! ${t.partialPeriod(digest.period.label)}`)
  }

  lines.push('')
  lines.push(t.spend(options.metricLabel, fmt.currency(digest.total)))

  if (digest.change !== undefined && digest.comparison && digest.absoluteChange !== undefined) {
    lines.push(
      INDENT +
        t.versus(
          fmt.signedPercent(digest.change),
          digest.comparison.label,
          signedCurrency(digest.absoluteChange, fmt),
        ),
    )
  } else {
    lines.push(INDENT + t.noComparison)
  }

  if (digest.unitCost) {
    const unit = t.unitLine(digest.unitCost.unit, fmt.unitCost(digest.unitCost.current))
    lines.push(
      digest.unitCost.change === undefined
        ? unit
        : `${unit} (${fmt.signedPercent(digest.unitCost.change)})`,
    )
  }

  if (digest.quiet) {
    lines.push('', t.quiet)
    return withLink(lines, options)
  }

  /**
   * The comparison's own label, rather than a count of days.
   *
   * The Overview says "against the previous 30 days" because a date picker has
   * no other name for its window. A digest does: "2026-07", or the two dates it
   * already prints one line above. Naming it by length would also be wrong for
   * the monthly period — the month before July is 30 days and the month before
   * August is 31, so a single rendering of "the previous 31 days" is false for
   * half the year.
   */
  const window = digest.comparison?.label ?? digest.period.label

  if (digest.findings.length > 0) {
    lines.push('', t.stands)
    for (const finding of digest.findings) {
      lines.push(INDENT + findingSentence(finding, options.t, fmt, window))
    }
  }

  if (digest.increases.length > 0) {
    lines.push('', t.up)
    for (const mover of digest.increases) {
      lines.push(
        INDENT +
          t.moverLine(mover.key, signedCurrency(mover.change, fmt), fmt.percent(mover.shareOfChange, 0)),
      )
    }
  }

  if (digest.decreases.length > 0) {
    lines.push('', t.down)
    for (const mover of digest.decreases) {
      lines.push(
        INDENT +
          t.moverLine(mover.key, signedCurrency(mover.change, fmt), fmt.percent(mover.shareOfChange, 0)),
      )
    }
  }

  if (digest.anomalies.length > 0) {
    lines.push('', t.anomalies(digest.anomalies.length))
    for (const anomaly of digest.anomalies) {
      lines.push(
        INDENT +
          t.anomalyLine(
            anomaly.detectedOn,
            anomaly.serviceName,
            anomaly.accountName,
            fmt.currency(anomaly.impact),
            anomaly.cause,
          ),
      )
    }
  }

  if (digest.budgets.length > 0) {
    lines.push('', t.budgets(digest.budgets.length))
    for (const budget of digest.budgets) {
      lines.push(
        INDENT +
          t.budgetLine(
            budget.name,
            fmt.currency(budget.breached ? budget.actual : budget.forecast),
            fmt.currency(budget.monthlyLimit),
            budget.breached ? t.budgetOver : t.budgetForecast,
          ),
      )
    }
  }

  return withLink(lines, options)
}

/** `+$1,500` / `-$500` — the sign carries the direction the amount alone cannot. */
function signedCurrency(value: number, fmt: Formatters): string {
  const formatted = fmt.currency(Math.abs(value))
  return value < 0 ? `-${formatted}` : `+${formatted}`
}

function withLink(lines: readonly string[], options: DigestRenderOptions): string {
  const out = [...lines]
  if (options.dashboardUrl) out.push('', options.dashboardUrl)
  return out.join('\n')
}
