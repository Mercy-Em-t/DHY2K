import crypto from 'node:crypto';
import {
  SHIPPING_ZONES,
  getShippingZonesForCurrency,
  resolveShippingZone,
  calculateShippingCents,
  calculateVatSnapshot,
} from '../../src/utils/shipping.js';
import { sanitizeKenyaPhone } from '../../src/utils/sanitize.js';

export {
  SHIPPING_ZONES,
  getShippingZonesForCurrency,
  resolveShippingZone,
  calculateShippingCents,
  calculateVatSnapshot,
};

export const PAYMENT_TRANSITIONS = Object.freeze({
  pending: new Set(['authorized', 'awaiting_stk', 'failed', 'expired']),
  awaiting_stk: new Set(['paid', 'failed', 'expired']),
  authorized: new Set(['paid', 'failed', 'expired']),
  paid: new Set(['picking', 'partially_refunded', 'refunded', 'disputed']),
  failed: new Set(['pending', 'abandoned']),
  expired: new Set(['abandoned']),
  partially_refunded: new Set(['refunded', 'disputed']),
  refunded: new Set(['closed']),
  disputed: new Set(['paid', 'refunded']),
  picking: new Set(['packed']),
  abandoned: new Set([]),
  closed: new Set([]),
});

export function canTransitionPayment(fromStatus, toStatus) {
  const allowed = PAYMENT_TRANSITIONS[fromStatus];
  return Boolean(allowed && allowed.has(toStatus));
}

export function transitionPaymentStatus(fromStatus, toStatus) {
  if (!canTransitionPayment(fromStatus, toStatus)) {
    throw new Error(`INVALID_PAYMENT_TRANSITION: ${fromStatus} -> ${toStatus}`);
  }
  return toStatus;
}

export function normalizeKenyaPhone(rawPhone) {
  const res = sanitizeKenyaPhone(rawPhone);
  return res.valid ? res.value : null;
}

export function signStripePayload(rawBody, secret, timestamp = Math.floor(Date.now() / 1000)) {
  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
  const signedPayload = `${timestamp}.${bodyStr}`;
  const sig = crypto.createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
  return `t=${timestamp},v1=${sig}`;
}

export function verifyStripeSignature(rawBody, signatureHeader, secret, toleranceSec = 300) {
  if (!signatureHeader || typeof signatureHeader !== 'string' || !secret) {
    return false;
  }
  const parts = Object.fromEntries(
    signatureHeader.split(',').map((kv) => {
      const idx = kv.indexOf('=');
      return idx > 0 ? [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()] : ['', ''];
    })
  );
  const timestamp = Number(parts.t);
  const receivedHex = parts.v1;
  if (!Number.isFinite(timestamp) || !receivedHex) return false;

  const nowSec = Math.floor(Date.now() / 1000);
  if (toleranceSec > 0 && Math.abs(nowSec - timestamp) > toleranceSec) return false;

  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${bodyStr}`, 'utf8')
    .digest('hex');

  const a = Buffer.from(receivedHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}
