# Project state

Continuity file. Read this first when picking the project back up — it records
what is true right now, what is deliberately unbuilt, and what the next move is.

Keep it honest even when that is unflattering: the value of this file is that it
can be trusted without re-reading the code. Update it whenever a milestone
closes, a decision changes, or a known gap opens or closes.

**Last updated:** 2026-08-20 · commit `f659abd`+

---

## 1. Snapshot

| | |
| --- | --- |
| **Milestones done** | M0 foundation · M1 seeded screens · M2 AWS live plane · M2.5 portable deployment · i18n (en/ko) · M4 commitments (§3) · **M5 unit economics — elasticity shipped 2026-08-20** · **M6 Azure adapter + provider conformance** · **M7 allocation mapping — tag, account and resource rules** · M8 workload optimization — minus lifecycle (§3) · M9 delivery — webhook only (§3) · M10 authentication — OIDC SSO, viewer/admin |
| **Next up** | Everything in §7 that does not need a database is shipped. What is left is storage-dependent — the M8 lifecycle and the M10 audit sink — and storage stays deferred |
| **Deploy targets** | Docker · AWS (ECS/EKS/EC2) · Vercel. All three supported; none is "the" target |
| **Tests** | 558 passing across 42 files |
| **Checks** | `bun run check` = typecheck + lint (incl. boundary policy) + read-only IAM assertion + tests |

### Run it

```bash
docker run --rm -p 127.0.0.1:3000:3000 $(docker build -q .)   # seeded, zero config

bun install
bun run dev                          # seeded data, no cloud account needed
FINOPS_AWS_ENABLED=true bun run dev  # live AWS via the local credential chain
bun run check                        # everything CI runs, minus cfn-lint and Docker
```

---

## 2. What is built and verified

- **Eleven screens** — Overview, Change analysis, Explorer, Allocation, Unit
  economics, Coverage, Budgets, Commitments, Workload optimization, Anomalies,
  Connections. Previously listed as nine: Coverage,
  Budgets, Commitments, Anomalies, Connections. All render from either source.
- **Change analysis** — period-over-period rate, a contribution waterfall that
  reconciles to the delta, and increase/decrease driver tables. Defaults to the
  last *complete* period, because a part-month reads as a collapse in spend.
- **Overview findings** — the first thing on this dashboard that says what its
  own numbers mean. Eight sources — spend movement, the largest mover in each
  direction, anomalies, the expiry cliff, untagged cost, budget overruns,
  workload savings, cost per unit — filtered by materiality and ranked by money.
  A finding is a code and numbers, never prose, so the dictionary renders the
  language; the sentence names its own window; and each row links to the screen
  that answers it. **It adds no Cost Explorer request**: six sources were already
  on the page, Budgets is a different API, and the Optimization Hub is free.
  Findings sit above the trend chart because an interpretation printed after its
  evidence is a footnote. When nothing clears the floor the card says so rather
  than rendering empty — an empty card reads as broken, a quiet one as a claim.
  Built as a layer above `buildDigest` so the digest can adopt it and the two
  surfaces stop being able to disagree. Design and plan in
  `docs/superpowers/specs/` and `docs/superpowers/plans/`.
- **Small multiples on the Overview** — the Top-5 card toggles between five
  overplotted lines on one money axis and five panels each scaled to its own
  peak, with the peak printed as a one-tick axis so the rescaling cannot mislead.
  The shared axis answers "how do these compare"; it cannot answer "how is each
  one trending", because on the live account CloudWatch is an order of magnitude
  above the rest and the others are flat lines along the bottom. Panels are
  ordered by total, since once height says nothing about size, position is the
  only thing left that does. Zero-based on purpose: scaling to each series'
  minimum would fill the panel and turn a 20% drift into a cliff.
- **Three interchangeable data sources** behind one `CostSource` contract:
  a seeded 111,162-row FOCUS dataset, live AWS Cost Explorer, and live Azure
  Cost Management.
- **AWS adapter** — Cost Explorer → FOCUS. `NetAmortizedCost` → `EffectiveCost`.
  Capabilities declare the 14-day resource window and two-dimension group-by
  ceiling and *refuse* requests past them rather than truncating silently.
- **Provider conformance (M6)** — `@finops/provider-conformance` is the contract
  as fourteen tests, written against `CostProvider` and importing no adapter. It
  checks the half a type cannot express: a bucket inside the range that was
  asked for, a group key that is the FOCUS column rather than the provider's own
  name for it, an amount that is never `NaN`, and — the important one — a
  question that is *refused* rather than answered with less than was asked. The
  AWS adapter passed all fourteen unchanged, which is the evidence the suite
  describes an adapter and not AWS. Breaking it deliberately, by keying rows on
  the Cost Explorer dimension instead of the FOCUS column, fails exactly one
  test and the right one.
- **Azure adapter (M6)** — Cost Management → FOCUS, over `fetch` with no Azure
  SDK: two endpoints do not justify a dependency heavier than everything else
  here. Three differences from Cost Explorer are structural and each carries a
  test — amortized-versus-billed is the *dataset type* rather than the metric
  name, rows are positional arrays whose column order is a property of the
  response (so a continuation page is re-indexed, not trusted), and Cost
  Management's end date is inclusive where every range here is half-open. What
  it cannot answer is declared rather than faked: no `ListCost`, because
  answering with actual cost would render every savings rate as 0%. **Never run
  against a real tenant** — see §3.
- **Credentials, host-aware** — Vercel exchanges its OIDC token; ECS/EKS/EC2 use
  the task, pod, or instance role; local uses the profile. Then cross-account
  `AssumeRole` + `ExternalId` everywhere. No access-key variable is read; a test
  asserts it.
- **Three deployment targets** — `Dockerfile` (multi-stage, standalone output,
  non-root, healthcheck), CloudFormation for AWS-hosted identity, and the Vercel
  OIDC hub. CI builds both image variants, runs one, and asserts the auth gate
  gates while `/api/health` stays open.
- **API budget** — Cost Explorer bills per *paginated* request, so pages are
  charged individually and pagination stops at a ceiling instead of running away.
- **Cache** — three-hour TTL on the live source. This is why M2 needs no database.
- **English and Korean**, negotiated from a cookie then `Accept-Language`. The
  Korean dictionary is typed as the English one, so a missing key fails the build
  rather than rendering English inside a Korean sentence. Numbers follow the
  language: `$250.2K` / `$25만`, `Jul 14` / `7월 14일`.
- **Commitments (M4)** — expiry cliffs grouped by end date, coverage and
  utilization on one shared percentage axis, and the two losses reported
  separately and never netted. Non-renewal impact is the *discount* that stops,
  apportioned by commitment size and labelled as an estimate.
- **Unit economics (M5)** — cost per order, per request, per whatever the operator
  measures. Volume arrives as a CSV rather than a write API: a POST that sets the
  denominator of every efficiency KPI, on a dashboard with no authorization model,
  is a way to make the numbers say anything. A period the metric only partly
  covers is marked and excluded from the headline rather than divided — business
  metrics lag cost, and dividing a full month of spend by two-thirds of its orders
  reports an efficiency collapse that never happened.
