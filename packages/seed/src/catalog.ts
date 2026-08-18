import type { ServiceCategory } from '@finops/focus'

/**
 * The fictional organization the seed dataset describes: a mid-size delivery
 * platform. Shapes are chosen so the screens exercise real FinOps situations —
 * an untagged legacy account, a service whose commitment coverage is poor, a
 * data-platform account growing faster than revenue.
 */

export interface SeedAccount {
  readonly id: string
  readonly name: string
  /** Multiplies this account's baseline spend. */
  readonly scale: number
  /** Probability that a resource in this account carries the required tags. */
  readonly tagCompliance: number
  readonly regions: readonly string[]
}

export const BILLING_ACCOUNT = { id: '100000000001', name: 'Acme Delivery (Payer)' } as const

export const ACCOUNTS: readonly SeedAccount[] = [
  {
    id: '200000000011',
    name: 'acme-prod',
    scale: 1,
    tagCompliance: 0.96,
    regions: ['ap-northeast-2', 'us-east-1'],
  },
  {
    id: '200000000012',
    name: 'acme-staging',
    scale: 0.22,
    tagCompliance: 0.88,
    regions: ['ap-northeast-2'],
  },
  {
    id: '200000000013',
    name: 'acme-data-platform',
    scale: 0.61,
    tagCompliance: 0.71,
    regions: ['ap-northeast-2', 'us-west-2'],
  },
  {
    // The account every organization has and nobody owns.
    id: '200000000014',
    name: 'acme-legacy',
    scale: 0.14,
    tagCompliance: 0.18,
    regions: ['ap-northeast-2'],
  },
]

export const REGION_NAMES: Record<string, string> = {
  'ap-northeast-2': 'Asia Pacific (Seoul)',
  'us-east-1': 'US East (N. Virginia)',
  'us-west-2': 'US West (Oregon)',
}

export interface SeedService {
  readonly name: string
  readonly category: ServiceCategory
  readonly resourceType: string
  readonly pricingUnit: string
  /** Baseline USD/day in the prod account before scaling and seasonality. */
  readonly baseDailyCost: number
  /** How strongly weekday traffic moves this service. 0 = flat, 1 = fully elastic. */
  readonly elasticity: number
  /** Fraction of usage covered by a Savings Plan or Reserved Instance. */
  readonly commitmentCoverage: number
  /** Monthly compound growth rate. Negative means the service is being wound down. */
  readonly monthlyGrowth: number
  readonly resourceCount: number
}

