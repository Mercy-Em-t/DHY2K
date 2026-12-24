import { pathToFileURL } from 'node:url';
import { SEED_CATALOG, ACTIVE_PROMOS } from '../src/data/catalog.js';
import { PLAYLIST_TRACKS } from '../src/data/playlist.js';
import { SEED_BLOG_POSTS } from '../src/data/blog.js';
import { openDatabase } from './index.js';
import { runMigrations } from './migrate.js';

const SEED_CATEGORIES = [
  { id: 'bags', name: 'Bags', slug: 'bags' },
  { id: 'jewelry', name: 'Jewelry', slug: 'jewelry' },
  { id: 'footwear', name: 'Footwear', slug: 'footwear' },
  { id: 'clothing', name: 'Clothing', slug: 'clothing' },
  { id: 'accessories', name: 'Accessories', slug: 'accessories' },
  { id: 'beauty', name: 'Beauty', slug: 'beauty' },
  { id: 'gift-cards', name: 'Gift Cards', slug: 'gift-cards' },
];

function categoryIdFor(rawCategory) {
  return rawCategory.toLowerCase().replace(/\s+/g, '-');
}

export function seedDatabase(db) {
  const insertCat = db.prepare(
    `INSERT OR IGNORE INTO categories (category_id, parent_category_id, name, slug)
     VALUES (?, NULL, ?, ?)`
  );
  const insertProduct = db.prepare(
    `INSERT OR IGNORE INTO products
      (product_id, sku, category_id, title, description, price_cents, price_cents_usd, stock_qty, image_url, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertPromo = db.prepare(
    `INSERT OR IGNORE INTO promo_codes
      (promo_id, code, discount_type, discount_value, min_subtotal_cents, starts_at, expires_at, max_uses, used_count, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertTrack = db.prepare(
    `INSERT OR IGNORE INTO playlist_tracks
      (track_id, track_number, title, artist, duration_sec, audio_url, is_active)
     VALUES (?, ?, ?, ?, ?, ?, 1)`
  );
  const insertAsset = db.prepare(
    `INSERT OR IGNORE INTO media_assets
      (asset_id, owner_type, owner_id, url, mime_type, alt_text, width_px, height_px)
     VALUES (?, 'product', ?, ?, 'image/webp', ?, 800, 800)`
  );
  const insertBlog = db.prepare(
    `INSERT OR IGNORE INTO blog_posts
      (post_id, slug, title, excerpt, body_markdown, category, featured_product_ids_json, author_name, is_published, published_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const cat of SEED_CATEGORIES) {
      insertCat.run(cat.id, cat.name, cat.slug);
    }

    for (const product of SEED_CATALOG) {
      const catId = categoryIdFor(product.category);
      const imageUrl = `/assets/products/${product.id}.webp`;
      insertProduct.run(
        product.id,
        product.sku,
        catId,
        product.name,
        product.description,
        product.priceCentsKes,
        product.priceCentsUsd,
        product.stock,
        imageUrl,
        product.active ? 1 : 0
      );
      insertAsset.run(
        `asset_${product.id}`,
        product.id,
        imageUrl,
        `${product.name} — ${product.description}`
      );
    }

    const promo = ACTIVE_PROMOS.Y2KBABE10;
    insertPromo.run(
      'promo_y2kbabe10',
      promo.code,
      'percent',
      Math.round(promo.discountRate * 100),
      0,
      '2026-01-01T00:00:00Z',
      '2027-12-31T23:59:59Z',
      10000,
      0,
      promo.active ? 1 : 0
    );

    for (const track of PLAYLIST_TRACKS) {
      const slug = track.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      insertTrack.run(
        track.id,
        Number(track.num),
        track.title,
        track.artist,
        track.durationSec,
        `/assets/audio/${track.num}-${slug}.mp3`
      );
    }

    for (const post of SEED_BLOG_POSTS) {
      insertBlog.run(
        post.postId,
        post.slug,
        post.title,
        post.excerpt,
        post.body,
        post.category,
        JSON.stringify(post.featuredProductIds || []),
        post.authorName,
        post.isPublished ? 1 : 0,
        post.publishedAt
      );
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

// Direct CLI execution: `npm run db:seed`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dbPath = process.env.DATABASE_PATH || 'dollhouse.sqlite';
  const db = openDatabase(dbPath);
  runMigrations(db);
  seedDatabase(db);
  const count = db.prepare('SELECT COUNT(*) AS c FROM products').get().c;
  console.log(`Seeded dollhouse Y2K database (${dbPath}): ${count} products ready.`);
  db.close();
}
