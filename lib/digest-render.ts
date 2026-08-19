import type { Digest } from '@finops/core'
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
 * does not.
 */

export interface DigestRenderOptions {
  readonly t: Dictionary['digest']
  readonly fmt: Formatters
  /** "Effective cost" — which metric the total is measured in. */
  readonly metricLabel: string
  readonly dashboardUrl?: string
}

/** Two spaces, so a mover reads as indented under its heading in every client. */
const INDENT = '  '

export function renderDigestText(digest: Digest, options: DigestRenderOptions): string {
  const { t, fmt } = options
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
