import type { Dictionary } from './en'

/**
 * Korean.
 *
 * Typed as `Dictionary`, so a key that goes missing here fails the build rather
 * than silently rendering English next to a Korean sentence.
 *
 * Two translation choices worth recording, because both were judgement calls:
 *
 * - **FOCUS column names are transliterated, not translated.** `EffectiveCost`
 *   stays "실질 비용" in prose but the spec term is kept where it identifies a
 *   column, because an operator comparing this screen against the FOCUS
 *   specification or an AWS export needs the same word in both places.
 * - **"상각" over "분할상환"** for amortized. It is the term Korean cloud cost
 *   reports actually use, including AWS Korea's own console copy.
 */
export const ko: Dictionary = {
  locale: {
    label: '언어',
    switchTo: (language: string) => `${language}(으)로 전환`,
  },

  nav: {
    brand: 'FinOps',
    analyse: '분석',
    govern: '관리',
    configure: '설정',
    overview: '개요',
    explorer: '탐색',
    changes: '증감 분석',
    allocation: '비용 배분',
    unitEconomics: '단위 경제성',
    coverage: '태그 커버리지',
    budgets: '예산',
    commitments: '약정',
    optimization: '워크로드 최적화',
    anomalies: '이상 징후',
    connections: '연결',
    appearance: '화면',
    themeLight: '밝게',
    themeDark: '어둡게',
    themeAuto: '자동',
    themeGroup: '색상 테마',
    main: '주 메뉴',
    account: '계정',
    signIn: '로그인',
    signOut: '로그아웃',
    roleViewer: '뷰어',
    roleAdmin: '관리자',
  },

  filters: {
    period: '기간',
    metric: '비용 기준',
    groupBy: '분류 기준',
    dimension: '디멘션',
    tag: '태그',
    strategy: '공유 비용',
  },

  ranges: {
    '7d': '최근 7일',
    '30d': '최근 30일',
    '90d': '최근 90일',
    '6m': '최근 6개월',
    '12m': '최근 12개월',
    all: '전체 기간',
  },

  metrics: {
    EffectiveCost: '상각 비용',
    BilledCost: '청구 비용',
    ListCost: '온디맨드 정가',
    ContractedCost: '계약 단가',
    effectiveDescription:
      '약정 할인을 실제로 사용한 워크로드에 상각해 배분합니다. 팀별 배분과 쇼백에는 이 기준을 쓰세요. FOCUS EffectiveCost / AWS NetAmortizedCost.',
    billedDescription: '해당 기간 인보이스에 실제로 찍히는 금액입니다. 재무 대사에는 이 기준을 쓰세요.',
    listDescription: '할인 적용 전 온디맨드 공시 단가입니다. 할인이 얼마를 벌어주는지 측정할 때 쓰세요.',
    contractedDescription: '약정 할인 적용 전, 협상된 단가입니다.',
  },

  columns: {
    BillingAccountId: '결제 계정 ID',
    BillingAccountName: '결제 계정',
    SubAccountId: '계정 ID',
    SubAccountName: '계정',
    ServiceName: '서비스',
    ServiceCategory: '서비스 분류',
    RegionId: '리전 ID',
    RegionName: '리전',
    ResourceId: '리소스 ID',
    ResourceName: '리소스',
    ResourceType: '리소스 유형',
    ChargeCategory: '과금 분류',
    ChargeDescription: '과금 설명',
    CommitmentDiscountType: '약정 유형',
    CommitmentDiscountStatus: '약정 상태',
    PricingUnit: '과금 단위',
    SkuId: 'SKU',
    ProviderName: '프로바이더',
    PublisherName: '퍼블리셔',
    InvoiceIssuerName: '인보이스 발행자',
    BilledCost: '청구 비용',
    EffectiveCost: '상각 비용',
    ListCost: '온디맨드 정가',
    ContractedCost: '계약 단가',
  },

  common: {
    other: '기타',
    untagged: '태그 없음',
    total: '합계',
    none: '(없음)',
    tableView: '표로 보기',
    period: '기간',
    value: '값',
    share: '비중',
    change: '증감',
    noData: '이 기간에는 데이터가 없습니다.',
    days: (n: number) => `${n}일`,
    months: (n: number) => `${n}개월`,
    viewDetail: '보기',
  },

  overview: {
    title: '개요',
    description: (start: string, end: string, metric: string) =>
      `${start} ~ ${end} 기간의 비용 흐름입니다. ${metric} 기준.`,
    heroLabel: (metric: string) => `선택 기간 총비용 · ${metric}`,
    versus: (unit: string) => `직전 ${unit} 대비`,
    lensBilled: '청구',
    lensEffective: '상각',
    lensList: '온디맨드',
    lensBilledHint: '인보이스 기준',
    lensEffectiveHint: '워크로드에 상각 배분',
    lensListHint: '할인 이전',
    runRateDaily: '일 평균 지출',
    runRateMonthly: '월 평균 지출',
    runRateFoot: '기간 평균',
    allocatable: '배분 가능 비용',
    allocatableFoot: (amount: string) => `미배분 ${amount}`,
    savingsRate: '실현 할인율',
    savingsRateFoot: (amount: string) => `정가 대비 ${amount} 절감`,
    nextExpiry: '가장 가까운 약정 만료',
    nextExpiryFoot: (count: number, monthly: string) => `약정 ${count}건 · 월 ${monthly}`,
    anomaliesDetected: '이상 징후',
    anomaliesFoot: (amount: string) => `추정 영향 ${amount}`,
    trendTitle: (grain: 'daily' | 'monthly') =>
      grain === 'monthly' ? '월별 비용 추이' : '일별 비용 추이',
    trendSub: (metric: string) =>
      `구간별 ${metric}입니다. 「서비스별 분해」로 바꾸면 각 막대의 구성이 보입니다.`,
    trendMarkers: (n: number) => `세로선은 감지된 이상 징후 ${n}건입니다.`,
    topServicesTitle: '주요 서비스 월별 추이 (Top 5)',
    topServicesSub:
      '선택 기간 합계 상위 5개 서비스입니다. 동일한 금액 축을 사용합니다 — 월 $9,000짜리와 $200짜리가 같은 높이로 그려지지 않습니다.',
    topServicesPanelsSub:
      '같은 5개를 패널 하나씩으로 나눴습니다. 각 패널은 자기 최고값에 맞춰 그려지고, 그 값을 패널에 적어 뒀습니다. 모양을 읽는 데 쓰세요 — 높이끼리는 비교할 수 없습니다. 마우스를 올리면 모든 패널의 같은 구간이 함께 표시됩니다.',
    panelLabel: (service: string, total: string, peak: string) =>
      `${service}: 기간 합계 ${total}, 최고 ${peak}.`,
    panelsScale: (start: string, end: string) =>
      `${start} ~ ${end} · 각 패널은 자기 최고값 기준입니다.`,
    rankingTitle: '서비스별 비용 순위',
    rankingSub: '선택 기간 합계 기준 내림차순.',
    moversTitle: '직전 동일 기간 대비 핵심 변동',
    moversSub: (start: string, end: string): string =>
      `이번 구간 전체 서비스를 ${start} ~ ${end}, 즉 같은 길이의 직전 구간과 비교했습니다. 중단된 서비스도 감소로 잡힙니다.`,
    moverUp: '증가',
    moverDown: '감소',
    noComparison: '이 소스에서 비교할 직전 구간을 가져올 수 없습니다.',
    moversTotals: (previous: string, current: string) =>
      `직전 ${previous} → 현재 ${current}.`,
    findingsTitle: '눈에 띄는 것',
    findingsSub: '종류와 무관하게, 걸린 금액 순입니다.',
    findingsQuiet: '이 기간에 조치가 필요한 것은 없습니다.',
    findingsQuietFoot: '그렇지 않은 기간이 다르게 읽히도록, 이 경우엔 그렇다고 적습니다.',
    findingSpendMoved: (change: string, absolute: string, window: string) =>
      `지출이 ${window} 대비 ${change}입니다 — ${absolute}.`,
    findingDriver: (service: string, share: string, amount: string, rose: boolean) =>
      rose
        ? `그 변동의 ${share}가 ${service}이며, ${amount} 늘었습니다.`
        : `그 변동의 ${share}가 ${service}이며, ${amount} 줄었습니다.`,
    findingAnomaly: (count: number, impact: string) =>
      `이 기간에 이상치 ${count}건이 감지됐고, 영향은 ${impact}입니다.`,
    findingCliff: (count: number, date: string, amount: string) =>
      `월 ${amount} 규모의 약정 ${count}건이 ${date}에 만료됩니다.`,
    findingUntagged: (ratio: string, amount: string) =>
      `이 기간 비용의 ${ratio}에 태그가 없습니다 — ${amount}.`,
    findingBudget: (name: string, amount: string, breached: boolean, others: number) => {
      const one = breached
        ? `${name}이(가) 월 예산을 ${amount} 초과했습니다`
        : `${name}이(가) 월 예산을 ${amount} 초과할 것으로 예상됩니다`
      return others > 0
        ? `${one}. 초과했거나 초과가 예상되는 예산이 ${others}건 더 있습니다.`
        : `${one}.`
    },
    findingOptimization: (amount: string, quickWin: string) =>
      // `은(는)`, not `은`. The particle follows how the amount is *read*, and
      // that changes with the last digit — 9 is 구 and takes 는, 6 is 육 and
      // takes 은. Same reason the budget sentence writes `이(가)` for a name it
      // cannot see. Choosing one would be right about half the time.
      `월 ${amount}의 워크로드 절감이 식별됐고, 그중 ${quickWin}은(는) 노력이 낮고 되돌릴 수 있습니다.`,
    findingUnitCost: (label: string, change: string, window: string) =>
      `${label}당 비용이 ${window} 대비 ${change}입니다.`,
  },

  explorer: {
    title: '탐색',
    description:
      'FOCUS 디멘션 아무거나 기준으로 지출을 나눠 봅니다. MCP 도구도 같은 쿼리 형태를 쓰기 때문에, 에이전트도 사람과 똑같은 질문을 할 수 있습니다.',
    groupBy: '분류 기준',
    resultsTitle: (metric: string, dimension: string) => `${dimension}별 ${metric}`,
    resultsSub: (start: string, end: string, topN: number) =>
      `${start} ~ ${end} · 상위 ${topN}개 표시, 나머지는 「기타」로 묶음.`,
    partialBuckets: ' 첫 구간과 마지막 구간은 월의 일부만 포함합니다.',
    rankedTitle: '순위별 합계',
    rankedSub: (total: string) => `기간 합계 ${total}.`,
    averageDaily: '일 평균',
    averageMonthly: '월 평균',
  },

  allocation: {
    title: '비용 배분',
    description:
      '태그 또는 계정 기준으로 묶은 쇼백입니다. 주인이 없는 비용은 조용히 나눠 넣지 않고 그대로 보여줍니다 — 그 격차가 곧 백로그이고, 감추면 그걸 해소할 유일한 이유가 사라집니다.',
    allocateBy: '배분 기준',
    sharedCost: '공유 비용',
    tagTeam: '팀',
    tagService: '서비스',
    tagEnv: '환경',
    tagAccount: '계정',
    nounTeam: '팀',
    nounService: '서비스',
    nounEnv: '환경',
    nounAccount: '계정',
    totalLabel: (metric: string) => `총 ${metric}`,
    attributed: '배분됨',
    attributedFoot: (share: string) => `전체의 ${share}`,
    unallocated: '미배분',
    unallocatedNoTag: (share: string, noun: string) => `${share}에 ${noun} 정보가 없음`,
    unallocatedSpread: (owners: number) => `소유자 ${owners}곳에 분배됨`,
    owners: '소유자',
    ownersFoot: (noun: string) => `서로 다른 ${noun} 값`,
    reconcile: (total: string) =>
      `어떤 전략을 쓰든 배분됨 + 미배분은 항상 ${total}입니다 — 설계상 인보이스와 반드시 일치합니다.`,
    unallocatedSplit: (untagged: string, unmapped: string, noun: string) =>
      `${noun} 없음 ${untagged} · 매핑 없음 ${unmapped} — 서로 다른 조치가 필요합니다`,
    mappingActive: '조직 매핑이 적용되어 있습니다.',
    mappingActiveBody: (rules: number) =>
      `${rules}개 규칙이 각 청구 시점 기준으로 태그 값을 엔티티에 연결합니다. 이름을 바꾼 팀도 한 행으로 유지되고, 조직 개편이 그 이전 기간을 다시 쓰지 않습니다.`,
    mappingMalformed: '조직 매핑 파일을 읽을 수 없습니다.',
    unmappedTitle: '매핑되지 않은 값',
    unmappedSub: (cost: string, noun: string) =>
      `${cost}는 조직도가 모르는 ${noun}에 달려 있습니다. ${noun} 자체가 없는 비용과는 다른 문제입니다 — 누가 썼는지는 이미 적혀 있고, 매핑이 따라가지 못한 것입니다.`,
    colValue: (noun: string) => `${noun} 값`,
    wasteTitle: '아무도 쓰지 않은 약정, 혜택 기준 배분',
    wasteSub: (pool: string) =>
      `이 기간에 돈은 냈지만 쓰이지 않은 약정이 ${pool}입니다. 붙일 태그가 없으니 태그도 없고, 그래서 누군가 실제로 태그를 붙일 수 있는 리소스들과 함께 미배분에 섞여 있습니다.`,
    wasteBasis:
      '각 소유자가 실제로 받은 할인(정가 − 상각 비용) 비율로 나눴습니다. 약정과 무관한 할인도 섞여 있으므로 추정치이며, 아래 수치는 이 값으로 바뀌지 않습니다.',
    wasteUnattributed: (pool: string) =>
      `${pool}는 배분할 수 없습니다 — 이 기간에 측정 가능한 할인을 받은 소유자가 없습니다. 아무도 쓰지 않은 약정에는 청구할 수혜자가 없고, 균등하게 나누면 없는 근거를 만들어 내는 셈입니다.`,
    byDepartmentTitle: '부서별',
    byDepartmentSub: '오늘의 조직도가 아니라, 각 청구 시점에 유효했던 매핑으로 집계했습니다.',
    caveatTitle: (noun: string) => `${noun} 태그 원본 값으로 묶고 있습니다.`,
    caveatBody: (noun: string) =>
      `${noun} 이름을 바꾸면 과거 수치도 같이 따라 움직입니다 — 조직 개편이 과거를 조용히 다시 쓰는 셈입니다. 유효일자가 있는 조직 매핑이 이를 해결하는데, 지금은 설정되어 있지 않습니다.`,
    caveatAccountTitle: '계정 ID 원본 값으로 묶고 있습니다.',
    caveatAccountBody:
      '숫자 12자리는 주인이 아닙니다. 조직 매핑의 account 규칙을 쓰면 계정마다 이름과 부서가 붙고, 태그 값과 달리 ID는 밑에서 바뀌지 않습니다.',
    byTagTitle: (noun: string) => `${noun}별 비용`,
    byTagSub: (metric: string, start: string, end: string) => `${metric}, ${start} ~ ${end}.`,
    emptyBar: (noun: string) => `이 기간에 ${noun}에 귀속된 과금이 없습니다.`,
    breakdownTitle: '세부 내역',
    breakdownSub: '직접 귀속 비용과 배정된 공유 비용의 비교입니다.',
    colOwner: '소유자',
    colDirect: '직접',
    colShared: '공유',
    strategyUnallocated: '미배분 표시',
    strategyUnallocatedDesc: '태그 없는 비용을 별도 항목으로 두고 어느 팀에도 귀속시키지 않습니다.',
    strategyProportional: '비례 배분',
    strategyProportionalDesc: '태그 없는 비용을 각 소유자의 직접 지출에 비례해 나눕니다.',
    strategyEven: '균등 배분',
    strategyEvenDesc: '태그 없는 비용을 규모와 무관하게 소유자 수로 균등하게 나눕니다.',
  },

  coverage: {
    title: '태그 커버리지',
    description:
      '리소스 개수가 아니라 금액으로 측정한 커버리지입니다. $4짜리 태그 없는 Lambda 1,000개보다 $9,000짜리 태그 없는 데이터베이스 하나가 더 중요합니다 — 개수로 줄 세우면 가장 값싼 구석부터 청소하러 가게 됩니다.',
    fullyTagged: '태그 완비',
    targetFoot: (target: string, status: string) => `목표 ${target} 대비 · ${status}`,
    targetMet: '달성',
    targetShort: (gap: string) => `${gap} 부족`,
    taggableCost: '태그 가능 비용',
    taggableFoot: '리소스가 있는 사용 과금',
    unattributable: '귀속 불가',
    unattributableFoot: '필수 태그 중 최소 하나 누락',
    requiredTags: '필수 태그',
    tagCardTitle: (tag: string) => `${tag} 태그`,
    tagCardSub: (amount: string, metric: string, tag: string) =>
      `${metric} 중 ${amount}에 ${tag} 태그가 없습니다.`,
    coveredFoot: (amount: string) => `${amount} 커버됨`,
    meterLabel: (tag: string) => `${tag} 태그 커버리지`,
    aboveTarget: (target: string) => `목표 ${target} 이상`,
    belowTarget: (target: string) => `목표 ${target} 미만`,
    worstTitle: '미비 상위 항목',
    worstSub:
      '귀속할 수 없는 비용 순으로 정렬했습니다. 이 목록 위쪽이 태깅 작업 한 시간의 효과가 가장 큰 지점입니다.',
    worstEmpty: '이 기간의 태그 가능한 과금은 모두 필수 태그를 갖추고 있습니다.',
    colResource: '리소스',
    colAccount: '계정',
    colService: '서비스',
    colMissing: '누락',
    colWouldMap: '매핑 예상',
    noPattern: '일치하는 패턴 없음',
    colCost: '비용',
    unnamed: '(이름 없음)',
    resourceDetailUnavailable:
      '이 기간은 리소스 단위 상세를 제공할 수 없습니다. Cost Explorer는 최근 14일만 반환합니다.',
  },

  budgets: {
    title: '예산',
    description: (month: string) =>
      `${month} 월중 실적과 계획 대비, 그리고 월말까지의 단순 직선 전망입니다. 전망을 일부러 단순하게 뒀습니다 — 재무 담당자가 근거를 따질 수 있는 런레이트가, 아무도 검증할 수 없는 정교한 모델보다 낫습니다.`,
    tracked: '추적 중인 예산',
    alreadyOver: '이미 초과',
    alreadyOverFoot: '실적이 한도를 넘음',
    forecastBreach: '초과 전망',
    forecastBreachFoot: '현재 런레이트 기준',
    totalPlanned: '계획 총액',
    totalPlannedFoot: '전체 범위 합계',
    emptyTitle: '정의된 예산이 없습니다',
    emptyBody: '예산은 프로바이더를 연결하면 함께 들어오고, M4 이후에는 여기서 직접 작성할 수 있습니다.',
    scopeTeam: '팀',
    scopeAccount: '계정',
    ofPlanForecast: (share: string) => `계획 대비 ${share} 전망`,
    ofLimit: (limit: string) => `/ ${limit}`,
    meterLabel: (name: string) => `${name} 소진율`,
    overAlready: '이미 예산 초과',
    forecastOver: (amount: string) => `${amount} 초과 전망`,
    forecastUnder: (amount: string) => `${amount} 여유 전망`,
  },

  changes: {
    title: '증감 분석',
    navLabel: '증감 분석',
    description:
      '총비용이 왜 움직였는지 봅니다. 모든 기여도가 변동액과 일치합니다 — 합이 맞지 않는 분해는 "그럼 나머지는 어디 갔냐"는 질문을 부르고, 거기에는 좋은 답이 없습니다.',
    ratesTitle: '월별 증감률',
    ratesSub: '직전월 대비 총비용 변동률입니다. 막대를 클릭하면 아래 분석이 해당 월 기준으로 바뀝니다.',
    partialFinal: (period: string) =>
      `${period}은 아직 진행 중이라 막대가 월의 일부만 담고 있어 하락처럼 보입니다. 아래 분석은 마지막 완결 구간을 기본으로 하며, 그 막대를 클릭하면 진행 중인 달도 볼 수 있습니다.`,
    increase: '증가',
    decrease: '감소',
    contributionTitle: '서비스별 증감 기여도',
    contributionSub: (from: string, to: string) =>
      `${from} → ${to}, 서비스별 기여도입니다. 막대의 합이 위의 변동액과 일치하므로, 꼬리는 버리지 않고 하나로 묶습니다.`,
    opening: '직전',
    closing: '현재',
    otherStep: '그 외 전체',
    summaryTitle: '전월 대비 핵심 변동 요약',
    summarySub: '변동액이 큰 순서로 증가·감소 요인 각 5개.',
    increaseFactors: '▲ 증가 요인',
    decreaseFactors: '▼ 감소 요인',
    noPrior: '이 기간에는 비교할 직전 구간이 없습니다.',
    shareOfChange: '변동 기여율',
    colService: '서비스',
    colPrevious: '직전',
    colCurrent: '현재',
    colChange: '증감',
  },

  filtersExtra: {
    quickPick: '빠른 선택',
    rangeLabel: '기간',
    rangeFrom: '시작 월',
    rangeTo: '종료 월',
    year: (y: string) => `${y}년`,
    topN: 'Top N',
    all: '전체',
    compareBasis: '비교 기준',
    breakdown: '분해',
    totalOnly: '합계만',
    byService: '서비스별 분해',
    layout: '배치',
    overlaid: '겹쳐 보기',
    separate: '나눠 보기',
    periodTotal: '기간 합계',
    lastPeriod: '마지막 달',
  },

  recommendations: {
    title: 'AWS 공식 구매 추천',
    sub: (lookback: number, term: number) =>
      `${term}년 No Upfront · ${lookback}일 lookback 기준. AWS가 산출한 수치를 그대로 옮긴 것이며, 이 프로젝트의 권고가 아닙니다.`,
    caveat:
      'Cost Explorer Recommendations에서 가져온 값입니다. 약정 구매는 되돌릴 수 없으므로 실행 전 사용량을 재검증하세요 — 구매를 추천하는 쪽이 파는 쪽이라는 점도 함께 감안하시고요.',
    colTarget: '대상',
    colQuantity: '추천 수량 / 약정',
    colOnDemand: '월 온디맨드',
    colCommitment: '월 약정비',
    colSavings: '월 절감',
    colRate: '절감률',
    total: '합계',
    perYear: (amount: string) => `≈ 연 ${amount}`,
    none: '현재 이 계정에 대한 AWS 구매 추천이 없습니다.',
    unavailable:
      '구매 추천에는 ce:GetSavingsPlansPurchaseRecommendation과 ce:GetReservationPurchaseRecommendation 권한이 필요한데, 이 배포에는 부여되지 않았습니다.',
  },

  commitments: {
    title: '약정',
    description:
      'Savings Plans와 Reserved Instance입니다. 무엇이 언제 만료되는지, 충분히 샀는지, 산 만큼 썼는지를 봅니다. 커버리지와 사용률은 처방이 정반대인 서로 다른 질문이라 하나의 점수로 합치지 않습니다.',
    navLabel: '약정',

    gapReservationUtilization:
      'Cost Explorer가 이 구간의 예약 사용률을 반환하지 않아, 아래의 사용률·미사용 약정·절감액은 Savings Plans만 반영합니다. 인벤토리에 있는 예약은 포함되어 있지 않으며, 실제 절감액은 표시된 값보다 큽니다.',
    gapUnsupported:
      '이 공급자는 약정을 보고하지 않습니다. Azure에서 예약과 절감 플랜은 별도 API이고, 여기서 빈 목록을 보여 주면 「약정이 없다」로 읽힙니다 — 묻지도 않은 질문에 이상 없음이라고 답하는 셈입니다.',
    gapInventory:
      '약정 만료일을 가져올 수 없습니다. savingsplans:DescribeSavingsPlans와 rds:DescribeReservedDBInstances 권한이 필요한데 Cost Explorer로는 제공되지 않습니다. 아래 커버리지와 사용률은 영향을 받지 않습니다.',
    expiryTitle: '만료 임박',
    expirySub: (days: number) => `${days}일 이내에 끝나는 약정을 만료일별로 묶었습니다.`,
    expiryNone: '앞으로 30일 안에 만료되는 약정이 없습니다.',
    cliffHeadline: (count: number, date: string) => `약정 ${count}건이 ${date}에 동시 만료`,
    daysRemaining: (days: number) => `${days}일 남음`,
    cliffBody: (monthly: string, impact: string) =>
      `월 ${monthly} 규모의 커버리지가 같은 날 끝납니다. 갱신하지 않으면 해당 워크로드가 온디맨드 정가로 돌아가면서 월 약 ${impact}가 늘어납니다.`,
    impactEstimated:
      '추정치입니다. Cost Explorer는 약정별이 아니라 포트폴리오 전체 절감액을 보고하므로, 약정 규모로 안분했습니다 — 할인율이 균일하다고 가정한 값입니다.',
    cliffAction:
      '갱신 전에 현재 사용량 기준으로 다시 산정하세요. 같은 규모로 재구매하는 것이 더 이상 돌리지도 않는 워크로드에 약정이 묶이는 경로입니다.',

    deepDiveSection: '약정 심층 분석',
    deepDiveNote:
      '아래 카드는 위와 같은 기간 필터를 따릅니다. 비용 분해 대상은 선택 기간 지출이 가장 큰 서비스로 시작하며, 직접 바꿀 수 있습니다.',
    breakdownTitle: (service: string): string => `${service} 비용 분해`,
    breakdownSub:
      '과금 단위별 누적입니다. 인스턴스 실행 시간이 늘었는지, 스토리지·I/O가 늘었는지는 서로 다른 조치를 부릅니다 — 합계만 보면 구분되지 않습니다.',
    breakdownService: '분석 대상',
    breakdownEmpty: '선택 기간에 이 서비스의 과금이 없습니다.',
    coverageTitle: '커버리지 · 사용률',
    coverageSub:
      '동일한 백분율 축입니다. 커버리지는 약정 적용이 가능한 지출 중 실제로 적용된 비율, 사용률은 구매한 약정 중 실제로 소진한 비율입니다.',
    coverage: '커버리지',
    utilization: '사용률',
    coverageStat: '평균 커버리지',
    coverageFoot: '적용 가능 지출 대비',
    utilizationStat: '평균 사용률',
    utilizationFoot: '약정 소진 비율',

    lossChartTitle: '손실 구조 추이',
    lossChartSub:
      '미사용 약정과 미커버 온디맨드를 같은 금액 축에 놓았습니다. 두 손실이 뒤바뀌는 순간 취할 조치도 정반대가 됩니다 — 상계한 단일 수치는 그 지점을 평평한 선으로 지나가고 아무것도 권하지 못합니다.',
    lossTitle: '손실 구조',
    lossSub:
      '성격이 다른 두 가지 실수이며, 상계하지 않습니다. 쓰지도 않은 커버리지에 이미 지불한 돈과, 받을 수 있었는데 받지 못한 할인입니다.',
    unusedCommitment: '미사용 약정',
    unusedFoot: '버린 돈 — 지불했으나 미소진',
    uncoveredOnDemand: '미커버 온디맨드',
    uncoveredFoot: '놓친 할인 — 적용 가능했으나 미적용',
    savings: '실현 절감액',
    savingsFoot: '온디맨드 정가 대비',
    postureOver: '과다 약정 — 쓰지 않는 커버리지에 돈을 내고 있습니다.',
    postureUnder: '과소 약정 — 적용 가능한 지출이 온디맨드 정가로 나가고 있습니다.',
    postureBalanced: '균형 — 어느 쪽 손실도 두드러지지 않습니다.',

    inventoryTitle: '보유 약정',
    inventorySub: (count: number) => `활성 약정 ${count}건.`,
    colType: '구분',
    colScope: '대상',
    colQuantity: '수량',
    colPayment: '결제',
    colMonthly: '월 환산',
    colEnds: '만료일',
    colRemaining: '잔여',
    stateActive: '활성',
    stateExpiring: '만료 임박',
    stateExpired: '만료됨',
    stateQueued: '대기',
    paymentNoUpfront: '선결제 없음',
    paymentPartialUpfront: '부분 선결제',
    paymentAllUpfront: '전액 선결제',
    paymentUnknown: '알 수 없음',
    empty: '연결된 계정에서 약정을 찾지 못했습니다.',
    expired: '만료',
  },

  anomalies: {
    title: '이상 징후',
    description:
      '살펴볼 만한 비용 급증과, 기준선을 넘은 추정 지출입니다. 감지는 청구 내보내기가 아니라 실시간 API를 대상으로 돌립니다 — 내보내기는 약 3일 지연되는데, 폭주하는 작업이 실제로 돈을 태우기에 충분한 시간입니다.',
    open: '진행 중 이상 징후',
    estimatedImpact: '추정 영향',
    estimatedImpactFoot: '기준선 초과 지출',
    largest: '최대 단일 건',
    medianLag: '감지 지연 중앙값',
    medianLagValue: '1일',
    medianLagFoot: '청구 내보내기는 약 3일',
    emptyTitle: '감지된 이상 징후가 없습니다',
    emptyBody: '전 기간 동안 지출이 기준선을 따라갔습니다.',
    none: '이 기간에 감지된 이상 징후가 없습니다.',
    impactHigh: '영향 큼',
    impactMedium: '영향 중간',
    impactLow: '영향 작음',
    window: (start: string, end: string, detected: string, baseline: string) =>
      `${start} → ${end} · ${detected} 감지 · 기준선 일 ${baseline}`,
    investigate: '탐색에서 분석 →',
  },

  connections: {
    title: '연결',
    description: '이 대시보드가 읽는 클라우드 계정과, 각 계정에 허용된 권한입니다.',
    accountsConnected: '연결된 계정',
    runningOn: '실행 환경',
    apiSpend: '이 인스턴스의 API 지출',
    apiSpendFoot: (requests: number, ceiling: string) =>
      `과금 요청 ${requests}건 · 상한 ${ceiling}`,
    resourceHistory: '리소스 단위 이력',
    resourceHistoryValue: '14일',
    resourceHistoryFoot: 'Cost Explorer 한계',
    connected: '연결됨',
    unavailable: '사용 불가',
    crossAccountRole: '교차 계정 역할',
    hostIdentity: '호스트 신원',
    checkActions: '다음 액션을 확인하세요:',
    capabilitiesTitle: '이 배포가 할 수 있는 일',
    capabilitiesSub: '백로그가 아니라 설계로 한정한 범위입니다.',
    capabilityRead:
      'Cost Explorer, Budgets, Cost Anomaly Detection 읽기. 그 외에는 아무것도 하지 않으며 쓰기 권한은 없습니다 — 공개된 IAM 정책에는 Get*, List*, Describe*, View* 액션만 있고, 그렇지 않게 되면 CI가 빌드를 실패시킵니다.',
    capabilityCredentials: (source: string) =>
      `자격증명을 보관하지 않습니다. 이 배포의 신원은 ${source}에서 오고, 각 멤버 계정은 ExternalId로 보호된 단기 STS 세션으로 접근합니다. 어느 호스트에도 AWS_ACCESS_KEY_ID 변수는 없습니다.`,
    capabilityBudget:
      '초과 지출을 거부합니다. Cost Explorer는 페이지 단위로 과금하므로 결과를 캐시하고, 인스턴스별 상한이 광범위한 쿼리의 무한 페이징을 막습니다.',
    emptyTitle: '연결된 클라우드 계정이 없습니다',
    emptyBody: (reason: string) =>
      `생성된 FOCUS 데이터셋으로 동작 중입니다. ${reason} 시드 모드는 없어질 임시 상태가 아닙니다 — 기여자와 데모용 경로로 계속 유지되며, 덕분에 AWS 계정 없이도 개발하고 리뷰할 수 있습니다.`,
    setupTitle: 'AWS 연결하기',
    setupSub: '환경변수 두 개와 역할 하나.',
    setupStep1:
      '읽으려는 각 계정에 deploy/cloudformation/finops-readonly-role.yaml(또는 Terraform 모듈)을 배포합니다.',
    setupStep2:
      'Vercel에서는 OIDC 토큰이 assume할 수 있는 역할을 FINOPS_AWS_HUB_ROLE_ARN에 설정합니다. AWS에 직접 배포한 경우에는 비워두세요 — task·pod·인스턴스 역할이 이미 신원입니다.',
    setupStep3:
      'FINOPS_AWS_ACCOUNTS에 { id, name, roleArn, externalId } JSON 배열을 설정합니다. roleArn이 있는데 externalId가 없는 항목은 조용히 통과시키지 않고 시작 시점에 거부합니다.',
    neverTitle: '절대 하지 않는 것',
    neverSub: '영구 비목표입니다.',
    never1: '어떤 종류의 쓰기 권한도 요청하지 않습니다.',
    never2: '클라우드 리소스를 변경하지 않습니다. 권고는 제시하되, 실행은 사용자의 몫입니다.',
    never3: '약정을 구매하거나 변경하지 않습니다.',
  },

  unitEconomics: {
    title: '단위 경제성',
    description:
      '비즈니스 산출물 한 건을 처리하는 데 드는 비용입니다. 총액이 올랐다는 사실만으로는 아무것도 알 수 없습니다 — 사업이 커져서 늘어난 청구서는 정상입니다. 단위당 비용은 그 둘을 갈라놓습니다. 같은 일을 하는 데 더 비효율적이 되었을 때만 올라갑니다.',
    metric: '지표',
    costPerUnit: (unit: string) => `${unit} 1건당 비용`,
    latestComplete: '최근 완전 기간',
    latestCompleteFoot: (period: string) => `${period} · 불완전 기간 제외`,
    volume: (unit: string) => `${unit} 건수`,
    volumeFoot: '선택한 기간의 비즈니스 산출량',
    spend: '총 비용',
    spendFoot: '분자 — 다른 화면과 동일한 값',
    efficiency: '직전 기간 대비',
    efficiencyBetter: '단위당 비용 감소',
    efficiencyWorse: '단위당 비용 증가',
    efficiencyFlat: '변화 없음',
    elasticityTitle: '트래픽이 늘면 비용도 따라 움직이나요?',
    elasticitySub: (periods: number, unit: string, daily: boolean) =>
      `지표가 온전히 덮은 ${periods}${daily ? '일' : '개월'} 구간에 대해 비용을 ${unit} 건수에 회귀시킨 결과입니다. 기간을 길게 잡을수록 대체로 더 탄력적으로 나옵니다 — 용량은 하루 단위가 아니라 달 단위로 조정되기 때문입니다.`,
    elasticityTooShort: (min: number) =>
      `온전히 덮인 기간이 최소 ${min}개 필요합니다. 더 짧아도 기울기는 나오고, 진짜 결과와 똑같이 그럴듯해 보입니다.`,
    elasticityUnavailable:
      '선을 그을 만한 데이터가 부족합니다 — 기간을 넓히거나, 지표가 화면의 기간을 덮고 있는지 확인해 보세요. 건수가 전혀 변하지 않았다면 비용 변화를 설명할 수 없고, 그것도 비어 있는 이유 중 하나입니다.',
    posture: {
      elastic: '비용이 트래픽을 거의 1대1로 따라갑니다. 탄력적인 인프라의 모습입니다.',
      'partly-elastic':
        '비용이 트래픽에 반응하지만, 청구서의 상당 부분은 따라 움직이지 않습니다. 아래의 고정 비용이 그 부분입니다.',
      fixed:
        '청구서가 트래픽에 거의 반응하지 않습니다. 피크에 맞춰, 혹은 아무것도 아닌 것에 맞춰 용량을 잡아 둔 것입니다 — 트래픽이 떨어지고 비용은 따라 내려가지 않는 순간까지는 효율이 훌륭해 보입니다.',
      superlinear:
        '비용이 트래픽보다 빠르게 늘고 있습니다. 제품이 잘될수록 효율이 떨어진다는 뜻이고, 이는 단위당 비용 상승을 다시 표현한 것이 아니라 그 원인입니다.',
      unrelated:
        '이 구간에서는 건수가 비용 변동을 설명하지 못하므로, 어떤 판단도 내리지 않습니다. 서로 무관한 숫자에 선을 그어도 기울기와 절편은 소수점 네 자리까지 자신 있게 나옵니다.',
    },
    elasticityFixed: '항상 나가는 비용',
    elasticityFixedFoot: (share: string) => `기간 평균 지출의 ${share}`,
    elasticityMarginal: (unit: string) => `${unit} 1건 추가 비용`,
    elasticityMarginalFoot: (unit: string) => `평균이 아니라 한계 기준 ${unit} 1건당`,
    elasticityResponse: '트래픽 반응도',
    elasticityResponseFoot: '건수 1% 변화당 비용 변화율. 100%면 1대1',
    elasticityFit: '설명력',
    elasticityFitFoot: '비용 변동 중 건수로 설명되는 비율',
    elasticityPeriods: '기간 수',
    elasticityPeriodsFoot: '회귀에 쓰인 기간',
    elasticityHourly:
      '이 값은 시간 단위가 아니라 기간 단위입니다. 야간에 실제로 축소되는지는 다른 질문입니다 — 하루 종일 일정하게 도는 워크로드와 정오에 두 배가 되는 워크로드는, 일별 합계가 일별 트래픽을 따라가기만 하면 여기서 똑같아 보입니다. 시간별 비용은 14일치만 보관되고 이 소스는 일별로 보고합니다.',
    trendTitle: (unit: string) => `${unit} 1건당 비용 추이`,
    trendSub:
      '비용과 건수를 함께 그려 한쪽의 증가를 다른 쪽과 견주어 읽을 수 있게 했습니다. 지표가 다 채우지 못한 기간은 표시하고 비교에서 제외합니다.',
    tableTitle: '기간별',
    colPeriod: '기간',
    colCost: '비용',
    colVolume: '건수',
    colPerUnit: '단위당',
    colChange: '증감',
    partial: '불완전',
    partialTitle: (covered: number, expected: number) =>
      `이 기간 ${expected}일 중 ${covered}일만 지표가 있습니다. 그대로 나누면 기간 전체의 비용을 일부 건수로 나누게 됩니다.`,
    noData: '비즈니스 지표가 설정되지 않았습니다.',
    setupTitle: '추가하는 방법',
    setupBody:
      '지표별·일자별로 한 행씩 담은 CSV를 만들고 FINOPS_METRICS_PATH로 경로를 지정하세요. GROUP BY 결과가 그대로 이 형태입니다.',
    setupExample:
      'metric,unit,aggregation,date,value\norders,order,sum,2026-08-01,12034\nrequests,request,sum,2026-08-01,573118',
    setupAggregation:
      'aggregation은 유량(주문, 요청)이면 sum, 저량(활성 사용자, 할당 좌석)이면 average입니다. 저량을 합산하면 같은 모집단을 하루에 한 번씩 세어 단위당 비용이 약 한 달 배수만큼 낮게 나오며, 차트는 전혀 이상해 보이지 않습니다.',
    malformed: '지표 파일을 읽을 수 없습니다.',
    noOverlap:
      '선택한 기간에 해당하는 지표 데이터가 없습니다. 기간을 넓히거나 파일의 날짜를 확인하세요.',
  },

  digest: {
    title: (period: string) => `FinOps 다이제스트 — ${period}`,
    partialPeriod: (period: string) =>
      `${period}은 아직 끝나지 않았습니다. 수치는 부분값이며 비교 대상과 같은 조건이 아닙니다.`,
    spend: (metric: string, amount: string) => `${metric} ${amount}`,
    versus: (change: string, period: string, absolute: string) =>
      `${period} 대비 ${change} (${absolute})`,
    noComparison: '비교할 직전 기간이 없습니다',
    unitLine: (unit: string, amount: string) => `${unit} 1건당 비용 ${amount}`,
    up: '증가',
    down: '감소',
    moverLine: (name: string, amount: string, share: string) =>
      `${name} ${amount} (변동의 ${share})`,
    anomalies: (count: number) => `이상 징후 (${count}건)`,
    anomalyLine: (date: string, service: string, account: string, impact: string, cause: string) =>
      `${date} ${service} / ${account} ${impact} — ${cause}`,
    budgets: (count: number) => `예산 초과 또는 초과 예상 (${count}건)`,
    budgetLine: (name: string, actual: string, limit: string, state: string) =>
      `${name} ${limit} 중 ${actual} — ${state}`,
    budgetOver: '초과',
    budgetForecast: '초과 예상',
    quiet: '이번 기간에 조치가 필요한 항목은 없습니다.',
    more: (count: number) => `외 ${count}건`,
    stands: '눈에 띄는 것',
  },

  optimization: {
    title: '워크로드 최적화',
    description:
      '더 싸게 사는 것이 아니라, 그만 돌리는 것입니다. 약정은 쓰는 것의 단가를 낮춥니다. 이 화면은 나머지 절반입니다 — 아무도 안 쓰는 용량, 필요 없는 크기, 계속 머무를 이유가 없는 세대.',
    identified: '식별된 월 절감액',
    identifiedFoot: (resources: string) => `리소스 ${resources}개 기준`,
    quickWinValue: '이번 주에 가능한 금액',
    quickWinFoot: '노력이 적고 되돌릴 수 있는 항목',
    largest: '최대 단일 항목',
    largestFoot: (resource: string) => resource,
    affected: '리소스',
    affectedFoot: '권장 사항이 하나 이상 있는 리소스',
    quickWinsTitle: '바로 할 수 있는 것',
    quickWinsSub:
      '노력이 낮거나 매우 낮고, 되돌릴 수 있는 항목입니다. 노력은 정렬 기준이 아니라 필터입니다 — 이 목록에 오른 것은 이미 전부 빠르게 할 수 있으므로, 순서는 각각의 값어치입니다.',
    byActionTitle: '조치 유형별',
    byActionSub: '삭제와 중지는 아무도 쓰지 않는 용량입니다. 나머지는 크기에 대한 판단입니다.',
    tableTitle: '전체 권장 사항',
    colResource: '리소스',
    colAction: '조치',
    colCurrent: '현재',
    colRecommended: '권장',
    colSaving: '월 절감액',
    colEffort: '노력',
    action: {
      Delete: '삭제',
      Stop: '중지',
      Rightsize: '크기 조정',
      ScaleIn: '규모 축소',
      Upgrade: '세대 업그레이드',
      MigrateToGraviton: 'Graviton 전환',
    },
    effort: {
      VeryLow: '매우 낮음',
      Low: '낮음',
      Medium: '보통',
      High: '높음',
      VeryHigh: '매우 높음',
    },
    restart: '재시작 필요',
    oneWay: '되돌릴 수 없음',
    caveatTitle: '이 추정치들은 서로 더해지지 않으며, 그럴 의도도 아닙니다.',
    caveatBody:
      '각 수치는 다른 조치를 취하지 않는다고 가정합니다. 이미 Savings Plan이 덮고 있는 인스턴스의 크기를 줄이면 두 값의 합보다 적게 절감됩니다. 약정 구매는 이 화면에서 의도적으로 제외했습니다 — 약정 화면이 이미 보고하고 있어서, 두 화면의 합계를 더하면 같은 금액을 두 번 세게 됩니다.',
    unavailableTitle: '워크로드 권장 사항 없음',
    empty: '이 환경에 대해 반환된 권장 사항이 없습니다.',
  },

  notices: {
    seedTitle: '합성 데이터입니다.',
    seedBody: (start: string, end: string, rows: string) =>
      `여기 모든 수치는 ${start} ~ ${end} 구간의 생성된 FOCUS 1.2 데이터셋(과금 레코드 ${rows}건)에서 나온 것입니다. 연결된 클라우드 계정이 없습니다. AWS를 연결하면 실제 데이터로 바뀝니다.`,
    exposureTitle: '이 배포는 접근 보호가 설정되어 있지 않습니다.',
    exposureBody:
      '접근할 수 있는 사람은 누구나 이 클라우드 청구서를 볼 수 있습니다. FINOPS_BASIC_AUTH_USER와 FINOPS_BASIC_AUTH_PASSWORD를 설정하면 내장 게이트가 켜지며 /api/mcp도 함께 보호합니다. 앞단에서 이미 인증을 처리하고 있다면 FINOPS_AUTH_MODE=external로 명시하세요.',
    exposureAdvice: {
      vercel:
        'Vercel Authentication은 모든 플랜에서 프리뷰 배포를 보호하지만, Pro 미만에서는 프로덕션 도메인이 공개된 채로 남습니다.',
      aws: '인터넷에 노출된 로드 밸런서 뒤에 있다면 리스너에 인증 액션을 추가하거나 내부 로드 밸런서로 옮기세요.',
      container: '공개된 컨테이너 포트는 호스트로 라우팅 가능한 모든 곳에서 접근할 수 있습니다.',
      local: '',
    },
  },
}
