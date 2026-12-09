const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const mysql = require('mysql2/promise');
const { createClient } = require('@supabase/supabase-js');
const config = require('../config/env');

let clientType = config.db.client;
let sqliteDb = null;
let mysqlPool = null;
let supabase = null;

function nowIso() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function saveSqlite() {
  if (!sqliteDb) return;
  const dir = path.dirname(config.db.sqlitePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const data = sqliteDb.export();
  fs.writeFileSync(config.db.sqlitePath, Buffer.from(data));
}

async function initDatabase() {
  if (clientType === 'mysql') {
    mysqlPool = mysql.createPool({
      host: config.db.mysql.host,
      port: config.db.mysql.port,
      user: config.db.mysql.user,
      password: config.db.mysql.password,
      database: config.db.mysql.database,
      waitForConnections: true,
      connectionLimit: 10,
      timezone: 'Z',
    });
    await mysqlPool.query('SELECT 1');
    console.log(`[DB] Connected to MySQL (${config.db.mysql.host}:${config.db.mysql.port}/${config.db.mysql.database})`);
    return;
  }

  if (clientType === 'supabase') {
    if (!config.db.supabase.url || !config.db.supabase.serviceRoleKey) {
      throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required when DB_CLIENT=supabase');
    }
    supabase = createClient(config.db.supabase.url, config.db.supabase.serviceRoleKey, {
      auth: { persistSession: false },
    });
    console.log('[DB] Connected to Supabase client');
    return;
  }

  // Default: SQLite (sql.js)
  clientType = 'sqlite';
  const SQL = await initSqlJs();
  if (fs.existsSync(config.db.sqlitePath)) {
    const fileBuffer = fs.readFileSync(config.db.sqlitePath);
    sqliteDb = new SQL.Database(fileBuffer);
  } else {
    sqliteDb = new SQL.Database();
  }
  sqliteDb.run('PRAGMA foreign_keys = ON;');
  const schemaPath = path.resolve(process.cwd(), 'sql/sqlite_schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  sqliteDb.exec(schemaSql);
  saveSqlite();
  console.log(`[DB] Connected to SQLite (${config.db.sqlitePath})`);
}

async function sqlAll(sql, params = []) {
  if (clientType === 'mysql') {
    const [rows] = await mysqlPool.execute(sql, params);
    return rows;
  }
  const stmt = sqliteDb.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

async function sqlGet(sql, params = []) {
  const rows = await sqlAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

async function sqlRun(sql, params = []) {
  if (clientType === 'mysql') {
    const [res] = await mysqlPool.execute(sql, params);
    return { lastInsertRowid: res.insertId, changes: res.affectedRows };
  }
  sqliteDb.run(sql, params);
  const idRow = sqliteDb.exec('SELECT last_insert_rowid() AS id, changes() AS changes');
  const values = idRow[0] && idRow[0].values && idRow[0].values[0] ? idRow[0].values[0] : [0, 0];
  saveSqlite();
  return { lastInsertRowid: values[0], changes: values[1] };
}

// Unified Repository API supporting SQLite, MySQL, and Supabase
const db = {
  getClientType: () => clientType,

  // --- USERS ---
  async countUsers() {
    if (clientType === 'supabase') {
      const { count, error } = await supabase.from('users').select('id', { count: 'exact', head: true });
      if (error) throw error;
      return count || 0;
    }
    const row = await sqlGet('SELECT COUNT(*) AS cnt FROM users');
    return Number(row ? row.cnt : 0);
  },

  async findUserByUsername(username) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('users').select('*').eq('username', username).maybeSingle();
      if (error) throw error;
      return data;
    }
    return sqlGet('SELECT * FROM users WHERE username = ?', [username]);
  },

  async findUserById(id) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('users').select('id, username, full_name, role, is_active, created_at').eq('id', id).maybeSingle();
      if (error) throw error;
      return data;
    }
    return sqlGet('SELECT id, username, full_name, role, is_active, created_at FROM users WHERE id = ?', [id]);
  },

  async createUser({ username, full_name, role, password_hash }) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase
        .from('users')
        .insert({ username, full_name, role, password_hash, is_active: 1 })
        .select('id, username, full_name, role, is_active, created_at')
        .single();
      if (error) throw error;
      return data;
    }
    const res = await sqlRun(
      'INSERT INTO users (username, full_name, role, password_hash, is_active) VALUES (?, ?, ?, ?, 1)',
      [username, full_name, role, password_hash]
    );
    return this.findUserById(res.lastInsertRowid);
  },

  async listUsers() {
    if (clientType === 'supabase') {
      const { data, error } = await supabase
        .from('users')
        .select('id, username, full_name, role, is_active, created_at')
        .order('id', { ascending: true });
      if (error) throw error;
      return data || [];
    }
    return sqlAll('SELECT id, username, full_name, role, is_active, created_at FROM users ORDER BY id ASC');
  },

  // --- PARENTS ---
  async listParents({ search = '', className = '', consent = '', limit = 500, offset = 0 } = {}) {
    if (clientType === 'supabase') {
      let q = supabase.from('parents').select('*', { count: 'exact' });
      if (className && className !== 'ALL') q = q.eq('class_name', className);
      if (consent === 'opted_in') q = q.eq('opted_in', 1);
      if (consent === 'opted_out') q = q.eq('opted_in', 0);
      if (search) {
        const s = `%${search}%`;
        q = q.or(`parent_name.ilike.${s},student_name.ilike.${s},whatsapp_number.ilike.${s}`);
      }
      q = q.order('class_name', { ascending: true }).order('student_name', { ascending: true }).range(offset, offset + limit - 1);
      const { data, count, error } = await q;
      if (error) throw error;
      return { rows: data || [], total: count || 0 };
    }

    const where = [];
    const params = [];
    if (className && className !== 'ALL') {
      where.push('class_name = ?');
      params.push(className);
    }
    if (consent === 'opted_in') {
      where.push('opted_in = 1');
    } else if (consent === 'opted_out') {
      where.push('opted_in = 0');
    }
    if (search) {
      where.push('(LOWER(parent_name) LIKE ? OR LOWER(student_name) LIKE ? OR whatsapp_number LIKE ?)');
      const s = `%${search.toLowerCase()}%`;
      params.push(s, s, `%${search}%`);
    }
    const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const countRow = await sqlGet(`SELECT COUNT(*) AS cnt FROM parents ${whereClause}`, params);
    const rows = await sqlAll(
      `SELECT * FROM parents ${whereClause} ORDER BY class_name ASC, student_name ASC LIMIT ? OFFSET ?`,
      [...params, Number(limit), Number(offset)]
    );
    return { rows, total: Number(countRow ? countRow.cnt : 0) };
  },

  async findParentById(id) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('parents').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      return data;
    }
    return sqlGet('SELECT * FROM parents WHERE id = ?', [id]);
  },

  async findParentByNumber(whatsappNumber) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('parents').select('*').eq('whatsapp_number', whatsappNumber).maybeSingle();
      if (error) throw error;
      return data;
    }
    return sqlGet('SELECT * FROM parents WHERE whatsapp_number = ?', [whatsappNumber]);
  },

  async createParent(payload) {
    const ts = nowIso();
    const record = {
      parent_name: payload.parent_name,
      student_name: payload.student_name,
      class_name: payload.class_name,
      section: payload.section || '',
      whatsapp_number: payload.whatsapp_number,
      opted_in: payload.opted_in ? 1 : 0,
      consent_source: payload.consent_source || 'admin_entry',
      consent_timestamp: payload.opted_in ? ts : null,
      opt_out_timestamp: payload.opted_in ? null : ts,
      notes: payload.notes || '',
      created_at: ts,
      updated_at: ts,
    };
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('parents').insert(record).select('*').single();
      if (error) throw error;
      return data;
    }
    const res = await sqlRun(
      `INSERT INTO parents (parent_name, student_name, class_name, section, whatsapp_number, opted_in, consent_source, consent_timestamp, opt_out_timestamp, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.parent_name,
        record.student_name,
        record.class_name,
        record.section,
        record.whatsapp_number,
        record.opted_in,
        record.consent_source,
        record.consent_timestamp,
        record.opt_out_timestamp,
        record.notes,
        record.created_at,
        record.updated_at,
      ]
    );
    return this.findParentById(res.lastInsertRowid);
  },

  async updateParent(id, updates) {
    const existing = await this.findParentById(id);
    if (!existing) return null;
    const ts = nowIso();
    const optedIn = updates.opted_in !== undefined ? (updates.opted_in ? 1 : 0) : existing.opted_in;
    const consentTs = optedIn && !existing.opted_in ? ts : existing.consent_timestamp;
    const optOutTs = !optedIn && existing.opted_in ? ts : (optedIn ? null : existing.opt_out_timestamp);

    const next = {
      parent_name: updates.parent_name ?? existing.parent_name,
      student_name: updates.student_name ?? existing.student_name,
      class_name: updates.class_name ?? existing.class_name,
      section: updates.section ?? existing.section,
      whatsapp_number: updates.whatsapp_number ?? existing.whatsapp_number,
      opted_in: optedIn,
      consent_source: updates.consent_source ?? existing.consent_source,
      consent_timestamp: consentTs,
      opt_out_timestamp: optOutTs,
      notes: updates.notes ?? existing.notes,
      updated_at: ts,
    };

    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('parents').update(next).eq('id', id).select('*').single();
      if (error) throw error;
      return data;
    }
    await sqlRun(
      `UPDATE parents SET parent_name = ?, student_name = ?, class_name = ?, section = ?, whatsapp_number = ?,
       opted_in = ?, consent_source = ?, consent_timestamp = ?, opt_out_timestamp = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      [
        next.parent_name,
        next.student_name,
        next.class_name,
        next.section,
        next.whatsapp_number,
        next.opted_in,
        next.consent_source,
        next.consent_timestamp,
        next.opt_out_timestamp,
        next.notes,
        next.updated_at,
        id,
      ]
    );
    return this.findParentById(id);
  },

  async deleteParent(id) {
    if (clientType === 'supabase') {
      const { error } = await supabase.from('parents').delete().eq('id', id);
      if (error) throw error;
      return true;
    }
    const res = await sqlRun('DELETE FROM parents WHERE id = ?', [id]);
    return res.changes > 0;
  },

  async getClassBreakdown() {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('parents').select('class_name, opted_in');
      if (error) throw error;
      const map = new Map();
      for (const row of data || []) {
        const cur = map.get(row.class_name) || { class_name: row.class_name, total: 0, opted_in_count: 0 };
        cur.total += 1;
        if (row.opted_in) cur.opted_in_count += 1;
        map.set(row.class_name, cur);
      }
      return Array.from(map.values()).sort((a, b) => a.class_name.localeCompare(b.class_name));
    }
    return sqlAll(
      `SELECT class_name, COUNT(*) AS total, SUM(CASE WHEN opted_in = 1 THEN 1 ELSE 0 END) AS opted_in_count
       FROM parents GROUP BY class_name ORDER BY class_name ASC`
    );
  },

  async getTargetedParents({ audienceType, classes = [], parentIds = [], includeOptedOut = false }) {
    if (clientType === 'supabase') {
      let q = supabase.from('parents').select('*');
      if (!includeOptedOut) q = q.eq('opted_in', 1);
      if (audienceType === 'class' && classes.length > 0) q = q.in('class_name', classes);
      if (audienceType === 'individual' && parentIds.length > 0) q = q.in('id', parentIds);
      const { data, error } = await q.order('class_name', { ascending: true });
      if (error) throw error;
      return data || [];
    }

    const where = [];
    const params = [];
    if (!includeOptedOut) where.push('opted_in = 1');
    if (audienceType === 'class') {
      if (!classes.length) return [];
      where.push(`class_name IN (${classes.map(() => '?').join(',')})`);
      params.push(...classes);
    } else if (audienceType === 'individual') {
      if (!parentIds.length) return [];
      where.push(`id IN (${parentIds.map(() => '?').join(',')})`);
      params.push(...parentIds);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    return sqlAll(`SELECT * FROM parents ${clause} ORDER BY class_name ASC, student_name ASC`, params);
  },

  // --- TEMPLATES ---
  async listTemplates() {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('notice_templates').select('*').order('id', { ascending: true });
      if (error) throw error;
      return data || [];
    }
    return sqlAll('SELECT * FROM notice_templates ORDER BY id ASC');
  },

  async findTemplateBySlug(slug) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('notice_templates').select('*').eq('slug', slug).maybeSingle();
      if (error) throw error;
      return data;
    }
    return sqlGet('SELECT * FROM notice_templates WHERE slug = ?', [slug]);
  },

  async upsertTemplate(tpl) {
    const existing = tpl.id
      ? (clientType === 'supabase'
          ? (await supabase.from('notice_templates').select('*').eq('id', tpl.id).maybeSingle()).data
          : await sqlGet('SELECT * FROM notice_templates WHERE id = ?', [tpl.id]))
      : await this.findTemplateBySlug(tpl.slug);

    const ts = nowIso();
    if (existing) {
      if (clientType === 'supabase') {
        const { data, error } = await supabase
          .from('notice_templates')
          .update({
            title: tpl.title ?? existing.title,
            category: tpl.category ?? existing.category,
            body: tpl.body ?? existing.body,
            meta_template_name: tpl.meta_template_name ?? existing.meta_template_name,
            meta_language: tpl.meta_language ?? existing.meta_language,
            updated_at: ts,
          })
          .eq('id', existing.id)
          .select('*')
          .single();
        if (error) throw error;
        return data;
      }
      await sqlRun(
        `UPDATE notice_templates SET title = ?, category = ?, body = ?, meta_template_name = ?, meta_language = ?, updated_at = ? WHERE id = ?`,
        [
          tpl.title ?? existing.title,
          tpl.category ?? existing.category,
          tpl.body ?? existing.body,
          tpl.meta_template_name ?? existing.meta_template_name,
          tpl.meta_language ?? existing.meta_language,
          ts,
          existing.id,
        ]
      );
      return sqlGet('SELECT * FROM notice_templates WHERE id = ?', [existing.id]);
    }

    if (clientType === 'supabase') {
      const { data, error } = await supabase
        .from('notice_templates')
        .insert({
          slug: tpl.slug,
          title: tpl.title,
          category: tpl.category,
          body: tpl.body,
          meta_template_name: tpl.meta_template_name || '',
          meta_language: tpl.meta_language || 'en',
          is_system: tpl.is_system ? 1 : 0,
        })
        .select('*')
        .single();
      if (error) throw error;
      return data;
    }
    const res = await sqlRun(
      `INSERT INTO notice_templates (slug, title, category, body, meta_template_name, meta_language, is_system)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [tpl.slug, tpl.title, tpl.category, tpl.body, tpl.meta_template_name || '', tpl.meta_language || 'en', tpl.is_system ? 1 : 0]
    );
    return sqlGet('SELECT * FROM notice_templates WHERE id = ?', [res.lastInsertRowid]);
  },

  // --- NOTICES & MESSAGE LOGS ---
  async createNotice(payload) {
    const ts = nowIso();
    const record = {
      title: payload.title,
      message_body: payload.message_body,
      template_id: payload.template_id || null,
      meta_template_name: payload.meta_template_name || '',
      meta_language: payload.meta_language || 'en',
      audience_type: payload.audience_type,
      audience_filter: payload.audience_filter || '',
      attachment_path: payload.attachment_path || '',
      attachment_name: payload.attachment_name || '',
      attachment_mime: payload.attachment_mime || '',
      attachment_type: payload.attachment_type || '',
      status: payload.status || 'queued',
      scheduled_at: payload.scheduled_at || null,
      sent_at: payload.sent_at || null,
      total_targeted: payload.total_targeted || 0,
      total_sent: 0,
      total_delivered: 0,
      total_read: 0,
      total_failed: 0,
      created_by: payload.created_by || null,
      created_at: ts,
    };

    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('notices').insert(record).select('*').single();
      if (error) throw error;
      return data;
    }
    const res = await sqlRun(
      `INSERT INTO notices (title, message_body, template_id, meta_template_name, meta_language, audience_type, audience_filter,
       attachment_path, attachment_name, attachment_mime, attachment_type, status, scheduled_at, sent_at, total_targeted, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.title,
        record.message_body,
        record.template_id,
        record.meta_template_name,
        record.meta_language,
        record.audience_type,
        record.audience_filter,
        record.attachment_path,
        record.attachment_name,
        record.attachment_mime,
        record.attachment_type,
        record.status,
        record.scheduled_at,
        record.sent_at,
        record.total_targeted,
        record.created_by,
        record.created_at,
      ]
    );
    return this.findNoticeById(res.lastInsertRowid);
  },

  async findNoticeById(id) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('notices').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      return data;
    }
    return sqlGet('SELECT * FROM notices WHERE id = ?', [id]);
  },

  async updateNotice(id, updates) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('notices').update(updates).eq('id', id).select('*').single();
      if (error) throw error;
      return data;
    }
    const keys = Object.keys(updates);
    if (!keys.length) return this.findNoticeById(id);
    const sets = keys.map((k) => `${k} = ?`).join(', ');
    await sqlRun(`UPDATE notices SET ${sets} WHERE id = ?`, [...keys.map((k) => updates[k]), id]);
    return this.findNoticeById(id);
  },

  async listNotices(limit = 50) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('notices').select('*').order('id', { ascending: false }).limit(limit);
      if (error) throw error;
      return data || [];
    }
    return sqlAll('SELECT * FROM notices ORDER BY id DESC LIMIT ?', [limit]);
  },

  async getDueScheduledNotices() {
    const now = nowIso();
    if (clientType === 'supabase') {
      const { data, error } = await supabase
        .from('notices')
        .select('*')
        .eq('status', 'scheduled')
        .lte('scheduled_at', new Date().toISOString());
      if (error) throw error;
      return data || [];
    }
    return sqlAll("SELECT * FROM notices WHERE status = 'scheduled' AND scheduled_at <= ?", [now]);
  },

  async createMessageLog(log) {
    const ts = nowIso();
    const record = {
      notice_id: log.notice_id,
      parent_id: log.parent_id || null,
      parent_name: log.parent_name,
      student_name: log.student_name,
      class_name: log.class_name,
      whatsapp_number: log.whatsapp_number,
      personalized_message: log.personalized_message,
      wa_message_id: log.wa_message_id || null,
      status: log.status || 'queued',
      error_code: log.error_code || '',
      error_message: log.error_message || '',
      sent_at: log.sent_at || null,
      delivered_at: log.delivered_at || null,
      read_at: log.read_at || null,
      retry_count: log.retry_count || 0,
      updated_at: ts,
    };
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('message_logs').insert(record).select('*').single();
      if (error) throw error;
      return data;
    }
    const res = await sqlRun(
      `INSERT INTO message_logs (notice_id, parent_id, parent_name, student_name, class_name, whatsapp_number,
       personalized_message, wa_message_id, status, error_code, error_message, sent_at, delivered_at, read_at, retry_count, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.notice_id,
        record.parent_id,
        record.parent_name,
        record.student_name,
        record.class_name,
        record.whatsapp_number,
        record.personalized_message,
        record.wa_message_id,
        record.status,
        record.error_code,
        record.error_message,
        record.sent_at,
        record.delivered_at,
        record.read_at,
        record.retry_count,
        record.updated_at,
      ]
    );
    return sqlGet('SELECT * FROM message_logs WHERE id = ?', [res.lastInsertRowid]);
  },

  async updateMessageLog(id, updates) {
    updates.updated_at = nowIso();
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('message_logs').update(updates).eq('id', id).select('*').single();
      if (error) throw error;
      return data;
    }
    const keys = Object.keys(updates);
    const sets = keys.map((k) => `${k} = ?`).join(', ');
    await sqlRun(`UPDATE message_logs SET ${sets} WHERE id = ?`, [...keys.map((k) => updates[k]), id]);
    return sqlGet('SELECT * FROM message_logs WHERE id = ?', [id]);
  },

  async getMessageLogsByNotice(noticeId) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('message_logs').select('*').eq('notice_id', noticeId).order('id', { ascending: true });
      if (error) throw error;
      return data || [];
    }
    return sqlAll('SELECT * FROM message_logs WHERE notice_id = ? ORDER BY id ASC', [noticeId]);
  },

  async findMessageLogByWamid(waMessageId) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('message_logs').select('*').eq('wa_message_id', waMessageId).maybeSingle();
      if (error) throw error;
      return data;
    }
    return sqlGet('SELECT * FROM message_logs WHERE wa_message_id = ?', [waMessageId]);
  },

  async refreshNoticeCounters(noticeId) {
    const logs = await this.getMessageLogsByNotice(noticeId);
    const counts = {
      total_targeted: logs.length,
      total_sent: logs.filter((l) => ['sent', 'delivered', 'read'].includes(l.status)).length,
      total_delivered: logs.filter((l) => ['delivered', 'read'].includes(l.status)).length,
      total_read: logs.filter((l) => l.status === 'read').length,
      total_failed: logs.filter((l) => l.status === 'failed').length,
    };
    const pending = logs.filter((l) => l.status === 'queued').length;
    let status = 'completed';
    if (pending > 0) status = 'sending';
    else if (counts.total_failed > 0 && counts.total_sent > 0) status = 'partial';
    else if (counts.total_failed > 0 && counts.total_sent === 0) status = 'failed';

    await this.updateNotice(noticeId, { ...counts, status });
    return counts;
  },

  // --- ENQUIRIES ---
  async createEnquiry({ student_name, parent_name, mobile_number, class_applying, message }) {
    const ts = nowIso();
    if (clientType === 'supabase') {
      const { data, error } = await supabase
        .from('admission_enquiries')
        .insert({ student_name, parent_name, mobile_number, class_applying, message: message || '', status: 'new' })
        .select('*')
        .single();
      if (error) throw error;
      return data;
    }
    const res = await sqlRun(
      `INSERT INTO admission_enquiries (student_name, parent_name, mobile_number, class_applying, message, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'new', ?)`,
      [student_name, parent_name, mobile_number, class_applying, message || '', ts]
    );
    return sqlGet('SELECT * FROM admission_enquiries WHERE id = ?', [res.lastInsertRowid]);
  },

  async listEnquiries(limit = 100) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('admission_enquiries').select('*').order('id', { ascending: false }).limit(limit);
      if (error) throw error;
      return data || [];
    }
    return sqlAll('SELECT * FROM admission_enquiries ORDER BY id DESC LIMIT ?', [limit]);
  },

  async updateEnquiryStatus(id, status) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('admission_enquiries').update({ status }).eq('id', id).select('*').single();
      if (error) throw error;
      return data;
    }
    await sqlRun('UPDATE admission_enquiries SET status = ? WHERE id = ?', [status, id]);
    return sqlGet('SELECT * FROM admission_enquiries WHERE id = ?', [id]);
  },

  // --- SETTINGS ---
  async getSetting(key) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('app_settings').select('*').eq('setting_key', key).maybeSingle();
      if (error) throw error;
      return data;
    }
    return sqlGet('SELECT * FROM app_settings WHERE setting_key = ?', [key]);
  },

  async setSetting(key, value, isEncrypted = 0, updatedBy = '') {
    const ts = nowIso();
    if (clientType === 'supabase') {
      const { error } = await supabase.from('app_settings').upsert({
        setting_key: key,
        setting_value: value,
        is_encrypted: isEncrypted ? 1 : 0,
        updated_by: updatedBy,
        updated_at: ts,
      });
      if (error) throw error;
      return;
    }
    const existing = await this.getSetting(key);
    if (existing) {
      await sqlRun(
        'UPDATE app_settings SET setting_value = ?, is_encrypted = ?, updated_by = ?, updated_at = ? WHERE setting_key = ?',
        [value, isEncrypted ? 1 : 0, updatedBy, ts, key]
      );
    } else {
      await sqlRun(
        'INSERT INTO app_settings (setting_key, setting_value, is_encrypted, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)',
        [key, value, isEncrypted ? 1 : 0, updatedBy, ts]
      );
    }
  },

  // --- AUDIT LOGS ---
  async createAuditLog({ actor_id = null, actor_username, action, entity_type = '', entity_id = '', details = '', ip_address = '' }) {
    const ts = nowIso();
    if (clientType === 'supabase') {
      const { error } = await supabase.from('audit_logs').insert({
        actor_id,
        actor_username,
        action,
        entity_type,
        entity_id: String(entity_id || ''),
        details,
        ip_address,
      });
      if (error) throw error;
      return;
    }
    await sqlRun(
      `INSERT INTO audit_logs (actor_id, actor_username, action, entity_type, entity_id, details, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [actor_id, actor_username, action, entity_type, String(entity_id || ''), details, ip_address, ts]
    );
  },

  async listAuditLogs(limit = 100) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('audit_logs').select('*').order('id', { ascending: false }).limit(limit);
      if (error) throw error;
      return data || [];
    }
    return sqlAll('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?', [limit]);
  },

  // --- DASHBOARD STATS (Strictly Real Counts) ---
  async getDashboardStats() {
    if (clientType === 'supabase') {
      const [parentsRes, optedRes, logsRes, enquiriesRes, scheduledRes, stuRes, msRes] = await Promise.all([
        supabase.from('parents').select('id', { count: 'exact', head: true }),
        supabase.from('parents').select('id', { count: 'exact', head: true }).eq('opted_in', 1),
        supabase.from('message_logs').select('status'),
        supabase.from('admission_enquiries').select('id', { count: 'exact', head: true }).eq('status', 'new'),
        supabase.from('notices').select('id', { count: 'exact', head: true }).eq('status', 'scheduled'),
        supabase.from('students').select('id', { count: 'exact', head: true }),
        supabase.from('marksheets').select('status, download_count'),
      ]);
      const logs = logsRes.data || [];
      const ms = msRes.data || [];
      return {
        totalStudents: stuRes.count || parentsRes.count || 0,
        registeredStudents: stuRes.count || 0,
        totalParents: parentsRes.count || 0,
        optedInParents: optedRes.count || 0,
        totalMessagesSent: logs.filter((l) => ['sent', 'delivered', 'read'].includes(l.status)).length,
        totalDeliveredMessages: logs.filter((l) => ['delivered', 'read'].includes(l.status)).length,
        totalReadMessages: logs.filter((l) => l.status === 'read').length,
        pendingMessages: logs.filter((l) => l.status === 'queued').length,
        failedMessages: logs.filter((l) => l.status === 'failed').length,
        scheduledNotices: scheduledRes.count || 0,
        newEnquiries: enquiriesRes.count || 0,
        totalMarksheets: ms.length,
        publishedMarksheets: ms.filter((m) => m.status === 'published').length,
        totalMarksheetDownloads: ms.reduce((acc, m) => acc + Number(m.download_count || 0), 0),
      };
    }

    const parentRow = await sqlGet(
      'SELECT COUNT(*) AS total, SUM(CASE WHEN opted_in = 1 THEN 1 ELSE 0 END) AS opted_in FROM parents'
    );
    const msgRow = await sqlGet(`
      SELECT
        SUM(CASE WHEN status IN ('sent','delivered','read') THEN 1 ELSE 0 END) AS sent_cnt,
        SUM(CASE WHEN status IN ('delivered','read') THEN 1 ELSE 0 END) AS delivered_cnt,
        SUM(CASE WHEN status = 'read' THEN 1 ELSE 0 END) AS read_cnt,
        SUM(CASE WHEN status = 'queued' THEN 1 ELSE 0 END) AS pending_cnt,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_cnt
      FROM message_logs
    `);
    const schedRow = await sqlGet("SELECT COUNT(*) AS cnt FROM notices WHERE status = 'scheduled'");
    const enqRow = await sqlGet("SELECT COUNT(*) AS cnt FROM admission_enquiries WHERE status = 'new'");
    const stuRow = await sqlGet('SELECT COUNT(*) AS cnt FROM students');
    const msRow = await sqlGet(
      "SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) AS published_cnt, SUM(download_count) AS dl_cnt FROM marksheets"
    );

    return {
      totalStudents: Number(stuRow && stuRow.cnt ? stuRow.cnt : (parentRow ? parentRow.total : 0)),
      registeredStudents: Number(stuRow ? stuRow.cnt : 0),
      totalParents: Number(parentRow ? parentRow.total : 0),
      optedInParents: Number(parentRow && parentRow.opted_in ? parentRow.opted_in : 0),
      totalMessagesSent: Number(msgRow && msgRow.sent_cnt ? msgRow.sent_cnt : 0),
      totalDeliveredMessages: Number(msgRow && msgRow.delivered_cnt ? msgRow.delivered_cnt : 0),
      totalReadMessages: Number(msgRow && msgRow.read_cnt ? msgRow.read_cnt : 0),
      pendingMessages: Number(msgRow && msgRow.pending_cnt ? msgRow.pending_cnt : 0),
      failedMessages: Number(msgRow && msgRow.failed_cnt ? msgRow.failed_cnt : 0),
      scheduledNotices: Number(schedRow ? schedRow.cnt : 0),
      newEnquiries: Number(enqRow ? enqRow.cnt : 0),
      totalMarksheets: Number(msRow ? msRow.total : 0),
      publishedMarksheets: Number(msRow && msRow.published_cnt ? msRow.published_cnt : 0),
      totalMarksheetDownloads: Number(msRow && msRow.dl_cnt ? msRow.dl_cnt : 0),
    };
  },

  // --- STUDENTS ---
  async listStudents({ search = '', className = 'ALL', session = '', limit = 1000, offset = 0 } = {}) {
    if (clientType === 'supabase') {
      let q = supabase.from('students').select('*', { count: 'exact' });
      if (className && className !== 'ALL') q = q.eq('class_name', className);
      if (session && session !== 'ALL') q = q.eq('academic_session', session);
      if (search) {
        const s = `%${search}%`;
        q = q.or(`roll_number.ilike.${s},student_name.ilike.${s},father_name.ilike.${s}`);
      }
      q = q.order('class_name', { ascending: true }).order('roll_number', { ascending: true }).range(offset, offset + limit - 1);
      const { data, count, error } = await q;
      if (error) throw error;
      return { rows: data || [], total: count || 0 };
    }
    const where = [];
    const params = [];
    if (className && className !== 'ALL') {
      where.push('class_name = ?');
      params.push(className);
    }
    if (session && session !== 'ALL') {
      where.push('academic_session = ?');
      params.push(session);
    }
    if (search) {
      where.push('(LOWER(roll_number) LIKE ? OR LOWER(student_name) LIKE ? OR LOWER(father_name) LIKE ?)');
      const s = `%${search.toLowerCase()}%`;
      params.push(s, s, s);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const countRow = await sqlGet(`SELECT COUNT(*) AS cnt FROM students ${clause}`, params);
    const rows = await sqlAll(
      `SELECT * FROM students ${clause} ORDER BY class_name ASC, roll_number ASC LIMIT ? OFFSET ?`,
      [...params, Number(limit), Number(offset)]
    );
    return { rows, total: Number(countRow ? countRow.cnt : 0) };
  },

  async findStudentById(id) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('students').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      return data;
    }
    return sqlGet('SELECT * FROM students WHERE id = ?', [id]);
  },

  async findStudentByKey(rollNumber, className, academicSession) {
    const roll = String(rollNumber).trim();
    const cls = String(className).trim();
    const ses = String(academicSession).trim();
    if (clientType === 'supabase') {
      const { data, error } = await supabase
        .from('students')
        .select('*')
        .eq('roll_number', roll)
        .eq('class_name', cls)
        .eq('academic_session', ses)
        .maybeSingle();
      if (error) throw error;
      return data;
    }
    return sqlGet(
      'SELECT * FROM students WHERE LOWER(roll_number) = LOWER(?) AND LOWER(class_name) = LOWER(?) AND academic_session = ?',
      [roll, cls, ses]
    );
  },

  async createStudent(payload) {
    const ts = nowIso();
    const record = {
      roll_number: String(payload.roll_number).trim(),
      student_name: String(payload.student_name).trim(),
      father_name: String(payload.father_name || '').trim(),
      mother_name: String(payload.mother_name || '').trim(),
      class_name: String(payload.class_name).trim(),
      section: String(payload.section || '').trim(),
      academic_session: String(payload.academic_session || '2025-26').trim(),
      parent_id: payload.parent_id || null,
      created_at: ts,
      updated_at: ts,
    };
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('students').insert(record).select('*').single();
      if (error) throw error;
      return data;
    }
    const res = await sqlRun(
      `INSERT INTO students (roll_number, student_name, father_name, mother_name, class_name, section, academic_session, parent_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.roll_number,
        record.student_name,
        record.father_name,
        record.mother_name,
        record.class_name,
        record.section,
        record.academic_session,
        record.parent_id,
        record.created_at,
        record.updated_at,
      ]
    );
    return this.findStudentById(res.lastInsertRowid);
  },

  async updateStudent(id, updates) {
    const existing = await this.findStudentById(id);
    if (!existing) return null;
    const ts = nowIso();
    const next = {
      roll_number: updates.roll_number ?? existing.roll_number,
      student_name: updates.student_name ?? existing.student_name,
      father_name: updates.father_name ?? existing.father_name,
      mother_name: updates.mother_name ?? existing.mother_name,
      class_name: updates.class_name ?? existing.class_name,
      section: updates.section ?? existing.section,
      academic_session: updates.academic_session ?? existing.academic_session,
      parent_id: updates.parent_id !== undefined ? updates.parent_id : existing.parent_id,
      updated_at: ts,
    };
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('students').update(next).eq('id', id).select('*').single();
      if (error) throw error;
      return data;
    }
    await sqlRun(
      `UPDATE students SET roll_number = ?, student_name = ?, father_name = ?, mother_name = ?, class_name = ?, section = ?, academic_session = ?, parent_id = ?, updated_at = ? WHERE id = ?`,
      [
        next.roll_number,
        next.student_name,
        next.father_name,
        next.mother_name,
        next.class_name,
        next.section,
        next.academic_session,
        next.parent_id,
        next.updated_at,
        id,
      ]
    );
    return this.findStudentById(id);
  },

  async deleteStudent(id) {
    if (clientType === 'supabase') {
      const { error } = await supabase.from('students').delete().eq('id', id);
      if (error) throw error;
      return true;
    }
    const res = await sqlRun('DELETE FROM students WHERE id = ?', [id]);
    return res.changes > 0;
  },

  // --- EXAMS ---
  async listExams() {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('exams').select('*').order('id', { ascending: false });
      if (error) throw error;
      return data || [];
    }
    return sqlAll('SELECT * FROM exams ORDER BY id DESC');
  },

  async findOrCreateExam({ title, exam_type, academic_session, class_scope = 'ALL', created_by = null }) {
    if (clientType === 'supabase') {
      const { data: existing } = await supabase
        .from('exams')
        .select('*')
        .eq('exam_type', exam_type)
        .eq('academic_session', academic_session)
        .eq('class_scope', class_scope)
        .maybeSingle();
      if (existing) return existing;
      const { data, error } = await supabase
        .from('exams')
        .insert({ title: title || `${exam_type} (${academic_session})`, exam_type, academic_session, class_scope, status: 'draft', created_by })
        .select('*')
        .single();
      if (error) throw error;
      return data;
    }
    const existing = await sqlGet(
      'SELECT * FROM exams WHERE exam_type = ? AND academic_session = ? AND class_scope = ?',
      [exam_type, academic_session, class_scope]
    );
    if (existing) return existing;
    const ts = nowIso();
    const res = await sqlRun(
      `INSERT INTO exams (title, exam_type, academic_session, class_scope, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'draft', ?, ?, ?)`,
      [title || `${exam_type} (${academic_session})`, exam_type, academic_session, class_scope, created_by, ts, ts]
    );
    return sqlGet('SELECT * FROM exams WHERE id = ?', [res.lastInsertRowid]);
  },

  async updateExamStatus(examId, status) {
    const ts = nowIso();
    const pubAt = status === 'published' ? ts : null;
    if (clientType === 'supabase') {
      const { data, error } = await supabase
        .from('exams')
        .update({ status, published_at: pubAt, updated_at: ts })
        .eq('id', examId)
        .select('*')
        .single();
      if (error) throw error;
      return data;
    }
    await sqlRun('UPDATE exams SET status = ?, published_at = ?, updated_at = ? WHERE id = ?', [status, pubAt, ts, examId]);
    return sqlGet('SELECT * FROM exams WHERE id = ?', [examId]);
  },

  // --- RESULT BATCHES ---
  async createResultBatch(payload) {
    const ts = nowIso();
    const record = {
      exam_id: payload.exam_id || null,
      upload_method: payload.upload_method,
      academic_session: payload.academic_session,
      exam_type: payload.exam_type,
      class_scope: payload.class_scope || 'ALL',
      total_in_file: payload.total_in_file || 0,
      matched_students: payload.matched_students || 0,
      uploaded_marksheets: payload.uploaded_marksheets || 0,
      duplicate_records: payload.duplicate_records || 0,
      missing_students: payload.missing_students || 0,
      invalid_records: payload.invalid_records || 0,
      failed_uploads: payload.failed_uploads || 0,
      status: payload.status || 'draft',
      summary_json: typeof payload.summary_json === 'string' ? payload.summary_json : JSON.stringify(payload.summary_json || {}),
      created_by: payload.created_by || null,
      created_at: ts,
    };
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('result_batches').insert(record).select('*').single();
      if (error) throw error;
      return data;
    }
    const res = await sqlRun(
      `INSERT INTO result_batches (exam_id, upload_method, academic_session, exam_type, class_scope, total_in_file,
       matched_students, uploaded_marksheets, duplicate_records, missing_students, invalid_records, failed_uploads, status, summary_json, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.exam_id,
        record.upload_method,
        record.academic_session,
        record.exam_type,
        record.class_scope,
        record.total_in_file,
        record.matched_students,
        record.uploaded_marksheets,
        record.duplicate_records,
        record.missing_students,
        record.invalid_records,
        record.failed_uploads,
        record.status,
        record.summary_json,
        record.created_by,
        record.created_at,
      ]
    );
    return sqlGet('SELECT * FROM result_batches WHERE id = ?', [res.lastInsertRowid]);
  },

  async updateResultBatchStatus(batchId, status) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('result_batches').update({ status }).eq('id', batchId).select('*').single();
      if (error) throw error;
      return data;
    }
    await sqlRun('UPDATE result_batches SET status = ? WHERE id = ?', [status, batchId]);
    return sqlGet('SELECT * FROM result_batches WHERE id = ?', [batchId]);
  },

  async updateResultBatchSummary(batchId, summary) {
    const fields = {
      matched_students: summary.matchedStudents || 0,
      uploaded_marksheets: summary.uploadedMarksheets || 0,
      duplicate_records: summary.duplicateRecords || 0,
      missing_students: summary.missingStudents || 0,
      invalid_records: summary.invalidRecords || 0,
      failed_uploads: summary.failedUploads || 0,
      status: summary.status || 'draft',
      summary_json: JSON.stringify(summary.issues || []),
    };
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('result_batches').update(fields).eq('id', batchId).select('*').single();
      if (error) throw error;
      return data;
    }
    await sqlRun(
      `UPDATE result_batches SET matched_students = ?, uploaded_marksheets = ?, duplicate_records = ?,
       missing_students = ?, invalid_records = ?, failed_uploads = ?, status = ?, summary_json = ? WHERE id = ?`,
      [
        fields.matched_students,
        fields.uploaded_marksheets,
        fields.duplicate_records,
        fields.missing_students,
        fields.invalid_records,
        fields.failed_uploads,
        fields.status,
        fields.summary_json,
        batchId,
      ]
    );
    return sqlGet('SELECT * FROM result_batches WHERE id = ?', [batchId]);
  },

  async listResultBatches(limit = 50) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('result_batches').select('*').order('id', { ascending: false }).limit(limit);
      if (error) throw error;
      return data || [];
    }
    return sqlAll('SELECT * FROM result_batches ORDER BY id DESC LIMIT ?', [limit]);
  },

  // --- MARKSHEETS ---
  async findMarksheetById(id) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('marksheets').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      return data;
    }
    return sqlGet('SELECT * FROM marksheets WHERE id = ?', [id]);
  },

  async findMarksheetByKey(rollNumber, className, academicSession, examType) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase
        .from('marksheets')
        .select('*')
        .eq('roll_number', rollNumber)
        .eq('class_name', className)
        .eq('academic_session', academicSession)
        .eq('exam_type', examType)
        .maybeSingle();
      if (error) throw error;
      return data;
    }
    return sqlGet(
      'SELECT * FROM marksheets WHERE LOWER(roll_number) = LOWER(?) AND LOWER(class_name) = LOWER(?) AND academic_session = ? AND LOWER(exam_type) = LOWER(?)',
      [rollNumber, className, academicSession, examType]
    );
  },

  async findPublishedMarksheet(rollNumber, className, academicSession, examType) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase
        .from('marksheets')
        .select('*')
        .eq('roll_number', rollNumber)
        .eq('class_name', className)
        .eq('academic_session', academicSession)
        .eq('exam_type', examType)
        .eq('status', 'published')
        .maybeSingle();
      if (error) throw error;
      return data;
    }
    return sqlGet(
      "SELECT * FROM marksheets WHERE LOWER(roll_number) = LOWER(?) AND LOWER(class_name) = LOWER(?) AND academic_session = ? AND LOWER(exam_type) = LOWER(?) AND status = 'published'",
      [rollNumber, className, academicSession, examType]
    );
  },

  async upsertMarksheet(payload) {
    const existing = await this.findMarksheetByKey(
      payload.roll_number,
      payload.class_name,
      payload.academic_session,
      payload.exam_type
    );
    const ts = nowIso();
    const record = {
      batch_id: payload.batch_id || null,
      exam_id: payload.exam_id || null,
      student_id: payload.student_id || null,
      roll_number: String(payload.roll_number).trim(),
      student_name: String(payload.student_name).trim(),
      father_name: String(payload.father_name || '').trim(),
      mother_name: String(payload.mother_name || '').trim(),
      class_name: String(payload.class_name).trim(),
      section: String(payload.section || '').trim(),
      academic_session: String(payload.academic_session).trim(),
      exam_type: String(payload.exam_type).trim(),
      source_type: payload.source_type || 'excel_generated',
      subjects_json: typeof payload.subjects_json === 'string' ? payload.subjects_json : JSON.stringify(payload.subjects_json || []),
      total_marks: Number(payload.total_marks || 0),
      max_marks: Number(payload.max_marks || 0),
      percentage: Number(payload.percentage || 0),
      grade: String(payload.grade || ''),
      result_status: String(payload.result_status || 'PASS'),
      remarks: String(payload.remarks || ''),
      pdf_path: payload.pdf_path,
      original_filename: payload.original_filename || '',
      status: payload.status || 'draft',
      published_at: payload.status === 'published' ? ts : null,
      uploaded_by: payload.uploaded_by || null,
      updated_at: ts,
    };

    if (existing) {
      if (clientType === 'supabase') {
        const { data, error } = await supabase.from('marksheets').update(record).eq('id', existing.id).select('*').single();
        if (error) throw error;
        return data;
      }
      await sqlRun(
        `UPDATE marksheets SET batch_id = ?, exam_id = ?, student_id = ?, student_name = ?, father_name = ?, mother_name = ?,
         section = ?, source_type = ?, subjects_json = ?, total_marks = ?, max_marks = ?, percentage = ?, grade = ?,
         result_status = ?, remarks = ?, pdf_path = ?, original_filename = ?, status = ?, published_at = ?, uploaded_by = ?, updated_at = ?
         WHERE id = ?`,
        [
          record.batch_id,
          record.exam_id,
          record.student_id,
          record.student_name,
          record.father_name,
          record.mother_name,
          record.section,
          record.source_type,
          record.subjects_json,
          record.total_marks,
          record.max_marks,
          record.percentage,
          record.grade,
          record.result_status,
          record.remarks,
          record.pdf_path,
          record.original_filename,
          record.status,
          record.published_at,
          record.uploaded_by,
          record.updated_at,
          existing.id,
        ]
      );
      return this.findMarksheetById(existing.id);
    }

    record.created_at = ts;
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('marksheets').insert(record).select('*').single();
      if (error) throw error;
      return data;
    }
    const res = await sqlRun(
      `INSERT INTO marksheets (batch_id, exam_id, student_id, roll_number, student_name, father_name, mother_name, class_name,
       section, academic_session, exam_type, source_type, subjects_json, total_marks, max_marks, percentage, grade, result_status,
       remarks, pdf_path, original_filename, status, published_at, uploaded_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.batch_id,
        record.exam_id,
        record.student_id,
        record.roll_number,
        record.student_name,
        record.father_name,
        record.mother_name,
        record.class_name,
        record.section,
        record.academic_session,
        record.exam_type,
        record.source_type,
        record.subjects_json,
        record.total_marks,
        record.max_marks,
        record.percentage,
        record.grade,
        record.result_status,
        record.remarks,
        record.pdf_path,
        record.original_filename,
        record.status,
        record.published_at,
        record.uploaded_by,
        record.created_at,
        record.updated_at,
      ]
    );
    return this.findMarksheetById(res.lastInsertRowid);
  },

  async listMarksheets({ className = 'ALL', session = '', examType = '', status = '', search = '', batchId = '', limit = 500 } = {}) {
    if (clientType === 'supabase') {
      let q = supabase.from('marksheets').select('*');
      if (className && className !== 'ALL') q = q.eq('class_name', className);
      if (session && session !== 'ALL') q = q.eq('academic_session', session);
      if (examType && examType !== 'ALL') q = q.eq('exam_type', examType);
      if (status && status !== 'ALL') q = q.eq('status', status);
      if (batchId) q = q.eq('batch_id', Number(batchId));
      if (search) {
        const s = `%${search}%`;
        q = q.or(`roll_number.ilike.${s},student_name.ilike.${s}`);
      }
      const { data, error } = await q.order('class_name', { ascending: true }).order('roll_number', { ascending: true }).limit(limit);
      if (error) throw error;
      return data || [];
    }
    const where = [];
    const params = [];
    if (className && className !== 'ALL') {
      where.push('class_name = ?');
      params.push(className);
    }
    if (session && session !== 'ALL') {
      where.push('academic_session = ?');
      params.push(session);
    }
    if (examType && examType !== 'ALL') {
      where.push('exam_type = ?');
      params.push(examType);
    }
    if (status && status !== 'ALL') {
      where.push('status = ?');
      params.push(status);
    }
    if (batchId) {
      where.push('batch_id = ?');
      params.push(Number(batchId));
    }
    if (search) {
      where.push('(LOWER(roll_number) LIKE ? OR LOWER(student_name) LIKE ?)');
      const s = `%${search.toLowerCase()}%`;
      params.push(s, s);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    return sqlAll(`SELECT * FROM marksheets ${clause} ORDER BY class_name ASC, roll_number ASC LIMIT ?`, [...params, Number(limit)]);
  },

  async setBatchPublishStatus(batchId, status) {
    const ts = nowIso();
    const pubAt = status === 'published' ? ts : null;
    if (clientType === 'supabase') {
      const { data, error } = await supabase
        .from('marksheets')
        .update({ status, published_at: pubAt, updated_at: ts })
        .eq('batch_id', batchId)
        .select('id');
      if (error) throw error;
      await this.updateResultBatchStatus(batchId, status);
      return (data || []).length;
    }
    const res = await sqlRun('UPDATE marksheets SET status = ?, published_at = ?, updated_at = ? WHERE batch_id = ?', [
      status,
      pubAt,
      ts,
      batchId,
    ]);
    await this.updateResultBatchStatus(batchId, status);
    return res.changes;
  },

  async setScopePublishStatus({ academicSession, examType, className = 'ALL', status }) {
    const ts = nowIso();
    const pubAt = status === 'published' ? ts : null;
    if (clientType === 'supabase') {
      let q = supabase
        .from('marksheets')
        .update({ status, published_at: pubAt, updated_at: ts })
        .eq('academic_session', academicSession)
        .eq('exam_type', examType);
      if (className && className !== 'ALL') q = q.eq('class_name', className);
      const { data, error } = await q.select('id');
      if (error) throw error;
      return (data || []).length;
    }
    const where = ['academic_session = ?', 'exam_type = ?'];
    const params = [status, pubAt, ts, academicSession, examType];
    if (className && className !== 'ALL') {
      where.push('class_name = ?');
      params.push(className);
    }
    const res = await sqlRun(`UPDATE marksheets SET status = ?, published_at = ?, updated_at = ? WHERE ${where.join(' AND ')}`, params);
    return res.changes;
  },

  async updateMarksheet(id, updates) {
    const ts = nowIso();
    updates.updated_at = ts;
    if (updates.status === 'published' && !updates.published_at) updates.published_at = ts;
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('marksheets').update(updates).eq('id', id).select('*').single();
      if (error) throw error;
      return data;
    }
    const keys = Object.keys(updates);
    const sets = keys.map((k) => `${k} = ?`).join(', ');
    await sqlRun(`UPDATE marksheets SET ${sets} WHERE id = ?`, [...keys.map((k) => updates[k]), id]);
    return this.findMarksheetById(id);
  },

  async deleteMarksheet(id) {
    if (clientType === 'supabase') {
      const { error } = await supabase.from('marksheets').delete().eq('id', id);
      if (error) throw error;
      return true;
    }
    const res = await sqlRun('DELETE FROM marksheets WHERE id = ?', [id]);
    return res.changes > 0;
  },

  async incrementMarksheetDownload(id) {
    const existing = await this.findMarksheetById(id);
    if (!existing) return;
    const ts = nowIso();
    if (clientType === 'supabase') {
      await supabase
        .from('marksheets')
        .update({ download_count: (existing.download_count || 0) + 1, last_downloaded_at: ts })
        .eq('id', id);
      return;
    }
    await sqlRun('UPDATE marksheets SET download_count = download_count + 1, last_downloaded_at = ? WHERE id = ?', [ts, id]);
  },

  // --- RESULT ACCESS LOGS ---
  async createResultAccessLog({ marksheet_id = null, roll_number, class_name, academic_session, exam_type, action, ip_address = '', user_agent = '' }) {
    const ts = nowIso();
    if (clientType === 'supabase') {
      await supabase.from('result_access_logs').insert({
        marksheet_id,
        roll_number,
        class_name,
        academic_session,
        exam_type,
        action,
        ip_address,
        user_agent,
      });
      return;
    }
    await sqlRun(
      `INSERT INTO result_access_logs (marksheet_id, roll_number, class_name, academic_session, exam_type, action, ip_address, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [marksheet_id, roll_number, class_name, academic_session, exam_type, action, ip_address, user_agent, ts]
    );
  },

  async listResultAccessLogs(limit = 150) {
    if (clientType === 'supabase') {
      const { data, error } = await supabase.from('result_access_logs').select('*').order('id', { ascending: false }).limit(limit);
      if (error) throw error;
      return data || [];
    }
    return sqlAll('SELECT * FROM result_access_logs ORDER BY id DESC LIMIT ?', [limit]);
  },

  async exportDatabaseBackup() {
    const tables = ['students', 'parents', 'exams', 'result_batches', 'marksheets', 'notices', 'notice_templates', 'admission_enquiries', 'result_access_logs', 'audit_logs'];
    const dump = { exportedAt: new Date().toISOString(), dbClient: clientType, tables: {} };
    for (const t of tables) {
      if (clientType === 'supabase') {
        const { data } = await supabase.from(t).select('*');
        dump.tables[t] = data || [];
      } else {
        dump.tables[t] = await sqlAll(`SELECT * FROM ${t}`);
      }
    }
    return dump;
  },
};

module.exports = {
  initDatabase,
  db,
  nowIso,
};
