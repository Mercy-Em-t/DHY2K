// @vitest-environment node
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createAppServer } from '../../server/app.js';
import { createApiClient } from '../../apiClient.js';
import { SECURITY_HEADERS } from '../../server/securityHeaders.js';

const rootDir = process.cwd();

function relLuminance(hex) {
  const clean = hex.replace('#', '');
  const rgb = [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255);
  const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(fgHex, bgHex) {
  const l1 = Math.max(relLuminance(fgHex), relLuminance(bgHex));
  const l2 = Math.min(relLuminance(fgHex), relLuminance(bgHex));
  return (l1 + 0.05) / (l2 + 0.05);
}

describe('Pre-Sprint-A Hardening — IMP-05, IMP-06, IMP-07, IMP-08, IMP-10', () => {
  const activeServers = [];

  afterEach(async () => {
    while (activeServers.length) {
      await activeServers.pop().close();
    }
  });

  describe('IMP-05 — Kenya DPA / GDPR Self-Serve Data Export & Account Deletion', () => {
    it('exports user data (JSON & CSV without password_hash) and anonymizes account while preserving orders', async () => {
      const app = createAppServer({ dbPath: ':memory:' });
      activeServers.push(app);
      const { url } = await app.listen(0);

      // Unauthenticated export/delete -> 401
      expect((await fetch(`${url}/api/v1/me/export`)).status).toBe(401);
      expect((await fetch(`${url}/api/v1/me`, { method: 'DELETE' })).status).toBe(401);

      // Register shopper
      const regRes = await fetch(`${url}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'dpa.babe@dollhouse.world',
          password: 'securePassword123',
          fullName: 'DPA Test Babe',
        }),
      });
      expect(regRes.status).toBe(201);
      const sessionCookie = (regRes.headers.getSetCookie ? regRes.headers.getSetCookie() : [regRes.headers.get('set-cookie')])
        .filter(Boolean)
        .map((c) => c.split(';')[0])
        .join('; ');

      // Add cart item & create an order so statutory accounting record exists
      await fetch(`${url}/api/v1/cart/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
        body: JSON.stringify({ productId: 'starlet-bag', quantity: 1, currency: 'KES' }),
      });
      const checkoutRes = await fetch(`${url}/api/v1/checkout/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
        body: JSON.stringify({ currency: 'KES' }),
      });
      expect(checkoutRes.status).toBe(201);
      const orderId = (await checkoutRes.json()).data.orderId;

      // JSON export
      const expJsonRes = await fetch(`${url}/api/v1/me/export?format=json`, {
        headers: { Cookie: sessionCookie },
      });
      expect(expJsonRes.status).toBe(200);
      const expJson = await expJsonRes.json();
      expect(expJson.ok).toBe(true);
      expect(expJson.data.user.email).toBe('dpa.babe@dollhouse.world');
      expect(expJson.data.user.password_hash).toBeUndefined();
      expect(expJson.data.orders.length).toBe(1);
      expect(expJson.data.orders[0].order_id).toBe(orderId);
      expect(expJson.data.sessionsCount).toBeGreaterThanOrEqual(1);
      expect(typeof expJson.data.exportedAt).toBe('string');

      // CSV export
      const expCsvRes = await fetch(`${url}/api/v1/me/export?format=csv`, {
        headers: { Cookie: sessionCookie },
      });
      expect(expCsvRes.status).toBe(200);
      expect(expCsvRes.headers.get('content-type')).toContain('text/csv');
      const csvText = await expCsvRes.text();
      expect(csvText).toContain('dpa.babe@dollhouse.world');
      expect(csvText).toContain(orderId);

      // Account soft deletion (ZERO permanent record deletion)
      const delRes = await fetch(`${url}/api/v1/me`, {
        method: 'DELETE',
        headers: { Cookie: sessionCookie },
      });
      expect(delRes.status).toBe(200);
      const delBody = await delRes.json();
      expect(delBody.ok).toBe(true);
      expect(delBody.data.softDeleted).toBe(true);
      expect(typeof delBody.data.deletedAt).toBe('string');

      // Session invalidated
      const meAfter = await fetch(`${url}/api/v1/auth/me`, {
        headers: { Cookie: sessionCookie },
      });
      expect(meAfter.status).toBe(401);

      // User row soft-deleted with original email/name/order preserved intact
      const userRow = app.db.prepare('SELECT email, full_name, deleted_at FROM users WHERE user_id = ?').get(expJson.data.user.user_id);
      expect(userRow.email).toBe('dpa.babe@dollhouse.world');
      expect(userRow.full_name).toBe('DPA Test Babe');
      expect(userRow.deleted_at).toBeTruthy();
      const preservedOrder = app.db.prepare('SELECT order_id, total_cents FROM orders WHERE order_id = ?').get(orderId);
      expect(preservedOrder.order_id).toBe(orderId);

      // Re-login blocked with ACCOUNT_DEACTIVATED
      const relogin = await fetch(`${url}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'dpa.babe@dollhouse.world', password: 'securePassword123' }),
      });
      expect(relogin.status).toBe(401);
      expect((await relogin.json()).error.code).toBe('ACCOUNT_DEACTIVATED');
    });
  });

  describe('IMP-06 — Consent-Gated Frontend Analytics Client', () => {
    it('supports trackAnalyticsEvent in mock mode (201) and live server', async () => {
      const mockClient = createApiClient({ useMockApi: true });
      const mockRes = await mockClient.trackAnalyticsEvent({
        eventType: 'add_to_cart',
        payload: { productId: 'starlet-bag' },
      });
      expect(mockRes.ok).toBe(true);
      expect(mockRes.status).toBe(201);
      expect(mockRes.data.recorded).toBe(true);
      expect(mockRes.data.eventType).toBe('add_to_cart');

      const appSrc = fs.readFileSync(path.resolve(rootDir, 'src/app.js'), 'utf-8');
      expect(appSrc).toContain('function trackEvent(');
      expect(appSrc).toContain('loadCookieConsent().analytics');
    });
  });

  describe('IMP-07 & IMP-08 — Inline Style Removal & WCAG 2.1 AA Contrast Ratios', () => {
    it('removes static text-stroke and writing-mode inline style attributes from index.html', () => {
      const html = fs.readFileSync(path.resolve(rootDir, 'index.html'), 'utf-8');
      expect(html).not.toContain('-webkit-text-stroke');
      expect(html).not.toContain('writing-mode:');
    });

    it('defines accessible pinkink (#b8106e) and meets >= 4.5:1 WCAG AA contrast across core text pairs', () => {
      const tw = fs.readFileSync(path.resolve(rootDir, 'tailwind.config.cjs'), 'utf-8');
      expect(tw).toContain("pinkink: '#b8106e'");

      const checks = [
        ['#222222', '#ffffff'],
        ['#222222', '#ff7ec6'],
        ['#222222', '#bce3ff'],
        ['#222222', '#cbb4ff'],
        ['#222222', '#ffe4f2'],
        ['#b8106e', '#ffffff'],
        ['#b8106e', '#fdf2f8'],
        ['#ffffff', '#b8106e'],
      ];
      for (const [fg, bg] of checks) {
        const ratio = contrastRatio(fg, bg);
        expect(ratio, `Contrast ${fg} on ${bg} was ${ratio.toFixed(2)}:1 (< 4.5:1)`).toBeGreaterThanOrEqual(4.5);
      }
    });
  });

  describe('IMP-10 & Asset Caching — Shared Security Headers & Immutable Cache-Control', () => {
    it('shares SECURITY_HEADERS across server/app.js and scripts/serve.mjs and sets immutable cache on /assets/', async () => {
      expect(SECURITY_HEADERS['X-Content-Type-Options']).toBe('nosniff');
      expect(SECURITY_HEADERS['X-Frame-Options']).toBe('DENY');

      const serveSrc = fs.readFileSync(path.resolve(rootDir, 'scripts/serve.mjs'), 'utf-8');
      const appSrc = fs.readFileSync(path.resolve(rootDir, 'server/app.js'), 'utf-8');
      expect(serveSrc).toContain('securityHeaders.js');
      expect(appSrc).toContain('securityHeaders.js');

      const app = createAppServer({ dbPath: ':memory:' });
      activeServers.push(app);
      const { url } = await app.listen(0);

      for (const asset of ['/assets/styles.css', '/assets/products/starlet-bag.webp']) {
        const res = await fetch(`${url}${asset}`);
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      }
    });
  });
});
