import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import boundaries from 'eslint-plugin-boundaries'

/**
 * The boundaries rule is the mechanism behind this project's central claim.
 *
 * "Adding Azure is one adapter, not a rewrite" is only true if the UI cannot
 * reach a provider package — otherwise a single convenient import quietly makes
 * the dashboard AWS-specific and nobody notices until the second provider
 * arrives. Enforcing it in CI turns the claim into something verifiable.
 */
export default tseslint.config(
  { ignores: ['.next/**', 'node_modules/**', 'data/**', 'dist/**', 'coverage/**'] },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  // eslint-config-next is deliberately absent: it pulls in an eslint-plugin-react
  // build that crashes on ESLint 10. Next's own `next build` still runs the React
  // and hooks checks, so nothing here goes unchecked — this config carries the
  // rules that matter to the architecture instead.

  {
    plugins: { boundaries },
    settings: {
      // Without a resolver the plugin sees the bare specifier "@finops/provider-aws"
      // and cannot map it to an element, so every cross-boundary import silently
      // passes. The rule is only enforcement if the alias resolves.
      'import/resolver': {
        typescript: { project: './tsconfig.json' },
      },
      'boundaries/elements': [
        { type: 'app', pattern: 'app/**' },
        { type: 'components', pattern: 'components/**' },
        { type: 'lib', pattern: 'lib/**' },
        { type: 'focus', pattern: 'packages/focus/**' },
        { type: 'core', pattern: 'packages/core/**' },
        { type: 'store', pattern: 'packages/store/**' },
        { type: 'seed', pattern: 'packages/seed/**' },
        { type: 'provider', pattern: 'packages/provider-*/**' },
      ],
    },
    rules: {
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          policies: [
            // The UI layer talks to the core and the store contract, never to a
            // provider and never to the seed generator.
            {
              from: [{ element: { type: ['app', 'components'] } }],
              allow: [
                { to: { element: { type: ['components', 'lib', 'focus', 'core', 'store'] } } },
              ],
            },
            {
              from: [{ element: { type: 'lib' } }],
              allow: [{ to: { element: { type: ['lib', 'focus', 'core', 'store'] } } }],
            },

            // The core is provider-blind by construction.
            {
              from: [{ element: { type: 'core' } }],
              allow: [{ to: { element: { type: ['focus', 'core'] } } }],
            },
            {
              from: [{ element: { type: 'store' } }],
              allow: [{ to: { element: { type: ['focus', 'store'] } } }],
            },
            {
              from: [{ element: { type: 'focus' } }],
              allow: [{ to: { element: { type: 'focus' } } }],
            },

            // Providers produce FOCUS rows and know nothing else.
            {
              from: [{ element: { type: 'provider' } }],
              allow: [{ to: { element: { type: ['focus', 'provider'] } } }],
            },

            // The seed generator writes through the same store contract adapters use.
            {
              from: [{ element: { type: 'seed' } }],
              allow: [{ to: { element: { type: ['focus', 'store', 'seed'] } } }],
            },
          ],
        },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
    },
  },

  {
    // Build scripts are CLIs; progress output is the point.
    files: ['packages/seed/src/build.ts', 'scripts/**'],
    rules: { 'no-console': 'off' },
  },
)