export const SERVICES: readonly SeedService[] = [
  { name: 'Amazon Elastic Compute Cloud', category: 'Compute', resourceType: 'EC2 Instance', pricingUnit: 'Hrs', baseDailyCost: 1420, elasticity: 0.85, commitmentCoverage: 0.72, monthlyGrowth: 0.018, resourceCount: 8 },
  { name: 'Amazon Elastic Kubernetes Service', category: 'Compute', resourceType: 'EKS Cluster', pricingUnit: 'Hrs', baseDailyCost: 310, elasticity: 0.7, commitmentCoverage: 0.55, monthlyGrowth: 0.041, resourceCount: 4 },
  { name: 'AWS Lambda', category: 'Compute', resourceType: 'Function', pricingUnit: 'GB-Seconds', baseDailyCost: 168, elasticity: 0.95, commitmentCoverage: 0.3, monthlyGrowth: 0.052, resourceCount: 6 },
  { name: 'Amazon Relational Database Service', category: 'Databases', resourceType: 'DB Instance', pricingUnit: 'Hrs', baseDailyCost: 880, elasticity: 0.25, commitmentCoverage: 0.81, monthlyGrowth: 0.012, resourceCount: 5 },
  { name: 'Amazon DynamoDB', category: 'Databases', resourceType: 'Table', pricingUnit: 'ReadCapacityUnit-Hrs', baseDailyCost: 246, elasticity: 0.8, commitmentCoverage: 0.4, monthlyGrowth: 0.034, resourceCount: 7 },
  { name: 'Amazon ElastiCache', category: 'Databases', resourceType: 'Cache Cluster', pricingUnit: 'Hrs', baseDailyCost: 194, elasticity: 0.3, commitmentCoverage: 0.68, monthlyGrowth: 0.009, resourceCount: 3 },
  { name: 'Amazon Simple Storage Service', category: 'Storage', resourceType: 'Bucket', pricingUnit: 'GB-Mo', baseDailyCost: 412, elasticity: 0.05, commitmentCoverage: 0, monthlyGrowth: 0.028, resourceCount: 6 },
  { name: 'Amazon Elastic Block Store', category: 'Storage', resourceType: 'Volume', pricingUnit: 'GB-Mo', baseDailyCost: 233, elasticity: 0.02, commitmentCoverage: 0, monthlyGrowth: 0.015, resourceCount: 8 },
  { name: 'Amazon CloudFront', category: 'Networking', resourceType: 'Distribution', pricingUnit: 'GB', baseDailyCost: 187, elasticity: 0.9, commitmentCoverage: 0, monthlyGrowth: 0.022, resourceCount: 3 },
  { name: 'Elastic Load Balancing', category: 'Networking', resourceType: 'Load Balancer', pricingUnit: 'LCU-Hrs', baseDailyCost: 121, elasticity: 0.75, commitmentCoverage: 0, monthlyGrowth: 0.011, resourceCount: 5 },
  { name: 'Amazon Virtual Private Cloud', category: 'Networking', resourceType: 'NAT Gateway', pricingUnit: 'GB', baseDailyCost: 96, elasticity: 0.6, commitmentCoverage: 0, monthlyGrowth: 0.019, resourceCount: 4 },
  { name: 'Amazon Route 53', category: 'Networking', resourceType: 'Hosted Zone', pricingUnit: 'Queries', baseDailyCost: 22, elasticity: 0.5, commitmentCoverage: 0, monthlyGrowth: 0.006, resourceCount: 2 },
  { name: 'Amazon OpenSearch Service', category: 'Analytics', resourceType: 'Domain', pricingUnit: 'Hrs', baseDailyCost: 268, elasticity: 0.35, commitmentCoverage: 0.52, monthlyGrowth: 0.026, resourceCount: 3 },
  { name: 'Amazon Kinesis', category: 'Analytics', resourceType: 'Stream', pricingUnit: 'Shard-Hrs', baseDailyCost: 143, elasticity: 0.8, commitmentCoverage: 0, monthlyGrowth: 0.038, resourceCount: 4 },
  { name: 'Amazon Athena', category: 'Analytics', resourceType: 'Workgroup', pricingUnit: 'TB-Scanned', baseDailyCost: 88, elasticity: 0.45, commitmentCoverage: 0, monthlyGrowth: 0.057, resourceCount: 2 },
  { name: 'AWS Glue', category: 'Analytics', resourceType: 'Job', pricingUnit: 'DPU-Hrs', baseDailyCost: 104, elasticity: 0.4, commitmentCoverage: 0, monthlyGrowth: 0.031, resourceCount: 5 },
  { name: 'Amazon Bedrock', category: 'AI and Machine Learning', resourceType: 'Model', pricingUnit: 'Tokens', baseDailyCost: 61, elasticity: 0.65, commitmentCoverage: 0, monthlyGrowth: 0.14, resourceCount: 3 },
  { name: 'Amazon SageMaker', category: 'AI and Machine Learning', resourceType: 'Endpoint', pricingUnit: 'Hrs', baseDailyCost: 152, elasticity: 0.3, commitmentCoverage: 0.35, monthlyGrowth: 0.045, resourceCount: 3 },
  { name: 'Amazon CloudWatch', category: 'Management and Governance', resourceType: 'Log Group', pricingUnit: 'GB', baseDailyCost: 176, elasticity: 0.55, commitmentCoverage: 0, monthlyGrowth: 0.036, resourceCount: 6 },
  { name: 'AWS Key Management Service', category: 'Security', resourceType: 'Key', pricingUnit: 'Requests', baseDailyCost: 18, elasticity: 0.6, commitmentCoverage: 0, monthlyGrowth: 0.008, resourceCount: 2 },
  { name: 'Amazon Simple Queue Service', category: 'Integration', resourceType: 'Queue', pricingUnit: 'Requests', baseDailyCost: 34, elasticity: 0.85, commitmentCoverage: 0, monthlyGrowth: 0.017, resourceCount: 4 },
  { name: 'AWS Secrets Manager', category: 'Security', resourceType: 'Secret', pricingUnit: 'Secrets', baseDailyCost: 12, elasticity: 0.05, commitmentCoverage: 0, monthlyGrowth: 0.004, resourceCount: 2 },
]

