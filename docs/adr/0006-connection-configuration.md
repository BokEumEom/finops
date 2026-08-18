# ADR-0006: How cloud connections are configured

- **Status:** Accepted for now, with a documented path to change
- **Date:** 2026-08-18

## Context

Today a connection is two environment variables. `FINOPS_AWS_HUB_ROLE_ARN` names
the role the deployment's OIDC token may exchange itself for;
`FINOPS_AWS_ACCOUNTS` is a JSON array of member accounts. Both are read once at
startup. Adding an account means editing Vercel project settings and
redeploying — there is no UI.

That is a fair thing to object to. A FinOps practitioner is often not the person
with deploy access, and "ask an engineer to redeploy" is a poor answer to "add
our new staging account".

## Why it is this way

**It follows from having no database.** Writable configuration needs somewhere to
persist. Vercel functions have no persistent filesystem, the seeded SQLite file
is read-only and excluded from provider-backed builds, and the response cache is
explicitly not a store — it may be empty, it never has to be correct, and losing
it costs a few cents.

So a settings UI is not a small feature. It is a database, plus the migration and
backup story that comes with one.

## The blocker is not storage

**There is no authentication.** No `middleware.ts`, no session, no access check —
every route is public to whoever can reach it. On Vercel, the production domain
stays publicly reachable on the Hobby plan; protecting it needs Pro or higher.

A settings screen on an unauthenticated deployment lets any visitor repoint the
dashboard at an account they control, or read back the `ExternalId`s that guard
cross-account assumption. That is strictly worse than requiring a redeploy.

**Authentication is therefore a prerequisite, not a parallel workstream.**

## What environment variables are actually good at

Worth stating, because the current design is not purely a compromise:

- **Nothing sensitive is at rest in the application.** There is no connections
  table to exfiltrate.
- **Configuration cannot be changed by whoever reaches the URL.** Changing it
  requires deploy access, which is a meaningfully higher bar.
- **It is auditable.** Vercel records who changed an environment variable and
  when; a homegrown settings screen would have to build that.
- **It survives a lost database**, because there isn't one.
- **Validation happens at startup**, so a malformed `roleArn` or a missing
  `externalId` fails before any screen renders.

The cost is real too: no self-service, a redeploy per change, and JSON typed into
a textarea in a web console.

## Options

| | Storage | Self-service | Secrets at rest | Needs auth first |
| --- | --- | --- | --- | --- |
| **A. Environment variables** (today) | none | no | no | no |
| **B. Settings UI + database** | Turso/Neon | yes | ExternalIds | **yes** |
| **C. Hybrid** — hub in env, members in a store | Turso/Neon | partial | ExternalIds | **yes** |
| **D. Config file in the repo** | git | via PR | **ExternalIds in git** | no |
| **E. Write env vars via the Vercel API** | Vercel | yes | needs a Vercel token | **yes** |

**D is rejected outright.** Committing `ExternalId`s to a repository puts the
confused-deputy guard in every clone and every fork.

**E is tempting and Vercel-specific.** It keeps configuration where it already
lives and inherits Vercel's audit trail, but it requires storing a Vercel API
token — a credential strictly more powerful than anything the dashboard currently
holds — and it triggers a redeploy per change anyway.

## Decision

**Stay on A. Revisit as C once authentication exists.**

The hub role ARN should remain a deploy-time environment variable regardless of
what happens to member accounts: it is the trust anchor, changing it changes
which AWS identity the deployment can become, and that decision belongs with
whoever controls the deployment rather than with whoever can log into the UI.

Member accounts are a better fit for a store. They are just an ARN, a display
name, and an `ExternalId`, they are added and removed far more often, and they
are exactly the thing a FinOps practitioner should be able to manage.

### Order of work

1. **Authentication** — OIDC/SSO with viewer/admin roles. Also closes the
   standing exposure that anyone with the URL sees the whole cloud bill.
2. **Store** — whichever engine ADR-0005 settles on.
3. **Connections UI** — add, health-check, remove, admin-only, with an audit log.
   `checkConnection()` already returns a diagnosis rather than throwing, which is
   what makes a "Test connection" button useful rather than cryptic.

Until then, `docs/aws-setup.md` documents the environment-variable path, and the
Connections page shows live health with permission diagnostics — so the
observability half of the problem is already solved. Only the editing half is not.

## Consequences

- Adding an account requires deploy access and a redeploy. Documented, not hidden.
- No connection secrets exist at rest, which keeps the current threat model small.
- The work is sequenced so a settings screen cannot ship before the auth that
  makes it safe — the failure mode this ADR exists to prevent.
