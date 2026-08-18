# Contributing

## You do not need a cloud account

This is deliberate and load-bearing. `bun run dev` generates a synthetic FOCUS 1.2
dataset and starts the dashboard against it — no AWS account, no credentials, no
provisioning. Seed mode is not a placeholder that disappears once real providers land;
it stays the contributor and demo path permanently.

```bash
bun install
bun run dev      # builds the seed database, then starts the dev server
bun run check    # typecheck + lint + tests — run before opening a PR
```

## Architecture, in one rule

**FOCUS is the only cost vocabulary in the codebase.** Provider adapters translate
*into* it and return nothing else. Everything downstream — store, allocation engine,
UI, MCP tools — is written against FOCUS columns and has no idea which cloud a row
came from.

This is enforced, not requested. `app/**` and `components/**` cannot import
`packages/provider-*`; ESLint rejects it, and `lib/boundaries.test.ts` asserts that the
rejection actually happens. If you find yourself wanting to reach across a boundary,
the thing you need probably belongs in `packages/core`.

```
app/                Next.js App Router — dashboard + MCP endpoint
components/         Charts and UI primitives
lib/                App-level helpers: formatting, colour, view state
packages/focus/     FOCUS 1.2 schema and types      ← the shared vocabulary
packages/core/      Allocation engine, provider-blind
packages/store/     CostStore interface + libSQL driver
packages/seed/      Synthetic dataset generator
packages/provider-*/ Cloud adapters
```

## Working on charts

Charts follow a validated visual system, and two parts of it are not stylistic:

- **The categorical palette is validated, not chosen.** The eight slots clear the
  lightness band, chroma floor, adjacent-pair colour-vision-deficiency separation, and
  normal-vision floor against both surfaces. The slot *ordering* is the
  colourblind-safety mechanism. Do not substitute a hue without re-validating, and do
  not generate a ninth colour — fold the tail into "Other".
- **Colour follows the entity, never its rank.** Filtering a view must not repaint the
  survivors. `buildColorScale` takes a stable ranking for this reason.

Also: no dual-axis charts, a legend whenever there are two or more series, and a table
view on every chart so no value is reachable only through colour.

## Adding a provider

1. Create `packages/provider-<name>/` implementing `CostProvider`.
2. Map the provider's amortized cost metric to FOCUS `EffectiveCost`. If it has none,
   declare that in `capabilities().supportedMetrics` — do not substitute unblended
   cost, which is the specific error [ADR-0002](docs/adr/0002-effective-cost-as-the-default-metric.md)
   exists to prevent.
3. Pass the shared conformance suite.
4. **Change nothing in `app/`.** That is the acceptance criterion. If the UI needs
   editing to accommodate your provider, the abstraction is wrong and the fix belongs
   in `packages/core`.

## Decisions

Significant choices are recorded in [`docs/adr/`](docs/adr/) with their reasoning and
their costs. If you are about to argue with a design decision, the ADR probably
explains why it is that way — and if it does not, that is worth an issue on its own.

## Pull requests

- `bun run check` green.
- Tests for behaviour, not for coverage. The allocation engine's conservation property
  (allocated + unallocated always equals the total) is the kind of thing worth
  asserting; a test that restates an implementation is not.
- Conventional commit messages: `feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `chore:`.
- If your change alters how a number is derived, say so explicitly in the PR
  description. In a cost tool that is the whole product.
