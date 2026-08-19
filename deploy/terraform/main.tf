# Read-only role for the FinOps Dashboard.
#
# Equivalent to deploy/cloudformation/finops-readonly-role.yaml. Both are checked
# by scripts/assert-readonly-policy.ts, which fails the build if either grows a
# write action.

terraform {
  required_version = ">= 1.5"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = ">= 5.0"
    }
  }
}

variable "hub_role_arn" {
  type        = string
  description = <<-EOT
    ARN of the principal the dashboard runs as before it reaches this account.
    On Vercel that is the hub role its OIDC token is exchanged for; self-hosted
    it is the ECS task, EKS service-account, or EC2 instance role. Locally it is
    your own IAM user, which is how a developer gets a read-only profile without
    an admin identity. Either way it is the only principal permitted to assume
    the role created here.
  EOT

  # user/ as well as role/: requiring a role ARN made the documented local
  # read-only setup impossible, since get-caller-identity returns a user ARN.
  validation {
    condition     = can(regex("^arn:aws[a-z-]*:iam::[0-9]{12}:(role|user)/.+$", var.hub_role_arn))
    error_message = "hub_role_arn must be an IAM role or user ARN."
  }
}

variable "external_id" {
  type        = string
  sensitive   = true
  description = <<-EOT
    Shared secret required on assumption. Generate one per installation and set
    the same value in FINOPS_AWS_ACCOUNTS. Without it, any principal the hub
    account trusts could assume this role — the confused-deputy problem, which
    fails open and therefore fails silently.
  EOT

  validation {
    condition     = length(var.external_id) >= 16
    error_message = "external_id must be at least 16 characters."
  }
}

variable "role_name" {
  type    = string
  default = "FinOpsDashboardReadOnly"
}

variable "include_optimization_apis" {
  type        = bool
  default     = false
  description = "Add Compute Optimizer and Cost Optimization Hub reads (milestone 4). Still read-only."
}

data "aws_iam_policy_document" "trust" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]

    principals {
      type        = "AWS"
      identifiers = [var.hub_role_arn]
    }

    # Both conditions matter. Trusting the principal without the ExternalId
    # leaves the confused-deputy path open.
    condition {
      test     = "StringEquals"
      variable = "sts:ExternalId"
      values   = [var.external_id]
    }
  }
}

data "aws_iam_policy_document" "cost_read" {
  statement {
    sid    = "CostExplorerRead"
    effect = "Allow"
    actions = [
      "ce:GetCostAndUsage",
      "ce:GetCostAndUsageWithResources",
      "ce:GetCostForecast",
      "ce:GetDimensionValues",
      "ce:GetTags",
      "ce:GetCostCategories",
      "ce:GetAnomalies",
      "ce:GetAnomalyMonitors",
      "ce:GetAnomalySubscriptions",
      "ce:GetSavingsPlansUtilization",
      "ce:GetSavingsPlansCoverage",
      "ce:GetReservationUtilization",
      "ce:GetReservationCoverage",
      "ce:GetSavingsPlansPurchaseRecommendation",
      "ce:GetReservationPurchaseRecommendation",
      "ce:ListCostCategoryDefinitions",
      # Workload optimization (M8). Free per request, and aggregated across the
      # organization when read from the management account.
      "cost-optimization-hub:ListRecommendations",
      "cost-optimization-hub:GetRecommendation",
      "cost-optimization-hub:ListEnrollmentStatuses",
      "cost-optimization-hub:ListRecommendationSummaries",
    ]
    resources = ["*"]
  }

  statement {
    sid    = "BudgetsRead"
    effect = "Allow"
    # ViewBudget is the IAM action authorizing the DescribeBudgets API;
    # "budgets:DescribeBudgets" is an API name, not an IAM action.
    actions   = ["budgets:ViewBudget"]
    resources = ["*"]
  }

  statement {
    sid    = "OrganizationsRead"
    effect = "Allow"
    actions = [
      "organizations:ListAccounts",
      "organizations:DescribeOrganization",
      "organizations:ListTagsForResource",
    ]
    resources = ["*"]
  }

  statement {
    sid    = "CommitmentInventoryRead"
    effect = "Allow"
    # Cost Explorer knows what a commitment saved; it does not know when one
    # ends. Expiry lives only in these APIs. Read-only, and free to call.
    actions = [
      "savingsplans:DescribeSavingsPlans",
      "savingsplans:ListTagsForResource",
      "rds:DescribeReservedDBInstances",
      "ec2:DescribeReservedInstances",
    ]
    resources = ["*"]
  }

  statement {
    sid    = "DataExportsRead"
    effect = "Allow"
    actions = [
      "bcm-data-exports:GetExport",
      "bcm-data-exports:ListExports",
      "bcm-data-exports:ListExecutions",
    ]
    resources = ["*"]
  }

  dynamic "statement" {
    for_each = var.include_optimization_apis ? [1] : []

    content {
      sid    = "OptimizationRead"
      effect = "Allow"
      actions = [
        "cost-optimization-hub:ListRecommendations",
        "cost-optimization-hub:ListRecommendationSummaries",
        "cost-optimization-hub:GetRecommendation",
        "compute-optimizer:GetEC2InstanceRecommendations",
        "compute-optimizer:GetAutoScalingGroupRecommendations",
        "compute-optimizer:GetLambdaFunctionRecommendations",
        "compute-optimizer:GetEBSVolumeRecommendations",
        "compute-optimizer:GetECSServiceRecommendations",
        "compute-optimizer:GetEnrollmentStatus",
      ]
      resources = ["*"]
    }
  }
}

resource "aws_iam_role" "finops_readonly" {
  name                 = var.role_name
  description          = "Read-only cost and usage access for the FinOps Dashboard."
  assume_role_policy   = data.aws_iam_policy_document.trust.json
  max_session_duration = 3600
}

resource "aws_iam_role_policy" "cost_read" {
  name   = "FinOpsCostRead"
  role   = aws_iam_role.finops_readonly.id
  policy = data.aws_iam_policy_document.cost_read.json
}

output "role_arn" {
  description = "Add this to FINOPS_AWS_ACCOUNTS as the account's roleArn."
  value       = aws_iam_role.finops_readonly.arn
}
