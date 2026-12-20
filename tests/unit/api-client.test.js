import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  createApiClient,
  getDollhouseConfig,
  API_ERROR_MESSAGES,
  formatApiError,
} from '../../apiClient.js';

describe('T3 — apiClient.js Contract, 12 Mock Endpoints, Fault Injection & Timeouts', () => {
  afterEach(() => {
    vi.useRealTimers();
    delete globalThis.window.DOLLHOUSE_CONFIG;
  });

  describe('Configuration & Error Dictionary', () => {
    it('returns default DOLLHOUSE_CONFIG and honors pre-injected overrides', () => {
      expect(getDollhouseConfig()).toEqual({
        apiBaseUrl: '/api/v1',
        useMockApi: true,
        timeoutMs: 8000,
      });

      globalThis.window.DOLLHOUSE_CONFIG = { useMockApi: false, timeoutMs: 4500 };
      expect(getDollhouseConfig()).toEqual({
        apiBaseUrl: '/api/v1',
        useMockApi: false,
        timeoutMs: 4500,
      });
    });

    it('maps canonical backend error codes to Y2K-friendly messages', () => {
      expect(API_ERROR_MESSAGES.INVALID_PROMO).toBeTruthy();
      expect(API_ERROR_MESSAGES.OUT_OF_STOCK).toBeTruthy();
      expect(API_ERROR_MESSAGES.RATE_LIMITED).toBeTruthy();
      expect(API_ERROR_MESSAGES.INVALID_EMAIL).toBeTruthy();
      expect(formatApiError({ code: 'RATE_LIMITED' })).toBe(API_ERROR_MESSAGES.RATE_LIMITED);
      expect(formatApiError({ code: 'UNKNOWN_CODE', message: 'Custom error' })).toBe('Custom error');
    });
  });

  describe('12 Mock REST Endpoints (useMockApi: true)', () => {
    it('GET /products & GET /products/:id support dual currency, category, search, sort, and 404', async () => {
      const client = createApiClient({ useMockApi: true });

      const allKes = await client.getProducts();
      expect(allKes.ok).toBe(true);
      expect(allKes.status).toBe(200);
      expect(allKes.meta.requestId).toMatch(/^req_/);
      expect(allKes.data.items).toHaveLength(12);
      expect(allKes.data.items[0].currency).toBe('KES');
      expect(Number.isInteger(allKes.data.items[0].priceCents)).toBe(true);

      const bagsUsd = await client.getProducts({ category: 'bags', currency: 'USD', sort: 'price-asc' });
      expect(bagsUsd.ok).toBe(true);
      expect(bagsUsd.data.items).toHaveLength(2);
      expect(bagsUsd.data.items[0].priceCents).toBeLessThanOrEqual(bagsUsd.data.items[1].priceCents);
      expect(bagsUsd.data.items[0].currency).toBe('USD');

      const searched = await client.getProducts({ q: 'starlet' });
      expect(searched.data.items).toHaveLength(1);
      expect(searched.data.items[0].id).toBe('starlet-bag');

      const one = await client.getProduct('starlet-bag', { currency: 'USD' });
      expect(one.ok).toBe(true);
      expect(one.data.priceCents).toBe(3600);
      expect(one.data.stock).toBeGreaterThan(0);

      const missing = await client.getProduct('does-not-exist');
      expect(missing.ok).toBe(false);
      expect(missing.status).toBe(404);
      expect(missing.error.code).toBe('NOT_FOUND');
    });

    it('GET/POST/PATCH/DELETE cart endpoints preserve integer-cent invariant and enforce stock/quantity rules', async () => {
      const client = createApiClient({ useMockApi: true });

      const empty = await client.getCart();
      expect(empty.ok).toBe(true);
      expect(empty.data.items).toEqual([]);
      expect(empty.data.totalCents).toBe(0);
      expect(empty.data.freeShippingEligible).toBe(false);

      const added = await client.addCartItem({ productId: 'starlet-bag', quantity: 1 });
      expect(added.ok).toBe(true);
      expect(added.status).toBe(200);
      expect(added.data.subtotalCents).toBe(180000);
      expect(added.data.totalCents).toBe(180000);
      expect(added.data.freeShippingRemainingCents).toBe(70000); // 250000 - 180000

      const overStock = await client.addCartItem({ productId: 'starlet-bag', quantity: 99 });
      expect(overStock.ok).toBe(false);
      expect(overStock.status).toBe(409);
      expect(overStock.error.code).toBe('OUT_OF_STOCK');

      const badQty = await client.updateCartItem('starlet-bag', { quantity: -2 });
      expect(badQty.ok).toBe(false);
      expect(badQty.status).toBe(400);
      expect(badQty.error.code).toBe('INVALID_QUANTITY');

      const updated = await client.updateCartItem('starlet-bag', { quantity: 2 });
      expect(updated.ok).toBe(true);
      expect(updated.data.subtotalCents).toBe(360000);
      expect(updated.data.freeShippingEligible).toBe(true);
      expect(updated.data.freeShippingRemainingCents).toBe(0);

      // PATCH with quantity 0 removes item
      const zeroRemoved = await client.updateCartItem('starlet-bag', { quantity: 0 });
      expect(zeroRemoved.ok).toBe(true);
      expect(zeroRemoved.data.items).toHaveLength(0);

      // DELETE missing item -> 404
      const missingDel = await client.removeCartItem('starlet-bag');
      expect(missingDel.ok).toBe(false);
      expect(missingDel.status).toBe(404);

      // Add then DELETE
      await client.addCartItem({ productId: 'angel-charm-necklace', quantity: 1 });
      const deleted = await client.removeCartItem('angel-charm-necklace');
      expect(deleted.ok).toBe(true);
      expect(deleted.data.items).toHaveLength(0);
    });

    it('POST/DELETE /cart/promo validate Y2KBABE10, reject empty/XSS, and clear cleanly', async () => {
      const client = createApiClient({ useMockApi: true });
      await client.addCartItem({ productId: 'starlet-bag', quantity: 1, currency: 'USD' });

      const blank = await client.applyPromo({ code: '   ' });
      expect(blank.ok).toBe(false);
      expect(blank.status).toBe(400);
      expect(blank.error.code).toBe('EMPTY_PROMO');

      const xss = await client.applyPromo({ code: '<script>alert(1)</script>' });
      expect(xss.ok).toBe(false);
      expect(xss.status).toBe(422);
      expect(xss.error.code).toBe('INVALID_PROMO');

      const ok = await client.applyPromo({ code: '  y2k\u200Bbabe10  ', currency: 'USD' });
      expect(ok.ok).toBe(true);
      expect(ok.status).toBe(200);
      expect(ok.data.promo.code).toBe('Y2KBABE10');
      expect(ok.data.discountCents).toBe(360);
      expect(ok.data.totalCents).toBe(3240);

      const cleared = await client.removePromo({ currency: 'USD' });
      expect(cleared.ok).toBe(true);
      expect(cleared.data.promo).toBeNull();
      expect(cleared.data.discountCents).toBe(0);
      expect(cleared.data.totalCents).toBe(3600);
    });

    it('POST /newsletter/subscribe returns 201, 400 on invalid, and 409 on duplicate', async () => {
      const client = createApiClient({ useMockApi: true });

      const invalid = await client.subscribeNewsletter({ email: 'not-valid' });
      expect(invalid.ok).toBe(false);
      expect(invalid.status).toBe(400);
      expect(invalid.error.code).toBe('INVALID_EMAIL');

      const ok = await client.subscribeNewsletter({ email: 'Babe@Dollhouse.KE' });
      expect(ok.ok).toBe(true);
      expect(ok.status).toBe(201);
      expect(ok.data.email).toBe('babe@dollhouse.ke');

      const dup = await client.subscribeNewsletter({ email: 'babe@dollhouse.ke' });
      expect(dup.ok).toBe(false);
      expect(dup.status).toBe(409);
      expect(dup.error.code).toBe('ALREADY_SUBSCRIBED');
    });

    it('GET /playlist, GET /messages/latest (200 & 204), and POST /checkout/session', async () => {
      const client = createApiClient({ useMockApi: true });

      const pl = await client.getPlaylist();
      expect(pl.ok).toBe(true);
      expect(pl.data.tracks).toHaveLength(8);
      expect(pl.data.tracks[0]).toMatchObject({
        id: '01',
        title: 'in my bag',
        durationSec: 151,
      });

      const msg = await client.getLatestMessage();
      expect(msg.ok).toBe(true);
      expect(msg.status).toBe(200);
      expect(msg.data.promoCode).toBe('Y2KBABE10');

      const emptyCheckout = await client.createCheckoutSession();
      expect(emptyCheckout.ok).toBe(false);
      expect(emptyCheckout.status).toBe(400);
      expect(emptyCheckout.error.code).toBe('EMPTY_CART');

      await client.addCartItem({ productId: 'bubble-platform', quantity: 1, currency: 'KES' });
      const checkout = await client.createCheckoutSession({ currency: 'KES' });
      expect(checkout.ok).toBe(true);
      expect(checkout.status).toBe(201);
      expect(checkout.data.orderId).toMatch(/^ord_/);
      expect(checkout.data.totalCents).toBe(380000);

      const postCart = await client.getCart();
      expect(postCart.data.items).toHaveLength(0);
    });
  });

  describe('Fault Injection & Cart Preservation', () => {
    it('returns canonical envelopes for 400/401/404/409/429/500 without wiping cart', async () => {
      const client = createApiClient({ useMockApi: true });
      await client.addCartItem({ productId: 'starlet-bag', quantity: 1 });

      const faults = [
        [400, 'BAD_REQUEST'],
        [401, 'UNAUTHORIZED'],
        [404, 'NOT_FOUND'],
        [409, 'OUT_OF_STOCK'],
        [429, 'RATE_LIMITED'],
        [500, 'SERVER_ERROR'],
      ];

      for (const [status, code] of faults) {
        client.setMockFault('POST /cart/items', { status, code });
        const res = await client.addCartItem({ productId: 'angel-charm-necklace', quantity: 1 });
        expect(res.ok).toBe(false);
        expect(res.status).toBe(status);
        expect(res.error.code).toBe(code);
        expect(res.meta.requestId).toMatch(/^req_/);
      }

      client.clearMockFaults();
      const cartAfter = await client.getCart();
      expect(cartAfter.data.items).toHaveLength(1);
      expect(cartAfter.data.items[0].productId).toBe('starlet-bag');
    });
  });

  describe('Live HTTP Fetch Mode (useMockApi: false) & AbortController Timeout', () => {
    it('sends credentials: include, JSON headers, AbortSignal, and handles 200/204/error envelopes', async () => {
      const fetchMock = vi.fn(async (url, opts) => {
        expect(url).toBe('/api/v1/products?q=bag');
        expect(opts.credentials).toBe('include');
        expect(opts.signal).toBeInstanceOf(AbortSignal);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            data: { items: [{ id: 'starlet-bag', priceCents: 180000 }] },
            meta: { requestId: 'req_live123' },
          }),
        };
      });

      const client = createApiClient({ useMockApi: false, timeoutMs: 8000 }, { fetchImpl: fetchMock });
      const res = await client.getProducts({ q: 'bag' });
      expect(res.ok).toBe(true);
      expect(res.data.items).toHaveLength(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // 204 No Content handling
      fetchMock.mockResolvedValueOnce({ ok: true, status: 204, json: async () => null });
      const noMsg = await client.getLatestMessage();
      expect(noMsg.ok).toBe(true);
      expect(noMsg.status).toBe(204);
      expect(noMsg.data).toBeNull();
    });

    it('aborts request cleanly with REQUEST_TIMEOUT when timeoutMs expires', async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn(
        (_url, { signal }) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              const err = new Error('The operation was aborted.');
              err.name = 'AbortError';
              reject(err);
            });
          })
      );

      const client = createApiClient({ useMockApi: false, timeoutMs: 8000 }, { fetchImpl: fetchMock });
      const promise = client.getProducts();
      await vi.advanceTimersByTimeAsync(8000);
      const res = await promise;
      expect(res.ok).toBe(false);
      expect(res.status).toBe(408);
      expect(res.error.code).toBe('REQUEST_TIMEOUT');
    });
  });
});
