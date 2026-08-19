# syntax=docker/dockerfile:1
#
# A self-contained FinOps Dashboard image.
#
#   docker build -t finops-dashboard .
#   docker run --rm -p 3000:3000 finops-dashboard
#
# That runs on the generated FOCUS dataset with no cloud account, which is the
# point: the demo path has to work before anybody is asked to grant an IAM role.
#
# For a live deployment, skip the 65 MB seed:
#   docker build --build-arg FINOPS_AWS_ENABLED=true -t finops-dashboard:live .
#
# See docs/deployment/docker.md.

# --- deps -------------------------------------------------------------------
# Split from the build so a source change does not re-resolve the lockfile.
FROM oven/bun:1-debian AS deps
WORKDIR /app

COPY package.json bun.lock ./
COPY packages/core/package.json packages/core/
COPY packages/focus/package.json packages/focus/
COPY packages/provider-aws/package.json packages/provider-aws/
COPY packages/registry/package.json packages/registry/
COPY packages/seed/package.json packages/seed/
COPY packages/store/package.json packages/store/

RUN bun install --frozen-lockfile

# --- builder ----------------------------------------------------------------
FROM oven/bun:1-debian AS builder
WORKDIR /app

# Build-time only. These decide whether the seed dataset is generated and traced
# into the image; they are not baked in as runtime configuration.
ARG FINOPS_AWS_ENABLED=""
ARG FINOPS_FORCE_SEED=""

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV FINOPS_AWS_ENABLED=$FINOPS_AWS_ENABLED \
    FINOPS_FORCE_SEED=$FINOPS_FORCE_SEED \
    FINOPS_STANDALONE=true \
    NEXT_TELEMETRY_DISABLED=1

RUN bun run build

# `outputFileTracingIncludes` should place the seed inside the standalone tree,
# but the image should not depend on tracing behaviour for a file the dashboard
# cannot start without. Copy it if it exists; a live build has none.
RUN if [ -f data/finops.db ]; then \
      mkdir -p .next/standalone/data && cp data/finops.db .next/standalone/data/; \
    fi

# The demo's business volume, for the unit economics screen. Same reasoning, and
# the same "only if the seed ran" guard: a provider-configured build has none,
# and that screen then says how to supply one. A live deployment mounts its own
# over this path, or points FINOPS_METRICS_PATH somewhere else.
RUN if [ -f data/metrics.csv ]; then \
      mkdir -p .next/standalone/data && cp data/metrics.csv .next/standalone/data/; \
    fi

# The demo org chart. Same guard, same reasoning: without it the Allocation
# screen groups on the raw tag value and says so.
RUN if [ -f data/org-mapping.csv ]; then \
      mkdir -p .next/standalone/data && cp data/org-mapping.csv .next/standalone/data/; \
    fi

# --- runner -----------------------------------------------------------------
# Node rather than Bun: `output: 'standalone'` emits a Node server, and the
# runtime image should carry no build tooling.
FROM node:24-slim AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    FINOPS_CONTAINER=true

# Nothing in this image needs to write, so it runs as the unprivileged user the
# base image already ships.
USER node

COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public

EXPOSE 3000

# Liveness only, and unauthenticated by design — a probe cannot present
# credentials. /api/health returns a status and nothing else.
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
