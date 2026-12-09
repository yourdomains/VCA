const express = require('express');
const rateLimit = require('express-rate-limit');
const { db } = require('../db/database');
const { normalizeWhatsAppNumber } = require('../services/noticeDispatcher');

const router = express.Router();

const enquiryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many enquiries submitted. Please call +91 99830 72100 directly.' },
});

router.post('/enquiries', enquiryLimiter, async (req, res) => {
  try {
    const { studentName, parentName, mobileNumber, classApplying, message } = req.body || {};
    if (!studentName || !parentName || !mobileNumber || !classApplying) {
      return res.status(400).json({
        error: 'Student Name, Parent Name, Mobile Number, and Class Applying For are required.',
      });
    }
    const normalized = normalizeWhatsAppNumber(mobileNumber);
    if (!normalized) {
      return res.status(400).json({
        error: 'Please enter a valid 10-digit Indian mobile number or WhatsApp number with country code.',
      });
    }
    const enquiry = await db.createEnquiry({
      student_name: String(studentName).trim().slice(0, 120),
      parent_name: String(parentName).trim().slice(0, 120),
      mobile_number: normalized,
      class_applying: String(classApplying).trim().slice(0, 60),
      message: String(message || '').trim().slice(0, 1000),
    });
    res.status(201).json({
      ok: true,
      enquiryId: enquiry.id,
      message: 'Thank you! Your admission enquiry has been submitted to Virat Children Academy.',
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