- **Elasticity (M5)** — does the bill move when traffic does? Cost regressed
  against volume over the periods already on the unit-economics screen, reporting
  the always-on floor, the marginal cost of one more unit, and the response to
  traffic. Three refusals are the design: under eight covered periods it declines,
  volume that never varied declines, and below 30% fit it names no posture at all
  — on deliberately unrelated numbers the same maths returns a −0.52 elasticity
  and a $7,562 fixed floor, confidently. The horizon is named on the card because
  the answer depends on it: the seeded estate reads 79% over 90 days and 94% over
  12 months, since capacity is adjusted between months and not between days.
- **Org mapping (M7)** — a tag value resolves to a stable entity *as of the charge
  date*, so a team that renames stays one row and today's reorg does not rewrite
  last quarter. Against the seeded estate, where `payments` retags to `billing` in
  May, allocation without the mapping shows two rows ($196,938 and $73,065) that
  never rejoin; with it, one row of $270,002. Overlapping windows for one value
  are refused at load, because which rule applied would otherwise depend on the
  order of lines in a file. Untagged and unmapped cost are counted separately —
  one needs somebody to tag a resource, the other needs somebody to update the
  org chart, and one number for both hides which. **Three kinds of rule now
  reach a screen.** Account rules give Allocation a fourth grouping that needs
  nobody to have tagged anything — against the seeded estate, allocating by team
  attributes 71.6% and by account 98.7%, of the same $1,384,678 — and several
  accounts can resolve to one owner, which is the thing an account rule does
  that a tag cannot. Resource rules are `*` globs against the resource id and
  appear only on Coverage, beside untagged resources: a naming convention turns
  a backlog nobody owns into tickets with an assignee, and it never changes a
  figure, because a name is evidence of a convention rather than of who pays.
  Where two globs both match, the most specific wins — measured in literal
  characters, so sorting the file cannot change the report.
- **Commitment waste, redistributed (M7)** — under `EffectiveCost` the realized
  half of a commitment already lands right, amortized onto the workload that
  consumed it. The unused half lands nowhere: a charge with no usage carries no
  tag, so it sits in unallocated looking like a tagging problem nobody can fix,
  because there is nothing to tag. It is apportioned by the discount each owner
  actually received, on its own card rather than in the breakdown — the pool is
  already inside the total, and it rests on a proxy, which an allocation must
  not. $17,341 over six months on the seeded estate, the same figure
  `/commitments` reports.
- **Workload optimization (M8)** — the other half of optimization, and the half
  this tool did not have. Cost Optimization Hub read from the management account
  aggregates rightsizing, idle and unattached resources across the organization
  in one free call, so nothing here touches the API budget or fans out per
  region. Commitment purchases are dropped even though the same API returns them:
  the Commitments screen already reports those, and adding the two screens'
  totals would count the same dollars twice. Quick wins filter on effort and
  reversibility, then rank by savings — a list whose first item nobody takes is
  a list nobody reads twice.
- **Scheduled digest (M9)** at `/api/digest` — the first thing here that reaches a
  reader who did not open it. **It reads the account the way the dashboard does**:
  `buildDigest` calls `buildFindings`, and "quiet" means no finding cleared the
  floor. It used to mean a spend move under 2%, no anomaly and no budget over —
  defensible, and a different answer from the Overview's 1% money floor across
  eight sources, so a 1.5% move beside a large expiry cliff was news on the
  screen and silence in the mailbox. Closing that costs about six extra Cost
  Explorer requests a run, each caught on its own. Spend, change, material movers, in-period anomalies,
  budgets over or forecast over, and cost per unit above the breakdown because
  whichever number is read first frames the rest. Says "nothing needs attention"
  when that is true, which is what buys credibility for the week it is not.
  Needs no stored state: a digest for a named period is a pure function of it, so
  the scheduler is the only state there is.
- **Authentication (M10)** — OIDC authorization code + PKCE against the
  organization's IdP, session as a signed cookie so the project keeps its
  no-database property, and two roles. Verified end to end against a local
  issuer, not only in units: the IdP confirmed the PKCE challenge, a forged
  `state` was refused, a replayed authorization code was refused, a tampered
  session cookie bounced to login, and the account menu rendered the signed-in
  name and role while the page still showed its figures. Partial configuration
  denies every request with a 503 naming the missing variable — the state an
  operator actually reaches is "I set three of the four".
- **MCP server** at `/api/mcp` — 9 provider-agnostic tools, 2 resources, 2 prompts.
- **Deploy templates** — CloudFormation (hub + member roles), Terraform module,
  both clean under `cfn-lint` / `terraform validate`.
- **CI** — `.github/workflows/ci.yml`: check, build, cfn-lint, terraform validate,
  CodeQL.

### Verified against real data, not only mocks

Pointed at account **571279452153** on 2026-08-18: rendered $7,141 effective cost
over 30 days with a real daily trend and six real anomalies. That run cost about
**$0.30** in Cost Explorer requests — which is itself the argument for the cache.

The container was built and run, not just written: all seven screens return 200,
MCP answers, the Docker healthcheck reports `healthy`, the auth gate returns 401
without credentials and 200 with them, `/api/health` stays open through the gate,
and a seedless image with no provider configured prints the actionable
misconfiguration message rather than a missing-table error.

### Verified against account 571279452153 on 2026-08-18

M4 was pointed at the real account and its figures independently reproduce a
separately-written FinOps report on that estate:

| | Report | Dashboard |
| --- | --- | --- |
| Commitments expiring 2026-09-08 | 4 | 4 |
| Unused commitment, 12 months | $981 | $981.78 |
| Uncovered on-demand, 2026-07 | $806 | $805.74 |
| Realized savings, 2026-07 | $318 | $317.77 |
| SP coverage trend | 95% → 64% | 94.9% → 63.9% |

Total API spend for that session was roughly **$0.30**.

**Known understatement:** Cost Explorer returns an empty `UtilizationsByTime`
for this account's reservations while returning their coverage, so utilization,
unused-commitment, and savings are Savings-Plans-only. The screen says so rather
than presenting the figure as complete. This is why the non-renewal impact reads
$257/month against the report's ~$620 — the reservation half is missing, not
wrong.

### M8 verified against account 571279452153 on 2026-08-20

Cost Optimization Hub turned out to be enrolled already (`Active`, since
2025-09-09), so the 24-hour opt-in wait in §3 never applied. The adapter and the
screen were both pointed at the real account, not only at the mocked client:

| | |
| --- | --- |
| Raw recommendations returned | 27 |
| Dropped as rate optimization | 6 — 4 RDS RI, 1 ElastiCache RI, 1 Compute SP |
| Dropped as zero-savings | 4 ECS services (see §3) |
| **Reported** | **17 resources · $202.55/month** |
| Quick wins | 3 · $160.39/month |
| Largest single item | Aurora Standard → I/O-Optimized, $156.59/month, Low effort, reversible |

