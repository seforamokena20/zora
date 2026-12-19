export type WorkspaceKind = 'CUSTOMER' | 'DEMO';
export type WorkspaceStatus = 'ACTIVE' | 'DELETING' | 'DELETED';
export type BrandStatus = 'ACTIVE' | 'ARCHIVED' | 'DELETING';
export type MemberRole = 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER';
export type ConfidenceLevel = 'LOW' | 'INSUFFICIENT';
export type FactProvenance =
  | 'USER_PROFILE'
  | 'USER_EDIT'
  | 'DOCUMENT'
  | 'IMPORT'
  | 'AI_PROPOSAL';
export type FactVerificationStatus = 'CONFIRMED' | 'DISPUTED' | 'SUPERSEDED';
export type MemoryVersionSource =
  | 'USER_PROFILE'
  | 'USER_EDIT'
  | 'CONFIRMED_AI_PROPOSAL';
export type FactCategory =
  | 'IDENTITY'
  | 'AUDIENCE'
  | 'CONTENT_PILLARS'
  | 'CONSTRAINTS';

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
  | 'CHANGES_REQUESTED'
  | 'EXPIRED'
  | 'SUPERSEDED';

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
  | 'CLERK'
  | 'DEMO_SANDBOX';

export interface User {
  id: string;
  email: string;
  full_name: string;
  initials: string;
  auth_method: AuthMethod;
  clerk_subject: string;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  kind: WorkspaceKind;
  ai_enabled: boolean;
  status: WorkspaceStatus;
  write_generation: number;
  member_count: number;
  daily_token_limit: number;
  monthly_token_limit: number;
  daily_request_limit: number;
  sso_domain?: string;
}

export interface WorkspaceMember {
  id: string;
  workspace_id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: MemberRole;
  status: 'ACTIVE' | 'INVITED' | 'SUSPENDED';
  joined_at: string;
  is_active_user?: boolean;
}

export interface Brand {
  id: string;
  workspace_id: string;
  name: string;
  industry: string;
  description: string;
  website_url?: string;
  timezone: string;
  primary_language: string;
  status: BrandStatus;
  primary_channels: string[];
  health_breakdown: {
    identity: number;
    audience: number;
    pillars: number;
  };
}

export interface BrandFact {
  id: string;
  workspace_id: string;
  brand_id: string;
  category: FactCategory;
  fact_key: string;
  statement: string;
  provenance: FactProvenance;
  verification_status: FactVerificationStatus;
  supersedes_fact_id: string | null;
  created_at: string;
  created_by: string;
  version_introduced: number;
}

export interface BrandFactProposal {
  id: string;
  workspace_id: string;
  brand_id: string;
  category: FactCategory;
  fact_key: string;
  proposed_statement: string;
  source_context: string;
  provenance_json: {
    source_run_id?: string;
    model_provider?: string;
    model_name?: string;
    references: string[];
  };
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'EXPIRED';
  confirmed_fact_id?: string | null;
  decided_by?: string | null;
  decided_at?: string | null;
  audit_note?: string;
  created_at: string;
}

export interface BrandMemoryVersion {
  id: string;
  workspace_id: string;
  brand_id: string;
  version_number: number;
  source: MemoryVersionSource;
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
  strategy_id: string;
  workspace_id: string;
  brand_id: string;
  version_label: string;
  version_number: number;
  status: StrategyStatus;
  brand_memory_version_id: string;
  brand_memory_version_label: string;
  ai_run_id: string;
  model_provider: string;
  model_name: string;
  prompt_hash: string;
  canonical_payload_hash: string;
  is_mock_output: boolean;
  objective: string;
  positioning_note: string;
  pillars: StrategyPillar[];
  guardrails: string[];
  created_at: string;
  approved_at?: string | null;
  rejected_at?: string | null;
  superseded_at?: string | null;
  created_by_user_id: string;
  created_by_name: string;
}

export type CalendarContentStatus = 'DRAFT' | 'PLANNED' | 'PUBLISHED';
export type CalendarPlatform = 'Instagram' | 'LinkedIn' | 'Facebook' | 'TikTok';
export type CalendarFormat = 'Reel' | 'Carousel' | 'Static Post' | 'Story' | 'Founder Text';
export type DraftStatus = 'DRAFT' | 'READY' | 'PLANNED' | 'PUBLISHED' | 'ARCHIVED';

