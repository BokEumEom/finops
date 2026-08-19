# ADR-0009: Single sign-on, with a stateless session and two roles

- **Status:** Accepted
- **Date:** 2026-08-19
- **Supersedes the "not shipped" half of** [ADR-0006](0006-connection-configuration.md)

## Context

Until now this dashboard had one shared password. `middleware.ts` compared it in
constant time and gated every route including `/api/mcp`, which was worth having
— the distance between "deployed" and "authenticated" should not be a milestone —
but it is not an authorization model. There were no users, no roles, and no way
to attribute a read to a person.

Three things were blocked on that, and they are the three that separate a tool
somebody uses from a tool a team runs:

1. **A settings UI.** ADR-0006 refused one on an unauthenticated deployment,
   because a settings screen behind a shared password lets any viewer repoint the
   dashboard at an account they control, or read back the `ExternalId`s.
2. **Any per-team view.** A team lead seeing only their own allocation needs to
   be a *somebody* first.
3. **Audit.** "Who looked at the bill" has no answer when everyone is the same
   principal.

## Decision

**OIDC authorization code flow with PKCE, in the application, with the session as
a signed cookie and two roles.**

### Why in the app rather than in front of it

The obvious cheaper option is to put `oauth2-proxy`, Cloudflare Access, or an ALB
OIDC authorizer in front and read a header. It is less code and gives SSO for
free. It was rejected on two grounds:

- **Three deploy targets, none primary.** [ADR-0007](0007-portable-deployment.md)
  commits to hosting being configuration rather than architecture. Header-trust
  means a different component on Docker, on ECS, and on Vercel — three setups,
  three sets of documentation, three ways to get it wrong.
- **Header trust fails open and fails silently.** If anything can reach the app
  without traversing the proxy, `X-Forwarded-Email` is whatever the caller says
  it is. That is a single-request total bypass, and nothing in the product would
  look different.

`FINOPS_AUTH_MODE=external` remains for operators who genuinely do have an IdP at
the edge. It stays what it always was: an assertion, recorded in the environment,
that suppresses the exposure banner. It does not make the app read headers.

### Why the session is a cookie and not a row

[ADR-0003](0003-sqlite-now-libsql-later.md) says a database arrives when writes
matter. A session is the classic reason to reach for one, and it is avoidable:
everything a request needs — subject, role, expiry — fits in a token the server
verifies without asking anything. The project keeps its no-database property, and
gains one it would otherwise have lost: several containers with no shared store.

**The cost is real and is not hidden.** A stateless session cannot be revoked
before it expires. Removing someone at the IdP stops them getting a *new* session;
it does not invalidate the one in their browser. That is why the default lifetime
is eight hours rather than a month, and why rotating `FINOPS_SESSION_SECRET` — a
blunt instrument that signs everyone out — is documented as the revocation path.
When individual revocation is genuinely needed, that is the day this decision gets
revisited, and libSQL is already the answer on record.

### Why `jose` and not `openid-client` or Auth.js

`middleware.ts` runs on the edge runtime, where Node's crypto module does not
exist — the existing hand-written constant-time comparison is there for exactly
that reason. `jose` runs unchanged on both edge and Node, so session verification
in the middleware and ID token verification in the callback use one library. The
parts of OIDC that are actually dangerous — signature verification against the
issuer's JWKS, and nonce binding — are what `jose` already does. Auth.js would
have brought a provider registry, an adapter layer, and its own session model to
replace one we do not need replaced.

### Two roles, split on mutation rather than sensitivity

`viewer` reads every screen. `admin` additionally may change what the dashboard
points at.

A FinOps tool that hides spend from the engineers producing it has defeated its
own argument — the whole case for this dashboard is that cost becomes an
engineering signal when engineers can see it. Restricting *reads* would be
solving a problem the product does not have. What needs restricting is the
ability to repoint the deployment, which is a different question.

Per-team scoping — a team lead who sees only their own allocation — was
considered and deferred. It is a filter on every query in the product, and a
filter that fails open shows one team another team's costs while looking correct.
It is a milestone, not a role.

`admin` currently gates nothing that ships. That is deliberate: the role is
assigned before the screen that needs it exists, rather than a settings UI
arriving and needing a role invented under time pressure.

## Consequences

- A settings UI is no longer blocked on identity. It is now blocked only on
  storage, which ADR-0006 always said was the smaller problem.
- Audit becomes possible — `currentPrincipal()` returns somebody. It is not built;
  it needs a sink, and that is a storage decision.
- Basic auth stays, and gains a second job. Configured alongside OIDC it is the
  non-browser path: an MCP client and the `/api/digest` scheduler cannot complete
  a redirect flow. An operator who wants SSO to be the only way in simply does not
  set it.
- **Partial configuration denies every request with a 503.** Four variables are
  required together, and the state an operator actually reaches is "I set three of
  them". Treating that as "no OIDC" would publish the bill because of a typo.
- Server Components re-verify the session rather than trusting a header the
  middleware set. It costs one HS256 verification and removes the possibility of a
  spoofed `x-finops-role`.
