-- Skema PostgreSQL (SRS Lampiran B, 27 tabel). Dibangkitkan dari kamus data; ditinjau sebelum produksi.
-- Semua tabel kecuali holidays memiliki user_id. Teks yang disimpan hanya versi tersamar.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text,
  display_name text,
  timezone text,
  locale text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS google_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  google_sub text,
  scopes text,
  refresh_token_enc bytea,
  status text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS preferences (
  user_id uuid,
  quiet_hours jsonb,
  focus_rules jsonb,
  prayer_mode boolean,
  prayer_method text,
  ramadan_mode boolean,
  interruption_budget integer,
  voice_speak_allowed boolean,
  weekly_capacity_minutes integer,
  productivity_factor numeric,
  voice_enabled boolean NOT NULL DEFAULT true,
  reply_drafting_enabled boolean NOT NULL DEFAULT true,
  notification_allowlist jsonb NOT NULL DEFAULT '[]'::jsonb,
  style_learning_enabled boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  fcm_token text,
  platform text,
  last_seen timestamptz
);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  started_at timestamptz,
  ended_at timestamptz,
  end_reason text,
  channel text
);

CREATE TABLE IF NOT EXISTS turns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid REFERENCES sessions(id) ON DELETE CASCADE,
  role text,
  text_masked text,
  model text,
  tokens_in integer,
  tokens_out integer,
  latency_ms integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  kind text,
  external_ref text,
  masked_text text,
  masked boolean,
  captured_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  alias_masked text,
  relation text
);

CREATE TABLE IF NOT EXISTS commitments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  source_id uuid REFERENCES sources(id) ON DELETE CASCADE,
  contact_id uuid REFERENCES contacts(id) ON DELETE CASCADE,
  direction text,
  title text,
  due_at timestamptz,
  est_minutes integer,
  status text,
  confidence numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  context text
);

CREATE TABLE IF NOT EXISTS tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  commitment_id uuid REFERENCES commitments(id) ON DELETE CASCADE,
  title text,
  priority integer,
  due_at timestamptz,
  est_minutes integer,
  actual_minutes integer,
  status text,
  context text
);

CREATE TABLE IF NOT EXISTS time_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  task_id uuid REFERENCES tasks(id) ON DELETE CASCADE,
  google_event_id text,
  starts_at timestamptz,
  ends_at timestamptz,
  kind text,
  status text,
  context text
);

CREATE TABLE IF NOT EXISTS follow_ups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  commitment_id uuid REFERENCES commitments(id) ON DELETE CASCADE,
  due_at timestamptz,
  nudge_count integer,
  draft_text text,
  status text
);

CREATE TABLE IF NOT EXISTS advice_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  commitment_id uuid REFERENCES commitments(id) ON DELETE CASCADE,
  recommendation text,
  rationale jsonb,
  decision text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS capacity_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  period_start date,
  period_end date,
  capacity_minutes integer,
  committed_minutes integer,
  status text,
  computed_at timestamptz
);

CREATE TABLE IF NOT EXISTS calendar_events_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  google_event_id text,
  title_masked text,
  starts_at timestamptz,
  ends_at timestamptz,
  attendees_count integer,
  fetched_at timestamptz,
  is_host boolean,
  has_conference boolean
);

CREATE TABLE IF NOT EXISTS protected_windows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  kind text,
  rrule text,
  starts_local time,
  ends_local time,
  context text
);

CREATE TABLE IF NOT EXISTS notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  source_id uuid REFERENCES sources(id) ON DELETE CASCADE,
  title text,
  body_masked text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS proactive_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  text_nl text,
  parsed jsonb,
  enabled boolean
);

CREATE TABLE IF NOT EXISTS interruption_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  rule_id uuid,
  reason text,
  urgency_score numeric,
  channel text,
  delivered boolean,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  kind text,
  payload jsonb,
  status text,
  attempts integer,
  run_after timestamptz,
  last_error text
);

CREATE TABLE IF NOT EXISTS pending_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  session_id uuid REFERENCES sessions(id) ON DELETE CASCADE,
  tool text,
  payload jsonb,
  risk_tier text,
  status text,
  idempotency_key text,
  readback_text text,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pending_action_id uuid REFERENCES pending_actions(id) ON DELETE CASCADE,
  channel text,
  decision text,
  transcript text,
  level smallint,
  decided_at timestamptz
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  pending_action_id uuid REFERENCES pending_actions(id) ON DELETE CASCADE,
  event text,
  detail jsonb,
  prev_hash text,
  hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  holiday_date date,
  name text,
  kind text
);

CREATE TABLE IF NOT EXISTS model_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  provider text,
  model text,
  window_date date,
  requests integer,
  tokens integer,
  quota_remaining integer
);

CREATE TABLE IF NOT EXISTS vip_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  kind text,
  value text,
  party_type text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  source_type text,
  source_id text,
  role text,
  lead_label text,
  fire_at timestamptz,
  status text,
  job_id uuid REFERENCES jobs(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS commitments_user_status_idx ON commitments (user_id, status);
CREATE INDEX IF NOT EXISTS reminders_fire_idx ON reminders (status, fire_at);
CREATE INDEX IF NOT EXISTS audit_logs_user_idx ON audit_logs (user_id);

-- Idempotensi penangkapan: sumber yang sama tidak membuat komitmen ganda (FR-CAP-04)
CREATE UNIQUE INDEX IF NOT EXISTS sources_user_ref_uk ON sources (user_id, kind, external_ref);
CREATE UNIQUE INDEX IF NOT EXISTS commitments_source_title_uk ON commitments (user_id, source_id, title);

CREATE UNIQUE INDEX IF NOT EXISTS reminders_unique_uk ON reminders (user_id, source_type, source_id, lead_label, fire_at);

-- Tambahan 23 Des 2026: aksi tertunda dan audit tahan restart, saklar dibaca server, akun Google.
ALTER TABLE preferences ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'Asia/Jakarta';
ALTER TABLE preferences ADD COLUMN IF NOT EXISTS day_start_min integer NOT NULL DEFAULT 480;
ALTER TABLE preferences ADD COLUMN IF NOT EXISTS day_end_min integer NOT NULL DEFAULT 1260;
CREATE UNIQUE INDEX IF NOT EXISTS preferences_user_uk ON preferences (user_id);
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS seq bigint;
CREATE UNIQUE INDEX IF NOT EXISTS audit_logs_seq_uk ON audit_logs (user_id, seq);
-- Satu kunci hanya boleh sekali dieksekusi (BR-08), termasuk setelah server restart.
DROP INDEX IF EXISTS pending_actions_idem_uk;
CREATE UNIQUE INDEX IF NOT EXISTS pending_actions_exec_uk ON pending_actions (user_id, idempotency_key) WHERE status IN ('EXECUTING','EXECUTED');
CREATE UNIQUE INDEX IF NOT EXISTS google_accounts_sub_uk ON google_accounts (google_sub);
CREATE UNIQUE INDEX IF NOT EXISTS google_accounts_user_uk ON google_accounts (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS devices_token_uk ON devices (fcm_token);

-- Data sintetis akun demo (bukan data pribadi), disimpan agar tahan antar permintaan di Workers.
CREATE TABLE IF NOT EXISTS demo_mail (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);
CREATE TABLE IF NOT EXISTS demo_events (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id text NOT NULL,
  payload jsonb NOT NULL,
  PRIMARY KEY (user_id, id)
);
