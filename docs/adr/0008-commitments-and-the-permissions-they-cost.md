# ADR-0008: Commitments, and the three permissions they cost

- **Status:** Accepted
- **Date:** 2026-08-18

## Context

Commitments are where FinOps money actually moves. A Savings Plan lapsing
unnoticed costs more in one month than a quarter of tag hygiene saves, and it
happens silently: nothing in AWS tells you a commitment ended, only that the bill
went up afterwards.

The account this project was built against has commitments expiring together on
2026-09-08. The dashboard held the Cost Explorer permissions to describe them and
had no screen that did.

## Decision

### The vocabulary is FOCUS 1.4

FOCUS 1.4 (ratified June 2026) expanded the Contract Commitment dataset from 13
columns to 30, specifically to describe payment model, lifecycle status, discount
rate, and fulfillment interval. That is exactly this domain.

Adopting it now costs nothing. AWS exports FOCUS 1.2, but this dashboard does not
read the FOCUS export at all — it reads Cost Explorer and the service APIs and
maps them by hand. The provider does not constrain the internal model; that is
the whole point of [ADR-0001](0001-focus-as-the-canonical-model.md). Building on
1.2 vocabulary would have meant renaming every field later for no benefit now.

Only the subset that answers two questions is modelled: *what am I about to
lose*, and *what am I wasting*.

### Coverage and utilization are never combined

They are constantly confused and mean opposite things:

| | Question | Denominator | Low means |
| --- | --- | --- | --- |
| **Coverage** | Did I buy enough? | eligible spend | buy more |
| **Utilization** | Did I use what I bought? | the commitment | buy less |

Both can be bad simultaneously. A single "commitment efficiency" score would
average two numbers whose remedies point in opposite directions and produce a
figure that recommends nothing. The two loss figures — unused commitment and
uncovered on-demand — are reported side by side and **never netted**.

The screen states a *posture* instead: over-committed, under-committed, or
balanced. That is a direction, which is what the number is for.

### The expiry impact is the discount, not the commitment

Letting a $1,106/month plan lapse does not add $1,106 to the bill. The workload
reverts to on-demand pricing, so the increase is the discount that stops
applying. Reporting the commitment amount overstates the impact by roughly the
inverse of the discount rate, and an overstated number is one a finance partner
correctly stops trusting.

It is also **apportioned, and labelled as such**. Cost Explorer reports savings
for the portfolio, not per commitment, so attributing them by commitment size
assumes a uniform discount rate across the book. That is close enough to plan a
renewal and not close enough to put in a board pack without saying so, which is
what `ExpiryImpact.estimated` and the note under the figure are for.

### Three new permissions, and why they are unavoidable

```text
savingsplans:DescribeSavingsPlans
rds:DescribeReservedDBInstances
ec2:DescribeReservedInstances
```

Cost Explorer knows what a commitment *saved*. It does not know when one *stops*.
There is no Cost Explorer call that returns an expiry date, so the single most
actionable fact about a commitment is unreachable without widening the policy.

All three are `Describe*`, so [ADR-0004](0004-read-only-credentials-via-oidc.md)
holds and `bun run check:iam` still passes. They are also free — unlike Cost
Explorer, they carry no per-request charge, so they are not counted against the
API budget.

**Degradation is explicit.** An operator who has not granted them still gets
coverage, utilization, and loss structure, with a notice naming the missing
actions. Half a commitment picture beats an error page, as long as it says which
half is missing.

## Alternatives considered

**Infer expiry from Cost Explorer.** A commitment's savings dropping to zero
implies it ended — a month too late, which is exactly when the information stops
being useful. Rejected.

**Use the Cost Explorer purchase-recommendation APIs.** `GetSavingsPlansPurchase
Recommendation` would produce the "buy this" table the reference report has. Not
built: it needs further permissions, and this project surfaces facts rather than
relaying a vendor's advice about what to buy from that vendor. Revisit if asked.

**Skip the seed and ship AWS-only.** Rejected — it would have made the screen
undemonstrable and untestable without a live account, which contradicts the
permanent commitment to seed mode.

## Consequences

- The published policy grows by three actions. Recorded here rather than in a
  commit message, because it is the kind of change that should require a reason.
- The seed dataset gains a `commitment` table and a deliberate expiry cliff, so
  the demo exercises the feature rather than showing an empty state.
- **Reservation utilization arrives in hours and its cost in money.** The fee is
  apportioned by the unused-hour fraction to state both in dollars. Adding an
  hour count to a dollar figure would have produced a ratio with no meaning.
- **Regional blind spot:** reservations are listed for one region — the
  connection's, or `AWS_REGION`. An estate with reservations in several regions
  will under-report. Savings Plans are global and unaffected.
- Two arithmetic errors shipped during this milestone and both looked right:
  the expiry impact used portfolio-wide savings (off by 16×), and the monthly
  rate divided by *period count* rather than elapsed days, so the same portfolio
  reported $643/month on one screen and $9,637 on another. Both are now covered
  by tests that were verified to fail against the old behaviour.
