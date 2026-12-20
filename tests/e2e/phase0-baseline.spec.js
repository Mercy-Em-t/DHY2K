import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const BASELINE_DIR = path.resolve(process.cwd(), 'tests/e2e/baselines');
fs.mkdirSync(BASELINE_DIR, { recursive: true });

test.describe('Phase 0 baseline capture', () => {
  test('desktop 1280x720 boots cleanly with zero console/page errors and saves baseline', async ({ page }) => {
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
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForLoadState('networkidle').catch(() => {});

    await expect(page).toHaveTitle('dollhouse :: made 4 the internet');
    await expect(page.locator('#live-clock')).not.toHaveText('');
    await expect(page.locator('#new-arrivals')).toBeVisible();

    const productCardsCount = await page.locator('#new-arrivals .product-card, #new-arrivals article, #new-arrivals button').count();
    console.log(`Desktop #new-arrivals interactive/card count: ${productCardsCount}`);
    expect(productCardsCount).toBeGreaterThan(0);

    await page.screenshot({
      path: path.join(BASELINE_DIR, 'desktop-1280x720.png'),
      fullPage: true,
    });

    console.log(`Desktop consoleErrors=${consoleErrors.length}, pageErrors=${pageErrors.length}`);
    if (consoleErrors.length) console.log('Desktop consoleErrors:', consoleErrors);
    if (pageErrors.length) console.log('Desktop pageErrors:', pageErrors);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('mobile 375x812 boots cleanly with zero console/page errors, checks overflow, and saves baseline', async ({ page }) => {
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
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForLoadState('networkidle').catch(() => {});

    await expect(page).toHaveTitle('dollhouse :: made 4 the internet');
    await expect(page.locator('#live-clock')).not.toHaveText('');
    await expect(page.locator('#new-arrivals')).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      bodyScrollWidth: document.body.scrollWidth,
    }));
    console.log(`Mobile overflow check: scrollWidth=${overflow.scrollWidth}, bodyScrollWidth=${overflow.bodyScrollWidth}, innerWidth=${overflow.innerWidth}`);

    await page.screenshot({
      path: path.join(BASELINE_DIR, 'mobile-375x812.png'),
      fullPage: true,
    });

    console.log(`Mobile consoleErrors=${consoleErrors.length}, pageErrors=${pageErrors.length}`);
    if (consoleErrors.length) console.log('Mobile consoleErrors:', consoleErrors);
    if (pageErrors.length) console.log('Mobile pageErrors:', pageErrors);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
  });
});
