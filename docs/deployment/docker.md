# Docker

## Try it

```bash
docker build -t finops-dashboard .
docker run --rm -p 127.0.0.1:3000:3000 finops-dashboard
```

<http://localhost:3000> — the full dashboard on ~111,000 generated FOCUS 1.2
charge records. No cloud account, no credentials, nothing to configure. Every
screen says the data is synthetic.

Or with Compose:

```bash
docker compose up
```

## Point it at AWS

The container reads with whatever identity you give it. Locally that is usually
the profile you already have:

```bash
docker compose --profile aws up aws
```

That mounts `~/.aws` read-only and sets `FINOPS_AWS_ENABLED=true`. Equivalent by
hand:

```bash
docker build --build-arg FINOPS_AWS_ENABLED=true -t finops-dashboard:live .

docker run --rm -p 127.0.0.1:3000:3000 \
  -v "$HOME/.aws:/home/node/.aws:ro" \
  -e AWS_PROFILE=finops \
  -e FINOPS_AWS_ENABLED=true \
  finops-dashboard:live
```

> **Check who you are first.** `aws sts get-caller-identity`. The SDK will use an
> administrator identity if that is what it finds — far more than the handful of
> `Get*` calls this makes. [../aws-setup.md](../aws-setup.md) has a read-only
> profile that takes about two minutes.

Real queries cost real money: about **$0.10** for a cold load, cached for three
hours after that.

## Build arguments

The seed dataset is ~65 MB and takes ~14 seconds to generate. It is in the image
by default, because "try it in one command" has to work before anyone is asked
to grant an IAM role.

| Build arg | Effect |
| --- | --- |
| *(none)* | Seeded demo image. ~379 MB. |
| `FINOPS_AWS_ENABLED=true` | Skips the seed. ~311 MB. |
| `FINOPS_FORCE_SEED=true` | Keeps the seed even with a provider configured, so one image serves both. |

These are **build-time only**. A live image also needs `FINOPS_AWS_ENABLED=true`
at run time — and if you run a seedless image with no provider configured, it
says exactly that rather than failing with a missing-table error.

## Runtime environment

| Variable | Purpose |
| --- | --- |
| `FINOPS_AWS_ENABLED=true` | Read with the ambient identity, no account list |
| `FINOPS_AWS_ACCOUNTS` | JSON array of member accounts. Leave unset if you can — reading from the payer account covers the whole organization in one request, and each entry here multiplies API cost. See [aws.md](aws.md#multi-account) |
| `FINOPS_AWS_HUB_ROLE_ARN` | Optional. A role to assume *before* reading — see below |
| `FINOPS_BASIC_AUTH_USER` / `_PASSWORD` | Turns on the access gate |
| `FINOPS_AUTH_MODE` | `external` if a proxy authenticates; `public` for a deliberate demo |
| `FINOPS_API_BUDGET_USD` | Billable-API ceiling per container, per 24h window. Resets on its own. Default `2` |
| `FINOPS_METRICS_PATH` | Business-volume CSV for unit economics. Mount it into the container. Default `data/metrics.csv` |
| `FINOPS_ORG_MAPPING_PATH` | Effective-dated tag → entity → department mapping. Default `data/org-mapping.csv` |
| `FINOPS_DIGEST_SECRET` | Enables `/api/digest`. Unset means the route returns 404 |
| `FINOPS_DIGEST_WEBHOOK_URL` | Where the digest is delivered. Must be https |
| `FINOPS_DIGEST_LOCALE` | `en` or `ko`. Default `en` |
| `FINOPS_DASHBOARD_URL` | Linked at the foot of the digest |
| `PORT`, `HOSTNAME` | Default `3000` and `0.0.0.0` |

### The hub role, off Vercel

`FINOPS_AWS_HUB_ROLE_ARN` used to assume a Vercel OIDC token was available, so a
container that set it failed looking for a token that host never issues. It now
detects the host: on Vercel the token is exchanged, everywhere else the role is
assumed with the ambient credentials.

You usually do not need it. Set it only when the identity the container starts
with is not the one the member accounts trust.

## Image shape

- Multi-stage: Bun installs and builds, Node runs. The runtime image carries no
  build tooling.
- `output: 'standalone'` — the traced server only, not the whole `node_modules`.
- Runs as the unprivileged `node` user. Nothing in the image needs to write.
- `HEALTHCHECK` hits `/api/health`, which is exempt from the auth gate because a
  probe cannot present credentials.

## Behind a reverse proxy

Publish to loopback and let the proxy terminate TLS and authenticate:

```yaml
ports:
  - '127.0.0.1:3000:3000'
environment:
  FINOPS_AUTH_MODE: external   # something in front authenticates
```

Without `FINOPS_AUTH_MODE` or the Basic auth pair, a production container shows
an exposure warning on the Overview — a published port is reachable by anything
that can route to the host, and that misconfiguration looks completely normal
from the inside.

## Kubernetes

Nothing special: the image is a stateless HTTP server. Use `/api/health` for both
probes, run it read-only, and give the pod an AWS identity through IRSA or EKS
Pod Identity — [aws.md](aws.md) covers the role.
