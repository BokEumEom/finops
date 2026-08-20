# Overview Findings List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a derived findings list to the Overview that states what the numbers on the page mean, ranked by money, silent when nothing is material.

**Architecture:** A pure `buildFindings` in `@finops/core` sits above `buildDigest`, takes values the Overview already loads plus two free API calls, and returns a sorted array of typed facts. Strings live in the dictionaries; routes live in the component. Spec: `docs/superpowers/specs/2026-08-20-overview-findings-design.md`.

**Tech Stack:** TypeScript 6, Next.js App Router (Server Components), Vitest, `@finops/core` workspace package.

---

## Orientation for someone new to this codebase

Read these before starting. They are short and they explain conventions that are
not obvious:

- `packages/core/src/digest.ts` — the closest existing analogue. Same shape of
  job (select what matters from cost data), same materiality idea.
- `packages/core/src/optimization.test.ts` — the test style used here: a
  `Partial<T>` factory helper, `describe`/`it`, plain `expect`.
- `app/page.tsx` — the Overview. Everything is loaded in **one** `Promise.all`
  on purpose; `6ed8572` removed three waterfalls from this page.
- `lib/i18n/dictionaries/en.ts` and `ko.ts` — `ko` is typed as `en`, so a
  missing Korean key is a **compile error**, not a runtime fallback.

Conventions that will trip you up:

- **Never return prose from `packages/core`.** Core returns codes and numbers;
  the dictionary turns them into sentences. This has been broken twice and both
  times shipped English onto a Korean page.
- **Immutability.** `readonly` on every interface field; never mutate an input.
- **No `console.log`.** A hook warns on it.
- Run `bun run check` before every commit. It is typecheck + lint + IAM policy
  assertion + tests.

---

## File structure

| File | Responsibility |
| --- | --- |
| `packages/core/src/findings.ts` | **Create.** Types + `buildFindings`. Pure: no I/O, no strings, no routes |
| `packages/core/src/findings.test.ts` | **Create.** Unit tests |
| `packages/core/src/digest.ts` | **Modify.** Export `MOVER_FLOOR` so findings imports it instead of copying `0.01` |
| `packages/core/src/index.ts` | **Modify.** Re-export the new symbols |
| `lib/i18n/dictionaries/en.ts` | **Modify.** One entry per finding code |
| `lib/i18n/dictionaries/ko.ts` | **Modify.** Same keys, Korean |
| `components/ui/FindingList.tsx` | **Create.** Renders code → sentence, attaches href, handles the empty case |
| `app/page.tsx` | **Modify.** Two extra calls in the existing `Promise.all`, assemble input, render the card |

---

## Task 1: Export the materiality threshold

`MOVER_FLOOR` is currently module-private in `digest.ts`. Findings must import it
rather than declare a second `0.01` — two constants that agree today are two
constants that can stop agreeing.

**Files:**
- Modify: `packages/core/src/digest.ts:121`
- Modify: `packages/core/src/index.ts:96`

- [ ] **Step 1: Export the constant**

In `packages/core/src/digest.ts`, change the declaration (keep the existing
comment above it exactly as it is):

```ts
export const MOVER_FLOOR = 0.01
```

- [ ] **Step 2: Re-export from the package index**

In `packages/core/src/index.ts`, find the line `export { buildDigest } from './digest'` and replace it with:

```ts
export { MOVER_FLOOR, buildDigest } from './digest'
```

- [ ] **Step 3: Verify nothing broke**

Run: `bun run check`
Expected: PASS — 441 tests, no type errors. This step changes visibility only.

- [ ] **Step 4: Commit**

```bash
git add packages/core/src/digest.ts packages/core/src/index.ts
git commit -m "refactor(core): export MOVER_FLOOR so a second surface can share the threshold"
```

---

## Task 2: The types and the two-basis floor

> **Amended after review (2026-08-20).** Task 2 shipped as `d853636` and was then
> corrected. Review found that the floor was basis-aware while the sort was not,
> so the same account reordered itself when the range changed — the code block
> below predates the fix. What shipped additionally has: a `sortKey` converting
> every weight to monthly-equivalent for ordering only; `FindingCode` derived as
> `Finding['code']` rather than hand-listed; the `unallocated` code renamed
> `untagged`; and an inert `Math.max(0, total)` clamp removed. Read
> `packages/core/src/findings.ts` for the current shape, not this block.

This is the task that locks the machinery. It implements `spend-moved` only —
one source is enough to prove the filter and the sort, and the remaining sources
are additions rather than changes.

**Files:**
- Create: `packages/core/src/findings.ts`
- Create: `packages/core/src/findings.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `packages/core/src/findings.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { buildFindings, type FindingsInput } from './findings'

const input = (over: Partial<FindingsInput> = {}): FindingsInput => ({
  total: 100_000,
  days: 30,
  current: new Map(),
  anomaliesInPeriod: [],
  ...over,
})

