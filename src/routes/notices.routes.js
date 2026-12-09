const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { db } = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');
const { personalizeMessage, dispatchNoticeNow, retryFailedForNotice } = require('../services/noticeDispatcher');
const whatsappCloud = require('../services/whatsappCloud');
const { logAudit } = require('../services/auditLogger');

const router = express.Router();

const uploadDir = path.resolve(process.cwd(), 'uploads/notices');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Unsupported attachment format. Allowed: PDF, JPG, PNG, WEBP, DOC, DOCX.'));
  },
});

router.use(requireAuth);

function parseArrayField(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return String(val)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
}

router.post('/preview', async (req, res) => {
  try {
    const { audienceType = 'all', classes = [], parentIds = [], messageBody = '' } = req.body || {};
    const [eligible, allMatching, maskedCfg] = await Promise.all([
      db.getTargetedParents({ audienceType, classes: parseArrayField(classes), parentIds: parseArrayField(parentIds).map(Number), includeOptedOut: false }),
      db.getTargetedParents({ audienceType, classes: parseArrayField(classes), parentIds: parseArrayField(parentIds).map(Number), includeOptedOut: true }),
      whatsappCloud.getMaskedConfig(),
    ]);

    const skippedOptedOut = allMatching.length - eligible.length;
    const sampleRecipient = eligible[0] || {
      parent_name: 'Parent Name',
      student_name: 'Student Name',
      class_name: classes[0] || 'Class 1',
      section: 'A',
      whatsapp_number: '919983072100',
    };

    res.json({
      totalMatching: allMatching.length,
      eligibleCount: eligible.length,
      skippedOptedOut,
      sampleRecipient,
      personalizedPreview: personalizeMessage(messageBody, sampleRecipient),
      cloudApiConfigured: maskedCfg.configured,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/manual-links', async (req, res) => {
  try {
    const { audienceType = 'all', classes = [], parentIds = [], messageBody = '' } = req.body || {};
    if (!messageBody.trim()) {
      return res.status(400).json({ error: 'Message body is required.' });
    }
    const eligible = await db.getTargetedParents({
      audienceType,
      classes: parseArrayField(classes),
      parentIds: parseArrayField(parentIds).map(Number),
      includeOptedOut: false,
    });

    const links = eligible.map((p) => {
      const text = personalizeMessage(messageBody, p);
      return {
        parentId: p.id,
        parentName: p.parent_name,
        studentName: p.student_name,
        className: p.class_name,
        whatsappNumber: p.whatsapp_number,
        personalizedText: text,
        waMeUrl: `https://wa.me/${p.whatsapp_number}?text=${encodeURIComponent(text)}`,
      };
    });

    await logAudit(req, {
      action: 'MANUAL_WAME_LINKS_GENERATED',
      entityType: 'notice',
      details: `Generated ${links.length} manual wa.me links (Cloud API unavailable/manual mode)`,
    });

    res.json({
      isManualFallback: true,
      warning: 'Manual wa.me sharing opens WhatsApp one parent at a time and is NOT automatic bulk sending.',
      count: links.length,
      links,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/send', requireRole(['super_admin', 'admin']), upload.single('attachment'), async (req, res) => {
  try {
    const {
      title,
      messageBody,
      templateId,
      metaTemplateName = '',
      metaLanguage = 'en',
      audienceType = 'all',
      classes,
      parentIds,
      scheduledAt,
      sendMode = 'template',
    } = req.body || {};

    if (!title || !messageBody) {
      return res.status(400).json({ error: 'Notice Title and Message Body are required.' });
    }

    const classList = parseArrayField(classes);
    const idList = parseArrayField(parentIds).map(Number).filter(Boolean);

    const eligibleParents = await db.getTargetedParents({
      audienceType,
      classes: classList,
      parentIds: idList,
      includeOptedOut: false,
    });

    if (eligibleParents.length === 0) {
      return res.status(400).json({
        error: 'No eligible (opted-in) parent contacts found for the selected audience.',
      });
    }

    const isScheduled = Boolean(scheduledAt && new Date(scheduledAt).getTime() > Date.now() + 10000);

    // If immediate send, verify real WhatsApp Cloud API credentials BEFORE creating logs (never fake success!)
    if (!isScheduled) {
      const cfg = await whatsappCloud.getEffectiveConfig();
      if (!cfg.phoneNumberId || !cfg.accessToken) {
        if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        return res.status(400).json({
          code: 'CLOUD_API_NOT_CONFIGURED',
          error:
            'WhatsApp Cloud API credentials are not configured on the server. Configure Phone Number ID & Access Token under WhatsApp API Configuration, or use Manual wa.me Sharing.',
        });
      }
    }

    let attachmentType = '';
    let attachmentRelPath = '';
    if (req.file) {
      attachmentType = req.file.mimetype.startsWith('image/') ? 'image' : 'document';
      attachmentRelPath = path.relative(process.cwd(), req.file.path);
    }

    const notice = await db.createNotice({
      title: String(title).trim(),
      message_body: String(messageBody),
      template_id: templateId ? Number(templateId) : null,
      meta_template_name: String(metaTemplateName || '').trim(),
      meta_language: String(metaLanguage || 'en').trim(),
      audience_type: audienceType,
      audience_filter: audienceType === 'class' ? classList.join(', ') : audienceType === 'individual' ? `${idList.length} selected` : 'All Opted-in Parents',
      attachment_path: attachmentRelPath,
      attachment_name: req.file ? req.file.originalname : '',
      attachment_mime: req.file ? req.file.mimetype : '',
      attachment_type: attachmentType,
      status: isScheduled ? 'scheduled' : 'queued',
      scheduled_at: isScheduled ? new Date(scheduledAt).toISOString().slice(0, 19).replace('T', ' ') : null,
      total_targeted: eligibleParents.length,
      created_by: req.user.id,
    });

    for (const parent of eligibleParents) {
      await db.createMessageLog({
        notice_id: notice.id,
        parent_id: parent.id,
        parent_name: parent.parent_name,
        student_name: parent.student_name,
        class_name: parent.class_name,
        whatsapp_number: parent.whatsapp_number,
        personalized_message: personalizeMessage(messageBody, parent),
        status: 'queued',
      });
    }

    await logAudit(req, {
      action: isScheduled ? 'NOTICE_SCHEDULED' : 'BULK_NOTICE_INITIATED',
      entityType: 'notice',
      entityId: notice.id,
      details: `"${notice.title}" targeted ${eligibleParents.length} opted-in parents (${notice.audience_type})`,
    });

    if (isScheduled) {
      return res.status(201).json({
        notice: await db.findNoticeById(notice.id),
        scheduled: true,
        message: `Notice scheduled for ${scheduledAt} for ${eligibleParents.length} parents.`,
      });
    }

    const effectiveSendMode = sendMode === 'session_text' || !notice.meta_template_name ? 'session_text' : 'template';
    const summary = await dispatchNoticeNow(notice.id, effectiveSendMode);
    const updatedNotice = await db.findNoticeById(notice.id);
    const logs = await db.getMessageLogsByNotice(notice.id);

    res.status(201).json({
      notice: updatedNotice,
      summary,
      logs,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/', async (req, res) => {
  try {
    const notices = await db.listNotices(100);
    res.json({ notices });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const notice = await db.findNoticeById(id);
    if (!notice) return res.status(404).json({ error: 'Notice not found.' });
    const logs = await db.getMessageLogsByNotice(id);
    res.json({ notice, logs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/retry', requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const notice = await db.findNoticeById(id);
    if (!notice) return res.status(404).json({ error: 'Notice not found.' });
    const sendMode = req.body?.sendMode || (notice.meta_template_name ? 'template' : 'session_text');
    const result = await retryFailedForNotice(id, sendMode);
    await logAudit(req, {
      action: 'NOTICE_RETRY_FAILED',
      entityType: 'notice',
      entityId: id,
      details: `Retried ${result.retried} failed recipient(s) for notice #${id}`,
    });
    res.json({
      ...result,
      notice: await db.findNoticeById(id),
      logs: await db.getMessageLogsByNotice(id),
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/cancel', requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const notice = await db.findNoticeById(id);
    if (!notice) return res.status(404).json({ error: 'Notice not found.' });
    if (notice.status !== 'scheduled') {
      return res.status(400).json({ error: 'Only scheduled notices can be cancelled.' });
    }
    const updated = await db.updateNotice(id, { status: 'cancelled' });
    await logAudit(req, {
      action: 'SCHEDULED_NOTICE_CANCELLED',
      entityType: 'notice',
      entityId: id,
      details: `Cancelled scheduled notice "${notice.title}"`,
    });
    res.json({ notice: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
