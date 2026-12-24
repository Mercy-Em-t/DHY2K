import { test, expect } from '@playwright/test';
import { createAppServer } from '../../server/app.js';

test.describe('Live Checkout & Cart Drawer Battle-Test (dynamic /runtime-config.js + CSRF)', () => {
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

  test('empty cart click on checkout shows toast and keeps modal closed', async ({ page }) => {
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});

    await page.locator('#taskbar-cart-btn').click();
    await expect(page.locator('#cart-modal')).toBeVisible();
    await page.locator('#checkout-btn').click();

    await expect(page.locator('#toast')).toContainText('Add something cute first!');
    await expect(page.locator('#checkout-modal')).toBeHidden();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('KES flow: currency-filtered zones, shipping estimate, promo breakdown, invalid phone guard, valid M-PESA STK', async ({ page }) => {
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});

    await page.locator('button[data-product-id="starlet-bag"]').first().click();
    await expect(page.locator('#taskbar-cart-count')).toHaveText('1');
    await page.locator('#taskbar-cart-btn').click();

    // Only KES shipping options should be rendered
    const kesOptionValues = await page.locator('#cart-shipping-zone option').evaluateAll((opts) => opts.map((o) => o.value));
    expect(kesOptionValues).toEqual(['ZONE_NRB_STD', 'ZONE_NRB_SAME_DAY', 'ZONE_KE_REGIONAL']);

    await expect(page.locator('#cart-shipping-estimate')).toHaveText('Est. shipping: KSh 250');
    await page.locator('#cart-shipping-zone').selectOption('ZONE_NRB_SAME_DAY');
    await expect(page.locator('#cart-shipping-estimate')).toHaveText('Est. shipping: KSh 400');

    // Apply Y2KBABE10 (-KSh 180)
    await page.locator('#promo-input').fill('Y2KBABE10');
    await page.locator('#promo-apply-btn').click();
    await expect(page.locator('#cart-discount')).toHaveText('-KSh 180');
    await expect(page.locator('#cart-total')).toHaveText('KSh 1,620');

    // Checkout opens itemized #checkout-modal (1800 - 180 + 400 = KSh 2,020)
    await page.locator('#checkout-btn').click();
    await expect(page.locator('#checkout-modal')).toBeVisible();
    await expect(page.locator('#checkout-breakdown')).toContainText('Subtotal');
    await expect(page.locator('#checkout-breakdown')).toContainText('KSh 1,800');
    await expect(page.locator('#checkout-breakdown')).toContainText('Discount');
    await expect(page.locator('#checkout-breakdown')).toContainText('KSh 180');
    await expect(page.locator('#checkout-breakdown')).toContainText('Shipping');
    await expect(page.locator('#checkout-breakdown')).toContainText('KSh 400');
    await expect(page.locator('#checkout-order-total')).toHaveText('KSh 2,020');
    await expect(page.locator('#checkout-order-meta')).toContainText('Incl. 16% VAT');

    // Invalid phone -> inline red #mpesa-phone-err, NOT status box
    await page.locator('#mpesa-phone-input').fill('123');
    await page.locator('#mpesa-submit-btn').click();
    await expect(page.locator('#mpesa-phone-err')).toBeVisible();
    await expect(page.locator('#mpesa-phone-err')).toContainText('valid Kenyan M-PESA');
    await expect(page.locator('#payment-status-box')).toBeHidden();

    // Valid formatted Kenyan phone -> STK Push
    await page.locator('#mpesa-phone-input').fill('0712 345 678');
    await expect(page.locator('#mpesa-phone-err')).toBeHidden();
    await page.locator('#mpesa-submit-btn').click();
    await expect(page.locator('#payment-status-box')).toContainText('ws_CO_');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('USD flow: auto-switches to USD zones, prevents KES leakage, disables M-PESA, completes Stripe session', async ({ page }) => {
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});

    await page.locator('#currency-toggle').click();
    await expect(page.locator('#currency-toggle')).toHaveText('USD');

    const usdOptionValues = await page.locator('#cart-shipping-zone option').evaluateAll((opts) => opts.map((o) => o.value));
    expect(usdOptionValues).toEqual(['ZONE_INTL_STD', 'ZONE_INTL_EXP']);

    await page.locator('button[data-product-id="starlet-bag"]').first().click();
    await expect(page.locator('#taskbar-cart-count')).toHaveText('1');
    await page.locator('#taskbar-cart-btn').click();
    await expect(page.locator('#cart-shipping-estimate')).toHaveText('Est. shipping: $25.00');

    await page.locator('#checkout-btn').click();
    await expect(page.locator('#checkout-modal')).toBeVisible();
    await expect(page.locator('#checkout-order-total')).toHaveText('$61.00');
    await expect(page.locator('#checkout-order-meta')).toContainText('Export 0% VAT');

    // M-PESA must be blocked for USD orders
    await expect(page.locator('#mpesa-currency-note')).toBeVisible();
    await expect(page.locator('#mpesa-submit-btn')).toBeDisabled();

    // Stripe succeeds
    await page.locator('#stripe-pay-btn').click();
    await expect(page.locator('#payment-status-box')).toContainText('pi_');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('stale dh_csrf cookie recovers transparently on add to cart with zero CSRF error toast', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});

    // Simulate an unrefreshed browser tab holding a stale dh_csrf cookie from an earlier server secret
    await page.evaluate(() => {
      document.cookie = 'dh_csrf=stale_invalid_token.deadbeef; Path=/; SameSite=Lax';
    });

    const addBtn = page.locator('button[data-product-id="starlet-bag"]').first();
    await addBtn.click();
    await expect(addBtn).toHaveText('added!');
    await expect(page.locator('#taskbar-cart-count')).toHaveText('1');
    await expect(page.locator('#toast')).not.toContainText('Invalid or missing CSRF token');
    expect(pageErrors).toEqual([]);
  });
});
