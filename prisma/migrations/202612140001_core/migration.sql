-- ZORA Phase 1 core schema. Reviewed SQL keeps tenant consistency constraints,
-- state fences, and append-only behavior explicit in PostgreSQL.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE workspace_kind AS ENUM ('CUSTOMER','DEMO');
CREATE TYPE workspace_status AS ENUM ('ACTIVE','DELETING','DELETED');
CREATE TYPE member_role AS ENUM ('OWNER','ADMIN','EDITOR','VIEWER');
CREATE TYPE member_status AS ENUM ('ACTIVE','INVITED','SUSPENDED');
CREATE TYPE brand_status AS ENUM ('ACTIVE','ARCHIVED','DELETING');
CREATE TYPE fact_provenance AS ENUM ('USER_PROFILE','USER_EDIT','DOCUMENT','IMPORT','AI_PROPOSAL');
CREATE TYPE fact_verification_status AS ENUM ('CONFIRMED','DISPUTED','SUPERSEDED');
CREATE TYPE memory_version_source AS ENUM ('USER_PROFILE','USER_EDIT','CONFIRMED_AI_PROPOSAL');
CREATE TYPE strategy_status AS ENUM ('DRAFT','PENDING_APPROVAL','APPROVED','REJECTED','SUPERSEDED');
CREATE TYPE ai_workflow AS ENUM ('STRATEGY_GENERATION','RECOMMENDATION_GENERATION');
CREATE TYPE ai_run_status AS ENUM ('RUNNING','PROPOSAL_READY','COMPLETED','FAILED','CANCELLED');
CREATE TYPE usage_reservation_status AS ENUM ('RESERVED','SETTLED','OUTCOME_UNKNOWN','RELEASED');
CREATE TYPE idempotency_status AS ENUM ('IN_PROGRESS','COMPLETED','FAILED');
CREATE TYPE provider AS ENUM ('OPENAI','GOOGLE_GEMINI','ANTHROPIC');
CREATE TYPE provider_credential_status AS ENUM ('ACTIVE','REVOKED','ROTATION_REQUIRED');
CREATE TYPE approval_subject_type AS ENUM ('STRATEGY_VERSION','RECOMMENDATION','EXPERIMENT');
CREATE TYPE approval_status AS ENUM ('PENDING','APPROVED','REJECTED','CHANGES_REQUESTED','EXPIRED','SUPERSEDED');
CREATE TYPE audit_actor_type AS ENUM ('USER','SYSTEM','OPERATOR');
CREATE TYPE social_account_status AS ENUM ('PENDING','CONNECTED','EXPIRED','REVOKED','ERROR');
CREATE TYPE webhook_event_status AS ENUM ('RECEIVED','VERIFIED','PROCESSED','REJECTED','FAILED');
CREATE TYPE proposal_status AS ENUM ('PENDING','CONFIRMED','REJECTED','EXPIRED');

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), clerk_subject text NOT NULL UNIQUE,
  email text, display_name text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, slug text NOT NULL UNIQUE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL, kind workspace_kind NOT NULL,
  ai_enabled boolean NOT NULL DEFAULT false, status workspace_status NOT NULL DEFAULT 'ACTIVE',
  write_generation bigint NOT NULL DEFAULT 1, deletion_started_at timestamptz, deleted_at timestamptz,
  daily_token_limit integer NOT NULL DEFAULT 0, monthly_token_limit integer NOT NULL DEFAULT 0,
  daily_request_limit integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION prevent_workspace_kind_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF NEW.kind IS DISTINCT FROM OLD.kind THEN RAISE EXCEPTION 'workspace kind is immutable'; END IF; RETURN NEW; END $$;
CREATE TRIGGER workspaces_kind_immutable BEFORE UPDATE OF kind ON workspaces FOR EACH ROW EXECUTE FUNCTION prevent_workspace_kind_change();

