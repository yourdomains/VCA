CREATE DATABASE IF NOT EXISTS virat_children_academy CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE virat_children_academy;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(80) NOT NULL UNIQUE,
  full_name VARCHAR(150) NOT NULL,
  role VARCHAR(30) NOT NULL DEFAULT 'admin',
  password_hash VARCHAR(255) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS parents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  parent_name VARCHAR(150) NOT NULL,
  student_name VARCHAR(150) NOT NULL,
  class_name VARCHAR(50) NOT NULL,
  section VARCHAR(20) DEFAULT '',
  whatsapp_number VARCHAR(20) NOT NULL UNIQUE,
  opted_in TINYINT(1) NOT NULL DEFAULT 1,
  consent_source VARCHAR(100) DEFAULT 'school_admission_form',
  consent_timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
  opt_out_timestamp DATETIME NULL DEFAULT NULL,
  notes TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_parents_class (class_name),
  INDEX idx_parents_opted (opted_in)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS notice_templates (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(100) NOT NULL UNIQUE,
  title VARCHAR(200) NOT NULL,
  category VARCHAR(80) NOT NULL,
  body TEXT NOT NULL,
  meta_template_name VARCHAR(150) DEFAULT '',
  meta_language VARCHAR(20) DEFAULT 'en',
  is_system TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS notices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  message_body TEXT NOT NULL,
  template_id INT NULL DEFAULT NULL,
  meta_template_name VARCHAR(150) DEFAULT '',
  meta_language VARCHAR(20) DEFAULT 'en',
  audience_type VARCHAR(30) NOT NULL,
  audience_filter TEXT,
  attachment_path VARCHAR(500) DEFAULT '',
  attachment_name VARCHAR(255) DEFAULT '',
  attachment_mime VARCHAR(120) DEFAULT '',
  attachment_type VARCHAR(40) DEFAULT '',
  status VARCHAR(30) NOT NULL DEFAULT 'queued',
  scheduled_at DATETIME NULL DEFAULT NULL,
  sent_at DATETIME NULL DEFAULT NULL,
  total_targeted INT NOT NULL DEFAULT 0,
  total_sent INT NOT NULL DEFAULT 0,
  total_delivered INT NOT NULL DEFAULT 0,
  total_read INT NOT NULL DEFAULT 0,
  total_failed INT NOT NULL DEFAULT 0,
  created_by INT NULL DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS message_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  notice_id INT NOT NULL,
  parent_id INT NULL DEFAULT NULL,
  parent_name VARCHAR(150) NOT NULL,
  student_name VARCHAR(150) NOT NULL,
  class_name VARCHAR(50) NOT NULL,
  whatsapp_number VARCHAR(20) NOT NULL,
  personalized_message TEXT NOT NULL,
  wa_message_id VARCHAR(255) NULL DEFAULT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'queued',
  error_code VARCHAR(80) DEFAULT '',
  error_message TEXT,
  sent_at DATETIME NULL DEFAULT NULL,
  delivered_at DATETIME NULL DEFAULT NULL,
  read_at DATETIME NULL DEFAULT NULL,
  retry_count INT NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_msg_logs_notice (notice_id),
  INDEX idx_msg_logs_wamid (wa_message_id),
  INDEX idx_msg_logs_status (status),
  CONSTRAINT fk_msg_notice FOREIGN KEY (notice_id) REFERENCES notices(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS admission_enquiries (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_name VARCHAR(150) NOT NULL,
  parent_name VARCHAR(150) NOT NULL,
  mobile_number VARCHAR(20) NOT NULL,
  class_applying VARCHAR(50) NOT NULL,
  message TEXT,
  status VARCHAR(30) NOT NULL DEFAULT 'new',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key VARCHAR(120) PRIMARY KEY,
  setting_value TEXT NOT NULL,
  is_encrypted TINYINT(1) NOT NULL DEFAULT 0,
  updated_by VARCHAR(80) DEFAULT '',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS audit_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  actor_id INT NULL DEFAULT NULL,
  actor_username VARCHAR(80) NOT NULL,
  action VARCHAR(120) NOT NULL,
  entity_type VARCHAR(80) DEFAULT '',
  entity_id VARCHAR(80) DEFAULT '',
  details TEXT,
  ip_address VARCHAR(64) DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS students (
  id INT AUTO_INCREMENT PRIMARY KEY,
  roll_number VARCHAR(50) NOT NULL,
  student_name VARCHAR(150) NOT NULL,
  father_name VARCHAR(150) DEFAULT '',
  mother_name VARCHAR(150) DEFAULT '',
  class_name VARCHAR(50) NOT NULL,
  section VARCHAR(20) DEFAULT '',
  academic_session VARCHAR(30) NOT NULL DEFAULT '2025-26',
  parent_id INT NULL DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_student_roll_class_session (roll_number, class_name, academic_session),
  INDEX idx_students_class_session (class_name, academic_session)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS exams (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  exam_type VARCHAR(80) NOT NULL,
  academic_session VARCHAR(30) NOT NULL,
  class_scope VARCHAR(50) NOT NULL DEFAULT 'ALL',
  status VARCHAR(30) NOT NULL DEFAULT 'draft',
  published_at DATETIME NULL DEFAULT NULL,
  created_by INT NULL DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_exam_scope (exam_type, academic_session, class_scope)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS result_batches (
  id INT AUTO_INCREMENT PRIMARY KEY,
  exam_id INT NULL DEFAULT NULL,
  upload_method VARCHAR(40) NOT NULL,
  academic_session VARCHAR(30) NOT NULL,
  exam_type VARCHAR(80) NOT NULL,
  class_scope VARCHAR(50) NOT NULL DEFAULT 'ALL',
  total_in_file INT NOT NULL DEFAULT 0,
  matched_students INT NOT NULL DEFAULT 0,
  uploaded_marksheets INT NOT NULL DEFAULT 0,
  duplicate_records INT NOT NULL DEFAULT 0,
  missing_students INT NOT NULL DEFAULT 0,
  invalid_records INT NOT NULL DEFAULT 0,
  failed_uploads INT NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'draft',
  summary_json LONGTEXT,
  created_by INT NULL DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS marksheets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  batch_id INT NULL DEFAULT NULL,
  exam_id INT NULL DEFAULT NULL,
  student_id INT NULL DEFAULT NULL,
  roll_number VARCHAR(50) NOT NULL,
  student_name VARCHAR(150) NOT NULL,
  father_name VARCHAR(150) DEFAULT '',
  mother_name VARCHAR(150) DEFAULT '',
  class_name VARCHAR(50) NOT NULL,
  section VARCHAR(20) DEFAULT '',
  academic_session VARCHAR(30) NOT NULL,
  exam_type VARCHAR(80) NOT NULL,
  source_type VARCHAR(40) NOT NULL DEFAULT 'excel_generated',
  subjects_json LONGTEXT,
  total_marks DECIMAL(10,2) DEFAULT 0,
  max_marks DECIMAL(10,2) DEFAULT 0,
  percentage DECIMAL(6,2) DEFAULT 0,
  grade VARCHAR(20) DEFAULT '',
  result_status VARCHAR(40) DEFAULT 'PASS',
  remarks VARCHAR(255) DEFAULT '',
  pdf_path VARCHAR(500) NOT NULL,
  original_filename VARCHAR(255) DEFAULT '',
  status VARCHAR(30) NOT NULL DEFAULT 'draft',
  published_at DATETIME NULL DEFAULT NULL,
  download_count INT NOT NULL DEFAULT 0,
  last_downloaded_at DATETIME NULL DEFAULT NULL,
  uploaded_by INT NULL DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_marksheet_key (roll_number, class_name, academic_session, exam_type),
  INDEX idx_marksheets_lookup (roll_number, class_name, academic_session, exam_type, status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS result_access_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  marksheet_id INT NULL DEFAULT NULL,
  roll_number VARCHAR(50) NOT NULL,
  class_name VARCHAR(50) NOT NULL,
  academic_session VARCHAR(30) NOT NULL,
  exam_type VARCHAR(80) NOT NULL,
  action VARCHAR(50) NOT NULL,
  ip_address VARCHAR(64) DEFAULT '',
  user_agent VARCHAR(255) DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