The purchase recommendations being dropped is the design working: the same call
returns them, and the Commitments screen already reports those dollars. **Cost:
$0** — the Hub is free, so this verification touched no API budget.

**Known API inconsistency:** the Aurora record returns
`estimatedMonthlySavings: 156.586`, `estimatedMonthlyCost: 350.756` and
`estimatedSavingsPercentage: 81` in one response — 44.6% by division. Every other
record's percentage equals savings ÷ cost. The adapter carries `savingsRate`
through as AWS reports it, and **no screen renders it**, so nothing contradicts
itself today. It would the moment that field reached a page, and the seeded store
derives `monthlySavings` from `cost × savingsRate`, so seed data can never
disagree and can never surface it.

### Findings verified against account 571279452153 on 2026-08-20

Rendered against the real account and each line checked against the screen it
links to, at three ranges:

| Finding | Checked against | Agrees |
| --- | --- | --- |
| 100.0% of cost carries no tag — $41,855 | `/coverage`: fully tagged 0.0%, unattributable $41,855 | yes |
| 4 commitments worth $1,528/month expire Sep 8 2026 | `/commitments`: four lines, $1,085 + $374 + $40 + $29 | yes |
| $203/month workload savings, $160 low effort | measured directly from the Hub the same day | yes |
| Spend +10.6% — $4,009 | reconciles against the $41,855 total | yes |

**The materiality floor earned its place immediately.** Seventeen anomalies fall
in the default range and none is reported, because their summed impact is $112
against a floor of $418. `/anomalies` confirms the figure. A confident list of
seventeen items worth $6 each is how a screen teaches people to stop reading it.

**The range-invariant sort is observable here.** The expiry cliff ranks second at
7 days, 30 days and 6 months. Under the basis-blind sort it would have been
buried beneath $41,855 of untagged cost in the six-month view and led the list at
seven days — same account, same facts, order decided by the date picker.

**Not observed: the quiet path.** This estate is 100% untagged, so a material
finding always exists. Quiet is covered by unit tests and has never been seen on
a real account.

**Not verified end-to-end:** no ECS, EKS, or EC2 stack has been deployed. Those
templates pass `cfn-lint` and nothing more.

---

## 3. What is NOT built

Stated plainly, because the plan previously described some of this in the present
tense and it read as shipped.

| Gap | Milestone | Consequence today |
| --- | --- | --- |
| **Recommendation lifecycle (acknowledge / snooze / dismiss)** | M8, unbuilt | The one thing in this project that genuinely needs writable state: "we looked at this and decided not to" is not derivable from anything. Recommendations are listed and forgotten, and a rejected one reappears every week looking new |
| A missing findings line has four different meanings | Overview findings | No prior volume, an incompletely covered prior window, no prior cost, and a metric that genuinely did not move all render the same way: no line. `/unit-economics` distinguishes them by marking partial periods; the Overview has no affordance that does. Reported by the implementer against its own work |
| An `unmapped` finding | Overview findings | The tag-coverage finding is `untagged` and counts only cost carrying no tag. Cost tagged with a value the org chart does not know is the larger number on the seeded estate — $548,237 against $189,403 — and needs the opposite fix. It gets its own code when the Overview loads mapping data, which today it does not |
| **Azure has never touched a real tenant** | M6 | The adapter passes the shared conformance suite against a stub, and the translation is tested. The request bodies are built from the published Query API reference, and nothing has verified that Cost Management accepts them. The monthly date column in particular is read by looking for whichever of three names is present, because the reference documents only the daily one |
| Azure holds a client secret; AWS does not | M6 | ADR-0004 chose federated, short-lived credentials and there is deliberately no AWS access-key variable. `FINOPS_AZURE_CLIENT_SECRET` is a password for a service principal, and anybody who can read it can read the bill. Entra workload identity federation would restore parity and is unbuilt |
| No cross-provider view | M6, by design | One provider at a time — AWS if configured, Azure otherwise ([ADR-0010](docs/adr/0010-a-second-provider-and-the-contract-between-them.md)). Merging would add two currencies under two billing calendars to produce one number that reconciles with neither invoice. FOCUS makes it possible later; what is missing is a currency policy, not a schema |
| Azure reports no anomalies, budgets or commitments | M6 | Each is a different Azure API. Declared `false` in capabilities rather than returning empty, and commitments carry an `unsupported` gap code — an empty portfolio reads as "you have none", which is a clean bill of health for a question never asked |
| Elasticity measures periods, not hours | M5 | Whether the fleet scales down at night is a different question: a workload running flat around the clock and one that doubles at noon look identical if their daily totals track daily traffic. Needs hourly cost, which Cost Explorer keeps for 14 days and this adapter does not declare. Said on the card, not only here |
| Resource rules reach only the Coverage screen | M7 | Which is where resource ids exist. They never change an allocation — a name is evidence of a convention, not of who pays — and grouping cost by resource id would be 14-day-limited on AWS and enormous in cardinality anywhere |
| Commitment waste is apportioned by a proxy | M7 | List minus effective is every discount, not only the committed kind. A per-owner commitment-coverage figure needs a dimension Cost Explorer does not expose. Labelled on the card, and it changes no allocation figure |
| The digest costs about four times what it did | M9 | Tag coverage is one Cost Explorer query per required tag and the commitment report adds coverage and utilization calls, taking a run from roughly two billed requests to roughly eight. That is the price of the two surfaces agreeing; on a weekly schedule it is a few dollars a year |
| Zero-savings recommendations are dropped, including real ones | M8 | `estimatedMonthlySavings <= 0` is filtered as noise. Account 571279452153 returns four ECS services where Compute Optimizer recommends halving 512 vCPU/1024 MB to 256/512 and prices the saving at **$0** — so four genuine rightsizings are absent, and the resource count excludes them. Understatement, not error; the alternative is $0 rows on a page about saving money |
| **No audit of who read what** | M10, unbuilt | `currentPrincipal()` now returns a person, so the question is answerable — nothing records it. Needs a sink, and the storage decision behind it was taken on 2026-08-20: deferred, with the engine argument settled (§7) |
| Sessions cannot be revoked individually | M10, by design | The session is a signed cookie, not a row (ADR-0009). Removing someone at the IdP stops a *new* session; the one in their browser lives out its TTL. Levers are `FINOPS_SESSION_TTL_HOURS` and rotating the signing secret, which signs everyone out |
| Per-team scoping | M10, deferred | Every viewer sees every team's costs. A filter on every query in the product, and one that fails open shows one team another's bill while looking correct |
| `getMeta` reports the currency last *observed*, not the account's | — | Every screen formats with it. A process that serves `getMeta` before any cost query still answers USD. Cost Explorer only reports a unit alongside an amount, and `getMeta` makes no billable call |
| **Connections are env-var only** | see §5 | Adding an account needs a redeploy |
| No importer for any specific CMDB schema | M7, partial | The mapping format takes a CSV, which is what a CMDB exports — but the columns have to be renamed by hand |
| Digest email, and per-team routing | M9, partial | One digest, one https webhook. Email needs a transport and credentials; routing by owner needs a destination per entity, which is a second config surface |
| Digest delivery is at-most-once, with no retry | M9 | A scheduler that retries is the right place for it, and that needs no state here |
| Metric `unit` and `label` are rendered as written | — | They come from the operator's CSV, so the dictionary cannot translate them: the seeded demo shows "order 1건당 비용" on a Korean page. Documented in `.env.example` as "write them in the language your team reads" |
| Resource-level detail beyond 14 days | M3 | Coverage screen reports it as unavailable rather than empty |
| Elasticity metrics | — | Only a seed-generator parameter, no screen |
| No published container image | — | Users build it themselves; no registry, no tags, no SBOM |
| MCP tool descriptions are English-only | — | The UI is translated; the agent-facing surface is not |
| Locale is not in the URL | — | A shared link cannot force a language (deliberate — see i18n/locales.ts) |
| AWS deploy templates never deployed | — | `cfn-lint` passes; the trust policies are unexercised |
| Reservations are listed for one region only | — | An estate with RIs in several regions under-reports. Savings Plans are global and unaffected |
| RDS deep-dive (single-service cost decomposition) | — | The reference report has one; here that question belongs to Explorer |
| Reservation utilization is missing from AWS figures | — | Cost Explorer returns `UtilizationsByTime: []` for this account. Named on screen; the real saving is higher than shown |

