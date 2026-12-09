-- Supabase / PostgreSQL Schema for Virat Children Academy

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS parents (
  id BIGSERIAL PRIMARY KEY,
  parent_name TEXT NOT NULL,
  student_name TEXT NOT NULL,
  class_name TEXT NOT NULL,
  section TEXT DEFAULT '',
  whatsapp_number TEXT NOT NULL UNIQUE,
  opted_in INTEGER NOT NULL DEFAULT 1,
  consent_source TEXT DEFAULT 'school_admission_form',
  consent_timestamp TIMESTAMPTZ DEFAULT NOW(),
  opt_out_timestamp TIMESTAMPTZ NULL,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_parents_class ON parents(class_name);
CREATE INDEX IF NOT EXISTS idx_parents_opted ON parents(opted_in);

CREATE TABLE IF NOT EXISTS notice_templates (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  body TEXT NOT NULL,
  meta_template_name TEXT DEFAULT '',
  meta_language TEXT DEFAULT 'en',
  is_system INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notices (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  message_body TEXT NOT NULL,
  template_id BIGINT NULL,
  meta_template_name TEXT DEFAULT '',
  meta_language TEXT DEFAULT 'en',
  audience_type TEXT NOT NULL,
  audience_filter TEXT DEFAULT '',
  attachment_path TEXT DEFAULT '',
  attachment_name TEXT DEFAULT '',
  attachment_mime TEXT DEFAULT '',
  attachment_type TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued',
  scheduled_at TIMESTAMPTZ NULL,
  sent_at TIMESTAMPTZ NULL,
  total_targeted INTEGER NOT NULL DEFAULT 0,
  total_sent INTEGER NOT NULL DEFAULT 0,
  total_delivered INTEGER NOT NULL DEFAULT 0,
  total_read INTEGER NOT NULL DEFAULT 0,
  total_failed INTEGER NOT NULL DEFAULT 0,
  created_by BIGINT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS message_logs (
  id BIGSERIAL PRIMARY KEY,
  notice_id BIGINT NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
  parent_id BIGINT NULL,
  parent_name TEXT NOT NULL,
  student_name TEXT NOT NULL,
  class_name TEXT NOT NULL,
  whatsapp_number TEXT NOT NULL,
  personalized_message TEXT NOT NULL,
  wa_message_id TEXT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  error_code TEXT DEFAULT '',
  error_message TEXT DEFAULT '',
  sent_at TIMESTAMPTZ NULL,
  delivered_at TIMESTAMPTZ NULL,
  read_at TIMESTAMPTZ NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_msg_logs_notice ON message_logs(notice_id);
CREATE INDEX IF NOT EXISTS idx_msg_logs_wamid ON message_logs(wa_message_id);
CREATE INDEX IF NOT EXISTS idx_msg_logs_status ON message_logs(status);

CREATE TABLE IF NOT EXISTS admission_enquiries (
  id BIGSERIAL PRIMARY KEY,
  student_name TEXT NOT NULL,
  parent_name TEXT NOT NULL,
  mobile_number TEXT NOT NULL,
  class_applying TEXT NOT NULL,
  message TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL DEFAULT '',
  is_encrypted INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id BIGINT NULL,
  actor_username TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT DEFAULT '',
  entity_id TEXT DEFAULT '',
  details TEXT DEFAULT '',
  ip_address TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS students (
  id BIGSERIAL PRIMARY KEY,
  roll_number TEXT NOT NULL,
  student_name TEXT NOT NULL,
  father_name TEXT DEFAULT '',
  mother_name TEXT DEFAULT '',
  class_name TEXT NOT NULL,
  section TEXT DEFAULT '',
  academic_session TEXT NOT NULL DEFAULT '2025-26',
  parent_id BIGINT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(roll_number, class_name, academic_session)
);

CREATE INDEX IF NOT EXISTS idx_students_class_session ON students(class_name, academic_session);

CREATE TABLE IF NOT EXISTS exams (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  exam_type TEXT NOT NULL,
  academic_session TEXT NOT NULL,
  class_scope TEXT NOT NULL DEFAULT 'ALL',
  status TEXT NOT NULL DEFAULT 'draft',
  published_at TIMESTAMPTZ NULL,
  created_by BIGINT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(exam_type, academic_session, class_scope)
);

CREATE TABLE IF NOT EXISTS result_batches (
  id BIGSERIAL PRIMARY KEY,
  exam_id BIGINT NULL,
  upload_method TEXT NOT NULL,
  academic_session TEXT NOT NULL,
  exam_type TEXT NOT NULL,
  class_scope TEXT NOT NULL DEFAULT 'ALL',
  total_in_file INTEGER NOT NULL DEFAULT 0,
  matched_students INTEGER NOT NULL DEFAULT 0,
  uploaded_marksheets INTEGER NOT NULL DEFAULT 0,
  duplicate_records INTEGER NOT NULL DEFAULT 0,
  missing_students INTEGER NOT NULL DEFAULT 0,
  invalid_records INTEGER NOT NULL DEFAULT 0,
  failed_uploads INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',
  summary_json TEXT DEFAULT '{}',
  created_by BIGINT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS marksheets (
  id BIGSERIAL PRIMARY KEY,
  batch_id BIGINT NULL,
  exam_id BIGINT NULL,
  student_id BIGINT NULL,
  roll_number TEXT NOT NULL,
  student_name TEXT NOT NULL,
  father_name TEXT DEFAULT '',
  mother_name TEXT DEFAULT '',
  class_name TEXT NOT NULL,
  section TEXT DEFAULT '',
  academic_session TEXT NOT NULL,
  exam_type TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'excel_generated',
  subjects_json TEXT DEFAULT '[]',
  total_marks NUMERIC(10,2) DEFAULT 0,
  max_marks NUMERIC(10,2) DEFAULT 0,
  percentage NUMERIC(6,2) DEFAULT 0,
  grade TEXT DEFAULT '',
  result_status TEXT DEFAULT 'PASS',
  remarks TEXT DEFAULT '',
  pdf_path TEXT NOT NULL,
  original_filename TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  published_at TIMESTAMPTZ NULL,
  download_count INTEGER NOT NULL DEFAULT 0,
  last_downloaded_at TIMESTAMPTZ NULL,
  uploaded_by BIGINT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(roll_number, class_name, academic_session, exam_type)
);

CREATE INDEX IF NOT EXISTS idx_marksheets_lookup ON marksheets(roll_number, class_name, academic_session, exam_type, status);

CREATE TABLE IF NOT EXISTS result_access_logs (
  id BIGSERIAL PRIMARY KEY,
  marksheet_id BIGINT NULL,
  roll_number TEXT NOT NULL,
  class_name TEXT NOT NULL,
  academic_session TEXT NOT NULL,
  exam_type TEXT NOT NULL,
  action TEXT NOT NULL,
  ip_address TEXT DEFAULT '',
  user_agent TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
