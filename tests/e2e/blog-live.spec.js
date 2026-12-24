import { test, expect } from '@playwright/test';
import { createAppServer } from '../../server/app.js';

test.describe('DB-Backed Blog & Streamlined Storefront Live E2E (enforceCsrf: true)', () => {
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

  test('removes MP3/Community widgets, expands New Arrivals to 4 cols, and serves shoppable blog posts', async ({ page }) => {
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});

    // Removed sections are gone
    await expect(page.locator('#win-player')).toHaveCount(0);
    await expect(page.locator('#win-playlist')).toHaveCount(0);
    await expect(page.locator('#community-vibes')).toHaveCount(0);

    // Full-width New Arrivals displays 4 featured products
    await expect(page.locator('#product-grid .product-card')).toHaveCount(4);

    // Hydrated DB blog links open #blog-modal with shoppable featured pieces
    await expect(page.locator('#blog-list button')).toHaveCount(3);
    await page.locator('#blog-list button').first().click();
    await expect(page.locator('#blog-modal')).toBeVisible();
    await expect(page.locator('#blog-modal-body')).toContainText('Shop featured pieces');

    // Add featured piece directly from blog post into cart
    await page.locator('[data-blog-add-product]').first().click();
    await expect(page.locator('#taskbar-cart-count')).toHaveText('1');

    // Switch tab inside blog reader & close via Escape
    await page.locator('#blog-modal-tabs button').nth(1).click();
    await expect(page.locator('#blog-modal-body h3')).not.toBeEmpty();
    await page.keyboard.press('Escape');
    await expect(page.locator('#blog-modal')).toBeHidden();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('admin can publish a new blog post via CSRF-protected POST /api/v1/blog and it persists across reload', async ({ page }) => {
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});

    // Register user via UI, then promote to admin in SQLite
    await page.locator('#sign-in-btn').click();
    await page.locator('#auth-tab-register').click();
    await page.locator('#auth-reg-name').fill('Editor Admin');
    await page.locator('#auth-reg-email').fill('editor@dollhouse.world');
    await page.locator('#auth-reg-password').fill('AdminPass123');
    await page.locator('#auth-reg-submit').click();
    await expect(page.locator('#auth-profile-view')).toBeVisible();
    appServer.db.prepare("UPDATE users SET role = 'admin' WHERE email = 'editor@dollhouse.world'").run();
    await page.keyboard.press('Escape');

    // Reload so session restores with role === 'admin'
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});

    await page.locator('#blog-open-all-btn').click();
    await expect(page.locator('#blog-modal')).toBeVisible();
    await expect(page.locator('#blog-admin-new-btn')).toBeVisible();

    await page.locator('#blog-admin-new-btn').click();
    await page.locator('#blog-admin-title').fill('nairobi weekend edit');
    await page.locator('#blog-admin-category').selectOption('drops');
    await page.locator('#blog-admin-excerpt').fill('Our top Y2K picks for sunny Nairobi weekends.');
    await page.locator('#blog-admin-body').fill('First paragraph of our live DB-published post.\n\nSecond paragraph persisted in SQLite.');
    await page.locator('#blog-admin-submit').click();

    await expect(page.locator('#blog-modal-body h3')).toHaveText('nairobi weekend edit');
    await page.keyboard.press('Escape');

    // Reload and verify post persisted in SQLite and appears in #win-blog
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
    await expect(page.locator('#blog-list button')).toHaveCount(4);
    await expect(page.locator('#blog-list')).toContainText('nairobi weekend edit');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
