import { CHANNELS } from './envelope.js';
import { signOutboundWebhook } from './reliability.js';

export function createDefaultAdapters({ webhookSecret = 'whsec_local_dev', onDeliver = null } = {}) {
  const adapters = {};
  for (const channel of CHANNELS) {
    adapters[channel] = async (msg) => {
      const meta = { channel };
      if (channel === 'WEBHOOK') {
        const body = JSON.stringify({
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
      if (typeof onDeliver === 'function') {
        onDeliver(msg, meta);
      }
      return { delivered: true, channel };
    };
  }
  return adapters;
}