---

## 4. Access control

A default deployment of this dashboard publishes an organization's cloud spend to
whoever can reach it, and looks entirely normal while doing it. On Vercel that
means the internet: Deployment Protection covers preview URLs on every plan but
leaves the **production domain publicly accessible on Hobby**.

**Shipped (M10): single sign-on.** OIDC authorization code + PKCE against the
organization's IdP, with the session as a signed cookie and two roles — `viewer`
reads every screen, `admin` may additionally change what the deployment points
at. Verified end to end against a local issuer: PKCE checked by the IdP, forged
`state` refused, replayed code refused, tampered session bounced to login. Set
`FINOPS_OIDC_ISSUER`, `_CLIENT_ID`, `_CLIENT_SECRET` and `FINOPS_SESSION_SECRET`
together — setting **some** of them denies every request with a 503 naming the
missing one, because a half-configured gate is not a gate. See
[docs/authentication.md](docs/authentication.md) and
[ADR-0009](docs/adr/0009-authentication.md).

The role split is on mutation, not sensitivity. A FinOps tool that hides spend
from the engineers producing it has defeated its own argument; what needs
restricting is repointing the deployment. `admin` therefore gates nothing that
ships yet — the role is assigned before the screen that needs it, rather than a
settings UI arriving and needing a role invented under time pressure.

**Shipped: Basic auth**, now with a second job. `middleware.ts` gates every route
including `/api/mcp` when `FINOPS_BASIC_AUTH_USER` and `FINOPS_BASIC_AUTH_PASSWORD`
are set. Alone it is the whole gate — one shared password, no identity, and worth
having because the distance between "deployed" and "authenticated" should not be
a milestone. Configured *alongside* OIDC it becomes the non-browser path: an MCP
client and the `/api/digest` scheduler cannot complete a redirect flow. An
operator who wants SSO to be the only way in does not set it, and accepts that
those two stop working.

An ungated production deployment serving **live** data warns on the Overview
(`lib/exposure.ts`), on any host. Seed mode does not warn: there is no bill to
disclose, and a warning that fires when nothing is at stake trains people to
ignore it. `FINOPS_AUTH_MODE=external` or `public` are the two ways to say "this
is deliberate", both explicit and recorded in the environment. `readAuthMode`
derives the mode from the variables the middleware actually reads, so it cannot
report a broken deployment as a protected one — a half-configured gate reads
`misconfigured`, not `builtin`.

**Not shipped: audit.** There are now users and roles, and `currentPrincipal()`
returns somebody — so "who read the bill" is answerable. Nothing records it. That
needs a sink, and a sink is storage.

**This no longer blocks a settings UI on identity** (§5). It is now blocked only
on storage, which [ADR-0006](docs/adr/0006-connection-configuration.md) always
said was the smaller of the two problems.

---

## 5. Why connections are environment variables

`readAwsConfig()` reads `FINOPS_AWS_HUB_ROLE_ARN` and `FINOPS_AWS_ACCOUNTS` at
startup, and `readAzureConfig()` reads four more. There is no UI to add an
account, and adding one requires editing environment variables and redeploying.

One qualification since Azure landed: env-var configuration is no longer
secret-free. A role ARN is useless without the identity permitted to assume it;
`FINOPS_AZURE_CLIENT_SECRET` is a password. The argument below still holds for
the AWS path and holds less well for the Azure one, which is the honest reading.

This is a **direct consequence of having no database**. Writable configuration
needs somewhere to persist, and M2 deliberately has no store — Vercel functions
have no persistent filesystem, and the cache is not a database.

It is not purely a limitation. Env-var config is auditable, cannot be changed by
whoever reaches the URL, and survives a lost database. It held no secrets at all
until Azure, and holds one now. The cost is that it is not self-service.

Options are compared in [ADR-0006](docs/adr/0006-connection-configuration.md).
Short version: the hub role should stay a deploy-time environment variable (it is
the trust anchor), and member accounts could move to a store once there is
authentication to protect the screen that edits them.

---

## 6. Environment specifics

- **AWS account 571279452153**, region `ap-northeast-2` (Cost Explorer itself is
  pinned to `us-east-1` by the adapter — it exists nowhere else).
- Docker 29.2.1 available locally. Image sizes: ~379 MB seeded, ~311 MB without.
- Local credentials are an IAM **user**, `bokeum.eom@bepsolar.com`, with
  **AdministratorAccess** and static access keys in `~/.aws/credentials`. The
  dashboard will happily use it. It should not: see `docs/aws-setup.md` for the
  read-only profile, which needs about two minutes.
- `~/.aws` also has `old` and `yang` profiles.
- Node 24, Bun 1.2.5. TypeScript pinned to 6.x because `typescript-eslint` does
  not support the TS 7 Go compiler yet, and the boundary rule matters more than a
  faster typechecker.
- `eslint-config-next` is deliberately absent — it pulls an `eslint-plugin-react`
  build that crashes on ESLint 10. `next build` still runs those checks.

---

## 7. Next action, and why

**M4 shipped its commitments half.** The 2026-09-08 expiry in account
571279452153 has a screen, an MCP tool, and an Overview tile counting down to it.
Rate optimization is genuinely covered. The other half of what M4 promised —
right-sizing, idle and unattached resources, recommendation lifecycle — was never
built, and §1 called the whole milestone done until 2026-08-19. Those rows are in
§3 now.

