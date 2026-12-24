// @vitest-environment node
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../../server/app.js';
import { signToken } from '../../server/auth/security.js';
import { createApiClient } from '../../apiClient.js';
import { createPaymentGateways } from '../../server/payments/gateways.js';
import { createDefaultAdapters } from '../../src/engines/comms/adapters.js';

describe('Sprint A — IMP-04 (CSRF Defense-in-Depth) & IMP-02 (Live Payment/Comms HTTP Adapters)', () => {
  const activeServers = [];

  afterEach(async () => {
    while (activeServers.length) {
      await activeServers.pop().close();
    }
  });

  describe('IMP-04 — CSRF Origin & Double-Submit X-CSRF-Token Protection', () => {
    it('issues readable dh_csrf cookie, rejects foreign Origin and missing/mismatched token with 403, accepts valid pair, and exempts webhooks', async () => {
      const app = createAppServer({ dbPath: ':memory:', enforceCsrf: true });
      activeServers.push(app);
      const { url } = await app.listen(0);

      // 1. Fetch CSRF token
      const csrfRes = await fetch(`${url}/api/v1/auth/csrf`);
      expect(csrfRes.status).toBe(200);
      const csrfJson = await csrfRes.json();
      expect(csrfJson.ok).toBe(true);
      const token = csrfJson.data.csrfToken;
      expect(typeof token).toBe('string');
      expect(token.length).toBeGreaterThan(10);

      const rawCookies = csrfRes.headers.getSetCookie
        ? csrfRes.headers.getSetCookie()
        : [csrfRes.headers.get('set-cookie')];
      const csrfSetCookie = rawCookies.find((c) => c && c.startsWith('dh_csrf='));
      expect(csrfSetCookie).toBeDefined();
      expect(csrfSetCookie).not.toContain('HttpOnly'); // must be readable by frontend JS
      const cookiePair = csrfSetCookie.split(';')[0];

      // 2. Foreign Origin -> 403 CSRF_FORBIDDEN
      const badOriginRes = await fetch(`${url}/api/v1/newsletter/subscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example',
          Cookie: cookiePair,
          'X-CSRF-Token': token,
        },
        body: JSON.stringify({ email: 'evil@dollhouse.world' }),
      });
      expect(badOriginRes.status).toBe(403);
      expect((await badOriginRes.json()).error.code).toBe('CSRF_FORBIDDEN');

      // 3. Missing X-CSRF-Token -> 403 CSRF_FORBIDDEN
      const missingTokenRes = await fetch(`${url}/api/v1/newsletter/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
        body: JSON.stringify({ email: 'nocsrf@dollhouse.world' }),
      });
      expect(missingTokenRes.status).toBe(403);
      expect((await missingTokenRes.json()).error.code).toBe('CSRF_FORBIDDEN');

      // 4. Mismatched X-CSRF-Token -> 403 CSRF_FORBIDDEN
      const badTokenRes = await fetch(`${url}/api/v1/newsletter/subscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookiePair,
          'X-CSRF-Token': 'tampered.token',
        },
        body: JSON.stringify({ email: 'badcsrf@dollhouse.world' }),
      });
      expect(badTokenRes.status).toBe(403);

      // 5. Valid double-submit pair + matching Origin -> 201
      const okRes = await fetch(`${url}/api/v1/newsletter/subscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: url,
          Cookie: cookiePair,
          'X-CSRF-Token': token,
        },
        body: JSON.stringify({ email: 'csrf.ok@dollhouse.world' }),
      });
      expect(okRes.status).toBe(201);

      // 6. Gateway webhooks are exempt from CSRF
      const mpesaHook = await fetch(`${url}/api/v1/webhooks/mpesa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ Body: { stkCallback: { CheckoutRequestID: 'ws_CO_noop', ResultCode: 0 } } }),
      });
      expect(mpesaHook.status).toBe(200);
    });

    it('persists session_secret across SQLite server restarts so existing dh_csrf cookies stay valid', async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhy2k-csrf-persist-'));
      const dbPath = path.join(dir, 'test.sqlite');
      let app1;
      let app2;
      try {
        app1 = createAppServer({ dbPath, enforceCsrf: true });
        const s1 = await app1.listen(0);
        const csrfRes = await fetch(`${s1.url}/api/v1/auth/csrf`);
        const token = (await csrfRes.json()).data.csrfToken;
        const cookiePair = csrfRes.headers.getSetCookie().find((c) => c.startsWith('dh_csrf=')).split(';')[0];
        await app1.close();
        app1 = null;

        // Reopen on the SAME SQLite file without SESSION_SECRET env var
        app2 = createAppServer({ dbPath, enforceCsrf: true });
        const s2 = await app2.listen(0);
        const addRes = await fetch(`${s2.url}/api/v1/cart/items`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: s2.url,
            Cookie: cookiePair,
            'X-CSRF-Token': token,
          },
          body: JSON.stringify({ productId: 'butterfly-hair-clip-set', quantity: 1, currency: 'KES' }),
        });
        expect(addRes.status).toBe(200);
        expect((await addRes.json()).data.itemCount).toBe(1);
      } finally {
        if (app1) await app1.close();
        if (app2) await app2.close();
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
      }
    });

    it('transparently refreshes a stale CSRF cookie and retries mutation once in apiClient', async () => {
      const app = createAppServer({ dbPath: ':memory:', sessionSecret: 'secret_v2', enforceCsrf: true });
      activeServers.push(app);
      const { url } = await app.listen(0);

      const jar = new Map();
      const staleSigned = signToken('stale_token_from_v1', 'secret_v1');
      jar.set('dh_csrf', staleSigned);

      const cookieJarFetch = async (reqUrl, opts = {}) => {
        const headers = { ...(opts.headers || {}) };
        if (jar.size) {
          headers.Cookie = [...jar.entries()].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ');
        }
        const res = await fetch(reqUrl, { ...opts, headers });
        const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
        for (const line of setCookies) {
          const pair = line.split(';')[0];
          const eq = pair.indexOf('=');
          if (eq > 0) {
            const k = pair.slice(0, eq).trim();
            const v = decodeURIComponent(pair.slice(eq + 1).trim());
            jar.set(k, v);
          }
        }
        return res;
      };

      const client = createApiClient(
        { useMockApi: false, apiBaseUrl: `${url}/api/v1` },
        { fetchImpl: cookieJarFetch }
      );
      const res = await client.addCartItem({ productId: 'butterfly-hair-clip-set', quantity: 1, currency: 'KES' });
      expect(res.ok).toBe(true);
      expect(res.status).toBe(200);
      expect(res.data.itemCount).toBe(1);
    });
  });

  describe('IMP-02 — Env-Gated Live Payment Gateways (Daraja STK & Stripe Checkout)', () => {
    it('returns deterministic stub payloads when mode=stub', async () => {
      const gw = createPaymentGateways({ mode: 'stub' });
      const mpesa = await gw.initiateMpesaStkPush({ orderId: 'ord_1', phoneE164: '254712345678', amountCents: 180000 });
      expect(mpesa.checkoutRequestId).toMatch(/^ws_CO_/);

      const stripe = await gw.createStripeCheckoutSession({ orderId: 'ord_1', amountCents: 3600, currency: 'USD' });
      expect(stripe.paymentIntentId).toMatch(/^pi_/);
      expect(stripe.sessionUrl).toContain('https://checkout.stripe.test/pay/');
    });

    it('fails fast when required env credentials are missing in mode=live', async () => {
      const gw = createPaymentGateways({ mode: 'live', env: {} });
      await expect(
        gw.initiateMpesaStkPush({ orderId: 'ord_1', phoneE164: '254712345678', amountCents: 180000 })
      ).rejects.toThrow(/MISSING_CONFIG/);
      await expect(
        gw.createStripeCheckoutSession({ orderId: 'ord_1', amountCents: 3600, currency: 'USD' })
      ).rejects.toThrow(/MISSING_CONFIG/);
    });

    it('calls Daraja OAuth + STK Push and Stripe Checkout API with Idempotency-Key in mode=live', async () => {
      const calls = [];
      const mockFetch = async (url, opts) => {
        calls.push({ url, opts });
        if (url.includes('/oauth/v1/generate')) {
          return { ok: true, status: 200, json: async () => ({ access_token: 'tok_daraja_123' }) };
        }
        if (url.includes('/mpesa/stkpush/v1/processrequest')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ CheckoutRequestID: 'ws_CO_live_999', ResponseCode: '0' }),
          };
        }
        if (url.includes('api.stripe.com/v1/checkout/sessions')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              id: 'cs_live_123',
              payment_intent: 'pi_live_999',
              url: 'https://checkout.stripe.com/c/pay/cs_live_123',
            }),
          };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const gw = createPaymentGateways({
        mode: 'live',
        fetchImpl: mockFetch,
        env: {
          MPESA_BASE_URL: 'https://sandbox.safaricom.co.ke',
          MPESA_CONSUMER_KEY: 'ck_test',
          MPESA_CONSUMER_SECRET: 'cs_test',
          MPESA_SHORTCODE: '174379',
          MPESA_PASSKEY: 'pass_test',
          MPESA_CALLBACK_URL: 'https://dollhouse.world/api/v1/webhooks/mpesa',
          STRIPE_SECRET_KEY: 'sk_test_mock_key',
        },
      });

      const mpesa = await gw.initiateMpesaStkPush({
        orderId: 'ord_live_1',
        phoneE164: '254712345678',
        amountCents: 180000,
      });
      expect(mpesa.checkoutRequestId).toBe('ws_CO_live_999');
      expect(calls[0].url).toContain('/oauth/v1/generate');
      expect(calls[1].opts.headers.Authorization).toBe('Bearer tok_daraja_123');
      const stkBody = JSON.parse(calls[1].opts.body);
      expect(stkBody.Amount).toBe(1800);
      expect(stkBody.PartyA).toBe('254712345678');

      const stripe = await gw.createStripeCheckoutSession({
        orderId: 'ord_live_2',
        amountCents: 3600,
        currency: 'USD',
      });
      expect(stripe.paymentIntentId).toBe('pi_live_999');
      expect(stripe.sessionUrl).toBe('https://checkout.stripe.com/c/pay/cs_live_123');
      expect(calls[2].opts.headers['Idempotency-Key']).toBe('checkout_ord_live_2');
      expect(calls[2].opts.headers.Authorization).toBe('Bearer sk_test_mock_key');
    });
  });

  describe('IMP-02 — Env-Gated Live Comms HTTP Adapters (Resend, WhatsApp, SMS, Webhook)', () => {
    it('dispatches outbound HTTP requests for EMAIL, WHATSAPP, SMS, and signed WEBHOOK in mode=live', async () => {
      const sent = [];
      const mockFetch = async (url, opts) => {
        sent.push({ url, opts });
        return { ok: true, status: 200, text: async () => '{"ok":true}' };
      };

      const adapters = createDefaultAdapters({
        mode: 'live',
        fetchImpl: mockFetch,
        webhookSecret: 'whsec_test_123',
        env: {
          RESEND_API_KEY: 're_test_key',
          EMAIL_FROM: 'orders@dollhouse.world',
          WHATSAPP_TOKEN: 'wa_test_tok',
          WHATSAPP_PHONE_NUMBER_ID: '123456',
          AFRICASTALKING_API_KEY: 'at_test_key',
          AFRICASTALKING_USERNAME: 'sandbox',
          OUTBOUND_WEBHOOK_URL: 'https://ops.dollhouse.world/hooks',
        },
      });

      const baseMsg = {
        eventId: 'evt_1',
        correlationId: 'corr_1',
        eventType: 'ORDER_CREATED',
        recipient: 'babe@dollhouse.world',
        payload: { orderId: 'ord_99', totalCents: 180000, phoneE164: '+254712345678' },
        timestamp: new Date().toISOString(),
      };

      await adapters.EMAIL(baseMsg);
      await adapters.WHATSAPP(baseMsg);
      await adapters.SMS(baseMsg);
      await adapters.WEBHOOK(baseMsg);

      expect(sent).toHaveLength(4);
      expect(sent[0].url).toBe('https://api.resend.com/emails');
      expect(sent[0].opts.headers.Authorization).toBe('Bearer re_test_key');
      expect(sent[1].url).toContain('graph.facebook.com/v21.0/123456/messages');
      expect(sent[2].url).toContain('africastalking.com/version1/messaging');
      expect(sent[3].url).toBe('https://ops.dollhouse.world/hooks');
      expect(sent[3].opts.headers['X-Dollhouse-Signature']).toBeTruthy();
    });

    it('throws typed error on missing credentials or HTTP >= 400 in mode=live', async () => {
      const noCreds = createDefaultAdapters({ mode: 'live', env: {} });
      await expect(noCreds.EMAIL({ recipient: 'a@b.co', payload: {} })).rejects.toThrow(/MISSING_CONFIG/);

      const failAdapters = createDefaultAdapters({
        mode: 'live',
        fetchImpl: async () => ({ ok: false, status: 503, text: async () => 'upstream down' }),
        env: { RESEND_API_KEY: 're_test_key', EMAIL_FROM: 'orders@dollhouse.world' },
      });
      await expect(failAdapters.EMAIL({ recipient: 'a@b.co', payload: {} })).rejects.toThrow(/HTTP_503/);
    });
  });
});