describe('buildFindings — spend-moved', () => {
  it('reports a move that clears one per cent of the period total', () => {
    const found = buildFindings(input({ total: 100_000, previousTotal: 90_000 }))

    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({
      code: 'spend-moved',
      basis: 'period',
      absolute: 10_000,
    })
  })

  it('drops a move below the floor rather than reporting noise', () => {
    // $500 on a $100,000 period is 0.5%, under the 1% floor.
    const found = buildFindings(input({ total: 100_000, previousTotal: 99_500 }))

    expect(found).toHaveLength(0)
  })

  it('says nothing when there is no comparison to divide by', () => {
    // A previous total of zero is not "up infinity per cent". The absolute
    // figure is on the hero tile either way.
    expect(buildFindings(input({ total: 100_000, previousTotal: 0 }))).toHaveLength(0)
    expect(buildFindings(input({ total: 100_000 }))).toHaveLength(0)
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `bunx vitest run packages/core/src/findings.test.ts`
Expected: FAIL — `Failed to resolve import "./findings"`.

- [ ] **Step 3: Write the module**

Create `packages/core/src/findings.ts`:

```ts
import { monthlyRate } from './commitment'
import { MOVER_FLOOR } from './digest'
import type { Anomaly, Budget } from './provider/types'
import type { ExpiryGroup } from './commitment'

/**
 * What the Overview noticed, as facts rather than sentences.
 *
 * Every number on that page has to be interpreted by whoever is reading it. The
 * page reports that spend moved, and separately ranks services, and separately
 * lists movers — but nothing says "spend is up 12% and half of it is RDS". The
 * digest says exactly that, to people who never open the dashboard; the people
 * who do open it were getting less.
 *
 * This sits *above* `buildDigest` rather than inside it. Aggregation and
 * selection are different jobs, and the Overview has signals the digest does not
 * — an expiry cliff, tag coverage, workload savings. Keeping it a layer means
 * the digest can adopt it later and the two surfaces stop being able to
 * disagree.
 *
 * **Nothing here returns a string.** Core returns a code and numbers, the
 * dictionary renders the language. Returning prose has put English on a Korean
 * page twice in this project.
 */

export type FindingCode =
  | 'spend-moved'
  | 'driver'
  | 'anomaly'
  | 'cliff'
  | 'untagged'
  | 'budget'
  | 'optimization'
  | 'unit-cost'

/**
 * Which total this finding's weight is comparable against.
 *
 * Some sources are period totals and some are monthly rates. Measuring a
 * monthly rate against one per cent of a six-month total understates it
 * sixfold, which is an error this project has already made twice — a monthly
 * rate divided by period count, and an impact averaged over its window. Both
 * were arithmetically defensible and both were confidently wrong.
 */
export type FindingBasis = 'period' | 'monthly'

interface Weighted {
  /** Always currency, always positive. The one scale every kind ranks on. */
  readonly weight: number
  readonly basis: FindingBasis
}

export type Finding =
  | (Weighted & { readonly code: 'spend-moved'; readonly change: number; readonly absolute: number })
  | (Weighted & {
      readonly code: 'driver'
      readonly service: string
      readonly shareOfChange: number
      readonly change: number
    })
  | (Weighted & { readonly code: 'anomaly'; readonly count: number; readonly impact: number })
  | (Weighted & {
      readonly code: 'cliff'
      readonly endDate: string
      readonly count: number
      readonly monthlyAmount: number
    })
  | (Weighted & { readonly code: 'untagged'; readonly ratio: number; readonly amount: number })
  | (Weighted & {
      readonly code: 'budget'
      readonly name: string
      readonly overBy: number
      readonly breached: boolean
    })
  | (Weighted & {
      readonly code: 'optimization'
      readonly amount: number
      readonly quickWinAmount: number
    })
  | (Weighted & {
      readonly code: 'unit-cost'
      readonly label: string
      readonly unit: string
      readonly change: number
    })

export interface FindingsInput {
  /** Cost for the selected period. */
  readonly total: number
  /** The preceding window of equal length. Absent when the provider cannot reach it. */
  readonly previousTotal?: number
  /** Elapsed days in the period. Monthly-basis findings are measured against this. */
  readonly days: number
  readonly current: ReadonlyMap<string, number>
  readonly previous?: ReadonlyMap<string, number>
  /** Already narrowed to the period by the caller, as the field name says. */
  readonly anomaliesInPeriod: readonly Anomaly[]
  readonly coverage?: { readonly totalCost: number; readonly fullyTaggedCost: number }
  /** Expiry groups, soonest first, as `groupByExpiry` returns them. */
  readonly expiry?: readonly ExpiryGroup[]
  readonly budgets?: readonly Budget[]
  readonly optimization?: {
    readonly identifiedMonthly: number
    readonly quickWinMonthly: number
  }
  readonly unitCost?: {
    readonly label: string
    readonly unit: string
    readonly current: number
    readonly previous?: number
    /** Units in the period. Turns a per-unit change into money for ranking. */
    readonly volume: number
  }
}

function spendMoved(input: FindingsInput): readonly Finding[] {
  const previous = input.previousTotal
  // No rate without a denominator, and "up from zero" is not a percentage.
  if (previous === undefined || previous <= 0) return []

  const absolute = input.total - previous
  return [
    {
      code: 'spend-moved',
      weight: Math.abs(absolute),
      basis: 'period',
      change: absolute / previous,
      absolute,
    },
  ]
}

/**
 * Materiality is the filter; money is the sort.
 *
 * The same rule the quick-wins list arrived at. A rank alone is not a filter —
 * the top three movers of a flat period are still the top three, and a
 * confident-looking list of noise is how a screen teaches people to skim past
 * it. Past the filter, kind carries no privilege: whether a budget overrun
 * outranks an anomaly depends on the amounts, not on a taxonomy.
 */
export function buildFindings(input: FindingsInput): readonly Finding[] {
  const found: readonly Finding[] = [...spendMoved(input)]

  // A period with no spend has no scale to be material against, so nothing is
  // filtered rather than everything being. Same choice as `digest.material`.
  const floor: Record<FindingBasis, number> = {
    period: Math.max(0, input.total) * MOVER_FLOOR,
    monthly: monthlyRate(Math.max(0, input.total), input.days) * MOVER_FLOOR,
  }

  return [...found]
    .filter((finding) => finding.weight >= floor[finding.basis])
    .sort((a, b) => b.weight - a.weight)
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `bunx vitest run packages/core/src/findings.test.ts`
Expected: PASS — 3 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/findings.ts packages/core/src/findings.test.ts
git commit -m "feat(core): findings, with materiality as the filter and money as the sort"
```

---

## Task 3: The basis rule, proved

Add the two monthly-basis sources — the expiry cliff and workload savings. This
task exists to make the basis rule fail loudly if it is ever removed.

**Files:**
- Modify: `packages/core/src/findings.ts`
- Modify: `packages/core/src/findings.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `packages/core/src/findings.test.ts`:

```ts
import type { Commitment, ExpiryGroup } from './commitment'

const expiryGroup = (over: Partial<ExpiryGroup> = {}): ExpiryGroup => ({
  endDate: '2026-09-08',
  daysRemaining: 19,
  commitments: [] as readonly Commitment[],
  monthlyCommitment: 1_000,
  ...over,
})

describe('buildFindings — monthly basis', () => {
  it('measures a cliff against the monthly rate, not the period total', () => {
    // Six months at ~$100k/month. A $2,000/month cliff is 2% of monthly spend
    // and would be 0.33% of the period total — under a period floor it would
    // vanish, which is the sixfold understatement this rule exists to stop.
    const found = buildFindings(
      input({
        total: 600_000,
        days: 182,
        expiry: [expiryGroup({ monthlyCommitment: 2_000 })],
      }),
    )

    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ code: 'cliff', basis: 'monthly', monthlyAmount: 2_000 })
  })

  it('still drops a cliff that is immaterial against monthly spend', () => {
    const found = buildFindings(
      input({ total: 600_000, days: 182, expiry: [expiryGroup({ monthlyCommitment: 100 })] }),
    )

    expect(found).toHaveLength(0)
  })

  it('reports identified savings and how much of it is reachable now', () => {
    const found = buildFindings(
      input({
        total: 600_000,
        days: 182,
        optimization: { identifiedMonthly: 5_000, quickWinMonthly: 3_200 },
      }),
    )

    expect(found[0]).toMatchObject({
      code: 'optimization',
      basis: 'monthly',
      amount: 5_000,
      quickWinAmount: 3_200,
    })
  })

  it('ranks across kinds by money alone', () => {
    const found = buildFindings(
      input({
        total: 600_000,
        days: 182,
        previousTotal: 560_000,
        expiry: [expiryGroup({ monthlyCommitment: 2_000 })],
      }),
    )

    // $40,000 over 182 days is $6,690/month, which outranks a $2,000/month
    // cliff. The sort key is monthly-equivalent for both, so this order does
    // not depend on the range the reader happens to have selected.
    expect(found.map((f) => f.code)).toEqual(['spend-moved', 'cliff'])
  })

  it('keeps that order when the same account is read over one week', () => {
    // Same run rate, same cliff, a seventh of the window. A basis-blind sort
    // would flip these; the monthly-equivalent key cannot.
    const found = buildFindings(
      input({
        total: 23_000,
        days: 7,
        previousTotal: 21_500,
        expiry: [expiryGroup({ monthlyCommitment: 2_000 })],
      }),
    )

    expect(found.map((f) => f.code)).toEqual(['spend-moved', 'cliff'])
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `bunx vitest run packages/core/src/findings.test.ts`
Expected: FAIL — the cliff and optimization tests get `[]`.

- [ ] **Step 3: Implement the two sources**

In `packages/core/src/findings.ts`, add these functions after `spendMoved`:

```ts
function cliff(input: FindingsInput): readonly Finding[] {
  // Soonest first, and only the soonest. Commitments bought together expire
  // together, which is why the exposure is a date rather than a list.
  const next = input.expiry?.[0]
  if (next === undefined || next.monthlyCommitment <= 0) return []

  return [
    {
      code: 'cliff',
      weight: next.monthlyCommitment,
      basis: 'monthly',
      endDate: next.endDate,
      count: next.commitments.length,
      monthlyAmount: next.monthlyCommitment,
    },
  ]
}

function optimization(input: FindingsInput): readonly Finding[] {
  const report = input.optimization
  if (report === undefined || report.identifiedMonthly <= 0) return []

  // Weighted on the whole opportunity, not the quick-win subset. The weight
  // measures how big the thing is; the sentence says how much is reachable this
  // week. Ranking on the reachable part would hide a second judgement inside
  // the first.
  return [
    {
      code: 'optimization',
      weight: report.identifiedMonthly,
      basis: 'monthly',
      amount: report.identifiedMonthly,
      quickWinAmount: report.quickWinMonthly,
    },
  ]
}
```

Then extend the array in `buildFindings`:

```ts
  const found: readonly Finding[] = [...spendMoved(input), ...cliff(input), ...optimization(input)]
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `bunx vitest run packages/core/src/findings.test.ts`
Expected: PASS — 7 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/findings.ts packages/core/src/findings.test.ts
git commit -m "feat(core): monthly-basis findings, measured against a monthly total"
```

---

## Task 4: The period-basis sources

Drivers, anomalies, untagged cost, and budgets. Note that **budgets are
monthly** — `Budget.monthlyLimit` and `Budget.actual` are monthly by
construction, so a budget overrun is a monthly-basis finding despite arriving
with the period sources.

**Files:**
- Modify: `packages/core/src/findings.ts`
- Modify: `packages/core/src/findings.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `packages/core/src/findings.test.ts`:

```ts
import type { Anomaly, Budget } from './provider/types'

const anomaly = (over: Partial<Anomaly> = {}): Anomaly => ({
  id: 'a1',
  detectedOn: '2026-07-14',
  startDate: '2026-07-14',
  endDate: '2026-07-15',
  accountName: 'prod',
  serviceName: 'AmazonRDS',
  impact: 4_000,
  baseline: 1_000,
  cause: 'spike',
  ...over,
})

const budget = (over: Partial<Budget> = {}): Budget => ({
  id: 'b1',
  name: 'Platform',
  scope: 'team',
  scopeValue: 'platform',
  monthlyLimit: 10_000,
  actual: 12_000,
  forecast: 13_000,
  ...over,
})

describe('buildFindings — period sources', () => {
  it('names the largest mover in each direction, not every mover', () => {
    const found = buildFindings(
      input({
        total: 100_000,
        previous: new Map([
          ['AmazonRDS', 10_000],
          ['AmazonEC2', 30_000],
          ['AmazonS3', 20_000],
        ]),
        current: new Map([
          ['AmazonRDS', 40_000],
          ['AmazonEC2', 10_000],
          ['AmazonS3', 19_000],
        ]),
      }),
    )

    const drivers = found.filter((f) => f.code === 'driver')
    // One up, one down. /changes has both tables in full; a summary crowded by
    // one kind stops summarising the others.
    expect(drivers).toHaveLength(2)
    expect(drivers.map((d) => (d.code === 'driver' ? d.service : ''))).toEqual([
      'AmazonRDS',
      'AmazonEC2',
    ])
  })

  it('reports anomalies as one line, because /anomalies enumerates them', () => {
    const found = buildFindings(
      input({ total: 100_000, anomaliesInPeriod: [anomaly(), anomaly({ id: 'a2', impact: 3_000 })] }),
    )

    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ code: 'anomaly', count: 2, impact: 7_000 })
  })

  it('separates untagged cost from the total it is a share of', () => {
    const found = buildFindings(
      input({ total: 100_000, coverage: { totalCost: 100_000, fullyTaggedCost: 70_000 } }),
    )

    expect(found[0]).toMatchObject({ code: 'untagged', amount: 30_000, ratio: 0.3 })
  })

  it('treats a budget as monthly, because its limit is', () => {
    const found = buildFindings(input({ total: 600_000, days: 182, budgets: [budget()] }))

    expect(found[0]).toMatchObject({
      code: 'budget',
      basis: 'monthly',
      name: 'Platform',
      overBy: 2_000,
      breached: true,
    })
  })

  it('reports a forecast breach that has not happened yet', () => {
    const found = buildFindings(
      input({
        total: 600_000,
        days: 182,
        budgets: [budget({ actual: 9_000, forecast: 13_000 })],
      }),
    )

    expect(found[0]).toMatchObject({ code: 'budget', overBy: 3_000, breached: false })
  })

  it('is empty when nothing clears its floor', () => {
    expect(buildFindings(input({ total: 100_000 }))).toEqual([])
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `bunx vitest run packages/core/src/findings.test.ts`
Expected: FAIL — six new failures.

- [ ] **Step 3: Implement the four sources**

In `packages/core/src/findings.ts`, add this import at the top alongside the others:

```ts
import { explainChange } from './change'
```

Add this constant below the type declarations:

```ts
/**
 * How many movers of one kind may crowd the list.
 *
 * The floor decides what is material; this decides that a summary does not
 * enumerate. `/changes` carries both driver tables in full, and a findings list
 * filled with eight services has stopped summarising everything else on it.
 */
const DRIVERS_PER_DIRECTION = 1
```

Add these functions after `optimization`:

```ts
function drivers(input: FindingsInput): readonly Finding[] {
  if (input.previous === undefined) return []

  // The label is carried into the result and never read here — findings name
  // their window when the dictionary renders them, where the locale is known.
  const breakdown = explainChange(input.previous, input.current, { currentPeriod: '' })

  return [
    ...breakdown.increases.slice(0, DRIVERS_PER_DIRECTION),
    ...breakdown.decreases.slice(0, DRIVERS_PER_DIRECTION),
  ].map((contribution) => ({
    code: 'driver' as const,
    weight: Math.abs(contribution.change),
    basis: 'period' as const,
    service: contribution.key,
    shareOfChange: contribution.shareOfChange,
    change: contribution.change,
  }))
}

function anomalies(input: FindingsInput): readonly Finding[] {
  if (input.anomaliesInPeriod.length === 0) return []

  // One line, not one per anomaly. The count and the money are what belongs in
  // a summary; /anomalies is where they are listed.
  const impact = input.anomaliesInPeriod.reduce((sum, item) => sum + item.impact, 0)

  return [
    {
      code: 'anomaly',
      weight: impact,
      basis: 'period',
      count: input.anomaliesInPeriod.length,
      impact,
    },
  ]
}

function untagged(input: FindingsInput): readonly Finding[] {
  const coverage = input.coverage
  if (coverage === undefined || coverage.totalCost <= 0) return []

  const amount = coverage.totalCost - coverage.fullyTaggedCost
  if (amount <= 0) return []

  return [
    {
      code: 'untagged',
      weight: amount,
      basis: 'period',
      ratio: amount / coverage.totalCost,
      amount,
    },
  ]
}

function budgets(input: FindingsInput): readonly Finding[] {
  // Monthly, not period. `monthlyLimit` and `actual` are a month's figures, so
  // measuring an overrun against a six-month total would divide it by six.
  return (input.budgets ?? [])
    .filter((item) => item.actual > item.monthlyLimit || item.forecast > item.monthlyLimit)
    .map((item) => {
      const breached = item.actual > item.monthlyLimit
      const overBy = (breached ? item.actual : item.forecast) - item.monthlyLimit

      return {
        code: 'budget' as const,
        weight: overBy,
        basis: 'monthly' as const,
        name: item.name,
        overBy,
        breached,
      }
    })
}
```

Replace the `found` array in `buildFindings` with the full set:

```ts
  const found: readonly Finding[] = [
    ...spendMoved(input),
    ...drivers(input),
    ...anomalies(input),
    ...cliff(input),
    ...untagged(input),
    ...budgets(input),
    ...optimization(input),
  ]
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `bunx vitest run packages/core/src/findings.test.ts`
Expected: PASS — 13 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/findings.ts packages/core/src/findings.test.ts
git commit -m "feat(core): drivers, anomalies, untagged cost and budget overruns"
```

---

## Task 5: Cost per unit

The last source, and the only one whose weight is derived rather than read.
A per-unit change is not money until it is multiplied by the units it applies
to; without that it cannot be ranked against the others.

**Files:**
- Modify: `packages/core/src/findings.ts`
- Modify: `packages/core/src/findings.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `packages/core/src/findings.test.ts`:

```ts
describe('buildFindings — cost per unit', () => {
  it('weights a per-unit change by the units it applied to', () => {
    // $0.40 → $0.45 across 1,000,000 orders is $50,000 of period money.
    const found = buildFindings(
      input({
        total: 1_000_000,
        unitCost: { label: 'order', unit: 'orders', current: 0.45, previous: 0.4, volume: 1_000_000 },
      }),
    )

    expect(found[0]).toMatchObject({ code: 'unit-cost', label: 'order', weight: 50_000 })
    expect(found[0]?.code === 'unit-cost' && found[0].change).toBeCloseTo(0.125)
  })

  it('says nothing without a previous figure to compare against', () => {
    const found = buildFindings(
      input({
        total: 1_000_000,
        unitCost: { label: 'order', unit: 'orders', current: 0.45, volume: 1_000_000 },
      }),
    )

    expect(found).toEqual([])
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `bunx vitest run packages/core/src/findings.test.ts`
Expected: FAIL — the first new test gets `undefined`.

- [ ] **Step 3: Implement it**

In `packages/core/src/findings.ts`, add after `budgets`:

```ts
function unitCost(input: FindingsInput): readonly Finding[] {
  const metric = input.unitCost
  if (metric === undefined || metric.previous === undefined || metric.previous <= 0) return []

  // A per-unit figure is not comparable to the other weights until it is
  // multiplied by the units it applied to. Cost per order moves in fractions of
  // a cent; ranking that against a $40,000 swing needs both in the same money.
  return [
    {
      code: 'unit-cost',
      weight: Math.abs(metric.current - metric.previous) * metric.volume,
      basis: 'period',
      label: metric.label,
      unit: metric.unit,
      change: (metric.current - metric.previous) / metric.previous,
    },
  ]
}
```

Add `...unitCost(input),` to the end of the `found` array in `buildFindings`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `bunx vitest run packages/core/src/findings.test.ts`
Expected: PASS — 15 tests.

- [ ] **Step 5: Export from the package index**

In `packages/core/src/index.ts`, add these two lines next to the digest exports:

```ts
export { buildFindings } from './findings'
export type { Finding, FindingBasis, FindingCode, FindingsInput } from './findings'
```

- [ ] **Step 6: Run the full check**

Run: `bun run check`
Expected: PASS — 456 tests (441 + 15).

- [ ] **Step 7: Commit**

```bash
git add packages/core/src/findings.ts packages/core/src/findings.test.ts packages/core/src/index.ts
git commit -m "feat(core): cost-per-unit findings, weighted into comparable money"
```

---

## Task 6: The dictionary entries

Core produced facts. This turns them into sentences, in both languages. Every
sentence **names its own window** — a six-month "spend up 12%" is a different
claim from a weekly one, and a card that does not say which has already made the
mistake `§9` records as "전월 대비" over a six-month comparison.

**Files:**
- Modify: `lib/i18n/dictionaries/en.ts`
- Modify: `lib/i18n/dictionaries/ko.ts`

- [ ] **Step 1: Add the English entries**

In `lib/i18n/dictionaries/en.ts`, inside the `overview` object (after
`moversTotals`), add:

```ts
    findingsTitle: 'What stands out',
    findingsSub: 'Ranked by the money involved, whatever kind of thing it is.',
    findingsQuiet: 'Nothing in this period needs attention.',
    findingsQuietFoot:
      'Said plainly so that the period which does need attention reads differently.',
    findingSpendMoved: (change: string, absolute: string, window: string) =>
      `Spend is ${change} against ${window} — ${absolute}.`,
    findingDriver: (service: string, share: string, amount: string) =>
      `${service} accounts for ${share} of that movement, ${amount}.`,
    findingAnomaly: (count: number, impact: string) =>
      `${count} anomalies detected in this period, ${impact} of impact.`,
    findingCliff: (count: number, date: string, amount: string) =>
      `${count} commitments worth ${amount} a month expire on ${date}.`,
    // Untagged, specifically. Cost tagged with a value the org chart does not
    // know is a different gap needing a different fix, and this number does not
    // include it.
    findingUntagged: (ratio: string, amount: string) =>
      `${ratio} of this period's cost carries no tag — ${amount}.`,
    findingBudget: (name: string, amount: string, breached: boolean) =>
      breached
        ? `${name} is ${amount} over its monthly budget.`
        : `${name} is forecast ${amount} over its monthly budget.`,
    findingOptimization: (amount: string, quickWin: string) =>
      `${amount} a month of workload savings identified, ${quickWin} of it low effort and reversible.`,
    findingUnitCost: (label: string, change: string, window: string) =>
      `Cost per ${label} is ${change} against ${window}.`,
```

- [ ] **Step 2: Add the Korean entries**

In `lib/i18n/dictionaries/ko.ts`, inside the `overview` object at the same
position, add:

```ts
    findingsTitle: '눈에 띄는 것',
    findingsSub: '종류와 무관하게, 걸린 금액 순입니다.',
    findingsQuiet: '이 기간에 조치가 필요한 것은 없습니다.',
    findingsQuietFoot: '그렇지 않은 기간이 다르게 읽히도록, 이 경우엔 그렇다고 적습니다.',
    findingSpendMoved: (change: string, absolute: string, window: string) =>
      `지출이 ${window} 대비 ${change}입니다 — ${absolute}.`,
    findingDriver: (service: string, share: string, amount: string) =>
      `그 변동의 ${share}가 ${service}이며, ${amount}입니다.`,
    findingAnomaly: (count: number, impact: string) =>
      `이 기간에 이상치 ${count}건이 감지됐고, 영향은 ${impact}입니다.`,
    findingCliff: (count: number, date: string, amount: string) =>
      `월 ${amount} 규모의 약정 ${count}건이 ${date}에 만료됩니다.`,
    findingUntagged: (ratio: string, amount: string) =>
      `이 기간 비용의 ${ratio}에 태그가 없습니다 — ${amount}.`,
    findingBudget: (name: string, amount: string, breached: boolean) =>
      breached
        ? `${name}이(가) 월 예산을 ${amount} 초과했습니다.`
        : `${name}이(가) 월 예산을 ${amount} 초과할 것으로 예상됩니다.`,
    findingOptimization: (amount: string, quickWin: string) =>
      `월 ${amount}의 워크로드 절감이 식별됐고, 그중 ${quickWin}은 노력이 낮고 되돌릴 수 있습니다.`,
    findingUnitCost: (label: string, change: string, window: string) =>
      `${label}당 비용이 ${window} 대비 ${change}입니다.`,
```

- [ ] **Step 3: Verify the dictionaries agree**

Run: `bun run typecheck`
Expected: PASS. `ko` is typed as `en`, so a missing or misnamed key fails here.
If it fails, the message names the key — fix the Korean side to match.

- [ ] **Step 4: Commit**

```bash
git add lib/i18n/dictionaries/en.ts lib/i18n/dictionaries/ko.ts
git commit -m "feat(i18n): findings copy, with every sentence naming its own window"
```

---

## Task 7: The component

**Files:**
- Create: `components/ui/FindingList.tsx`

- [ ] **Step 1: Write the component**

Create `components/ui/FindingList.tsx`:

```tsx
import Link from 'next/link'
import type { Finding } from '@finops/core'
import type { Dictionary } from '@/lib/i18n/dictionaries/en'
import type { Formatters } from '@/lib/format'

/**
 * The screen that answers each kind of finding.
 *
 * Routes live here rather than on the `Finding` type: `packages/core` does not
 * know this application has pages, and a finding is a fact about money either
 * way. This is what makes the Overview a hub rather than a dead end.
 */
const HREF: Record<Finding['code'], string> = {
  'spend-moved': '/changes',
  driver: '/changes',
  anomaly: '/anomalies',
  cliff: '/commitments',
  untagged: '/allocation',
  budget: '/budgets',
  optimization: '/optimization',
  'unit-cost': '/unit-economics',
}

function sentence(finding: Finding, t: Dictionary, fmt: Formatters, window: string): string {
  switch (finding.code) {
    case 'spend-moved':
      return t.overview.findingSpendMoved(
        fmt.percent(Math.abs(finding.change)),
        fmt.currency(Math.abs(finding.absolute)),
        window,
      )
    case 'driver':
      return t.overview.findingDriver(
        finding.service,
        fmt.percent(Math.abs(finding.shareOfChange)),
        fmt.currency(Math.abs(finding.change)),
      )
    case 'anomaly':
      return t.overview.findingAnomaly(finding.count, fmt.currency(finding.impact))
    case 'cliff':
      return t.overview.findingCliff(
        finding.count,
        finding.endDate,
        fmt.currency(finding.monthlyAmount),
      )
    case 'untagged':
      return t.overview.findingUntagged(fmt.percent(finding.ratio), fmt.currency(finding.amount))
    case 'budget':
      return t.overview.findingBudget(
        finding.name,
        fmt.currency(finding.overBy),
        finding.breached,
      )
    case 'optimization':
      return t.overview.findingOptimization(
        fmt.currency(finding.amount),
        fmt.currency(finding.quickWinAmount),
      )
    case 'unit-cost':
      return t.overview.findingUnitCost(finding.label, fmt.percent(finding.change), window)
  }
}

export function FindingList({
  findings,
  t,
  fmt,
  window,
}: {
  findings: readonly Finding[]
  t: Dictionary
  fmt: Formatters
  window: string
}) {
  // An empty card reads as broken; a quiet one reads as a claim. They are
  // different statements and only one of them is true here.
  if (findings.length === 0) {
    return (
      <div>
        <p style={{ margin: 0, fontSize: 14 }}>{t.overview.findingsQuiet}</p>
        <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--ink-muted)' }}>
          {t.overview.findingsQuietFoot}
        </p>
      </div>
    )
  }

  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
      {findings.map((finding, index) => (
        <li key={`${finding.code}-${index}`} style={{ display: 'flex', gap: 12, fontSize: 14 }}>
          <span style={{ flex: 1, wordBreak: 'keep-all' }}>{sentence(finding, t, fmt, window)}</span>
          <Link href={HREF[finding.code]} style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
            {t.common.viewDetail}
          </Link>
        </li>
      ))}
    </ul>
  )
}
```

- [ ] **Step 2: Add the one shared string that does not exist yet**

Checked on 2026-08-20, so these are facts rather than guesses:

- `Dictionary` is exported from `lib/i18n/dictionaries/en.ts:635` as
  `export type Dictionary = typeof en`. `Formatters` is exported from
  `lib/format.ts`. Both import paths in the component above are correct as
  written.
- `t.common.viewDetail` **does not exist** and must be added. The `common`
  section is at `lib/i18n/dictionaries/en.ts:105`.

Add to the `common` section of `en.ts`:

```ts
    viewDetail: 'View',
```

And to `common` in `ko.ts`:

```ts
    viewDetail: '보기',
```

Note that `common.untagged` already exists in both dictionaries and reads
`'Untagged'` / `'태그 없음'`. Do not add a second key for that concept; the
finding sentence uses `findingUntagged`, which is separate copy in the
`overview` section.

`word-break: keep-all` on the sentence is deliberate: Korean breaks at any
syllable by default, and this project has fixed that bug twice already.

- [ ] **Step 3: Verify it compiles**

Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add components/ui/FindingList.tsx lib/i18n/dictionaries/en.ts lib/i18n/dictionaries/ko.ts
git commit -m "feat(ui): render findings as sentences, each linking to the screen that answers it"
```

---

## Task 8: Wire it into the Overview

**Files:**
- Modify: `app/page.tsx:45-65` (the `Promise.all`), and the JSX after the stat tiles

- [ ] **Step 1: Add the two free calls to the existing `Promise.all`**

Both must go **inside** the existing array, not in a second `await`. Adding a
waterfall to this page to render a summary card would undo `6ed8572`.

In `app/page.tsx`, extend the destructuring and the array:

```ts
  const [total, priorTotal, listTotal, billedTotal, trend, byService, priorByService, coverage, anomalies, commitmentReport, budgets, optimizationReport] =
    await Promise.all([
      // ... every existing entry unchanged ...
      store.commitments(range, grain),
      // Budgets is the AWS Budgets API, not Cost Explorer — no per-request
      // charge. A failure costs its own findings and nothing else, the same way
      // the missing prior total does above.
      store.listBudgets().catch(() => []),
      // Cost Optimization Hub is free. An unenrolled account returns a report
      // with `unavailable` set rather than throwing, which yields no finding.
      store.optimizations().catch(() => null),
    ])
```

- [ ] **Step 2: Build the findings input**

First hoist the expiry grouping. `app/page.tsx:121` currently reads:

```ts
  const nextCliff = groupByExpiry(commitmentReport.commitments, meta.endDate)[0]
```

Findings need the whole array, and calling `groupByExpiry` twice would do the
same work twice on the busiest page here. Replace that one line with:

```ts
  const expiryGroups = groupByExpiry(commitmentReport.commitments, meta.endDate)
  const nextCliff = expiryGroups[0]
```

Leave every use of `nextCliff` below it untouched.

Then add this after that declaration:

```ts
  const optimizationSummary =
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

  const findings = buildFindings({
    total,
    ...(priorTotal !== null ? { previousTotal: priorTotal } : {}),
    // Elapsed days, not bucket count. `DateRange` is half-open — inclusive
    // start, exclusive end — so this is exactly the length of the window. A
    // monthly-grain range has partial buckets at each end, and dividing by
    // their number is the error §9 records twice.
    days: daysUntil(range.end, range.start),
    current: currentCosts,
    previous: priorCosts,
    anomaliesInPeriod: anomaliesInRange,
    coverage: { totalCost: coverage.totalCost, fullyTaggedCost: coverage.fullyTaggedCost },
    expiry: expiryGroups,
    budgets,
    ...(optimizationSummary ? { optimization: optimizationSummary } : {}),
  })
```

Extend the import from `@finops/core` on line 12:

```ts
import {
  buildFindings,
  daysUntil,
  groupByExpiry,
  quickWins,
  summarizeOptimizations,
} from '@finops/core'
```

And add the component import beside the other `@/components/ui` imports:

```ts
import { FindingList } from '@/components/ui/FindingList'
```

**Note on `unitCost`:** it is deliberately not wired in this task. It needs
`readBusinessMetrics()` and a volume figure for the period, which is a second
piece of assembly. Task 9 adds it.

- [ ] **Step 3: Render the card**

In the JSX, between the `</div>` that closes the four stat tiles (`grid grid-4`)
and the `<div className="grid">` that opens the trend card, insert:

```tsx
      <div style={{ marginBottom: 16 }}>
        <Card title={t.overview.findingsTitle} subtitle={t.overview.findingsSub}>
          <FindingList
            findings={findings}
            t={t}
            fmt={fmt}
            window={
              grain === 'monthly'
                ? t.common.months(trend.rows.length)
                : t.common.days(trend.rows.length)
            }
          />
        </Card>
      </div>
```

The placement is the argument from the spec: findings are the interpretation,
and an interpretation printed after its evidence is a footnote.

- [ ] **Step 4: Run the full check**

Run: `bun run check`
Expected: PASS.

- [ ] **Step 5: Look at it in seed mode**

```bash
bun run dev
```

Open `http://localhost:3000/` and confirm: the card renders between the tiles
and the trend chart, sentences are complete (no `undefined`, no `$NaN`), and
each row's link goes somewhere real. Then open
`http://localhost:3000/?lang=ko` or set the `finops-locale=ko` cookie and read
the Korean. Check specifically that no label breaks mid-word.

- [ ] **Step 6: Commit**

```bash
git add app/page.tsx
git commit -m "feat(overview): a findings card, above the evidence it interprets"
```

---

## Task 9: Cost per unit on the page

Separated from Task 8 because it is the only source needing an extra assembly
step, and because it is the one that can be dropped without losing the feature
if the volume file is absent.

**Files:**
- Modify: `app/page.tsx`

- [ ] **Step 1: Read how the unit-economics page does it**

Read `app/unit-economics/page.tsx:36-90`. It calls `readBusinessMetrics()` and
`unitEconomics(...)`, and selects one metric. Copy that selection logic rather
than inventing a second one — note which metric it defaults to when the URL
names none.

- [ ] **Step 2: Add the file read to the `Promise.all`**

`readBusinessMetrics()` reads a local file and costs nothing. Add it to the same
array, with a `.catch(() => null)` so a missing or malformed file costs only this
finding:

```ts
      readBusinessMetrics().catch(() => null),
```

Import it from wherever `app/unit-economics/page.tsx` imports it from.

- [ ] **Step 3: Build the `unitCost` input**

Compute the current and previous cost per unit for the selected metric, and the
period volume, using `trend.rows` for the cost side — the Overview already has
it, so this needs no new query. Pass:

```ts
    ...(unitCostInput ? { unitCost: unitCostInput } : {}),
```

into the `buildFindings` call, where `unitCostInput` is
`{ label, unit, current, previous, volume }` or `undefined` when the metric does
not cover the period. **A period the metric only partly covers must be
excluded, not divided** — that rule is already implemented in
`packages/core/src/unit-economics.ts`; reuse its output rather than dividing
here.

- [ ] **Step 4: Run the full check**

Run: `bun run check`
Expected: PASS.

- [ ] **Step 5: Verify in the browser**

Run `bun run dev` and confirm the seeded demo, which ships a volume CSV, now
shows a cost-per-unit finding when it is material. Confirm the page still
renders when `data/` has no volume file (rename it temporarily).

- [ ] **Step 6: Commit**

```bash
git add app/page.tsx
git commit -m "feat(overview): cost per unit as a finding, from data already on the page"
```

---

## Task 10: Verify against the live account

Mocks did not catch the quick-wins caption; rendering the page against a real
estate did. Do the same here.

**Files:** none — this task produces findings, not code.

- [ ] **Step 1: Confirm which account you are about to bill**

Run: `aws sts get-caller-identity`
Expected: account `571279452153`. If it is a different account, stop and ask.

- [ ] **Step 2: Render the Overview against it**

```bash
FINOPS_AWS_ENABLED=true bun run dev
```

Open `http://localhost:3000/`. Cost Explorer charges per request; the page
issues the same queries it always did plus two free ones, so this costs what
opening the Overview normally costs (~$0.01–0.05).

- [ ] **Step 3: Check each finding against its own screen**

For every rendered finding, click through and confirm the number matches the
screen it links to. The optimization finding should read about **$203 a month
identified, $160 of it low effort** — those are the figures measured on
2026-08-20 and recorded in STATE.md §2.

- [ ] **Step 4: Check the quiet path**

Pick a short, flat range from the quick-picks. Confirm the card says nothing
needs attention rather than rendering an empty list, and that this does not
contradict what `/api/digest?period=...` reports for an overlapping window.

- [ ] **Step 5: Record what you found**

Anything that was wrong and only running it revealed goes in **STATE.md §9**,
with why it was invisible. Anything that is a real gap goes in **§3**. Add the
feature to **§2** and update the test count in **§1**.

- [ ] **Step 6: Commit**

```bash
git add STATE.md
git commit -m "docs: findings verified against the live account"
```

---

## Self-review notes

Checked against the spec on 2026-08-20:

- Every spec section maps to a task. The eight sources are Tasks 2–5 and 9; the
  type is Task 2; materiality and the basis rule are Tasks 2–4; quiet is Task 7;
  links are Task 7; placement is Task 8; the free-sources property is Task 8.
- **Deliberate deviation, not yet in the spec:** `DRIVERS_PER_DIRECTION = 1`
  caps drivers at one per direction. The spec says materiality is the only
  filter, which would let eight services crowd the card on a wide estate.
  Budgets are deliberately *not* capped, because each names a distinct threshold
  and an owner. If this survives review, add it to the spec.
- The spec's weight table had `budget` as `period` basis. It is `monthly` —
  `Budget.monthlyLimit` and `actual` are a month's figures. Fixed in the spec
  before this plan was written.
- Task 9 leaves the unit-cost assembly partly described rather than fully coded,
  because it depends on selection logic in `app/unit-economics/page.tsx` that
  should be read and reused rather than reimplemented from a guess. This is the
  one place in the plan where the implementer must read before writing.
