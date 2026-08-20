# ADR-0010: A second provider, and the contract between them

- **Status:** Accepted
- **Date:** 2026-08-20
- **Builds on** [ADR-0001](0001-focus-as-the-canonical-model.md)

## Context

FOCUS was chosen as the only internal cost schema so that a second cloud would
be an adapter rather than a rewrite. Three things enforced that claim: the
`CostProvider` interface, a lint policy forbidding `app/**` and `lib/**` from
importing any `provider-*` package, and a registry that is the single element
permitted to know which adapters exist.

All three check *imports*. None of them checks behaviour. `CostProvider`'s own
doc comment said an adapter is finished when it passes
`@finops/provider-conformance` — a package that did not exist. The claim had one
adapter behind it, so "the interface is provider-neutral" and "the interface
describes AWS" were indistinguishable.

Every promise the screens actually rest on lives below the type signature:

- a bucket falls inside the range that was asked for
- a group key is the FOCUS column that was requested, not the provider's name
  for it
- a daily bucket is `2026-07-01` and a monthly one is `2026-07`
- an amount is a number, always
- **a question the provider cannot answer is refused, not answered with less**

A second adapter can break every one of them while typechecking perfectly.

## Decision

### The contract is a test suite, not a type

`@finops/provider-conformance` exports `runProviderConformance(name, factory)`.
It is written against `CostProvider` and imports no adapter. Both providers run
it; adding a third means writing a fixture, not writing a contract.

Its most important assertions are the refusals. Silently answering less than was
asked is the failure this whole project is built against — a ninety-day request
for resource detail served as fourteen days looks like a working screen,
reconciles with nothing, and is believed.

The AWS adapter passed all fourteen unchanged. That is the evidence the suite
describes an adapter rather than describing AWS; a contract written after the
fact usually codifies whatever the first implementation happened to do.

### Azure is read over HTTP, without the SDK

`@azure/identity` and `@azure/arm-costmanagement` together weigh more than
everything else this project ships, for two endpoints — a token exchange and a
POST. The client is an interface with one method, which also means the untested
part is visible rather than buried inside the adapter.

### What Azure cannot answer is declared, not faked

The Query API exposes no list or contracted rate, so `ListCost` is absent from
`supportedMetrics` rather than answered with actual cost — which would render
every effective-savings-rate figure on the dashboard as 0%. Anomalies, budgets
and commitments are each a different Azure API and are declared `false`.
Commitments return an `unsupported` gap code rather than an empty portfolio,
because an empty portfolio reads as "you have none", which is a clean bill of
health for a question that was never asked.

### One provider at a time

`resolveSource()` reads AWS if it is configured, Azure otherwise, and the seed
if neither is. It does not merge them, and that is a decision rather than an
omission.

Every figure on every screen is a single number. A deployment reading two clouds
would have to add amounts in two currencies, under two billing calendars, with
two definitions of when a month ends, to produce it — and the result would
reconcile with neither invoice while looking entirely normal. The single-currency
guard the AWS source already carries exists because this failure is cheap to
create and expensive to notice.

FOCUS is what makes a genuine cross-provider view possible later: the rows are
already the same shape, and what is missing is a currency policy and a decision
about billing periods, not a schema. Shipping the sum before those exist would
be the dual-axis mistake at the scale of a whole dashboard.

## Consequences

**The extensibility claim is now checkable.** Adding Azure changed the registry,
`lib/source.ts`, and one config reader. No screen, no chart, no dictionary entry
for a provider name.

**It has never run against an Azure tenant.** There is no Azure account behind
this build. The translation is tested and the contract is satisfied; the request
bodies are built from the published Query API reference and the first real tenant
will find whatever the reference does not say. This is recorded in §3 rather than
left for somebody to discover.

**Azure holds a secret and AWS does not.** ADR-0004 chose federated, short-lived
credentials and there is deliberately no AWS access-key variable. The Azure path
uses client credentials: `FINOPS_AZURE_CLIENT_SECRET` is a password for a service
principal, and anybody who can read it can read the bill. Entra workload identity
federation removes that and would restore parity. It is not built, and claiming
parity would be worse than the gap.

**A third provider is cheaper than the second was.** The contract, the registry
case, and the "declare what you cannot answer" pattern are all in place. What is
not in place — and what the third provider should not have to invent — is a
cross-provider currency policy.
