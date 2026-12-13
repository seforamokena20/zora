export type WorkspaceKind = 'DEMO' | 'PRODUCTION';
export type MemberRole = 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER';
export type ConfidenceLevel = 'LOW' | 'INSUFFICIENT';
export type FactProvenance = 'USER_PROFILE' | 'USER_EDIT' | 'CONFIRMED_AI_PROPOSAL';
export type FactCategory = 'IDENTITY' | 'AUDIENCE' | 'CONTENT_PILLARS' | 'CONSTRAINTS';

export type StrategyStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'SUPERSEDED';

export type ApprovalSubjectType =
  | 'STRATEGY_VERSION'
  | 'RECOMMENDATION'
  | 'EXPERIMENT';

export type ApprovalStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'CHANGES_REQUESTED';

export type EvidenceRole = 'SUPPORTS' | 'QUALIFIES' | 'CONTRADICTS';
export type AiProvider = 'GOOGLE_GEMINI' | 'ANTHROPIC' | 'OPENAI';

export type AuthMethod =
  | 'GOOGLE_OAUTH'
  | 'APPLE_OAUTH'
  | 'MICROSOFT_OAUTH'
  | 'GITHUB_OAUTH'
  | 'EMAIL_OTP'
  | 'EMAIL_PASSWORD'
  | 'PASSKEY_WEBAUTHN'
  | 'ENTERPRISE_SSO'
  | 'DEMO_SANDBOX';

export interface User {
  id: string;
  email: string;
  full_name: string;
  initials: string;
  auth_method: AuthMethod;
  clerk_user_id: string;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  kind: WorkspaceKind;
  ai_enabled: boolean;
  member_count: number;
  sso_domain?: string;
}

export interface WorkspaceMember {
  id: string;
  workspace_id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: MemberRole;
  joined_at: string;
  is_active_user?: boolean;
}

export interface Brand {
  id: string;
  workspace_id: string;
  name: string;
  category: string;
  primary_channels: string[];
  health_breakdown: {
    identity: number;
    audience: number;
    pillars: number;
  };
}

export interface BrandFact {
  id: string;
  brand_id: string;
  category: FactCategory;
  fact_key: string;
  statement: string;
  provenance: FactProvenance;
  created_at: string;
  created_by: string;
  version_introduced: number;
}

export interface BrandFactProposal {
  id: string;
  brand_id: string;
  category: FactCategory;
  fact_key: string;
  proposed_statement: string;
  source_context: string;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  audit_note?: string;
  created_at: string;
}

export interface BrandMemoryVersion {
  id: string;
  brand_id: string;
  version_number: number;
  snapshot_hash: string;
  fact_count: number;
  created_at: string;
  created_by: string;
  summary_note: string;
  fact_ids: string[];
}

export interface StrategyPillar {
  title: string;
  cadence: string;
  channel_mix: string;
  evidence_anchor: string;
}

export interface StrategyVersion {
  id: string;
  brand_id: string;
  version_label: string;
  version_number: number;
  status: StrategyStatus;
  brand_memory_version_id: string;
  brand_memory_version_label: string;
  model_provider: string;
  prompt_hash: string;
  canonical_payload_hash: string;
  is_mock_output: boolean;
  objective: string;
  positioning_note: string;
  pillars: StrategyPillar[];
  guardrails: string[];
  created_at: string;
  created_by_user_id: string;
  created_by_name: string;
}

export interface CsvImportRow {
  post_id: string;
  published_at: string | null;
  channel: 'Instagram' | 'LinkedIn' | 'TikTok';
  format: 'Carousel' | 'Static Image' | 'Reel' | 'Founder Text';
  reach: number | null;
  saves: number | null;
  engagement_rate: number | null;
  eligibility: 'MATURE' | 'TOO_NEW' | 'AGE_UNKNOWN' | 'WINDOW_UNKNOWN';
  exclusion_reason?: string;
}

export interface CsvImport {
  id: string;
  brand_id: string;
  filename: string;
  file_size_bytes: number;
  observed_at: string;
  mapping_version: string;
  status: 'ACTIVE' | 'ARCHIVED';
  total_rows: number;
  mature_count: number;
  too_new_count: number;
  age_unknown_count: number;
  window_unknown_count: number;
  imported_at: string;
  imported_by: string;
  rows: CsvImportRow[];
}

export interface CohortSummary {
  label: string;
  eligible_n: number;
  required_n: number;
  median_engagement_pct: number;
  iqr_low_pct: number;
  iqr_high_pct: number;
  median_saves: number;
}

