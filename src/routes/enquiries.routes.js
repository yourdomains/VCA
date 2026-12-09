const express = require('express');
const { db } = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');
const { normalizeWhatsAppNumber } = require('../services/noticeDispatcher');
const { logAudit } = require('../services/auditLogger');

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  try {
    const enquiries = await db.listEnquiries(200);
    res.json({ enquiries });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id', requireRole(['super_admin', 'admin', 'staff']), async (req, res) => {
  try {
    const allowed = ['new', 'contacted', 'admitted', 'closed'];
    const { status } = req.body || {};
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: 'Invalid enquiry status.' });
    }
    const updated = await db.updateEnquiryStatus(Number(req.params.id), status);
    if (!updated) return res.status(404).json({ error: 'Enquiry not found.' });
    await logAudit(req, {
      action: 'ENQUIRY_STATUS_UPDATED',
      entityType: 'enquiry',
      entityId: updated.id,
      details: `Marked enquiry #${updated.id} as ${status}`,
    });
    res.json({ enquiry: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/convert-to-parent', requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const enquiries = await db.listEnquiries(500);
    const enquiry = enquiries.find((e) => Number(e.id) === Number(req.params.id));
    if (!enquiry) return res.status(404).json({ error: 'Enquiry not found.' });

    const number = normalizeWhatsAppNumber(enquiry.mobile_number);
    if (!number) return res.status(400).json({ error: 'Invalid mobile number on enquiry.' });

    const existing = await db.findParentByNumber(number);
    if (existing) {
      return res.status(409).json({
        error: `WhatsApp number ${number} already exists in Parent Contacts (${existing.parent_name}).`,
      });
    }

    const parent = await db.createParent({
      parent_name: enquiry.parent_name,
      student_name: enquiry.student_name,
      class_name: enquiry.class_applying,
      whatsapp_number: number,
      opted_in: true,
      consent_source: 'admission_enquiry_conversion',
    });
    await db.updateEnquiryStatus(enquiry.id, 'admitted');
    await logAudit(req, {
      action: 'ENQUIRY_CONVERTED_TO_PARENT',
      entityType: 'parent',
      entityId: parent.id,
      details: `Converted enquiry #${enquiry.id} into parent contact ${parent.parent_name}`,
    });
    res.status(201).json({ parent });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
