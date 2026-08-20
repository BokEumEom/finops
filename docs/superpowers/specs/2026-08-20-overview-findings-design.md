# Overview findings — design

- **Status:** Implemented 2026-08-20, verified against account 571279452153
- **Date:** 2026-08-20
- **Milestone:** §7 open choice 1, narrowed

> **Corrected during implementation.** Two things this document specified were
> wrong and are fixed above rather than left to mislead a later reader:
> the budget finding's basis (`monthly`, not `period` — its limit is a month's
> figure), and the sort, which was basis-blind under a basis-aware floor and let
> the date picker reorder the same account. A third, `unallocated`, was renamed
> `untagged` because the input only ever carried tag coverage.
>
> One further correction is recorded here rather than silently: this document
> implied cost per unit should be derived by aggregating `unitEconomics`
> periods. That is wrong. `UnitEconomicsReport` has no range-level figure, and
> aggregating it must drop partly-covered periods — so its numerator would be
> smaller than the `total` the hero renders, and the finding would quietly
> contradict the number directly above it. The implementation uses
> `volumeInRange` from `lib/digest-source.ts`, whose own docstring says it is
> "the same rule the unit-economics screen holds, applied to an arbitrary range
> rather than a calendar period", and which `/api/digest` already uses to build
> exactly this input. That is the layer converging with the digest, which is the
> point of the design.

## Context

STATE.md §7 listed an "Overview redesign" with three parts: a period-over-period
waterfall that reconciles to the delta, Top-5 small multiples on a shared axis,
and a derived findings list. Two of the three have since been delivered by other
work:

| Part | State on 2026-08-20 |
| --- | --- |
| Waterfall reconciling to the delta | **Shipped** on `/changes` as the contribution card. §9 records it being replaced with zero-centred diverging bars, because a true waterfall cannot show a 1.8% month |
| Top-5 small multiples | **The stated reason is gone.** The objection was "stacked bars cannot show a single service's trend"; `app/page.tsx` now has a Top-5 `MultiLine` card. Small multiples remain a possible improvement, not a gap |
| Derived findings list | **Unbuilt.** Nothing on the Overview says what was noticed |

So this design covers the findings list only. The Overview is not a blank screen
being redesigned; it is a working screen gaining one thing it does not have.

**What is missing today.** Every number on the Overview must be interpreted by
the reader. The page reports that spend moved 12%, and separately ranks services,
and separately lists movers — but nothing says "spend is up 12% and half of that
is RDS". The digest says exactly that, to people who do not open the dashboard.
The people who do open it get less.

## Decision: a layer above `buildDigest`, not inside it

`buildDigest` in `packages/core/src/digest.ts` is already a findings engine. It
computes the total and delta, filters movers through a materiality floor, selects
in-period anomalies and breached budgets, and decides `quiet` — "nothing here
needs anyone to do anything". It is also range-agnostic: the weekly/monthly
constraint lives in the `/api/digest` route, not in the function.

Three options were considered:

- **A — call `buildDigest` from the Overview and render its output.** Cheapest,
  and consistency with the digest is free. Rejected because the findings would
  then know less than the tiles directly above them: no expiry cliff, no tag
  coverage, no workload savings.
- **B — extend `DigestInput`/`Digest` with the extra signals.** One engine, both
  surfaces richer. Rejected because it pushes the Overview's requirements into
  M9's type, and `Digest` is currently a small pure thing worth keeping small.
- **C — a `findings` module above `buildDigest`.** Chosen. Aggregation and
  selection are different jobs. `buildDigest` is untouched, and the digest can
  adopt the same layer later so both surfaces say the same thing.

The failure this avoids: a digest that mails "nothing needs attention this week"
while the dashboard shows five findings for the same period. That is the defect
class §9 records repeatedly — two labels on one artifact disagreeing about what
the numbers mean.

## A finding is a fact, not a sentence

§9 records this lesson twice already. `checkExposure` returned prose and left
English on a Korean page; the commitment gap notice did the same, on the one
paragraph explaining why the figures below it were incomplete. Both were fixed
the same way: return the fact, render the language.

`Finding` is therefore a discriminated union carrying codes and numbers only.

```ts
/** Which total this finding's amount is comparable against. See "Materiality". */
export type FindingBasis = 'period' | 'monthly'

interface Weighted {
  /** Always currency, always positive. The common scale every finding ranks on. */
  readonly weight: number
  readonly basis: FindingBasis
}

/**
 * Derived from the union, never written out beside it. A hand-kept list agrees
 * on the day it is written and has nothing enforcing it afterwards, and the
 * dictionary is keyed off this — so drift ends as a finding with no sentence.
 */
export type FindingCode = Finding['code']

export type Finding =
  | (Weighted & { code: 'spend-moved'; change: number; absolute: number })
  | (Weighted & { code: 'driver'; service: string; shareOfChange: number; change: number })
  | (Weighted & { code: 'anomaly'; count: number; impact: number })
  | (Weighted & { code: 'cliff'; endDate: string; count: number; monthlyAmount: number })
  | (Weighted & { code: 'untagged'; ratio: number; amount: number })
  | (Weighted & { code: 'budget'; name: string; overBy: number; breached: boolean })
  | (Weighted & { code: 'optimization'; amount: number; quickWinAmount: number })
  | (Weighted & { code: 'unit-cost'; label: string; unit: string; change: number })
```

