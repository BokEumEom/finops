# ADR-0007: The deployment target is not part of the architecture

- **Status:** Accepted
- **Date:** 2026-08-18
- **Supersedes the Vercel-specific parts of** [ADR-0004](0004-read-only-credentials-via-oidc.md)

## Context

The project was built Vercel-first and quietly became Vercel-*only*. Not in one
decision — in several small ones that each looked like a detail:

- `resolveHostCredentials()` used the Vercel OIDC provider whenever a hub role was
  configured, with no check that a Vercel token could exist.
- `checkExposure()` keyed on `VERCEL_ENV`, so the guard against publishing a cloud
  bill was inert on every other host.
- There was no `Dockerfile`, no `output: 'standalone'`, and no health endpoint.
- The only hub-role template registered Vercel as an OIDC identity provider.
- Six of seven screens were statically prerendered, which a serverless host makes
  invisible and a long-running container does not.

Docker and AWS are first-class targets. Under the previous design the first was
undocumented and the second was broken in a way that produced a misleading error.

## Decision

**Hosting is configuration, not architecture.** The dashboard is an ordinary
Next.js server. Where it runs decides two things and nothing else: how it obtains
an AWS identity, and who can reach it.

### Host detection lives in `packages/core`

`detectHost()` reports the platform, how credentials arrive, and whether the
process is serving production. It is provider-neutral by construction — `core`
may not know AWS exists — so `lib/` and every adapter can consume it without
either importing the other.

It reads only variables the platform itself sets. The one exception is
`FINOPS_CONTAINER`, which the bundled Dockerfile sets because a plain container
has nothing else to identify it by.

### Credentials branch on the host, not on configuration

```text
hub role unset          → the ambient credential chain is the identity
hub role + Vercel       → exchange the per-invocation OIDC token
hub role + anywhere else → assume it with the ambient credentials
```

The member-account hop is unchanged and identical everywhere: `sts:AssumeRole`
with an `ExternalId`.

The consequence worth stating: **on AWS, `FINOPS_AWS_HUB_ROLE_ARN` should be
unset.** A task role already is an AWS identity, and a hub role only adds a hop.
That inverts the Vercel advice, where the variable is mandatory, so both hub
templates now say which one they are for in their output.

### Production is a property of the process

The exposure warning fires on `NODE_ENV=production` on any host, not on
`VERCEL_ENV`. Two escape hatches keep it from becoming a banner nobody can
dismiss, and both are explicit operator assertions recorded in the environment:
`FINOPS_AUTH_MODE=external` when something in front authenticates, and
`public` for a deliberately open demo.

It also no longer fires in seed mode. Synthetic data is not a disclosure, and a
warning that appears when nothing is at stake teaches people to ignore it.

### Nothing that reads cost data is prerendered

Every such page is `force-dynamic`. Freshness belongs to the three-hour data
cache, not to the build.

## Alternatives considered

**Keep Vercel as the only supported target and document the rest as unsupported.**
Honest, and much less work. Rejected because a FinOps tool that can only run on
one commercial platform excludes the organizations most likely to want it: the
ones whose policy is that billing data does not leave their own accounts.

**Abstract the host behind a `HostAdapter` interface.** Rejected as premature.
There are two behaviours that differ, both are a handful of lines, and an
interface with two implementations and two methods costs more to read than the
branch it replaces.

**Detect the host at build time.** Rejected: the same image should run on ECS,
under Docker, and on a laptop. Build-time detection would bake in an assumption
that is only knowable at run time.

## Consequences

- Three supported targets, each with its own guide, and a comparison table that
  says plainly which is the right default for whom.
- `packages/core` gained a module with no cost-modelling content. Acceptable —
  it is infrastructure every adapter needs and no adapter should own.
- The published image is ~379 MB seeded, ~311 MB without. Bigger than a static
  site, unremarkable for a Node server.
- The read-only IAM checker had to learn that `aws:` is a condition-key namespace
  and not a service. The ECS trust policy needs `aws:SourceAccount`, and the
  checker flagged it as a write action — the same class of false confidence as the
  `ce:` regression, in the opposite direction.
- **The AWS templates are lint-validated, not deploy-validated.** `cfn-lint`
  passes and the container is built and run in CI, but no ECS, EKS, or EC2 stack
  has been stood up end-to-end. That is the least-exercised path here and the
  documentation says so.
