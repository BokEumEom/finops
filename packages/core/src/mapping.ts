import type { AllocationInput } from './allocation'

/**
 * Turning a tag value into something an org chart recognises.
 *
 * Grouping directly on a tag value is the failure practitioners name first:
 * it breaks the moment a team renames itself, and organizations reorganize far
 * more often than they retag. A team that moves from `payments` to `billing`
 * becomes two rows that never rejoin, and nothing in the report can tell that
 * the second is the continuation of the first.
 *
 * The fix is two indirections, both effective-dated:
 *
 *   tag value ──▶ entity (stable id, survives renames)
 *   entity ──▶ department, *as of the charge date*
 *
 * The second one is what stops today's reorg from rewriting last quarter. A
 * report re-run after a July restructure still reconciles to the org chart that
 * was true in March, because the rule that applied in March is still the rule
 * that applies to March's charges.
 *
 * @see https://techblog.woowahan.com/22855/ — organizational structure lives in
 * a CMDB joined to Service/Role/Zone tags, precisely so a reorg does not rewrite
 * history.
 */

export type MatchKind = 'tag' | 'account' | 'resource'

export interface MappingRule {
  readonly match: MatchKind
  /** Tag key this rule reads. Empty for an account or resource rule. */
  readonly key: string
  /**
   * Tag value, account id, or — for a `resource` rule — a `*` glob against the
   * resource id.
   */
  readonly value: string
  /** Stable identifier. The one thing that must not change when a team renames. */
  readonly entity: string
  readonly label: string
  readonly department?: string
  /** Inclusive `YYYY-MM-DD`. Absent means "since forever". */
  readonly from?: string
  /** Inclusive `YYYY-MM-DD`. Absent means "until further notice". */
  readonly to?: string
}

export interface ResolvedEntity {
  readonly entity: string
  readonly label: string
  readonly department?: string
}

export interface ResolveQuery {
  readonly match?: MatchKind
  /** Tag key. Ignored for an account lookup. */
  readonly key?: string
  readonly value: string
  /** `YYYY-MM-DD`. */
  readonly date: string
}

function covers(rule: MappingRule, date: string): boolean {
  // String comparison is correct for ISO dates and avoids a timezone question
  // that has no right answer for a billing period.
  if (rule.from !== undefined && date < rule.from) return false
  if (rule.to !== undefined && date > rule.to) return false
  return true
}

/**
 * `*` and nothing else.
 *
 * A naming convention is a prefix, a suffix, or a fragment — `acme-payments-*`,
 * `*-prod`, `*-delivery-*`. Regular expressions would cover more and would put a
 * language nobody asked for into a CSV an operator maintains by hand, where a
 * stray `.` or `+` silently changes which team gets billed.
 */
function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*/g, '.*')
  return new RegExp(`^${escaped}$`)
}

/**
 * How many characters a pattern actually commits to.
 *
 * Two globs can match one resource — `*-delivery-*` and `acme-delivery-db-*`
 * both match `acme-delivery-db-3` — and unlike exact values that cannot be
 * detected when the file is loaded. The loader still refuses two *identical*
 * patterns; for the rest, the answer has to be a rule rather than an accident.
 *
 * So the most specific wins, and specificity is the count of literal characters.
 * The property that matters is not that this is the cleverest resolution but
 * that it does not depend on the order of lines in the file — sorting the
 * mapping must not change the report, which is the same guarantee the overlap
 * check gives the exact-match kinds.
 */
function specificity(pattern: string): number {
  return pattern.replace(/\*/g, '').length
}

/**
 * The rule in force for a value on a date, if any.
 *
 * Returns `undefined` rather than a fallback. A value with no rule is a gap in
 * the org chart, and inventing an entity for it would hide exactly the thing
 * somebody needs to go fix.
 */
