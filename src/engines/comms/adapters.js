import { CHANNELS } from './envelope.js';
import { signOutboundWebhook } from './reliability.js';

function requireEnv(env, keys) {
  const missing = keys.filter((k) => !env[k] || String(env[k]).trim() === '');
  if (missing.length) {
    throw new Error(`MISSING_CONFIG: missing comms env vars (${missing.join(', ')})`);
  }
}

async function postWithTimeout(fetchImpl, url, opts, timeoutMs) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...opts, signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP_${res.status}`);
    }
    return res;
  } finally {
    clearTimeout(id);
  }
}

export function createDefaultAdapters({
  mode = process.env.COMMS_MODE || 'stub',
  fetchImpl = globalThis.fetch,
  env = process.env,
  timeoutMs = 8000,
  webhookSecret = 'whsec_local_dev',
  onDeliver = null,
} = {}) {
  const adapters = {};

  for (const channel of CHANNELS) {
    adapters[channel] = async (msg) => {
      const meta = { channel, mode };
      let body = null;

      if (channel === 'WEBHOOK') {
        body = JSON.stringify({
          eventId: msg.eventId,
          correlationId: msg.correlationId,
          eventType: msg.eventType,
          payload: msg.payload,
          timestamp: msg.timestamp,
        });
        meta.body = body;
        meta.headers = {
          'Content-Type': 'application/json',
          'X-Dollhouse-Signature': signOutboundWebhook(body, webhookSecret),
        };
      }

      if (mode === 'live') {
        if (channel === 'EMAIL') {
          requireEnv(env, ['RESEND_API_KEY', 'EMAIL_FROM']);
          await postWithTimeout(
            fetchImpl,
            'https://api.resend.com/emails',
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${env.RESEND_API_KEY}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                from: env.EMAIL_FROM,
                to: [msg.recipient],
                subject: `dollhouse Y2K — ${msg.eventType}`,
                text: JSON.stringify(msg.payload || {}),
              }),
            },
            timeoutMs
          );
        } else if (channel === 'WHATSAPP') {
          requireEnv(env, ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID']);
          const to = String(msg.payload?.phoneE164 || msg.recipient || '').replace(/\D/g, '');
          await postWithTimeout(
            fetchImpl,
            `https://graph.facebook.com/v21.0/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                to,
                type: 'text',
                text: { body: `dollhouse Y2K update (${msg.eventType})` },
              }),
            },
            timeoutMs
          );
        } else if (channel === 'SMS') {
          requireEnv(env, ['AFRICASTALKING_API_KEY', 'AFRICASTALKING_USERNAME']);
          const form = new URLSearchParams({
            username: env.AFRICASTALKING_USERNAME,
            to: String(msg.payload?.phoneE164 || msg.recipient || ''),
            message: `dollhouse Y2K: ${msg.eventType}`,
          });
          await postWithTimeout(
            fetchImpl,
            'https://api.africastalking.com/version1/messaging',
            {
              method: 'POST',
              headers: {
                apiKey: env.AFRICASTALKING_API_KEY,
                'Content-Type': 'application/x-www-form-urlencoded',
                Accept: 'application/json',
              },
              body: form.toString(),
            },
            timeoutMs
          );
        } else if (channel === 'WEBHOOK') {
          const targetUrl = msg.payload?.webhookUrl || env.OUTBOUND_WEBHOOK_URL;
          if (!targetUrl) {
            throw new Error('MISSING_CONFIG: missing OUTBOUND_WEBHOOK_URL');
          }
          await postWithTimeout(
            fetchImpl,
            targetUrl,
            {
              method: 'POST',
              headers: meta.headers,
              body: meta.body,
            },
            timeoutMs
          );
        }
      }

      if (typeof onDeliver === 'function') {
        onDeliver(msg, meta);
      }
      return { delivered: true, channel, mode };
    };
  }

  return adapters;
}
