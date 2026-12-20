import crypto from 'node:crypto';

export const PRIORITY_RANK = Object.freeze({
  P0_CRITICAL: 0,
  P1_TRANSACTIONAL: 1,
  P2_ENGAGEMENT: 2,
  P2_INTERACTIVE: 2,
  P3_MARKETING: 3,
  P3_BULK: 3,
});

export const CHANNELS = Object.freeze([
  'IN_APP',
  'EMAIL',
  'WHATSAPP',
  'SMS',
  'WEBHOOK',
  'ADMIN_ALERT',
]);

export const DOMAIN_EVENT_ROUTES = Object.freeze({
  ORDER_CREATED: Object.freeze({
    channels: Object.freeze(['EMAIL', 'WHATSAPP', 'IN_APP']),
    priority: 'P1_TRANSACTIONAL',
    templateId: 'order_confirmed_v1',
  }),
  STOCK_LOW: Object.freeze({
    channels: Object.freeze(['ADMIN_ALERT', 'WEBHOOK']),
    priority: 'P0_CRITICAL',
    templateId: 'low_stock_alert_v1',
  }),
  PROMO_ANNOUNCED: Object.freeze({
    channels: Object.freeze(['IN_APP', 'EMAIL']),
    priority: 'P2_ENGAGEMENT',
    templateId: 'new_message_popup_v1',
  }),
  NEWSLETTER_SUBSCRIBED: Object.freeze({
    channels: Object.freeze(['EMAIL']),
    priority: 'P3_MARKETING',
    templateId: 'welcome_club_v1',
  }),
  PAYMENT_FAILED: Object.freeze({
    channels: Object.freeze(['IN_APP', 'EMAIL', 'ADMIN_ALERT']),
    priority: 'P0_CRITICAL',
    templateId: 'payment_retry_v1',
  }),
  API_DEGRADED: Object.freeze({
    channels: Object.freeze(['ADMIN_ALERT']),
    priority: 'P0_CRITICAL',
    templateId: 'system_health_v1',
  }),
});

export function buildMessageEnvelope({
  eventId,
  messageId,
  correlationId,
  eventType,
  channel,
  priority = 'P2_ENGAGEMENT',
  recipient = 'system',
  templateId = 'generic_v1',
  payload = {},
  nowFn = Date.now,
} = {}) {
  const ts = new Date(nowFn()).toISOString();
  const suffix = crypto.randomBytes(4).toString('hex');
  return {
    eventId: eventId || `evt_${suffix}`,
    messageId: messageId || `msg_${suffix}`,
    correlationId: correlationId || `corr_${suffix}`,
    eventType: eventType || 'GENERIC_EVENT',
    type: eventType || 'GENERIC_EVENT',
    channel,
    priority,
    recipient,
    templateId,
    payload,
    status: 'QUEUED',
    createdAt: ts,
    timestamp: ts,
    retryCount: 0,
  };
}
