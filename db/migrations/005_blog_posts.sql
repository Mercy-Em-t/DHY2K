-- Option B: DB-backed Blog (soft-delete only via deleted_at, zero permanent DELETE)

CREATE TABLE IF NOT EXISTS blog_posts (
  post_id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  excerpt TEXT NOT NULL,
  body_markdown TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'style',
  featured_product_ids_json TEXT NOT NULL DEFAULT '[]',
  author_name TEXT NOT NULL DEFAULT 'dollhouse editorial',
  is_published INTEGER NOT NULL DEFAULT 1 CHECK (is_published IN (0, 1)),
  published_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_blog_posts_active_pub
  ON blog_posts(is_published, published_at)
  WHERE deleted_at IS NULL;
