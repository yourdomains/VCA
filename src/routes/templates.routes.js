const express = require('express');
const { db } = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');
const { logAudit } = require('../services/auditLogger');

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  try {
    const templates = await db.listTemplates();
    res.json({ templates });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const { title, category, body, metaTemplateName, metaLanguage } = req.body || {};
    if (!title || !body) {
      return res.status(400).json({ error: 'Template title and body are required.' });
    }
    const slug =
      String(title)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') +
      '-' +
      Date.now().toString(36);

    const created = await db.upsertTemplate({
      slug,
      title: String(title).trim(),
      category: String(category || 'General').trim(),
      body: String(body),
      meta_template_name: String(metaTemplateName || '').trim(),
      meta_language: String(metaLanguage || 'en').trim(),
      is_system: 0,
    });
    await logAudit(req, {
      action: 'TEMPLATE_CREATED',
      entityType: 'template',
      entityId: created.id,
      details: `Created template "${created.title}"`,
    });
    res.status(201).json({ template: created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/:id', requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const { title, category, body, metaTemplateName, metaLanguage } = req.body || {};
    const updated = await db.upsertTemplate({
      id: Number(req.params.id),
      title,
      category,
      body,
      meta_template_name: metaTemplateName,
      meta_language: metaLanguage,
    });
    await logAudit(req, {
      action: 'TEMPLATE_UPDATED',
      entityType: 'template',
      entityId: updated.id,
      details: `Updated template "${updated.title}"`,
    });
    res.json({ template: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
