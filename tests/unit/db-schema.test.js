// @vitest-environment node
import { describe, it, expect, afterEach } from 'vitest';
import { bootstrapDatabase, runMigrations, seedDatabase } from '../../db/index.js';

const EXPECTED_TABLES = [
  'users',
  'categories',
  'products',
  'carts',
  'cart_items',
  'orders',
  'order_items',
  'promo_codes',
  'playlist_tracks',
  'newsletter_subscribers',
  'message_notifications',
  'media_assets',
  'analytics_events',
];

const EXPECTED_INDEXES = [
  'idx_products_category_active',
  'idx_orders_user_created',
  'idx_promo_code_lookup',
  'idx_analytics_event_time',
];

describe('Phase 3 — 3NF Database Schema, Migrations, Seeds & Integrity Constraints (Doc 03)', () => {
  let db;

  afterEach(() => {
    if (db) {
      db.close();
      db = null;
    }
  });

  it('provisions all 13 normalized 3NF tables and required indexes from scratch', () => {
    db = bootstrapDatabase(':memory:');

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((r) => r.name);

    for (const table of EXPECTED_TABLES) {
      expect(tables, `missing table ${table}`).toContain(table);
    }
    expect(tables).toContain('schema_migrations');

    const indexes = db
      .prepare("SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((r) => r.name);

    for (const idx of EXPECTED_INDEXES) {
      expect(indexes, `missing index ${idx}`).toContain(idx);
    }
  });

  it('seeds 12 SKUs (total stock 1629), 7 categories, Y2KBABE10, 8 tracks, and 12 media assets idempotently', () => {
    db = bootstrapDatabase(':memory:');
    // Re-running migrations and seed must be completely idempotent
    runMigrations(db);
    seedDatabase(db);

    const catCount = db.prepare('SELECT COUNT(*) AS c FROM categories').get().c;
    const prodStats = db
      .prepare('SELECT COUNT(*) AS c, SUM(stock_qty) AS total_stock FROM products')
      .get();
    const promo = db.prepare("SELECT * FROM promo_codes WHERE code = 'Y2KBABE10'").get();
    const trackCount = db.prepare('SELECT COUNT(*) AS c FROM playlist_tracks').get().c;
    const assetCount = db.prepare('SELECT COUNT(*) AS c FROM media_assets').get().c;

    expect(catCount).toBe(7);
    expect(prodStats.c).toBe(12);
    expect(prodStats.total_stock).toBe(1629);

    const bag = db.prepare("SELECT * FROM products WHERE sku = 'BAG-001'").get();
    expect(bag.price_cents).toBe(180000);
    expect(bag.price_cents_usd).toBe(3600);

    const boots = db.prepare("SELECT * FROM products WHERE sku = 'FTW-001'").get();
    expect(boots.price_cents).toBe(380000);
    expect(boots.price_cents_usd).toBe(6800);

    expect(promo).toBeTruthy();
    expect(promo.discount_type).toBe('percent');
    expect(promo.discount_value).toBe(10);
    expect(promo.is_active).toBe(1);

    expect(trackCount).toBe(8);
    expect(assetCount).toBe(12);
  });

  it('rejects negative inventory, negative price, duplicate SKU, and duplicate user email', () => {
    db = bootstrapDatabase(':memory:');

    expect(() =>
      db
        .prepare(
          `INSERT INTO products (product_id, sku, category_id, title, description, price_cents, price_cents_usd, stock_qty, image_url)
           VALUES ('bad-1', 'BAD-001', 'bags', 'Bad', 'Neg stock', 1000, 100, -1, '/a.webp')`
        )
        .run()
    ).toThrow(/CHECK constraint/i);

    expect(() =>
      db
        .prepare(
          `INSERT INTO products (product_id, sku, category_id, title, description, price_cents, price_cents_usd, stock_qty, image_url)
           VALUES ('bad-2', 'BAD-002', 'bags', 'Bad', 'Neg price', -100, 100, 5, '/a.webp')`
        )
        .run()
    ).toThrow(/CHECK constraint/i);

    expect(() =>
      db
        .prepare(
          `INSERT INTO products (product_id, sku, category_id, title, description, price_cents, price_cents_usd, stock_qty, image_url)
           VALUES ('dup-sku', 'BAG-001', 'bags', 'Dup', 'Dup SKU', 1000, 100, 5, '/a.webp')`
        )
        .run()
    ).toThrow(/UNIQUE constraint/i);

    db.prepare(
      `INSERT INTO users (user_id, email, password_hash, full_name, role)
       VALUES ('u1', 'babe@dollhouse.ke', 'hash1', 'Babe One', 'customer')`
    ).run();

    expect(() =>
      db
        .prepare(
          `INSERT INTO users (user_id, email, password_hash, full_name, role)
           VALUES ('u2', 'babe@dollhouse.ke', 'hash2', 'Babe Two', 'customer')`
        )
        .run()
    ).toThrow(/UNIQUE constraint/i);
  });

  it('rejects invalid cart_items quantities, duplicate cart products, and FK violations', () => {
    db = bootstrapDatabase(':memory:');
    db.prepare("INSERT INTO carts (cart_id, guest_token, currency) VALUES ('c1', 'tok_1', 'KES')").run();

    expect(() =>
      db
        .prepare("INSERT INTO cart_items (cart_item_id, cart_id, product_id, quantity) VALUES ('ci0', 'c1', 'starlet-bag', 0)")
        .run()
    ).toThrow(/CHECK constraint/i);

    expect(() =>
      db
        .prepare("INSERT INTO cart_items (cart_item_id, cart_id, product_id, quantity) VALUES ('ci_neg', 'c1', 'starlet-bag', -2)")
        .run()
    ).toThrow(/CHECK constraint/i);

    db.prepare("INSERT INTO cart_items (cart_item_id, cart_id, product_id, quantity) VALUES ('ci1', 'c1', 'starlet-bag', 1)").run();

    expect(() =>
      db
        .prepare("INSERT INTO cart_items (cart_item_id, cart_id, product_id, quantity) VALUES ('ci2', 'c1', 'starlet-bag', 2)")
        .run()
    ).toThrow(/UNIQUE constraint/i);

    expect(() =>
      db
        .prepare("INSERT INTO cart_items (cart_item_id, cart_id, product_id, quantity) VALUES ('ci_fk', 'c1', 'nonexistent', 1)")
        .run()
    ).toThrow(/FOREIGN KEY constraint/i);
  });

  it('enforces order financial accounting invariant, order_items constraints, and promo usage ceiling', () => {
    db = bootstrapDatabase(':memory:');

    // Mismatched total rejected
    expect(() =>
      db
        .prepare(
          `INSERT INTO orders (order_id, status, currency, subtotal_cents, discount_cents, shipping_cents, tax_cents, total_cents)
           VALUES ('ord_bad', 'pending', 'KES', 180000, 18000, 0, 0, 170000)`
        )
        .run()
    ).toThrow(/CHECK constraint/i);

    // Exact total accepted + immutable order_item price snapshot
    db.prepare(
      `INSERT INTO orders (order_id, status, currency, subtotal_cents, discount_cents, shipping_cents, tax_cents, total_cents)
       VALUES ('ord_ok', 'paid', 'KES', 180000, 18000, 0, 0, 162000)`
    ).run();

    db.prepare(
      `INSERT INTO order_items (order_item_id, order_id, product_id, unit_price_cents_snapshot, quantity)
       VALUES ('oi_ok', 'ord_ok', 'starlet-bag', 180000, 1)`
    ).run();

    expect(() =>
      db
        .prepare(
          `INSERT INTO order_items (order_item_id, order_id, product_id, unit_price_cents_snapshot, quantity)
           VALUES ('oi_zero', 'ord_ok', 'angel-charm-necklace', 85000, 0)`
        )
        .run()
    ).toThrow(/CHECK constraint/i);

    // Promo used_count > max_uses rejected
    expect(() =>
      db
        .prepare(
          `INSERT INTO promo_codes (promo_id, code, discount_type, discount_value, min_subtotal_cents, starts_at, expires_at, max_uses, used_count, is_active)
           VALUES ('p_bad', 'OVERUSE', 'percent', 10, 0, '2026-01-01T00:00:00Z', '2027-01-01T00:00:00Z', 5, 6, 1)`
        )
        .run()
    ).toThrow(/CHECK constraint/i);
  });
});