**M8 shipped (2026-08-19), minus the lifecycle.** Workload optimization was
scoped into M4, never built, and reported as done until `fc57923`. It is built
now: one free API, read from the management account, covering the organization.
The acknowledge/snooze/dismiss lifecycle is the one remaining thing in this
project that genuinely needs a writable store, and it is in §3 rather than
implied.

**M8's live path was verified on 2026-08-20** and the figures are in §2. Two §3
rows closed with it — the Hub was already enrolled, and the adapter had never
been pointed at an enrolled account. It found one defect the mocks could not
(§9, the quick-wins caption) and one understatement that is now a §3 row.

**M9 shipped (2026-08-19), and needed no database.** The note that it required
the project's first writable state was wrong: a digest for a named period is a
pure function of that period, so the schedule is the only state. `/api/digest`
returns 404 without a secret, takes its destination from the environment and
never from the request, and sends nothing at all if the read fails.

**M7 shipped its tag half (2026-08-19).** Effective-dated tag → entity →
department, with the rename and reorg cases both tested and both visible in the
seeded demo. Account rules exist in the resolver and reach no screen; resource-id
patterns and commitment-benefit redistribution are unbuilt and are in §3.

**M10 shipped (2026-08-19).** Authentication was the fourth open choice in the
list below and the counter-argument said it should be first, because §4 was a
live exposure rather than a future cost. It is built: single sign-on, viewer and
admin, and a stateless session that needed no database after all. What it does
not do is recorded in §3 — no audit sink, no per-team scoping, and no individual
session revocation.

**Phase 0 is done (2026-08-19).** Three defects that only appear at a larger
estate than this was verified against: the API budget ratcheting shut on
long-lived hosts, the adapter never reading currency, and a flat cache TTL on
immutable periods. All three are in §9. Multi-account documentation now leads
with the payer-account read, because listing member accounts multiplies every
query and the docs previously presented that as the way to do it.

**M5 shipped, minus elasticity (2026-08-19).** Cost per unit is charted against
spend, volume comes from a CSV that the seeded demo also writes so the demo runs
the real ingestion path, and short periods are marked rather than divided.
Elasticity needs hourly cost and stays in §3.

**Storage stays deferred (decided 2026-08-20), and the question is now sharper.**
ADR-0003 left Turso-vs-Neon open "until real data volumes", scoped to M3's bulk
plane. The writes that are actually blocked are not that: the M8 lifecycle is
hundreds of small rows and the M10 audit sink is short append-only events. So the
volume question is answered, and it does not decide anything — **three deploy
targets** do. libSQL runs `file:` where the filesystem persists (Docker, ECS,
EC2) and `libsql://` only where it does not (Vercel), which keeps one SQL dialect
and keeps `docker run` needing no account; Neon adds a second dialect to a
codebase whose seed store is SQLite, and makes a self-hoster run Postgres to get
a feature. The recommendation when this is picked up is libSQL behind an
*optional* store, with the M8 lifecycle as the first consumer — unconfigured, the
feature says so, the way an unenrolled Hub and a half-configured gate already do.
Deferring costs little: `CostStore` exists for exactly this.

**Everything that does not need a database shipped on 2026-08-20.** The list
below was seven open choices and one deferral; it is one deferral now.

1. ~~**Overview redesign**~~ — shipped, as one third of what it said. The other
   two thirds were already delivered: the waterfall is the contribution card on
   `/changes`, and the small-multiples argument had its own line below.
2. ~~**M7's remainder**~~ — **shipped.** Account rules reach the Allocation
   screen as a fourth grouping, resource-id globs reach the Coverage screen
   beside untagged resources, and commitment waste is charged to whoever the
   commitment paid for. §3 records what each of the three does *not* do.
3. ~~**M5 elasticity**~~ — **shipped, and not the way this line said.** It
   claimed elasticity needs hourly cost. Part of it does — whether the fleet
   scales down at night is a question about hours — and that part is still
   unbuilt and now says so on the screen. The rest needs nothing new: regressing
   cost against volume across the days already queried says how much of the bill
   is there whether or not anybody uses the product, which is the number the
   tool could not produce before.
4. ~~**M6 Azure adapter**~~ — **shipped, with the conformance suite first.** The
   suite is the deliverable: `CostProvider` had promised one since it was
   written, and until it existed "the interface is provider-neutral" and "the
   interface describes AWS" were indistinguishable. AWS passed all fourteen
   tests unchanged. Azure passes them too, against a stub, and has never touched
   a tenant — §3 and [ADR-0010](docs/adr/0010-a-second-provider-and-the-contract-between-them.md).
5. ~~**Authentication**~~ — shipped as M10.
6. ~~**Top-5 small multiples**~~ — **shipped as a second encoding rather than a
   replacement.** This line said "separate panels on a shared axis", and a
   shared axis would not have fixed anything: a $200 service drawn on a $9,000
   axis is a flat line whether or not it has a panel to itself. Each panel is
   scaled to its own peak and prints it.
7. ~~**The digest adopting the findings layer**~~ — **shipped.** One floor, one
   ranking, one answer to "does this week need attention", on the screen and in
   the webhook, from the same function.
8. **Storage-dependent work** — M8 lifecycle, M10 audit. The only thing left,
   deferred above rather than dropped, and the recommendation when it is picked
   up is libSQL behind an optional store with the M8 lifecycle as the first
   consumer.

**What to do next, if anything.** Nothing on this list is unblocked except item
8, and item 8 was deliberately deferred with the reasoning above. The most
valuable work that is *not* on the list, in the order I would take it:

- **Point the Azure adapter at a real tenant.** Everything else here has been
  verified against account 571279452153 and found defects that mocks could not.
  This has not, and §3 says so in four rows.
- **A cross-provider currency policy**, which is what a genuine multi-cloud view
  needs and a schema cannot supply.
- **The `unmapped` finding** (§3) — the Overview counts untagged cost and not
  cost tagged with a value the org chart does not know, which is the larger
  number on the seeded estate.

**Counter-argument, now settled:** §4 was a live exposure rather than a future
cost, and it came first. What remains of it is narrower — an unconfigured
deployment is still open, and the exposure banner is still the only thing that
says so.

Self-hosting changes that balance but does not remove it. A container behind a
VPN or an internal load balancer is genuinely lower-risk than a public Vercel
domain, and `FINOPS_AUTH_MODE=external` now lets an operator say so. There are
users and roles now; what is still missing is audit — so a settings UI is no
longer blocked on identity, only on the storage that an audit sink also needs.

---

## 8. Decisions on record

