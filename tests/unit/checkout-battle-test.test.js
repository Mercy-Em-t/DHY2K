// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  getShippingZonesForCurrency,
  resolveShippingZone,
  calculateShippingCents,
  calculateVatSnapshot,
} from '../../src/utils/shipping.js';
import { sanitizeKenyaPhone } from '../../src/utils/sanitize.js';
import {
  createCheckoutFsmState,
  transitionCheckoutFsm,
  getCheckoutFsmView,
} from '../../src/fsm/checkoutFSM.js';
import { createApiClient } from '../../apiClient.js';
import { createAppServer } from '../../server/app.js';

function createCookieJar() {
  const cookies = new Map();
  return {
    header() {
      return [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    ingest(res) {
      const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      for (const line of setCookies) {
        const pair = line.split(';')[0];
        const eq = pair.indexOf('=');
        if (eq > 0) {
          const name = pair.slice(0, eq).trim();
          const val = pair.slice(eq + 1).trim();
          if (!val) cookies.delete(name);
          else cookies.set(name, val);
        }
      }
    },
  };
}

async function reqJson(baseUrl, urlPath, { method = 'GET', body, jar } = {}) {
  const headers = { Accept: 'application/json' };
  if (jar && jar.header()) headers.Cookie = jar.header();
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (jar) jar.ingest(res);
  const json = await res.json();
  return { status: res.status, json };
}

describe('Checkout Battle-Test — Shipping, Phone, FSM & Live Server Guards', () => {
  describe('Shared Shipping Zone & VAT Helpers', () => {
    it('filters zones strictly by currency and prevents cross-currency leakage', () => {
      expect(getShippingZonesForCurrency('KES').map((z) => z.id)).toEqual([
        'ZONE_NRB_STD',
        'ZONE_NRB_SAME_DAY',
        'ZONE_KE_REGIONAL',
      ]);
      expect(getShippingZonesForCurrency('USD').map((z) => z.id)).toEqual([
        'ZONE_INTL_STD',
        'ZONE_INTL_EXP',
      ]);

      // Cross-currency zone IDs MUST fall back safely (never leak 25000 KES cents into USD!)
      expect(resolveShippingZone('ZONE_NRB_STD', 'USD').id).toBe('ZONE_INTL_STD');
      expect(calculateShippingCents({ subtotalCents: 3600, currency: 'USD', zoneId: 'ZONE_NRB_STD' })).toBe(2500);

      expect(resolveShippingZone('ZONE_INTL_STD', 'KES').id).toBe('ZONE_NRB_STD');
      expect(calculateShippingCents({ subtotalCents: 180000, currency: 'KES', zoneId: 'ZONE_INTL_STD' })).toBe(25000);
    });

    it('enforces exact free shipping thresholds and keeps express DHL paid', () => {
      expect(calculateShippingCents({ subtotalCents: 249999, currency: 'KES', zoneId: 'ZONE_NRB_STD' })).toBe(25000);
      expect(calculateShippingCents({ subtotalCents: 250000, currency: 'KES', zoneId: 'ZONE_NRB_STD' })).toBe(0);
      expect(calculateShippingCents({ subtotalCents: 4999, currency: 'USD', zoneId: 'ZONE_INTL_STD' })).toBe(2500);
      expect(calculateShippingCents({ subtotalCents: 5000, currency: 'USD', zoneId: 'ZONE_INTL_STD' })).toBe(0);
      expect(calculateShippingCents({ subtotalCents: 50000, currency: 'USD', zoneId: 'ZONE_INTL_EXP' })).toBe(4500);
    });

    it('computes 16% inclusive VAT for KES and 0% export VAT for USD', () => {
      expect(calculateVatSnapshot(202000, 'KES')).toEqual({
        taxRateBps: 1600,
        vatIncludedCents: 202000 - Math.round(202000 / 1.16),
      });
      expect(calculateVatSnapshot(6100, 'USD')).toEqual({ taxRateBps: 0, vatIncludedCents: 0 });
    });
  });

  describe('sanitizeKenyaPhone', () => {
    it('normalizes valid Safaricom/Airtel formats to 254...', () => {
      for (const raw of ['0712345678', '0112345678', '+254 712-345-678', '254712345678', '712345678']) {
        const res = sanitizeKenyaPhone(raw);
        expect(res.valid, `expected valid for ${raw}`).toBe(true);
        expect(res.value).toMatch(/^254[17]\d{8}$/);
      }
    });

    it('rejects empty, short, non-Kenyan, and XSS phone inputs', () => {
      for (const raw of ['', '123', '0812345678', '+14155551234', '<script>alert(1)</script>']) {
        const res = sanitizeKenyaPhone(raw);
        expect(res.valid, `expected invalid for ${raw}`).toBe(false);
        expect(res.code).toBe('INVALID_PHONE');
      }
    });
  });

  describe('Pure checkoutFSM', () => {
    it('guards empty cart, enforces double-submit locks, validates phone, and blocks M-PESA on USD', () => {
      // Empty cart -> toast only
      const empty = transitionCheckoutFsm(createCheckoutFsmState(), {
        type: 'START_ORDER',
        itemCount: 0,
        currency: 'KES',
      });
      expect(empty.state.status).toBe('idle');
      expect(empty.effects).toEqual([{ type: 'TOAST', message: 'Add something cute first!' }]);

      // Double-submit lock on checkout
      const s1 = transitionCheckoutFsm(createCheckoutFsmState(), {
        type: 'START_ORDER',
        itemCount: 1,
        currency: 'KES',
        shippingZone: 'ZONE_NRB_STD',
      });
      expect(s1.state.status).toBe('submitting_order');
      expect(getCheckoutFsmView(s1.state).checkoutBtnLabel).toBe('processing...');
      const s1Dup = transitionCheckoutFsm(s1.state, { type: 'START_ORDER', itemCount: 1, currency: 'KES' });
      expect(s1Dup.effects).toEqual([]);

      // Invalid phone -> FOCUS_PHONE + inline phoneError
      const kesOrder = { orderId: 'ord_kes', currency: 'KES', totalCents: 202000 };
      const s2 = transitionCheckoutFsm(s1.state, { type: 'ORDER_CREATED', order: kesOrder }).state;
      const badPhone = transitionCheckoutFsm(s2, { type: 'SUBMIT_MPESA', phoneE164: '123' });
      expect(badPhone.state.phoneError).toMatch(/valid Kenyan M-PESA/);
      expect(badPhone.effects).toEqual([{ type: 'FOCUS_PHONE' }]);

      // Valid phone -> lock both M-PESA & Stripe while submitting
      const goodPhone = transitionCheckoutFsm(badPhone.state, { type: 'SUBMIT_MPESA', phoneE164: '0712 345 678' });
      expect(goodPhone.state.status).toBe('submitting_mpesa');
      expect(getCheckoutFsmView(goodPhone.state).mpesaDisabled).toBe(true);
      expect(getCheckoutFsmView(goodPhone.state).stripeDisabled).toBe(true);
      expect(transitionCheckoutFsm(goodPhone.state, { type: 'SUBMIT_STRIPE' }).effects).toEqual([]);

      // USD order blocks M-PESA
      const usdOrder = { orderId: 'ord_usd', currency: 'USD', totalCents: 6100 };
      const sUsd = transitionCheckoutFsm(createCheckoutFsmState(), { type: 'ORDER_CREATED', order: usdOrder }).state;
      expect(getCheckoutFsmView(sUsd).mpesaAllowed).toBe(false);
      expect(getCheckoutFsmView(sUsd).mpesaDisabled).toBe(true);
      const usdMpesa = transitionCheckoutFsm(sUsd, { type: 'SUBMIT_MPESA', phoneE164: '0712345678' });
      expect(usdMpesa.state.paymentError).toMatch(/only available for KES/);

      // Close modal clears everything
      const closed = transitionCheckoutFsm(usdMpesa.state, { type: 'CLOSE_MODAL' }).state;
      expect(closed).toEqual(createCheckoutFsmState());
    });
  });

  describe('Mock apiClient checkout/M-PESA parity', () => {
    it('computes currency-safe shipping and validates M-PESA currency + phone in mock mode', async () => {
      const client = createApiClient({ useMockApi: true });
      await client.addCartItem({ productId: 'starlet-bag', quantity: 1, currency: 'USD' });
      const ord = await client.createCheckoutSession({ currency: 'USD', shippingZone: 'ZONE_NRB_STD' });
      expect(ord.ok).toBe(true);
      expect(ord.data.shippingZone).toBe('ZONE_INTL_STD');
      expect(ord.data.shippingCents).toBe(2500);
      expect(ord.data.totalCents).toBe(6100);

      const mpesaUsd = await client.initiateMpesaStkPush({
        orderId: ord.data.orderId,
        phoneE164: '0712345678',
        amountCents: 6100,
      });
      expect(mpesaUsd.ok).toBe(false);
      expect(mpesaUsd.error.code).toBe('INVALID_PAYMENT_CURRENCY');

      await client.addCartItem({ productId: 'starlet-bag', quantity: 1, currency: 'KES' });
      const ordKes = await client.createCheckoutSession({ currency: 'KES', shippingZone: 'ZONE_NRB_SAME_DAY' });
      expect(ordKes.data.shippingCents).toBe(40000);
      expect(ordKes.data.totalCents).toBe(220000);

      const badPhone = await client.initiateMpesaStkPush({
        orderId: ordKes.data.orderId,
        phoneE164: '123',
        amountCents: 220000,
      });
      expect(badPhone.ok).toBe(false);
      expect(badPhone.error.code).toBe('INVALID_PHONE');
    });
  });

  describe('Live Server Payment Security & Integrity Guards', () => {
    let app;
    let baseUrl;

    beforeEach(async () => {
      app = createAppServer({ dbPath: ':memory:', enforceCsrf: false });
      const started = await app.listen(0);
      baseUrl = started.url;
    });

    afterEach(async () => {
      if (app) await app.close();
    });

    it('blocks mismatched zones, USD M-PESA, invalid phone, already-paid orders, and cross-user payments', async () => {
      // 1. USD checkout with KES zone ID falls back safely to ZONE_INTL_STD (2500 cents)
      const guestJar = createCookieJar();
      await reqJson(baseUrl, '/api/v1/cart/items', {
        method: 'POST',
        jar: guestJar,
        body: { productId: 'starlet-bag', quantity: 1, currency: 'USD' },
      });
      const usdOrd = await reqJson(baseUrl, '/api/v1/checkout/session', {
        method: 'POST',
        jar: guestJar,
        body: { currency: 'USD', shippingZone: 'ZONE_NRB_STD' },
      });
      expect(usdOrd.status).toBe(201);
      expect(usdOrd.json.data.shippingZone).toBe('ZONE_INTL_STD');
      expect(usdOrd.json.data.shippingCents).toBe(2500);
      expect(usdOrd.json.data.totalCents).toBe(6100);
      expect(usdOrd.json.data.subtotalCents - usdOrd.json.data.discountCents + usdOrd.json.data.shippingCents + usdOrd.json.data.taxCents).toBe(
        usdOrd.json.data.totalCents
      );

      // 2. M-PESA on USD order -> 400 INVALID_PAYMENT_CURRENCY
      const usdMpesa = await reqJson(baseUrl, '/api/v1/payments/mpesa/stk-push', {
        method: 'POST',
        body: { orderId: usdOrd.json.data.orderId, phoneE164: '0712345678', amountCents: 6100 },
      });
      expect(usdMpesa.status).toBe(400);
      expect(usdMpesa.json.error.code).toBe('INVALID_PAYMENT_CURRENCY');

      // 3. Authenticated User A creates KES order
      const jarA = createCookieJar();
      await reqJson(baseUrl, '/api/v1/auth/register', {
        method: 'POST',
        jar: jarA,
        body: { email: 'usera@dollhouse.world', password: 'PasswordA1', fullName: 'User A' },
      });
      await reqJson(baseUrl, '/api/v1/cart/items', {
        method: 'POST',
        jar: jarA,
        body: { productId: 'starlet-bag', quantity: 1, currency: 'KES' },
      });
      const kesOrd = await reqJson(baseUrl, '/api/v1/checkout/session', {
        method: 'POST',
        jar: jarA,
        body: { currency: 'KES', shippingZone: 'ZONE_NRB_SAME_DAY' },
      });
      const orderId = kesOrd.json.data.orderId;
      const totalCents = kesOrd.json.data.totalCents;
      expect(totalCents).toBe(220000);

      // 4. Invalid phone -> 400 INVALID_PHONE
      const badPhone = await reqJson(baseUrl, '/api/v1/payments/mpesa/stk-push', {
        method: 'POST',
        jar: jarA,
        body: { orderId, phoneE164: '123', amountCents: totalCents },
      });
      expect(badPhone.status).toBe(400);
      expect(badPhone.json.error.code).toBe('INVALID_PHONE');

      // 5. User B cannot pay User A's order (403 FORBIDDEN)
      const jarB = createCookieJar();
      await reqJson(baseUrl, '/api/v1/auth/register', {
        method: 'POST',
        jar: jarB,
        body: { email: 'userb@dollhouse.world', password: 'PasswordB1', fullName: 'User B' },
      });
      const hijackedMpesa = await reqJson(baseUrl, '/api/v1/payments/mpesa/stk-push', {
        method: 'POST',
        jar: jarB,
        body: { orderId, phoneE164: '0712345678', amountCents: totalCents },
      });
      expect(hijackedMpesa.status).toBe(403);
      const hijackedStripe = await reqJson(baseUrl, '/api/v1/payments/stripe/session', {
        method: 'POST',
        jar: jarB,
        body: { orderId },
      });
      expect(hijackedStripe.status).toBe(403);

      // 6. Paid order cannot be re-paid via M-PESA or Stripe (409 ORDER_NOT_PAYABLE)
      app.db.prepare("UPDATE orders SET status = 'paid' WHERE order_id = ?").run(orderId);
      const repayMpesa = await reqJson(baseUrl, '/api/v1/payments/mpesa/stk-push', {
        method: 'POST',
        jar: jarA,
        body: { orderId, phoneE164: '0712345678', amountCents: totalCents },
      });
      expect(repayMpesa.status).toBe(409);
      expect(repayMpesa.json.error.code).toBe('ORDER_NOT_PAYABLE');
      const repayStripe = await reqJson(baseUrl, '/api/v1/payments/stripe/session', {
        method: 'POST',
        jar: jarA,
        body: { orderId },
      });
      expect(repayStripe.status).toBe(409);
      expect(repayStripe.json.error.code).toBe('ORDER_NOT_PAYABLE');
    });
  });
});
