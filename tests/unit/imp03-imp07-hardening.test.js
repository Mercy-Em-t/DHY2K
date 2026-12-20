// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bootstrapDatabase } from '../../db/index.js';
import { createAppServer } from '../../server/app.js';
import { createCommsBroker } from '../../src/engines/comms/index.js';

const rootDir = process.cwd();

function makeTempDbPath(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `dhy2k-${name}-`));
  return { dir, dbPath: path.join(dir, 'test.sqlite') };
}

function cleanupTempDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Ignore Windows SQLite handle teardown jitter
  }
}

describe('IMP-03 (Durable SQL Rate Limiter & Comms Outbox/DLQ) & IMP-07 (Self-Hosted Fonts & Strict CSP)', () => {
  describe('IMP-03 — Restart Durability Across SQLite Reopen', () => {
    it('persists rate-limit counters across full server restart (append-only, zero DELETE)', async () => {
      const { dir, dbPath } = makeTempDbPath('ratelimit');
      let app1;
      let app2;
      try {
        app1 = createAppServer({ dbPath, rateLimits: { api: { max: 2, windowMs: 60_000 } } });
        const s1 = await app1.listen(0);
        expect((await fetch(`${s1.url}/api/v1/health`)).status).toBe(200);
        expect((await fetch(`${s1.url}/api/v1/health`)).status).toBe(200);
        await app1.close();
        app1 = null;

        // Reopen on the SAME SQLite file — rate limit MUST remain enforced
        app2 = createAppServer({ dbPath, rateLimits: { api: { max: 2, windowMs: 60_000 } } });
        const s2 = await app2.listen(0);
        const blocked = await fetch(`${s2.url}/api/v1/health`);
        expect(blocked.status).toBe(429);
        const body = await blocked.json();
        expect(body.error.code).toBe('RATE_LIMITED');
        const hitCount = app2.db.prepare('SELECT COUNT(*) AS c FROM rate_limit_hits').get().c;
        expect(hitCount).toBe(2);
      } finally {
        if (app1) await app1.close();
        if (app2) await app2.close();
        cleanupTempDir(dir);
      }
    });

    it('hydrates queued outbox items, preserves 24h idempotency dedup, and persists/replays DLQ across restart', async () => {
      const { dir, dbPath } = makeTempDbPath('outbox');
      let db1;
      let db2;
      try {
        // Instance 1: enqueue 1 undrained email + 1 failing SMS that exhausts retries -> DEAD in DLQ
        db1 = bootstrapDatabase(dbPath);
        const sent1 = [];
        const broker1 = createCommsBroker({
          db: db1,
          maxRetries: 1,
          adapters: {
            EMAIL: async (m) => sent1.push(m),
            SMS: async () => {
              throw new Error('upstream_down');
            },
            ADMIN_ALERT: async () => {},
          },
        });

        const q1 = broker1.dispatchMessage({
          correlationId: 'corr_survive_1',
          eventType: 'ORDER_CREATED',
          channel: 'EMAIL',
          priority: 'P1_TRANSACTIONAL',
          recipient: 'buyer@dollhouse.world',
          templateId: 'order_confirmed_v1',
          payload: { orderId: 'ord_99' },
        });
        expect(q1.status).toBe('QUEUED');

        const d1 = broker1.dispatchMessage({
          correlationId: 'corr_dlq_1',
          eventType: 'PAYMENT_FAILED',
          channel: 'SMS',
          priority: 'P0_CRITICAL',
          recipient: '+254712345678',
          templateId: 'payment_failed_v1',
          payload: { orderId: 'ord_100' },
        });
        expect(d1.status).toBe('QUEUED');

        // Process only the SMS attempts? Easier: drain with EMAIL also deferred by making a second queued msg after close
        // Instead verify DLQ via failing broker1 first, then enqueue undrained EMAIL right before closing db1
        await broker1.drainQueue();
        expect(sent1).toHaveLength(1);
        expect(broker1.getDlq().some((m) => m.correlationId === 'corr_dlq_1')).toBe(true);

        // Enqueue undrained message that MUST survive process crash/restart
        const undrained = broker1.dispatchMessage({
          correlationId: 'corr_undrained_2',
          eventType: 'ORDER_CREATED',
          channel: 'EMAIL',
          priority: 'P1_TRANSACTIONAL',
          recipient: 'later@dollhouse.world',
          templateId: 'order_confirmed_v1',
          payload: { orderId: 'ord_101' },
        });
        expect(undrained.status).toBe('QUEUED');
        db1.close();
        db1 = null;

        // Instance 2: reopen SAME SQLite DB with healthy adapters
        db2 = bootstrapDatabase(dbPath);
        const sent2 = [];
        const broker2 = createCommsBroker({
          db: db2,
          maxRetries: 1,
          adapters: {
            EMAIL: async (m) => sent2.push(m),
            SMS: async (m) => sent2.push(m),
            ADMIN_ALERT: async () => {},
          },
        });

        // 24h durable dedup MUST block duplicate correlationId across restart
        const dup = broker2.dispatchMessage({
          correlationId: 'corr_survive_1',
          eventType: 'ORDER_CREATED',
          channel: 'EMAIL',
          priority: 'P1_TRANSACTIONAL',
          recipient: 'buyer@dollhouse.world',
          templateId: 'order_confirmed_v1',
          payload: { orderId: 'ord_99' },
        });
        expect(dup.status).toBe('SKIPPED_DUPLICATE');

        // DLQ item from instance 1 MUST be visible after restart
        const deadItems = broker2.getDlq();
        expect(deadItems.some((m) => m.correlationId === 'corr_dlq_1')).toBe(true);

        // Drain undrained outbox item from instance 1
        await broker2.drainQueue();
        expect(sent2.some((m) => m.correlationId === 'corr_undrained_2')).toBe(true);

        // Replay DLQ item from instance 1 -> delivered & removed from DEAD
        const replayRes = await broker2.replayDlq();
        expect(replayRes.replayed).toBe(1);
        expect(replayRes.remainingDlq).toBe(0);
        expect(sent2.some((m) => m.correlationId === 'corr_dlq_1')).toBe(true);
      } finally {
        if (db1) db1.close();
        if (db2) db2.close();
        cleanupTempDir(dir);
      }
    });
  });

  describe('IMP-07 — Zero-CDN Self-Hosted Fonts & Strict style-src CSP', () => {
    it('strips Google Fonts and all inline style= attributes from index.html', () => {
      const html = fs.readFileSync(path.resolve(rootDir, 'index.html'), 'utf-8');
      expect(html).not.toContain('fonts.googleapis.com');
      expect(html).not.toContain('fonts.gstatic.com');
      expect(html).not.toMatch(/\bstyle\s*=/i);
      expect(html).toContain('whitespace-nowrap');
    });

    it('serves all 6 self-hosted .woff2 fonts with font/woff2, immutable cache, and strict CSP', async () => {
      const app = createAppServer({ dbPath: ':memory:' });
      const { url } = await app.listen(0);
      try {
        const fontFiles = [
          'fredoka-latin.woff2',
          'fredoka-latin-ext.woff2',
          'space-grotesk-latin.woff2',
          'space-grotesk-latin-ext.woff2',
          'vt323-latin.woff2',
          'vt323-latin-ext.woff2',
        ];
        for (const file of fontFiles) {
          const res = await fetch(`${url}/assets/fonts/${file}`);
          expect(res.status, `GET /assets/fonts/${file}`).toBe(200);
          expect(res.headers.get('content-type')).toBe('font/woff2');
          expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
          const buf = await res.arrayBuffer();
          expect(buf.byteLength).toBeGreaterThan(1000);
        }

        const pageRes = await fetch(`${url}/`);
        const csp = pageRes.headers.get('content-security-policy') || '';
        expect(csp).toContain("style-src 'self'");
        expect(csp).toContain("font-src 'self' data:");
        expect(csp).not.toContain('unsafe-inline');
        expect(csp).not.toContain('fonts.googleapis.com');
        expect(csp).not.toContain('fonts.gstatic.com');
      } finally {
        await app.close();
      }
    });
  });
});
