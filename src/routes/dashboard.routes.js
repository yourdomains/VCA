const express = require('express');
const { db } = require('../db/database');
const { requireAuth } = require('../middleware/auth');
const whatsappCloud = require('../services/whatsappCloud');

const router = express.Router();

router.get('/summary', requireAuth, async (req, res) => {
  try {
    const [stats, classBreakdown, recentNotices, apiStatus, auditLogs] = await Promise.all([
      db.getDashboardStats(),
      db.getClassBreakdown(),
      db.listNotices(8),
      whatsappCloud.checkConnectionStatus(),
      db.listAuditLogs(25),
    ]);
    res.json({
      stats,
      classBreakdown,
      recentNotices,
      apiStatus,
      auditLogs,
      dbClient: db.getClientType(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/audit-logs', requireAuth, async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit || 100), 500);
    const logs = await db.listAuditLogs(limit);
    res.json({ logs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
