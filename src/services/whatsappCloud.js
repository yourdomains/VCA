const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config/env');
const { db } = require('../db/database');
const { encryptSecret, decryptSecret } = require('../middleware/auth');

function maskToken(token) {
  if (!token) return '';
  if (token.length <= 10) return '********';
  return `${token.slice(0, 6)}...${token.slice(-4)}`;
}

async function getEffectiveConfig() {
  const [phoneRow, wabaRow, tokenRow, verRow, verifyRow, secretRow] = await Promise.all([
    db.getSetting('wa_phone_number_id'),
    db.getSetting('wa_business_account_id'),
    db.getSetting('wa_access_token'),
    db.getSetting('wa_graph_version'),
    db.getSetting('wa_webhook_verify_token'),
    db.getSetting('wa_app_secret'),
  ]);

  const phoneNumberId = (phoneRow && phoneRow.setting_value) || config.whatsapp.phoneNumberId || '';
  const businessAccountId = (wabaRow && wabaRow.setting_value) || config.whatsapp.businessAccountId || '';
  const accessToken =
    (tokenRow && tokenRow.setting_value
      ? tokenRow.is_encrypted
        ? decryptSecret(tokenRow.setting_value)
        : tokenRow.setting_value
      : '') ||
    config.whatsapp.accessToken ||
    '';
  const graphVersion = (verRow && verRow.setting_value) || config.whatsapp.graphVersion || 'v21.0';
  const webhookVerifyToken =
    (verifyRow && verifyRow.setting_value) || config.whatsapp.webhookVerifyToken || 'vca_webhook_verify_2026';
  const appSecret =
    (secretRow && secretRow.setting_value
      ? secretRow.is_encrypted
        ? decryptSecret(secretRow.setting_value)
        : secretRow.setting_value
      : '') ||
    config.whatsapp.appSecret ||
    '';

  return {
    phoneNumberId: phoneNumberId.trim(),
    businessAccountId: businessAccountId.trim(),
    accessToken: accessToken.trim(),
    graphVersion: graphVersion.trim(),
    webhookVerifyToken: webhookVerifyToken.trim(),
    appSecret: appSecret.trim(),
  };
}

async function getMaskedConfig() {
  const cfg = await getEffectiveConfig();
  return {
    phoneNumberId: cfg.phoneNumberId,
    businessAccountId: cfg.businessAccountId,
    graphVersion: cfg.graphVersion,
    webhookVerifyToken: cfg.webhookVerifyToken,
    hasAccessToken: Boolean(cfg.accessToken),
    maskedAccessToken: maskToken(cfg.accessToken),
    hasAppSecret: Boolean(cfg.appSecret),
    configured: Boolean(cfg.phoneNumberId && cfg.accessToken),
  };
}

async function saveConfig(input, updatedBy = 'admin') {
  if (input.phoneNumberId !== undefined) {
    await db.setSetting('wa_phone_number_id', String(input.phoneNumberId).trim(), 0, updatedBy);
  }
  if (input.businessAccountId !== undefined) {
    await db.setSetting('wa_business_account_id', String(input.businessAccountId).trim(), 0, updatedBy);
  }
  if (input.graphVersion !== undefined && String(input.graphVersion).trim()) {
    await db.setSetting('wa_graph_version', String(input.graphVersion).trim(), 0, updatedBy);
  }
  if (input.webhookVerifyToken !== undefined && String(input.webhookVerifyToken).trim()) {
    await db.setSetting('wa_webhook_verify_token', String(input.webhookVerifyToken).trim(), 0, updatedBy);
  }
  if (input.accessToken !== undefined && String(input.accessToken).trim() !== '') {
    await db.setSetting('wa_access_token', encryptSecret(String(input.accessToken).trim()), 1, updatedBy);
  }
  if (input.appSecret !== undefined && String(input.appSecret).trim() !== '') {
    await db.setSetting('wa_app_secret', encryptSecret(String(input.appSecret).trim()), 1, updatedBy);
  }
  return getMaskedConfig();
}

