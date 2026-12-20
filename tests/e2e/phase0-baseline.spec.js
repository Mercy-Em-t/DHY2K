import { test, expect } from '@playwright/test';
import { saveE2eScreenshot } from './helpers/screenshots.js';

test.describe('Phase 0 baseline capture', () => {
  test('desktop 1280x720 boots cleanly with zero console/page errors and preserves baseline', async ({ page }) => {
    const consoleErrors = [];
    const pageErrors = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});

    await expect(page).toHaveTitle('dollhouse :: made 4 the internet');
    await expect(page.locator('#live-clock')).not.toHaveText('');
    await expect(page.locator('#new-arrivals')).toBeVisible();

    const productCardsCount = await page.locator('#new-arrivals .product-card').count();
    expect(productCardsCount).toBeGreaterThan(0);

    await saveE2eScreenshot(page, 'desktop-1280x720.png', { fullPage: true });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('mobile 375x812 boots cleanly with zero console/page errors, checks overflow, and preserves baseline', async ({ page }) => {
    const consoleErrors = [];
    const pageErrors = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});

    await expect(page).toHaveTitle('dollhouse :: made 4 the internet');
    await expect(page.locator('#live-clock')).not.toHaveText('');
    await expect(page.locator('#new-arrivals')).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));

    await saveE2eScreenshot(page, 'mobile-375x812.png', { fullPage: true });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
  });
});