/**
 * Teams the cost maps to. Kept separate from tags on purpose: the mapping layer
 * joins `team` tags to this table, so a rename here does not require retagging
 * thousands of resources.
 */
export interface SeedTeam {
  readonly id: string
  readonly name: string
  readonly department: string
  /** Service categories this team predominantly owns. */
  readonly owns: readonly ServiceCategory[]
}

export const TEAMS: readonly SeedTeam[] = [
  { id: 'order', name: 'Order Platform', department: 'Commerce', owns: ['Compute', 'Databases'] },
  { id: 'delivery', name: 'Delivery Dispatch', department: 'Commerce', owns: ['Compute', 'Integration'] },
  { id: 'search', name: 'Search & Discovery', department: 'Product', owns: ['Analytics', 'AI and Machine Learning'] },
  { id: 'payments', name: 'Payments', department: 'Commerce', owns: ['Databases', 'Security'] },
  { id: 'dataeng', name: 'Data Engineering', department: 'Platform', owns: ['Analytics', 'Storage'] },
  { id: 'platform', name: 'Platform Engineering', department: 'Platform', owns: ['Networking', 'Management and Governance'] },
]

/** Tag keys the organization requires. Coverage against these is the Coverage screen. */
export const REQUIRED_TAG_KEYS = ['team', 'service', 'env'] as const

export const ENVIRONMENTS_BY_ACCOUNT: Record<string, string> = {
  'acme-prod': 'production',
  'acme-staging': 'staging',
  'acme-data-platform': 'production',
  'acme-legacy': 'unknown',
}

/**
 * Deliberate cost anomalies, so the Anomalies screen has something real to show
 * and `explain_change` has something to attribute.
 */
export interface SeedAnomaly {
  /** Days before the dataset's end date. */
  readonly daysAgo: number
  readonly durationDays: number
  readonly accountName: string
  readonly serviceName: string
  /** Cost multiplier during the window. */
  readonly multiplier: number
  readonly cause: string
}

export const ANOMALIES: readonly SeedAnomaly[] = [
  {
    daysAgo: 9,
    durationDays: 3,
    accountName: 'acme-data-platform',
    serviceName: 'Amazon Athena',
    multiplier: 6.4,
    cause: 'Unpartitioned table scan in a scheduled backfill job',
  },
  {
    daysAgo: 23,
    durationDays: 2,
    accountName: 'acme-prod',
    serviceName: 'Amazon Virtual Private Cloud',
    multiplier: 3.1,
    cause: 'Cross-AZ NAT Gateway traffic after a subnet misconfiguration',
  },
  {
    daysAgo: 47,
    durationDays: 5,
    accountName: 'acme-prod',
    serviceName: 'Amazon Bedrock',
    multiplier: 4.2,
    cause: 'Retry storm against a model endpoint with no backoff',
  },
  {
    daysAgo: 71,
    durationDays: 4,
    accountName: 'acme-staging',
    serviceName: 'Amazon Elastic Compute Cloud',
    multiplier: 2.8,
    cause: 'Load-test fleet left running over a weekend',
  },
]