async function checkConnectionStatus() {
  const cfg = await getEffectiveConfig();
  if (!cfg.phoneNumberId || !cfg.accessToken) {
    return {
      configured: false,
      status: 'not_configured',
      message:
        'WhatsApp Cloud API credentials are not configured on the server. Add Phone Number ID and Permanent Access Token in API Settings or .env.',
    };
  }

  const url = `https://graph.facebook.com/${cfg.graphVersion}/${encodeURIComponent(
    cfg.phoneNumberId
  )}?fields=verified_name,display_phone_number,quality_rating,code_verification_status,name_status`;

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${cfg.accessToken}` },
      signal: AbortSignal.timeout(12000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        configured: true,
        status: 'error',
        errorCode: String(data?.error?.code || res.status),
        message: data?.error?.message || `Meta Graph API returned HTTP ${res.status}`,
      };
    }
    return {
      configured: true,
      status: 'connected',
      phoneInfo: {
        id: data.id || cfg.phoneNumberId,
        verifiedName: data.verified_name || '',
        displayPhoneNumber: data.display_phone_number || '',
        qualityRating: data.quality_rating || '',
        codeVerificationStatus: data.code_verification_status || '',
        nameStatus: data.name_status || '',
      },
    };
  } catch (err) {
    return {
      configured: true,
      status: 'error',
      errorCode: 'NETWORK_ERROR',
      message: `Unable to reach Meta Graph API: ${err.message}`,
    };
  }
}

async function fetchMetaTemplates() {
  const cfg = await getEffectiveConfig();
  if (!cfg.businessAccountId || !cfg.accessToken) {
    return {
      configured: false,
      templates: [],
      message: 'WhatsApp Business Account ID (WABA ID) and Access Token are required to fetch Meta templates.',
    };
  }
  const url = `https://graph.facebook.com/${cfg.graphVersion}/${encodeURIComponent(
    cfg.businessAccountId
  )}/message_templates?limit=100`;

  const res = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${cfg.accessToken}` },
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Failed to fetch Meta templates (HTTP ${res.status})`);
  }
  return {
    configured: true,
    templates: (data.data || []).map((t) => ({
      id: t.id,
      name: t.name,
      status: t.status,
      category: t.category,
      language: t.language,
      components: t.components || [],
    })),
  };
}

async function uploadMediaToMeta(filePath, mimeType, fileName) {
  const cfg = await getEffectiveConfig();
  if (!cfg.phoneNumberId || !cfg.accessToken) {
    throw new Error('WhatsApp Cloud API is not configured for media upload.');
  }
  const buffer = fs.readFileSync(filePath);
  const blob = new Blob([buffer], { type: mimeType || 'application/octet-stream' });
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mimeType || 'application/octet-stream');
  form.append('file', blob, fileName || path.basename(filePath));

  const url = `https://graph.facebook.com/${cfg.graphVersion}/${encodeURIComponent(cfg.phoneNumberId)}/media`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.accessToken}` },
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id) {
    throw new Error(data?.error?.message || `Media upload to Meta failed (HTTP ${res.status})`);
  }
  return data.id;
}

async function sendWhatsAppMessage({
  to,
  personalizedText,
  sendMode = 'template',
  metaTemplateName = '',
  metaLanguage = 'en',
  templateParameters = [],
  mediaId = '',
  attachmentType = '',
  attachmentName = '',
}) {
  const cfg = await getEffectiveConfig();
  if (!cfg.phoneNumberId || !cfg.accessToken) {
    return {
      success: false,
      errorCode: 'NOT_CONFIGURED',
      errorMessage: 'WhatsApp Cloud API credentials are not configured on the server.',
    };
  }

  let payload;
  if (sendMode === 'template' && metaTemplateName) {
    const components = [];
    if (mediaId && (attachmentType === 'image' || attachmentType === 'document')) {
      const mediaObj = attachmentType === 'document' ? { id: mediaId, filename: attachmentName || 'notice.pdf' } : { id: mediaId };
      components.push({
        type: 'header',
        parameters: [{ type: attachmentType, [attachmentType]: mediaObj }],
      });
    }
    const params =
      templateParameters && templateParameters.length > 0
        ? templateParameters.map((val) => ({ type: 'text', text: String(val).slice(0, 1024) }))
        : [{ type: 'text', text: String(personalizedText).replace(/\r?\n+/g, ' ').slice(0, 1024) }];

    components.push({
      type: 'body',
      parameters: params,
    });

    payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'template',
      template: {
        name: metaTemplateName,
        language: { code: metaLanguage || 'en' },
        components,
      },
    };
  } else if (mediaId && attachmentType === 'image') {
    payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'image',
      image: {
        id: mediaId,
        caption: String(personalizedText).slice(0, 1024),
      },
    };
  } else if (mediaId && attachmentType === 'document') {
    payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'document',
      document: {
        id: mediaId,
        filename: attachmentName || 'school-notice.pdf',
        caption: String(personalizedText).slice(0, 1024),
      },
    };
  } else {
    payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'text',
      text: {
        preview_url: false,
        body: String(personalizedText).slice(0, 4096),
      },
    };
  }

  const url = `https://graph.facebook.com/${cfg.graphVersion}/${encodeURIComponent(cfg.phoneNumberId)}/messages`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.messages && data.messages[0] && data.messages[0].id) {
      return {
        success: true,
        waMessageId: data.messages[0].id,
      };
    }
    return {
      success: false,
      errorCode: String(data?.error?.code || res.status),
      errorMessage: data?.error?.message || `Meta API error (HTTP ${res.status})`,
    };
  } catch (err) {
    return {
      success: false,
      errorCode: 'NETWORK_ERROR',
      errorMessage: err.message,
    };
  }
}

async function verifyWebhookSignature(rawBody, signatureHeader) {
  const cfg = await getEffectiveConfig();
  if (!cfg.appSecret) return true; // Optional if WA_APP_SECRET is not set
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const provided = signatureHeader.slice(7);
  const expected = crypto.createHmac('sha256', cfg.appSecret).update(rawBody).digest('hex');
  const pBuf = Buffer.from(provided, 'utf8');
  const eBuf = Buffer.from(expected, 'utf8');
  if (pBuf.length !== eBuf.length) return false;
  return crypto.timingSafeEqual(pBuf, eBuf);
}

module.exports = {
  getEffectiveConfig,
  getMaskedConfig,
  saveConfig,
  checkConnectionStatus,
  fetchMetaTemplates,
  uploadMediaToMeta,
  sendWhatsAppMessage,
  verifyWebhookSignature,
};
