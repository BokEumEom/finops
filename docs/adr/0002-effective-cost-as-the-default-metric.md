# ADR-0002: Effective cost is the default metric, not unblended

- **Status:** Accepted
- **Date:** 2026-08-18

## Context

AWS exposes several cost metrics, and the choice of default silently determines
whether every allocation number in the product is right or wrong.

**Unblended cost** charges a reserved instance at its full on-demand rate to whoever
ran it, and books the commitment discount separately. A team fully covered by a
Savings Plan therefore appears to cost significantly more than it does, while the team
that bought the commitment appears impossibly cheap. This is the AWS console default
and, consequently, the default of most dashboards built on top of it.

**Net amortized cost** spreads the commitment onto the workloads that consumed it and
includes enterprise discount program pricing.

[Woowa Brothers' account of three years running FinOps in
production](https://techblog.woowahan.com/22855/) is explicit that net amortized is the
correct basis for organizational allocation, and that getting this wrong undermines
the whole practice: teams argue with showback numbers they can demonstrate are wrong,
and they are right to.

The seeded dataset reproduces the effect. In one month, RDS shows **$37.5k effective
against $8.8k billed** — an unblended view would tell that team they consume a quarter
of what they actually do.

## Decision

FOCUS `EffectiveCost` (AWS `NetAmortizedCost`) is the default metric on every view.
`BilledCost` (`NetUnblendedCost`) and `ListCost` are selectable, and the active metric
is named on screen with a one-line explanation of what it means, so a number is never
ambiguous about which lens produced it.

Blended cost is not offered at all. It averages rates across a consolidated billing
family, so it describes no real account's costs and misleads in every allocation
context. Offering it as an option would imply there is a situation where it is the
right answer.

## Consequences

**Good.** Showback numbers survive contact with the team being shown them. The
Overview presents billed, effective, and list side by side, which makes the
relationship legible instead of a footnote: billed reconciles with finance, effective
allocates to workloads, and the gap to list is what discounting earned.

**Costs.** Effective and billed cost differ sharply per service while reconciling in
total, and a user who has only ever seen an unblended console will initially believe
the tool is wrong. The per-view metric description is the mitigation, and it is not
optional chrome.

**Implication for adapters.** Every provider must map its own amortized metric to
`EffectiveCost`. A provider that cannot is required to declare so in
`capabilities().supportedMetrics` rather than quietly substituting unblended, which
would reintroduce the exact error this decision exists to prevent.