| ADR | Decision |
| --- | --- |
| [0001](docs/adr/0001-focus-as-the-canonical-model.md) | FOCUS is the only internal cost schema |
| [0002](docs/adr/0002-effective-cost-as-the-default-metric.md) | Effective (net amortized) cost is the default metric |
| [0003](docs/adr/0003-sqlite-now-libsql-later.md) | SQLite for seed, libSQL when writes matter |
| [0004](docs/adr/0004-read-only-credentials-via-oidc.md) | Read-only access, federated not stored |
| [0005](docs/adr/0005-bulk-plane-query-engine.md) | Bulk-plane engine deferred; Athena costs the read-only guarantee |
| [0006](docs/adr/0006-connection-configuration.md) | Connections stay env vars; auth precedes any settings UI |
| [0007](docs/adr/0007-portable-deployment.md) | Hosting is configuration, not architecture; credentials branch on the host |
| [0008](docs/adr/0008-commitments-and-the-permissions-they-cost.md) | Commitments on FOCUS 1.4 vocabulary; three `Describe*` actions added |
| [0009](docs/adr/0009-authentication.md) | OIDC in the app, not a trusted proxy header; session is a signed cookie; two roles split on mutation |
| [0010](docs/adr/0010-a-second-provider-and-the-contract-between-them.md) | The provider contract is a test suite, not a type; one provider at a time, never merged |

Open questions live in [PLAN.md §12](PLAN.md).

---

## 9. Findings log

Things that were wrong and are worth not rediscovering. Each was caught by
running something rather than by reading it.