export function resolveEntity(
  rules: readonly MappingRule[],
  query: ResolveQuery,
): ResolvedEntity | undefined {
  const match = query.match ?? 'tag'

  const candidates = rules.filter(
    (rule) => rule.match === match && covers(rule, query.date) && (match === 'tag' ? rule.key === query.key : true),
  )

  const found =
    match === 'resource'
      ? // Most specific first, so which rule applies is a property of the rules
        // rather than of their order in the file.
        [...candidates]
          .filter((rule) => globToRegExp(rule.value).test(query.value))
          .sort((a, b) => specificity(b.value) - specificity(a.value))[0]
      : candidates.find((rule) => rule.value === query.value)

  if (found === undefined) return undefined

  return {
    entity: found.entity,
    label: found.label,
    ...(found.department !== undefined ? { department: found.department } : {}),
  }
}

export interface MappedRow {
  readonly period: string
  readonly groupValue: string | null
  readonly cost: number
}

export interface MappedEntity {
  readonly entity: string
  readonly label: string
  readonly department?: string
}

export interface MappingOutcome {
  /**
   * Ready for `allocate()`. `null` means unattributable — either untagged or
   * unmapped, which that function treats alike because neither can be charged
   * to a team.
   */
  readonly inputs: readonly AllocationInput[]
  readonly entities: ReadonlyMap<string, MappedEntity>
  /** Tagged, but no rule covers the value. A gap in the org chart. */
  readonly unmappedCost: number
  /** The values behind `unmappedCost`, most expensive first — this list is the work. */
  readonly unmappedValues: readonly { value: string; cost: number }[]
  /** No tag at all. A gap in tagging, which is a different job for a different person. */
  readonly untaggedCost: number
}

/** A monthly period resolves on its first day; a daily one is already a date. */
function dateOf(period: string): string {
  return period.length === 7 ? `${period}-01` : period
}

/**
 * Rewrite grouping keys from tag values to entities.
 *
 * Two gaps are counted separately even though `allocate()` will treat both as
 * unattributable. A charge with no `team` tag needs somebody to tag a resource;
 * a charge tagged `ghost` that no rule covers needs somebody to update the org
 * chart. One number for both would hide which of the two fixes it is asking for.
 */
export function applyMapping(
  rows: readonly MappedRow[],
  rules: readonly MappingRule[],
  options: { readonly key: string; readonly match?: MatchKind },
): MappingOutcome {
  const inputs: AllocationInput[] = []
  const entities = new Map<string, MappedEntity>()
  /** Latest period each entity was seen under, so a rename shows its new name. */
  const seenAt = new Map<string, string>()
  const unmapped = new Map<string, number>()
  let unmappedCost = 0
  let untaggedCost = 0

  for (const row of rows) {
    if (row.groupValue === null || row.groupValue === '') {
      untaggedCost += row.cost
      inputs.push({ key: null, cost: row.cost })
      continue
    }

    const resolved = resolveEntity(rules, {
      ...(options.match !== undefined ? { match: options.match } : {}),
      key: options.key,
      value: row.groupValue,
      date: dateOf(row.period),
    })

    if (resolved === undefined) {
      unmappedCost += row.cost
      unmapped.set(row.groupValue, (unmapped.get(row.groupValue) ?? 0) + row.cost)
      inputs.push({ key: null, cost: row.cost })
      continue
    }

    inputs.push({ key: resolved.entity, cost: row.cost })

    // Keep the label from the latest period in range. A range spanning a rename
    // has two valid labels for one entity, and the current name is the one the
    // reader will recognise.
    const previous = seenAt.get(resolved.entity)
    if (previous === undefined || row.period >= previous) {
      seenAt.set(resolved.entity, row.period)
      entities.set(resolved.entity, {
        entity: resolved.entity,
        label: resolved.label,
        ...(resolved.department !== undefined ? { department: resolved.department } : {}),
      })
    }
  }

  return {
    inputs,
    entities,
    unmappedCost,
    unmappedValues: [...unmapped.entries()]
      .map(([value, cost]) => ({ value, cost }))
      .sort((a, b) => b.cost - a.cost || a.value.localeCompare(b.value)),
    untaggedCost,
  }
}
