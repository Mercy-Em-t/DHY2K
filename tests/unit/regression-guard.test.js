// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { SEED_CATALOG } from '../../src/data/catalog.js';
import { bootstrapDatabase } from '../../db/index.js';
import {
  CURRENCY_CONFIG,
  getProductPriceCents,
  computeCartTotals,
} from '../../src/utils/currency.js';
import {
  SHIPPING_ZONES,
  calculateShippingCents,
  calculateVatSnapshot,
} from '../../server/payments/paymentFSM.js';
import {
  createPlayerState,
  transitionPlayer,
  getPlayerButtonView,
} from '../../src/fsm/playerButtonFSM.js';
import { createAppServer } from '../../server/app.js';

const rootDir = process.cwd();

function listJsFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listJsFiles(full));
    } else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) {
      results.push(full);
    }
  }
  return results;
}

describe('Regression Guard — 5-Ring Blast Radius Protection', () => {
  describe('Ring 1 — Relative ES Module Import Integrity', () => {
    it('resolves every local relative import across apiClient.js, src/, server/, and db/ to an existing file', () => {
      const files = [
        path.resolve(rootDir, 'apiClient.js'),
        ...listJsFiles(path.resolve(rootDir, 'src')),
        ...listJsFiles(path.resolve(rootDir, 'server')),
        ...listJsFiles(path.resolve(rootDir, 'db')),
      ];
      const importRe = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
      const missing = [];

      for (const filePath of files) {
        const content = fs.readFileSync(filePath, 'utf-8');
        let match;
        while ((match = importRe.exec(content)) !== null) {
          const spec = match[1];
          const resolved = path.resolve(path.dirname(filePath), spec);
          if (!fs.existsSync(resolved)) {
            missing.push(`${path.relative(rootDir, filePath)} -> ${spec}`);
          }
        }
      }

      expect(missing).toEqual([]);
    });
  });

  describe('Ring 2 — Catalog, DB Seed, Sitemap, JSON-LD & API Contract Parity', () => {
    it('matches SEED_CATALOG (12 SKUs, 1,629 stock, KES/USD integer cents) 1-for-1 with SQLite db/seed.js', () => {
      const db = bootstrapDatabase(':memory:');
      try {
        const rows = db.prepare('SELECT * FROM products ORDER BY product_id ASC').all();
        expect(rows).toHaveLength(12);
        const totalStock = rows.reduce((sum, r) => sum + r.stock_qty, 0);
        expect(totalStock).toBe(1629);

        const rowById = new Map(rows.map((r) => [r.product_id, r]));
        for (const item of SEED_CATALOG) {
          const row = rowById.get(item.id);
          expect(row, `Missing DB row for ${item.id}`).toBeDefined();
          expect(row.sku).toBe(item.sku);
          expect(row.price_cents).toBe(item.priceCentsKes);
          expect(row.price_cents_usd).toBe(item.priceCentsUsd);
          expect(row.stock_qty).toBe(item.stock);
          expect(row.image_url).toMatch(/^\/assets\/products\/.+\.webp$/);
          const imgDisk = path.resolve(rootDir, row.image_url.replace(/^\/+/, ''));
          expect(fs.existsSync(imgDisk), `Missing product asset ${row.image_url}`).toBe(true);
          expect(fs.statSync(imgDisk).size).toBeGreaterThan(0);
        }

        const tracks = db.prepare('SELECT * FROM playlist_tracks ORDER BY track_number ASC').all();
        expect(tracks).toHaveLength(8);
        for (const t of tracks) {
          expect(t.audio_url).toMatch(/^\/assets\/audio\/\d{2}-.+\.mp3$/);
          const audioDisk = path.resolve(rootDir, t.audio_url.replace(/^\/+/, ''));
          expect(fs.existsSync(audioDisk), `Missing audio asset ${t.audio_url}`).toBe(true);
          expect(fs.statSync(audioDisk).size).toBeGreaterThan(0);
        }

        for (const rel of [
          'assets/og-y2k-card.png',
          'assets/svg/ui_tamagotchi.svg',
          'assets/svg/ui_cd_rom.svg',
          'assets/svg/ui_butterfly.svg',
          'assets/svg/ui_flip_phone.svg',
          'assets/fonts/fredoka-latin.woff2',
          'assets/fonts/fredoka-latin-ext.woff2',
          'assets/fonts/space-grotesk-latin.woff2',
          'assets/fonts/space-grotesk-latin-ext.woff2',
          'assets/fonts/vt323-latin.woff2',
          'assets/fonts/vt323-latin-ext.woff2',
        ]) {
          const disk = path.resolve(rootDir, rel);
          expect(fs.existsSync(disk), `Missing static asset ${rel}`).toBe(true);
          expect(fs.statSync(disk).size).toBeGreaterThan(0);
        }
      } finally {
        db.close();
      }
    });

    it('keeps sitemap.xml and index.html JSON-LD offers synchronized with SEED_CATALOG', () => {
      const sitemap = fs.readFileSync(path.resolve(rootDir, 'sitemap.xml'), 'utf-8');
      for (const item of SEED_CATALOG) {
        if (item.active && item.stock > 0) {
          expect(sitemap, `Missing active SKU ${item.sku} in sitemap.xml`).toContain(`/products/${item.sku}`);
        }
      }

      const html = fs.readFileSync(path.resolve(rootDir, 'index.html'), 'utf-8');
      const ldMatch = html.match(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/i);
      expect(ldMatch).not.toBeNull();
      const ld = JSON.parse(ldMatch[1]);
      const itemList = (ld['@graph'] || []).find((n) => n['@type'] === 'ItemList');
      expect(itemList).toBeDefined();

      const catalogBySku = new Map(SEED_CATALOG.map((p) => [p.sku, p]));
      for (const listItem of itemList.itemListElement) {
        const prod = listItem.item;
        const seed = catalogBySku.get(prod.sku);
        expect(seed, `Unknown JSON-LD SKU ${prod.sku}`).toBeDefined();
        const expectedMajor = (seed.priceCentsKes / 100).toFixed(2);
        expect(prod.offers.price).toBe(expectedMajor);
        expect(prod.offers.priceCurrency).toBe('KES');
      }
    });

    it('preserves all 12 canonical T3 API endpoints in both apiClient.js and server/app.js plus server auth/health routes', () => {
      const apiClientSrc = fs.readFileSync(path.resolve(rootDir, 'apiClient.js'), 'utf-8');
      const serverSrc = fs.readFileSync(path.resolve(rootDir, 'server/app.js'), 'utf-8');

      const sharedT3Routes = [
        '/products',
        '/products/',
        '/cart',
        '/cart/items',
        '/cart/items/',
        '/cart/promo',
        '/newsletter/subscribe',
        '/playlist',
        '/messages/latest',
        '/checkout/session',
      ];

      for (const route of sharedT3Routes) {
        expect(apiClientSrc, `apiClient.js missing ${route}`).toContain(route);
        expect(serverSrc, `server/app.js missing ${route}`).toContain(route);
      }

      // Verify all 12 HTTP method handlers on apiClient.js
      for (const methodName of [
        'getProducts(',
        'getProduct(',
        'getCart(',
        'addCartItem(',
        'updateCartItem(',
        'removeCartItem(',
        'applyPromo(',
        'removePromo(',
        'subscribeNewsletter(',
        'getPlaylist(',
        'getLatestMessage(',
        'createCheckoutSession(',
      ]) {
        expect(apiClientSrc, `apiClient.js missing method ${methodName}`).toContain(methodName);
      }

      // Verify backend-only auth & observability endpoints on server/app.js
      for (const serverRoute of ['/auth/login', '/auth/register', '/auth/logout', '/health/live', '/health/ready']) {
        expect(serverSrc, `server/app.js missing ${serverRoute}`).toContain(serverRoute);
      }
    });
  });

  describe('Ring 3 — Exhaustive Dual-Currency Integer-Cent & Inclusive VAT Invariants', () => {
    it('enforces subtotal - discount + shipping + tax === total across all 12 SKUs, KES/USD, promo & zones', () => {
      for (const item of SEED_CATALOG) {
        for (const currency of ['KES', 'USD']) {
          const unitPriceCents = getProductPriceCents(item, currency);
          const applicableZones = Object.values(SHIPPING_ZONES).filter((z) => z.currency === currency);

          for (const qty of [1, 3]) {
            for (const discountRate of [0, 0.1]) {
              const baseTotals = computeCartTotals({
                items: [{ unitPriceCents, quantity: qty }],
                discountRate,
                shippingCents: 0,
                taxCents: 0,
              });

              for (const zone of applicableZones) {
                const shippingCents = calculateShippingCents({
                  subtotalCents: baseTotals.subtotalCents,
                  discountCents: baseTotals.discountCents,
                  currency,
                  zoneId: zone.id,
                });
                const totals = computeCartTotals({
                  items: [{ unitPriceCents, quantity: qty }],
                  discountRate,
                  shippingCents,
                  taxCents: 0,
                });

                for (const val of Object.values(totals)) {
                  expect(Number.isSafeInteger(val)).toBe(true);
                  expect(val).toBeGreaterThanOrEqual(0);
                }

                expect(totals.subtotalCents - totals.discountCents + totals.shippingCents + totals.taxCents).toBe(
                  totals.totalCents
                );

                // Free-shipping threshold check
                const netAfterDiscount = totals.subtotalCents - totals.discountCents;
                const threshold = CURRENCY_CONFIG[currency].freeShippingThresholdCents;
                if (zone.freeEligible && netAfterDiscount >= threshold) {
                  expect(totals.shippingCents).toBe(0);
                } else {
                  expect(totals.shippingCents).toBe(zone.baseRateCents);
                }

                // Inclusive VAT check
                const vat = calculateVatSnapshot(totals.totalCents, currency);
                if (currency === 'KES') {
                  expect(vat.taxRateBps).toBe(1600);
                  expect(vat.vatIncludedCents).toBe(totals.totalCents - Math.round(totals.totalCents / 1.16));
                } else {
                  expect(vat.taxRateBps).toBe(0);
                  expect(vat.vatIncludedCents).toBe(0);
                }
              }
            }
          }
        }
      }
    });
  });

  describe('Ring 4 — Y2K Theme Tokens, Win98 Chrome & Critical DOM Hooks (Pre-BKL-004 Guard)', () => {
    it('preserves all 9 Y2K brand colors, Win98 classes, reduced-motion CSS, and critical DOM IDs', () => {
      const html = fs.readFileSync(path.resolve(rootDir, 'index.html'), 'utf-8');
      expect(html).not.toContain('cdn.tailwindcss.com');
      expect(html).toContain('./assets/styles.css');
      expect(fs.existsSync(path.resolve(rootDir, 'assets/styles.css'))).toBe(true);
      const cssSources = [html];
      for (const candidate of ['tailwind.config.cjs', 'assets/styles.css', 'src/styles/input.css']) {
        const full = path.resolve(rootDir, candidate);
        if (fs.existsSync(full)) {
          cssSources.push(fs.readFileSync(full, 'utf-8'));
        }
      }
      const combinedStyles = cssSources.join('\n').toLowerCase();

      const palette = [
        '#ff7ec6',
        '#ff4fb3',
        '#b8106e',
        '#ffe4f2',
        '#9fb4ff',
        '#bce3ff',
        '#8ee8f8',
        '#cbb4ff',
        '#fff7a8',
        '#222222',
      ];
      for (const hex of palette) {
        expect(combinedStyles, `Missing Y2K palette token ${hex}`).toContain(hex);
      }

      const selectors = [
        '.win-box',
        '.win-titlebar',
        '.win-btn',
        '.retro-btn',
        '.checker-border',
        '.marquee-track',
        '.taskbar',
        '.dollhouse-sky',
        'prefers-reduced-motion',
      ];
      for (const sel of selectors) {
        expect(combinedStyles, `Missing Win98/Y2K selector or rule ${sel}`).toContain(sel);
      }

      const domIds = [
        'currency-toggle',
        'new-arrivals',
        'cart-modal',
        'info-modal',
        'promo-form',
        'search-input',
        'start-menu',
        'minimized-tray',
        'live-clock',
        'sr-live-region',
      ];
      for (const id of domIds) {
        expect(html, `Missing critical DOM hook id="${id}"`).toContain(`id="${id}"`);
      }
    });
  });

  describe('Ring 5 — Security Headers & Audio FSM Async Error Contract (Pre-BKL-005 Guard)', () => {
    it('returns required security headers on both HTML and API responses', async () => {
      const app = createAppServer({ dbPath: ':memory:' });
      const { url } = await app.listen(0);
      try {
        for (const route of ['/', '/api/v1/health/live']) {
          const res = await fetch(`${url}${route}`);
          expect(res.status).toBe(200);
          expect(res.headers.get('x-content-type-options')).toBe('nosniff');
          expect(res.headers.get('x-frame-options')).toBe('DENY');
          expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
          const csp = res.headers.get('content-security-policy') || '';
          expect(csp).toContain("default-src 'self'");
          expect(csp).toContain("script-src 'self'");
          expect(csp).not.toContain('cdn.tailwindcss.com');
          const scriptSrc = csp.split(';').find((d) => d.trim().startsWith('script-src')) || '';
          expect(scriptSrc).not.toContain('unsafe-inline');
          const styleSrc = csp.split(';').find((d) => d.trim().startsWith('style-src')) || '';
          expect(styleSrc).toContain("'self'");
          expect(styleSrc).not.toContain('unsafe-inline');
          expect(styleSrc).not.toContain('fonts.googleapis.com');
          const fontSrc = csp.split(';').find((d) => d.trim().startsWith('font-src')) || '';
          expect(fontSrc).toContain("'self'");
          expect(fontSrc).not.toContain('fonts.gstatic.com');
        }
      } finally {
        await app.close();
      }
    });

    it('preserves playerButtonFSM paused -> loading -> AUDIO_ERROR ("unavailable") contract', () => {
      const initial = createPlayerState({ status: 'paused', trackIndex: 0, trackCount: 8 });
      const loading = transitionPlayer(initial, { type: 'CLICK', asyncLoad: true });
      expect(loading.state.status).toBe('loading');
      expect(loading.effects).toEqual([{ type: 'LOAD_TRACK', trackIndex: 0 }]);

      const failed = transitionPlayer(loading.state, { type: 'AUDIO_ERROR' });
      expect(failed.state.status).toBe('error');
      const view = getPlayerButtonView(failed.state);
      expect(view.label).toBe('unavailable');
      expect(view.ariaLabel).toBe('Retry audio');
      expect(view.ariaBusy).toBe('false');
    });
  });
});
