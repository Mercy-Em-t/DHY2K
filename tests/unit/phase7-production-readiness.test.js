// @vitest-environment node
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createAppServer } from '../../server/app.js';
import { redactSensitive, createLogger } from '../../server/observability/logger.js';
import { LEGAL_DOCS, COOKIE_CATEGORIES } from '../../src/data/legalCopy.js';

const rootDir = process.cwd();

function listFilesRecursive(dir, exts = ['.js', '.mjs', '.html', '.yml', '.yaml']) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

describe('Phase 7 — Production Readiness (Observability, Probes, SEO, Legal, Security)', () => {
  const activeServers = [];

  afterEach(async () => {
    while (activeServers.length) {
      const srv = activeServers.pop();
      await srv.close();
    }
  });

  describe('1. Structured JSON Logger & PII/Secret Redaction (Doc 10 §4)', () => {
    it('recursively redacts sensitive keys without mutating input', () => {
      const input = {
        email: 'babe@dollhouse.world',
        password: 'superSecretPassword!',
        nested: {
          passwordHash: '$argon2id$v=19$...',
          Authorization: 'Bearer live_tok_123',
          cookie: 'dh_session=abc',
          phoneE164: '+254712345678',
          cardNumber: '4242424242424242',
          cvv: '999',
          safeField: 'hello-y2k',
        },
        items: [{ apiKey: 'secret_key_xyz', sku: 'DH-TOP-001' }],
      };

      const clean = redactSensitive(input);
      expect(input.password).toBe('superSecretPassword!');
      expect(clean.email).toBe('babe@dollhouse.world');
      expect(clean.password).toBe('[REDACTED]');
      expect(clean.nested.passwordHash).toBe('[REDACTED]');
      expect(clean.nested.Authorization).toBe('[REDACTED]');
      expect(clean.nested.cookie).toBe('[REDACTED]');
      expect(clean.nested.phoneE164).toBe('[REDACTED]');
      expect(clean.nested.cardNumber).toBe('[REDACTED]');
      expect(clean.nested.cvv).toBe('[REDACTED]');
      expect(clean.nested.safeField).toBe('hello-y2k');
      expect(clean.items[0].apiKey).toBe('[REDACTED]');
      expect(clean.items[0].sku).toBe('DH-TOP-001');
    });

    it('emits normalized single-line JSON envelope with redacted extras', () => {
      const lines = [];
      const logger = createLogger({ sink: (line) => lines.push(line) });

      logger.info({
        requestId: 'req_001',
        correlationId: 'corr_001',
        method: 'POST',
        route: '/api/v1/auth/login',
        statusCode: 200,
        latencyMs: 14,
        password: 'leaked-value',
        token: 'tok-value',
      });

      expect(lines).toHaveLength(1);
      const parsed = JSON.parse(lines[0]);
      expect(Number.isNaN(Date.parse(parsed.timestamp))).toBe(false);
      expect(parsed.level).toBe('info');
      expect(parsed.requestId).toBe('req_001');
      expect(parsed.correlationId).toBe('corr_001');
      expect(parsed.method).toBe('POST');
      expect(parsed.route).toBe('/api/v1/auth/login');
      expect(parsed.statusCode).toBe(200);
      expect(parsed.latencyMs).toBe(14);
      expect(parsed.password).toBe('[REDACTED]');
      expect(parsed.token).toBe('[REDACTED]');
    });
  });

  describe('2. Health Probes, Dynamic Crawl Files & Request Logging (Docs 10 & 12)', () => {
    it('serves /health/live, /health/ready (root & /api/v1), /robots.txt, /sitemap.xml, and logs requests', async () => {
      const logLines = [];
      const app = createAppServer({
        dbPath: ':memory:',
        logSink: (line) => logLines.push(line),
      });
      activeServers.push(app);
      const { url } = await app.listen(0);

      // Liveness probes
      for (const p of ['/health/live', '/api/v1/health/live']) {
        const res = await fetch(`${url}${p}`);
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.data.status).toBe('live');
        expect(typeof body.data.uptimeSec).toBe('number');
      }

      // Readiness probes
      for (const p of ['/health/ready', '/api/v1/health/ready']) {
        const res = await fetch(`${url}${p}`);
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.data.status).toBe('ready');
        expect(body.data.checks.db).toBe('ok');
        expect(body.data.checks.comms).toBe('ok');
      }

      // robots.txt
      const robotsRes = await fetch(`${url}/robots.txt`);
      expect(robotsRes.status).toBe(200);
      expect(robotsRes.headers.get('content-type')).toContain('text/plain');
      const robotsTxt = await robotsRes.text();
      expect(robotsTxt).toContain('User-agent: *');
      expect(robotsTxt).toContain('Allow: /');
      for (const dis of ['/api/', '/cart', '/checkout', '/admin']) {
        expect(robotsTxt).toContain(`Disallow: ${dis}`);
      }

      // sitemap.xml — lists root + all 12 active seeded SKUs
      const sitemapRes = await fetch(`${url}/sitemap.xml`);
      expect(sitemapRes.status).toBe(200);
      expect(sitemapRes.headers.get('content-type')).toContain('xml');
      const sitemapXml = await sitemapRes.text();
      expect(sitemapXml).toContain('<urlset');
      expect(sitemapXml).toContain('<loc>https://dollhouse.world/</loc>');
      expect(sitemapXml).toContain('BAG-001');
      expect(sitemapXml).toContain('GFT-001');

      // Ensure out-of-stock product is omitted from dynamic sitemap
      app.db.prepare('UPDATE products SET stock_qty = 0 WHERE sku = ?').run('GFT-001');
      const sitemapRes2 = await fetch(`${url}/sitemap.xml`);
      const sitemapXml2 = await sitemapRes2.text();
      expect(sitemapXml2).not.toContain('GFT-001');

      // Ensure structured request logs captured probes & omitted secrets
      expect(logLines.length).toBeGreaterThanOrEqual(4);
      const authLogEntry = await fetch(`${url}/api/v1/health/live`, {
        headers: {
          Authorization: 'Bearer top_secret_bearer_token',
          'X-Request-Id': 'req_trace_42',
          'X-Correlation-Id': 'corr_trace_42',
        },
      });
      expect(authLogEntry.status).toBe(200);
      const joinedLogs = logLines.join('\n');
      expect(joinedLogs).not.toContain('top_secret_bearer_token');
      const traceLog = logLines.map((l) => JSON.parse(l)).find((e) => e.requestId === 'req_trace_42');
      expect(traceLog).toBeDefined();
      expect(traceLog.correlationId).toBe('corr_trace_42');
      expect(traceLog.route).toBe('/api/v1/health/live');
      expect(traceLog.statusCode).toBe(200);
      expect(typeof traceLog.latencyMs).toBe('number');
    });
  });

  describe('3. SEO Meta, Social Cards, JSON-LD & Static Crawl Files (Doc 12 §1)', () => {
    it('includes complete SEO, Open Graph, Twitter Card, and valid JSON-LD in index.html', () => {
      const html = fs.readFileSync(path.resolve(rootDir, 'index.html'), 'utf-8');

      const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
      expect(titleMatch).not.toBeNull();
      expect(titleMatch[1]).toBe('dollhouse :: made 4 the internet');
      expect(titleMatch[1].length).toBeLessThanOrEqual(60);

      const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i);
      expect(descMatch).not.toBeNull();
      expect(descMatch[1].length).toBeGreaterThan(20);
      expect(descMatch[1].length).toBeLessThanOrEqual(155);

      expect(html).toMatch(/<link\s+rel="canonical"\s+href="https:\/\/dollhouse\.world\/"/i);

      for (const prop of ['og:title', 'og:description', 'og:url', 'og:type', 'og:image']) {
        expect(html).toContain(`property="${prop}"`);
      }
      expect(html).toContain('name="twitter:card" content="summary_large_image"');
      for (const name of ['twitter:title', 'twitter:description', 'twitter:image']) {
        expect(html).toContain(`name="${name}"`);
      }

      const ldMatch = html.match(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/i);
      expect(ldMatch).not.toBeNull();
      const ldJson = JSON.parse(ldMatch[1]);
      expect(ldJson['@context']).toBe('https://schema.org');
      const graph = ldJson['@graph'] || [];
      expect(graph.some((n) => n['@type'] === 'Store')).toBe(true);
      expect(graph.some((n) => n['@type'] === 'BreadcrumbList')).toBe(true);
      const itemList = graph.find((n) => n['@type'] === 'ItemList');
      expect(itemList).toBeDefined();
      expect(itemList.itemListElement.length).toBeGreaterThan(0);
      const firstOffer = itemList.itemListElement[0].item.offers;
      expect(firstOffer.priceCurrency).toBe('KES');
      expect(firstOffer.availability).toContain('InStock');
    });

    it('provides static root robots.txt and sitemap.xml aligned with Doc 12', () => {
      const robots = fs.readFileSync(path.resolve(rootDir, 'robots.txt'), 'utf-8');
      expect(robots).toContain('User-agent: *');
      expect(robots).toContain('Allow: /');
      expect(robots).toContain('Disallow: /api/');
      expect(robots).toContain('Disallow: /cart');
      expect(robots).toContain('Disallow: /checkout');
      expect(robots).toContain('Disallow: /admin');
      expect(robots).toContain('Sitemap: https://dollhouse.world/sitemap.xml');

      const sitemap = fs.readFileSync(path.resolve(rootDir, 'sitemap.xml'), 'utf-8');
      expect(sitemap).toContain('<urlset');
      expect(sitemap).toContain('https://dollhouse.world/');
      expect(sitemap).toContain('BAG-001');
      expect(sitemap).toContain('GFT-001');
    });
  });

  describe('4. Legal & Help Center Copy (Doc 13 & BKL-006)', () => {
    it('exports all 6 legal/help documents and 4 cookie categories with Doc 13 content', () => {
      const keys = ['terms', 'privacy', 'cookies', 'faq', 'shipping', 'returns'];
      for (const k of keys) {
        expect(LEGAL_DOCS[k]).toBeDefined();
        expect(LEGAL_DOCS[k].id).toBe(k);
        expect(LEGAL_DOCS[k].title.length).toBeGreaterThan(0);
        expect(LEGAL_DOCS[k].windowTitle.length).toBeGreaterThan(0);
        expect(LEGAL_DOCS[k].updatedAt).toBe('December 20, 2026');
        expect(LEGAL_DOCS[k].sections.length).toBeGreaterThan(0);
      }

      const serialize = (doc) => JSON.stringify(doc);
      expect(serialize(LEGAL_DOCS.terms)).toContain('16% VAT');
      expect(serialize(LEGAL_DOCS.terms)).toContain('M-PESA');
      expect(serialize(LEGAL_DOCS.terms)).toContain('Stripe');
      expect(serialize(LEGAL_DOCS.terms)).toContain('Y2KBABE10');

      expect(serialize(LEGAL_DOCS.privacy)).toContain('Argon2id');
      expect(serialize(LEGAL_DOCS.privacy)).toContain('Kenya Data Protection Act');
      expect(serialize(LEGAL_DOCS.privacy)).toContain('GDPR');

      expect(serialize(LEGAL_DOCS.shipping)).toContain('KSh 2,500');
      expect(serialize(LEGAL_DOCS.shipping)).toContain('$50.00');
      expect(serialize(LEGAL_DOCS.returns)).toContain('14 calendar days');
      expect(serialize(LEGAL_DOCS.faq)).toContain('P0');
      expect(serialize(LEGAL_DOCS.faq)).toContain('P1');
      expect(serialize(LEGAL_DOCS.faq)).toContain('P2');

      expect(COOKIE_CATEGORIES.map((c) => c.id)).toEqual([
        'necessary',
        'preferences',
        'analytics',
        'marketing',
      ]);
      expect(COOKIE_CATEGORIES.find((c) => c.id === 'necessary').required).toBe(true);
    });
  });

  describe('5. Repo-Wide Secret & Link Hygiene Scanner (Doc 10 §2 & T2 §3.4)', () => {
    it('contains zero leaked live secrets/private keys and zero unsafe target="_blank" links', () => {
      const targets = [
        path.resolve(rootDir, 'index.html'),
        path.resolve(rootDir, 'apiClient.js'),
        ...listFilesRecursive(path.resolve(rootDir, 'src')),
        ...listFilesRecursive(path.resolve(rootDir, 'server')),
        ...listFilesRecursive(path.resolve(rootDir, 'db')),
        ...listFilesRecursive(path.resolve(rootDir, '.github')),
      ];

      const secretPatterns = [
        /\bsk_live_[A-Za-z0-9]{16,}/,
        /\bpk_live_[A-Za-z0-9]{16,}/,
        /\bAKIA[0-9A-Z]{16}\b/,
        /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
        /\bghp_[A-Za-z0-9]{20,}/,
      ];

      for (const filePath of targets) {
        const content = fs.readFileSync(filePath, 'utf-8');
        for (const pat of secretPatterns) {
          expect(pat.test(content), `Potential secret ${pat} found in ${path.relative(rootDir, filePath)}`).toBe(false);
        }
        if (filePath.endsWith('.html')) {
          const blankLinks = content.match(/<a\b[^>]*target="_blank"[^>]*>/gi) || [];
          for (const tag of blankLinks) {
            expect(tag, `Missing rel="noopener noreferrer" on ${tag}`).toMatch(/rel="[^"]*noopener[^"]*noreferrer[^"]*"/i);
          }
        }
      }
    });
  });
});
