const fs = require('fs');
const path = require('path');
const config = require('../config/env');
const { db, nowIso } = require('../db/database');
const whatsappCloud = require('./whatsappCloud');

function normalizeWhatsAppNumber(raw) {
  if (!raw) return '';
  let digits = String(raw).replace(/[^\d]/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    digits = `91${digits}`;
  }
  if (digits.length < 10 || digits.length > 15) return '';
  return digits;
}

function personalizeMessage(templateText, parent) {
  const resultUrl = `${config.publicBaseUrl}/results.html?class=${encodeURIComponent(parent.class_name || '')}`;
  return String(templateText || '')
    .replace(/\{\{\s*parent_name\s*\}\}/gi, parent.parent_name || 'Parent')
    .replace(/\{\{\s*student_name\s*\}\}/gi, parent.student_name || 'Student')
    .replace(/\{\{\s*class_name\s*\}\}/gi, parent.class_name || '')
    .replace(/\{\{\s*section\s*\}\}/gi, parent.section || '')
    .replace(/\{\{\s*whatsapp_number\s*\}\}/gi, parent.whatsapp_number || '')
    .replace(/\{\{\s*result_portal_url\s*\}\}/gi, resultUrl);
}

async function executeLogsBatch(notice, logs, sendMode) {
  let mediaId = '';
  if (notice.attachment_path && fs.existsSync(path.resolve(process.cwd(), notice.attachment_path))) {
    mediaId = await whatsappCloud.uploadMediaToMeta(
      path.resolve(process.cwd(), notice.attachment_path),
      notice.attachment_mime,
      notice.attachment_name
    );
  }

  const concurrency = 5;
  for (let i = 0; i < logs.length; i += concurrency) {
    const chunk = logs.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async (log) => {
        const result = await whatsappCloud.sendWhatsAppMessage({
          to: log.whatsapp_number,
          personalizedText: log.personalized_message,
          sendMode,
          metaTemplateName: notice.meta_template_name,
          metaLanguage: notice.meta_language || 'en',
          mediaId,
          attachmentType: notice.attachment_type,
          attachmentName: notice.attachment_name,
        });

        if (result.success) {
          await db.updateMessageLog(log.id, {
            status: 'sent',
            wa_message_id: result.waMessageId,
            sent_at: nowIso(),
            error_code: '',
            error_message: '',
          });
        } else {
          await db.updateMessageLog(log.id, {
            status: 'failed',
            error_code: result.errorCode || 'SEND_FAILED',
            error_message: result.errorMessage || 'Failed to send via WhatsApp Cloud API',
          });
        }
      })
    );
    if (i + concurrency < logs.length) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  await db.updateNotice(notice.id, { sent_at: nowIso() });
  return db.refreshNoticeCounters(notice.id);
}

async function dispatchNoticeNow(noticeId, sendMode = 'template') {
  const notice = await db.findNoticeById(noticeId);
  if (!notice) throw new Error('Notice not found');

  const cfg = await whatsappCloud.getEffectiveConfig();
  if (!cfg.phoneNumberId || !cfg.accessToken) {
    throw new Error('WhatsApp Cloud API is not configured. Configure credentials first or use Manual wa.me Sharing.');
  }

  await db.updateNotice(noticeId, { status: 'sending' });
  const logs = await db.getMessageLogsByNotice(noticeId);
  const queued = logs.filter((l) => l.status === 'queued');
  if (queued.length === 0) {
    return db.refreshNoticeCounters(noticeId);
  }

  try {
    return await executeLogsBatch(notice, queued, sendMode);
  } catch (err) {
    for (const log of queued) {
      await db.updateMessageLog(log.id, {
        status: 'failed',
        error_code: 'DISPATCH_ERROR',
        error_message: err.message,
      });
    }
    return db.refreshNoticeCounters(noticeId);
  }
}

async function retryFailedForNotice(noticeId, sendMode = 'template') {
  const notice = await db.findNoticeById(noticeId);
  if (!notice) throw new Error('Notice not found');

  const cfg = await whatsappCloud.getEffectiveConfig();
  if (!cfg.phoneNumberId || !cfg.accessToken) {
    throw new Error('WhatsApp Cloud API is not configured on the server.');
  }

  const logs = await db.getMessageLogsByNotice(noticeId);
  const failed = logs.filter((l) => l.status === 'failed');
  if (failed.length === 0) {
    return { retried: 0, message: 'No failed messages to retry for this notice.' };
  }

  for (const log of failed) {
    await db.updateMessageLog(log.id, { retry_count: (log.retry_count || 0) + 1, status: 'queued' });
  }
  const refreshed = await db.getMessageLogsByNotice(noticeId);
  const toRetry = refreshed.filter((l) => l.status === 'queued');
  const summary = await executeLogsBatch(notice, toRetry, sendMode);
  return { retried: toRetry.length, summary };
}

let schedulerHandle = null;
function startNoticeScheduler() {
  if (schedulerHandle) return;
  schedulerHandle = setInterval(async () => {
    try {
      const dueNotices = await db.getDueScheduledNotices();
      for (const notice of dueNotices) {
        const sendMode = notice.meta_template_name ? 'template' : 'session_text';
        console.log(`[Scheduler] Dispatching scheduled notice #${notice.id}: "${notice.title}"`);
        try {
          await dispatchNoticeNow(notice.id, sendMode);
        } catch (err) {
          console.error(`[Scheduler] Notice #${notice.id} dispatch failed:`, err.message);
          const logs = await db.getMessageLogsByNotice(notice.id);
          for (const l of logs.filter((x) => x.status === 'queued')) {
            await db.updateMessageLog(l.id, {
              status: 'failed',
              error_code: 'SCHEDULER_ERROR',
              error_message: err.message,
            });
          }
          await db.refreshNoticeCounters(notice.id);
        }
      }
    } catch (err) {
      console.error('[Scheduler] Poll error:', err.message);
    }
  }, 30000);
}

module.exports = {
  normalizeWhatsAppNumber,
  personalizeMessage,
  dispatchNoticeNow,
  retryFailedForNotice,
  startNoticeScheduler,
};
