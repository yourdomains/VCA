const express = require('express');
const { db, nowIso } = require('../db/database');
const { requireAuth, requireRole } = require('../middleware/auth');
const whatsappCloud = require('../services/whatsappCloud');
const { normalizeWhatsAppNumber } = require('../services/noticeDispatcher');
const { logAudit } = require('../services/auditLogger');

const router = express.Router();

// Public Webhook Verification (Meta WhatsApp Cloud API)
router.get('/webhook', async (req, res) => {
  try {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const cfg = await whatsappCloud.getEffectiveConfig();
    if (mode === 'subscribe' && token === cfg.webhookVerifyToken) {
      return res.status(200).send(challenge);
    }
    return res.sendStatus(403);
  } catch {
    return res.sendStatus(500);
  }
});

// Public Webhook Event Receiver (Real Delivery / Read / Failed / Opt-out Status Updates)
router.post('/webhook', async (req, res) => {
  try {
    const sig = req.headers['x-hub-signature-256'];
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
    const valid = await whatsappCloud.verifyWebhookSignature(rawBody, sig);
    if (!valid) {
      return res.sendStatus(401);
    }

    const entries = req.body?.entry || [];
    const touchedNotices = new Set();

    for (const entry of entries) {
      const changes = entry.changes || [];
      for (const change of changes) {
        const value = change.value || {};

        // 1. Real delivery status callbacks
        for (const st of value.statuses || []) {
          const wamid = st.id;
          const statusVal = st.status; // sent | delivered | read | failed
          if (!wamid) continue;
          const log = await db.findMessageLogByWamid(wamid);
          if (!log) continue;

          const updates = {};
          const ts = nowIso();
          if (statusVal === 'sent' && log.status === 'queued') {
            updates.status = 'sent';
            updates.sent_at = ts;
          } else if (statusVal === 'delivered' && !['delivered', 'read'].includes(log.status)) {
            updates.status = 'delivered';
            updates.delivered_at = ts;
          } else if (statusVal === 'read') {
            updates.status = 'read';
            updates.delivered_at = log.delivered_at || ts;
            updates.read_at = ts;
          } else if (statusVal === 'failed') {
            updates.status = 'failed';
            const errObj = (st.errors && st.errors[0]) || {};
            updates.error_code = String(errObj.code || 'WEBHOOK_FAILED');
            updates.error_message = errObj.title || errObj.message || 'Delivery failed per Meta webhook';
          }
          if (Object.keys(updates).length > 0) {
            await db.updateMessageLog(log.id, updates);
            touchedNotices.add(log.notice_id);
          }
        }

        // 2. Handle incoming parent STOP / UNSUBSCRIBE opt-out keywords
        for (const msg of value.messages || []) {
          const textBody = (msg.text && msg.text.body ? msg.text.body : '').trim().toUpperCase();
          if (['STOP', 'UNSUBSCRIBE', 'OPTOUT', 'OPT OUT'].includes(textBody)) {
            const normalized = normalizeWhatsAppNumber(msg.from);
            if (normalized) {
              const parent = await db.findParentByNumber(normalized);
              if (parent && parent.opted_in) {
                await db.updateParent(parent.id, {
                  opted_in: false,
                  consent_source: 'whatsapp_stop_keyword',
                });
                await db.createAuditLog({
                  actor_username: 'whatsapp_webhook',
                  action: 'PARENT_OPTED_OUT_VIA_WHATSAPP',
                  entityType: 'parent',
                  entityId: parent.id,
                  details: `Parent ${parent.parent_name} (${normalized}) replied "${textBody}"`,
                });
              }
            }
          }
        }
      }
    }

    for (const noticeId of touchedNotices) {
      await db.refreshNoticeCounters(noticeId);
    }

    res.sendStatus(200);
  } catch (err) {
    console.error('[Webhook] Processing error:', err.message);
    res.sendStatus(500);
  }
});

// Admin-only WhatsApp Configuration & Status Endpoints
router.get('/config', requireAuth, requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const masked = await whatsappCloud.getMaskedConfig();
    res.json({ config: masked });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/config', requireAuth, requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const saved = await whatsappCloud.saveConfig(req.body || {}, req.user.username);
    await logAudit(req, {
      action: 'WHATSAPP_CONFIG_UPDATED',
      entityType: 'settings',
      details: `Updated WhatsApp Cloud API settings (Phone ID: ${saved.phoneNumberId || 'unset'})`,
    });
    const status = await whatsappCloud.checkConnectionStatus();
    res.json({ config: saved, status });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/status', requireAuth, async (req, res) => {
  try {
    const status = await whatsappCloud.checkConnectionStatus();
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/meta-templates', requireAuth, async (req, res) => {
  try {
    const result = await whatsappCloud.fetchMetaTemplates();
    res.json(result);
  } catch (err) {
    res.status(400).json({ configured: true, error: err.message, templates: [] });
  }
});

module.exports = router;