| Finding | Why it mattered |
| --- | --- |
| The architectural boundary lint rule matched nothing | No import resolver, so `@finops/*` aliases never mapped to elements. Every cross-boundary import passed while looking enforced. Now covered by `lib/boundaries.test.ts`. |
| `budgets:DescribeBudgets` is not an IAM action | An API name that reads exactly like a legitimate `Describe*`, so the repo's verb check passed it. `cfn-lint` catches it; a verb-shaped guard cannot know which verbs exist. It was in all three templates. |
| Trust policy used `!Sub` on a CloudFormation map key | Parses locally, fails at deploy. The Vercel condition keys embed the team slug, so the whole document must be `!Sub`'d as a string. |
| Amounts under a dollar rendered as `$0` | The API spend meter read zero while it was charging. Seeded data is uniformly large and never surfaced it. |
| `-$0` and `-0.0%` when list equals billed cost | Also only appeared against real data. |
| The 65 MB seed shipped to every function even in AWS mode | Traced by `/**`, read by nothing. Dead weight on cold starts and the 250 MB ceiling. |
| PLAN.md described the allocation mapping layer in the present tense | It does not exist; `allocate()` groups on the raw tag. The caveat is now on the Allocation screen itself, not only in a document. |
| Pointing the dashboard at a live account cost real money | ~$0.30 of Cost Explorer requests, unplanned. Check `aws sts get-caller-identity` before enabling the AWS path. |
| The dashboard shipped with no access control at all | Nothing in the product mentioned it, and Vercel leaves production public below Pro. Found by asking what a settings UI would need, not by reviewing security. |
| A provider-configured `next build` had never succeeded | Six of seven screens were prerendered, so the build called Cost Explorer. Invisible because CI only ever built in seed mode and the live path was only ever exercised with `dev`. Found by building the container. |
| `/budgets` and `/anomalies` were statically exported | Take no search params, so Next froze them at build time. On Vercel that reads as aggressive caching; in a long-lived container it means serving the anomalies that existed when the image was built. |
| The hub role always took the Vercel OIDC path | A container setting `FINOPS_AWS_HUB_ROLE_ARN` — the natural thing for multi-account — failed looking for a token that host never issues, and the error said nothing about why. Every test passed, because none ran off Vercel. |
| The exposure warning keyed on `VERCEL_ENV` | So the one guard against publishing a cloud bill was inert on exactly the hosts where the port is most likely to be open. |
| Connections claimed "OIDC federation" everywhere | True on one host of four, printed on the screen people open when credentials are not working. |
| Korean rendered heavier than English | The font stack named no Korean face, so the browser substituted one per glyph — and that face lacks the 620–660 weights the design uses, which get rounded to bold. Every heading gained weight at once, which reads as the screen going dark rather than as a font substitution. |
| Segmented controls broke mid-word in Korean | `flex: 1` squeezed them until "어둡게" wrapped to "어둡 / 게". Korean also defaults to breaking at any syllable, so labels split inside words — `word-break: keep-all` restores word boundaries. |
| The commitment gap notice stayed English on a Korean page | The provider returned prose instead of a code. It was the one paragraph explaining why the numbers below are incomplete — the worst thing on the screen to leave unreadable. Same fix as `checkExposure`: return the fact, render the language. |
| The two commitment losses used near-identical pinks | `validate_palette.js` scored ΔE 13.2 for normal vision, below the 15 floor — on the one chart whose entire point is that the two quantities are different and call for opposite actions. Replaced with a pair that clears every check in both themes. |
| The longest range 500'd against a live account | Cost Explorer refuses a long range that does not start on the 1st. The seeded store accepts any date, so every test passed. Monthly ranges snap to month boundaries now — which also removes the partial first bucket that made month one look cheap. |
| The change page defaulted to a part-month | The last bucket ends today, so the default view headlined "−46.9%" against a month that was eighteen days old. Not a misleading bar — a misleading *page*, since the waterfall and both driver tables inherited the period. |
| A missing comparison took down the whole Overview | The prior window of a 12-month range is 24 months back and Cost Explorer keeps 13. Losing one figure blanked the dashboard; it degrades to "no comparison" now. |
| The merge step could not represent 100% utilization | It reconstructed denominators by inverting ratios — `unused / (1 - 1)` — so a *fully-used* Savings Plan reported no commitment at all, with a blank utilization beside $318 of real savings. The seeded estate never reaches 100%, so only live data hit it. Ratios cannot be merged; the amounts they came from can. |
| RDS reservations were priced at $0/month | No Upfront reports `UsagePrice: 0.0` and puts the rate in `RecurringCharges`. Every reservation in the real account priced as free, and the expiry screen would have announced that $0 of cover was about to end. |
| The reservation-gap check accepted coverage as proof of utilization | The account returns reservation *coverage* and an empty *utilization*, so an "either" check passed and the missing savings stayed hidden behind labels claiming to include them. |
| The impact averaged the whole window | Savings ramped $90 → $318/month over the year. Averaging twelve months answered a question about a company that no longer exists, and understated the exposure by a factor of five. |
| `HubRoleArn` rejected the ARN its own docs produce | `get-caller-identity` returns a `user/` ARN; the pattern required `role/`. The section that exists to stop people running as administrator failed at step one. `cfn-lint` cannot see this — the template was valid, only the template *and the documentation together* were wrong. |
| Expiry impact used portfolio-wide savings | Three commitments worth $1,528/month of a $2,438/month book reported a $19,556/month exposure — off by 16×, confidently, with nothing failing. Attribution has to be proportional or it is not attribution. |
| The monthly rate divided by period count | A 30-day range at monthly grain has one or two *partial* buckets, so the same portfolio reported $643/month on the page and $9,637/month over MCP. Rates come from elapsed days now. |
| The seed's commitment inventory contradicted its own charge rows | Real-account figures ($1,106/month) copied into a dataset with thirty times the spend. Every number individually plausible, the ratio between them nonsense. The inventory is derived from the generated charges now. |
| `toProviderError` re-wrapped an already-classified error | A `budget_exceeded` refusal came back as a generic `upstream` failure — "AWS is broken" instead of "this deployment declined to spend". Found by a test asserting the kind, not by reading the code. |
| Rendered "vs the previous 30 30 days" | The sentence interpolated the count and was also handed a unit string that already contained it. Both arguments were correctly-typed strings, so nothing failed — found by reading the page in a browser. |
| The read-only IAM checker flagged `aws:SourceAccount` | A condition key, not an action. Same class of error as the `ce:` regression, in the opposite direction: over-matching instead of under-matching. Fixed by namespace, not by allowlisting one string. |
| Budgets were the only finding source that could emit a line per row | Six over or forecast over on the seeded estate, three clearing the floor — so a summary of eleven items spent three of them saying the same thing about different teams, directly above a Budgets section listing all six. Only visible by rendering it; the live account has no budgets configured at all. |
| The Korean digest headlined "Effective cost" | The FOCUS column's English name rather than the dictionary. Every figure translated except the one saying what they are. Found by writing a test that paired a Korean dictionary with English formatters — the test was wrong, and the defect beside it was real. |
| The commitments page chose its gap sentence with a ternary | Every code it did not name fell through to the reservation-utilization paragraph. Adding a third gap for Azure would have explained itself as the wrong thing while typechecking perfectly. It is a `Record` over the union now, so a fourth code fails to compile until it has something to say. |
| A conformance test that describes the first implementation proves nothing | The suite was written against `CostProvider` before Azure existed, and AWS passed all fourteen unchanged — which is the only evidence available that it describes an adapter rather than describing AWS. Deliberately breaking the AWS group keys fails exactly one test, and the right one. |
| An existing test used `resource` as its example of an unknown match kind | It became a known kind, so the test kept passing while testing nothing. A test whose subject quietly becomes valid is worse than a deleted one, because the suite still counts it. |
| Least squares through unrelated numbers is confident and wrong | On deliberately noise-shaped data the elasticity fit returns −0.52 and a $7,562 always-on floor, to four decimal places. Every figure on a FinOps screen is believed by default, so the fit is checked before any posture is named. |
| Small multiples on a shared axis fix nothing | The plan said "separate panels on a shared axis". A $200 service drawn on a $9,000 axis is a flat line whether or not it has a panel to itself — separating without rescaling moves the problem rather than solving it. |
| Every dropdown list was invisible in dark mode | `appearance: none` takes a `<select>` out of native widget rendering, and Chromium then paints the popup with the element's own background — which was `none`, i.e. transparent, i.e. white — under `color: var(--ink)`, which is also white. `color-scheme: dark` on the root does not rescue it; it only sets the UA default an explicit background overrides. Closed, the control looked perfect; the bug only existed while the list was open, which no screenshot captures. |
| Monthly windows always ended in a stub | Billing data ends today, so a monthly range anchored on the dataset end put a month-to-date bucket beside complete ones. On the 18th, August held eighteen days and drew as a collapse. Every month-over-month figure inherited it — and the change page's *comparison* became "16 Aug → 17 Aug", which is arithmetically correct and useless. Monthly ranges stop at the last finished month now; month-to-date lives on the daily presets, where a short final bar is expected. |
| Rolling monthly presets counted days, not months | "Last 12 months" was 365 days back from today, so it started mid-month and had a partial bucket at *each* end. Counted in calendar months it cannot. |
| The default range was daily | Every headline on this dashboard is a month-over-month statement, and the default view could not express one. Now six complete months — six rather than twelve because the Overview compares against the preceding window of equal length and Cost Explorer keeps thirteen months, so a twelve-month default would silently cost the page its delta. |
| Anomaly markers never drew on a monthly axis | Keyed on `2026-07-14` against buckets named `2026-07`. The subtitle counted the anomalies and promised vertical rules the chart could not draw. Invisible while the default grain was daily, where the keys happened to match. |
| The Overview drew the same bars twice | A line "trend" card and a stacked "monthly cost trend" card, from one query, on one page — inviting the reading that they measure different things. One card with a 합계만 / 서비스별 분해 switch, as in the reference. |
| The waterfall could not show a 1.8% month | It has to anchor its axis on the opening and closing totals, so every step drew as a sliver against two full-height columns — reconciling, correct, unreadable. Replaced with zero-centred diverging bars; the anchors are stated as figures above the chart, where they cost no vertical range. |
| The AWS adapter dropped query filters on the floor | `FocusQuery.filters` is validated by the schema and honoured by the SQLite store; the Cost Explorer adapter never read it. A filtered question returned unfiltered totals — no error, no clue, and *seed mode filtered correctly*, so the demo proved a feature that production did not have. Found by needing it: the commitment deep dive is the first screen to filter anything. |
| "Key changes" diffed the current top eight against the entire prior window | Two errors in one subtraction. A service that stopped fell out of the current top eight, so the largest kind of decrease there is never appeared at all; and anything surviving only in the folded tail diffed against its own full prior figure, inventing a drop that never happened. Both sides are unfolded now. It cost nothing — the provider applies its limit after the response is merged, so asking without one is the same request. |
| Its title said "전월 대비" for a six-month comparison | The subtitle underneath said "the preceding window of equal length", correctly. Two labels on one card disagreeing about what the number means. |
| Bars carried no value labels | The axis gives a bar's *magnitude*; it does not give the figure, and "what did July cost" is what the chart is opened for. Reading it off a gridline is an estimate the data does not need to be. Missed once already: "비용 라벨링 4자리" was read as an axis problem, and the axis — which was also wrong — got fixed instead. |
| Forcing the last axis label collided with the strided one before it | Labels were counted from the left and the final one drawn unconditionally, so any count that was not a multiple of the stride put two labels in adjacent slots — "$197 $175" at the end of every 30-day view. The reference report has the same bug. Counting the stride from the right puts the last slot on the grid by construction. |
| One axis carried three units and two decimal counts | `$1만 · $7.5천 · $5천 · $2.5천 · $0`. The compact formatter picks its unit per value, which is right for a single figure in prose and wrong for five labels whose entire job is being compared. The unit is chosen once from the axis maximum now. |
| Number formatters were cached by locale and currency, not by options | Three caches, one per option set — and the axis formatter asked the compact cache for *fixed* one-decimal output and got back the general formatter, built with *maximum* one decimal. `$1M` where `$1.0M` was requested. Caught by a test written for the new formatter, which failed for a reason that had nothing to do with it. |
| Equal-height cards were "fixed" into ragged ones | Letting each card in a two-column row hug its content left the page background showing beside the taller one, which reads as a broken row. The answer was to size the chart to the list it sits next to, not to let the cards diverge. |
| "분석 대상" rendered one character per line | Korean breaks at any syllable by default, so a label squeezed into a narrow flex slot became a four-row column of glyphs rather than wrapping or overflowing. Same root cause as the segmented controls, in a place `word-break: keep-all` on the page did not reach. |
| The deep-dive section named itself after the largest service | Which against the real account is CloudWatch — not eligible for a Savings Plan at all, under a heading reading "commitment deep dive". The reference report says "RDS · 약정 심층 분석" because RDS was that estate's driver; that is a fact about the estate, not something a heading can derive. |
| Chart chrome was hardcoded English | "Table view", "Period", "Total", "No charges in this period" sat inside client components that already had the dictionary in scope. Visible on every Korean screen, in the disclosure that exists so the numbers are reachable without colour. |
| The API budget was a one-way ratchet on any long-lived host | `createApiBudget` counted for the life of the process and `lib/source.ts` holds the source in a module singleton. On Vercel that is invisible — instances recycle, so it behaves as the per-render guard it was designed as. On ECS one task reached $2, then refused every live query until somebody restarted it, with nothing logged and the budget named as the cause. Same class as the hub-role bug: the code was correct for the host it was tested on. It rolls on a 24h window now. |
| The adapter never read the currency Cost Explorer returned | `currency: 'USD'`, hardcoded, while `Unit` sat unread in every response cell. Every screen formats with what the source reports, so a KRW account rendered ₩1,000,000 as "$1,000,000" — wrong by three orders of magnitude, with nothing on screen to suggest it. Invisible because every account this was ever pointed at bills in USD. |
| Merging accounts summed across currencies and labelled it with the first one | `results[0]?.currency` on a fan-out. A KRW subsidiary merged with a USD parent produced a figure that was neither, under one of their symbols. It refuses now: there is no FX rate here and inventing one puts a made-up number where a real one is expected. |
| Every answer was cached for three hours, including ones that cannot change | A closed billing period is immutable, and the queries reaching furthest back are also the widest — the six-month default Overview, year-over-year comparisons. They were paying $0.01 a request to re-derive June, eight times a day, forever. TTL is tiered by how settled the period is now. The cache is the primary cost control, so a flat TTL was the largest avoidable line in the bill. |

