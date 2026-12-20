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

test.describe('Phase 1 E2E workflows (T1, T2, T4, T5)', () => {
  test('TC-01 & TC-03: KES default cart add/remove and USD currency toggle', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});

    // Default KES pricing
    await expect(page.locator('#currency-toggle')).toHaveText('KES');
    await expect(page.locator('#product-grid .product-card').first()).toContainText('KSh 1,800');

    // Add Starlet Bag
    const addBtn = page.locator('[data-product-id="starlet-bag"]');
    await addBtn.click();
    await expect(addBtn).toHaveText('added!');
    await expect(page.locator('#taskbar-cart-count')).toHaveText('1');

    // Open Cart Drawer
    await page.locator('#taskbar-cart-btn').click();
    await expect(page.locator('#cart-modal')).toBeVisible();
    await expect(page.locator('#cart-items')).toContainText('starlet bag');
    await expect(page.locator('#cart-subtotal')).toHaveText('KSh 1,800');

    // Switch currency to USD
    await page.locator('#cart-close-btn').click();
    await page.locator('#currency-toggle').click();
    await expect(page.locator('#currency-toggle')).toHaveText('USD');
    await expect(page.locator('#product-grid .product-card').first()).toContainText('$36.00');
    await page.locator('#taskbar-cart-btn').click();
    await expect(page.locator('#cart-subtotal')).toHaveText('$36.00');

    // Remove item -> empty state
    await page.locator('#cart-items [aria-label^="Remove"]').click();
    await expect(page.locator('#taskbar-cart-count')).toHaveText('0');
    await expect(page.locator('#cart-items')).toContainText('your bag is empty!');
    await expect(page.locator('#cart-total')).toHaveText('$0.00');

    await page.screenshot({
      path: path.join(BASELINE_DIR, 'phase1-desktop-1280x720.png'),
      fullPage: true,
    });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('TC-04 & XSS: reveal Y2KBABE10, apply/remove discount, and block XSS payloads', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'load' });

    // Reveal promo
    await page.locator('#msg-ok-btn').click();
    await expect(page.locator('#promo-reveal')).toBeVisible();
    await expect(page.locator('#promo-reveal')).toContainText('Y2KBABE10');

    // Add item and open cart
    await page.locator('[data-product-id="starlet-bag"]').click();
    await page.locator('#taskbar-cart-btn').click();

    // Test XSS in promo code
    await page.locator('#promo-input').fill('<script>window.__xss=1</script>');
    await page.locator('#promo-apply-btn').click();
    await expect(page.locator('#promo-error')).toBeVisible();
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();

    // Apply valid promo code (lowercase + whitespace)
    await page.locator('#promo-input').fill('  y2kbabe10  ');
    await page.locator('#promo-apply-btn').click();
    await expect(page.locator('#promo-apply-btn')).toHaveText('applied!');
    await expect(page.locator('#cart-discount-row')).toBeVisible();
    await expect(page.locator('#cart-subtotal')).toHaveText('KSh 1,800');
    await expect(page.locator('#cart-discount')).toHaveText('-KSh 180');
    await expect(page.locator('#cart-total')).toHaveText('KSh 1,620');

    // Remove promo
    await page.locator('#promo-remove-btn').click();
    await expect(page.locator('#cart-discount-row')).toBeHidden();
    await expect(page.locator('#promo-apply-btn')).toHaveText('apply');
    await expect(page.locator('#cart-total')).toHaveText('KSh 1,800');

    // Test XSS in search bar
    await page.locator('#cart-close-btn').click();
    await page.locator('#search-input').fill('<script>window.__xss=2</script>');
    await page.locator('#search-form button[type="submit"]').click();
    await expect(page.locator('#search-status')).toContainText('no cute matches found');
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('TC-06 & TC-07: audio play/pause toggle and playlist track #03 sync', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'load' });

    const playBtn = page.locator('#play-pause-btn');
    await expect(playBtn).toHaveAttribute('aria-pressed', 'false');
    await playBtn.click();
    await expect(playBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(playBtn).toHaveText('⏸');

    // Select track #03 (internet angel)
    await page.locator('[data-track-index="2"]').click();
    await expect(page.locator('#np-title')).toHaveText('internet angel.mp3');
    await expect(page.locator('#np-artist')).toHaveText('by cyberbabe');
    await expect(playBtn).toHaveAttribute('aria-pressed', 'true');

    // Pause again
    await playBtn.click();
    await expect(playBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(playBtn).toHaveText('▶');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('TC-09, TC-10, TC-11: window minimize/restore/close and Start Menu Escape focus return', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'load' });

    // Minimize new message window -> restore via taskbar chip
    await page.locator('[data-win-min="win-msg"]').click();
    await expect(page.locator('#win-msg')).toHaveClass(/win-minimized/);
    await page.locator('[data-restore-window="new-message"]').click();
    await expect(page.locator('#win-msg')).not.toHaveClass(/win-minimized/);

    // Close new message window
    await page.locator('[data-win-close="win-msg"]').click();
    await expect(page.locator('#win-msg')).toHaveClass(/win-closed/);

    // Toggle Start Menu & Escape returns focus
    const startBtn = page.locator('#start-btn');
    await startBtn.click();
    await expect(startBtn).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#start-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(startBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#start-menu')).toBeHidden();
    await expect(startBtn).toBeFocused();

    // Open Start Menu and restore all windows
    await startBtn.click();
    await page.locator('#start-restore-btn').click();
    await expect(page.locator('#win-msg')).not.toHaveClass(/win-closed/);

    // Open Start Menu and click outside
    await startBtn.click();
    await expect(page.locator('#start-menu')).toBeVisible();
    await page.locator('h1').click();
    await expect(page.locator('#start-menu')).toBeHidden();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('TC-13 & TC-14: newsletter validation/signup and product search + clear reset', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'load' });

    // Invalid newsletter email
    await page.locator('#club-email').fill('invalid-email');
    await page.locator('#club-submit-btn').click();
    await expect(page.locator('#club-feedback')).toHaveText('please enter a valid email');

    // Valid newsletter email
    await page.locator('#club-email').fill('babe@dollhouse.ke');
    await page.locator('#club-submit-btn').click();
    await expect(page.locator('#club-feedback')).toHaveText('welcome 2 the club!');
    await expect(page.locator('#club-submit-btn')).toHaveText('joined!');
    await expect(page.locator('#club-email')).toHaveValue('');

    // Search matching item
    await page.locator('#search-input').fill('starlet');
    await page.locator('#search-form button[type="submit"]').click();
    await expect(page.locator('#search-status')).toContainText('1 cute item found');
    await expect(page.locator('#product-grid .product-card')).toHaveCount(1);

    // Search zero matches + clear search
    await page.locator('#search-input').fill('zzzznonexistent');
    await page.locator('#search-form button[type="submit"]').click();
    await expect(page.locator('#search-status')).toContainText('no cute matches found');
    await page.locator('#clear-search-btn').click();
    await expect(page.locator('#product-grid .product-card')).toHaveCount(3);

    // View all 12 SKUs toggle
    await page.locator('#view-all-btn').click();
    await expect(page.locator('#product-grid .product-card')).toHaveCount(12);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('TC-15: mobile 375x812 and 360x800 zero horizontal overflow and visible tappable taskbar', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);

    for (const vp of [{ width: 375, height: 812 }, { width: 360, height: 800 }]) {
      await page.setViewportSize(vp);
      await page.goto('/', { waitUntil: 'load' });
      await page.waitForLoadState('networkidle').catch(() => {});

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);

      await expect(page.locator('#start-btn')).toBeVisible();
      await expect(page.locator('#taskbar-cart-btn')).toBeVisible();
      await expect(page.locator('#live-clock')).toBeVisible();

      if (vp.width === 375) {
        await page.screenshot({
          path: path.join(BASELINE_DIR, 'phase1-mobile-375x812.png'),
          fullPage: true,
        });
      }
    }

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('TC-16: keyboard focusability and accessible labels across core controls', async ({ page }) => {
    const { consoleErrors, pageErrors } = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'load' });

    const requiredAccessible = [
      '#start-btn',
      '#taskbar-cart-btn',
      '#play-pause-btn',
      '[data-win-min="win-msg"]',
      '[data-win-close="win-msg"]',
      '[data-product-id="starlet-bag"]',
      '#currency-toggle',
    ];

    for (const sel of requiredAccessible) {
      const loc = page.locator(sel);
      await expect(loc).toBeVisible();
      const accessibleName = await loc.evaluate((el) => {
        return (el.getAttribute('aria-label') || el.textContent || '').trim();
      });
      expect(accessibleName.length).toBeGreaterThan(0);
    }

    // Activate Start button via keyboard Enter
    await page.locator('#start-btn').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#start-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#start-menu')).toBeHidden();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