CREATE TABLE workspace_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT, role member_role NOT NULL,
  status member_status NOT NULL DEFAULT 'ACTIVE', joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(workspace_id,user_id), UNIQUE(workspace_id,id)
);
CREATE TABLE brands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  name text NOT NULL, industry text NOT NULL, description text NOT NULL, website_url text,
  timezone text NOT NULL DEFAULT 'UTC', primary_language text NOT NULL DEFAULT 'en', status brand_status NOT NULL DEFAULT 'ACTIVE',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(workspace_id,id)
);
CREATE TABLE brand_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, brand_id uuid NOT NULL,
  fact_key text NOT NULL, value_json jsonb NOT NULL, provenance fact_provenance NOT NULL,
  verification_status fact_verification_status NOT NULL DEFAULT 'CONFIRMED', source_document_id uuid,
  source_reference_json jsonb, created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
  supersedes_fact_id uuid, valid_from timestamptz, valid_to timestamptz, UNIQUE(workspace_id,brand_id,id),
  FOREIGN KEY(workspace_id,brand_id) REFERENCES brands(workspace_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(workspace_id,brand_id,supersedes_fact_id) REFERENCES brand_facts(workspace_id,brand_id,id) ON DELETE RESTRICT
);
CREATE TABLE brand_fact_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, brand_id uuid NOT NULL,
  candidate_fact_key text NOT NULL, candidate_value_json jsonb NOT NULL, provenance_json jsonb NOT NULL,
  status proposal_status NOT NULL DEFAULT 'PENDING', created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid REFERENCES users(id), decided_at timestamptz, decision_note text, confirmed_fact_id uuid,
  UNIQUE(workspace_id,brand_id,id), FOREIGN KEY(workspace_id,brand_id) REFERENCES brands(workspace_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(workspace_id,brand_id,confirmed_fact_id) REFERENCES brand_facts(workspace_id,brand_id,id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX brand_fact_proposals_confirmed_fact_uq ON brand_fact_proposals(confirmed_fact_id) WHERE confirmed_fact_id IS NOT NULL;
CREATE FUNCTION guard_fact_proposal_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW.candidate_fact_key,NEW.candidate_value_json,NEW.provenance_json,NEW.created_by,NEW.created_at)
    IS DISTINCT FROM (OLD.candidate_fact_key,OLD.candidate_value_json,OLD.provenance_json,OLD.created_by,OLD.created_at)
 THEN RAISE EXCEPTION 'fact proposal payload is immutable'; END IF;
 IF OLD.status <> 'PENDING' OR NEW.status = 'PENDING' THEN RAISE EXCEPTION 'fact proposal decision is one way'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER brand_fact_proposals_transition BEFORE UPDATE ON brand_fact_proposals FOR EACH ROW EXECUTE FUNCTION guard_fact_proposal_transition();

CREATE TABLE brand_memory_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, brand_id uuid NOT NULL,
 version integer NOT NULL, source memory_version_source NOT NULL, change_summary text NOT NULL,
 created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,brand_id,version), UNIQUE(workspace_id,brand_id,id),
 FOREIGN KEY(workspace_id,brand_id) REFERENCES brands(workspace_id,id) ON DELETE RESTRICT
);
CREATE TABLE memory_version_facts (
 workspace_id uuid NOT NULL, brand_id uuid NOT NULL, memory_version_id uuid NOT NULL, fact_id uuid NOT NULL,
 PRIMARY KEY(memory_version_id,fact_id), UNIQUE(workspace_id,brand_id,memory_version_id,fact_id),
 FOREIGN KEY(workspace_id,brand_id,memory_version_id) REFERENCES brand_memory_versions(workspace_id,brand_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(workspace_id,brand_id,fact_id) REFERENCES brand_facts(workspace_id,brand_id,id) ON DELETE RESTRICT
);
CREATE TABLE strategies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, brand_id uuid NOT NULL,
 name text NOT NULL, status text NOT NULL DEFAULT 'ACTIVE', current_version_id uuid,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(workspace_id,brand_id,id),
 FOREIGN KEY(workspace_id,brand_id) REFERENCES brands(workspace_id,id) ON DELETE RESTRICT
);
CREATE TABLE ai_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
 brand_id uuid NOT NULL, workflow ai_workflow NOT NULL, status ai_run_status NOT NULL DEFAULT 'RUNNING',
 input_json jsonb NOT NULL, output_reference jsonb, model_provider text NOT NULL, model_name text NOT NULL,
 prompt_hash text NOT NULL, contract_version text NOT NULL, initiated_by uuid NOT NULL REFERENCES users(id),
 started_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz, error_code text, error_summary text,
 UNIQUE(workspace_id,id), UNIQUE(workspace_id,brand_id,id),
 FOREIGN KEY(workspace_id,brand_id) REFERENCES brands(workspace_id,id) ON DELETE RESTRICT
);
CREATE TABLE strategy_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, brand_id uuid NOT NULL, strategy_id uuid NOT NULL,
 version integer NOT NULL, strategy_json jsonb NOT NULL, brand_memory_version_id uuid NOT NULL, ai_run_id uuid NOT NULL,
 model_provider text NOT NULL, model_name text NOT NULL, prompt_hash text NOT NULL, created_by uuid NOT NULL REFERENCES users(id),
 canonical_payload_hash text NOT NULL, status strategy_status NOT NULL DEFAULT 'DRAFT', approved_at timestamptz,
 rejected_at timestamptz, superseded_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,strategy_id,version), UNIQUE(workspace_id,brand_id,id),
 FOREIGN KEY(workspace_id,brand_id,strategy_id) REFERENCES strategies(workspace_id,brand_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(workspace_id,brand_id,brand_memory_version_id) REFERENCES brand_memory_versions(workspace_id,brand_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(workspace_id,brand_id,ai_run_id) REFERENCES ai_runs(workspace_id,brand_id,id) ON DELETE RESTRICT
);
CREATE FUNCTION protect_strategy_version_payload() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW.workspace_id,NEW.brand_id,NEW.strategy_id,NEW.version,NEW.strategy_json,NEW.brand_memory_version_id,NEW.ai_run_id,
     NEW.model_provider,NEW.model_name,NEW.prompt_hash,NEW.created_by,NEW.canonical_payload_hash,NEW.created_at)
 IS DISTINCT FROM (OLD.workspace_id,OLD.brand_id,OLD.strategy_id,OLD.version,OLD.strategy_json,OLD.brand_memory_version_id,OLD.ai_run_id,
     OLD.model_provider,OLD.model_name,OLD.prompt_hash,OLD.created_by,OLD.canonical_payload_hash,OLD.created_at)
 THEN RAISE EXCEPTION 'strategy version payload is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER strategy_versions_payload_immutable BEFORE UPDATE ON strategy_versions FOR EACH ROW EXECUTE FUNCTION protect_strategy_version_payload();

