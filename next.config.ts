import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // @libsql/client loads a native binding for `file:` URLs. Keeping it external
  // stops the bundler from trying to inline the .node artifact.
  serverExternalPackages: ['@libsql/client', 'libsql'],

  // The seeded SQLite file lives outside the route tree, so Next's tracer cannot
  // infer it. Without this the deployed function has no database to read.
  outputFileTracingIncludes: {
    '/**': ['./data/finops.db'],
  },

  typedRoutes: true,
}

export default nextConfig
