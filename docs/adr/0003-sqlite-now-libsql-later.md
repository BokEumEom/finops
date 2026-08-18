# ADR-0003: SQLite for seed mode, libSQL for real data

- **Status:** Accepted
- **Date:** 2026-08-18

## Context

The primary deployment target is Vercel. Vercel functions have no persistent
filesystem — each invocation gets its own ephemeral `/tmp` — so a SQLite database
written at runtime is lost when the invocation ends. Multiple concurrent instances
each get their own, with no shared state.

This is a trap rather than an obstacle, because SQLite *appears* to work in local
development and fails only in production, intermittently, as data quietly vanishes.

Separately, the project needs an explorable dashboard before any cloud credential
exists, so the first milestone has a read-heavy, write-free workload.

Vercel's own Postgres was sunset in December 2024 in favour of Marketplace providers,
with Neon as the default Postgres option.

## Decision

A two-step, behind a single `CostStore` interface.

| Phase | Driver | Location | Writes |
|---|---|---|---|
| M1 — seed | `@libsql/client` with a `file:` URL | read-only `.db` generated at build time and bundled into the deployment | none |
| M3 — real data | `@libsql/client` with a `libsql://` URL | Turso | yes |

Both phases use the **same client library and the same SQL**. libSQL is a SQLite fork
speaking the same dialect over HTTP, so the migration is a connection string change,
not a query rewrite. HTTP also avoids the 20–100 ms TCP connection cost Postgres pays
on every cold serverless invocation.

Shipping a read-only `.db` inside the build artifact is a supported pattern, and it is
precisely what a seeded, screens-first phase needs.

## Consequences

**Good.** M1 deploys with zero infrastructure and no database to provision, which is
what lets contributors and reviewers run the project without an account of any kind.
M3 does not become a refactor.

**Costs.** The seed database is ~66 MB, which is bundle weight on every function and a
cold-start cost. Acceptable against Vercel's 250 MB limit; if it stops being
acceptable, rollup tables reduce it before the store needs replacing.

**The real risk is the write path.** If a write ever reaches the SQLite driver on
Vercel it will appear to succeed and silently discard the data. Mitigations: M1 has no
write path at all, and the SQLite driver's write methods throw rather than no-op. A
loud failure in development beats a silent one in production.

**Revisit at M3.** Turso wins on dialect continuity and HTTP transport; Neon wins on
operational maturity and is the better-trodden path on Vercel. The `CostStore`
interface is what keeps that decision cheap, so it should be made against real data
volumes rather than now.
