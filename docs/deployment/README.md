# Deploying

Three supported targets. None of them is the "real" one — the dashboard is an
ordinary Next.js server, and the differences below are only about how it obtains
an AWS identity and who is allowed to reach it.

| | [Docker](docker.md) | [AWS](aws.md) | [Vercel](vercel.md) |
| --- | --- | --- | --- |
| Where it runs | anywhere | ECS · App Runner · EKS · EC2 | Vercel functions |
| AWS identity | mounted profile, or a role you assume | task / pod / instance role | OIDC token, exchanged per request |
| `FINOPS_AWS_HUB_ROLE_ARN` | optional | **leave unset** | required |
| Network exposure | whatever you publish | your load balancer | public by default below Pro |
| Seed dataset | in the image by default | build without it | skipped when a provider is configured |
| Effort to try it | `docker run` | a task definition | connect a repo |

## Pick one

- **Evaluating it, or running it for one team** → Docker. One command, no cloud
  account, and the seeded dataset means nothing real is at stake.
- **Already on AWS** → ECS or App Runner. The task role is the identity, so there
  is no federation to configure and no credential anywhere.
- **Want a URL without operating anything** → Vercel. The only target where the
  deployment holds no AWS identity of its own at rest, and the only one where
  public exposure is the default.

## What is the same everywhere

**Gate it before pointing it at a live account.** This renders an entire cloud
bill. Set `FINOPS_BASIC_AUTH_USER` and `FINOPS_BASIC_AUTH_PASSWORD` for the
built-in gate, which covers `/api/mcp` too, or put something in front and record
that with `FINOPS_AUTH_MODE=external`. A production deployment with neither shows
a warning on the Overview — see the [security posture](../../README.md#security-posture).

Basic auth is a stopgap. There is no identity system yet, and one shared password
is not an authorization model.

**`/api/health` is the only unauthenticated route,** because container probes
cannot present credentials. It returns `{"status":"ok"}` and nothing else — no
account identifiers, no provider state.

**No long-lived credential is stored on any target.** There is no
`AWS_ACCESS_KEY_ID` variable and a test asserts one is never read.

**Cost Explorer bills $0.01 per paginated request.** Results are cached for three
hours and `FINOPS_API_BUDGET_USD` (default `2`) is a hard per-instance ceiling.
Because the ceiling is per instance, horizontal scaling multiplies it — three
tasks is three ceilings, not one shared budget.

**Nothing is prerendered.** Every page that reads cost data is `force-dynamic`.
An earlier build statically exported `/budgets` and `/anomalies`, which meant a
container served the anomalies that existed when the image was built. Freshness
belongs to the data cache, not to the build.

## Configuring AWS access

Credentials, IAM roles, multi-account setup, and what it costs are the same on
every target and live in **[../aws-setup.md](../aws-setup.md)**.
