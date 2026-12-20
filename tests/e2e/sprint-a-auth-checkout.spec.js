import { test, expect } from '@playwright/test';
import { createAppServer } from '../../server/app.js';

test.describe('Sprint A Live E2E — IMP-04 (CSRF), IMP-01 (Auth & Checkout Modals), IMP-02 (Payments)', () => {
  let appServer;
  let baseUrl;

  test.beforeEach(async () => {
    appServer = createAppServer({ dbPath: ':memory:', enforceCsrf: true });
    const started = await appServer.listen(0);
    baseUrl = started.url;
  });

  test.afterEach(async () => {
    if (appServer) {
      await appServer.close();
      appServer = null;
    }
  });

  test('completes full Auth (register + DPA export), CSRF-protected cart checkout, M-PESA STK Push, and Stripe USD flow', async ({ page }) => {
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      window.DOLLHOUSE_CONFIG = { apiBaseUrl: '/api/v1', useMockApi: false, timeoutMs: 8000 };
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
    await expect(page.locator('#new-arrivals')).toBeVisible();

    // 1. Register via #auth-modal (proves automatic CSRF token works with enforceCsrf: true!)
    await page.locator('#sign-in-btn').click();
    await expect(page.locator('#auth-modal')).toBeVisible();
    await page.locator('#auth-tab-register').click();
    await page.locator('#auth-reg-name').fill('Mercy Tester');
    await page.locator('#auth-reg-email').fill('mercy.sprinta@dollhouse.world');
    await page.locator('#auth-reg-password').fill('y2kPassword123');
    await page.locator('#auth-reg-submit').click();

    await expect(page.locator('#auth-profile-view')).toBeVisible();
    await expect(page.locator('#auth-profile-email')).toHaveText('mercy.sprinta@dollhouse.world');
    await expect(page.locator('#sign-in-btn')).toContainText('account (Mercy)');

    // Export DPA JSON from profile modal
    await page.locator('#dpa-export-btn').click();
    await expect(page.locator('#dpa-export-preview')).toContainText('mercy.sprinta@dollhouse.world');
    await page.keyboard.press('Escape');
    await expect(page.locator('#auth-modal')).toBeHidden();

    // 2. KES checkout + M-PESA STK Push via #checkout-modal
    await page.locator('button[data-product-id="starlet-bag"]').first().click();
    await expect(page.locator('#taskbar-cart-count')).toHaveText('1');
    await page.locator('#taskbar-cart-btn').click();
    await page.locator('#cart-shipping-zone').selectOption('ZONE_NRB_SAME_DAY');
    await page.locator('#checkout-btn').click();

    await expect(page.locator('#checkout-modal')).toBeVisible();
    await expect(page.locator('#checkout-order-id')).toContainText('ord_');
    await expect(page.locator('#checkout-order-meta')).toContainText('Incl. 16% VAT');

    await page.locator('#mpesa-phone-input').fill('0712345678');
    await page.locator('#mpesa-submit-btn').click();
    await expect(page.locator('#payment-status-box')).toContainText('ws_CO_');
    await page.locator('#checkout-modal-close').click();
    await expect(page.locator('#checkout-modal')).toBeHidden();

    // 3. Switch to USD, checkout, and trigger Stripe Checkout Session
    await page.locator('#currency-toggle').click();
    await expect(page.locator('#currency-toggle')).toHaveText('USD');
    await page.locator('button[data-product-id="starlet-bag"]').first().click();
    await expect(page.locator('#taskbar-cart-count')).toHaveText('1');
    await page.locator('#taskbar-cart-btn').click();
    await page.locator('#cart-shipping-zone').selectOption('ZONE_INTL_STD');
    await page.locator('#checkout-btn').click();

    await expect(page.locator('#checkout-modal')).toBeVisible();
    await expect(page.locator('#checkout-order-meta')).toContainText('Export 0% VAT');
    await page.locator('#stripe-pay-btn').click();
    await expect(page.locator('#payment-status-box')).toContainText('pi_');
    await expect(page.locator('#payment-status-box')).toContainText('checkout.stripe.test');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