The Korean dictionary is typed as the English one, so adding a code without
translating it fails the build rather than rendering English inside a Korean
sentence. That property already exists; this design relies on it rather than
adding a check.

## Materiality is a filter; money is the sort

The same rule the quick-wins list arrived at, and for the same reason. Rank alone
is not a filter: the top three movers of a flat period are still the top three,
and a confident-looking list of noise is how a screen teaches people to skim past
it.

1. **Filter.** A finding must reach **1% of the comparable total** to be listed.
   The threshold is `MOVER_FLOOR`, which `digest.ts` currently declares as a
   module-private constant. It gets exported and imported rather than copied: a
   second `0.01` in a second file is two thresholds that agree today.
2. **Sort.** Everything past the filter ranks by money, descending, regardless
   of kind. Findings are not grouped by type — grouping would decide for the
   reader that a budget matters more than an anomaly, which depends entirely on
   the amounts. The **sort key is monthly-equivalent** for every finding, for
   the reason in the next section.

### The unit trap this avoids

Three of the eight sources are **monthly rates** — the expiry cliff's monthly
amount, workload savings per month, and budgets, whose `monthlyLimit` and
`actual` are monthly by construction. The rest are **period totals**. Comparing
a monthly rate against 1% of a six-month total would understate the rate sources
by a factor of six, and comparing the other way would overstate them.

§9 records this exact error class twice: "The monthly rate divided by period
count" (a portfolio reported $643/month on the page and $9,637/month over MCP)
and "The impact averaged the whole window" (understated an exposure fivefold).
Both were arithmetically defensible and both produced a confidently wrong number
with nothing failing.

So each finding declares its `basis`, and the floor is applied against the
matching total:

- `basis: 'period'` → compared against the period total.
- `basis: 'monthly'` → compared against the period's **monthly-equivalent
  total**, derived from elapsed days rather than bucket count, which is how
  `commitment.ts` already computes a monthly rate.

**The sort has to be range-invariant too, and only the sort key is converted.**
A basis-aware floor with a basis-blind sort reorders the same account when
somebody moves the date picker: over six months a $40,000 swing outranks a
$2,000/month cliff, and over one week the swing is $1,500 while the cliff has
not changed at all. Both orderings are defensible and they cannot both answer
"what stands out". So the sort key is monthly-equivalent for every finding —
`monthlyRate(weight, days)` for period findings, `weight` as-is for monthly
ones.

`weight` itself is never converted, and is always rendered in the basis it was
reported in. A cliff costing $2,438/month is not a $14,628 fact, and writing it
as one would invent a horizon nobody chose. The conversion exists to order the
list, not to restate the numbers in it.

### Weight per code

| Code | `weight` | `basis` |
| --- | --- | --- |
| `spend-moved` | absolute change in the period | `period` |
| `driver` | that service's absolute change | `period` |
| `anomaly` | summed impact of in-range anomalies | `period` |
| `cliff` | monthly amount expiring | `monthly` |
| `untagged` | cost carrying no tag, in the period | `period` |
| `budget` | amount over, or forecast over, the limit | `monthly` |
| `optimization` | total identified monthly saving | `monthly` |
| `unit-cost` | absolute change in cost per unit × period volume | `period` |

`optimization` weights on the total identified saving rather than the quick-win
subset. The weight measures the size of the opportunity; the sentence says how
much of it is reachable this week. Baking the reachable-only judgement into the
sort would be a second decision hidden inside the first.

## A quiet period says so

When nothing clears the floor, the card renders "nothing needs attention in this
period" rather than an empty list. §2 gives the reasoning for the digest and it
transfers unchanged — a surface that always looks alarming gets ignored, and then
the period that matters is ignored with it.

**The rule is borrowed, not the predicate.** `Digest.quiet` is a specific
conjunction: spend did not move 2%, unit cost did not move 2%, no anomalies, no
breached budgets. Findings are quiet when the filtered list is empty, which is a
weaker and broader test over more sources. These two agree in the ordinary case
and can disagree at the edges — a 1.5% spend move with a large expiry cliff is
quiet to the digest and not quiet here. That is correct, because the cliff is a
source the digest does not have, and it is exactly the divergence that closes if
the digest later adopts this layer.

An empty card and a quiet card are different claims. The first reads as broken.

## Every finding links to the screen that answers it

`driver` → `/changes` · `anomaly` → `/anomalies` · `cliff` → `/commitments` ·
`untagged` → `/allocation` · `budget` → `/budgets` · `optimization` →
`/optimization` · `unit-cost` → `/unit-economics` · `spend-moved` → `/changes`.

