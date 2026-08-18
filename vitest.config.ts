import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

export default defineConfig({
  resolve: {
    alias: {
      '@finops/focus': resolve(import.meta.dirname, 'packages/focus/src/index.ts'),
      '@finops/store': resolve(import.meta.dirname, 'packages/store/src/index.ts'),
      '@finops/core': resolve(import.meta.dirname, 'packages/core/src/index.ts'),
      '@finops/seed': resolve(import.meta.dirname, 'packages/seed/src/index.ts'),
      '@': import.meta.dirname,
    },
  },
  test: {
    include: ['packages/**/*.test.ts', 'lib/**/*.test.ts'],
    coverage: { include: ['packages/*/src/**/*.ts'], exclude: ['**/*.test.ts'] },
  },
})
