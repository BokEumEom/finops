# Deploying on Vercel

The only target where the deployment stores no AWS identity at all: Vercel signs
a short-lived OIDC token per invocation and AWS trades it for temporary STS
credentials. There is no key to leak or rotate.

It is also the only target where **the deployment is public by default**. Read
the exposure section before pointing it at a live account.

## 1. Create the identity provider and hub role

```bash
aws cloudformation deploy \
  --template-file deploy/cloudformation/finops-vercel-oidc-hub.yaml \
  --stack-name finops-vercel-hub \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides \
      VercelTeamSlug=<your-vercel-team-slug> \
      VercelProjectName=finops-dashboard \
      VercelEnvironment=production

aws cloudformation describe-stacks --stack-name finops-vercel-hub \
  --query 'Stacks[0].Outputs[?OutputKey==`HubRoleArn`].OutputValue' --output text
```

The team slug is the path in your Vercel URL (`vercel.com/<slug>`). The project
name and environment pin the token's `sub` claim, so no other project — and no
other team on the same issuer — can assume this role.

## 2. Set the environment variables

For **Production**:

```
FINOPS_AWS_HUB_ROLE_ARN = arn:aws:iam::<ACCOUNT_ID>:role/FinOpsDashboardHub
FINOPS_BASIC_AUTH_USER  = finops
FINOPS_BASIC_AUTH_PASSWORD = <something long>
```

The hub role ARN is required here — unlike the self-hosted targets, a Vercel
function has no ambient AWS identity to fall back to.

That is all a single-account setup needs. Leave `FINOPS_AWS_ACCOUNTS` unset; the
hub role reads directly. Multi-account is identical to
[aws.md](aws.md#multi-account), with the hub role in place of the task role.

## 3. Redeploy

The build detects the provider, skips generating the 65 MB seed dataset, and does
not trace it into any function.

## Exposure

**Vercel Authentication covers preview deployments on every plan but leaves the
production domain publicly reachable below Pro.** A default deployment publishes
your cloud bill to anyone who finds the URL, and looks entirely normal doing it.

Either enable Deployment Protection for *all* deployments, or set the Basic auth
variables above — the built-in gate works on any plan and also covers `/api/mcp`.
An ungated production deployment with live data shows a warning on the Overview.

A seeded deployment needs no gate; there is no real spend to disclose. Set
`FINOPS_AUTH_MODE=public` to say so deliberately.

## Vercel-specific traps

**`AWS_REGION` is not stable.** It is set to whichever region the function
executes in, and multi-region routing can change it between invocations —
pointing SDK calls at a region where your resources do not exist. This dashboard
is immune because Cost Explorer only exists in `us-east-1` and the adapter
hardcodes it. If you add a call to any other AWS service, pin `AWS_REGION`
explicitly.

**Role chaining caps sessions at one hour**, which is why credentials are cached
just short of that rather than for the maximum a role's `MaxSessionDuration`
would otherwise allow.

**There is no persistent filesystem.** Each invocation gets its own ephemeral
`/tmp`, so nothing may be written at runtime and expected to survive. The seeded
SQLite file is read-only and lives inside the build artifact.

**The cache is per instance.** Cost Explorer bills per paginated request, and a
cold instance pays again. `FINOPS_API_BUDGET_USD` is a ceiling per instance per
24-hour window, not per deployment.

Cache lifetime tracks how settled the period is — fifteen minutes at the
freshness edge, three hours for the current and previous month, a week for
anything older, since a closed billing period cannot change.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| Still shows synthetic data | No provider variable is set, or the accounts JSON failed to parse. The Connections page prints the exact reason. |
| `The federated identity token expired or was rejected` | The `sub` condition does not match. Check the project name and environment — a preview deployment cannot assume a role pinned to `production`. |
| `Access denied assuming the hub role` | The trust policy does not name this deployment's identity. Check the team slug in both the issuer URL and the condition keys. |
| `budget_exceeded` | The per-instance ceiling for the current 24-hour window was hit. It resets on its own; to act now, narrow the range, group by fewer dimensions, or raise `FINOPS_API_BUDGET_USD`. If it recurs, check whether `FINOPS_AWS_ACCOUNTS` is multiplying every query — see [aws.md](aws.md#multi-account). |

More in [../aws-setup.md](../aws-setup.md#troubleshooting).
