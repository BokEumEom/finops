/**
 * Who pays for commitment nobody used.
 *
 * Under `EffectiveCost` the *realized* half of a commitment already lands
 * correctly: the discount is amortized onto the workload that consumed it, so a
 * team covered by a Savings Plan it never bought gets the cheaper rate without
 * anybody arranging it. That is the half this project has always had right.
 *
 * The unused half lands nowhere. A commitment paid for and not consumed is a
 * charge with no usage behind it, so it carries no team tag and falls into
 * unallocated — where it sits beside genuinely untagged resources and looks like
 * the same problem. It is not: nobody can go and tag it, because there is
 * nothing to tag.
 *
 * The team that signed for the commitment did not benefit from it alone, so
 * charging them the whole waste is as wrong as charging nobody. This apportions
 * it by the discount each owner actually received — the team that took $10,000
 * of benefit carries a hundred times more of the waste than the team that took
 * $100. That is the only defensible basis available from cost data alone.
 *
 * **This never changes an allocation.** It is a second reading of one pool that
 * is already counted in the total, presented beside the figures rather than
 * inside them, because it rests on a proxy and an allocation must not.
 */

export interface CommitmentBenefit {
  readonly key: string
  /**
   * List cost minus effective cost for this owner over the range.
   *
   * A proxy, and worth naming as one: it is every discount, not only the
   * committed kind — private pricing and volume tiers are in it too. The
   * alternative is a per-owner commitment-coverage query, which Cost Explorer
   * cannot answer without a dimension it does not expose. Between an apportioned
   * estimate that is labelled and no answer at all, the reference report already
   * chose: `nonRenewalImpact` apportions the same way and says so.
   */
  readonly benefit: number
}

export interface WasteShare {
  readonly key: string
  readonly benefit: number
  /** 0..1 of the pool. */
  readonly share: number
  readonly amount: number
}

export interface WasteRedistribution {
  /** Commitment paid for and not consumed, over the range. */
  readonly pool: number
  /** Largest benefit first. Owners who took no discount are not listed. */
  readonly shares: readonly WasteShare[]
  /**
   * The part of the pool nobody can be shown to have benefited from.
   *
   * Non-zero only when no owner received a measurable discount, which is a real
   * state: a commitment bought and used by nothing at all. Spreading it evenly
   * then would invent an attribution out of the absence of one.
   */
  readonly unattributed: number
}

export function redistributeCommitmentWaste(
  pool: number,
  benefits: readonly CommitmentBenefit[],
): WasteRedistribution {
  if (pool <= 0) return { pool: Math.max(0, pool), shares: [], unattributed: 0 }

  // A negative discount is not a negative benefit — it is a credit, a refund, or
  // list cost the provider never reported. Either way it cannot be a share of
  // anything, and a negative weight would hand another owner more than the pool.
  const eligible = benefits
    .filter((entry) => entry.benefit > 0)
    .sort((a, b) => b.benefit - a.benefit || a.key.localeCompare(b.key))

  const total = eligible.reduce((sum, entry) => sum + entry.benefit, 0)
  if (total <= 0) return { pool, shares: [], unattributed: pool }

  // Every share but the last is proportional; the last takes what is left, so
  // the shares sum to the pool exactly rather than to the pool minus float
  // dust. The screen this feeds states that its parts reconcile, and a
  // reconciliation that holds "to within a rounding error" is one somebody will
  // eventually have to explain.
  let assigned = 0
  const shares = eligible.map((entry, index) => {
    const last = index === eligible.length - 1
    const amount = last ? pool - assigned : (pool * entry.benefit) / total
    assigned += amount

    return {
      key: entry.key,
      benefit: entry.benefit,
      share: entry.benefit / total,
      amount,
    }
  })

  return { pool, shares, unattributed: 0 }
}
