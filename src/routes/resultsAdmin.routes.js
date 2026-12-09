const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const XLSX = require('xlsx');
const { db } = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');
const {
  computeGrade,
  getMarksheetStoragePath,
  generateMarksheetPdf,
} = require('../services/marksheetPdf');
const { logAudit } = require('../services/auditLogger');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 505 },
});

router.use(requireAuth);

const RESERVED_KEYS = new Set([
  'rollnumber', 'rollno', 'roll',
  'studentname', 'student', 'name',
  'fathername', 'father', 'guardianname',
  'mothername', 'mother',
  'classname', 'class', 'grade', 'standard',
  'section', 'sec',
  'academicsession', 'session', 'year',
  'remarks', 'remark',
  'resultstatus', 'result', 'status',
  'maxmarkspersubject', 'maxmarks',
]);

function normalizeKey(k) {
  return String(k || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function getCol(row, aliases) {
  for (const key of Object.keys(row)) {
    if (aliases.includes(normalizeKey(key))) {
      return String(row[key] ?? '').trim();
    }
  }
  return '';
}

function parseSubjectScore(rawVal, defaultMax = 100) {
  const txt = String(rawVal ?? '').trim();
  if (txt === '') return null;
  if (txt.includes('/')) {
    const [obtStr, maxStr] = txt.split('/');
    const obt = Number(obtStr.trim());
    const max = Number(maxStr.trim());
    if (!Number.isFinite(obt) || !Number.isFinite(max) || max <= 0 || obt < 0 || obt > max) {
      return { invalid: true, reason: `Invalid score "${txt}"` };
    }
    return { obtainedMarks: obt, maxMarks: max };
  }
  const obt = Number(txt);
  if (!Number.isFinite(obt) || obt < 0 || obt > defaultMax) {
    return { invalid: true, reason: `Marks "${txt}" out of range (0-${defaultMax})` };
  }
  return { obtainedMarks: obt, maxMarks: defaultMax };
}

function parseSubjectHeader(headerName, defaultMax = 100) {
  const clean = String(headerName || '').trim();
  const match = clean.match(/^(.+?)\s*[\(\[]\s*(\d+)\s*[\)\]]$/);
  if (match) {
    return { subject: match[1].trim(), maxMarks: Number(match[2]) };
  }
  return { subject: clean, maxMarks: defaultMax };
}

// Downloadable Sample Excel/CSV for Method A
router.get('/sample-excel-csv', (_req, res) => {
  const csv = [
    'roll_number,student_name,father_name,class_name,section,Hindi (100),English (100),Mathematics (100),Science (100),Social Science (100),remarks',
    '101,Aarav Sharma,Rajesh Sharma,Class 5,A,88,91,95,89,86,Excellent academic performance',
    '102,Kavya Verma,Mahesh Verma,Class 5,A,78,82,80,76,84,Very good effort',
  ].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="vca-bulk-results-template.csv"');
  res.send(csv);
});

// Downloadable Sample Mapping CSV for Method B (Multi-PDF)
router.get('/sample-pdf-mapping-csv', (_req, res) => {
  const csv = [
    'filename,roll_number,class_name',
    '101_Class5.pdf,101,Class 5',
    '102_Class5.pdf,102,Class 5',
  ].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="vca-pdf-mapping-template.csv"');
  res.send(csv);
});

// METHOD A: Bulk Upload via Excel / CSV -> Generate A4 Official VCA PDF Marksheets
router.post('/upload-excel', requireRole(['super_admin', 'admin']), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please upload an Excel (.xlsx/.xls) or CSV (.csv) file.' });
    }
    const academicSession = String(req.body?.academicSession || '2025-26').trim();
    const examType = String(req.body?.examType || 'Annual').trim();
    const classScope = String(req.body?.classScope || 'ALL').trim();
    const autoRegisterStudents = String(req.body?.autoRegisterStudents || 'false') === 'true';
    const publishMode = req.body?.publishMode === 'published' ? 'published' : 'draft';

    const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
    if (!rows.length) {
      return res.status(400).json({ error: 'Uploaded file has no student rows.' });
    }

    const exam = await db.findOrCreateExam({
      title: `${examType} Examination ${academicSession}`,
      exam_type: examType,
      academic_session: academicSession,
      class_scope: classScope,
      created_by: req.user.id,
    });

    const batch = await db.createResultBatch({
      exam_id: exam.id,
      upload_method: 'excel_csv',
      academic_session: academicSession,
      exam_type: examType,
      class_scope: classScope,
      total_in_file: rows.length,
      status: publishMode,
      created_by: req.user.id,
    });

    let matchedStudents = 0;
    let uploadedMarksheets = 0;
    let duplicateRecords = 0;
    let missingStudents = 0;
    let invalidRecords = 0;
    let failedUploads = 0;
    const issues = [];
    const previewRows = [];
    const seenKeys = new Set();

    for (let idx = 0; idx < rows.length; idx++) {
      const rowNum = idx + 2;
      const row = rows[idx];

      const rollNumber = getCol(row, ['rollnumber', 'rollno', 'roll']);
      const studentNameFromFile = getCol(row, ['studentname', 'student', 'name']);
      const fatherFromFile = getCol(row, ['fathername', 'father', 'guardianname']);
      const motherFromFile = getCol(row, ['mothername', 'mother']);
      const rowClass = getCol(row, ['classname', 'class', 'grade', 'standard']) || (classScope !== 'ALL' ? classScope : '');
      const rowSection = getCol(row, ['section', 'sec']);
      const remarks = getCol(row, ['remarks', 'remark']);
      const defaultMax = Number(getCol(row, ['maxmarkspersubject', 'maxmarks'])) || 100;

      if (!rollNumber || !rowClass) {
        invalidRecords++;
        issues.push({ row: rowNum, type: 'invalid', reason: 'Missing Roll Number or Class' });
        continue;
      }

      if (classScope !== 'ALL' && rowClass.toLowerCase() !== classScope.toLowerCase()) {
        invalidRecords++;
        issues.push({ row: rowNum, type: 'invalid', reason: `Row class "${rowClass}" does not match selected class "${classScope}"` });
        continue;
      }

      const uniqueKey = `${rollNumber.toLowerCase()}::${rowClass.toLowerCase()}`;
      if (seenKeys.has(uniqueKey)) {
        duplicateRecords++;
        issues.push({ row: rowNum, type: 'duplicate', reason: `Duplicate Roll ${rollNumber} in ${rowClass}` });
        continue;
      }
      seenKeys.add(uniqueKey);

      // Parse subject columns
      const subjects = [];
      let rowHasScoreError = null;
      for (const colKey of Object.keys(row)) {
        if (RESERVED_KEYS.has(normalizeKey(colKey))) continue;
        const { subject, maxMarks } = parseSubjectHeader(colKey, defaultMax);
        const parsed = parseSubjectScore(row[colKey], maxMarks);
        if (!parsed) continue;
        if (parsed.invalid) {
          rowHasScoreError = `${subject}: ${parsed.reason}`;
          break;
        }
        subjects.push({ subject, maxMarks: parsed.maxMarks, obtainedMarks: parsed.obtainedMarks });
      }

      if (rowHasScoreError || subjects.length === 0) {
        invalidRecords++;
        issues.push({
          row: rowNum,
          type: 'invalid',
          reason: rowHasScoreError || 'No valid subject marks found in row',
        });
        continue;
      }

      // Match student in DB
      let student = await db.findStudentByKey(rollNumber, rowClass, academicSession);
      if (!student) {
        if (autoRegisterStudents && studentNameFromFile) {
          student = await db.createStudent({
            roll_number: rollNumber,
            student_name: studentNameFromFile,
            father_name: fatherFromFile,
            mother_name: motherFromFile,
            class_name: rowClass,
            section: rowSection,
            academic_session: academicSession,
          });
        } else {
          missingStudents++;
          issues.push({
            row: rowNum,
            type: 'missing_student',
            reason: `No student registered with Roll ${rollNumber} in ${rowClass} (${academicSession})`,
          });
          continue;
        }
      }

      matchedStudents++;

      const totalMarks = subjects.reduce((acc, s) => acc + s.obtainedMarks, 0);
      const maxMarks = subjects.reduce((acc, s) => acc + s.maxMarks, 0);
      const percentage = maxMarks > 0 ? Number(((totalMarks / maxMarks) * 100).toFixed(2)) : 0;
      const grade = computeGrade(percentage);
      const explicitStatus = getCol(row, ['resultstatus', 'result', 'status']);
      const resultStatus = explicitStatus || (percentage >= 33 ? 'PASS' : 'NEEDS IMPROVEMENT');

      try {
        const pdfPayload = {
          roll_number: student.roll_number,
          student_name: student.student_name || studentNameFromFile,
          father_name: student.father_name || fatherFromFile,
          mother_name: student.mother_name || motherFromFile,
          class_name: student.class_name,
          section: student.section || rowSection,
          academic_session: academicSession,
          exam_type: examType,
          subjects,
          total_marks: totalMarks,
          max_marks: maxMarks,
          percentage,
          grade,
          result_status: resultStatus,
          remarks,
        };

        const { relativePath } = await generateMarksheetPdf(pdfPayload);
        const saved = await db.upsertMarksheet({
          ...pdfPayload,
          batch_id: batch.id,
          exam_id: exam.id,
          student_id: student.id,
          source_type: 'excel_generated',
          subjects_json: subjects,
          pdf_path: relativePath,
          original_filename: req.file.originalname,
          status: publishMode,
          uploaded_by: req.user.id,
        });
        uploadedMarksheets++;
        previewRows.push(saved);
      } catch (pdfErr) {
        failedUploads++;
        issues.push({ row: rowNum, type: 'failed', reason: pdfErr.message });
      }
    }

    if (publishMode === 'published' && uploadedMarksheets > 0) {
      await db.updateExamStatus(exam.id, 'published');
    }

    const summary = {
      batchId: batch.id,
      examId: exam.id,
      totalStudentsInFile: rows.length,
      matchedStudents,
      uploadedMarksheets,
      duplicateRecords,
      missingStudents,
      invalidRecords,
      failedUploads,
      status: publishMode,
      issues: issues.slice(0, 100),
      previewRows: previewRows.slice(0, 100),
    };

    // Persist batch stats cleanly
    await db.updateResultBatchSummary(batch.id, {
      matchedStudents,
      uploadedMarksheets,
      duplicateRecords,
      missingStudents,
      invalidRecords,
      failedUploads,
      status: publishMode,
      issues,
    });
    await logAudit(req, {
      action: 'BULK_RESULT_EXCEL_UPLOADED',
      entityType: 'result_batch',
      entityId: batch.id,
      details: `Excel batch #${batch.id} (${examType} ${academicSession}): ${uploadedMarksheets}/${rows.length} marksheets generated (${publishMode})`,
    });

    res.status(201).json(summary);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// METHOD B: Bulk Upload Pre-Generated Student PDFs with Strict Roll+Class Validation (No Filename Guessing)
router.post(
  '/upload-pdfs',
  requireRole(['super_admin', 'admin']),
  upload.fields([
    { name: 'pdfs', maxCount: 500 },
    { name: 'mappingFile', maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const pdfFiles = req.files?.pdfs || [];
      const mappingFiles = req.files?.mappingFile || [];
      if (!pdfFiles.length) {
        return res.status(400).json({ error: 'Please select one or more PDF marksheet files to upload.' });
      }

      const academicSession = String(req.body?.academicSession || '2025-26').trim();
      const examType = String(req.body?.examType || 'Annual').trim();
      const classScope = String(req.body?.classScope || 'ALL').trim();
      const mappingMode = String(req.body?.mappingMode || 'ROLL_CLASS_FILENAME');
      const publishMode = req.body?.publishMode === 'published' ? 'published' : 'draft';

      if (mappingMode === 'ROLL_ONLY_FOR_CLASS' && classScope === 'ALL') {
        return res.status(400).json({
          error: 'Filename-as-Roll-Number mode requires selecting a specific Class (cannot be All Classes).',
        });
      }

      const csvMapping = new Map();
      if (mappingMode === 'CSV_MAPPING') {
        if (!mappingFiles.length) {
          return res.status(400).json({
            error: 'CSV/Excel Mapping mode requires uploading a mapping sheet with columns: filename, roll_number, class_name.',
          });
        }
        const wb = XLSX.read(mappingFiles[0].buffer, { type: 'buffer' });
        const mapRows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
        for (const r of mapRows) {
          const fname = getCol(r, ['filename', 'file', 'pdfname']).toLowerCase();
          const roll = getCol(r, ['rollnumber', 'rollno', 'roll']);
          const cls = getCol(r, ['classname', 'class', 'grade']);
          if (fname && roll && cls) {
            csvMapping.set(fname, { rollNumber: roll, className: cls });
          }
        }
      }

      const exam = await db.findOrCreateExam({
        title: `${examType} Examination ${academicSession}`,
        exam_type: examType,
        academic_session: academicSession,
        class_scope: classScope,
        created_by: req.user.id,
      });

      const batch = await db.createResultBatch({
        exam_id: exam.id,
        upload_method: 'multi_pdf',
        academic_session: academicSession,
        exam_type: examType,
        class_scope: classScope,
        total_in_file: pdfFiles.length,
        status: publishMode,
        created_by: req.user.id,
      });

      let matchedStudents = 0;
      let uploadedMarksheets = 0;
      let duplicateRecords = 0;
      let missingStudents = 0;
      let invalidRecords = 0;
      let failedUploads = 0;
      const issues = [];
      const previewRows = [];
      const seenKeys = new Set();

      for (const file of pdfFiles) {
        const origName = file.originalname;
        const baseName = path.basename(origName, path.extname(origName)).trim();

        // Validate real PDF magic header
        const isPdf =
          path.extname(origName).toLowerCase() === '.pdf' &&
          file.buffer &&
          file.buffer.slice(0, 5).toString('utf8') === '%PDF-';

        if (!isPdf) {
          invalidRecords++;
          issues.push({ file: origName, type: 'invalid', reason: 'File is not a valid PDF document' });
          continue;
        }

        let rollNumber = '';
        let className = '';

        if (mappingMode === 'CSV_MAPPING') {
          const mapped = csvMapping.get(origName.toLowerCase());
          if (!mapped) {
            invalidRecords++;
            issues.push({ file: origName, type: 'invalid', reason: 'Filename not listed in uploaded mapping sheet' });
            continue;
          }
          rollNumber = mapped.rollNumber;
          className = mapped.className;
        } else if (mappingMode === 'ROLL_ONLY_FOR_CLASS') {
          if (!/^[A-Za-z0-9-]+$/.test(baseName)) {
            invalidRecords++;
            issues.push({ file: origName, type: 'invalid', reason: 'Filename must strictly be <RollNumber>.pdf (letters/digits/hyphen only)' });
            continue;
          }
          rollNumber = baseName;
          className = classScope;
        } else {
          // Strict ROLL_CLASS_FILENAME: <RollNumber>_<ClassName>.pdf (e.g. 101_Class_5.pdf or 101_Class 5.pdf)
          const idx = baseName.indexOf('_');
          if (idx <= 0 || idx === baseName.length - 1) {
            invalidRecords++;
            issues.push({
              file: origName,
              type: 'invalid',
              reason: 'Filename must strictly match <RollNumber>_<ClassName>.pdf (e.g., 101_Class_5.pdf)',
            });
            continue;
          }
          rollNumber = baseName.slice(0, idx).trim();
          className = baseName.slice(idx + 1).replace(/_/g, ' ').trim();
        }

        if (classScope !== 'ALL' && className.toLowerCase() !== classScope.toLowerCase()) {
          invalidRecords++;
          issues.push({ file: origName, type: 'invalid', reason: `Mapped class "${className}" differs from "${classScope}"` });
          continue;
        }

        const uniqueKey = `${rollNumber.toLowerCase()}::${className.toLowerCase()}`;
        if (seenKeys.has(uniqueKey)) {
          duplicateRecords++;
          issues.push({ file: origName, type: 'duplicate', reason: `Duplicate PDF for Roll ${rollNumber} (${className})` });
          continue;
        }
        seenKeys.add(uniqueKey);

        const student = await db.findStudentByKey(rollNumber, className, academicSession);
        if (!student) {
          missingStudents++;
          issues.push({
            file: origName,
            type: 'missing_student',
            reason: `No registered student for Roll ${rollNumber}, Class ${className}, Session ${academicSession}`,
          });
          continue;
        }

        matchedStudents++;

        try {
          const { absolutePath, relativePath } = getMarksheetStoragePath({
            academicSession,
            examType,
            className: student.class_name,
            rollNumber: student.roll_number,
          });
          fs.writeFileSync(absolutePath, file.buffer);

          const saved = await db.upsertMarksheet({
            batch_id: batch.id,
            exam_id: exam.id,
            student_id: student.id,
            roll_number: student.roll_number,
            student_name: student.student_name,
            father_name: student.father_name,
            mother_name: student.mother_name,
            class_name: student.class_name,
            section: student.section,
            academic_session: academicSession,
            exam_type: examType,
            source_type: 'uploaded_pdf',
            subjects_json: [],
            pdf_path: relativePath,
            original_filename: origName,
            status: publishMode,
            uploaded_by: req.user.id,
          });
          uploadedMarksheets++;
          previewRows.push(saved);
        } catch (writeErr) {
          failedUploads++;
          issues.push({ file: origName, type: 'failed', reason: writeErr.message });
        }
      }

      if (publishMode === 'published' && uploadedMarksheets > 0) {
        await db.updateExamStatus(exam.id, 'published');
      }

      await db.updateResultBatchSummary(batch.id, {
        matchedStudents,
        uploadedMarksheets,
        duplicateRecords,
        missingStudents,
        invalidRecords,
        failedUploads,
        status: publishMode,
        issues,
      });

      await logAudit(req, {
        action: 'BULK_RESULT_PDFS_UPLOADED',
        entityType: 'result_batch',
        entityId: batch.id,
        details: `PDF batch #${batch.id} (${examType} ${academicSession}): ${uploadedMarksheets}/${pdfFiles.length} PDFs matched & saved (${publishMode})`,
      });

      res.status(201).json({
        batchId: batch.id,
        examId: exam.id,
        totalStudentsInFile: pdfFiles.length,
        matchedStudents,
        uploadedMarksheets,
        duplicateRecords,
        missingStudents,
        invalidRecords,
        failedUploads,
        status: publishMode,
        issues: issues.slice(0, 100),
        previewRows: previewRows.slice(0, 100),
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Publish / Unpublish a Batch
router.post('/batches/:batchId/:action', requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const batchId = Number(req.params.batchId);
    const action = req.params.action;
    if (!['publish', 'unpublish'].includes(action)) {
      return res.status(400).json({ error: 'Invalid action.' });
    }
    const nextStatus = action === 'publish' ? 'published' : 'unpublished';
    const count = await db.setBatchPublishStatus(batchId, nextStatus);
    await logAudit(req, {
      action: action === 'publish' ? 'RESULTS_BATCH_PUBLISHED' : 'RESULTS_BATCH_UNPUBLISHED',
      entityType: 'result_batch',
      entityId: batchId,
      details: `${nextStatus} ${count} marksheet(s) in batch #${batchId}`,
    });
    res.json({ ok: true, status: nextStatus, updatedCount: count });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Publish / Unpublish by Scope (Session + Exam + optional Class)
router.post('/publish-scope', requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const { academicSession, examType, className = 'ALL', status = 'published' } = req.body || {};
    if (!academicSession || !examType || !['published', 'unpublished', 'draft'].includes(status)) {
      return res.status(400).json({ error: 'Academic Session, Exam Type, and valid status are required.' });
    }
    const count = await db.setScopePublishStatus({ academicSession, examType, className, status });
    const exams = await db.listExams();
    for (const ex of exams.filter((e) => e.academic_session === academicSession && e.exam_type === examType)) {
      await db.updateExamStatus(ex.id, status);
    }
    await logAudit(req, {
      action: status === 'published' ? 'RESULTS_SCOPE_PUBLISHED' : 'RESULTS_SCOPE_UNPUBLISHED',
      entityType: 'exam',
      details: `Set ${count} marksheet(s) in ${examType} (${academicSession}, ${className}) to ${status}`,
    });
    res.json({ ok: true, updatedCount: count, status });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// List Marksheets, Batches, Exams, Access Logs
router.get('/marksheets', async (req, res) => {
  try {
    const { className = 'ALL', session = 'ALL', examType = 'ALL', status = 'ALL', search = '', batchId = '' } = req.query;
    const marksheets = await db.listMarksheets({ className, session, examType, status, search, batchId });
    res.json({ marksheets });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/marksheets/:id/pdf', async (req, res) => {
  try {
    const ms = await db.findMarksheetById(Number(req.params.id));
    if (!ms) return res.status(404).json({ error: 'Marksheet not found.' });
    const absPath = path.resolve(process.cwd(), ms.pdf_path);
    if (!fs.existsSync(absPath)) return res.status(404).json({ error: 'PDF file missing in storage.' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="Marksheet_${ms.roll_number}_${ms.class_name}.pdf"`);
    fs.createReadStream(absPath).pipe(res);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Edit Marksheet Details / Regenerate PDF
router.put('/marksheets/:id', requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.findMarksheetById(id);
    if (!existing) return res.status(404).json({ error: 'Marksheet not found.' });

    const { studentName, fatherName, motherName, remarks, resultStatus, status, subjects } = req.body || {};
    let updatedFields = {
      student_name: studentName ?? existing.student_name,
      father_name: fatherName ?? existing.father_name,
      mother_name: motherName ?? existing.mother_name,
      remarks: remarks ?? existing.remarks,
      result_status: resultStatus ?? existing.result_status,
      status: status ?? existing.status,
    };

    if (Array.isArray(subjects) && subjects.length > 0) {
      const totalMarks = subjects.reduce((a, s) => a + Number(s.obtainedMarks || 0), 0);
      const maxMarks = subjects.reduce((a, s) => a + Number(s.maxMarks || 100), 0);
      const pct = maxMarks > 0 ? Number(((totalMarks / maxMarks) * 100).toFixed(2)) : 0;
      const grade = computeGrade(pct);
      updatedFields = {
        ...updatedFields,
        subjects_json: JSON.stringify(subjects),
        total_marks: totalMarks,
        max_marks: maxMarks,
        percentage: pct,
        grade,
        result_status: resultStatus || (pct >= 33 ? 'PASS' : 'NEEDS IMPROVEMENT'),
      };
      const { relativePath } = await generateMarksheetPdf({
        ...existing,
        ...updatedFields,
        subjects,
      });
      updatedFields.pdf_path = relativePath;
    }

    const updated = await db.updateMarksheet(id, updatedFields);
    await logAudit(req, {
      action: 'MARKSHEET_UPDATED',
      entityType: 'marksheet',
      entityId: id,
      details: `Edited marksheet #${id} (Roll ${updated.roll_number}, ${updated.class_name})`,
    });
    res.json({ marksheet: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Replace Marksheet PDF directly
router.post('/marksheets/:id/replace-pdf', requireRole(['super_admin', 'admin']), upload.single('pdf'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.findMarksheetById(id);
    if (!existing) return res.status(404).json({ error: 'Marksheet not found.' });
    if (!req.file || req.file.buffer.slice(0, 5).toString('utf8') !== '%PDF-') {
      return res.status(400).json({ error: 'Please upload a valid PDF file.' });
    }
    const { absolutePath, relativePath } = getMarksheetStoragePath({
      academicSession: existing.academic_session,
      examType: existing.exam_type,
      className: existing.class_name,
      rollNumber: existing.roll_number,
    });
    fs.writeFileSync(absolutePath, req.file.buffer);
    const updated = await db.updateMarksheet(id, {
      pdf_path: relativePath,
      source_type: 'uploaded_pdf',
      original_filename: req.file.originalname,
    });
    await logAudit(req, {
      action: 'MARKSHEET_PDF_REPLACED',
      entityType: 'marksheet',
      entityId: id,
      details: `Replaced PDF for Roll ${existing.roll_number} (${existing.class_name}) with ${req.file.originalname}`,
    });
    res.json({ marksheet: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/marksheets/:id', requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.findMarksheetById(id);
    if (!existing) return res.status(404).json({ error: 'Marksheet not found.' });
    const absPath = path.resolve(process.cwd(), existing.pdf_path);
    if (fs.existsSync(absPath)) fs.unlinkSync(absPath);
    await db.deleteMarksheet(id);
    await logAudit(req, {
      action: 'MARKSHEET_DELETED',
      entityType: 'marksheet',
      entityId: id,
      details: `Deleted marksheet for Roll ${existing.roll_number} (${existing.class_name}, ${existing.exam_type})`,
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/batches', async (_req, res) => {
  try {
    res.json({ batches: await db.listResultBatches(50) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/exams', async (_req, res) => {
  try {
    res.json({ exams: await db.listExams() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/access-logs', async (_req, res) => {
  try {
    res.json({ logs: await db.listResultAccessLogs(200) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Regular Database Backup Download
router.get('/backup', requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const dump = await db.exportDatabaseBackup();
    await logAudit(req, {
      action: 'DATABASE_BACKUP_DOWNLOADED',
      entityType: 'database',
      details: `Downloaded JSON database backup (${dump.dbClient})`,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="vca-database-backup-${stamp}.json"`);
    res.send(JSON.stringify(dump, null, 2));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
