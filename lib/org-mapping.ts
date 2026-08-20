import { z } from 'zod'
import type { MappingRule } from '@finops/core'

/**
 * The org chart, as a file.
 *
 * Same reasoning as the business-metric file: this is data an operator already
 * has, in a system this tool has no business writing to. A CMDB export is a
 * CSV, and a dashboard with no authorization model must not be the thing that
 * decides which team owns which spend.
 *
 * One row is one rule with its org placement, effective-dated. Denormalized on
 * purpose — a team renamed in March and reorged in July is three rows, not a
 * schema — and the repetition is checked rather than trusted.
 */

const REQUIRED_COLUMNS = ['match', 'value', 'entity'] as const

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const rowSchema = z
  .object({
    match: z.enum(['tag', 'account', 'resource']),
    key: z.string().default(''),
    value: z.string().min(1),
    entity: z.string().min(1),
    label: z.string().min(1).optional(),
    department: z.string().min(1).optional(),
    from: z.string().regex(ISO_DATE, 'must be YYYY-MM-DD').optional(),
    to: z.string().regex(ISO_DATE, 'must be YYYY-MM-DD').optional(),
  })
  .refine((row) => row.match !== 'tag' || row.key.length > 0, {
    message: 'a tag rule needs a key: the same value can mean different things under team and service',
    path: ['key'],
  })
  .refine((row) => row.from === undefined || row.to === undefined || row.from <= row.to, {
    message: 'the window ends before it starts',
    path: ['to'],
  })
  // `*` alone claims every resource in the estate, including the ones the rule
  // author has never seen. A mapping file that silently attributes everything
  // to one team is worse than no mapping at all, because it looks complete.
  .refine((row) => row.match !== 'resource' || row.value.replace(/\*/g, '').length > 0, {
    message:
      'a resource pattern needs something literal in it: "*" on its own claims every resource in the estate',
    path: ['value'],
  })

export class OrgMappingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OrgMappingError'
  }
}

function splitRow(line: string): string[] {
  return line.split(',').map((cell) => cell.trim())
}

/** Two windows overlap unless one ends strictly before the other begins. */
function overlaps(a: MappingRule, b: MappingRule): boolean {
  const aStart = a.from ?? '0000-01-01'
  const aEnd = a.to ?? '9999-12-31'
  const bStart = b.from ?? '0000-01-01'
  const bEnd = b.to ?? '9999-12-31'
  return aStart <= bEnd && bStart <= aEnd
}

export function parseMappingRules(csv: string): readonly MappingRule[] {
  const lines = csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

  const header = lines[0]
  if (header === undefined) return []

  const columns = splitRow(header)
  const missing = REQUIRED_COLUMNS.filter((name) => !columns.includes(name))
  if (missing.length > 0) {
    throw new OrgMappingError(
      `The mapping file is missing the ${missing.join(', ')} column${missing.length > 1 ? 's' : ''}. ` +
        `Expected a header naming at least: ${REQUIRED_COLUMNS.join(', ')}.`,
    )
  }

  const rules: { rule: MappingRule; row: number }[] = []

  lines.slice(1).forEach((line, index) => {
    // 1-based and counting the header, so it matches what an editor shows.
    const rowNumber = index + 2
    const cells = splitRow(line)
    const raw = Object.fromEntries(
      columns.map((column, i) => [column, cells[i] ?? '']).filter(([, value]) => value !== ''),
    )

    const parsed = rowSchema.safeParse(raw)
    if (!parsed.success) {
      throw new OrgMappingError(
        `The mapping file is malformed at row ${rowNumber}. ${z.prettifyError(parsed.error)}`,
      )
    }

    const row = parsed.data
    rules.push({
      row: rowNumber,
      rule: {
        match: row.match,
        key: row.key,
        value: row.value,
        entity: row.entity,
        label: row.label ?? row.entity,
        ...(row.department !== undefined ? { department: row.department } : {}),
        ...(row.from !== undefined ? { from: row.from } : {}),
        ...(row.to !== undefined ? { to: row.to } : {}),
      },
    })
  })

  // Ambiguity is the failure this file can produce that nothing downstream can
  // detect. Two rules covering one value on one day make resolution depend on
  // row order, so the report changes when somebody sorts the file — and every
  // figure stays plausible while it does.
  //
  // For `resource` rules this catches identical patterns and cannot catch
  // merely-overlapping ones: whether `*-delivery-*` and `acme-*-db` can both
  // match some string is a question about two globs, not about two values.
  // `resolveEntity` answers that case by specificity, which is also
  // order-independent — so the guarantee holds either way, by a check here or
  // by a rule there.
  for (let i = 0; i < rules.length; i += 1) {
    for (let j = i + 1; j < rules.length; j += 1) {
      const a = rules[i]
      const b = rules[j]
      if (a === undefined || b === undefined) continue
      if (a.rule.match !== b.rule.match) continue
      if (a.rule.key !== b.rule.key) continue
      if (a.rule.value !== b.rule.value) continue
      if (!overlaps(a.rule, b.rule)) continue

      throw new OrgMappingError(
        `The mapping file has overlapping rules for "${a.rule.value}" at row ${a.row} and row ${b.row}. ` +
          'Which one applies would depend on their order in the file. Give them windows that do not ' +
          'overlap — `to` is inclusive, so one ending 2026-06-30 sits beside one starting 2026-07-01.',
      )
    }
  }

  return rules.map((entry) => entry.rule)
}