| A unit rate formatted as a bill rounded away to nothing | Cost per order is $0.4356 and cost per request is sub-thousandth; `formatCurrency` snaps anything under half a cent to zero and writes whole dollars above ten. The headline read "$0.01" and the chart axis drew five ticks all reading "$0". Every money formatter here is deliberately tuned for bill-sized figures — correct, and exactly wrong two orders of magnitude down. Unit economics is the first screen whose numbers live there, and the only way to see it was to render the page. |

| Two different gaps shared one bucket | Untagged cost and cost tagged with a value the org chart does not know both landed in "unallocated". They need opposite fixes — tag a resource, versus update a mapping — and one number for both says neither. The seeded estate has $189,403 of the first and $548,237 of the second, which is not a rounding difference. |

| A month was compared against "the 31 days before it" | Which is one day of May plus all of June — a window nobody has a name for and nobody would recognise in a report. The seeded July digest read +6.5%; against June it is +9.8%. Months are not the same length, so a period has to name its own comparison rather than subtracting its own duration. Found by reading the rendered digest, not the code. |
| The quietest week still listed three movers | $66, $57 and $41 against a $59,533 bill. Top-three is a rank, not a filter, so a flat week produces a confident-looking breakdown of noise — which is how a digest teaches its readers to skim past it. A mover now has to clear a share of the period total. |

| Quick wins ranked by effort tier before savings | Which put a $10 very-low-effort item above a $5,000 low-effort one. Effort is the filter, not the sort: everything past the filter is already quick, and among quick things the useful order is what they are worth. The seeded page listed ten Delete rows before the change and a mix of Delete, Stop and Rightsize after it. |
| The same IAM block, pasted into two templates at two indentations | `cfn-lint` refused the second file outright. The templates nest their policy statements differently, and a patch written against one is not valid in the other — which is the entire reason that check runs on every file rather than on a representative one. |
| The run rate divided by the rows that came back | `total / trend.rows.length` on a page where both sources drop empty buckets — the store by `GROUP BY`, the Cost Explorer adapter explicitly at `adapter.ts:299`. A 30-day range with 22 charged days overstated the rate by more than a third, and the two sentences naming the window understated it by the same days. §9 already had this error once, as "the monthly rate divided by period count"; this was the same mistake in a different place, predating the work that found it. Found by asking a subagent whether a card's sentence and its own materiality floor describe the same window, and saying I did not know the answer. |
| A basis-aware floor under a basis-blind sort | Half the fix is worse than none: the floor was deliberately made range-invariant so a monthly rate could not be judged against six months of spend, and then the sort put both weights on one axis anyway. The same account reordered itself when the date picker moved. Only the sort key converts now; `weight` still renders in the basis it arrived in, because a cliff costing $2,438/month is not a $14,628 fact. |
| A test named for the floor that never reached it | "is empty when nothing clears its floor" passed identically before and after four producers were added, which is what gave it away: every producer returns early on missing input, so nothing was ever filtered. It guards something real and now says what. Its replacement was checked by mutation — replacing the filter with `weight >= 0` fails exactly the tests that claim to test it. |
| Two drivers, one sentence, no way to tell them apart | The card shows the largest rise and the largest fall together, and the share each carries is a *contribution* and therefore always positive. Both lines read "accounts for N% of that movement, $X". Typechecked, rendered, and meaningless. Only visible by printing all thirteen sentences in both languages and reading them. |
| A finding that claimed a percentage and weighed nothing | Cost per unit is the one weight that is derived — a per-unit delta times the units it applied to — and both factors can vanish. Zero volume leaves `change` at 12.5% and `weight` at exactly zero. The floor hides it whenever the period has spend and does not when the total is zero, which is the empty account where it would be the only thing on the page. |
| The quick-wins caption still described the sort that was rejected | The row above this one records changing that sort from effort-first to savings-first. `quickWins()` was changed; the sentence under the card heading was not, in either dictionary — it still read "Ranked by effort before savings on purpose", and carried the justification for the behaviour that had just been removed. Against the live account the list reads $157 → $3.66 → $0.14 while the caption claims it is ordered by effort. Nothing failed: the copy is a string, the sort is a comparator, and no test relates them. Found by rendering the page against a real account and reading the card, which is also the only way it could have been. |

**Found by reading, not by running.** The five above came from checking this
codebase against two outside accounts of FinOps practice — [우아한형제들](https://techblog.woowahan.com/22855/)
and the [FinOps Framework](https://www.flexera.com/blog/finops/what-is-finops/) —
and then asking what would happen at ten times the estate it was verified
against. That is a different net from the one above it, and it caught things
running the dashboard against a single healthy USD account never would.

---

## 10. Updating this file

Update it in the same commit as the change it describes. Specifically:

- A milestone closes → move it in §1 and §2, and remove its row from §3.
- A gap opens or closes → §3, and §4 or §5 if it is one of those.
- Something was wrong and running it proved so → §9, with why it was invisible.
- The next action changes → §7, with the reasoning, not just the conclusion.

If §3 ever gets shorter without the code getting longer, something is being
quietly dropped rather than delivered.
