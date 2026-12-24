// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { bootstrapDatabase, runMigrations, seedDatabase } from '../../db/index.js';
import { SEED_CATALOG } from '../../src/data/catalog.js';
import { createAppServer } from '../../server/app.js';
import { createApiClient } from '../../apiClient.js';

function createCookieJar() {
  const cookies = new Map();
  return {
    header() {
      return [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    ingest(res) {
      const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      for (const line of setCookies) {
        const pair = line.split(';')[0];
        const eq = pair.indexOf('=');
        if (eq > 0) {
          const name = pair.slice(0, eq).trim();
          const val = pair.slice(eq + 1).trim();
          if (!val) cookies.delete(name);
          else cookies.set(name, val);
        }
      }
    },
  };
}

async function reqJson(baseUrl, urlPath, { method = 'GET', body, jar } = {}) {
  const headers = { Accept: 'application/json' };
  if (jar && jar.header()) headers.Cookie = jar.header();
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (jar) jar.ingest(res);
  const json = await res.json();
  return { status: res.status, json };
}

describe('DB-Backed Blog (Option B) — Migration, RBAC, Soft-Delete & Shoppable SKUs', () => {
  it('seeds 3 blog posts idempotently with valid catalog product IDs', () => {
    const db = bootstrapDatabase(':memory:');
    try {
      runMigrations(db);
      seedDatabase(db);
      const rows = db.prepare('SELECT * FROM blog_posts WHERE deleted_at IS NULL').all();
      expect(rows).toHaveLength(3);
      const validIds = new Set(SEED_CATALOG.map((p) => p.id));
      for (const row of rows) {
        const featured = JSON.parse(row.featured_product_ids_json);
        expect(featured.length).toBeGreaterThan(0);
        for (const pid of featured) {
          expect(validIds.has(pid), `Unknown catalog ID "${pid}" in blog post ${row.slug}`).toBe(true);
        }
      }
    } finally {
      db.close();
    }
  });

  describe('Live /api/v1/blog REST Endpoints & RBAC', () => {
    let app;
    let baseUrl;

    beforeEach(async () => {
      app = createAppServer({ dbPath: ':memory:', enforceCsrf: false });
      const started = await app.listen(0);
      baseUrl = started.url;
    });

    afterEach(async () => {
      if (app) await app.close();
    });

    it('serves dual-currency shoppable posts, enforces admin RBAC, rejects duplicate slugs, and soft-deletes only', async () => {
      // 1. Public list & detail in KES and USD
      const listKes = await reqJson(baseUrl, '/api/v1/blog?currency=KES');
      expect(listKes.status).toBe(200);
      expect(listKes.json.data.items).toHaveLength(3);
      expect(listKes.json.data.items[0].featuredProducts.length).toBeGreaterThan(0);
      expect(listKes.json.data.items[0].featuredProducts[0].currency).toBe('KES');

      const detailUsd = await reqJson(baseUrl, `/api/v1/blog/${listKes.json.data.items[0].slug}?currency=USD`);
      expect(detailUsd.status).toBe(200);
      expect(detailUsd.json.data.featuredProducts[0].currency).toBe('USD');
      expect(detailUsd.json.data.paragraphs.length).toBe(3);

      // 2. Unauthenticated -> 401
      const unauth = await reqJson(baseUrl, '/api/v1/blog', {
        method: 'POST',
        body: { title: 'Unauth Post', excerpt: 'Should fail', body: 'This must be blocked by auth.' },
      });
      expect(unauth.status).toBe(401);

      // 3. Customer -> 403
      const custJar = createCookieJar();
      await reqJson(baseUrl, '/api/v1/auth/register', {
        method: 'POST',
        jar: custJar,
        body: { email: 'reader@dollhouse.world', password: 'Password123', fullName: 'Reader Babe' },
      });
      const forbid = await reqJson(baseUrl, '/api/v1/blog', {
        method: 'POST',
        jar: custJar,
        body: { title: 'Customer Post', excerpt: 'Should fail', body: 'Customers cannot publish.' },
      });
      expect(forbid.status).toBe(403);

      // 4. Promote to admin -> POST 201, duplicate slug 409, PATCH 200
      app.db.prepare("UPDATE users SET role = 'admin' WHERE email = 'reader@dollhouse.world'").run();
      const created = await reqJson(baseUrl, '/api/v1/blog', {
        method: 'POST',
        jar: custJar,
        body: {
          title: 'Cyber Silver Styling Notes',
          excerpt: 'How to pair liquid chrome chains with soft pink.',
          body: 'First paragraph about metallic textures.\n\nSecond paragraph about chunky soles.',
          category: 'styling',
          featuredProductIds: ['angel-charm-necklace', 'starlet-bag'],
        },
      });
      expect(created.status).toBe(201);
      const slug = created.json.data.slug;
      expect(slug).toBe('cyber-silver-styling-notes');
      expect(created.json.data.featuredProducts).toHaveLength(2);

      const dup = await reqJson(baseUrl, '/api/v1/blog', {
        method: 'POST',
        jar: custJar,
        body: {
          title: 'Cyber Silver Styling Notes',
          excerpt: 'Duplicate slug test.',
          body: 'Should trigger 409 SLUG_EXISTS cleanly.',
        },
      });
      expect(dup.status).toBe(409);
      expect(dup.json.error.code).toBe('SLUG_EXISTS');

      const updated = await reqJson(baseUrl, `/api/v1/blog/${slug}`, {
        method: 'PATCH',
        jar: custJar,
        body: { title: 'Cyber Silver Styling Guide (Updated)' },
      });
      expect(updated.status).toBe(200);
      expect(updated.json.data.title).toBe('Cyber Silver Styling Guide (Updated)');

      // 5. Soft delete ONLY — row remains in SQLite with deleted_at set
      const del = await reqJson(baseUrl, `/api/v1/blog/${slug}`, {
        method: 'DELETE',
        jar: custJar,
      });
      expect(del.status).toBe(200);
      expect(del.json.data.softDeleted).toBe(true);
      expect(typeof del.json.data.deletedAt).toBe('string');

      const persisted = app.db.prepare('SELECT slug, deleted_at, is_published FROM blog_posts WHERE slug = ?').get(slug);
      expect(persisted).toBeTruthy();
      expect(persisted.deleted_at).toBeTruthy();
      expect(persisted.is_published).toBe(0);

      // Public GET returns 404 after soft-delete
      const afterDel = await reqJson(baseUrl, `/api/v1/blog/${slug}`);
      expect(afterDel.status).toBe(404);
    });
  });

  it('maintains mock apiClient parity for blog CRUD and soft-delete', async () => {
    const client = createApiClient({ useMockApi: true });
    const list = await client.getBlogPosts({ currency: 'KES' });
    expect(list.ok).toBe(true);
    expect(list.data.items).toHaveLength(3);

    const detail = await client.getBlogPost(list.data.items[0].slug, { currency: 'USD' });
    expect(detail.ok).toBe(true);
    expect(detail.data.featuredProducts[0].currency).toBe('USD');

    const unauth = await client.createBlogPost({ title: 'Nope', excerpt: 'Nope', body: 'Should fail auth.' });
    expect(unauth.ok).toBe(false);
    expect(unauth.status).toBe(401);
  });
});