export interface Draft {
  id: string;
  workspace_id: string;
  brand_id: string;
  title: string;
  hook: string;
  caption: string;
  cta: string;
  hashtags: string;
  platform: CalendarPlatform;
  format: CalendarFormat;
  pillar: string;
  internal_notes: string;
  status: DraftStatus;
  is_favorite: boolean;
  folder: string;
  tags: string[];
  campaign: string;
  source_strategy_id: string | null;
  calendar_entry_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface CalendarEntry {
  id: string;
  workspace_id: string;
  brand_id: string;
  title: string;
  platform: CalendarPlatform;
  format: CalendarFormat;
  pillar: string;
  caption: string;
  hashtags: string;
  scheduled_at: string;
  internal_notes: string;
  status: CalendarContentStatus;
  draft_id: string | null;
  source_strategy_id: string | null;
  created_at: string;
  updated_at: string;
}

export type PostEligibility =
  | 'MATURE'
  | 'TOO_NEW'
  | 'AGE_UNKNOWN'
  | 'WINDOW_UNKNOWN';

export type ClassificationStatus =
  | 'UNCLASSIFIED'
  | 'SUGGESTED'
  | 'HUMAN_CONFIRMED';

export interface CsvImportRow {
  post_id: string;
  has_external_post_id: boolean;
  dedup_key: string;
  published_at: string | null;
  channel: 'Instagram' | 'LinkedIn' | 'TikTok';
  format: 'Carousel' | 'Static Image' | 'Reel' | 'Founder Text';
  classification_status: ClassificationStatus;
  pillar_tag: string | null;
  pillar_review_status: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  reach: number | null;
  impressions: number | null;
  saves: number | null;
  interactions: number | null;
  engagement_rate: number | null;
  rate_denominator: 'REACH' | 'IMPRESSIONS' | 'SOURCE_PROVIDED' | 'NONE';
  measurement_kind: 'CUMULATIVE' | 'PERIOD' | 'RATE';
  eligibility: PostEligibility;
  exclusion_reason?: string;
}

export interface CsvImport {
  id: string;
  workspace_id: string;
  brand_id: string;
  filename: string;
  file_hash: string;
  preview_token_hash: string;
  file_size_bytes: number;
  platform: string;
  observed_at: string;
  mapping_version: string;
  status: 'PROCESSING' | 'CONFIRMED' | 'FAILED' | 'ARCHIVED';
  total_rows: number;
  mature_count: number;
  too_new_count: number;
  age_unknown_count: number;
  window_unknown_count: number;
  unconfirmed_tag_count: number;
  duplicate_row_count: number;
  used_weak_dedup_warning: boolean;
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
  min_pct: number;
  max_pct: number;
  missing_count: number;
  median_saves: number;
}

export interface AnalysisResult {
  id: string;
  workspace_id: string;
  brand_id: string;
  title: string;
  analysis_type: 'EXPLORATORY_FORMAT_COMPARISON' | 'DESCRIPTIVE_COHORT';
  method: 'exploratory-location-shift-v1';
  computation_status: 'COMPLETED' | 'NOT_COMPUTED';
  not_computed_reason?: 'ANALYSIS_BUDGET_EXCEEDED';
  confidence_label: ConfidenceLevel;
  metric_definition_version: string;
  analysis_code_version: string;
  cohort_definition_version: string;
  dataset_label: string;
  observation_window: string;
  test_mode: 'EXACT_RANK_SUM' | 'MONTE_CARLO_100K' | 'NONE';
  p_value_exploratory: number | null;
  temporal_imbalance_warning: string | null;
  common_shape_note: string;
  follower_confounder_note: string;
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
  next_collection_guidance: string;
}

export interface EvidenceItem {
  id: string;
  workspace_id: string;
  brand_id: string;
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
  workspace_id: string;
  brand_id: string;
  ai_run_id: string;
  strategy_version_id: string | null;
  title: string;
  locked_deterministic_finding: string;
  template_source: 'DETERMINISTIC · NESTJS TEMPLATE';
  evidence_links: RecommendationEvidenceLink[];
  ai_hypothesis: string;
  ai_rationale: string;
  suggested_action: string;
  confidence_label: ConfidenceLevel;
  confidence_method_version: string;
  limitations: string[];
  model_provider: string;
  model_name: string;
  prompt_hash: string;
  is_mock_output: boolean;
  status:
    | 'PROPOSED'
    | 'PENDING_APPROVAL'
    | 'APPROVED'
    | 'REJECTED'
    | 'APPLIED'
    | 'EXPIRED';
  created_by_user_id: string;
  created_at: string;
}

export interface ExperimentPlannedSlot {
  id: string;
  slot_number: number;
  scheduled_window: string;
  channel: 'Instagram' | 'LinkedIn' | 'TikTok';
  format: string;
  assigned_variant: 'Variant A (Treatment)' | 'Variant B (Control)';
  bound_post_id: string | null;
  observed_engagement_pct: number | null;
  maturity_status: 'UNBOUND' | 'TOO_NEW' | 'MATURE';
}

export interface Experiment {
  id: string;
  workspace_id: string;
  brand_id: string;
  recommendation_id: string | null;
  title: string;
  hypothesis: string;
  primary_metric: string;
  guardrail_metrics: string[];
  baseline_data_reference: string;
  baseline_rate_pct: number | null;
  mde_relative_pct: number;
  alpha: number;
  power: number;
  weekly_cadence: number;
  required_n_per_arm: number | null;
  estimated_weeks: number | null;
  sample_size_method_version: string;
  randomization_method_seed: string;
  observation_window: string;
  analysis_code_version: string;
  design_status: 'ESTIMABLE' | 'DESIGN_NOT_ESTIMABLE' | 'INCONCLUSIVE';
  design_note: string;
  status:
    | 'DRAFT'
    | 'PENDING_APPROVAL'
    | 'APPROVED'
    | 'RUNNING'
    | 'COMPLETED'
    | 'INCONCLUSIVE'
    | 'CANCELLED';
  conclusion?: string | null;
  created_by_user_id: string;
  planned_slots: ExperimentPlannedSlot[];
}

export interface ApprovalAuditEntry {
  id: string;
  action: 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CHANGES_REQUESTED' | 'EXPIRED';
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
  is_low_risk?: boolean;
  status: ApprovalStatus;
  created_at: string;
  decided_at?: string | null;
  expires_at?: string | null;
  audit_trail: ApprovalAuditEntry[];
}

export interface AiRun {
  id: string;
  workspace_id: string;
  brand_id: string;
  workflow: 'STRATEGY_GENERATION' | 'RECOMMENDATION_GENERATION';
  status: 'RUNNING' | 'PROPOSAL_READY' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  progress: {
    stage: string;
    message: string;
  };
  provider: string;
  model_name: string;
  is_mock: boolean;
  idempotency_key: string;
  poll_attempt: number;
  current_backoff_ms: number;
  backoff_schedule: number[];
  started_at: string;
  updated_at: string;
  completed_at?: string;
  proposal_id: string | null;
  error_code?: 'PROVIDER_OUTCOME_UNKNOWN' | 'VALIDATION_FAILED' | null;
  error_message?: string;
}

export interface ByokCredential {
  id: string;
  workspace_id: string;
  provider: AiProvider;
  label: string;
  last_four: string;
  encryption_key_version: string;
  status: 'ACTIVE' | 'REVOKED' | 'ROTATION_REQUIRED';
  created_at: string;
  revoked_at?: string | null;
}

export interface UsageReservation {
  id: string;
  workspace_id: string;
  run_id: string | null;
  provider: string;
  model: string;
  mode: 'BYOK' | 'MOCK';
  reserved_input_tokens: number;
  reserved_output_tokens: number;
  reserved_requests: number;
  actual_input_tokens: number | null;
  actual_output_tokens: number | null;
  actual_requests: number | null;
  estimated_cost_display: string | null;
  status: 'RESERVED' | 'SETTLED' | 'OUTCOME_UNKNOWN' | 'RELEASED';
  created_at: string;
  settled_at?: string | null;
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
