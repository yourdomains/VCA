const express = require('express');
const fs = require('fs');
const path = require('path');
const rateLimit = require('express-rate-limit');
const { db } = require('../db/database');
const { signToken, verifyToken } = require('../middleware/auth');

const router = express.Router();

// Rate limiting to prevent repeated unauthorized searches
const resultLookupLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many result lookup attempts. Please wait a few minutes or contact Virat Children Academy at +91 99830 72100.',
  },
});

function getClientIp(req) {
  return (
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    (req.socket && req.socket.remoteAddress) ||
    ''
  );
}

// Public metadata: only published sessions, classes, and exam types
router.get('/meta', async (_req, res) => {
  try {
    const published = await db.listMarksheets({ status: 'published', limit: 2000 });
    const sessions = Array.from(new Set(published.map((m) => m.academic_session))).sort().reverse();
    const classes = Array.from(new Set(published.map((m) => m.class_name)));
    const examTypes = Array.from(new Set(published.map((m) => m.exam_type)));
    res.json({
      sessions: sessions.length ? sessions : ['2025-26', '2026-27'],
      classes,
      examTypes: examTypes.length ? examTypes : ['Unit Test', 'Half Yearly', 'Annual'],
      publishedCount: published.length,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Public Student Result Check (NO Mobile Number, NO OTP Required)
router.post('/check', resultLookupLimiter, async (req, res) => {
  try {
    const { rollNumber, className, academicSession, examType } = req.body || {};
    if (!rollNumber || !className || !academicSession || !examType) {
      return res.status(400).json({
        error: 'Please enter Roll Number, Class, Academic Session, and Examination Type.',
      });
    }

    const roll = String(rollNumber).trim();
    const cls = String(className).trim();
    const ses = String(academicSession).trim();
    const exam = String(examType).trim();

    const marksheet = await db.findPublishedMarksheet(roll, cls, ses, exam);
    const ip = getClientIp(req);
    const ua = String(req.headers['user-agent'] || '').slice(0, 240);

    if (!marksheet) {
      await db.createResultAccessLog({
        marksheet_id: null,
        roll_number: roll,
        class_name: cls,
        academic_session: ses,
        exam_type: exam,
        action: 'lookup_not_found',
        ip_address: ip,
        user_agent: ua,
      });
      return res.status(404).json({
        error: 'No published result found matching this Roll Number, Class, Academic Session, and Examination Type.',
      });
    }

    await db.createResultAccessLog({
      marksheet_id: marksheet.id,
      roll_number: marksheet.roll_number,
      class_name: marksheet.class_name,
      academic_session: marksheet.academic_session,
      exam_type: marksheet.exam_type,
      action: 'lookup_success',
      ip_address: ip,
      user_agent: ua,
    });

    // Short-lived signed token (15 mins) scoped strictly to this exact marksheet ID
    const fileToken = signToken(
      {
        scope: 'marksheet_access',
        marksheetId: marksheet.id,
        rollNumber: marksheet.roll_number,
      },
      15 * 60
    );

    let subjects = [];
    try {
      subjects = JSON.parse(marksheet.subjects_json || '[]');
    } catch {
      subjects = [];
    }

    res.json({
      result: {
        studentName: marksheet.student_name,
        fatherName: marksheet.father_name,
        motherName: marksheet.mother_name,
        rollNumber: marksheet.roll_number,
        className: marksheet.class_name,
        section: marksheet.section,
        academicSession: marksheet.academic_session,
        examType: marksheet.exam_type,
        sourceType: marksheet.source_type,
        publicationStatus: marksheet.status,
        publishedAt: marksheet.published_at,
        subjects,
        totalMarks: marksheet.total_marks,
        maxMarks: marksheet.max_marks,
        percentage: marksheet.percentage,
        grade: marksheet.grade,
        resultStatus: marksheet.result_status,
        remarks: marksheet.remarks,
        previewUrl: `/api/results/file/${fileToken}?mode=inline`,
        downloadUrl: `/api/results/file/${fileToken}?mode=download`,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Secure Private PDF Stream (Never exposed as public static directory)
router.get('/file/:token', async (req, res) => {
  try {
    const decoded = verifyToken(req.params.token);
    if (!decoded || decoded.scope !== 'marksheet_access' || !decoded.marksheetId) {
      return res.status(403).json({ error: 'Invalid or expired marksheet access link. Please check your result again.' });
    }

    const marksheet = await db.findMarksheetById(Number(decoded.marksheetId));
    if (!marksheet || marksheet.status !== 'published') {
      return res.status(404).json({ error: 'Published marksheet is no longer available.' });
    }

    const absPath = path.resolve(process.cwd(), marksheet.pdf_path);
    if (!fs.existsSync(absPath)) {
      return res.status(404).json({ error: 'Marksheet PDF file not found in secure storage.' });
    }

    const mode = req.query.mode === 'download' ? 'attachment' : 'inline';
    if (mode === 'attachment') {
      await db.incrementMarksheetDownload(marksheet.id);
      await db.createResultAccessLog({
        marksheet_id: marksheet.id,
        roll_number: marksheet.roll_number,
        class_name: marksheet.class_name,
        academic_session: marksheet.academic_session,
        exam_type: marksheet.exam_type,
        action: 'pdf_download',
        ip_address: getClientIp(req),
        user_agent: String(req.headers['user-agent'] || '').slice(0, 240),
      });
    }

    const safeFile = `VCA_Marksheet_${marksheet.class_name}_${marksheet.roll_number}.pdf`.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', `${mode}; filename="${safeFile}"`);
    fs.createReadStream(absPath).pipe(res);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
