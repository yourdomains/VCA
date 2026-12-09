const express = require('express');
const multer = require('multer');
const XLSX = require('xlsx');
const { db } = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');
const { logAudit } = require('../services/auditLogger');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

router.use(requireAuth);

router.get('/', async (req, res) => {
  try {
    const { search = '', className = 'ALL', session = 'ALL', limit = 1000, offset = 0 } = req.query;
    const data = await db.listStudents({ search, className, session, limit: Number(limit), offset: Number(offset) });
    res.json({ students: data.rows, total: data.total });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/sample-csv', (_req, res) => {
  const sample = [
    'roll_number,student_name,father_name,mother_name,class_name,section,academic_session',
    '101,Aarav Sharma,Rajesh Sharma,Sunita Sharma,Class 5,A,2025-26',
    '102,Kavya Verma,Mahesh Verma,Pooja Verma,Class 5,A,2025-26',
  ].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="vca-students-import-template.csv"');
  res.send(sample);
});

router.post('/', requireRole(['super_admin', 'admin', 'staff']), async (req, res) => {
  try {
    const { rollNumber, studentName, fatherName, motherName, className, section, academicSession = '2025-26' } = req.body || {};
    if (!rollNumber || !studentName || !className || !academicSession) {
      return res.status(400).json({ error: 'Roll Number, Student Name, Class, and Academic Session are required.' });
    }
    const existing = await db.findStudentByKey(rollNumber, className, academicSession);
    if (existing) {
      return res.status(409).json({
        error: `Roll Number ${rollNumber} in ${className} (${academicSession}) is already assigned to ${existing.student_name}.`,
      });
    }
    const created = await db.createStudent({
      roll_number: rollNumber,
      student_name: studentName,
      father_name: fatherName,
      mother_name: motherName,
      class_name: className,
      section,
      academic_session: academicSession,
    });
    await logAudit(req, {
      action: 'STUDENT_CREATED',
      entityType: 'student',
      entityId: created.id,
      details: `Added student ${created.student_name} (Roll ${created.roll_number}, ${created.class_name}, ${created.academic_session})`,
    });
    res.status(201).json({ student: created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/:id', requireRole(['super_admin', 'admin', 'staff']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { rollNumber, studentName, fatherName, motherName, className, section, academicSession } = req.body || {};
    const current = await db.findStudentById(id);
    if (!current) return res.status(404).json({ error: 'Student not found.' });

    const nextRoll = rollNumber ?? current.roll_number;
    const nextClass = className ?? current.class_name;
    const nextSes = academicSession ?? current.academic_session;
    const dup = await db.findStudentByKey(nextRoll, nextClass, nextSes);
    if (dup && Number(dup.id) !== id) {
      return res.status(409).json({ error: `Duplicate Roll Number ${nextRoll} in ${nextClass} (${nextSes}).` });
    }

    const updated = await db.updateStudent(id, {
      roll_number: nextRoll,
      student_name: studentName ?? current.student_name,
      father_name: fatherName ?? current.father_name,
      mother_name: motherName ?? current.mother_name,
      class_name: nextClass,
      section: section ?? current.section,
      academic_session: nextSes,
    });
    await logAudit(req, {
      action: 'STUDENT_UPDATED',
      entityType: 'student',
      entityId: id,
      details: `Updated student ${updated.student_name} (Roll ${updated.roll_number})`,
    });
    res.json({ student: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.findStudentById(id);
    if (!existing) return res.status(404).json({ error: 'Student not found.' });
    await db.deleteStudent(id);
    await logAudit(req, {
      action: 'STUDENT_DELETED',
      entityType: 'student',
      entityId: id,
      details: `Deleted student ${existing.student_name} (Roll ${existing.roll_number}, ${existing.class_name})`,
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function pick(row, keys) {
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
    if (!req.file) return res.status(400).json({ error: 'Please upload an Excel or CSV file.' });
    const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
    if (!rows.length) return res.status(400).json({ error: 'Uploaded file contains no rows.' });

    const defaultSession = String(req.body?.academicSession || '2025-26').trim();
    let imported = 0;
    let duplicatesSkipped = 0;
    const errors = [];
    const seen = new Set();

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const roll = pick(row, ['rollnumber', 'rollno', 'roll']);
      const name = pick(row, ['studentname', 'name', 'student']);
      const father = pick(row, ['fathername', 'father', 'guardianname']);
      const mother = pick(row, ['mothername', 'mother']);
      const cls = pick(row, ['classname', 'class', 'grade', 'standard']);
      const sec = pick(row, ['section', 'sec']);
      const ses = pick(row, ['academicsession', 'session', 'year']) || defaultSession;

      if (!roll || !name || !cls) {
        errors.push({ row: i + 2, reason: 'Missing roll_number, student_name, or class_name' });
        continue;
      }
      const key = `${roll.toLowerCase()}::${cls.toLowerCase()}::${ses}`;
      if (seen.has(key)) {
        duplicatesSkipped++;
        continue;
      }
      seen.add(key);

      const existing = await db.findStudentByKey(roll, cls, ses);
      if (existing) {
        duplicatesSkipped++;
        continue;
      }

      await db.createStudent({
        roll_number: roll,
        student_name: name,
        father_name: father,
        mother_name: mother,
        class_name: cls,
        section: sec,
        academic_session: ses,
      });
      imported++;
    }

    await logAudit(req, {
      action: 'STUDENTS_BULK_IMPORTED',
      entityType: 'student',
      details: `Imported ${imported} students, skipped ${duplicatesSkipped} duplicates, ${errors.length} invalid rows`,
    });

    res.json({ imported, duplicatesSkipped, invalidCount: errors.length, errors: errors.slice(0, 50) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
