import 'server-only'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { MappingRule } from '@finops/core'
import { OrgMappingError, parseMappingRules } from './org-mapping'

/**
 * Load the org mapping, or explain why there is none.
 *
 * Absent is a supported state, not a degraded one. Without a mapping the
 * Allocation screen groups on the raw tag value exactly as it did before, and
 * says so — which is honest, because that is the behaviour, and because the
 * warning that a rename rewrites history only makes sense while it is true.
 */

const DEFAULT_MAPPING_PATH = 'data/org-mapping.csv'

export type MappingResult =
  | { readonly ok: true; readonly rules: readonly MappingRule[]; readonly path: string }
  | { readonly ok: false; readonly reason: string; readonly path: string; readonly malformed: boolean }

function mappingPath(): string {
  const configured = process.env['FINOPS_ORG_MAPPING_PATH']?.trim()
  return resolve(process.cwd(), configured && configured.length > 0 ? configured : DEFAULT_MAPPING_PATH)
}

export async function readOrgMapping(): Promise<MappingResult> {
  const path = mappingPath()

  let contents: string
  try {
    contents = await readFile(path, 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') {
      return {
        ok: false,
        path,
        malformed: false,
        reason:
          'No org mapping is configured, so cost is grouped on the raw tag value. ' +
          `Write one to ${DEFAULT_MAPPING_PATH}, or point FINOPS_ORG_MAPPING_PATH at it.`,
      }
    }
    return {
      ok: false,
      path,
      malformed: false,
      reason: `Could not read the mapping file: ${error instanceof Error ? error.message : String(error)}`,
    }
  }

  try {
    const rules = parseMappingRules(contents)
    if (rules.length === 0) {
      return { ok: false, path, malformed: false, reason: 'The mapping file has a header but no rules.' }
    }
    return { ok: true, rules, path }
  } catch (error) {
    if (error instanceof OrgMappingError) {
      return { ok: false, path, malformed: true, reason: error.message }
    }
    throw error
  }
}
