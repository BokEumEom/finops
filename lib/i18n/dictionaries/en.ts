/**
 * The English dictionary, and the shape every other language must match.
 *
 * `Dictionary` is derived from this object, so a translation missing a key is a
 * type error rather than a silent fall-back to English. That matters more here
 * than in most products: a half-translated cost figure is not a cosmetic defect,
 * it is a number somebody misreads in a budget review.
 *
 * Interpolation is a function per string rather than `{placeholder}` templating.
 * It costs a few characters and buys the compiler checking that every caller
 * passes the values the sentence needs, in the right types.
 */
export const en = {
  locale: {
    label: 'Language',
    switchTo: (language: string) => `Switch to ${language}`,
  },

  nav: {
    brand: 'FinOps',
    analyse: 'Analyse',
    govern: 'Govern',
    configure: 'Configure',
    overview: 'Overview',
    explorer: 'Explorer',
    changes: 'Change analysis',
    allocation: 'Allocation',
    unitEconomics: 'Unit economics',
    coverage: 'Tag coverage',
    budgets: 'Budgets',
    commitments: 'Commitments',
    optimization: 'Workload optimization',
    anomalies: 'Anomalies',
    connections: 'Connections',
    appearance: 'Appearance',
    themeLight: 'Light',
    themeDark: 'Dark',
    themeAuto: 'Auto',
    themeGroup: 'Colour theme',
    main: 'Main',
    account: 'Account',
    signIn: 'Sign in',
    signOut: 'Sign out',
    roleViewer: 'Viewer',
    roleAdmin: 'Admin',
  },

  filters: {
    period: 'Period',
    metric: 'Metric',
    groupBy: 'Group by',
    dimension: 'Dimension',
    tag: 'Tag',
    strategy: 'Shared cost',
  },

  ranges: {
    '7d': 'Last 7 days',
    '30d': 'Last 30 days',
    '90d': 'Last 90 days',
    '6m': 'Last 6 months',
    '12m': 'Last 12 months',
    all: 'All history',
  },

  metrics: {
    EffectiveCost: 'Effective cost',
    BilledCost: 'Billed cost',
    ListCost: 'List cost',
    ContractedCost: 'Contracted cost',
    effectiveDescription:
      'Commitment discounts amortized onto the workloads that used them. Use this for allocation and showback. FOCUS EffectiveCost / AWS NetAmortizedCost.',
    billedDescription: 'What lands on the invoice for this period. Use this to reconcile with finance.',
    listDescription: 'Published on-demand rates before any discount. Use this to measure what discounting earns.',
    contractedDescription: 'Negotiated rates before commitment discounts are applied.',
  },

  columns: {
    BillingAccountId: 'Billing account ID',
    BillingAccountName: 'Billing account',
    SubAccountId: 'Account ID',
    SubAccountName: 'Account',
    ServiceName: 'Service',
    ServiceCategory: 'Service category',
    RegionId: 'Region ID',
    RegionName: 'Region',
    ResourceId: 'Resource ID',
    ResourceName: 'Resource',
    ResourceType: 'Resource type',
    ChargeCategory: 'Charge category',
    ChargeDescription: 'Charge description',
    CommitmentDiscountType: 'Commitment type',
    CommitmentDiscountStatus: 'Commitment status',
    PricingUnit: 'Pricing unit',
    SkuId: 'SKU',
    ProviderName: 'Provider',
    PublisherName: 'Publisher',
    InvoiceIssuerName: 'Invoice issuer',
    BilledCost: 'Billed cost',
    EffectiveCost: 'Effective cost',
    ListCost: 'List cost',
    ContractedCost: 'Contracted cost',
  },

  common: {
    other: 'Other',
    untagged: 'Untagged',
    total: 'Total',
    none: '(none)',
    tableView: 'Table view',
    period: 'Period',
    value: 'Value',
    share: 'Share',
    change: 'Change',
    noData: 'No data for this period.',
    days: (n: number) => `${n} days`,
    months: (n: number) => `${n} months`,
    viewDetail: 'View',
  },

  overview: {
    title: 'Overview',
    description: (start: string, end: string, metric: string) =>
      `Where the money went between ${start} and ${end}, measured as ${metric}.`,
    heroLabel: (metric: string) => `Total cost for the selected period · ${metric}`,
    // Takes the already-formatted unit ("30 days"), not the raw count as well.
    // It took both and rendered "vs the previous 30 30 days".
    versus: (unit: string) => `vs the previous ${unit}`,
    lensBilled: 'Billed',
    lensEffective: 'Effective',
    lensList: 'List',
    lensBilledHint: 'on the invoice',
    lensEffectiveHint: 'amortized to workloads',
    lensListHint: 'before discounts',
    runRateDaily: 'Daily run rate',
    runRateMonthly: 'Monthly run rate',
    runRateFoot: 'average over the period',
    allocatable: 'Allocatable cost',
    allocatableFoot: (amount: string) => `${amount} unallocated`,
    savingsRate: 'Realized discount rate',
    savingsRateFoot: (amount: string) => `${amount} below list`,
    nextExpiry: 'Next commitment expiry',
    nextExpiryFoot: (count: number, monthly: string) =>
      `${count} commitment${count === 1 ? '' : 's'} · ${monthly} a month`,
    anomaliesDetected: 'Anomalies detected',
    anomaliesFoot: (amount: string) => `${amount} estimated impact`,
    trendTitle: (grain: 'daily' | 'monthly'): string =>
      grain === 'monthly' ? 'Monthly cost trend' : 'Daily cost trend',
    trendSub: (metric: string) =>
      `${metric} per bucket. Switch to the service breakdown to see what makes up each bar.`,
    trendMarkers: (n: number) =>
      `Vertical rules mark the ${n} detected ${n === 1 ? 'anomaly' : 'anomalies'}.`,
    topServicesTitle: 'Top services over time',
    topServicesSub:
      'The five largest services by period total, on one shared money axis — so a $9k service and a $200 one do not draw the same height.',
    // The trade-off is stated because the chart makes it. Same data, opposite
    // choice from the sentence above, and a reader who does not know which one
    // they are looking at can misread either.
    topServicesPanelsSub:
      'The same five, one panel each, every panel scaled to its own peak — printed on it. Use this to read the shapes; the heights are not comparable. Hover marks the same bucket in every panel.',
    panelLabel: (service: string, total: string, peak: string) =>
      `${service}: ${total} over the period, peaking at ${peak}.`,
    panelsScale: (start: string, end: string) => `${start} – ${end}, each panel scaled to itself.`,
    rankingTitle: 'Cost ranking by service',
    rankingSub: 'Period total, largest first.',
    moversTitle: 'Key changes against the preceding period',
    moversSub: (start: string, end: string): string =>
      `Every service, this window against ${start} – ${end} — the preceding window of equal length. A service that stopped counts as a decrease.`,
    moverUp: 'increase',
    moverDown: 'decrease',
    noComparison: 'No comparable preceding period is available from this source.',
    moversTotals: (previous: string, current: string) =>
      `${previous} previously versus ${current} now.`,
    findingsTitle: 'What stands out',
    findingsSub: 'Ranked by the money involved, whatever kind of thing it is.',
    findingsQuiet: 'Nothing in this period needs attention.',
    findingsQuietFoot:
      'Said plainly so that the period which does need attention reads differently.',
    findingSpendMoved: (change: string, absolute: string, window: string) =>
      `Spend is ${change} against ${window} — ${absolute}.`,
    // Both drivers are shown together, one rising and one falling, so the
    // direction cannot live in the share — that is a contribution and is always
    // positive. Without the verb the two lines read as the same claim twice.
    findingDriver: (service: string, share: string, amount: string, rose: boolean) =>
      rose
        ? `${service} accounts for ${share} of that movement — up ${amount}.`
        : `${service} accounts for ${share} of that movement — down ${amount}.`,
    findingAnomaly: (count: number, impact: string) =>
      `${count} anomalies detected in this period, ${impact} of impact.`,
    findingCliff: (count: number, date: string, amount: string) =>
      `${count} commitments worth ${amount} a month expire on ${date}.`,
    // Untagged, specifically. Cost tagged with a value the org chart does not
    // know is a different gap needing a different fix, and this number does not
    // include it.
    findingUntagged: (ratio: string, amount: string) =>
      `${ratio} of this period's cost carries no tag — ${amount}.`,
    // The largest overrun by name, and the rest as a count. Naming six budgets
    // one per line is what /budgets is for; this is the sentence that sends
    // somebody there.
    findingBudget: (name: string, amount: string, breached: boolean, others: number) => {
      const one = breached
        ? `${name} is ${amount} over its monthly budget`
        : `${name} is forecast ${amount} over its monthly budget`
      return others > 0
        ? `${one}, and ${others} other budgets are over or forecast over.`
        : `${one}.`
    },
    findingOptimization: (amount: string, quickWin: string) =>
      `${amount} a month of workload savings identified, ${quickWin} of it low effort and reversible.`,
    findingUnitCost: (label: string, change: string, window: string) =>
      `Cost per ${label} is ${change} against ${window}.`,
  },

  explorer: {
    title: 'Explorer',
    description:
      'Pivot spend across any FOCUS dimension. The same query shape backs the MCP tools, so an agent can ask exactly what you can.',
    groupBy: 'Group by',
    resultsTitle: (metric: string, dimension: string) => `${metric} by ${dimension}`,
    resultsSub: (start: string, end: string, topN: number) =>
      `${start} to ${end} · top ${topN} shown, remainder grouped as Other.`,
    partialBuckets: ' The first and last buckets are partial months.',
    rankedTitle: 'Ranked totals',
    rankedSub: (total: string) => `Sums to ${total} across the period.`,
    averageDaily: 'Daily average',
    averageMonthly: 'Monthly average',
  },

  allocation: {
    title: 'Allocation',
    description:
      'Showback grouped by tag or by account. Cost with no owner is shown, never quietly spread — the gap is the backlog, and hiding it removes the only reason anyone would close it.',
    allocateBy: 'Allocate by',
    sharedCost: 'Shared cost',
    tagTeam: 'Team',
    tagService: 'Service',
    tagEnv: 'Environment',
    tagAccount: 'Account',
    // Lowercase, and separate from the labels above, because these go inside
    // sentences. "26% has no Team" reads as a proper noun; "26% has no team"
    // reads as the fact it is.
    nounTeam: 'team',
    nounService: 'service',
    nounEnv: 'environment',
    nounAccount: 'account',
    totalLabel: (metric: string) => `Total ${metric}`,
    attributed: 'Attributed',
    attributedFoot: (share: string) => `${share} of the total`,
    unallocated: 'Unallocated',
    unallocatedNoTag: (share: string, noun: string) => `${share} has no ${noun}`,
    unallocatedSpread: (owners: number) => `spread across ${owners} owners`,
    owners: 'Owners',
    ownersFoot: (noun: string) => `distinct ${noun} values`,
    reconcile: (total: string) =>
      `Whatever the strategy, attributed plus unallocated always equals ${total} — the numbers reconcile to the invoice by construction.`,
    // Both halves take the grouping noun, because this screen groups by account
    // as well as by tag now and "tagged but unmapped" is simply false for an
    // account id — nobody tagged it and nobody could.
    unallocatedSplit: (untagged: string, unmapped: string, noun: string) =>
      `${untagged} with no ${noun} · ${unmapped} unmapped — two different fixes`,
    mappingActive: 'Org mapping is active.',
    mappingActiveBody: (rules: number) =>
      `${rules} rules resolve tag values to entities as of each charge date, so a team that renamed stays one row and a reorg does not rewrite the months before it.`,
    mappingMalformed: 'The org mapping file could not be read.',
    unmappedTitle: 'Values with no mapping',
    // No article before an interpolated noun: "a account" and "a environment"
    // are both reachable, and the article cannot agree with a word chosen at
    // runtime. Same reason the Korean strings write `이(가)`.
    unmappedSub: (cost: string, noun: string) =>
      `${cost} carries ${noun} values the org chart does not know. This is a different problem from cost carrying no ${noun} at all: the charge already says who ran it, and the mapping has not caught up.`,
    colValue: (noun: string) => `${noun} value`,
    wasteTitle: 'Commitment nobody used, by who benefited',
    wasteSub: (pool: string) =>
      `${pool} of commitment was paid for and not consumed in this period. It carries no tag, because there is nothing to tag — so it sits in unallocated beside resources somebody could actually go and label.`,
    // Stated where the numbers are, not only in a document. The card is beside
    // the allocation and not inside it, and the reason is this sentence.
    wasteBasis:
      'Apportioned by the discount each owner actually received — list cost minus effective cost. That includes discounts a commitment did not cause, so this is an estimate and it never changes the figures below.',
    wasteUnattributed: (pool: string) =>
      `${pool} cannot be apportioned: no owner in this period received a measurable discount. A commitment bought and used by nothing has no beneficiary to charge, and spreading it evenly would invent one.`,
    byDepartmentTitle: 'By department',
    byDepartmentSub:
      'Rolled up through the mapping in force on each charge, not through today’s org chart.',
    caveatTitle: (noun: string) => `Grouping is on the raw ${noun} tag.`,
    caveatBody: (noun: string) =>
      `If the ${noun} is renamed, historical figures here move with it — a reorg silently rewrites the past. An effective-dated org mapping is what fixes that; none is configured.`,
    // An account id does not rename, so the caveat above does not apply to it.
    // What is wrong without a mapping is different and worth saying instead of
    // repeating a warning that is false here.
    caveatAccountTitle: 'Grouping is on the raw account id.',
    caveatAccountBody:
      'Twelve digits is not an owner. An account rule in the org mapping gives each one a name and a department, and unlike a tag value the id cannot drift out from under it.',
    byTagTitle: (noun: string) => `Cost by ${noun}`,
    byTagSub: (metric: string, start: string, end: string) => `${metric}, ${start} to ${end}.`,
    emptyBar: (noun: string) => `No charge in this period is attributed to any ${noun}.`,
    breakdownTitle: 'Breakdown',
    breakdownSub: 'Direct attribution versus assigned shared cost.',
    colOwner: 'Owner',
    colDirect: 'Direct',
    colShared: 'Shared',
    strategyUnallocated: 'Show unallocated',
    strategyUnallocatedDesc: 'Untagged cost stays in its own line and is never attributed to a team.',
    strategyProportional: 'Spread proportionally',
    strategyProportionalDesc: 'Untagged cost is distributed in proportion to each owner’s direct spend.',
    strategyEven: 'Spread evenly',
    strategyEvenDesc: 'Untagged cost is split equally between owners, regardless of size.',
  },

  coverage: {
    title: 'Tag coverage',
    description:
      'Coverage measured in money, not in resource count. A thousand untagged Lambda functions costing $4 matter less than one untagged database costing $9,000 — ranking by count sends teams to clean the cheapest corner of the estate first.',
    fullyTagged: 'Fully tagged',
    targetFoot: (target: string, status: string) => `against a ${target} target · ${status}`,
    targetMet: 'met',
    targetShort: (gap: string) => `${gap} short`,
    taggableCost: 'Taggable cost',
    taggableFoot: 'usage charges with a resource',
    unattributable: 'Unattributable',
    unattributableFoot: 'missing at least one required tag',
    requiredTags: 'Required tags',
    tagCardTitle: (tag: string) => `${tag} tag`,
    tagCardSub: (amount: string, metric: string, tag: string) =>
      `${amount} of ${metric} carries no ${tag}.`,
    coveredFoot: (amount: string) => `${amount} covered`,
    meterLabel: (tag: string) => `${tag} tag coverage`,
    aboveTarget: (target: string) => `Above the ${target} target`,
    belowTarget: (target: string) => `Below the ${target} target`,
    worstTitle: 'Worst offenders',
    worstSub:
      'Ranked by the cost you cannot attribute, so the top of this list is where an hour of tagging work pays the most.',
    worstEmpty: 'Every taggable charge in this period carries all required tags.',
    colResource: 'Resource',
    colAccount: 'Account',
    colService: 'Service',
    colMissing: 'Missing',
    // A hint about where to look, never an attribution. Cost is allocated by
    // tags and accounts; a name is evidence of a convention, not of ownership.
    colWouldMap: 'Would map to',
    noPattern: 'no pattern matches',
    colCost: 'Cost',
    unnamed: '(unnamed)',
    resourceDetailUnavailable:
      'Resource-level detail is unavailable for this range. Cost Explorer only returns it for the last 14 days.',
  },

  budgets: {
    title: 'Budgets',
    description: (month: string) =>
      `Month-to-date actuals against plan for ${month}, with a straight-line projection to month end. The projection is deliberately naive — a run-rate is something a finance partner can argue with, which is worth more than an accurate model nobody can interrogate.`,
    tracked: 'Budgets tracked',
    alreadyOver: 'Already over',
    alreadyOverFoot: 'actual exceeds the limit',
    forecastBreach: 'Forecast to breach',
    forecastBreachFoot: 'on current run rate',
    totalPlanned: 'Total planned',
    totalPlannedFoot: 'across all scopes',
    emptyTitle: 'No budgets defined',
    emptyBody: 'Budgets arrive with a provider connection, or can be authored here once M4 lands.',
    scopeTeam: 'Team',
    scopeAccount: 'Account',
    ofPlanForecast: (share: string) => `${share} of plan forecast`,
    ofLimit: (limit: string) => `of ${limit}`,
    meterLabel: (name: string) => `${name} utilization`,
    overAlready: 'Over budget already',
    forecastOver: (amount: string) => `Forecast ${amount} over`,
    forecastUnder: (amount: string) => `Forecast ${amount} under`,
  },

  changes: {
    title: 'Change analysis',
    navLabel: 'Change analysis',
    description:
      'Why the total moved. Every contribution reconciles to the delta — a decomposition that does not add up invites "so where did the rest go", and there is no good answer to that.',
    ratesTitle: 'Period-over-period change',
    ratesSub: 'Change in total cost against the immediately preceding period. Click a bar to scope the analysis below to that period.',
    partialFinal: (period: string) =>
      `${period} is still in progress, so its bar is a part-month and reads as a fall. The analysis below defaults to the last complete period; click that bar to inspect it anyway.`,
    increase: 'Increase',
    decrease: 'Decrease',
    contributionTitle: 'Contribution by service',
    contributionSub: (from: string, to: string) =>
      `${from} → ${to}, by service. The bars sum to the change stated above, so the tail is folded rather than dropped.`,
    opening: 'Previous',
    closing: 'Current',
    otherStep: 'Everything else',
    summaryTitle: 'Key changes against the previous period',
    summarySub: 'The five largest increases and decreases by amount.',
    increaseFactors: 'Increase drivers',
    decreaseFactors: 'Decrease drivers',
    noPrior: 'No preceding period to compare against in this range.',
    shareOfChange: 'Share of movement',
    colService: 'Service',
    colPrevious: 'Previous',
    colCurrent: 'Current',
    colChange: 'Change',
  },

  filtersExtra: {
    quickPick: 'Quick pick',
    rangeLabel: 'Period',
    rangeFrom: 'From month',
    rangeTo: 'To month',
    year: (y: string) => `${y}`,
    topN: 'Top N',
    all: 'All',
    compareBasis: 'Compare against',
    breakdown: 'Breakdown',
    totalOnly: 'Total only',
    byService: 'By service',
    layout: 'Layout',
    overlaid: 'Overlaid',
    separate: 'Separate',
    periodTotal: 'Period total',
    lastPeriod: 'Last period',
  },

  recommendations: {
    title: 'AWS purchase recommendations',
    sub: (lookback: number, term: number) =>
      `${term}-year No Upfront, from a ${lookback}-day lookback. AWS's own figures, reported rather than endorsed.`,
    caveat:
      'These come from Cost Explorer Recommendations. A commitment purchase cannot be undone, so re-verify usage before acting — and note that the vendor recommending the purchase is the one selling it.',
    colTarget: 'Target',
    colQuantity: 'Recommended',
    colOnDemand: 'Monthly on-demand',
    colCommitment: 'Monthly commitment',
    colSavings: 'Monthly saving',
    colRate: 'Saving rate',
    total: 'Total',
    perYear: (amount: string) => `≈ ${amount} / year`,
    none: 'AWS has no purchase recommendation for this account right now.',
    unavailable:
      'Purchase recommendations need ce:GetSavingsPlansPurchaseRecommendation and ce:GetReservationPurchaseRecommendation, which this deployment has not been granted.',
  },

  commitments: {
    title: 'Commitments',
    description:
      'Savings Plans and Reserved Instances: what expires when, whether you bought enough, and whether you used what you bought. Coverage and utilization are different questions with opposite remedies, so they are never combined into one score.',
    navLabel: 'Commitments',

    gapReservationUtilization:
      'Cost Explorer returned no reservation utilization for this window, so the utilization, unused-commitment, and savings figures below cover Savings Plans only. The reservations in the inventory are not represented in them, and the real saving is higher than shown.',
    gapUnsupported:
      'This provider does not report commitments. Reservations and savings plans are a separate Azure API, and an empty portfolio here would read as "you have none" — which is a clean bill of health for a question that was never asked.',
    gapInventory:
      'Commitment expiry dates are unavailable. They need savingsplans:DescribeSavingsPlans and rds:DescribeReservedDBInstances, which Cost Explorer does not provide. Coverage and utilization below are unaffected.',
    expiryTitle: 'Expiring soon',
    expirySub: (days: number) => `Commitments ending within ${days} days, grouped by the day they end.`,
    expiryNone: 'Nothing expires in the next 30 days.',
    cliffHeadline: (count: number, date: string) =>
      `${count} commitment${count === 1 ? '' : 's'} expire together on ${date}`,
    daysRemaining: (days: number) => `${days} days left`,
    cliffBody: (monthly: string, impact: string) =>
      `${monthly} a month of cover ends on one day. Left to lapse, the workloads revert to on-demand pricing and the bill rises by roughly ${impact} a month.`,
    impactEstimated:
      'Estimated. Cost Explorer reports savings for the whole portfolio, not per commitment, so this is apportioned by commitment size — it assumes a uniform discount rate.',
    cliffAction:
      'Re-price against current usage before renewing. Buying the same shape again is how estates end up committed to a workload they no longer run.',

    deepDiveSection: 'Commitment deep dive',
    deepDiveNote:
      'The cards below follow the same period filter as everything above. The breakdown starts on the largest service in the selected window; change it here.',
    breakdownTitle: (service: string): string => `${service} cost breakdown`,
    breakdownSub:
      'Stacked by pricing unit. Instance hours rising and storage or I/O rising call for different actions — a single total cannot tell them apart.',
    breakdownService: 'Analyze',
    breakdownEmpty: 'No charges for this service in the selected period.',
    coverageTitle: 'Coverage and utilization',
    coverageSub:
      'Same percentage axis. Coverage is the share of eligible spend that a commitment paid for; utilization is the share of the commitment that was actually consumed.',
    coverage: 'Coverage',
    utilization: 'Utilization',
    coverageStat: 'Average coverage',
    coverageFoot: 'of eligible spend',
    utilizationStat: 'Average utilization',
    utilizationFoot: 'of commitment consumed',

    lossChartTitle: 'Loss structure over time',
    lossChartSub:
      'Unused commitment against uncovered on-demand, on one money axis. When the two cross over, the right action reverses — a single netted figure would draw a flat line through that and recommend nothing.',
    lossTitle: 'Loss structure',
    lossSub:
      'Two different mistakes, never netted. Money already spent on cover you did not use, against a discount you were eligible for and did not take.',
    unusedCommitment: 'Unused commitment',
    unusedFoot: 'money burnt — paid for, not consumed',
    uncoveredOnDemand: 'Uncovered on-demand',
    uncoveredFoot: 'discount missed — eligible, not covered',
    savings: 'Realized savings',
    savingsFoot: 'against on-demand rates',
    postureOver: 'Over-committed — you are paying for cover you do not use.',
    postureUnder: 'Under-committed — eligible spend is running at on-demand rates.',
    postureBalanced: 'Balanced — neither loss dominates.',

    inventoryTitle: 'Commitment inventory',
    inventorySub: (count: number) => `${count} active commitments.`,
    colType: 'Type',
    colScope: 'Covers',
    colQuantity: 'Qty',
    colPayment: 'Payment',
    colMonthly: 'Monthly',
    colEnds: 'Ends',
    colRemaining: 'Remaining',
    stateActive: 'Active',
    stateExpiring: 'Expiring',
    stateExpired: 'Expired',
    stateQueued: 'Queued',
    paymentNoUpfront: 'No upfront',
    paymentPartialUpfront: 'Partial upfront',
    paymentAllUpfront: 'All upfront',
    paymentUnknown: 'Unknown',
    empty: 'No commitments found in the connected accounts.',
    expired: 'expired',
  },

  anomalies: {
    title: 'Anomalies',
    description:
      'Cost spikes worth a look, with the estimated spend above baseline. Detection runs against the live API rather than the billing export — the export lags roughly three days, which is long enough for a runaway job to cost real money before it appears.',
    open: 'Open anomalies',
    estimatedImpact: 'Estimated impact',
    estimatedImpactFoot: 'spend above baseline',
    largest: 'Largest single event',
    medianLag: 'Median detection lag',
    medianLagValue: '1 day',
    medianLagFoot: 'vs ~3 days for the billing export',
    emptyTitle: 'No anomalies detected',
    emptyBody: 'Spending has tracked its baseline across the whole period.',
    none: 'No anomalies detected in this period.',
    impactHigh: 'High impact',
    impactMedium: 'Medium impact',
    impactLow: 'Low impact',
    window: (start: string, end: string, detected: string, baseline: string) =>
      `${start} → ${end} · detected ${detected} · baseline ${baseline}/day`,
    investigate: 'Investigate in Explorer →',
  },

  connections: {
    title: 'Connections',
    description: 'Cloud accounts this dashboard reads from, and what each one is permitted to do.',
    accountsConnected: 'Accounts connected',
    runningOn: 'Running on',
    apiSpend: 'API spend this instance',
    apiSpendFoot: (requests: number, ceiling: string) =>
      `${requests} billable requests · ceiling ${ceiling}`,
    resourceHistory: 'Resource-level history',
    resourceHistoryValue: '14 days',
    resourceHistoryFoot: 'Cost Explorer limit',
    connected: 'Connected',
    unavailable: 'Unavailable',
    crossAccountRole: 'cross-account role',
    hostIdentity: 'host identity',
    checkActions: 'Check these actions:',
    capabilitiesTitle: 'What this deployment can do',
    capabilitiesSub: 'Bounded by design, not by backlog.',
    capabilityRead:
      'Read Cost Explorer, Budgets, and Cost Anomaly Detection. Nothing else, and nothing writable — the published IAM policy contains only Get*, List*, Describe* and View* actions, and CI fails the build if that stops being true.',
    capabilityCredentials: (source: string) =>
      `Hold no credential. This deployment's identity comes from ${source}, and each member account is reached by a short-lived STS session guarded with an ExternalId. There is no AWS_ACCESS_KEY_ID variable on any host.`,
    capabilityBudget:
      'Refuse to overspend. Cost Explorer bills per paginated request, so results are cached and a per-instance ceiling stops a wide query from paging indefinitely.',
    emptyTitle: 'No cloud account is connected',
    emptyBody: (reason: string) =>
      `Running on the generated FOCUS dataset. ${reason} Seed mode is not a placeholder that goes away — it stays the contributor and demo path, so the project can be developed and reviewed without anyone needing an AWS account.`,
    setupTitle: 'Connecting AWS',
    setupSub: 'Two environment variables and a role.',
    setupStep1:
      'Deploy deploy/cloudformation/finops-readonly-role.yaml (or the Terraform module) into each account you want to read.',
    setupStep2:
      'On Vercel, set FINOPS_AWS_HUB_ROLE_ARN to the role your OIDC token is trusted to assume. Self-hosted on AWS, leave it unset — the task, pod, or instance role already is the identity.',
    setupStep3:
      'Set FINOPS_AWS_ACCOUNTS to a JSON array of { id, name, roleArn, externalId }. An entry with a roleArn and no externalId is rejected at startup rather than silently accepted.',
    neverTitle: 'What it will never do',
    neverSub: 'Permanent non-goals.',
    never1: 'Request a write permission of any kind.',
    never2: 'Modify a cloud resource. Recommendations are surfaced; acting stays with you.',
    never3: 'Purchase or modify a commitment.',
  },

  unitEconomics: {
    title: 'Unit economics',
    description:
      'What it costs to serve one unit of business output. Absolute spend rising says nothing on its own — a bill that grows with the business is working as intended. Cost per unit separates the two: it rises only when the estate got less efficient at doing the same thing.',
    metric: 'Metric',
    costPerUnit: (unit: string) => `Cost per ${unit}`,
    latestComplete: 'Latest complete period',
    latestCompleteFoot: (period: string) => `${period} · partial periods excluded`,
    volume: (unit: string) => `${unit} volume`,
    volumeFoot: 'business output over the selected range',
    spend: 'Total spend',
    spendFoot: 'the numerator, unchanged from every other screen',
    efficiency: 'Change vs previous period',
    efficiencyBetter: 'cheaper per unit',
    efficiencyWorse: 'more expensive per unit',
    efficiencyFlat: 'unchanged',
    elasticityTitle: 'Does the bill move with traffic?',
    // The horizon is named because the answer depends on it, and the range
    // picker changes the horizon. Against the seeded estate the same account
    // reads 79% over 90 days and 94% over 12 months — not a contradiction, but
    // a reader flipping between them deserves to be told why.
    elasticitySub: (periods: number, unit: string, daily: boolean) =>
      `Cost fitted against ${unit} volume across ${periods} fully covered ${daily ? 'days' : 'months'}. Over a longer horizon this usually reads as more elastic: capacity gets adjusted between months, not between days.`,
    elasticityTooShort: (min: number) =>
      `Needs at least ${min} fully covered periods. A shorter window still produces a slope, and it looks exactly as authoritative as a real one.`,
    elasticityUnavailable:
      'Not enough to fit a line through — widen the range, or check that the metric covers the periods on screen. Volume that never varied cannot explain cost that did, and that is the other reason this is blank.',
    posture: {
      elastic: 'Cost tracks traffic, close to one for one. This is what elastic infrastructure looks like.',
      'partly-elastic':
        'Cost responds to traffic, but a large part of the bill does not move with it. The fixed floor below is where that part is.',
      fixed:
        'The bill barely responds to traffic. Capacity is provisioned for a peak, or for nothing — and the efficiency will look excellent right up until traffic falls and the bill does not follow.',
      superlinear:
        'Cost is growing faster than traffic. Efficiency falls as the product succeeds, which is the cause behind a rising cost per unit rather than another way of stating it.',
      unrelated:
        'Volume does not explain the cost movement in this window, so no posture is claimed. A line fitted through unrelated numbers still returns a confident slope and an intercept to four decimal places.',
    },
    elasticityFixed: 'Always-on cost',
    elasticityFixedFoot: (share: string) => `${share} of average spend, per period`,
    elasticityMarginal: (unit: string) => `Cost per additional ${unit}`,
    elasticityMarginalFoot: (unit: string) => `at the margin, not the average per ${unit}`,
    elasticityResponse: 'Response to traffic',
    elasticityResponseFoot: 'cost movement per 1% of volume; 100% is one for one',
    elasticityFit: 'Fit',
    elasticityFitFoot: 'how much of the cost movement volume accounts for',
    elasticityPeriods: 'Periods',
    elasticityPeriodsFoot: 'in the fit',
    // The half that is genuinely not built, said where somebody might otherwise
    // assume it is.
    elasticityHourly:
      'This measures periods, not hours. Whether the fleet scales down at night is a different question: a workload running flat around the clock and one that doubles at noon look identical here if their daily totals track daily traffic. Hourly cost is kept for 14 days and this source reports daily.',
    trendTitle: (unit: string) => `Cost per ${unit} over time`,
    trendSub:
      'Spend and volume are drawn together so a rise in one can be read against the other. A period the metric does not fully cover is marked and left out of the comparison.',
    tableTitle: 'By period',
    colPeriod: 'Period',
    colCost: 'Cost',
    colVolume: 'Volume',
    colPerUnit: 'Per unit',
    colChange: 'Change',
    partial: 'partial',
    partialTitle: (covered: number, expected: number) =>
      `The metric covers ${covered} of ${expected} days in this period, so the ratio would divide a full period of cost by part of its volume.`,
    noData: 'No business metrics are configured.',
    setupTitle: 'How to add one',
    setupBody:
      'Write a CSV with one row per metric per day and point FINOPS_METRICS_PATH at it. Any GROUP BY produces this shape directly.',
    setupExample:
      'metric,unit,aggregation,date,value\norders,order,sum,2026-08-01,12034\nrequests,request,sum,2026-08-01,573118',
    setupAggregation:
      'aggregation is sum for a flow (orders, requests) and average for a stock (active users, provisioned seats). Summing a stock counts the same population once per day and reports a cost per unit roughly a month too low, on a chart that looks entirely normal.',
    malformed: 'The metrics file could not be read.',
    noOverlap:
      'The metrics file covers no day in the selected range. Widen the range, or check the dates in the file.',
  },

  digest: {
    title: (period: string) => `FinOps digest — ${period}`,
    partialPeriod: (period: string) =>
      `${period} has not finished. Figures are partial and the comparison is not like-for-like.`,
    spend: (metric: string, amount: string) => `${metric} ${amount}`,
    versus: (change: string, period: string, absolute: string) =>
      `${change} vs ${period} (${absolute})`,
    noComparison: 'no comparable previous period',
    unitLine: (unit: string, amount: string) => `Cost per ${unit} ${amount}`,
    up: 'Up',
    down: 'Down',
    moverLine: (name: string, amount: string, share: string) =>
      `${name} ${amount} (${share} of the movement)`,
    anomalies: (count: number) => `Anomalies (${count})`,
    anomalyLine: (date: string, service: string, account: string, impact: string, cause: string) =>
      `${date} ${service} / ${account} ${impact} — ${cause}`,
    budgets: (count: number) => `Budgets over or forecast over (${count})`,
    budgetLine: (name: string, actual: string, limit: string, state: string) =>
      `${name} ${actual} of ${limit} — ${state}`,
    budgetOver: 'over',
    budgetForecast: 'forecast over',
    quiet: 'Nothing needs attention this period.',
    more: (count: number) => `and ${count} more`,
    // The same heading the dashboard card carries, deliberately. A reader who
    // sees both should recognise the second as the first, not wonder whether
    // two different things are being reported.
    stands: 'What stands out',
  },

  optimization: {
    title: 'Workload optimization',
    description:
      'What to stop running, rather than what to pay less for. Commitments lower the rate on what you use; this is the other half — capacity nothing is using, sizes nothing needs, and generations there is no reason to still be on.',
    identified: 'Identified monthly saving',
    identifiedFoot: (resources: string) => `across ${resources} resources`,
    quickWinValue: 'Available this week',
    quickWinFoot: 'low effort and reversible',
    largest: 'Largest single item',
    largestFoot: (resource: string) => resource,
    affected: 'Resources',
    affectedFoot: 'with at least one recommendation',
    quickWinsTitle: 'Quick wins',
    quickWinsSub:
      'Low or very low effort, and reversible. Effort is the filter, not the sort — everything that reaches this list is already quick, so the order is what each one is worth.',
    byActionTitle: 'By action',
    byActionSub: 'Delete and Stop are capacity nothing is using. The rest are judgements about size.',
    tableTitle: 'All recommendations',
    colResource: 'Resource',
    colAction: 'Action',
    colCurrent: 'Now',
    colRecommended: 'Recommended',
    colSaving: 'Monthly saving',
    colEffort: 'Effort',
    action: {
      Delete: 'Delete',
      Stop: 'Stop',
      Rightsize: 'Rightsize',
      ScaleIn: 'Scale in',
      Upgrade: 'Upgrade',
      MigrateToGraviton: 'Migrate to Graviton',
    },
    effort: {
      VeryLow: 'Very low',
      Low: 'Low',
      Medium: 'Medium',
      High: 'High',
      VeryHigh: 'Very high',
    },
    restart: 'restart',
    oneWay: 'not reversible',
    caveatTitle: 'These estimates do not add up, and are not meant to.',
    caveatBody:
      'Each figure assumes the others are not taken. Rightsizing an instance that a Savings Plan already covers saves less than the sum of the two suggests, and commitment purchases are deliberately left off this screen because the Commitments page already reports them — adding the two totals together would count the same dollars twice.',
    unavailableTitle: 'No workload recommendations',
    empty: 'No recommendations were returned for this estate.',
  },

  notices: {
    seedTitle: 'Synthetic data.',
    seedBody: (start: string, end: string, rows: string) =>
      `Every figure here comes from a generated FOCUS 1.2 dataset covering ${start} to ${end} (${rows} charge records) — no cloud account is connected. Connect AWS to replace it.`,
    exposureTitle: 'This deployment is not access-protected.',
    exposureBody:
      'Anyone who can reach it can read this cloud bill. Set FINOPS_BASIC_AUTH_USER and FINOPS_BASIC_AUTH_PASSWORD to turn on the built-in gate, which covers /api/mcp as well. If something in front of this already authenticates requests, record that with FINOPS_AUTH_MODE=external.',
    exposureAdvice: {
      vercel:
        'Vercel Authentication covers preview deployments on every plan but leaves the production domain public below Pro.',
      aws: 'If this sits behind an internet-facing load balancer, add an authentication action to the listener or move it to an internal one.',
      container: 'A published container port is reachable by anything that can route to the host.',
      local: '',
    },
  },
}

/**
 * Deliberately not `as const`.
 *
 * With it, every value would be a string *literal* type and a translation would
 * have to repeat the English text verbatim to typecheck — the opposite of the
 * point. Widened, this is the shape: same keys, same function signatures, any
 * string.
 */
export type Dictionary = typeof en