CREATE TABLE ai_run_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, ai_run_id uuid NOT NULL,
 sequence integer NOT NULL, event_type text NOT NULL, payload_json jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(ai_run_id,sequence), FOREIGN KEY(workspace_id,ai_run_id) REFERENCES ai_runs(workspace_id,id) ON DELETE RESTRICT
);
CREATE TABLE idempotency_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL REFERENCES users(id), route text NOT NULL, key text NOT NULL,
 workspace_write_generation bigint NOT NULL, request_hash text NOT NULL, status idempotency_status NOT NULL DEFAULT 'IN_PROGRESS',
 lease_owner uuid, lease_generation bigint NOT NULL DEFAULT 0, lease_expires_at timestamptz, attempt_count integer NOT NULL DEFAULT 0,
 response_status integer, response_reference jsonb, error_code text, expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
 UNIQUE(workspace_id,actor_id,route,key), UNIQUE(workspace_id,id)
);
CREATE TABLE usage_reservations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
 actor_id uuid REFERENCES users(id), ai_run_id uuid, idempotency_record_id uuid UNIQUE,
 provider provider NOT NULL, model text NOT NULL, reserved_input_tokens integer NOT NULL, reserved_output_tokens integer NOT NULL,
 reserved_requests integer NOT NULL DEFAULT 1, actual_input_tokens integer, actual_output_tokens integer, actual_requests integer,
 estimated_cost_display text, status usage_reservation_status NOT NULL DEFAULT 'RESERVED', lease_generation bigint NOT NULL,
 workspace_write_generation bigint NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), settled_at timestamptz,
 UNIQUE(workspace_id,id), FOREIGN KEY(workspace_id,ai_run_id) REFERENCES ai_runs(workspace_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(workspace_id,idempotency_record_id) REFERENCES idempotency_records(workspace_id,id) ON DELETE RESTRICT
);
CREATE TABLE provider_credentials (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 created_by uuid NOT NULL REFERENCES users(id), provider provider NOT NULL, label text NOT NULL, key_ciphertext bytea NOT NULL,
 nonce bytea NOT NULL, auth_tag bytea NOT NULL, wrapped_dek bytea NOT NULL, encryption_key_version text NOT NULL,
 last_four text, status provider_credential_status NOT NULL DEFAULT 'ACTIVE', created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz, UNIQUE(workspace_id,id)
);
CREATE TABLE approvals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, brand_id uuid NOT NULL,
 subject_type approval_subject_type NOT NULL, subject_id uuid NOT NULL, subject_version text NOT NULL, payload_hash text NOT NULL,
 status approval_status NOT NULL DEFAULT 'PENDING', requested_by uuid NOT NULL REFERENCES users(id), decided_by uuid REFERENCES users(id),
 decision_note text, created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz, expires_at timestamptz,
 UNIQUE(workspace_id,brand_id,id), FOREIGN KEY(workspace_id,brand_id) REFERENCES brands(workspace_id,id) ON DELETE RESTRICT
);
CREATE TABLE audit_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
 brand_id uuid, actor_type audit_actor_type NOT NULL, actor_id uuid, action text NOT NULL, resource_type text NOT NULL,
 resource_id uuid, metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb, request_id uuid, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(workspace_id,brand_id) REFERENCES brands(workspace_id,id) ON DELETE RESTRICT
);
CREATE FUNCTION reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'audit_events are append only'; END $$;
CREATE TRIGGER audit_events_append_only BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();

-- Reserved schema only; social OAuth and webhook processing are excluded from MVP.
CREATE TABLE social_accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, brand_id uuid NOT NULL, platform text NOT NULL,
 external_account_id text NOT NULL, display_name text, status social_account_status NOT NULL DEFAULT 'PENDING',
 encrypted_credential_reference text, connected_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(workspace_id,brand_id,platform,external_account_id),
 FOREIGN KEY(workspace_id,brand_id) REFERENCES brands(workspace_id,id) ON DELETE RESTRICT
);
CREATE TABLE webhook_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid, provider text NOT NULL, provider_event_id text NOT NULL,
 signature_valid boolean NOT NULL, received_at timestamptz NOT NULL DEFAULT now(), processed_at timestamptz,
 status webhook_event_status NOT NULL DEFAULT 'RECEIVED', payload_hash text NOT NULL, redacted_payload_json jsonb NOT NULL,
 UNIQUE(provider,provider_event_id)
);
