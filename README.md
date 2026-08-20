# FinOps Dashboard

Open-source, provider-agnostic cloud cost visibility and allocation, built on the
[FOCUS](https://focus.finops.org/focus-specification/) specification.

Every screen reads FOCUS rows and nothing else, so adding a cloud is writing one
adapter rather than rewriting the dashboard. That was a claim until 2026-08-20;
adding Azure changed the registry, one config reader, and no screen.

> **Status: eleven screens, two providers, no database.** AWS Cost Explorer and
> Azure Cost Management, both behind one contract that a shared conformance suite
> holds them to — though the Azure adapter has never run against a real tenant.
> Single sign-on, commitment expiry, coverage, unit economics and elasticity, a
> scheduled digest, and an MCP endpoint. English and Korean. Runs under Docker,
> on AWS, or on Vercel. With nothing configured it uses a generated dataset and
> says so on every screen. What is deliberately unbuilt is in
> [STATE.md](STATE.md) §3; the plan is [PLAN.md](PLAN.md).

---

## Why this exists

Cloud cost tooling splits three ways: cloud-native consoles that are free and siloed,
commercial platforms priced for the enterprise and opaque about how they derive a
number, and point tools that cover one narrow slice. There is no widely-adopted,
provider-neutral FinOps tool a platform team can deploy in minutes, read the source
of, and extend.

Three decisions distinguish this one:

**Effective cost is the default, not unblended.** Unblended cost charges a reserved
instance's full on-demand rate to whoever ran it and books the discount somewhere
else — so every team covered by a commitment looks more expensive than it is, and the
team that bought the commitment looks impossibly cheap. This dashboard defaults to
FOCUS `EffectiveCost` (AWS `NetAmortizedCost`), which puts the discount on the
workload that consumed it. In the seeded dataset, RDS shows **$37.5k effective against
$8.8k billed** — an unblended dashboard would tell that team they cost a quarter of
what they actually consume.

**Unallocated cost is shown, never spread.** Silently distributing untagged spend
across teams makes a report reconcile while destroying the one signal that would have
fixed it. The gap between allocated and billed *is* the tagging backlog, and it has
its own line on every allocation view.

**Coverage is measured in money.** A thousand untagged Lambda functions costing $4
matter less than one untagged database costing $9,000. Ranking by resource count
sends people to clean the cheapest corner of the estate first.

## Quick start

No AWS account, no credentials, nothing to configure:

```bash
docker run --rm -p 127.0.0.1:3000:3000 $(docker build -q .)
```

Or from source, with [Bun](https://bun.sh) and Node 20+:

```bash
bun install
bun run dev        # builds the seed database, then starts the dev server
```

Open <http://localhost:3000>. The seed step generates ~111,000 synthetic FOCUS 1.2
charge records spanning 13 months — four accounts, twenty-two services, realistic
weekly seasonality, deliberate cost anomalies, and imperfect tag coverage.

```bash
bun run check      # typecheck + lint + read-only IAM assertion + tests
bun run seed:force # regenerate the dataset unconditionally
```

## Deploying

Hosting is configuration, not architecture — this is an ordinary Next.js server.
Where it runs decides two things only: how it obtains an AWS identity, and who
can reach it.

| | [Docker](docs/deployment/docker.md) | [AWS](docs/deployment/aws.md) | [Vercel](docs/deployment/vercel.md) |
| --- | --- | --- | --- |
| AWS identity | mounted profile, or a role you assume | task / pod / instance role | OIDC token, exchanged per request |
| `FINOPS_AWS_HUB_ROLE_ARN` | optional | **leave unset** | required |
| Exposure | whatever you publish | your load balancer | public by default below Pro |

Start at **[docs/deployment/](docs/deployment/README.md)**.

### Connecting AWS

Locally, if the `aws` CLI already works, this is one variable:

```bash
FINOPS_AWS_ENABLED=true bun run dev
```

Self-hosted on AWS it is the same variable — the task role is the identity, so
there is no federation to configure. Only Vercel needs a hub role, because a
function has no ambient AWS identity to fall back on.

Connections are configured through environment variables and there is no settings
UI. That follows from having no database, and from having no authentication to
protect such a screen — the reasoning and the path out are in
[ADR-0006](docs/adr/0006-connection-configuration.md).

Credentials, IAM roles, multi-account setup, cost expectations, and
troubleshooting: **[docs/aws-setup.md](docs/aws-setup.md)**.

## Architecture

```
app/                  Next.js App Router — dashboard + MCP endpoint
lib/                  View state, formatting, colour, source resolution
packages/focus/       FOCUS 1.2 schema and types        ← the only cost vocabulary
packages/core/        Allocation, commitments, CostSource + CostProvider contracts
packages/provider-aws/    Cost Explorer adapter + host-aware credential chain
packages/provider-azure/  Cost Management adapter (never run against a tenant)
packages/provider-conformance/  The adapter contract, as tests both must pass
packages/registry/    Composition root — the only place that names a provider
packages/store/       libSQL driver for the seeded dataset
packages/seed/        Synthetic dataset generator
```

**FOCUS is the only internal cost schema.** Adapters translate *into* it. Nothing
downstream knows what a "Linked Account" or a "Subscription" is — it sees
`SubAccountId`. That is what makes provider extension a bounded task rather than a
rewrite, and the claim is enforced rather than asserted: `app/` may not import a
provider package, and adding the Azure adapter changed the registry, one config
reader, and no screen.

The enforcement is two things, and the second one is newer. A lint policy checks
imports; `@finops/provider-conformance` checks behaviour — a bucket inside the
range that was asked for, a group key that is the FOCUS column rather than the
provider's name for it, and a question that is *refused* rather than answered
with less than was asked. Both adapters pass the same fourteen tests. Azure has
never run against a real tenant, which STATE.md §3 says in four rows.

**Seed mode is permanent.** It is not a placeholder that disappears once AWS is
wired up — it stays the contributor and demo path, so the project can be developed
and reviewed without anyone needing a cloud account.

### What SQLite is, and is not

SQLite has exactly one job here: it holds the **seeded demo dataset**. It is not
a cache for cloud data, and it does not back the AWS path — with a provider
configured, `createSeedSource()` is never called and the file is never opened.
Caching the live API is Next's data cache, which is a different thing with
different rules (it may be empty, it never has to be correct, and losing it costs
a few cents rather than history).

That is also why the build skips it. Generating the dataset takes ~14 seconds and
produces a 65 MB file; a provider-backed deployment reads none of it, so
`shouldBundleSeed()` leaves it out — nothing traces it into a serverless function,
and the container image drops from ~379 MB to ~311 MB. Set
`FINOPS_FORCE_SEED=true` to keep both paths available in one artifact.

The seed exists for three reasons, all of them about people rather than
technology: contributors can run the project without a cloud account, screenshots
and demos need no real billing data, and tests need data that does not change
underneath them.

### Seed storage: SQLite now, libSQL later

The seed is a read-only `.db` shipped *inside the build artifact*, never written
at runtime. That is what makes one artifact run everywhere: Vercel functions have
no persistent filesystem, and the container runs as an unprivileged user with
nothing writable. libSQL speaks the same dialect over HTTP, so moving to a
writable hosted database is a connection-string change behind `CostStore`, not a
query rewrite.

| Variable | Default | Purpose |
|---|---|---|
| `FINOPS_DATABASE_URL` | `file:./data/finops.db` | libSQL connection string |
| `FINOPS_DATABASE_AUTH_TOKEN` | — | Turso auth token, when hosted |

## MCP

The dashboard exposes an MCP server at `/api/mcp` over Streamable HTTP, backed by the
same core the UI uses — so the tools are provider-agnostic from day one.

```json
{ "finops": { "url": "http://localhost:3000/api/mcp" } }
```

| Tool | Purpose |
|---|---|
| `finops_query_costs` | FOCUS query: metric, grain, group-by, date range |
| `finops_list_dimensions` | Enumerate values for a dimension, ranked by cost |
| `finops_get_allocation` | Showback by tag, with shared-cost strategies |
| `finops_tag_coverage` | Cost-weighted tag compliance and worst offenders |
| `finops_explain_change` | Attribute a period-over-period delta |
| `finops_list_anomalies` | Detected spikes with estimated impact |
| `finops_list_budgets` | Actuals vs. plan with a run-rate projection |
| `finops_list_commitments` | Expiry cliffs, coverage, utilization, and loss structure |
| `finops_list_connections` | Providers configured, and data provenance |

Resources: `focus://schema/1.2`, `finops://connections`.
Prompts: `cost-spike-investigation`, `monthly-finops-review`.

`finops_list_connections` reports whether the server is running on synthetic data, and
the server instructions tell agents to check it before presenting figures as
authoritative.

## Security posture

### Protect the deployment before pointing it at a live account

There is no built-in identity system yet, and a default deployment serves your
cloud bill to whoever can reach it. On Vercel that is the internet: Deployment
Protection covers preview URLs on every plan but leaves the **production domain
public below Pro**.

Set the built-in gate, which works on every host and also covers `/api/mcp`:

```
FINOPS_BASIC_AUTH_USER=finops
FINOPS_BASIC_AUTH_PASSWORD=<something long>
```

If a reverse proxy, VPN, or ALB authorizer already authenticates requests, record
that with `FINOPS_AUTH_MODE=external`. An ungated production deployment serving
live data shows a warning on the Overview; a seeded one does not, because there
is nothing real to disclose.

**Single sign-on is the recommended setup.** Four `FINOPS_OIDC_*` variables point
the dashboard at your IdP; people sign in there and carry a signed session, with
`viewer` reading every screen and `admin` additionally able to change what the
deployment points at. Setting only *some* of the four denies every request with a
503 naming the missing one, because a half-configured gate is not a gate.

Basic auth remains, and gains a second job alongside SSO: an MCP client and the
`/api/digest` scheduler cannot complete a browser redirect, so they authenticate
with it. Leave it unset if SSO should be the only way in.

Setup is in [docs/authentication.md](docs/authentication.md); the reasoning,
including why this is not a trusted proxy header, is
[ADR-0009](docs/adr/0009-authentication.md).

`/api/health` is the only unauthenticated route, because container probes cannot
present credentials. It returns a status and nothing else.

### Credentials

No cloud credential is ever stored, on any host. A Vercel deployment exchanges
its per-invocation OIDC token via `sts:AssumeRoleWithWebIdentity`; a self-hosted
one uses the task, pod, or instance role it already runs as. Either way, member
accounts are reached by `sts:AssumeRole` with a per-installation `ExternalId`.
There is no `AWS_ACCESS_KEY_ID` environment variable, and a test asserts one is
never read.

Which path is actually in use is stated on the Connections page — it used to
claim OIDC federation everywhere, which was true on exactly one host. See
[ADR-0007](docs/adr/0007-portable-deployment.md).

The published IAM policy contains only `Get*`, `List*`, `Describe*` and `View*`
actions, and `bun run check:iam` fails the build if that stops being true. This
tool surfaces recommendations; it never modifies a cloud resource, never buys a
commitment, and never asks for a permission that would let it.

That constraint has teeth: it is the reason Athena is not the query engine for
the bulk plane, despite being the otherwise-obvious choice — Athena writes query
results to S3 and so needs `s3:PutObject`. See
[ADR-0005](docs/adr/0005-bulk-plane-query-engine.md).

**Cost Explorer bills $0.01 per paginated request**, so results are cached for
three hours and a per-instance ceiling stops a wide query paging indefinitely.
The Connections page shows what has been spent.

## Accessibility

The categorical palette is validated, not eyeballed: it clears the lightness band,
chroma floor, adjacent-pair colour-vision-deficiency separation, and normal-vision
floor against both the light and dark surfaces. Dark mode is a separately stepped
palette, not an inversion. Every chart ships a legend and a table view, so no value is
reachable only through colour.

## Contributing

See [PLAN.md](PLAN.md) for the roadmap and the open questions. Local development
requires no cloud account — that is deliberate, and the single biggest lever on
whether anyone contributes.

## License

Apache-2.0.
