import { describe, expect, it } from 'vitest'
import { ESLint } from 'eslint'

/**
 * Guard the guard.
 *
 * This project's central claim — that adding a second cloud provider is one
 * adapter rather than a rewrite — rests entirely on the UI being unable to
 * import a provider package. That is enforced by an ESLint rule, and the rule
 * was silently passing everything until an import resolver was configured: it
 * could not map the `@finops/*` aliases to elements, so no import ever matched a
 * boundary. It looked exactly like a working rule.
 *
 * So the rule itself is tested. A lint rule nobody has watched fail is a comment.
 */
async function lint(filePath: string, code: string) {
  const eslint = new ESLint({ cwd: process.cwd() })
  const [result] = await eslint.lintText(code, { filePath })
  return result?.messages ?? []
}

const BOUNDARY_RULE = 'boundaries/dependencies'

async function violations(filePath: string, code: string) {
  return (await lint(filePath, code)).filter((m) => m.ruleId === BOUNDARY_RULE)
}

const IMPORT_PROVIDER = `import { PROVIDER_ID } from '@finops/provider-aws'\nexport const id = PROVIDER_ID\n`

describe('architectural boundaries', () => {
  it('rejects a provider import from the app layer', async () => {
    expect(await violations('app/probe.ts', IMPORT_PROVIDER)).not.toEqual([])
  })

  it('rejects a provider import from a shared component', async () => {
    expect(await violations('components/probe.ts', IMPORT_PROVIDER)).not.toEqual([])
  })

  it('rejects a provider import even from the composition helper in lib', async () => {
    // lib composes, but composition is the registry's job. Letting lib reach a
    // provider directly is how "one place knows about AWS" quietly becomes two.
    expect(await violations('lib/probe.ts', IMPORT_PROVIDER)).not.toEqual([])
  })

  it('rejects the core reaching back into the store', async () => {
    // The allocation engine works on plain numbers, not on a database.
    expect(
      await violations(
        'packages/core/src/probe.ts',
        `import { LibsqlCostStore } from '@finops/store'\nexport const s = LibsqlCostStore\n`,
      ),
    ).not.toEqual([])
  })

  it('rejects the app reaching the store directly, bypassing the source resolver', async () => {
    // Going straight to the store would skip the seed-versus-live decision and
    // the cache, so a page could silently read seeded data on a live deployment.
    expect(
      await violations(
        'app/probe.ts',
        `import { LibsqlCostStore } from '@finops/store'\nexport const s = LibsqlCostStore\n`,
      ),
    ).not.toEqual([])
  })

  it('allows the registry — the one composition root — to reach a provider', async () => {
    expect(await violations('packages/registry/src/probe.ts', IMPORT_PROVIDER)).toEqual([])
  })

  it('allows lib to reach the registry', async () => {
    expect(
      await violations(
        'lib/probe.ts',
        `import { createCostSource } from '@finops/registry'\nexport const c = createCostSource\n`,
      ),
    ).toEqual([])
  })

  it('allows the app layer to use the core', async () => {
    expect(
      await violations(
        'app/probe.ts',
        `import { allocate } from '@finops/core'\nexport const a = allocate\n`,
      ),
    ).toEqual([])
  })

  it('allows a provider to depend on the FOCUS vocabulary and the core contracts', async () => {
    expect(
      await violations(
        'packages/provider-aws/src/probe.ts',
        `import { DEFAULT_COST_METRIC } from '@finops/focus'\nimport { ProviderError } from '@finops/core'\nexport const m = [DEFAULT_COST_METRIC, ProviderError]\n`,
      ),
    ).toEqual([])
  })
})
