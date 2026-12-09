CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS parents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_name TEXT NOT NULL,
  student_name TEXT NOT NULL,
  class_name TEXT NOT NULL,
  section TEXT DEFAULT '',
  whatsapp_number TEXT NOT NULL UNIQUE,
  opted_in INTEGER NOT NULL DEFAULT 1,
  consent_source TEXT DEFAULT 'school_admission_form',
  consent_timestamp TEXT DEFAULT (datetime('now')),
  opt_out_timestamp TEXT DEFAULT NULL,
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_parents_class ON parents(class_name);
CREATE INDEX IF NOT EXISTS idx_parents_opted ON parents(opted_in);

CREATE TABLE IF NOT EXISTS notice_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  body TEXT NOT NULL,
  meta_template_name TEXT DEFAULT '',
  meta_language TEXT DEFAULT 'en',
  is_system INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  message_body TEXT NOT NULL,
  template_id INTEGER DEFAULT NULL,
  meta_template_name TEXT DEFAULT '',
  meta_language TEXT DEFAULT 'en',
  audience_type TEXT NOT NULL,
  audience_filter TEXT DEFAULT '',
  attachment_path TEXT DEFAULT '',
  attachment_name TEXT DEFAULT '',
  attachment_mime TEXT DEFAULT '',
  attachment_type TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued',
  scheduled_at TEXT DEFAULT NULL,
  sent_at TEXT DEFAULT NULL,
  total_targeted INTEGER NOT NULL DEFAULT 0,
  total_sent INTEGER NOT NULL DEFAULT 0,
  total_delivered INTEGER NOT NULL DEFAULT 0,
  total_read INTEGER NOT NULL DEFAULT 0,
  total_failed INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS message_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  notice_id INTEGER NOT NULL,
  parent_id INTEGER DEFAULT NULL,
  parent_name TEXT NOT NULL,
  student_name TEXT NOT NULL,
  class_name TEXT NOT NULL,
  whatsapp_number TEXT NOT NULL,
  personalized_message TEXT NOT NULL,
  wa_message_id TEXT DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  error_code TEXT DEFAULT '',
  error_message TEXT DEFAULT '',
  sent_at TEXT DEFAULT NULL,
  delivered_at TEXT DEFAULT NULL,
  read_at TEXT DEFAULT NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (notice_id) REFERENCES notices(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_msg_logs_notice ON message_logs(notice_id);
CREATE INDEX IF NOT EXISTS idx_msg_logs_wamid ON message_logs(wa_message_id);
CREATE INDEX IF NOT EXISTS idx_msg_logs_status ON message_logs(status);

CREATE TABLE IF NOT EXISTS admission_enquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_name TEXT NOT NULL,
  parent_name TEXT NOT NULL,
  mobile_number TEXT NOT NULL,
  class_applying TEXT NOT NULL,
  message TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL DEFAULT '',
  is_encrypted INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER DEFAULT NULL,
  actor_username TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT DEFAULT '',
  entity_id TEXT DEFAULT '',
  details TEXT DEFAULT '',
  ip_address TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  roll_number TEXT NOT NULL,
  student_name TEXT NOT NULL,
  father_name TEXT DEFAULT '',
  mother_name TEXT DEFAULT '',
  class_name TEXT NOT NULL,
  section TEXT DEFAULT '',
  academic_session TEXT NOT NULL DEFAULT '2025-26',
  parent_id INTEGER DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(roll_number, class_name, academic_session)
);

CREATE INDEX IF NOT EXISTS idx_students_class_session ON students(class_name, academic_session);

CREATE TABLE IF NOT EXISTS exams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  exam_type TEXT NOT NULL,
  academic_session TEXT NOT NULL,
  class_scope TEXT NOT NULL DEFAULT 'ALL',
  status TEXT NOT NULL DEFAULT 'draft',
  published_at TEXT DEFAULT NULL,
  created_by INTEGER DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(exam_type, academic_session, class_scope)
);

CREATE TABLE IF NOT EXISTS result_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exam_id INTEGER DEFAULT NULL,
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
  created_by INTEGER DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS marksheets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER DEFAULT NULL,
  exam_id INTEGER DEFAULT NULL,
  student_id INTEGER DEFAULT NULL,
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
  total_marks REAL DEFAULT 0,
  max_marks REAL DEFAULT 0,
  percentage REAL DEFAULT 0,
  grade TEXT DEFAULT '',
  result_status TEXT DEFAULT 'PASS',
  remarks TEXT DEFAULT '',
  pdf_path TEXT NOT NULL,
  original_filename TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  published_at TEXT DEFAULT NULL,
  download_count INTEGER NOT NULL DEFAULT 0,
  last_downloaded_at TEXT DEFAULT NULL,
  uploaded_by INTEGER DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(roll_number, class_name, academic_session, exam_type)
);

CREATE INDEX IF NOT EXISTS idx_marksheets_lookup ON marksheets(roll_number, class_name, academic_session, exam_type, status);

CREATE TABLE IF NOT EXISTS result_access_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  marksheet_id INTEGER DEFAULT NULL,
  roll_number TEXT NOT NULL,
  class_name TEXT NOT NULL,
  academic_session TEXT NOT NULL,
  exam_type TEXT NOT NULL,
  action TEXT NOT NULL,
  ip_address TEXT DEFAULT '',
  user_agent TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
