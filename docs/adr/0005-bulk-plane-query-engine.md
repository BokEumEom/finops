# ADR-0005: The bulk-plane query engine, and why Athena costs more than it looks

- **Status:** Proposed — decision deferred until M3 is actually needed
- **Date:** 2026-08-18
- **Supersedes the DuckDB assumption in the first draft of PLAN.md**

## Context

Milestone 3 exists to answer the questions Cost Explorer cannot: resource-level
detail beyond 14 days, and pivots deeper than two dimensions. AWS Data Exports
writes [FOCUS 1.2 as Parquet into an S3 bucket you own](https://aws.amazon.com/about-aws/whats-new/2025/11/aws-data-exports-focus-1-2-available/),
so the data already exists in the right shape. The only question is what queries it.

**A correction to how this was originally framed.** The first draft described
DuckDB as the storage layer. That is not what DuckDB is. It is a query engine
that reads files in place — `read_parquet('s3://…')` scans the export directly,
with no load step and nothing "stored". The relevant contrast with SQLite is not
storage versus no-storage; it is row-oriented (OLTP) versus columnar (OLAP),
which is worth one to two orders of magnitude on the aggregations this dashboard
is made of.

## The finding

Athena looked like the obvious answer: AWS-native, nothing to bundle into a
Vercel function, queries the same Parquet, [$5 per TB scanned](https://aws.amazon.com/athena/pricing/)
which on partitioned Parquet means cents, and — most valuable of all — the
billing data never leaves the customer's AWS account, which is the mitigation for
a risk this project's deployment model otherwise carries.

**Athena writes its query results to S3.** It requires `s3:PutObject` on the
configured output location. There is no read-only mode.

That collides directly with [ADR-0004](0004-read-only-credentials-via-oidc.md).
The published IAM policy contains only `Get*`, `List*`, `Describe*` and `View*`
actions, `scripts/assert-readonly-policy.ts` fails the build if that stops being
true, and the promise that this tool cannot modify anything is a headline reason
to trust it. Adopting Athena means either weakening that promise or carving a
scoped exception into it.

## Options

| | DuckDB in the request path | Athena | DuckDB as ingest-only |
| --- | --- | --- | --- |
| Read-only guarantee | Intact — `s3:GetObject` only | **Broken** — needs `s3:PutObject` | Intact |
| Billing data leaves the AWS account | Yes, Parquet streams to Vercel | **No** | Rollups only |
| Vercel function weight | ~50–100 MB native binary, cold starts | Nothing to bundle | Only the cron function |
| Arbitrary resource drill-down | Yes | Yes | **No** — only pre-aggregated shapes |
| Marginal cost | S3 transfer | ~cents/query | S3 transfer, once per sync |

## Recommendation (not yet decided)

**DuckDB as an ingest-only tool.** A cron function reads the FOCUS Parquet,
aggregates, and writes rollups to the operational store; the dashboard queries
only rollups. The read-only guarantee survives, the heavy binary is confined to a
function nobody waits on, and dashboard latency improves because no request path
touches S3.

The cost is real and should be stated: pre-aggregation fixes the shapes you can
ask for, so genuinely ad-hoc resource-level drill-down is out until someone wants
it enough to reopen this.

**If keeping billing data inside the customer's account turns out to matter more
than the read-only promise** — plausible for a regulated adopter — Athena becomes
right, and the honest form of that is a separately-documented, narrowly-scoped
write: `s3:PutObject` on one dedicated results prefix in a bucket containing no
billing data, granted by a second policy that is never merged into the read-only
one. Advertising "read-only" while shipping a write action would be worse than
either choice.

## Consequences

- M3 stays unbuilt until a concrete question demands it. The `CostStore`
  interface keeps every option open at no ongoing cost.
- Nothing in the current codebase depends on this: DuckDB is not a dependency,
  and Cost Explorer plus a cache covers everything the shipped screens ask.
- Whichever engine wins, it lives behind `CostStore` and is invisible to the UI —
  the same property that makes providers swappable.
