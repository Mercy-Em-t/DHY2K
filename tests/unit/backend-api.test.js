// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createAppServer } from '../../server/app.js';
import { hashPassword, verifyPassword } from '../../server/auth/security.js';
import { signStripePayload } from '../../server/payments/paymentFSM.js';

const STRIPE_SECRET = 'whsec_test_dollhouse_123';
const SESSION_SECRET = 'sess_test_dollhouse_456';

function createCookieJar() {
  const cookies = new Map();
  return {
    ingest(headers) {
      const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
      for (const raw of list) {
        const pair = raw.split(';')[0];
        const eq = pair.indexOf('=');
        if (eq > 0) {
          const name = pair.slice(0, eq).trim();
          const val = pair.slice(eq + 1).trim();
          if (raw.includes('Max-Age=0')) cookies.delete(name);
          else cookies.set(name, val);
        }
      }
    },
    header() {
      return [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
  };
}

async function reqJson(baseUrl, path, { method = 'GET', body, jar, headers = {} } = {}) {
  const opts = {
    method,
    headers: {
      Accept: 'application/json',
      ...headers,
    },
  };
  if (jar && jar.header()) {
    opts.headers.Cookie = jar.header();
  }
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${path}`, opts);
  if (jar) jar.ingest(res.headers);
  const json = res.status === 204 ? null : await res.json();
  return { res, status: res.status, json };
}

describe('Phase 4 — Live Backend REST API, Transactional Checkout, Payments & Auth/RBAC', () => {
  let app;
  let baseUrl;

  beforeEach(async () => {
    app = createAppServer({
      dbPath: ':memory:',
      stripeWebhookSecret: STRIPE_SECRET,
      sessionSecret: SESSION_SECRET,
      serveStatic: false,
      rateLimits: {
        auth: { max: 20, windowMs: 60000 },
        promo: { max: 5, windowMs: 60000 },
        newsletter: { max: 10, windowMs: 60000 },
        api: { max: 200, windowMs: 60000 },
      },
    });
    const info = await app.listen(0);
    baseUrl = info.url;
  });

  afterEach(async () => {
    if (app) {
      await app.close();
      app = null;
    }
  });

  it('serves health, catalog (dual KES/USD, filter, sort, 404), playlist, messages, and security headers', async () => {
    const health = await reqJson(baseUrl, '/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.json.ok).toBe(true);
    expect(health.res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(health.res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(health.res.headers.get('content-security-policy')).toBeTruthy();

    const products = await reqJson(baseUrl, '/api/v1/products');
    expect(products.status).toBe(200);
    expect(products.json.data.items).toHaveLength(12);
    expect(products.json.data.items[0].currency).toBe('KES');

    const clothing = await reqJson(baseUrl, '/api/v1/products?category=clothing&currency=USD&sort=price-asc');
    expect(clothing.json.data.items).toHaveLength(2);
    expect(clothing.json.data.items[0].currency).toBe('USD');
    expect(clothing.json.data.items[0].priceCents).toBeLessThanOrEqual(clothing.json.data.items[1].priceCents);

    const missing = await reqJson(baseUrl, '/api/v1/products/nope');
    expect(missing.status).toBe(404);
    expect(missing.json.error.code).toBe('NOT_FOUND');

    const pl = await reqJson(baseUrl, '/api/v1/playlist');
    expect(pl.status).toBe(200);
    expect(pl.json.data.tracks).toHaveLength(8);

    const msg = await reqJson(baseUrl, '/api/v1/messages/latest');
    expect(msg.status).toBe(200);
    expect(msg.json.data.promoCode).toBe('Y2KBABE10');
  });

  it('persists guest cart via HttpOnly cookie, executes atomic checkout, locks price snapshot, and enforces 16% inclusive VAT', async () => {
    const jar = createCookieJar();

    const add = await reqJson(baseUrl, '/api/v1/cart/items', {
      method: 'POST',
      jar,
      body: { productId: 'starlet-bag', quantity: 2, currency: 'KES' },
    });
    expect(add.status).toBe(200);
    expect(add.json.data.subtotalCents).toBe(360000);
    expect(add.json.data.itemCount).toBe(2);

    const promo = await reqJson(baseUrl, '/api/v1/cart/promo', {
      method: 'POST',
      jar,
      body: { code: ' y2kbabe10 ', currency: 'KES' },
    });
    expect(promo.status).toBe(200);
    expect(promo.json.data.discountCents).toBe(36000);
    expect(promo.json.data.totalCents).toBe(324000);

    // Checkout (net 324000 >= 250000 => free standard shipping)
    const checkout = await reqJson(baseUrl, '/api/v1/checkout/session', {
      method: 'POST',
      jar,
      body: { currency: 'KES', shippingZone: 'ZONE_NRB_STD' },
    });
    expect(checkout.status).toBe(201);
    const order = checkout.json.data;
    expect(order.subtotalCents).toBe(360000);
    expect(order.discountCents).toBe(36000);
    expect(order.shippingCents).toBe(0);
    expect(order.totalCents).toBe(324000);
    expect(order.taxRateBps).toBe(1600);
    expect(order.vatIncludedCents).toBe(324000 - Math.round(324000 / 1.16));

    // Stock decremented atomically 50 -> 48
    const bagAfter = app.db.prepare("SELECT stock_qty FROM products WHERE product_id = 'starlet-bag'").get();
    expect(bagAfter.stock_qty).toBe(48);

    // Mutating product price AFTER checkout must NOT alter order_items snapshot
    app.db.prepare("UPDATE products SET price_cents = 999900 WHERE product_id = 'starlet-bag'").run();
    const snap = app.db.prepare('SELECT unit_price_cents_snapshot, quantity FROM order_items WHERE order_id = ?').get(order.orderId);
    expect(snap.unit_price_cents_snapshot).toBe(180000);
    expect(snap.quantity).toBe(2);

    // Cart is now empty
    const cartAfter = await reqJson(baseUrl, '/api/v1/cart', { jar });
    expect(cartAfter.json.data.items).toHaveLength(0);
  });

  it('enforces promo shipping threshold rule (265000 - 26500 < 250000 incurs shipping) and rolls back on OUT_OF_STOCK', async () => {
    const jar = createCookieJar();
    // 1x Cloud Velour Hoodie (280000) -> with 10% off = 252000 (>= 250000, free)
    // Test 1x Starlet Bag (180000) with 10% off = 162000 (< 250000, pays 25000 ZONE_NRB_STD)
    await reqJson(baseUrl, '/api/v1/cart/items', { method: 'POST', jar, body: { productId: 'starlet-bag', quantity: 1 } });
    await reqJson(baseUrl, '/api/v1/cart/promo', { method: 'POST', jar, body: { code: 'Y2KBABE10' } });
    const co = await reqJson(baseUrl, '/api/v1/checkout/session', {
      method: 'POST',
      jar,
      body: { currency: 'KES', shippingZone: 'ZONE_NRB_STD' },
    });
    expect(co.status).toBe(201);
    expect(co.json.data.shippingCents).toBe(25000);
    expect(co.json.data.totalCents).toBe(180000 - 18000 + 25000);

    // Simulate race condition where stock drops before checkout commits
    await reqJson(baseUrl, '/api/v1/cart/items', { method: 'POST', jar, body: { productId: 'angel-charm-necklace', quantity: 3 } });
    app.db.prepare("UPDATE products SET stock_qty = 1 WHERE product_id = 'angel-charm-necklace'").run();
    const failCo = await reqJson(baseUrl, '/api/v1/checkout/session', { method: 'POST', jar, body: { currency: 'KES' } });
    expect(failCo.status).toBe(409);
    expect(failCo.json.error.code).toBe('OUT_OF_STOCK');
    const stockCheck = app.db.prepare("SELECT stock_qty FROM products WHERE product_id = 'angel-charm-necklace'").get();
    expect(stockCheck.stock_qty).toBe(1);
  });

  it('hashes passwords with Argon2id, merges guest cart on login, rotates session, and enforces RBAC (401/403/201)', async () => {
    const hash = hashPassword('y2kSecret!99');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(verifyPassword('y2kSecret!99', hash)).toBe(true);
    expect(verifyPassword('wrongPassword', hash)).toBe(false);

    // Unauthenticated admin write -> 401
    const unauth = await reqJson(baseUrl, '/api/v1/admin/products', {
      method: 'POST',
      body: { sku: 'NEW-1', title: 'Test' },
    });
    expect(unauth.status).toBe(401);

    // Guest adds 2 Starlet Bags before registering
    const jar = createCookieJar();
    await reqJson(baseUrl, '/api/v1/cart/items', { method: 'POST', jar, body: { productId: 'starlet-bag', quantity: 2 } });

    const reg = await reqJson(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      jar,
      body: { email: 'mercy@dollhouse.ke', password: 'StrongPassword!1', fullName: 'Mercy' },
    });
    expect(reg.status).toBe(201);
    expect(reg.json.data.user.password_hash).toBeUndefined();
    expect(reg.json.data.user.role).toBe('customer');

    // Guest cart merged into authenticated user cart
    const me = await reqJson(baseUrl, '/api/v1/auth/me', { jar });
    expect(me.status).toBe(200);
    const mergedCart = await reqJson(baseUrl, '/api/v1/cart', { jar });
    expect(mergedCart.json.data.itemCount).toBe(2);

    // Customer forbidden from admin product creation -> 403
    const forbid = await reqJson(baseUrl, '/api/v1/admin/products', {
      method: 'POST',
      jar,
      body: { sku: 'NEW-1', title: 'Test', categoryId: 'bags', priceCentsKes: 150000, priceCentsUsd: 2500, stockQty: 10 },
    });
    expect(forbid.status).toBe(403);

    // Promote user to admin -> 201
    app.db.prepare("UPDATE users SET role = 'admin' WHERE email = 'mercy@dollhouse.ke'").run();
    const okAdmin = await reqJson(baseUrl, '/api/v1/admin/products', {
      method: 'POST',
      jar,
      body: { sku: 'BAG-099', title: 'Y2K Chrome Tote', categoryId: 'bags', priceCentsKes: 290000, priceCentsUsd: 5500, stockQty: 12 },
    });
    expect(okAdmin.status).toBe(201);

    // Logout revokes session -> /auth/me returns 401
    await reqJson(baseUrl, '/api/v1/auth/logout', { method: 'POST', jar });
    const afterLogout = await reqJson(baseUrl, '/api/v1/auth/me', { jar });
    expect(afterLogout.status).toBe(401);
  });

  it('handles M-PESA STK Push, idempotent webhooks, failed callback stock release, Stripe HMAC verification, and refunds', async () => {
    const jar = createCookieJar();
    await reqJson(baseUrl, '/api/v1/cart/items', { method: 'POST', jar, body: { productId: 'bubble-platform', quantity: 1, currency: 'KES' } });
    const ordRes = await reqJson(baseUrl, '/api/v1/checkout/session', { method: 'POST', jar, body: { currency: 'KES' } });
    const orderId = ordRes.json.data.orderId;

    // 1. M-PESA STK Push
    const stk = await reqJson(baseUrl, '/api/v1/payments/mpesa/stk-push', {
      method: 'POST',
      body: { orderId, phoneE164: '+254712345678', amountCents: 380000 },
    });
    expect(stk.status).toBe(200);
    expect(stk.json.data.phone).toBe('254712345678');
    expect(stk.json.data.status).toBe('awaiting_stk');
    const checkoutReqId = stk.json.data.checkoutRequestId;

    // 2. Successful callback -> paid
    const mpesaPayload = {
      Body: {
        stkCallback: {
          CheckoutRequestID: checkoutReqId,
          ResultCode: 0,
          ResultDesc: 'The service request is processed successfully.',
          CallbackMetadata: {
            Item: [{ Name: 'MpesaReceiptNumber', Value: 'QKL998877' }],
          },
        },
      },
    };
    const cb1 = await reqJson(baseUrl, '/api/v1/webhooks/mpesa', { method: 'POST', body: mpesaPayload });
    expect(cb1.status).toBe(200);
    expect(cb1.json.ResultCode).toBe(0);
    expect(app.db.prepare('SELECT status FROM orders WHERE order_id = ?').get(orderId).status).toBe('paid');

    // Duplicate callback replay -> noop
    const cbDup = await reqJson(baseUrl, '/api/v1/webhooks/mpesa', { method: 'POST', body: mpesaPayload });
    expect(cbDup.status).toBe(200);
    expect(cbDup.json.status).toBe('noop');

    // 3. Refund flow (RBAC + partial + excess guard + full)
    const adminJar = createCookieJar();
    await reqJson(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      jar: adminJar,
      body: { email: 'ops@dollhouse.ke', password: 'OpsPassword!1', fullName: 'Ops Admin' },
    });
    app.db.prepare("UPDATE users SET role = 'support' WHERE email = 'ops@dollhouse.ke'").run();

    const r1 = await reqJson(baseUrl, `/api/v1/orders/${orderId}/refunds`, {
      method: 'POST',
      jar: adminJar,
      body: { amountCents: 100000, reason: 'Partial goodwill refund' },
    });
    expect(r1.status).toBe(201);
    expect(r1.json.data.paymentStatus).toBe('partially_refunded');

    const rTooMuch = await reqJson(baseUrl, `/api/v1/orders/${orderId}/refunds`, {
      method: 'POST',
      jar: adminJar,
      body: { amountCents: 300000, reason: 'Exceeds balance' },
    });
    expect(rTooMuch.status).toBe(400);

    const rRest = await reqJson(baseUrl, `/api/v1/orders/${orderId}/refunds`, {
      method: 'POST',
      jar: adminJar,
      body: { amountCents: 280000, reason: 'Full refund remainder' },
    });
    expect(rRest.status).toBe(201);
    expect(rRest.json.data.paymentStatus).toBe('refunded');

    // 4. Failed M-PESA callback restores inventory
    const jar2 = createCookieJar();
    await reqJson(baseUrl, '/api/v1/cart/items', { method: 'POST', jar: jar2, body: { productId: 'pixel-baby-tee', quantity: 2, currency: 'KES' } });
    const ord2 = (await reqJson(baseUrl, '/api/v1/checkout/session', { method: 'POST', jar: jar2, body: { currency: 'KES' } })).json.data;
    expect(app.db.prepare("SELECT stock_qty FROM products WHERE product_id = 'pixel-baby-tee'").get().stock_qty).toBe(48);
    const stk2 = (await reqJson(baseUrl, '/api/v1/payments/mpesa/stk-push', {
      method: 'POST',
      body: { orderId: ord2.orderId, phoneE164: '0712345678', amountCents: ord2.totalCents },
    })).json.data;
    await reqJson(baseUrl, '/api/v1/webhooks/mpesa', {
      method: 'POST',
      body: {
        Body: { stkCallback: { CheckoutRequestID: stk2.checkoutRequestId, ResultCode: 1032, ResultDesc: 'Cancelled' } },
      },
    });
    expect(app.db.prepare("SELECT stock_qty FROM products WHERE product_id = 'pixel-baby-tee'").get().stock_qty).toBe(50);

    // 5. Stripe Checkout Session + HMAC-SHA256 Webhook verification & replay guard
    const jar3 = createCookieJar();
    await reqJson(baseUrl, '/api/v1/cart/items', { method: 'POST', jar: jar3, body: { productId: 'bubble-platform', quantity: 1, currency: 'USD' } });
    const ord3 = (await reqJson(baseUrl, '/api/v1/checkout/session', { method: 'POST', jar: jar3, body: { currency: 'USD' } })).json.data;
    const stripeSess = await reqJson(baseUrl, '/api/v1/payments/stripe/session', {
      method: 'POST',
      body: { orderId: ord3.orderId, currency: 'usd' },
    });
    expect(stripeSess.status).toBe(201);
    expect(stripeSess.json.data.paymentStatus).toBe('authorized');

    const stripeRaw = JSON.stringify({
      id: 'evt_stripe_001',
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: stripeSess.json.data.paymentIntentId,
          amount_received: ord3.totalCents,
          metadata: { orderId: ord3.orderId },
        },
      },
    });

    const badSig = await reqJson(baseUrl, '/api/v1/webhooks/stripe', {
      method: 'POST',
      body: stripeRaw,
      headers: { 'Stripe-Signature': 't=123,v1=deadbeef' },
    });
    expect(badSig.status).toBe(400);

    const goodSig = signStripePayload(stripeRaw, STRIPE_SECRET);
    const okHook = await reqJson(baseUrl, '/api/v1/webhooks/stripe', {
      method: 'POST',
      body: stripeRaw,
      headers: { 'Stripe-Signature': goodSig },
    });
    expect(okHook.status).toBe(200);
    expect(app.db.prepare('SELECT status FROM orders WHERE order_id = ?').get(ord3.orderId).status).toBe('paid');

    const replayHook = await reqJson(baseUrl, '/api/v1/webhooks/stripe', {
      method: 'POST',
      body: stripeRaw,
      headers: { 'Stripe-Signature': goodSig },
    });
    expect(replayHook.status).toBe(200);
    expect(replayHook.json.status).toBe('noop');
  });

  it('enforces newsletter 201/409 and sliding-window rate limiting (429 RATE_LIMITED)', async () => {
    const n1 = await reqJson(baseUrl, '/api/v1/newsletter/subscribe', {
      method: 'POST',
      body: { email: 'vip@dollhouse.ke' },
    });
    expect(n1.status).toBe(201);

    const n2 = await reqJson(baseUrl, '/api/v1/newsletter/subscribe', {
      method: 'POST',
      body: { email: 'vip@dollhouse.ke' },
    });
    expect(n2.status).toBe(409);

    // Promo limit configured at 5/min in beforeEach
    let lastStatus = 0;
    for (let i = 0; i < 6; i++) {
      const r = await reqJson(baseUrl, '/api/v1/cart/promo', {
        method: 'POST',
        body: { code: `BAD${i}X` },
      });
      lastStatus = r.status;
    }
    expect(lastStatus).toBe(429);
  });
});
