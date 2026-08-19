# Deploying on AWS

The simplest target, because the workload already has an AWS identity. There is
no OIDC provider to register, no token to exchange, and no credential anywhere —
the task, pod, or instance role *is* the identity, and the AWS SDK default chain
finds it without configuration.

> **Leave `FINOPS_AWS_HUB_ROLE_ARN` unset.** That variable exists for hosts that
> must trade an external token for an AWS identity. Setting it here adds a
> pointless STS hop, and on some paths an avoidable failure.

## 1. Create the role

```bash
aws cloudformation deploy \
  --template-file deploy/cloudformation/finops-self-hosted-role.yaml \
  --stack-name finops-dashboard-role \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides Workload=ECS
```

`Workload` is `ECS`, `EKS`, or `EC2`. It changes only who may assume the role;
the permissions are identical, and all of them are `Get*`, `List*`, `Describe*`
or `View*`.

The ECS and EC2 trust policies pin `aws:SourceAccount`, so a task in another
account cannot be pointed at this role. The EKS branch pins both the audience and
the `sub` claim — checking the issuer alone would let *any* service account in
the cluster assume it, and that failure is silent.

| Workload | What to do with the output |
| --- | --- |
| `ECS` | Set `RoleArn` as the **task role**. Not the execution role — that one pulls images and writes logs. |
| `EKS` | Annotate the service account: `eks.amazonaws.com/role-arn: <RoleArn>` |
| `EC2` | Attach `InstanceProfileArn` to the instance |

For EKS you also pass `EksOidcProviderArn`, `EksNamespace`, and
`EksServiceAccount`. The cluster's issuer must already be registered as an IAM
OIDC provider:

```bash
eksctl utils associate-iam-oidc-provider --cluster <name> --approve
```

## 2. Build and push

```bash
docker build --build-arg FINOPS_AWS_ENABLED=true -t finops-dashboard:live .
docker tag finops-dashboard:live <account>.dkr.ecr.<region>.amazonaws.com/finops-dashboard:live
docker push <account>.dkr.ecr.<region>.amazonaws.com/finops-dashboard:live
```

The build arg skips the 65 MB seed dataset, which a live deployment never opens.

## 3. Run it

Container settings that matter:

```
port          3000
health check  GET /api/health          (200, no auth — probes cannot carry credentials)
environment   FINOPS_AWS_ENABLED=true
              FINOPS_BASIC_AUTH_USER=finops
              FINOPS_BASIC_AUTH_PASSWORD=<from Secrets Manager>
```

Put the password in Secrets Manager or SSM Parameter Store and reference it from
the task definition — do not inline it.

App Runner is the same image with less to configure, and gives you a TLS endpoint
without a load balancer. It reads an instance role, which the `ECS` workload trust
policy covers.

## Multi-account

**Start here: deploy into the management (payer) account and add nothing.**

Cost Explorer in a payer account already returns every linked account in the
organization. Group by `SubAccountId` and one request answers for the whole
estate — the account breakdown, the per-account trend, the allocation split. No
member roles, no account list, no extra configuration.

This is the right answer for almost every organization, and it is the one that
scales. Below is what the alternative costs.

### Why not list every account

`FINOPS_AWS_ACCOUNTS` makes the dashboard fan out: it asks each connection
separately and merges the results. Every question then costs **N times** what it
costs for one account, where N is the number of entries.

The Overview alone asks about nine questions. At $0.01 per paginated Cost
Explorer request that is roughly nine cents per uncached page view for one
account — and ninety cents at ten accounts, $1.80 at twenty. The default
`FINOPS_API_BUDGET_USD` is $2 per instance per day, so a mid-sized list reaches
the ceiling on the first cold load and the dashboard starts refusing queries
until the window rolls.

The fan-out also runs with no concurrency limit, so a long list issues that many
simultaneous `AssumeRole` and Cost Explorer calls and invites throttling.

**Use the account list only when a payer-account read is not available to you:**
accounts under separate payers, or an organization that will not grant the
deployment a role in the management account. In that case keep the list short and
raise `FINOPS_API_BUDGET_USD` deliberately, knowing what it buys.

### Listing member accounts explicitly

Deploy the read-only role into each member account, trusting the role from step 1:

```bash
EXTERNAL_ID=$(openssl rand -hex 16)   # generate once, reuse for every account

aws cloudformation deploy \
  --template-file deploy/cloudformation/finops-readonly-role.yaml \
  --stack-name finops-readonly \
  --capabilities CAPABILITY_NAMED_IAM \
  --profile <member-account-profile> \
  --parameter-overrides \
      HubRoleArn=<RoleArn from step 1> \
      ExternalId="$EXTERNAL_ID"
```

Redeploy step 1 with `GrantCrossAccountAssume=true`, then list the accounts:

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

## Networking

The dashboard has no authorization model beyond one shared password. Prefer an
**internal** load balancer, or an internet-facing one with an authentication
action on the listener:

- **ALB + OIDC/Cognito** — the listener authenticates before the request reaches
  the container. Set `FINOPS_AUTH_MODE=external` so the built-in warning stands
  down, and keep Basic auth on as well if the container is reachable by any other
  path.
- **Internal ALB + VPN** — same, without an internet-facing surface.

An internet-facing listener with no authentication action and no Basic auth
publishes your bill. The Overview says so, but only to whoever is already looking.

## Region

Set `AWS_REGION` for your own resources. **Cost Explorer is only available in
`us-east-1`** and the adapter hardcodes it, so this does not affect cost queries —
sending them anywhere else fails in a way that reads like a permissions problem.

## Scaling

Two things are per instance, not shared:

- **The response cache** — each task warms its own, so N tasks can cost N times
  the API spend of one. TTL depends on how settled the period asked about is:
  fifteen minutes at the freshness edge, three hours for the current and previous
  month, a week for anything older. A closed billing period cannot change, so
  re-asking about it is pure cost.
- **`FINOPS_API_BUDGET_USD`** — a ceiling per container **per 24-hour window**,
  not per deployment. It resets on its own; a container that hits it recovers
  without a restart.

For a dashboard a handful of people open, one task is the right answer.

Multiplying accounts costs more than multiplying tasks — see
[Multi-account](#multi-account) before adding entries to `FINOPS_AWS_ACCOUNTS`.

## What is verified, and what is not

The templates pass `cfn-lint`, which validates against AWS's real action catalogue
and previously caught an action name that looked legitimate and does not exist
(`budgets:DescribeBudgets`). The container image is built and run in CI. The ECS,
EKS, and EC2 stacks have **not** been deployed end-to-end by this project — if you
hit a trust-policy problem, that is the least-exercised path here.
