import { test, expect } from '@playwright/test';
import { saveE2eScreenshot } from './helpers/screenshots.js';
import { createAppServer } from '../../server/app.js';

async function loadHome(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  await expect(page.locator('#new-arrivals')).toBeVisible();
}

test.describe('Phase 7 — VVT, USR-001 Mobile Header, BKL-006 Legal Modals & WCAG AA', () => {
  test('USR-001: mobile header is compact with all 6 nav items on a single row at 375x812 and 360x800', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    for (const vp of [
      { width: 375, height: 812, shot: 'phase7-mobile-375x812.png' },
      { width: 360, height: 800, shot: 'phase7-mobile-360x800.png' },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await loadHome(page);

      // Zero horizontal overflow
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);

      // All 6 nav links sit on ONE horizontal row (zero orphan wrap)
      const metrics = await page.evaluate(() => {
        const header = document.querySelector('header');
        const links = Array.from(document.querySelectorAll('header nav a'));
        const ys = links.map((a) => Math.round(a.getBoundingClientRect().top));
        const rects = links.map((a) => a.getBoundingClientRect());
        const navRect = document.querySelector('header nav').getBoundingClientRect();
        return {
          headerHeight: Math.round(header.getBoundingClientRect().height),
          count: links.length,
          ySpread: Math.max(...ys) - Math.min(...ys),
          anyClippedRight: rects.some((r) => r.right > navRect.right + 2),
        };
      });

      expect(metrics.count).toBe(6);
      expect(metrics.ySpread).toBeLessThanOrEqual(4);
      expect(metrics.anyClippedRight).toBe(false);
      expect(metrics.headerHeight).toBeLessThanOrEqual(195);

      await saveE2eScreenshot(page, vp.shot, { fullPage: false });
    }

    // Desktop 1440x900 baseline & single-row check
    await page.setViewportSize({ width: 1440, height: 900 });
    await loadHome(page);
    const desktopOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(desktopOverflow.scrollWidth).toBeLessThanOrEqual(desktopOverflow.clientWidth);
    await saveE2eScreenshot(page, 'phase7-desktop-1440x900.png', { fullPage: false });

    expect(errors).toEqual([]);
  });

  test('BKL-006: Footer help/legal links open #info-modal, persist Cookie Preferences, and close on Escape', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 720 });
    await loadHome(page);

    // FAQ
    const faqLink = page.locator('footer a[data-info-doc="faq"]');
    await faqLink.click();
    const modal = page.locator('#info-modal');
    await expect(modal).toBeVisible();
    await expect(page.locator('#info-modal-title')).toHaveText('help_center_faq.hlp');
    await expect(page.locator('#info-modal-body')).toContainText('Y2KBABE10');

    // Escape closes and restores focus
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();
    const focusedText = await page.evaluate(() => document.activeElement?.textContent?.trim());
    expect(focusedText).toBe('faq');

    // Switch through Shipping, Returns, Terms, Privacy
    await page.locator('footer a[data-info-doc="shipping"]').click();
    await expect(page.locator('#info-modal-body')).toContainText('KSh 2,500');
    await page.getByRole('tab', { name: 'Returns' }).click();
    await expect(page.locator('#info-modal-body')).toContainText('14 calendar days');
    await page.getByRole('tab', { name: 'Terms' }).click();
    await expect(page.locator('#info-modal-body')).toContainText('16% VAT');
    await page.getByRole('tab', { name: 'Privacy' }).click();
    await expect(page.locator('#info-modal-body')).toContainText('Argon2id');

    // Cookie preferences opt-in toggle & persistence
    await page.getByRole('tab', { name: 'Cookies' }).click();
    await expect(page.locator('#cookie-cat-necessary')).toBeChecked();
    await expect(page.locator('#cookie-cat-necessary')).toBeDisabled();
    await page.locator('#cookie-cat-preferences').check();
    await page.locator('#cookie-prefs-save').click();

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('dh_cookie_consent') || '{}'));
    expect(stored.necessary).toBe(true);
    expect(stored.preferences).toBe(true);
    expect(stored.analytics).toBe(false);

    await page.locator('#info-modal-close').click();
    await expect(modal).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('WCAG 2.1 AA: respects prefers-reduced-motion and gives every button an accessible name', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 720 });
    await loadHome(page);

    const marqueeAnim = await page.evaluate(() => {
      const el = document.querySelector('.marquee-track');
      return el ? getComputedStyle(el).animationName : 'missing';
    });
    expect(marqueeAnim).toBe('none');

    const unnamedButtons = await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      return btns
        .filter((b) => {
          const style = getComputedStyle(b);
          if (style.display === 'none' || style.visibility === 'hidden') return false;
          const label = (b.getAttribute('aria-label') || '').trim();
          const text = (b.textContent || '').trim();
          return !label && !text;
        })
        .map((b) => b.id || b.outerHTML.slice(0, 80));
    });
    expect(unnamedButtons).toEqual([]);
  });

  test('Live server serves /health/live, /health/ready, /robots.txt, and /sitemap.xml with HTTP 200', async ({ page }) => {
    const app = createAppServer({ dbPath: ':memory:' });
    const { url } = await app.listen(0);
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    try {
      for (const route of ['/health/live', '/health/ready', '/robots.txt', '/sitemap.xml']) {
        const res = await page.request.get(`${url}${route}`);
        expect(res.status()).toBe(200);
      }
      await page.goto(`${url}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
      await expect(page.locator('#new-arrivals')).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await app.close();
    }
  });

  test('BKL-005: product WebP images load with alt text and 404 audio triggers playerButtonFSM AUDIO_ERROR fallback', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 720 });
    await loadHome(page);

    // Verify all visible product thumbnails loaded cleanly from /assets/products/*.webp
    const imgStats = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('#product-grid img'));
      return imgs.map((img) => ({
        src: img.getAttribute('src') || '',
        alt: (img.getAttribute('alt') || '').trim(),
        complete: img.complete,
        naturalWidth: img.naturalWidth,
      }));
    });
    expect(imgStats.length).toBeGreaterThanOrEqual(3);
    for (const s of imgStats) {
      expect(s.src).toMatch(/^\/assets\/products\/.+\.webp$/);
      expect(s.alt.length).toBeGreaterThan(0);
      expect(s.naturalWidth).toBeGreaterThan(0);
    }

    // Intercept audio files with 404 to prove async AUDIO_ERROR recovery path
    await page.route('**/assets/audio/**', (route) =>
      route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' })
    );

    const playBtn = page.locator('#play-pause-btn');
    await playBtn.click();
    await expect(playBtn).toHaveText('!');
    await expect(playBtn).toHaveAttribute('aria-label', 'Retry audio');
    await expect(page.locator('#np-time')).toContainText('unavailable');

    expect(errors).toEqual([]);
  });

  test('IMP-07: hero "the internet" stays on one line at 1094x800 and self-hosted fonts load under strict style-src CSP', async ({ page }) => {
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1094, height: 800 });
    await loadHome(page);

    const rectCount = await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll('h1 span'));
      const target = spans.find((s) => s.textContent?.trim() === 'the internet');
      return target ? target.getClientRects().length : 0;
    });
    expect(rectCount).toBe(1);

    const fontStatuses = await page.evaluate(async () => {
      await document.fonts.ready;
      return Array.from(document.fonts).map((f) => ({ family: f.family, status: f.status }));
    });
    expect(fontStatuses.some((f) => f.family.includes('Fredoka') && f.status === 'loaded')).toBe(true);
    expect(fontStatuses.some((f) => f.family.includes('Space Grotesk') && f.status === 'loaded')).toBe(true);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