export interface AnalysisResult {
  id: string;
  brand_id: string;
  title: string;
  method: 'exploratory-location-shift-v1';
  status: 'COMPUTED' | 'INSUFFICIENT' | 'NOT_COMPUTED';
  not_computed_reason?: 'ANALYSIS_BUDGET_EXCEEDED';
  confidence: ConfidenceLevel;
  dataset_label: string;
  observation_window: string;
  group_a: CohortSummary;
  group_b: CohortSummary;
  hodges_lehmann_shift_pct: number | null;
  ci_95_low_pct: number | null;
  ci_95_high_pct: number | null;
  exclusions: {
    too_new: number;
    age_unknown: number;
    window_unknown: number;
    unconfirmed_tags: number;
  };
  guidance: string;
}

export interface EvidenceItem {
  id: string;
  analysis_result_id: string;
  evidence_key: string;
  title: string;
  summary: string;
  dataset_provenance: string;
  observation_window: string;
  metric_definition: string;
  sample_size: number;
  confidence: ConfidenceLevel;
}

export interface RecommendationEvidenceLink {
  evidence_id: string;
  role: EvidenceRole;
}

export interface Recommendation {
  id: string;
  brand_id: string;
  title: string;
  locked_deterministic_finding: string;
  template_source: 'DETERMINISTIC · NESTJS TEMPLATE';
  evidence_links: RecommendationEvidenceLink[];
  ai_hypothesis: string;
  ai_rationale: string;
  is_mock_output: boolean;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  created_by_user_id: string;
  created_at: string;
}

export interface ExperimentPlannedSlot {
  id: string;
  slot_number: number;
  scheduled_window: string;
  channel: 'Instagram' | 'LinkedIn' | 'TikTok';
  assigned_variant: 'Variant A (Treatment)' | 'Variant B (Control)';
  bound_post_id: string | null;
  observed_engagement_pct: number | null;
  maturity_status: 'UNBOUND' | 'TOO_NEW' | 'MATURE';
}

export interface Experiment {
  id: string;
  brand_id: string;
  title: string;
  primary_metric: string;
  guardrail_metrics: string[];
  baseline_rate_pct: number | null;
  mde_relative_pct: number;
  weekly_cadence: number;
  required_n_per_arm: number | null;
  estimated_weeks: number | null;
  design_status: 'ESTIMABLE' | 'DESIGN_NOT_ESTIMABLE' | 'INCONCLUSIVE';
  design_note: string;
  approval_status: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  created_by_user_id: string;
  planned_slots: ExperimentPlannedSlot[];
}

export interface ApprovalAuditEntry {
  id: string;
  action: 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CHANGES_REQUESTED';
  actor_name: string;
  actor_role: MemberRole;
  note: string;
  timestamp: string;
}

export interface ApprovalItem {
  id: string;
  workspace_id: string;
  brand_id: string;
  subject_type: ApprovalSubjectType;
  subject_id: string;
  subject_title: string;
  subject_version: string;
  payload_hash: string;
  requested_by_user_id: string;
  requested_by_name: string;
  status: ApprovalStatus;
  created_at: string;
  audit_trail: ApprovalAuditEntry[];
}

export interface AiRun {
  id: string;
  workspace_id: string;
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';
  provider: string;
  is_mock: boolean;
  poll_attempt: number;
  current_backoff_ms: number;
  backoff_schedule: number[];
  started_at: string;
  completed_at?: string;
  result_strategy_id?: string;
  error_message?: string;
}

export interface ByokCredential {
  id: string;
  workspace_id: string;
  provider: AiProvider;
  label: string;
  last_four: string;
  status: 'ACTIVE' | 'REVOKED';
  created_at: string;
}

export interface UsageReservation {
  id: string;
  workspace_id: string;
  run_id: string;
  provider: string;
  mode: 'BYOK' | 'HOSTED_CREDITS' | 'MOCK';
  estimated_tokens: number;
  settled_tokens: number | null;
  status: 'RESERVED' | 'SETTLED' | 'OUTCOME_UNKNOWN';
  created_at: string;
}

export interface SessionState {
  session_token: string;
  user: User;
  active_workspace_id: string;
  active_brand_id: string;
}

export interface KpiMetric {
  id: string;
  label: string;
  value_display: string;
  is_missing: boolean;
  is_zero: boolean;
  delta_label: string;
  delta_tone: 'positive' | 'neutral' | 'amber';
  denominator_window: string;
}
