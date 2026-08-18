import type { NextConfig } from 'next'
import { shouldBundleSeed } from './scripts/build-mode'

const bundleSeed = shouldBundleSeed()

const nextConfig: NextConfig = {
  // @libsql/client loads a native binding for `file:` URLs. Keeping it external
  // stops the bundler from trying to inline the .node artifact.
  serverExternalPackages: ['@libsql/client', 'libsql'],

  // The seeded SQLite file lives outside the route tree, so Next's tracer cannot
  // infer it. Only include it when something will actually read it: in a
  // provider-backed deployment nothing does, and tracing it anyway put ~65 MB
  // into every serverless function for nothing.
  ...(bundleSeed ? { outputFileTracingIncludes: { '/**': ['./data/finops.db'] } } : {}),

  env: {
    // Lets the runtime give an actionable message if it ever tries to fall back
    // to a dataset this build deliberately left out.
    FINOPS_SEED_BUNDLED: String(bundleSeed),
  },

  typedRoutes: true,
}

export default nextConfig
