const express = require('express');
const multer = require('multer');
const XLSX = require('xlsx');
const { db } = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');
const { normalizeWhatsAppNumber } = require('../services/noticeDispatcher');
const { logAudit } = require('../services/auditLogger');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

router.use(requireAuth);

router.get('/', async (req, res) => {
  try {
    const { search = '', className = 'ALL', consent = '', limit = 500, offset = 0 } = req.query;
    const [result, classes] = await Promise.all([
      db.listParents({ search, className, consent, limit: Number(limit), offset: Number(offset) }),
      db.getClassBreakdown(),
    ]);
    res.json({
      parents: result.rows,
      total: result.total,
      classes,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/sample-csv', (req, res) => {
  const sample = [
    'parent_name,student_name,class_name,section,whatsapp_number,opted_in,consent_source',
    'Rajesh Sharma,Aarav Sharma,Class 5,A,919829012345,1,admission_form',
    'Sunita Devi,Kavya Verma,Nursery,A,919829054321,1,admission_form',
  ].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="vca-parents-import-template.csv"');
  res.send(sample);
});

router.get('/export', async (req, res) => {
  try {
    const { className = 'ALL', consent = '' } = req.query;
    const result = await db.listParents({ className, consent, limit: 10000, offset: 0 });
    const escapeCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['ID', 'Parent Name', 'Student Name', 'Class', 'Section', 'WhatsApp Number', 'Consent Opted In', 'Consent Source', 'Consent Timestamp'];
    const lines = [header.join(',')];
    for (const p of result.rows) {
      lines.push(
        [
          p.id,
          escapeCsv(p.parent_name),
          escapeCsv(p.student_name),
          escapeCsv(p.class_name),
          escapeCsv(p.section),
          escapeCsv(p.whatsapp_number),
          p.opted_in ? 'Yes' : 'No',
          escapeCsv(p.consent_source),
          escapeCsv(p.consent_timestamp || ''),
        ].join(',')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="vca-parents-export.csv"');
    res.send(lines.join('\n'));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', requireRole(['super_admin', 'admin', 'staff']), async (req, res) => {
  try {
    const { parentName, studentName, className, section, whatsappNumber, optedIn = true, consentSource, notes } = req.body || {};
    if (!parentName || !studentName || !className || !whatsappNumber) {
      return res.status(400).json({ error: 'Parent Name, Student Name, Class, and WhatsApp Number are required.' });
    }
    const normalized = normalizeWhatsAppNumber(whatsappNumber);
    if (!normalized) {
      return res.status(400).json({ error: 'Invalid WhatsApp number. Enter a valid 10-digit Indian mobile or E.164 number.' });
    }
    const duplicate = await db.findParentByNumber(normalized);
    if (duplicate) {
      return res.status(409).json({
        error: `Duplicate WhatsApp number (${normalized}) already assigned to ${duplicate.parent_name} (Student: ${duplicate.student_name}, ${duplicate.class_name}).`,
      });
    }
    const parent = await db.createParent({
      parent_name: String(parentName).trim(),
      student_name: String(studentName).trim(),
      class_name: String(className).trim(),
      section: String(section || '').trim(),
      whatsapp_number: normalized,
      opted_in: Boolean(optedIn),
      consent_source: String(consentSource || 'admin_portal').trim(),
      notes: String(notes || '').trim(),
    });
    await logAudit(req, {
      action: 'PARENT_CREATED',
      entityType: 'parent',
      entityId: parent.id,
      details: `Added ${parent.parent_name} (${parent.student_name} - ${parent.class_name})`,
    });
    res.status(201).json({ parent });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/:id', requireRole(['super_admin', 'admin', 'staff']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { parentName, studentName, className, section, whatsappNumber, optedIn, consentSource, notes } = req.body || {};
    let normalized;
    if (whatsappNumber !== undefined) {
      normalized = normalizeWhatsAppNumber(whatsappNumber);
      if (!normalized) {
        return res.status(400).json({ error: 'Invalid WhatsApp number.' });
      }
      const existingNum = await db.findParentByNumber(normalized);
      if (existingNum && Number(existingNum.id) !== id) {
        return res.status(409).json({
          error: `Duplicate WhatsApp number (${normalized}) belongs to ${existingNum.parent_name}.`,
        });
      }
    }

    const updated = await db.updateParent(id, {
      parent_name: parentName !== undefined ? String(parentName).trim() : undefined,
      student_name: studentName !== undefined ? String(studentName).trim() : undefined,
      class_name: className !== undefined ? String(className).trim() : undefined,
      section: section !== undefined ? String(section).trim() : undefined,
      whatsapp_number: normalized,
      opted_in: optedIn !== undefined ? Boolean(optedIn) : undefined,
      consent_source: consentSource !== undefined ? String(consentSource).trim() : undefined,
      notes: notes !== undefined ? String(notes).trim() : undefined,
    });
    if (!updated) return res.status(404).json({ error: 'Parent contact not found.' });

    await logAudit(req, {
      action: 'PARENT_UPDATED',
      entityType: 'parent',
      entityId: id,
      details: `Updated contact ${updated.parent_name} (${updated.whatsapp_number})`,
    });
    res.json({ parent: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id/consent', requireRole(['super_admin', 'admin', 'staff']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { optedIn, consentSource } = req.body || {};
    const updated = await db.updateParent(id, {
      opted_in: Boolean(optedIn),
      consent_source: consentSource || (optedIn ? 'admin_verified_opt_in' : 'admin_opt_out'),
    });
    if (!updated) return res.status(404).json({ error: 'Parent contact not found.' });
    await logAudit(req, {
      action: optedIn ? 'PARENT_OPTED_IN' : 'PARENT_OPTED_OUT',
      entityType: 'parent',
      entityId: id,
      details: `${updated.parent_name} (${updated.whatsapp_number}) consent set to ${optedIn ? 'OPTED_IN' : 'OPTED_OUT'}`,
    });
    res.json({ parent: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.findParentById(id);
    if (!existing) return res.status(404).json({ error: 'Parent contact not found.' });
    await db.deleteParent(id);
    await logAudit(req, {
      action: 'PARENT_DELETED',
      entityType: 'parent',
      entityId: id,
      details: `Deleted ${existing.parent_name} (${existing.whatsapp_number})`,
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function pickField(row, keys) {
  const lowered = {};
  for (const k of Object.keys(row)) {
    lowered[String(k).trim().toLowerCase().replace(/[^a-z0-9]/g, '')] = row[k];
  }
  for (const key of keys) {
    if (lowered[key] !== undefined && String(lowered[key]).trim() !== '') {
      return String(lowered[key]).trim();
    }
  }
  return '';
}

router.post('/import', requireRole(['super_admin', 'admin']), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please upload an Excel (.xlsx/.xls) or CSV (.csv) file.' });
    }
    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      return res.status(400).json({ error: 'Uploaded spreadsheet is empty.' });
    }
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheetName], { defval: '' });
    if (!rows.length) {
      return res.status(400).json({ error: 'No contact rows found in the uploaded file.' });
    }

    let imported = 0;
    let duplicatesSkipped = 0;
    const errors = [];
    const seenInFile = new Set();

    for (let idx = 0; idx < rows.length; idx++) {
      const rowNum = idx + 2;
      const row = rows[idx];
      const parentName = pickField(row, ['parentname', 'fathername', 'mothername', 'guardianname', 'parent']);
      const studentName = pickField(row, ['studentname', 'childname', 'student', 'name']);
      const className = pickField(row, ['classname', 'class', 'grade', 'standard']);
      const section = pickField(row, ['section', 'sec']);
      const rawPhone = pickField(row, ['whatsappnumber', 'whatsapp', 'mobilenumber', 'mobile', 'phone', 'contact']);
      const consentVal = pickField(row, ['optedin', 'consent', 'optin']);
      const consentSource = pickField(row, ['consentsource', 'source']) || 'excel_csv_import';

      if (!parentName || !studentName || !className || !rawPhone) {
        errors.push({ row: rowNum, reason: 'Missing required fields (parent_name, student_name, class_name, or whatsapp_number)' });
        continue;
      }

      const normalized = normalizeWhatsAppNumber(rawPhone);
      if (!normalized) {
        errors.push({ row: rowNum, reason: `Invalid WhatsApp number: ${rawPhone}` });
        continue;
      }

      if (seenInFile.has(normalized)) {
        duplicatesSkipped++;
        continue;
      }
      seenInFile.add(normalized);

      const existing = await db.findParentByNumber(normalized);
      if (existing) {
        duplicatesSkipped++;
        continue;
      }

      const optedIn = consentVal === '' ? true : !['0', 'no', 'false', 'n'].includes(consentVal.toLowerCase());
      await db.createParent({
        parent_name: parentName,
        student_name: studentName,
        class_name: className,
        section,
        whatsapp_number: normalized,
        opted_in: optedIn,
        consent_source: consentSource,
      });
      imported++;
    }

    await logAudit(req, {
      action: 'PARENTS_BULK_IMPORTED',
      entityType: 'parent',
      details: `Imported ${imported} contacts, skipped ${duplicatesSkipped} duplicates, ${errors.length} invalid rows from ${req.file.originalname}`,
    });

    res.json({
      imported,
      duplicatesSkipped,
      invalidCount: errors.length,
      errors: errors.slice(0, 50),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
