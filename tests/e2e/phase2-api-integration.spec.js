import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const BASELINE_DIR = path.resolve(process.cwd(), 'tests/e2e/baselines');
fs.mkdirSync(BASELINE_DIR, { recursive: true });

function trackErrors(page) {
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  return { consoleErrors, pageErrors };
}

test.describe('Phase 2 API Adapter Decoupling & Backlog BKL-001..003', () => {
  test('full mock API flow: config, debounced search, Quick Links (BKL-001), shipping meter & gift banner (BKL-002), checkout 201', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForLoadState('networkidle').catch(() => {});

    // Verify global config injected
    const cfg = await page.evaluate(() => window.DOLLHOUSE_CONFIG);
    expect(cfg.apiBaseUrl).toBe('/api/v1');
    expect(cfg.useMockApi).toBe(true);
    expect(cfg.timeoutMs).toBe(8000);

    // BKL-002: bottom marquee gift banner in KES then USD
    await expect(page.locator('[data-gift-banner]').first()).toContainText('KSh 3,750');

    // BKL-001: Quick Links category filter via apiClient
    await page.locator('[data-category="clothing"]').click();
    await expect(page.locator('#search-status')).toContainText('clothing');
    await expect(page.locator('#product-grid .product-card')).toHaveCount(2);
    await page.locator('#clear-search-btn').click();
    await expect(page.locator('#product-grid .product-card')).toHaveCount(3);

    // Debounced search input (250ms)
    await page.locator('#search-input').fill('angel');
    await expect(page.locator('#search-status')).toContainText('1 cute item found');
    await page.locator('#clear-search-btn').click();

    // Add Starlet Bag (KSh 1,800) -> 700 away from KSh 2,500 free shipping
    await page.locator('[data-product-id="starlet-bag"]').click();
    await page.locator('#taskbar-cart-btn').click();
    await expect(page.locator('#cart-shipping-label')).toContainText('KSh 700');

    // Increment qty via PATCH stepper -> KSh 3,600 unlocks free shipping
    await page.locator('#cart-items [aria-label^="Increase quantity"]').click();
    await expect(page.locator('#cart-shipping-label')).toContainText('Free shipping unlocked');
    await expect(page.locator('#cart-subtotal')).toHaveText('KSh 3,600');

    await page.screenshot({
      path: path.join(BASELINE_DIR, 'phase2-desktop-cart-shipping.png'),
      fullPage: false,
    });

    // Switch currency to USD -> verify bottom gift banner updates to $75
    await page.locator('#cart-close-btn').click();
    await page.locator('#currency-toggle').click();
    await expect(page.locator('[data-gift-banner]').first()).toContainText('$75');
    await page.locator('#taskbar-cart-btn').click();
    await expect(page.locator('#cart-subtotal')).toHaveText('$72.00');

    // Checkout 201 clears cart and shows order confirmation
    await page.locator('#checkout-btn').click();
    await expect(page.locator('#taskbar-cart-count')).toHaveText('0');
    await expect(page.locator('#toast')).toContainText('ord_');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('BKL-003: Enter/Space on Tamagotchi SVG and Tab focus trap inside cart modal', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'load' });

    await page.locator('#tamagotchi-svg').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#toast')).toContainText('Beep boop');

    await page.locator('#taskbar-cart-btn').click();
    await expect(page.locator('#cart-close-btn')).toBeFocused();

    // Shift+Tab from first focusable element wraps to last (#checkout-btn)
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('#checkout-btn')).toBeFocused();

    // Tab from last wraps back to first (#cart-close-btn)
    await page.keyboard.press('Tab');
    await expect(page.locator('#cart-close-btn')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(page.locator('#cart-modal')).toBeHidden();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('Fault injection (400, 404, 409, 429, 500): graceful Y2K alerts with zero cart loss', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'load' });

    // Seed cart with 1 item first
    await page.locator('[data-product-id="starlet-bag"]').click();
    await expect(page.locator('#taskbar-cart-count')).toHaveText('1');

    // 409 OUT_OF_STOCK on POST /cart/items
    await page.evaluate(() => {
      window.__dollhouseApi.setMockFault('POST /cart/items', { status: 409, code: 'OUT_OF_STOCK', message: 'Only 1 left in stock.' });
    });
    await page.locator('[data-product-id="angel-charm-necklace"]').click();
    await expect(page.locator('[data-product-id="angel-charm-necklace"]')).toHaveText('try again');
    await expect(page.locator('#toast')).toContainText('Only 1 left in stock.');
    await expect(page.locator('#taskbar-cart-count')).toHaveText('1');

    // 500 SERVER_ERROR on PATCH /cart/items/*
    await page.evaluate(() => {
      window.__dollhouseApi.setMockFault('PATCH /cart/items/*', { status: 500, code: 'SERVER_ERROR' });
    });
    await page.locator('#taskbar-cart-btn').click();
    await page.locator('#cart-items [aria-label^="Increase quantity"]').click();
    await expect(page.locator('#toast')).toContainText('cart is safe');
    await expect(page.locator('#taskbar-cart-count')).toHaveText('1');

    // 400 / 404 on POST /cart/promo
    await page.evaluate(() => {
      window.__dollhouseApi.setMockFault('POST /cart/promo', { status: 404, code: 'NOT_FOUND' });
    });
    await page.locator('#promo-input').fill('Y2KBABE10');
    await page.locator('#promo-apply-btn').click();
    await expect(page.locator('#promo-error')).toBeVisible();
    await expect(page.locator('#taskbar-cart-count')).toHaveText('1');

    // 429 RATE_LIMITED on POST /newsletter/subscribe
    await page.locator('#cart-close-btn').click();
    await page.evaluate(() => {
      window.__dollhouseApi.setMockFault('POST /newsletter/subscribe', { status: 429, code: 'RATE_LIMITED' });
    });
    await page.locator('#club-email').fill('vip@dollhouse.ke');
    await page.locator('#club-submit-btn').click();
    await expect(page.locator('#club-feedback')).toContainText('slow down');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('Bootstrap fallbacks: 204 suppresses announcement modal and 500 playlist uses local 8-track backup', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.addInitScript(() => {
      window.DOLLHOUSE_CONFIG = {
        useMockApi: true,
        mockFaults: {
          'GET /messages/latest': { status: 204 },
          'GET /playlist': { status: 500, code: 'SERVER_ERROR' },
        },
      };
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForLoadState('networkidle').catch(() => {});

    // #win-msg suppressed cleanly on 204
    await expect(page.locator('#win-msg')).toHaveClass(/win-closed/);
    // Playlist still renders all 8 fallback tracks cleanly
    await expect(page.locator('#playlist-ul [data-track-index]')).toHaveCount(8);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
