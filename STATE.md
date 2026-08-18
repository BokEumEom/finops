# Project state

Continuity file. Read this first when picking the project back up — it records
what is true right now, what is deliberately unbuilt, and what the next move is.

Keep it honest even when that is unflattering: the value of this file is that it
can be trusted without re-reading the code. Update it whenever a milestone
closes, a decision changes, or a known gap opens or closes.

**Last updated:** 2026-08-18 · commit `778c306`+

---

## 1. Snapshot

| | |
| --- | --- |
| **Milestones done** | M0 foundation · M1 seeded screens · M2 AWS live plane |
| **Next up** | M4 commitments (only item with a real deadline — see §7) |
| **Deploy target** | Vercel. GitHub → auto-deploy, owned by @bokeum |
| **Tests** | 70 passing across 8 files |
| **Source** | 57 files, 8 test files |
| **Checks** | `bun run check` = typecheck + lint (incl. boundary policy) + read-only IAM assertion + tests |

### Run it

```bash
bun install
bun run dev                          # seeded data, no cloud account needed
FINOPS_AWS_ENABLED=true bun run dev  # live AWS via the local credential chain
bun run check                        # everything CI runs, minus cfn-lint
```

---

## 2. What is built and verified

- **Seven screens** — Overview, Explorer, Allocation, Coverage, Budgets,
  Anomalies, Connections. All render from either source.
- **Two interchangeable data sources** behind one `CostSource` contract:
  a seeded 111,162-row FOCUS dataset, and live AWS Cost Explorer.
- **AWS adapter** — Cost Explorer → FOCUS. `NetAmortizedCost` → `EffectiveCost`.
  Capabilities declare the 14-day resource window and two-dimension group-by
  ceiling and *refuse* requests past them rather than truncating silently.
- **Credentials** — Vercel OIDC → `AssumeRoleWithWebIdentity` → cross-account
  `AssumeRole` + `ExternalId`. No access-key variable is read; a test asserts it.
- **API budget** — Cost Explorer bills per *paginated* request, so pages are
  charged individually and pagination stops at a ceiling instead of running away.
- **Cache** — three-hour TTL on the live source. This is why M2 needs no database.
- **MCP server** at `/api/mcp` — 8 provider-agnostic tools, 2 resources, 2 prompts.
- **Deploy templates** — CloudFormation (hub + member roles), Terraform module,
  both clean under `cfn-lint` / `terraform validate`.
- **CI** — `.github/workflows/ci.yml`: check, build, cfn-lint, terraform validate,
  CodeQL.

### Verified against real data, not only mocks

Pointed at account **571279452153** on 2026-08-18: rendered $7,141 effective cost
over 30 days with a real daily trend and six real anomalies. That run cost about
**$0.30** in Cost Explorer requests — which is itself the argument for the cache.

---

## 3. What is NOT built

Stated plainly, because the plan previously described some of this in the present
tense and it read as shipped.

| Gap | Milestone | Consequence today |
| --- | --- | --- |
| No identity, roles, or audit (Basic auth stopgap only) | see §4 | One shared password is not an authorization model |
| **Connections are env-var only** | see §5 | Adding an account needs a redeploy |
| Allocation mapping layer (tag → entity → effective-dated org) | M7 | A team rename silently rewrites history |
| Commitment-benefit redistribution across teams | M7 | Distinct from the shared-cost strategies that ship |
| Unit economics (cost per order / request / revenue) | M5 | The metric practitioners say actually motivates engineers |
| Commitment expiry, SP coverage/utilization, loss structure | M4 | See §7 — this one has a date attached |
| Resource-level detail beyond 14 days | M3 | Coverage screen reports it as unavailable rather than empty |
| `provider-conformance` suite | M6 | Deferred until Azure exists to test against |
| Elasticity metrics | — | Only a seed-generator parameter, no screen |
| Azure adapter | M6 | The extensibility claim is enforced but unproven |

---

## 4. Access control — a stopgap ships, the real thing does not

Vercel Authentication protects preview deployments on every plan, but **the
production domain stays publicly accessible on Hobby** — protecting it requires
Pro or Enterprise. A default deployment of this dashboard publishes an
organization's cloud spend to anyone who finds the URL, and looks entirely normal
while doing it.

**Shipped:** `middleware.ts` gates every route including `/api/mcp` when
`FINOPS_BASIC_AUTH_USER` and `FINOPS_BASIC_AUTH_PASSWORD` are set. Constant-time
comparison, edge-runtime safe, no gate at all when unset so local development and
the seeded demo are unchanged. Verified: 401 without credentials, on a wrong
username, and on a wrong password; 200 with the right pair. An ungated production
deployment shows a warning on the Overview (`lib/exposure.ts`).

**Not shipped:** identity. There are no users, no roles, no sessions, and no audit
of who looked at what. One shared password is not an authorization model.

**This still blocks UI-based connection management** (§5): a settings screen
behind a shared password lets every viewer repoint the dashboard at an account
they control, or read back the `ExternalId`s. See
[ADR-0006](docs/adr/0006-connection-configuration.md).

---

## 5. Why connections are environment variables

`readAwsConfig()` reads `FINOPS_AWS_HUB_ROLE_ARN` and `FINOPS_AWS_ACCOUNTS` at
startup. There is no UI to add an account, and adding one requires editing Vercel
environment variables and redeploying.

This is a **direct consequence of having no database**. Writable configuration
needs somewhere to persist, and M2 deliberately has no store — Vercel functions
have no persistent filesystem, and the cache is not a database.

It is not purely a limitation. Env-var config is auditable, has no secrets at
rest in the application, cannot be changed by whoever reaches the URL, and
survives a lost database. The cost is that it is not self-service.

Options are compared in [ADR-0006](docs/adr/0006-connection-configuration.md).
Short version: the hub role should stay a deploy-time environment variable (it is
the trust anchor), and member accounts could move to a store once there is
authentication to protect the screen that edits them.

---

## 6. Environment specifics

- **AWS account 571279452153**, region `ap-northeast-2` (Cost Explorer itself is
  pinned to `us-east-1` by the adapter — it exists nowhere else).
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

**M4 — commitment expiry and coverage.** It is the only outstanding item with a
real deadline.

The account's own FinOps report shows **four commitments expiring together on
2026-09-08** — a Compute Savings Plan at $1,106/month and three RDS Reserved
Instances at $452/month. If they are not renegotiated, September reverts to
on-demand list pricing at roughly **+$620/month**. The dashboard is silent about
this today, even though the required IAM permissions
(`ce:GetSavingsPlansUtilization`, `ce:GetReservationUtilization`) are already in
the published policy.

The same report shows Savings Plan coverage fell 95% → 64% and that $981 of
unused commitment was paid for over twelve months. Both are computable from
permissions already granted.

Everything else — M5, M7 — can happen at any time. This one has a date.

**Counter-argument worth weighing:** §4 (no authentication) is a live exposure
rather than a future cost. If this deployment is going to be reachable before
September, auth should come first.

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

---

## 10. Updating this file

Update it in the same commit as the change it describes. Specifically:

- A milestone closes → move it in §1 and §2, and remove its row from §3.
- A gap opens or closes → §3, and §4 or §5 if it is one of those.
- Something was wrong and running it proved so → §9, with why it was invisible.
- The next action changes → §7, with the reasoning, not just the conclusion.

If §3 ever gets shorter without the code getting longer, something is being
quietly dropped rather than delivered.