The href is not part of the `Finding` type — it is a presentation concern and
lives in the component, keyed by code. `core` does not know this application has
routes.

## Non-goals

- **No recommendations.** "Reduce RDS" is not a finding. This project reports
  facts and marks estimates as estimates; a list that tells people what to do
  would be inventing judgement it cannot support, on data that cannot support it.
- **No new screen.** Findings live on the Overview.
- **No lifecycle.** Dismissing or acknowledging a finding needs writable state,
  which was deferred on 2026-08-20 (STATE.md §7).
- **No severity colours as the primary encoding.** Rank and amount carry the
  message; colour may reinforce but must not be the only channel, per the
  existing chart rules.

## Placement

Below the hero and the four stat tiles, above the trend chart.

The digest puts cost per unit above the service breakdown because whichever
number is read first frames the rest. The same argument applies here: findings
are the interpretation, and an interpretation that appears after the evidence is
a footnote.

## Sources, and the property worth protecting

All eight sources are free. **This adds no Cost Explorer request.**

| Source | Where it comes from | Added cost |
| --- | --- | --- |
| Spend change, drivers | Already loaded — `total`, `priorTotal`, `byService`, `priorByService` | none |
| Anomalies | Already loaded — `listAnomalies()` | none |
| Cliff | Already loaded — `commitments()` + `groupByExpiry` | none |
| Unallocated | Already loaded — `tagCoverage()` | none |
| Budgets | `listBudgets()` — AWS Budgets API, not Cost Explorer | no per-request charge |
| Workload savings | `optimizations()` — Cost Optimization Hub | free; measured at $0 on 2026-08-20 |
| Cost per unit | `readBusinessMetrics()` (local file) + the `total`/`priorTotal` already on the page | none |

The two new calls join the existing `Promise.all` rather than being awaited after
it. `6ed8572` removed three waterfalls from this page and reintroducing one to
add a summary card would be a poor trade.

## Range semantics

The Overview's range is arbitrary — six complete months by default, with
quick-picks and a custom control. A finding computed over six months is a
different statement from the same finding over a week, so **every finding names
its own window in its rendered sentence**. §9 records what happens otherwise: a
card titled "전월 대비" above a six-month comparison, with a subtitle underneath
correctly describing something else.

`periodComplete` from the digest applies here too. A month-to-date range makes
every comparison provisional, and findings drawn from it are marked rather than
suppressed — the same treatment unit economics gives a partly-covered period.

## Module boundaries

```
packages/core/src/findings.ts     buildFindings(input): readonly Finding[]
                                   pure; no I/O; no routes; no strings
app/page.tsx                       assembles input from data it already loads
components/ui/FindingList.tsx      renders code → sentence via the dictionary,
                                   attaches href, handles the quiet case
lib/i18n/dictionaries/{en,ko}.ts   one entry per code, typed
```

`buildFindings` takes a single `FindingsInput` object and returns a sorted,
filtered array. It does not take the store, does not fetch, and does not format.
That keeps it testable without mocks and keeps the boundary lint satisfied.

## Error handling

A source that fails must cost its own findings and nothing else. The Overview
already demonstrates the pattern — `store.totalCost(prior, metric).catch(() =>
null)`, added after a missing comparison blanked the whole dashboard (§9).

`listBudgets()` and `optimizations()` therefore get the same treatment: on
rejection they contribute no findings, and the rest of the list renders. An
`optimizations()` call against an unenrolled account already returns an
`unavailable` string rather than throwing; that case produces no finding and is
not an error.

## Testing

`packages/core/src/findings.test.ts`:

- A finding below the floor is excluded; one above it is kept.
- A **monthly-basis** finding is measured against the monthly-equivalent total,
  not the period total. Explicitly: a cliff worth 2% of monthly spend survives a
  six-month range, which it would not under a period-total floor.
- Sorting is by weight across kinds — a large budget overrun outranks a small
  anomaly, and vice versa.
- `quiet` is true when nothing clears the floor, and the list is empty.
- Each code is constructed with the right weight and basis.
- A failed or unavailable source yields no findings rather than throwing.

Missing translations are caught by the typechecker, not by a test.

## Deferred

- **The digest adopting this layer.** The point of building it as a layer, but
  M9 works today and changing it is a separate change with its own risk.
- **Small multiples** replacing the Top-5 `MultiLine`. A real improvement when
  five series have very different magnitudes, which the live account does
  (CloudWatch dominates). Not part of this work.
- **Per-team findings**, which need the per-team scoping that M10 deferred.
- **An `unmapped` finding.** This design originally called the tag-coverage
  finding `unallocated` and described it as untagged *plus* unmapped cost. §9
  records why that is wrong: cost with no tag and cost tagged with a value the
  org chart does not know need opposite fixes — tag a resource, versus update a
  mapping — and the seeded estate holds $189,403 of the first against $548,237
  of the second, which is not a rounding difference. The code is `untagged` and
  counts only the first. `unmapped` is a second finding when the Overview loads
  mapping data, which today it does not.
