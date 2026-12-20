import { test, expect } from '@playwright/test';
import { createAppServer } from '../../server/app.js';

test.describe('Auth Modal Live E2E Battle Test (NO mock override — real SQLite + Argon2id + Soft Delete)', () => {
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

  test('validates fields, toggles password visibility, blocks XSS, persists session, merges cart, and soft-deletes in 2 steps', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});

    // Prove /runtime-config.js auto-configured live mode (useMockApi: false)
    const useMock = await page.evaluate(() => window.DOLLHOUSE_CONFIG?.useMockApi);
    expect(useMock).toBe(false);

    // 1. Open modal & test client-side validation errors (matching user screenshots!)
    await page.locator('#sign-in-btn').click();
    await expect(page.locator('#auth-modal')).toBeVisible();
    await page.locator('#auth-tab-register').click();

    await page.locator('#auth-reg-name').fill('MERCY');
    await page.locator('#auth-reg-email').fill('MEM');
    await page.locator('#auth-reg-password').fill('..');
    await page.locator('#auth-reg-submit').click();

    await expect(page.locator('#auth-reg-email-err')).toHaveText('please enter a valid email');
    await expect(page.locator('#auth-reg-password-err')).toHaveText('Password must be at least 6 characters.');

    // Blank spaces password blocked clearly
    await page.locator('#auth-reg-email').fill('mercy.bt@dollhouse.world');
    await page.locator('#auth-reg-password').fill('      ');
    await page.locator('#auth-reg-submit').click();
    await expect(page.locator('#auth-reg-password-err')).toContainText('blank spaces');

    // 2. Show/Hide password toggle
    const pwInput = page.locator('#auth-reg-password');
    await expect(pwInput).toHaveAttribute('type', 'password');
    await page.locator('#toggle-reg-pw').click();
    await expect(pwInput).toHaveAttribute('type', 'text');
    await page.locator('#toggle-reg-pw').click();
    await expect(pwInput).toHaveAttribute('type', 'password');

    // 3. Valid registration with XSS literal in fullName
    await page.locator('#auth-reg-name').fill('<b>Mercy</b>');
    await page.locator('#auth-reg-password').fill('Y2kStrongPw!');
    await page.locator('#auth-reg-submit').click();

    await expect(page.locator('#auth-profile-view')).toBeVisible();
    await expect(page.locator('#auth-profile-name')).toHaveText('<b>Mercy</b>');
    // Confirm NO <b> element was injected into DOM
    const injectedCount = await page.locator('#auth-profile-name b').count();
    expect(injectedCount).toBe(0);
    // Confirm password input was scrubbed
    await expect(pwInput).toHaveValue('');

    // Reload preserves signed-in state via HttpOnly cookie
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
    await expect(page.locator('#sign-in-btn')).toContainText('account (<b>Mercy</b>)');

    // 4. Sign out -> duplicate register -> 409 exact message -> wrong password -> 401 exact message
    await page.locator('#sign-in-btn').click();
    await page.locator('#auth-logout-btn').click();
    await expect(page.locator('#sign-in-btn')).toHaveText('sign in');

    await page.locator('#auth-tab-register').click();
    await page.locator('#auth-reg-name').fill('Mercy Dup');
    await page.locator('#auth-reg-email').fill('mercy.bt@dollhouse.world');
    await page.locator('#auth-reg-password').fill('AnotherPw123');
    await page.locator('#auth-reg-submit').click();
    await expect(page.locator('#auth-error')).toHaveText('An account with this email already exists.');

    await page.locator('#auth-tab-login').click();
    await page.locator('#auth-login-email').fill('mercy.bt@dollhouse.world');
    await page.locator('#auth-login-password').fill('WrongPw999');
    await page.locator('#auth-login-submit').click();
    await expect(page.locator('#auth-error')).toHaveText('Invalid email or password.');

    // 5. Add guest cart item -> sign in -> cart merges -> 2-step soft delete
    await page.keyboard.press('Escape');
    await page.locator('button[data-product-id="starlet-bag"]').first().click();
    await expect(page.locator('#taskbar-cart-count')).toHaveText('1');

    await page.locator('#sign-in-btn').click();
    await page.locator('#auth-login-email').fill('mercy.bt@dollhouse.world');
    await page.locator('#auth-login-password').fill('Y2kStrongPw!');
    await page.locator('#auth-login-submit').click();
    await expect(page.locator('#auth-profile-view')).toBeVisible();
    await expect(page.locator('#taskbar-cart-count')).toHaveText('1');

    // Step 1: Click Deactivate -> Cancel keeps account active
    await page.locator('#dpa-delete-btn').click();
    await expect(page.locator('#dpa-delete-confirm-box')).toBeVisible();
    await page.locator('#dpa-delete-cancel-btn').click();
    await expect(page.locator('#dpa-delete-confirm-box')).toBeHidden();
    await expect(page.locator('#auth-profile-view')).toBeVisible();

    // Step 2: Click Deactivate -> Confirm Deactivate soft-deletes & preserves DB record
    await page.locator('#dpa-delete-btn').click();
    await page.locator('#dpa-delete-confirm-btn').click();
    await expect(page.locator('#sign-in-btn')).toHaveText('sign in');

    const dbUser = appServer.db.prepare("SELECT email, full_name, deleted_at FROM users WHERE email = 'mercy.bt@dollhouse.world'").get();
    expect(dbUser).toBeDefined();
    expect(dbUser.deleted_at).toBeTruthy();
    expect(dbUser.full_name).toBe('<b>Mercy</b>');

    // Subsequent login shows clear deactivated message
    await page.locator('#auth-login-email').fill('mercy.bt@dollhouse.world');
    await page.locator('#auth-login-password').fill('Y2kStrongPw!');
    await page.locator('#auth-login-submit').click();
    await expect(page.locator('#auth-error')).toHaveText('This account has been deactivated.');

    expect(pageErrors).toEqual([]);
  });
});
