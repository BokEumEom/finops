# ADR-0004: Read-only access, federated rather than stored

- **Status:** Accepted; credential resolution extended by ADR-0007
- **Date:** 2026-08-18

## Context

A cost dashboard needs to read another organization's billing data — some of the most
sensitive data they have, and a credential that reads it is worth stealing. Any
open-source tool asking for cloud access has to answer two questions before anyone
will run it: what can it do, and what happens if it is compromised.

The conventional answer is an IAM user, an access key pair, and a rotation policy
nobody follows.

## Decision

**Nothing is stored.** How the first credential is obtained depends on the host —
Vercel signs an OIDC token per invocation and exchanges it via
`sts:AssumeRoleWithWebIdentity`; a self-hosted deployment uses the task, pod, or
instance role it already runs as. Either way each member account is then reached
with `sts:AssumeRole` and a per-installation `ExternalId`. There is no
`AWS_ACCESS_KEY_ID` environment variable, and there will not be one.

*(The host-dependence was added later — see [ADR-0007](0007-portable-deployment.md).
This ADR originally described only the Vercel path, and the code took it
unconditionally, which broke every other host.)*

**Nothing is writable.** The published IAM policy contains only `Get*`, `List*`,
`Describe*` and `View*` actions. A CI check (`scripts/assert-readonly-policy.ts`) fails
the build if an action outside that set appears in the CloudFormation or Terraform
templates.

**Nothing is automated.** Resource modification, rightsizing, and commitment purchase
are permanent non-goals — not deferred features. This is what makes the read-only
policy sustainable rather than something that erodes the first time a feature request
needs a write.

## Consequences

**Good.** A compromise of this deployment yields at most short-lived read access to
billing data. There is no long-lived secret to leak, rotate, or find in a git history.
The `ExternalId` requirement closes the confused-deputy path where another tenant on
the same OIDC issuer could assume the role.

**A named failure mode.** An OIDC trust policy that conditions on the issuer but not on
the `sub` claim lets *any* project on that issuer assume the role — and it fails
silently, because it works. The published template conditions on both `sub` and `aud`,
CI asserts it, and the setup documentation names this specific mistake rather than
leaving it to be discovered.

**Costs.** Role chaining caps sessions at one hour, which bounds how much a single
ingestion run can do. This makes chunked, checkpointed, resumable sync a requirement
rather than an optimization — which is the right shape for Vercel's execution limits
anyway, so the constraint costs little.

**Resolved, later than it should have been.** This ADR deferred self-hosting on the
grounds that the credential resolution "sits behind one function so it can be"
changed. That was true and insufficient: the function existed but branched on
*configuration* rather than on the host, so setting a hub role off Vercel failed
looking for a token that host never issues. A seam is only as good as the thing
that chooses which side of it to use. See [ADR-0007](0007-portable-deployment.md).
