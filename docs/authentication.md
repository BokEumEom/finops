# Authentication

This dashboard renders an entire cloud bill. With nothing configured there is no
gate — correct for `bun run dev` and the seeded demo, wrong for anything else.

Three shapes are supported. Reasoning is in [ADR-0009](adr/0009-authentication.md).

| | What it is | Use when |
| --- | --- | --- |
| **Single sign-on** | OIDC against your IdP, viewer/admin roles | A team uses it |
| **Basic auth** | One shared password | One person uses it, or as the machine path |
| **External** | A proxy, VPN, or ALB authorizer in front | You already have one |

---

## Single sign-on

### 1. Register the application at your IdP

The redirect URI is your host plus `/api/auth/callback`:

```
https://finops.example.com/api/auth/callback
```

Request the `openid`, `email`, and `profile` scopes. `offline_access` is not
used — this deployment re-authenticates rather than refreshing.

The issuer is the **base URL**, without `/.well-known/openid-configuration`:

| IdP | Issuer |
| --- | --- |
| Google Workspace | `https://accounts.google.com` |
| Entra ID | `https://login.microsoftonline.com/<tenant-id>/v2.0` |
| Okta | `https://<org>.okta.com` |
| Auth0 | `https://<tenant>.<region>.auth0.com` |
| Cognito | `https://cognito-idp.<region>.amazonaws.com/<pool-id>` |
| Keycloak | `https://<host>/realms/<realm>` |

### 2. Set four variables

```bash
FINOPS_OIDC_ISSUER=https://accounts.google.com
FINOPS_OIDC_CLIENT_ID=...
FINOPS_OIDC_CLIENT_SECRET=...
FINOPS_SESSION_SECRET=$(openssl rand -base64 48)
```

**All four or none.** Setting some of them makes every request return 503 naming
the one that is missing. That is deliberate: a half-configured gate is not a
gate, and failing open would publish the bill because of a typo.

### 3. Behind a proxy, say so

```bash
FINOPS_PUBLIC_URL=https://finops.example.com
```

Required on ECS behind an ALB, and anywhere else the URL the application sees is
not the URL the browser used. Without it the `redirect_uri` is reconstructed from
`X-Forwarded-*`, and a mismatch shows up at the IdP as `redirect_uri_mismatch` —
the most common way an OIDC setup fails.

### 4. Optional: roles and a domain gate

```bash
FINOPS_OIDC_ADMIN_GROUPS=finops-admins
FINOPS_OIDC_GROUPS_CLAIM=groups        # cognito:groups, roles, ...
FINOPS_OIDC_ALLOWED_EMAIL_DOMAINS=example.com
FINOPS_SESSION_TTL_HOURS=8
```

Everyone who signs in is a `viewer` and can read every screen. Membership of an
admin group grants `admin`. **With `FINOPS_OIDC_ADMIN_GROUPS` unset there are no
admins at all** — the safe direction, because the alternative turns a misspelled
claim name into an estate full of administrators.

`admin` currently gates nothing that ships. The settings UI it exists for is
still unbuilt ([ADR-0006](adr/0006-connection-configuration.md)).

The domain list is a **second** gate, not the primary one. Restrict who the
application is assigned to at the IdP; this catches the case where a
multi-tenant issuer authenticates somebody else's user.

---

## The machine path

An MCP client and the `/api/digest` scheduler cannot complete a browser redirect.
Set the Basic auth pair **alongside** the OIDC variables and they authenticate
with it while people sign in through the IdP:

```bash
FINOPS_BASIC_AUTH_USER=finops-svc
FINOPS_BASIC_AUTH_PASSWORD=...
```

```
Authorization: Basic <base64 user:password>
```

Leave it unset if single sign-on should be the only way in — and note that then
MCP and the scheduled digest stop working.

`/api/health` is outside the gate in every mode, because container probes cannot
carry credentials. It returns a status and nothing else.

---

## What this does not do

**Sessions cannot be revoked individually.** The session is a signed cookie, not
a row — see [ADR-0009](adr/0009-authentication.md) for why. Removing someone at
the IdP stops them obtaining a *new* session; the one in their browser remains
valid until it expires. Two levers:

- `FINOPS_SESSION_TTL_HOURS` — lower it. Default 8.
- Rotate `FINOPS_SESSION_SECRET` — signs **everyone** out immediately.

**Signing out does not end the IdP session.** `/api/auth/logout` clears the
cookie here. Signing back in will usually be silent, because the IdP still
considers the browser authenticated. Ending that requires signing out at the IdP.

**There is no audit log.** `currentPrincipal()` now returns a person, so who
looked at what is answerable — but nothing records it yet. That needs somewhere
to write, which is the storage decision this project has kept deferring.

**There is no per-team scoping.** Every viewer sees every team's costs. That is a
product decision, not an oversight: a FinOps tool that hides spend from the
engineers producing it has defeated its own argument.

---

## Verifying a setup

```bash
# Half-configured: must be 503, naming the missing variable.
curl -i https://finops.example.com/

# A browser is redirected to the IdP.
curl -i https://finops.example.com/            # 307 -> /api/auth/login

# An API caller gets a status it can branch on, not an HTML login page.
curl -i https://finops.example.com/api/mcp     # 401

# The probe stays open.
curl -i https://finops.example.com/api/health  # 200
```

After signing in, the sidebar shows your name and role. If it shows neither,
OIDC is not configured and you reached the dashboard some other way.
