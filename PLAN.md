# FinOps Dashboard — Implementation Plan

> An open-source, provider-agnostic FinOps dashboard. Screens first, AWS next,
> built so that Azure and GCP are adapters rather than rewrites.

| | |
| --- | --- |
| **Status** | M0–M2 complete (AWS live plane shipped) · M3 deferred, see below |
| **Owner** | @bokeum |
| **License (proposed)** | Apache-2.0 |
| **Last updated** | 2026-08-18 |
| **Canonical data model** | [FOCUS 1.2](https://focus.finops.org/focus-specification/) (ingest), 1.3/1.4 semantics tracked |
| **Deploy targets** | Docker · AWS (ECS/EKS/EC2) · Vercel — all first-class, see [ADR-0007](docs/adr/0007-portable-deployment.md) |
| **Stack** | Next.js App Router · TypeScript · SQLite → libSQL |

---

## 1. Problem

Cloud cost tooling splits into three unsatisfying buckets:

1. **Cloud-native consoles** (AWS Cost Explorer, Azure Cost Management) — free and
   accurate, but siloed per provider, weak at allocation, and impossible to embed
   into an engineering team's own workflow.
2. **Commercial FinOps platforms** (CloudZero, Finout, Apptio Cloudability) — powerful,
   but priced for the enterprise and opaque about how numbers are derived.
3. **Point OSS tools** (Kubecost, Infracost) — excellent within a narrow slice
   (Kubernetes, IaC preview) but not a general FinOps practice surface.

There is no widely-adopted, provider-neutral FinOps tool that a platform team can
deploy in minutes, read the source of, and extend.

## 2. What practitioners actually need

Woowa Brothers published a [three-year account of running FinOps in
production](https://techblog.woowahan.com/22855/). Four findings from it are load-bearing
for this design, and each one contradicts how a naive cost dashboard gets built:

| Finding | What it changes here |
| --- | --- |
| **Net Amortized cost — not Unblended — is the correct allocation basis.** Unblended misattributes every RI/SP-covered instance; Net Amortized spreads commitment discounts onto the services that benefited and includes EDP discounts. | FOCUS `EffectiveCost` is our **default metric**, with `BilledCost` available as an explicit toggle. Getting this wrong makes every allocation number wrong. |
| **Unit economics beat absolute cost targets.** Cost per order, cost per request, and cloud spend ÷ revenue motivate engineers; "cut 10%" does not. | **Built** (M5). Volume arrives as a CSV, cost per unit is charted against spend, and a period the metric does not fully cover is marked rather than divided. Elasticity — the hourly correlation — is not built. |
| **Org hierarchy belongs in a CMDB, not in resource tags.** They tag Service/Role/Zone and join to organizational data separately, because tags drift and orgs reorganize. | **Built** (M7). A tag value resolves to a stable entity, and the entity to a department, both as of the charge date. Account and resource-id rules are not built. |
| **CUR lags ~3 days; they built ~10-minute anomaly detection by polling APIs directly.** | Independent confirmation of the two-plane design: a live API plane is not a convenience, it is the only way anomaly detection is useful. |

Also adopted: their bar of **90%+ tagging compliance enforced by automated validation**
is the Coverage screen's target, and their framing — *make cost visible to engineers
the way an electricity meter changes household behaviour* — is the product's north star.

**Scorecard, so this section is not mistaken for a description of the software.**
All four findings now have an implementation: effective cost as the default
metric; the live plane, which exists because the export lags three days; unit
economics, minus elasticity; and the mapping layer, for tags. Their
commitment-benefit redistribution across teams — "Woowa Custom cost" — remains
unbuilt and is a different mechanism from the shared-cost strategies that ship. Their commitment-benefit redistribution
across teams — "Woowa Custom cost" — is also unbuilt and is a different mechanism
from the shared-cost strategies that ship today.

## 3. Goals

| # | Goal | How we'll know it's met |
| --- | --- | --- |
| G1 | Working, explorable screens before any cloud credential exists | `docker run` or a deployed URL renders the full dashboard from seeded data; no AWS account needed to develop or demo |
| G2 | Make provider extension a bounded, mechanical task | A new provider is one package implementing one interface + passing a shared conformance suite; zero changes in the UI layer |
| G3 | Be a *FinOps* tool, not a chart library | Allocation on `EffectiveCost`, showback, tag coverage, budgets, anomalies — mapped to FinOps Framework capabilities |
| G4 | Expose the same capabilities to AI agents as to humans | MCP server over Streamable HTTP serving FOCUS-shaped tools |
| G5 | Never hold long-lived cloud credentials | OIDC federation on Vercel, task/pod/instance roles when self-hosted; short-lived STS everywhere, no access keys |
| G6 | Be a genuine open-source project, not a personal repo | Apache-2.0, CONTRIBUTING, ADRs, CI on PRs, public roadmap |

## 4. Non-Goals

- **Not a cost-reduction automation engine.** We surface recommendations; we never
  mutate cloud resources. This is what keeps every credential we request read-only.
- **Not a SaaS.** No hosted multi-tenant offering in this repo.
- **Not a billing/invoicing system.**
- **Not Kubernetes cost allocation (yet).** OpenCost/Kubecost solve this; a future
  adapter may consume their output rather than reimplement it.
- **No custom ML forecasting.** Use provider-native forecasts first.
- **Not a hosted service we operate.** You run it: `docker run`, an ECS task, or
  your own Vercel project. Docker and AWS are supported and tested alongside
  Vercel — this was previously a non-goal and is no longer one.
- **No published container image (yet).** The `Dockerfile` is in the repo and CI
  builds it; there is no registry, tag scheme, or SBOM.

## 5. Design Principles

1. **FOCUS is the only internal cost schema.** Adapters translate *into* FOCUS.
   Nothing downstream knows what a "Linked Account" or a "Subscription" is — it sees
   `SubAccountId`.
2. **Screens first, plumbing second.** Every view is built and reviewable against
   seed data before a single AWS API is called. Fastest path to knowing whether the
   product is right.
3. **Adapters are dumb, the core is smart.** Allocation, deltas, and coverage logic
   live in provider-blind packages, written and tested once.
4. **Read-only by construction.** The published IAM policy contains no write actions,
   and CI fails if one appears.
5. **Every API call costs money — treat it that way.** Cost Explorer bills $0.01 per
   request. Caching and a per-connection request budget are features, not afterthoughts.
6. **One SQL dialect, everywhere.** SQLite locally and in seed builds, libSQL in
   production. Same queries, different connection string.
7. **Small files, clear seams.** 200–400 lines typical, 800 ceiling. Immutable transforms.

## 6. Architecture

### 6.1 Repository layout

```text
finops-dashboard/
├─ app/                     Next.js App Router
│  ├─ (dashboard)/          Overview, Explorer, Allocation, Coverage, Budgets, Anomalies
│  ├─ connections/          Provider connection management + onboarding
│  └─ api/
│     ├─ mcp/route.ts       MCP endpoint (mcp-handler v2, Streamable HTTP)
│     └─ cron/sync/route.ts Chunked ingestion, CRON_SECRET-guarded
├─ packages/
│  ├─ focus/                FOCUS 1.2 schema, types, validators, unit normalization
│  ├─ core/                 Query planner, allocation engine, mapping layer, registry
│  ├─ store/                CostStore interface + SQLite and libSQL drivers
│  ├─ provider-aws/         AWS adapter (live plane + bulk plane)          [M2–M3]
│  ├─ provider-azure/       Azure adapter                                   [M6]
│  ├─ provider-conformance/ Shared test suite every adapter must pass
│  └─ seed/                 Synthetic FOCUS dataset generator + .db builder
└─ docs/
   ├─ adr/                  Architecture Decision Records
   └─ research/             Background material
```

**Dependency rule (enforced by `eslint-plugin-boundaries` in CI):**
`app/*` → `packages/core` → `packages/focus`. Provider packages are reachable
**only** through the registry in `core`; `app/*` may not import any `provider-*`
package directly. This is what makes G2 verifiable rather than aspirational.

### 6.2 Data flow

```text
                    ┌──────────────── LIVE PLANE ────────────────┐
  AWS Cost Explorer │ GetCostAndUsage (NetAmortizedCost) /        │
  Budgets, Anomaly  │ GetCostForecast / GetAnomalies              │──┐
                    │ ~minutes fresh · $0.01/req · summary grain  │  │
                    └────────────────────────────────────────────┘  │
                                                                    ├─► FOCUS rows
                    ┌──────────────── BULK PLANE ────────────────┐  │
  BCM Data Exports  │ FOCUS 1.2 Parquet in S3 → cron ingest       │  │
  → S3              │ ~3 day lag · free · resource grain          │──┘
                    └────────────────────────────────────────────┘
                                                    │
                              ┌─────────────────────▼──────────────────────┐
                              │ packages/store — CostStore                 │
                              │  SQLite (dev/seed) │ libSQL (prod)         │
                              │  rollups: day × account × service × region │
                              │           × mapped-entity                  │
                              └─────────────────────┬──────────────────────┘
                                                    │
                              ┌─────────────────────▼──────────────────────┐
                              │ packages/core                              │
                              │  QueryPlanner · AllocationEngine ·         │
                              │  MappingLayer · DeltaEngine                │
                              └───────┬────────────────────────┬───────────┘
                                      │                        │
                            app/(dashboard) [RSC]        app/api/mcp
                                      │                        │
                                  Browser                AI agents / Claude
```

The **query planner** decides per query whether the live plane can answer it (coarse
grain, recent window, cheap) or whether it must read stored rollups, and reports which
plane answered so the UI can label data freshness. Until M2 there is exactly one
plane: the seeded store.

### 6.3 Storage strategy — SQLite now, libSQL when writes matter

A deliberate two-step, because SQLite behaves differently on Vercel than it does locally:

| Phase | Driver | Where the data lives | Writes? |
| --- | --- | --- | --- |
| **M1 — screens** | `better-sqlite3` | Read-only `.db` **bundled into the deployment**, generated at build time by `packages/seed` | No — and none needed |
| **M3 — real data** | `@libsql/client` | Turso (Vercel Marketplace), over HTTP | Yes |

**Why this works.** Vercel functions have no persistent filesystem; each invocation
gets its own ephemeral `/tmp`, so a SQLite file written at runtime is lost. A
read-only `.db` shipped *inside the build artifact* is a fully supported pattern and
is exactly what a seeded, screens-first phase needs. libSQL is a SQLite fork speaking
the same dialect over HTTP, so the migration is a driver swap behind the `CostStore`
interface — not a query rewrite. HTTP also sidesteps the 20–100 ms TCP connection cost
Postgres pays on every cold serverless invocation.

`CostStore` is defined in M1 with both drivers in mind, so M3 does not become a refactor.

### 6.4 Provider adapter interface

The whole extensibility story reduces to this contract:

```ts
// packages/core/src/provider/types.ts
export interface CostProvider {
  readonly id: ProviderId                 // 'aws' | 'azure' | 'gcp' | ...
  readonly displayName: string

  /** What this provider can actually answer. The planner reads this. */
  capabilities(): ProviderCapabilities

  /** Cheap credential + permission probe. Never mutates. */
  checkConnection(conn: Connection): Promise<ConnectionHealth>

  /** THE method. Returns FOCUS-conformant rows — never provider-shaped data. */
  queryCosts(conn: Connection, query: FocusQuery): Promise<FocusResultSet>

  listDimensionValues(conn: Connection, dim: FocusColumn): Promise<DimensionValue[]>

  // Optional — declared via capabilities(), planner degrades gracefully
  listAnomalies?(conn: Connection, range: DateRange): Promise<Anomaly[]>
  listBudgets?(conn: Connection): Promise<Budget[]>
  getForecast?(conn: Connection, query: FocusQuery): Promise<ForecastPoint[]>
}

export interface ProviderCapabilities {
  readonly grains: readonly Grain[]              // 'hourly' | 'daily' | 'monthly'
  readonly resourceLevel: boolean
  readonly maxHistoryMonths: number
  readonly supportedColumns: ReadonlySet<FocusColumn>
  readonly supportedMetrics: ReadonlySet<CostMetric>  // EffectiveCost, BilledCost, …
  readonly costPerQueryUsd: number               // 0.01 for Cost Explorer, 0 for store
}
```

An adapter is "done" when it passes `@finops/provider-conformance` — a shared suite
asserting FOCUS column presence, currency/unit normalization, timezone handling at
period boundaries, empty-result shape, and error taxonomy.

### 6.5 Cost metrics — getting attribution right

| FOCUS column | AWS Cost Explorer metric | Use |
| --- | --- | --- |
| `EffectiveCost` | `NetAmortizedCost` | **Default.** Commitment discounts amortized onto the benefiting service; includes EDP. The only defensible basis for showback. |
| `BilledCost` | `NetUnblendedCost` | Invoice reconciliation. What finance actually paid this month. |
| `ListCost` | `UnblendedCost` (pre-discount) | Measuring discount effectiveness / Effective Savings Rate. |

The UI states which metric is active on every view. Blended cost is not offered — it
is an artifact of consolidated billing and misleads in every allocation context.

### 6.6 Allocation

**Built today:**

- **Unallocated cost is always visible.** Never silently distributed. The gap between
  allocated and billed totals *is* the tag-coverage metric.
- **Shared-cost strategies:** proportional, even, or leave-unallocated. A property
  test asserts allocated total equals source total to the cent under every strategy.
- Grouping is by raw tag value (`team`, `service`, `env`).

**Built for tags (M7).** A charge resolves through both indirections below, each
effective-dated. Account and resource-id rules are still unbuilt, as is
commitment-benefit redistribution — see M7 in §7 for exactly which:

```text
FOCUS row ──(tag rules, account rules, resource-id patterns)──▶ Entity
Entity ──(versioned org mapping, effective-dated)──▶ Team ──▶ Department
```

The motivation comes from practitioners: grouping on a raw tag value breaks the
moment a team renames itself, and organizations reorganize far more often than
they retag. Woowa Brothers keep organizational structure in a CMDB joined to
Service/Role/Zone tags precisely so that a reorg does not rewrite history.

The seeded estate demonstrates it: `payments` retags to `billing` in May, and
without a mapping the Allocation screen shows two rows of $196,938 and $73,065
that never rejoin. With one, a single $270,002 row.

**Without a mapping file the old behaviour is unchanged** — grouping is on the
raw tag value, and the screen says so rather than implying an org chart it does
not have. Shared-cost *strategies* (splitting untagged cost) remain a different
thing from commitment-benefit *redistribution* across teams; the latter is still
unbuilt.

### 6.7 Credentials — host-aware, never stored

The first hop depends on where this runs; the second is identical everywhere.

```text
Vercel function
  └─ x-vercel-oidc-token (Vercel-signed, cached ≤45 min)
       └─ sts:AssumeRoleWithWebIdentity ──▶ Hub role
            └─ sts:AssumeRole + ExternalId ──▶ Member account read-only roles

ECS / EKS / EC2 / App Runner
  └─ task, pod, or instance role  (already an AWS identity)
       └─ sts:AssumeRole + ExternalId ──▶ Member account read-only roles

Docker / local
  └─ AWS_PROFILE via the SDK default chain
       └─ sts:AssumeRole + ExternalId ──▶ Member account read-only roles
```

`FINOPS_AWS_HUB_ROLE_ARN` inserts the hub hop. It is **required on Vercel** and
should be **unset when self-hosted on AWS**, where the task role already is an AWS
identity. `detectHost()` picks the mechanism at run time, so one artifact runs on
all three.

- **Trust policy must condition on both `:sub` and `:aud`.** A policy that trusts the
  issuer without a `sub` condition lets *any* project on that issuer assume the role —
  and it fails silently. The same applies to the EKS branch, where the issuer alone
  would admit every service account in the cluster. CI validates both templates.
- **Role chaining caps sessions at 1 hour**, which bounds how much a single sync run
  can do. Chunked, resumable ingestion (§6.8) is a requirement, not an optimization.
- No `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` environment variables. Ever.

Least-privilege actions, published as a CloudFormation StackSet + Terraform module:

```text
ce:GetCostAndUsage                     ce:GetCostAndUsageWithResources
ce:GetCostForecast                     ce:GetDimensionValues
ce:GetTags                             ce:GetCostCategories
ce:GetAnomalies                        ce:GetAnomalyMonitors
ce:GetSavingsPlansUtilization          ce:GetReservationUtilization
budgets:ViewBudget
organizations:ListAccounts             organizations:DescribeOrganization
bcm-data-exports:GetExport             bcm-data-exports:ListExports
s3:GetObject, s3:ListBucket            (scoped to the export bucket ARN only)
cost-optimization-hub:ListRecommendations                            [M4]
compute-optimizer:Get*                                               [M4]
```

`scripts/assert-readonly-policy.ts` fails CI if any action falls outside
`Get* | List* | Describe* | View*`.

### 6.8 Ingestion within Vercel's execution limits

| Constraint | Consequence |
| --- | --- |
| 300 s default duration (all plans); 800 s GA with Fluid on Pro; 1800 s beta | Sync is chunked per S3 partition, checkpointed, and resumable across invocations |
| Cron **does not retry** failed runs | Failures recorded as durable state; the next tick resumes from checkpoint |
| Cron **does not serialize** overlapping runs | A store-level advisory lock is taken at handler entry; a second run exits immediately |
| `waitUntil()` work is lost on rolling deploys | Never used for ingestion — only for fire-and-forget telemetry |
| Role chaining ≤ 1 h session | Credentials re-resolved per chunk, not per run |

If chunked cron proves insufficient at large-estate scale, Vercel Workflow (durable
execution, no duration ceiling) is the documented escalation — deferred until measured.

### 6.9 MCP surface

`app/api/mcp/route.ts` uses `mcp-handler` v2 over the same `packages/core`, so **every
tool is provider-agnostic on day one** — when the Azure adapter lands, the same tools
answer Azure questions.

| Tool | Purpose |
| --- | --- |
| `finops_query_costs` | FOCUS query: metric, grain, group-by, filters, date range |
| `finops_list_dimensions` | Enumerate values for a FOCUS column |
| `finops_get_allocation` | Showback by entity/team, incl. shared-cost split |
| `finops_tag_coverage` | % of cost carrying required tags, and the worst offenders |
| `finops_explain_change` | Attribute a period-over-period delta to services/accounts/SKUs |
| `finops_list_anomalies` | Detected cost anomalies in a window |
| `finops_list_budgets` | Budgets with actual vs. planned and forecast breach risk |
| `finops_list_connections` | Configured providers and their health |

**Resources:** `focus://schema/1.2`, `finops://connections`.
**Prompts:** `cost-spike-investigation`, `monthly-finops-review`.

Notes: `mcp-handler` v2 requires MCP SDK v2, zod ^4, Node 20+, and is stateless — no
Redis or session store, which suits serverless. The legacy HTTP+SSE transport is gone.
`awslabs.billing-cost-management-mcp-server` is a possible optional upstream for
AWS-only surfaces (Cost Optimization Hub, Compute Optimizer) rather than reimplementing
them — evaluated in M4. It is a Python process, so it cannot run inside a Vercel
function, though a self-hosted deployment could run it as a sidecar.

## 7. Milestones

Estimates assume one to two part-time contributors.

### M0 — Foundation ✅ complete

| # | Task | Acceptance criteria |
| --- | --- | --- |
| M0.1 | `git init`, Apache-2.0 LICENSE, CODE_OF_CONDUCT, CONTRIBUTING | Repo passes an OSS-readiness checklist; DCO vs. CLA recorded in an ADR |
| M0.2 | Migrate Vite scaffold → Next.js App Router; workspace layout | `next build` green; `packages/*` resolve via workspace |
| M0.3 | Tooling: Vitest, ESLint boundaries rule, Prettier, tsconfig refs | `bun run check` runs typecheck + lint + test; fails on a boundary violation |
| M0.4 | CI: GitHub Actions on PR (check, build, coverage gate 80%) + Dependabot + CodeQL | Green required check on a trial PR |
| M0.5 | Delete stray `logs/ecs-mcp-server.log`; verify `.gitignore` | No log or credential file is committable |
| M0.6 | ADR-0001 FOCUS canonical · 0002 two-plane · 0003 EffectiveCost default · 0004 SQLite→libSQL | Four ADRs merged in `docs/adr/` |
| M0.7 | Replace template README | States what it is, quickstart, screenshot placeholder |

### M1 — Screens on seed data ✅ complete — *first reviewable deliverable*

No AWS account, no credentials, no network calls. The point is to look at it and
decide whether the product is right.

**Shipped:** all seven views render from a deterministic 111,162-row synthetic FOCUS
dataset; the MCP endpoint serves eight provider-agnostic tools over Streamable HTTP;
14 tests pass, including the allocation conservation property and — after the lint
rule was found to be silently passing everything — a guard asserting the architectural
boundary actually rejects a provider import from the UI layer.

**Deviations from the plan as written, and why:**

- `packages/provider-conformance` was deferred past M2 and **built at M6, before the
  second adapter rather than after it.** The original reasoning — that a suite written
  with no adapter to run it against is shaped by imagination — was right, and the
  correction is that it should be written with *one* adapter to run it against and
  none of the second. Written after Azure, it would have codified whatever Azure
  happened to do. AWS passing all fourteen unchanged is the only evidence available
  that the contract describes an adapter rather than describing AWS.
- `packages/ui` was not split out. The chart primitives live in `components/chart`;
  extracting a package before a second consumer exists would be structure without a
  reason.
- ESLint runs without `eslint-config-next`, which pulls in an `eslint-plugin-react`
  build that crashes on ESLint 10. Next's own build still runs the React and hooks
  checks. TypeScript is pinned to 6.x because `typescript-eslint` does not yet support
  the TS 7 Go compiler, and the boundary rule matters more than the faster typechecker.
- Coverage gating in CI is not yet wired (M0.4 ships the workflow in M2 alongside the
  first provider); tests exist and pass locally via `bun run check`.

| # | Task | Acceptance criteria |
| --- | --- | --- |
| M1.1 | `packages/focus`: FOCUS 1.2 columns, Zod schemas, currency/unit normalizers | Round-trips the FinOps Foundation sample dataset; rejects malformed rows |
| M1.2 | `packages/seed`: synthetic FOCUS generator — 3 accounts, ~20 services, 13 months, realistic seasonality, deliberate anomalies, ~85% tag coverage | Deterministic from a fixed seed; regenerates identically in CI |
| M1.3 | `packages/store`: `CostStore` interface + `better-sqlite3` driver + build-time `.db` generation | `.db` built during `next build` and bundled; queries run read-only in a Vercel function |
| M1.4 | `packages/core`: MappingLayer, AllocationEngine, DeltaEngine — all provider-blind | Allocated total equals source total to the cent (property test); unallocated always reported |
| M1.5 | **Overview** — spend trend, MoM delta, forecast, top movers, active metric label | Renders from seed; loading/empty/error states specified |
| M1.6 | **Explorer** — group-by + filter + grain, `EffectiveCost`/`BilledCost` toggle | Any group-by × filter combination resolves against the store |
| M1.7 | **Allocation** — showback by entity/team, shared-cost split, unallocated bucket | Switching split strategy visibly changes attribution and still reconciles |
| M1.8 | **Coverage** — tag compliance vs. a 90% target, worst offenders | Ranks uncovered cost by magnitude, not by resource count |
| M1.9 | **Budgets & Anomalies** — seeded budgets and injected anomalies | Anomalies link through to the Explorer view that explains them |
| M1.10 | **Connections** — empty state that explains what M2 will add | Honest empty state; no fake "Connect AWS" button that does nothing |
| M1.11 | Chart/table primitives: accessible palette, light/dark, one visual system | WCAG AA in both themes |
| M1.12 | `app/api/mcp`: all 8 tools answering from the seeded store | MCP Inspector lists every tool; golden-output tests pass |
| M1.13 | Deploy config: `vercel.json`, env var documentation, build-time seed step | Deploys from a GitHub push with zero manual configuration |

**M1 exit criteria:** a reachable deployed URL, every view reachable and populated,
≥80% coverage on `packages/*`, and @bokeum has reviewed the screens.

### M2 — AWS live plane ✅ complete

- `provider-aws`: Cost Explorer → FOCUS, `NetAmortizedCost` → `EffectiveCost`.
- Vercel OIDC → `AssumeRoleWithWebIdentity` → cross-account `AssumeRole` + ExternalId.
- CloudFormation + Terraform read-only role; `scripts/assert-readonly-policy.ts` in CI.
- Per-instance billable-request budget with a visible spend counter.
- Connections UI: live health check with permission diagnostics.
- **Gate met:** seed mode still works with zero AWS configuration.

**Verified against a real AWS account**, not only against mocks: the dashboard
rendered $7,141 of effective cost across 30 days with a real daily trend and six
real anomalies. That run cost roughly $0.30 in Cost Explorer requests, which is
itself the argument for the cache.

**`packages/registry` was added, and it was not in the plan.** Wiring an adapter
to the application has to happen somewhere, and the first attempt put it in the
page and in `lib` — which the boundary rule immediately rejected. Rather than
weaken the rule, the composition moved into one package that is the only element
permitted to know which providers exist. `app/**` and `lib/**` still cannot reach
a provider, so the claim survived intact and got sharper.

**Two bugs only real data could surface.** Amounts under a dollar rendered as
`$0`, so the API spend meter read zero while it was charging; and equal list and
billed cost produced `-$0` and `-0.0%`. Both are now covered by tests built from
the real figures.

### M3 — Bulk plane + libSQL (deferred until it is needed)

**The database was in the plan too early.** M2 needs a cache, not a store, and
Next's data cache supplies one with no infrastructure. A database earns its place
only for the questions Cost Explorer cannot answer at all:

| Cost Explorer answers | It cannot answer |
| --- | --- |
| Summary cost by service, account, region | Resource-level detail beyond **14 days** |
| Forecasts, anomalies, budgets | Pivots deeper than **two** dimensions |
| Tag-level coverage totals | *Which resources* are untagged, over a quarter |

Until one of those is genuinely wanted, M3 stays unbuilt. The `CostStore`
interface keeps the option open at no ongoing cost. When it arrives:

- Swap the driver to Turso; identical SQL, new connection string.
- BCM Data Exports discovery; chunked, checkpointed, advisory-locked cron ingestion.
- Rollup tables; resource-level drill-down; per-view freshness indicators.

**Which engine reads the Parquet is not settled, and the obvious answer is wrong.**
Athena looked ideal — AWS-native, nothing to bundle, and the billing data never
leaves the customer's account. But Athena writes its query results to S3 and so
requires `s3:PutObject`, which breaks the read-only guarantee in
[ADR-0004](docs/adr/0004-read-only-credentials-via-oidc.md) and would be rejected
by the CI policy check. The trade-off and the current recommendation — DuckDB as
an ingest-only tool, never in the request path — are recorded in
[ADR-0005](docs/adr/0005-bulk-plane-query-engine.md).

Note also that DuckDB is not a storage layer: it queries Parquet in place, with
no load step. The first draft of this plan framed it as one, which is what made
"do we even need a database?" a fair question to ask of it.

### M4 — Commitments ✅ complete · rate optimization only

Shipped:

- Savings Plans / RI coverage, utilization, and the two losses reported separately.
- Commitment expiry timeline, with non-renewal impact apportioned by commitment size.
- Cost Explorer purchase recommendations, reported as arithmetic rather than advice.

**Not shipped, and moved out of this milestone rather than left implied:**

- Idle and unattached resource detection.
- Compute Optimizer / Cost Optimization Hub right-sizing recommendations.
- Recommendation lifecycle: acknowledge / snooze / dismiss with an audit trail.

These are workload optimization, not rate optimization — a different FinOps
capability that happened to share a milestone heading. They are tracked in
[STATE.md §3](STATE.md) and scheduled in M8. This section described them in the
present tense while §1 of STATE.md called M4 done, which is the same failure mode
`778c306` fixed for the allocation mapping layer.

### M8 — Workload optimization ✅ complete · minus the lifecycle

The waste-identification half of the original M4. Right-sizing and idle-resource
detection are where most estates' recoverable spend actually sits.

Shipped:

- **Cost Optimization Hub** as the single source. It aggregates Compute
  Optimizer's rightsizing, idle- and unattached-resource detection, and
  modernization recommendations across every account in the organization, read
  from the management account in **one free call**. Fanning out `DescribeVolumes`
  per account per region would find the same volumes and would reintroduce
  exactly the multiplication Phase 0 removed from the cost path.
- **Commitment purchases are dropped** even though the same API returns them.
  The Commitments screen reports those from Cost Explorer, and adding the two
  screens' totals would count the same dollars twice.
- **Quick wins** — low effort and reversible, then ranked by savings. Effort is
  the filter, not the sort.
- `finops_list_optimizations` over MCP, carrying the same two caveats in its
  description so an agent relaying the total says them too.

Not shipped:

- **Recommendation lifecycle: acknowledge / snooze / dismiss with an audit
  trail.** This is the one thing left in the project that genuinely needs
  writable state — unlike M9, where the same assumption turned out to be wrong.
  "We looked at this and decided not to" is not derivable from anything, so a
  rejected recommendation reappears every week looking new.
- **Verification against a real enrolled account.** Every test runs against a
  mocked client; the adapter has never been pointed at live Cost Optimization Hub.

Not needed: the awslabs MCP server bridge. One SDK client covers it.

### M5 — Unit economics ✅ complete · elasticity minus the diurnal half

The differentiator, and the reason this is a FinOps tool rather than a cost viewer.

Shipped:

- Business-metric ingestion via CSV (`lib/business-metrics.ts`), long format, validated.
  Not via API: a write endpoint on a dashboard with no authorization model is a way
  to make every efficiency KPI say whatever the caller wants.
- Cost-per-unit trends alongside spend, so growth-driven increases read as healthy.
- Coverage checking, so a period the metric only partly covers is marked rather than
  divided — the failure that makes this screen worse than not having it.

- **Elasticity** — cost regressed against volume over the periods on screen,
  reporting the always-on floor, the marginal cost of one more unit, the response
  to traffic, and the fit. This section used to say elasticity needs hourly cost;
  that was half right and the half it got wrong was the useful half. Hours are
  needed to answer *when* a fleet scales — a workload running flat around the
  clock and one that doubles at noon look identical if their daily totals track
  daily traffic. Nothing beyond daily is needed to answer *whether* it scales,
  and that is the question "how much of the bill is there whether or not anybody
  uses the product" turns on. Three refusals do the real work: under eight
  covered periods, volume that never varied, and a fit under 30% all return
  nothing rather than a number — the same maths on unrelated data returns a
  −0.52 elasticity and a $7,562 fixed floor, confidently.

Not shipped:

- **The diurnal half of elasticity.** Whether the fleet scales down at night.
  Cost Explorer exposes hourly only for the last 14 days and this adapter
  declares `grains: ['daily','monthly']`. Named on the card, not only here.
- **Scheduled digests and alerts** to email/Slack/webhook. Tracked as M9; it is
  a delivery mechanism rather than a metric, and nothing here pushes anything yet.
- **Revenue** as a metric. The format supports it; nothing validates that a
  currency-valued metric is not being divided by a currency-valued cost.

### M9 — Delivery ✅ complete · webhook only

Both practitioner accounts name scheduled reporting, not the dashboard, as the
mechanism that changed behaviour. A dashboard is opened by people who already
care.

Shipped:

- **`/api/digest`** — `GET` previews, `POST` delivers. Weekly or monthly period,
  each compared against a like-for-like window (a month against a calendar month,
  not against "the 31 days before it").
- Spend, change, material movers, anomalies detected in the period, budgets over
  or forecast over, and **cost per unit** — which is the framing that changes
  what happens next, so it sits above the service breakdown.
- **"Nothing needs attention this period."** A digest that always reads as an
  alert gets filtered, and the week that matters is filtered with it.
- Delivery to an https webhook — Slack, Teams, and Discord-compatible endpoints
  render the `text` field; the structured digest travels alongside.

**This needed no writable state, contrary to the note this section used to
carry.** A digest for a named period is a pure function of that period, so
re-running it produces the same report and there is nothing to remember. The
schedule is the state: each anomaly falls in exactly one week, so a weekly run
reports each one exactly once. Duplicate delivery from a scheduler firing twice
is a nuisance, not a correctness failure, and a database to prevent it would cost
more than it saves.

Not shipped:

- **Email.** Needs a transport and credentials to manage; a webhook covers Slack,
  which is where these are actually read.
- **Per-team routing.** One digest, one destination. Routing by owner needs M7's
  mapping *and* a destination per entity, which is a second config surface.
- **Retries.** Delivery is at-most-once per call. A scheduler that retries is the
  right place for that, and it does not need this process to remember anything.

### M6 — Azure adapter ✅ complete · never run against a tenant

The extensibility proof, and it turned out the proof needed building before the
adapter did. `CostProvider` had said "an adapter is finished when it passes
`@finops/provider-conformance`" since it was written, and that package did not
exist — so "the interface is provider-neutral" and "the interface describes AWS"
were indistinguishable claims.

Shipped:

- **`@finops/provider-conformance`** — the contract as fourteen tests, written
  against the interface and importing no adapter. It checks what a type cannot:
  a bucket inside the range that was asked for, a group key that is the FOCUS
  column rather than the provider's name for it, an amount that is never `NaN`,
  and a question that is *refused* rather than answered with less than was asked.
  **The AWS adapter passed all fourteen unchanged**, which is the only available
  evidence that the suite describes an adapter rather than describing AWS.
- **`provider-azure`** — Cost Management Query API → FOCUS, over `fetch`. No
  Azure SDK: two endpoints do not justify a dependency heavier than everything
  else here, and §9 of STATE already records a 65 MB one that reached every
  function and was read by nothing.
- **The registry gained a case and no screen changed**, which was the gate.

Not shipped, and each declared rather than faked:

- **Any run against a real tenant.** Everything here is exercised against a stub.
  The translation is tested; the request bodies come from the published reference
  and nothing has confirmed Cost Management accepts them.
- **Cost Management Exports (FOCUS).** The Query API alone, which is why there is
  no `ListCost` — public and contracted rates live in the price sheet, and
  answering with actual cost would render every savings rate as 0%.
- **Workload identity federation.** The plan said the credential model mirrors
  AWS. It does not: this uses client credentials, and
  `FINOPS_AZURE_CLIENT_SECRET` is a password where a role ARN was not. Entra
  federation would restore parity and is the right next step.
- **Cross-provider unified views.** Deliberately not built, and now a decision
  rather than a gap — see
  [ADR-0010](docs/adr/0010-a-second-provider-and-the-contract-between-them.md).
  One provider at a time: merging two clouds means adding two currencies under
  two billing calendars to produce one number that reconciles with neither
  invoice. FOCUS makes it possible later; what is missing is a currency policy,
  not a schema.

### M7 — Allocation mapping layer ✅ complete

Closes the gap named in §6.6 and §2.

Shipped:

- **Tag rules resolving a charge to an entity**, stored as data (`data/org-mapping.csv`).
- **Effective-dated entity → department**, resolved against the charge date, so a
  reorg does not rewrite history and last quarter's report still reconciles to
  last quarter's org chart. Both the rename and the reorg case are tested.
- **Overlapping windows are refused at load.** Two rules covering one value on one
  day would make resolution depend on the order of lines in a file, and every
  figure would stay plausible while it changed.
- **Untagged and unmapped cost are counted separately.** They need opposite fixes.

- **Account rules**, as a fourth grouping on Allocation. They need nobody to have
  tagged anything — against the seeded estate, allocating by team attributes
  71.6% of $1,384,678 and by account 98.7% of the same figure — and several
  accounts can resolve to one owner, which is the thing an account rule does that
  a tag cannot. Grouped on `SubAccountId` rather than the name, because the whole
  argument of this layer is that a grouping key must survive being renamed.
- **Resource-id rules**, as `*` globs against the resource id, on the Coverage
  screen beside untagged resources. That is the one place resource ids exist, and
  it is where the rule is useful rather than a limitation: fifty untagged
  resources is a backlog nobody owns, and the same list with "would map to
  Delivery Dispatch" beside thirty of them is thirty tickets with an assignee.
  **It never changes a figure** — a name is evidence of a convention, not of who
  pays. Where two globs both match, the most specific wins, measured in literal
  characters, so sorting the file cannot change the report.
- **Commitment-benefit redistribution.** Under `EffectiveCost` the realized half
  already lands correctly, amortized onto the workload that consumed it. The
  unused half lands nowhere, because a charge with no usage carries no tag. It is
  apportioned by the discount each owner actually received, on its own card
  rather than in the breakdown: the pool is already inside the total, and it
  rests on a proxy that an allocation must not.

Not shipped:

- **A cheaper basis than list-minus-effective.** The apportionment above uses
  every discount, not only the committed kind. A per-owner commitment-coverage
  figure needs a dimension Cost Explorer does not expose.
- **A CMDB importer.** The format takes a CSV, which is what a CMDB exports, but
  the columns have to be renamed by hand. That may be all this ever needs.

### M10 — Authentication ✅ complete · SSO, two roles

Not on this list until it shipped, which is itself the finding: §4 recorded a
default deployment publishing an organization's cloud spend to whoever could
reach the URL, and no milestone owned it. It was a live exposure, not a future
cost, so it went ahead of the three items above it.

Shipped:

- **OIDC authorization code + PKCE**, in the application rather than behind a
  trusted proxy header. Header trust was cheaper and was rejected: three deploy
  targets means three proxies to document, and anything reaching the app without
  traversing the proxy makes `X-Forwarded-Email` whatever the caller says it is.
  Reasoning in [ADR-0009](docs/adr/0009-authentication.md).
- **Session as a signed cookie, not a row**, so the project keeps its
  no-database property and gains multi-container deployment for free.
- **Two roles, split on mutation rather than sensitivity.** `viewer` reads every
  screen — a FinOps tool that hides spend from the engineers producing it has
  defeated its own argument. `admin` may change what the deployment points at,
  and deliberately gates nothing that ships yet: the role is assigned before the
  screen that needs it, rather than a settings UI arriving and needing a role
  invented under time pressure.
- **Partial configuration denies every request with a 503 naming the missing
  variable.** The state an operator actually reaches is "I set three of the
  four", and reading that as "no OIDC" would publish the bill because of a typo.
- **Basic auth stays, with a second job.** Configured alongside OIDC it is the
  non-browser path: an MCP client and the `/api/digest` scheduler cannot complete
  a redirect flow.
- **Verified end to end against a local issuer, not only in units** — the IdP
  confirmed the PKCE challenge, a forged `state` was refused, a replayed
  authorization code was refused, and a tampered session cookie bounced to login.

Not shipped:

- **Audit.** `currentPrincipal()` now returns a person, so "who read the bill" is
  answerable and nothing records it. Needs a sink, and a sink is storage.
- **Per-team scoping.** Every viewer sees every team's costs. It is a filter on
  every query in the product, and one that fails open shows one team another's
  bill while looking correct.
- **Individual session revocation.** By design (ADR-0009): a signed cookie is not
  a row. Removing someone at the IdP stops a *new* session; the one in their
  browser lives out its TTL.

## 8. Testing Strategy

| Layer | Tool | Bar |
| --- | --- | --- |
| Unit — allocation, delta, mapping, FOCUS normalizers | Vitest | ≥80% line coverage; property tests for conservation invariants |
| Adapter conformance | `@finops/provider-conformance` | Every provider must pass before it can register |
| AWS interaction | `aws-sdk-client-mock` + recorded fixtures | No test may make a real billable Cost Explorer call |
| Store | SQLite in-memory + libSQL local file | Migrations tested forward and backward against both drivers |
| MCP | MCP Inspector + golden-output tests | Tool schemas and outputs snapshot-tested |
| E2E | Playwright against seed mode | Deterministic — seeded data makes visual assertions stable |
| Security | CodeQL, `checkov`/`cfn-lint`, read-only policy assertion, OIDC trust-policy check | Clean on every PR |

TDD is the working mode: failing test first, minimal implementation, refactor.

## 9. Open-Source Operations

- **License:** Apache-2.0 — the patent grant matters for the enterprise audience this
  targets. (MIT considered; ADR-0005 records the choice.)
- **Contribution:** local dev requires no AWS account — seed mode is the default
  contributor experience, which is the single biggest lever on contribution rate.
- **Releases:** Changesets → semver → GitHub Releases; `packages/focus` and
  `packages/core` published to npm as reusable building blocks.
- **Docs:** quickstart, IAM/OIDC setup, FOCUS mapping table, adapter authoring guide,
  MCP usage. Publishing the FOCUS mapping table — showing exactly how every number is
  derived — is the credibility differentiator against closed platforms.
- **Deployment:** three supported targets — Docker, AWS (ECS/EKS/EC2), and Vercel.
  Guides in `docs/deployment/`; CI builds and runs the container image on every PR.
  The reference Vercel deployment is configured and owned by @bokeum.

## 10. Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Cost Explorer per-request billing surprises users | High — a cost tool that costs money is a bad look | Caching, per-connection request budget with hard stop, visible request counter, bulk plane preferred once available |
| SQLite read-only assumption leaks into a write path | High — silent data loss anywhere the filesystem is ephemeral or read-only | `CostStore` write methods throw on the SQLite driver; M1 has no write path at all; the container runs as an unprivileged user with nothing writable |
| OIDC trust policy misconfigured without a `sub` condition | High — any project on the issuer could assume the role | Published template conditions on `sub` + `aud`; CI asserts it; documented as a named failure mode |
| Vercel duration limits break large-estate ingestion | Medium — Vercel only; a container has no such limit | Chunked + checkpointed + advisory-locked from the start; Vercel Workflow as documented escalation |
| The abstraction leaks and Azure needs UI changes | High — kills G2 | M6 is an explicit gate; boundary lint + conformance suite enforce it from M1 |
| Billing data leaving the customer's AWS account | Medium — blocks some enterprise adoption | Self-hosting on Docker or ECS keeps everything in-account and is now supported and tested (ADR-0007). Athena would go further but costs the read-only guarantee — see ADR-0005 |
| Scope creep into "yet another dashboard" | Medium | Non-goals are binding; optimization deferred to M4; no automation ever |
| Single-maintainer bus factor | Medium | ADRs capture reasoning; seed mode means contributors need no AWS account |

## 11. Success Metrics

**Product:** seeded demo explorable in <1 min from the deployed URL; ≥95% of billed
cost allocatable in a tagged account; monthly Cost Explorer spend per installation <$5.

**Project:** ≥3 external contributors and ≥1 external adapter contribution within
6 months of v0.1.0.

**Engineering:** ≥80% coverage sustained; `provider-azure` merged with zero UI diff;
green CI as a merge requirement.

## 12. Open Questions

| # | Question | Needed by |
| --- | --- | --- |
| Q1 | DCO sign-off or CLA for contributions? | M0.1 |
| Q2 | Project name — `finops-dashboard` is descriptive but unmemorable and possibly contested on npm | Before v0.1.0 |
| Q3 | Does self-hosting ever become a first-class target, or stay a permanent non-goal? | M3 |
| Q4 | Multi-currency: normalize to one reporting currency, or preserve billing currency per row? FOCUS supports both. **No longer hypothetical.** Both sources now refuse to merge scopes that bill in different currencies, which is correct and is also the reason there is no cross-provider view: adding kroner to dollars produces a number, and the number is on every screen before anybody notices. A reporting currency needs a rate source, a rate *date* policy, and a decision about whether last quarter's report may change when rates do — the same effective-dating problem M7 solved for the org chart | A cross-provider view |
| Q5 | Turso vs. Neon — **deferred 2026-08-20, with the question sharpened.** "Revisit with real data volumes" assumed M3's bulk plane. The writes actually blocked are not that: the M8 lifecycle is hundreds of small rows, the M10 audit sink is short append-only events. Volume is therefore answered and decides nothing; **three deploy targets** decide it. libSQL runs `file:` where the filesystem persists and `libsql://` only where it does not, keeping one dialect and a container that needs no account; Neon adds a second dialect beside the SQLite seed store and makes a self-hoster run Postgres to get a feature. Recommendation when picked up: libSQL behind an *optional* store, M8 lifecycle first | M8 lifecycle, or M3 |
| Q6 | Which billing calendar governs a cross-provider period? AWS and Azure close months differently, and a "July" that means two different windows makes a merged total reconcile with neither invoice | A cross-provider view |

## 13. References

- [FOCUS Specification](https://focus.finops.org/focus-specification/) — canonical data model (v1.4 ratified June 2026; AWS exports v1.2)
- [FinOps Framework](https://www.finops.org/framework/) — capability taxonomy used to scope milestones
- [우아한형제들 — 클라우드 FinOps 여정](https://techblog.woowahan.com/22855/) — practitioner account; source of §2
- [Vercel OIDC Federation — AWS](https://vercel.com/docs/oidc/aws) · [OIDC reference](https://vercel.com/docs/oidc/reference)
- [Vercel Functions limits](https://vercel.com/docs/functions/limitations) · [Cron Jobs](https://vercel.com/docs/cron-jobs)
- [vercel/mcp-handler](https://github.com/vercel/mcp-handler) · [MCP specification](https://modelcontextprotocol.io)
- [Turso — SQLite on Vercel Functions](https://turso.tech/blog/serverless)
- [awslabs/mcp — billing-cost-management-mcp-server](https://github.com/awslabs/mcp/tree/main/src/billing-cost-management-mcp-server)

---

### Appendix A — Prior research

This file previously held a survey of AWS FinOps tooling by Manish Kumar. It has been
moved to [`docs/research/aws-finops-tools-survey.md`](docs/research/aws-finops-tools-survey.md)
and informed the positioning in §1 and the capability scope in §7.
