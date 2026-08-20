import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

export default defineConfig({
  resolve: {
    alias: {
      '@finops/focus': resolve(import.meta.dirname, 'packages/focus/src/index.ts'),
      '@finops/store': resolve(import.meta.dirname, 'packages/store/src/index.ts'),
      '@finops/core': resolve(import.meta.dirname, 'packages/core/src/index.ts'),
      '@finops/provider-aws': resolve(import.meta.dirname, 'packages/provider-aws/src/index.ts'),
      '@finops/provider-azure': resolve(import.meta.dirname, 'packages/provider-azure/src/index.ts'),
      '@finops/provider-conformance': resolve(
        import.meta.dirname,
        'packages/provider-conformance/src/index.ts',
      ),
      '@finops/registry': resolve(import.meta.dirname, 'packages/registry/src/index.ts'),
      '@finops/seed': resolve(import.meta.dirname, 'packages/seed/src/index.ts'),
      '@': import.meta.dirname,
      // See test/server-only-stub.ts — keeps the real guard in app code.
      'server-only': resolve(import.meta.dirname, 'test/server-only-stub.ts'),
    },
  },
  test: {
    include: ['packages/**/*.test.ts', 'lib/**/*.test.ts', 'scripts/**/*.test.ts'],
    coverage: { include: ['packages/*/src/**/*.ts'], exclude: ['**/*.test.ts'] },
  },
})
