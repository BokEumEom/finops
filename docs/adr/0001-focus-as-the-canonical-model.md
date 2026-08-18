# ADR-0001: FOCUS is the only internal cost schema

- **Status:** Accepted
- **Date:** 2026-08-18

## Context

The project's stated goal is that adding Azure or GCP is writing one adapter rather
than rewriting the dashboard. Every multi-cloud cost tool claims this; most fail,
because provider concepts leak upward. Once a chart component knows what a "Linked
Account" is, the second provider needs a special case, and after enough special cases
the abstraction is decoration.

The failure is not usually a decision — it is a convenient import nobody reviewed.

## Decision

[FOCUS 1.2](https://focus.finops.org/focus-specification/) is the only cost vocabulary
that exists inside this codebase. Adapters translate provider responses *into* FOCUS
and return nothing else. `packages/focus` owns the column definitions, and every
downstream package — store, core, UI, MCP — is written against them.

An AWS linked account and an Azure subscription both arrive as `SubAccountId`. No code
outside a provider package may name either concept.

Two mechanisms enforce this rather than requesting it:

1. An ESLint `boundaries/dependencies` policy makes `app/**` and `components/**`
   unable to import `packages/provider-*`. This rule is itself tested
   (`lib/boundaries.test.ts`) — it was silently passing everything until an import
   resolver was configured, and a rule nobody has watched fail is a comment.
2. The Azure adapter must merge with zero changes to the UI layer. If the UI needs
   editing, the abstraction is wrong and the fix belongs in the core.

## Consequences

**Good.** Allocation, delta attribution, and coverage logic are written once and are
correct for every provider. The MCP tools were provider-agnostic on the day they were
written, without anyone designing for it. Publishing the FOCUS mapping table — exactly
how each number is derived — is a credibility advantage over closed platforms that
cannot.

**Costs.** Provider-specific capabilities that FOCUS does not model (Cost Optimization
Hub, Compute Optimizer) need an explicit escape hatch rather than a convenient field,
and that escape hatch has to be designed. FOCUS also moves: 1.4 was ratified in June
2026 while AWS exports 1.2. Version handling is isolated in `packages/focus` so the
drift has exactly one place to live.

**Rejected.** A lowest-common-denominator internal model of our own invention. It
would have been quicker to start and would have owed nothing to a spec — and it would
have made every new provider a negotiation about what the model should mean, which is
the problem FOCUS already solved with a standards body behind it.
