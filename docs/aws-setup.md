# Connecting AWS

> **Gate the deployment first.** This dashboard renders an entire cloud bill, and
> Vercel leaves the production domain publicly reachable below the Pro plan.
> Either enable Deployment Protection for all deployments, or set
> `FINOPS_BASIC_AUTH_USER` and `FINOPS_BASIC_AUTH_PASSWORD` to turn on the
> built-in gate, which works on any plan and also covers `/api/mcp`.

Two paths. Local development needs nothing but the credentials you already have;
a Vercel deployment stores no credential at all.

---

## Path A — Local, right now

The AWS SDK's default chain already finds whatever `aws` CLI uses, so this is one
variable:

```bash
FINOPS_AWS_ENABLED=true bun run dev
```

Verify it took by opening **Connections**: it should read *"Connected. Cost
Explorer is readable"* rather than showing the synthetic-data banner.

### Do not point it at an admin identity

If `aws sts get-caller-identity` returns an IAM **user** with
`AdministratorAccess`, that is what the dashboard will use — far more than the
handful of `Get*` calls it makes, and it defeats the point of publishing a
least-privilege policy. Create a read-only profile instead:

```bash
# One-time: a role in your own account that only reads cost data
aws cloudformation deploy \
  --template-file deploy/cloudformation/finops-readonly-role.yaml \
  --stack-name finops-readonly \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides \
      HubRoleArn="$(aws sts get-caller-identity --query Arn --output text)" \
      ExternalId="$(openssl rand -hex 16)"
```

Then add a profile that assumes it, and point the dashboard at that profile:

```ini
# ~/.aws/config
[profile finops]
role_arn = arn:aws:iam::<ACCOUNT_ID>:role/FinOpsDashboardReadOnly
external_id = <the ExternalId you generated>
source_profile = default
region = ap-northeast-2
```

```bash
AWS_PROFILE=finops FINOPS_AWS_ENABLED=true bun run dev
```

Now a bug in this dashboard cannot touch anything but billing reads.

### What it costs

Cost Explorer charges **$0.01 per paginated request**. A cold dashboard load is
roughly ten requests — about **$0.10** — and results are then cached for three
hours. Development against live data typically runs a few dollars a month.

The Connections page shows the running total, and `FINOPS_API_BUDGET_USD`
(default `2`) is a hard ceiling per process: past it, calls are refused with an
explanation rather than silently billed.

To develop without spending anything, drop `FINOPS_AWS_ENABLED` and the seeded
dataset comes back.

---

## Path B — Vercel, with no stored credential

Vercel signs a short-lived OIDC token per invocation. AWS trades it for temporary
STS credentials. Nothing is stored, so there is no key to leak or rotate.

### 1. Create the identity provider and hub role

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

### 2. Set the environment variable

In the Vercel project, for **Production**:

```
FINOPS_AWS_HUB_ROLE_ARN = arn:aws:iam::<ACCOUNT_ID>:role/FinOpsDashboardHub
```

That is all a single-account setup needs. Leave `FINOPS_AWS_ACCOUNTS` unset — the
hub role reads directly.

### 3. Redeploy

The build detects the provider, skips generating the 65 MB seed dataset, and does
not trace it into any function.

---

## Multiple accounts

Add a read-only role to each member account, all trusting the hub:

```bash
EXTERNAL_ID=$(openssl rand -hex 16)   # generate once, reuse for every account

aws cloudformation deploy \
  --template-file deploy/cloudformation/finops-readonly-role.yaml \
  --stack-name finops-readonly \
  --capabilities CAPABILITY_NAMED_IAM \
  --profile <member-account-profile> \
  --parameter-overrides \
      HubRoleArn=arn:aws:iam::<HUB_ACCOUNT>:role/FinOpsDashboardHub \
      ExternalId="$EXTERNAL_ID"
```

Redeploy the hub with `GrantCrossAccountAssume=true`, then list the accounts:

```
FINOPS_AWS_ACCOUNTS = [
  {"id":"1","name":"prod","roleArn":"arn:aws:iam::111111111111:role/FinOpsDashboardReadOnly","externalId":"..."},
  {"id":"2","name":"staging","roleArn":"arn:aws:iam::222222222222:role/FinOpsDashboardReadOnly","externalId":"..."}
]
```

**An entry with a `roleArn` and no `externalId` is rejected at startup.** Without
one, any principal the trust policy's issuer recognises can assume the role — the
confused-deputy problem. It fails open, so nothing would tell you.

An organization can deploy the member role as a StackSet instead of per account.

---

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| Still shows synthetic data | No provider variable is set, or the accounts JSON failed to parse. The Connections page prints the exact reason. |
| `Access denied assuming the member role` | The ExternalId differs between the template and `FINOPS_AWS_ACCOUNTS`, or the trust policy names a different hub. A mismatch and a missing trust policy both surface as AccessDenied. |
| `The federated identity token expired or was rejected` | The `sub` condition does not match. Check the project name and environment: a preview deployment cannot assume a role pinned to `production`. |
| Empty charts, connection healthy | Cost Explorer must be enabled once in the payer account, and takes up to 24 hours to backfill. |
| `budget_exceeded` | The per-instance ceiling was hit. Narrow the range, or raise `FINOPS_API_BUDGET_USD`. |

### A Vercel-specific trap

**`AWS_REGION` is not stable on Vercel.** It is set to whichever region the
function happens to execute in, and multi-region routing can change it between
invocations — pointing SDK calls at a region where your resources do not exist.

This dashboard is immune because Cost Explorer is only available in `us-east-1`
and the adapter hardcodes it. If you add a call to any other AWS service, pin
`AWS_REGION` explicitly as a project environment variable.

---

## What this can and cannot do

The published policy grants only `Get*`, `List*`, `Describe*` and `View*`
actions, and `bun run check:iam` fails the build if that stops being true.

It cannot modify a resource, buy a commitment, or change a budget. Those are
permanent non-goals, not unimplemented features — which is what keeps the
read-only grant sustainable rather than something that erodes with the next
feature request.
