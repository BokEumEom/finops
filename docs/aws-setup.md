# Connecting AWS

Credentials, IAM roles, and what it costs. These are the same wherever the
dashboard runs; how each host *obtains* an identity is in
[deployment/](deployment/README.md).

> **Gate the deployment first.** This renders an entire cloud bill and has no
> identity system yet. Set `FINOPS_BASIC_AUTH_USER` and
> `FINOPS_BASIC_AUTH_PASSWORD`, or put something in front of it and record that
> with `FINOPS_AUTH_MODE=external`.

---

## How the identity is obtained

There are up to two hops, and the first depends entirely on where this runs:

```text
Vercel        OIDC token   --AssumeRoleWithWebIdentity-->  hub role
ECS/EKS/EC2   task role    --(already an AWS identity)-->  itself
Docker/local  AWS_PROFILE  --(already an AWS identity)-->  itself

then, multi-account only:
              that identity --AssumeRole + ExternalId-->  member account role
```

`FINOPS_AWS_HUB_ROLE_ARN` inserts an extra hop before the member roles. **Vercel
requires it** — a function has no ambient AWS identity. **Self-hosted on AWS,
leave it unset** — the task or instance role already is one.

Set it self-hosted only when the identity the process starts with is not the one
the member accounts trust. It is assumed with the ambient credentials there, not
exchanged as a token.

No long-lived credential is stored on any path. There is no `AWS_ACCESS_KEY_ID`
variable and a test asserts one is never read.

---

## Local development

The AWS SDK's default chain already finds whatever the `aws` CLI uses, so this is
one variable:

```bash
FINOPS_AWS_ENABLED=true bun run dev
```

Verify it took by opening **Connections**: it should read *"Connected. Cost
Explorer is readable"* rather than showing the synthetic-data banner. That page
also states which host and credential path it detected.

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

---

## What it costs

Cost Explorer charges **$0.01 per paginated request**. A cold dashboard load is
roughly ten requests — about **$0.10** — and results are then cached for three
hours. Development against live data typically runs a few dollars a month.

The Connections page shows the running total, and `FINOPS_API_BUDGET_USD`
(default `2`) is a hard ceiling **per process**: past it, calls are refused with
an explanation rather than silently billed. Because it is per process, running
several instances multiplies it.

To develop without spending anything, drop `FINOPS_AWS_ENABLED` and the seeded
dataset comes back.

---

## Multiple accounts

Add a read-only role to each member account, all trusting whichever role the
dashboard reaches them from — the hub role on Vercel, the task role on AWS:

```bash
EXTERNAL_ID=$(openssl rand -hex 16)   # generate once, reuse for every account

aws cloudformation deploy \
  --template-file deploy/cloudformation/finops-readonly-role.yaml \
  --stack-name finops-readonly \
  --capabilities CAPABILITY_NAMED_IAM \
  --profile <member-account-profile> \
  --parameter-overrides \
      HubRoleArn=<the dashboard's role ARN> \
      ExternalId="$EXTERNAL_ID"
```

Grant that role `sts:AssumeRole` on the member roles — `GrantCrossAccountAssume=true`
on either hub template — then list the accounts:

```json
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
| `Access denied assuming the member role` | The ExternalId differs between the template and `FINOPS_AWS_ACCOUNTS`, or the trust policy names a different principal. A mismatch and a missing trust policy both surface as AccessDenied. |
| `Access denied assuming the hub role` | The hub role's trust policy does not name this deployment's identity — the Vercel OIDC provider, or the task/pod/instance role principal. |
| `The federated identity token expired or was rejected` | Vercel only. The `sub` condition does not match: a preview deployment cannot assume a role pinned to `production`. |
| `Could not load credentials from any providers` | No ambient identity. Self-hosted, that means no task role is attached or `~/.aws` is not mounted. |
| Empty charts, connection healthy | Cost Explorer must be enabled once in the payer account, and takes up to 24 hours to backfill. |
| `budget_exceeded` | The per-process ceiling was hit. Narrow the range, or raise `FINOPS_API_BUDGET_USD`. |

---

## What this can and cannot do

The published policy grants only `Get*`, `List*`, `Describe*` and `View*`
actions, and `bun run check:iam` fails the build if that stops being true.

It cannot modify a resource, buy a commitment, or change a budget. Those are
permanent non-goals, not unimplemented features — which is what keeps the
read-only grant sustainable rather than something that erodes with the next
feature request.

## Workload optimization (optional)

The Workload optimization screen reads Cost Optimization Hub, which needs an
explicit opt-in:

```bash
aws cost-optimization-hub update-enrollment-status --status Active --region us-east-1
```

Enrolling is **free** and there is no per-request charge, unlike Cost Explorer.
Recommendations appear within about 24 hours. Enrol in the **management account**:
from there the Hub covers every account in the organization, and the dashboard
needs one call rather than one per account.

Until it is enrolled the screen says so, rather than showing an empty list — "no
waste found" and "never switched on" look identical otherwise, and the second is
the more expensive misreading.
