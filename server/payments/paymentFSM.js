import crypto from 'node:crypto';
import { CURRENCY_CONFIG, resolveCurrency } from '../../src/utils/currency.js';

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

export const SHIPPING_ZONES = Object.freeze({
  ZONE_NRB_SAME_DAY: Object.freeze({ id: 'ZONE_NRB_SAME_DAY', currency: 'KES', baseRateCents: 40000, freeEligible: true }),
  ZONE_NRB_STD: Object.freeze({ id: 'ZONE_NRB_STD', currency: 'KES', baseRateCents: 25000, freeEligible: true }),
  ZONE_KE_REGIONAL: Object.freeze({ id: 'ZONE_KE_REGIONAL', currency: 'KES', baseRateCents: 45000, freeEligible: true }),
  ZONE_INTL_STD: Object.freeze({ id: 'ZONE_INTL_STD', currency: 'USD', baseRateCents: 2500, freeEligible: true }),
  ZONE_INTL_EXP: Object.freeze({ id: 'ZONE_INTL_EXP', currency: 'USD', baseRateCents: 4500, freeEligible: false }),
});

export function calculateShippingCents({ subtotalCents, discountCents = 0, currency = 'KES', zoneId = null }) {
  const code = resolveCurrency(currency);
  const netCents = Math.max(0, subtotalCents - discountCents);
  const defaultZoneId = code === 'USD' ? 'ZONE_INTL_STD' : 'ZONE_NRB_STD';
  const zone = SHIPPING_ZONES[zoneId] || SHIPPING_ZONES[defaultZoneId];
  const threshold = CURRENCY_CONFIG[code].freeShippingThresholdCents;

  if (zone.freeEligible && netCents >= threshold) {
    return 0;
  }
  return zone.baseRateCents;
}

// Doc 08 §4.3: 16% inclusive VAT for domestic Kenya (KES), 0% zero-rated for USD export
export function calculateVatSnapshot(totalCents, currency = 'KES') {
  const code = resolveCurrency(currency);
  if (code === 'USD') {
    return { taxRateBps: 0, vatIncludedCents: 0 };
  }
  const taxRateBps = 1600;
  const vatIncludedCents = totalCents - Math.round(totalCents / (1 + taxRateBps / 10000));
  return { taxRateBps, vatIncludedCents };
}

export function normalizeKenyaPhone(rawPhone) {
  if (typeof rawPhone !== 'string') return null;
  const digits = rawPhone.replace(/\D/g, '');
  if (/^254[17]\d{8}$/.test(digits)) return digits;
  if (/^0[17]\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^[17]\d{8}$/.test(digits)) return `254${digits}`;
  return null;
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
