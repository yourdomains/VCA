const { db } = require('../db/database');

async function logAudit(req, { action, entityType = '', entityId = '', details = '' }) {
  try {
    const actor = req && req.user ? req.user : { id: null, username: 'system' };
    const ip =
      (req && req.headers && (req.headers['x-forwarded-for'] || '').split(',')[0].trim()) ||
      (req && req.socket && req.socket.remoteAddress) ||
      '';
    await db.createAuditLog({
      actor_id: actor.id || null,
      actor_username: actor.username || 'system',
      action,
      entity_type: entityType,
      entity_id: entityId,
      details: typeof details === 'string' ? details : JSON.stringify(details),
      ip_address: ip,
    });
  } catch (err) {
    console.error('[AuditLog] Failed to write audit log:', err.message);
  }
}

module.exports = { logAudit };
