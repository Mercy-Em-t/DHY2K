import { test, expect } from '@playwright/test';
import { createAppServer } from '../../server/app.js';

test.describe('Phase 4 Live Backend E2E (useMockApi: false)', () => {
  let appServer;
  let liveUrl;

  test.beforeAll(async () => {
    appServer = createAppServer({ dbPath: ':memory:', serveStatic: true });
    const info = await appServer.listen(0, '127.0.0.1');
    liveUrl = info.url;
  });

  test.afterAll(async () => {
    if (appServer) {
      await appServer.close();
      appServer = null;
    }
  });

  test('full browser journey against live SQLite REST API with HttpOnly cookie persistence & atomic stock decrement', async ({ page }) => {
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      window.DOLLHOUSE_CONFIG = {
        apiBaseUrl: '/api/v1',
        useMockApi: false,
        timeoutMs: 8000,
      };
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(liveUrl, { waitUntil: 'load' });
    await page.waitForLoadState('networkidle').catch(() => {});

    // Verify live mode active and SQLite catalog + playlist hydrated
    expect(await page.evaluate(() => window.DOLLHOUSE_CONFIG.useMockApi)).toBe(false);
    await expect(page.locator('#product-grid .product-card')).toHaveCount(3);
    await expect(page.locator('#playlist-ul [data-track-index]')).toHaveCount(8);

    // Quick Links category filter via live GET /api/v1/products?category=clothing
    await page.locator('[data-category="clothing"]').click();
    await expect(page.locator('#product-grid .product-card')).toHaveCount(2);
    await page.locator('#clear-search-btn').click();
    await expect(page.locator('#product-grid .product-card')).toHaveCount(3);

    // Add Starlet Bag, increment qty to 2, apply Y2KBABE10
    await page.locator('[data-product-id="starlet-bag"]').click();
    await expect(page.locator('#taskbar-cart-count')).toHaveText('1');
    await page.locator('#taskbar-cart-btn').click();
    await page.locator('#cart-items [aria-label^="Increase quantity"]').click();
    await expect(page.locator('#cart-subtotal')).toHaveText('KSh 3,600');
    await page.locator('#promo-input').fill('Y2KBABE10');
    await page.locator('#promo-apply-btn').click();
    await expect(page.locator('#promo-apply-btn')).toHaveText('applied!');
    await expect(page.locator('#cart-total')).toHaveText('KSh 3,240');

    // Reload browser page -> HttpOnly signed guest cookie rehydrates persisted SQLite cart & promo!
    await page.reload({ waitUntil: 'load' });
    await page.waitForLoadState('networkidle').catch(() => {});
    await expect(page.locator('#taskbar-cart-count')).toHaveText('2');
    await page.locator('#taskbar-cart-btn').click();
    await expect(page.locator('#cart-total')).toHaveText('KSh 3,240');
    await expect(page.locator('#promo-applied-pill')).toContainText('Y2KBABE10');

    // Newsletter subscribe 201 then duplicate 409
    await page.locator('#cart-close-btn').click();
    await page.locator('#club-email').fill('live@dollhouse.ke');
    await page.locator('#club-submit-btn').click();
    await expect(page.locator('#club-feedback')).toHaveText('welcome 2 the club!');
    await page.locator('#club-email').fill('live@dollhouse.ke');
    await page.locator('#club-submit-btn').click();
    await expect(page.locator('#club-feedback')).toContainText('already subscribed');

    // Atomic checkout -> 201, clears cart, persists order snapshot, decrements stock 50 -> 48
    await page.locator('#taskbar-cart-btn').click();
    await page.locator('#checkout-btn').click();
    await expect(page.locator('#taskbar-cart-count')).toHaveText('0');
    await expect(page.locator('#toast')).toContainText('ord_');

    const bagStock = appServer.db.prepare("SELECT stock_qty FROM products WHERE product_id = 'starlet-bag'").get().stock_qty;
    expect(bagStock).toBe(48);

    const orderRow = appServer.db.prepare('SELECT * FROM orders LIMIT 1').get();
    expect(orderRow.subtotal_cents).toBe(360000);
    expect(orderRow.discount_cents).toBe(36000);
    expect(orderRow.shipping_cents).toBe(0);
    expect(orderRow.total_cents).toBe(324000);
    expect(orderRow.tax_rate_bps).toBe(1600);

    const orderItem = appServer.db.prepare('SELECT * FROM order_items WHERE order_id = ?').get(orderRow.order_id);
    expect(orderItem.unit_price_cents_snapshot).toBe(180000);
    expect(orderItem.quantity).toBe(2);

    // Ignore the intentional 409 Conflict browser resource log triggered by our duplicate-newsletter test
    const unexpectedConsoleErrors = consoleErrors.filter(
      (msg) => !msg.includes('status of 409 (Conflict)')
    );
    expect(unexpectedConsoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
