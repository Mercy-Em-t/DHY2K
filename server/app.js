import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { bootstrapDatabase } from '../db/index.js';
import { SEED_CATALOG } from '../src/data/catalog.js';
import { BLOG_CATEGORIES } from '../src/data/blog.js';
import {
  CURRENCY_CONFIG,
  DEFAULT_CURRENCY,
  resolveCurrency,
  computeCartTotals,
  formatMoney,
} from '../src/utils/currency.js';
import {
  stripInvisibleChars,
  sanitizeSearchQuery,
  sanitizePromoCode,
  sanitizeEmail,
  sanitizeQuantity,
  sanitizeFullName,
  sanitizePassword,
} from '../src/utils/sanitize.js';
import {
  hashPassword,
  verifyPassword,
  hashSessionToken,
  signToken,
  verifySignedToken,
  parseCookies,
  buildSetCookie,
  hasPermission,
  createRateLimiter,
  verifyOrigin,
  verifyCsrfDoubleSubmit,
} from './auth/security.js';
import { createPaymentGateways } from './payments/gateways.js';
import {
  transitionPaymentStatus,
  resolveShippingZone,
  calculateShippingCents,
  calculateVatSnapshot,
  normalizeKenyaPhone,
  verifyStripeSignature,
} from './payments/paymentFSM.js';
import { createCommsBroker } from '../src/engines/comms/index.js';
import { recordAnalyticsEvent, buildMisSnapshotFromDb } from '../src/engines/mis/index.js';
import { createLogger } from './observability/logger.js';
import { SECURITY_HEADERS, IMMUTABLE_CACHE_CONTROL } from './securityHeaders.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const CATALOG_UI_META = new Map(
  SEED_CATALOG.map((p) => [
    p.id,
    { shortName: p.shortName, emoji: p.emoji, bg: p.bg, badge: p.badge, featured: p.featured },
  ])
);

function genId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    ...extraHeaders,
  });
  res.end(body);
}

function sendOk(res, data, status = 200, extraHeaders = {}) {
  sendJson(res, status, { ok: true, data, meta: { requestId: genId('req') } }, extraHeaders);
}

function sendErr(res, status, code, message, details = [], extraHeaders = {}) {
  sendJson(
    res,
    status,
    { ok: false, error: { code, message, details }, meta: { requestId: genId('req') } },
    extraHeaders
  );
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function parseJsonSafe(buf) {
  if (!buf || !buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    return null;
  }
}

function slugifyBlogTitle(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function matchesCategoryFilter(product, rawCategory) {
  if (!rawCategory) return true;
  const cat = String(rawCategory).trim().toLowerCase().replace(/\s+/g, '-');
  if (!cat || cat === 'all') return true;
  if (cat === 'new-arrivals') return Boolean(product.featured || product.badge === 'NEW');
  if (cat === 'best-sellers') return product.badge === 'HOT' || product.featured;
  if (cat === 'sale') return product.priceCentsUsd <= 2400 || product.badge === 'Y2K';
  if (cat === 'accessories') {
    return product.category === 'accessories' || product.category === 'jewelry' || product.category === 'bags';
  }
  return product.category.toLowerCase().replace(/\s+/g, '-') === cat;
}

export function createAppServer({
  dbPath = ':memory:',
  stripeWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET || 'whsec_local_dev_placeholder',
  sessionSecret = process.env.SESSION_SECRET || null,
  rateLimits = {},
  serveStatic = true,
  logSink,
  enforceCsrf = false,
  allowedOrigins = [],
  paymentGateways = null,
} = {}) {
  const db = bootstrapDatabase(dbPath);
  const resolvedSessionSecret = (() => {
    if (sessionSecret) return sessionSecret;
    try {
      const existing = db.prepare("SELECT value FROM runtime_config WHERE key = 'session_secret'").get();
      if (existing && existing.value) return existing.value;
      const generated = crypto.randomBytes(32).toString('hex');
      db.prepare("INSERT OR IGNORE INTO runtime_config (key, value) VALUES ('session_secret', ?)").run(generated);
      return db.prepare("SELECT value FROM runtime_config WHERE key = 'session_secret'").get()?.value || generated;
    } catch {
      return crypto.randomBytes(32).toString('hex');
    }
  })();
  const limiter = createRateLimiter(rateLimits, { db });
  const comms = createCommsBroker({ db, webhookSecret: stripeWebhookSecret });
  const gateways = paymentGateways || createPaymentGateways();
  const logger = createLogger({ sink: logSink });
  const SESSION_COOKIE = 'dh_session';
  const GUEST_COOKIE = 'dh_guest';
  const CSRF_COOKIE = 'dh_csrf';

  function ensureCsrfCookie(req, pendingCookies) {
    const cookies = parseCookies(req.headers.cookie);
    const existing = cookies[CSRF_COOKIE];
    if (existing && verifySignedToken(existing, resolvedSessionSecret)) {
      return existing;
    }
    const token = signToken(crypto.randomBytes(18).toString('base64url'), resolvedSessionSecret);
    pendingCookies.push(buildSetCookie(CSRF_COOKIE, token, { httpOnly: false, maxAge: 60 * 60 * 24 * 7 }));
    return token;
  }

  function buildRobotsTxt() {
    return [
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/',
      'Disallow: /cart',
      'Disallow: /checkout',
      'Disallow: /admin',
      '',
      'Sitemap: https://dollhouse.world/sitemap.xml',
      '',
    ].join('\n');
  }

  function escapeXml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function buildSitemapXml() {
    const rows = db
      .prepare('SELECT sku FROM products WHERE is_active = 1 AND deleted_at IS NULL AND stock_qty > 0 ORDER BY sku ASC')
      .all();
    const urls = [
      '  <url><loc>https://dollhouse.world/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>',
      ...rows.map(
        (r) =>
          `  <url><loc>https://dollhouse.world/products/${escapeXml(r.sku)}</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>`
      ),
    ];
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...urls,
      '</urlset>',
      '',
    ].join('\n');
  }

  function handleHealthLive(res) {
    return sendOk(res, { status: 'live', uptimeSec: Math.round(process.uptime()) });
  }

  function handleHealthReady(res) {
    try {
      const dbRow = db.prepare('SELECT 1 AS ok').get();
      if (!dbRow || dbRow.ok !== 1) {
        return sendErr(res, 503, 'NOT_READY', 'Database readiness probe failed.');
      }
      const metrics = comms.getMetrics ? comms.getMetrics() : {};
      const dlqDepth = typeof comms.getDlq === 'function' ? comms.getDlq().length : 0;
      return sendOk(res, {
        status: 'ready',
        checks: { db: 'ok', comms: 'ok' },
        dlqDepth,
        commsMetrics: metrics,
      });
    } catch (err) {
      return sendErr(res, 503, 'NOT_READY', err.message || 'Readiness check failed.');
    }
  }

  function mapProductRow(row, currency = DEFAULT_CURRENCY) {
    const code = resolveCurrency(currency);
    const meta = CATALOG_UI_META.get(row.product_id) || {
      shortName: row.title.toLowerCase(),
      emoji: '🛍️',
      bg: 'bg-pink-100',
      badge: 'NEW',
      featured: false,
    };
    const priceCents = code === 'USD' ? row.price_cents_usd : row.price_cents;
    return {
      id: row.product_id,
      sku: row.sku,
      title: meta.shortName,
      name: row.title,
      shortName: meta.shortName,
      description: row.description,
      category: row.category_slug || row.category_id,
      priceCents,
      priceCentsKes: row.price_cents,
      priceCentsUsd: row.price_cents_usd,
      currency: code,
      stock: row.stock_qty,
      featured: meta.featured,
      active: Boolean(row.is_active),
      emoji: meta.emoji,
      bg: meta.bg,
      badge: meta.badge,
      imageUrl: row.image_url,
    };
  }

  function getAuthUser(req) {
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE];
    if (!rawToken) return null;
    const tokenHash = hashSessionToken(rawToken);
    const row = db
      .prepare(
        `SELECT s.session_id, s.expires_at, s.revoked_at, u.user_id, u.email, u.full_name, u.role
         FROM user_sessions s
         JOIN users u ON u.user_id = s.user_id
         WHERE s.token_hash = ? AND u.deleted_at IS NULL`
      )
      .get(tokenHash);
    if (!row || row.revoked_at) return null;
    if (new Date(row.expires_at).getTime() <= Date.now()) return null;
    return {
      sessionId: row.session_id,
      userId: row.user_id,
      email: row.email,
      fullName: row.full_name,
      role: row.role,
    };
  }

  function getOrCreateGuestToken(req, pendingCookies) {
    const cookies = parseCookies(req.headers.cookie);
    const verified = verifySignedToken(cookies[GUEST_COOKIE], resolvedSessionSecret);
    if (verified) return verified;
    const token = genId('gst');
    pendingCookies.push(buildSetCookie(GUEST_COOKIE, signToken(token, resolvedSessionSecret), { maxAge: 60 * 60 * 24 * 30 }));
    return token;
  }

  function getOrCreateCart(user, guestToken, currency) {
    if (user) {
      let cart = db.prepare('SELECT * FROM carts WHERE user_id = ? AND deleted_at IS NULL').get(user.userId);
      if (!cart) {
        const cartId = genId('c');
        db.prepare('INSERT INTO carts (cart_id, user_id, guest_token, currency) VALUES (?, ?, NULL, ?)').run(
          cartId,
          user.userId,
          resolveCurrency(currency)
        );
        cart = db.prepare('SELECT * FROM carts WHERE cart_id = ?').get(cartId);
      }
      return cart;
    }

    let cart = db.prepare('SELECT * FROM carts WHERE guest_token = ?').get(guestToken);
    if (!cart) {
      const cartId = genId('c');
      db.prepare('INSERT INTO carts (cart_id, user_id, guest_token, currency) VALUES (?, NULL, ?, ?)').run(
        cartId,
        guestToken,
        resolveCurrency(currency)
      );
      cart = db.prepare('SELECT * FROM carts WHERE cart_id = ?').get(cartId);
    }
    return cart;
  }

  function mergeGuestCartIntoUser(guestToken, userId) {
    if (!guestToken) return;
    const guestCart = db.prepare('SELECT * FROM carts WHERE guest_token = ?').get(guestToken);
    if (!guestCart) return;

    db.exec('BEGIN IMMEDIATE;');
    try {
      let userCart = db.prepare('SELECT * FROM carts WHERE user_id = ? AND deleted_at IS NULL').get(userId);
      if (!userCart) {
        const newCartId = genId('c');
        db.prepare('INSERT INTO carts (cart_id, user_id, guest_token, promo_id, currency) VALUES (?, ?, NULL, ?, ?)').run(
          newCartId,
          userId,
          guestCart.promo_id,
          guestCart.currency
        );
        userCart = db.prepare('SELECT * FROM carts WHERE cart_id = ?').get(newCartId);
      }

      const guestItems = db
        .prepare(
          `SELECT ci.product_id, ci.quantity, p.stock_qty
           FROM cart_items ci
           JOIN products p ON p.product_id = ci.product_id
           WHERE ci.cart_id = ?`
        )
        .all(guestCart.cart_id);

      for (const gi of guestItems) {
        const existing = db
          .prepare('SELECT cart_item_id, quantity FROM cart_items WHERE cart_id = ? AND product_id = ?')
          .get(userCart.cart_id, gi.product_id);
        if (existing) {
          const capped = Math.min(existing.quantity + gi.quantity, gi.stock_qty, 99);
          if (capped > 0) {
            db.prepare('UPDATE cart_items SET quantity = ? WHERE cart_item_id = ?').run(capped, existing.cart_item_id);
          }
        } else {
          const capped = Math.min(gi.quantity, gi.stock_qty, 99);
          if (capped > 0) {
            db.prepare('INSERT INTO cart_items (cart_item_id, cart_id, product_id, quantity) VALUES (?, ?, ?, ?)').run(
              genId('ci'),
              userCart.cart_id,
              gi.product_id,
              capped
            );
          }
        }
      }

      if (!userCart.promo_id && guestCart.promo_id) {
        db.prepare('UPDATE carts SET promo_id = ? WHERE cart_id = ?').run(guestCart.promo_id, userCart.cart_id);
      }

      db.prepare('DELETE FROM carts WHERE cart_id = ?').run(guestCart.cart_id);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  function serializeDbCart(cartRow, overrideCurrency = null) {
    const currency = resolveCurrency(overrideCurrency || cartRow.currency || DEFAULT_CURRENCY);
    if (overrideCurrency && cartRow.currency !== currency) {
      db.prepare('UPDATE carts SET currency = ?, updated_at = strftime(\'%Y-%m-%dT%H:%M:%fZ\', \'now\') WHERE cart_id = ?').run(
        currency,
        cartRow.cart_id
      );
    }

    const rows = db
      .prepare(
        `SELECT ci.cart_item_id, ci.product_id, ci.quantity, p.sku, p.title, p.price_cents, p.price_cents_usd, p.stock_qty
         FROM cart_items ci
         JOIN products p ON p.product_id = ci.product_id
         WHERE ci.cart_id = ?
         ORDER BY ci.added_at ASC`
      )
      .all(cartRow.cart_id);

    const items = rows.map((r) => {
      const meta = CATALOG_UI_META.get(r.product_id) || { shortName: r.title.toLowerCase(), emoji: '🛍️' };
      const unitPriceCents = currency === 'USD' ? r.price_cents_usd : r.price_cents;
      const lineTotalCents = unitPriceCents * r.quantity;
      return {
        productId: r.product_id,
        id: r.product_id,
        sku: r.sku,
        title: meta.shortName,
        name: meta.shortName,
        fullName: r.title,
        emoji: meta.emoji,
        stock: r.stock_qty,
        unitPriceCents,
        priceCentsKes: r.price_cents,
        priceCentsUsd: r.price_cents_usd,
        quantity: r.quantity,
        lineTotalCents,
        formattedUnitPrice: formatMoney(unitPriceCents, currency),
        formattedLineTotal: formatMoney(lineTotalCents, currency),
      };
    });

    let promo = null;
    let discountRate = 0;
    if (cartRow.promo_id) {
      const pr = db.prepare('SELECT * FROM promo_codes WHERE promo_id = ? AND is_active = 1').get(cartRow.promo_id);
      if (pr && pr.discount_type === 'percent') {
        discountRate = pr.discount_value / 100;
        promo = {
          code: pr.code,
          discountRate,
          label: `${pr.discount_value}% off ur whole cart`,
        };
      }
    }

    const totals = computeCartTotals({ items, discountRate, shippingCents: 0, taxCents: 0 });
    const itemCount = items.reduce((acc, i) => acc + i.quantity, 0);
    const cfg = CURRENCY_CONFIG[currency];
    const netCents = totals.subtotalCents - totals.discountCents;
    const freeShippingEligible = netCents >= cfg.freeShippingThresholdCents;
    const remaining = Math.max(0, cfg.freeShippingThresholdCents - netCents);

    return {
      cartId: cartRow.cart_id,
      currency,
      itemCount,
      items,
      promo: promo ? { ...promo, discountCents: totals.discountCents } : null,
      ...totals,
      freeShippingEligible,
      freeShippingThresholdCents: cfg.freeShippingThresholdCents,
      freeShippingRemainingCents: remaining,
      formattedSubtotal: formatMoney(totals.subtotalCents, currency),
      formattedDiscount: formatMoney(-totals.discountCents, currency),
      formattedTotal: formatMoney(totals.totalCents, currency),
    };
  }

  function createSessionForUser(userId) {
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = hashSessionToken(rawToken);
    const sessionId = genId('sess');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare('INSERT INTO user_sessions (session_id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)').run(
      sessionId,
      userId,
      tokenHash,
      expiresAt
    );
    return {
      sessionId,
      cookie: buildSetCookie(SESSION_COOKIE, rawToken, { maxAge: 7 * 24 * 60 * 60 }),
    };
  }

  function serveStaticFile(reqPath, res) {
    const decoded = decodeURIComponent(reqPath);
    const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
    const resolved = path.resolve(ROOT_DIR, rel);
    if (resolved !== ROOT_DIR && !resolved.startsWith(ROOT_DIR + path.sep)) {
      res.writeHead(403, SECURITY_HEADERS);
      res.end('Forbidden');
      return;
    }
    fs.stat(resolved, (err, stats) => {
      if (err || !stats.isFile()) {
        res.writeHead(404, SECURITY_HEADERS);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(resolved).toLowerCase();
      const headers = {
        ...SECURITY_HEADERS,
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      };
      if (decoded.startsWith('/assets/')) {
        headers['Cache-Control'] = IMMUTABLE_CACHE_CONTROL;
      }
      res.writeHead(200, headers);
      fs.createReadStream(resolved).pipe(res);
    });
  }

  async function handleApi(req, res, url) {
    const method = (req.method || 'GET').toUpperCase();
    const pathname = url.pathname.replace(/^\/api\/v1/, '') || '/';
    const ip = req.socket.remoteAddress || '127.0.0.1';
    const pendingCookies = [];
    const cookieHeaders = () => (pendingCookies.length ? { 'Set-Cookie': pendingCookies } : {});

    // Rate limiting
    const bucket = pathname.startsWith('/auth/')
      ? 'auth'
      : pathname === '/cart/promo'
      ? 'promo'
      : pathname === '/newsletter/subscribe'
      ? 'newsletter'
      : 'api';
    if (!limiter.check(bucket, ip)) {
      return sendErr(res, 429, 'RATE_LIMITED', 'whoa slow down! too many tries, wait a sec & retry.');
    }

    // GET /auth/csrf — issue readable double-submit CSRF cookie + current session summary (IMP-04)
    if (method === 'GET' && pathname === '/auth/csrf') {
      const csrfToken = ensureCsrfCookie(req, pendingCookies);
      const user = getAuthUser(req);
      return sendOk(
        res,
        {
          csrfToken,
          user: user ? { userId: user.userId, email: user.email, fullName: user.fullName, role: user.role } : null,
        },
        200,
        cookieHeaders()
      );
    }

    // CSRF Origin/Referer + Double-Submit enforcement on state-mutating routes (exempts gateway webhooks)
    const isMutating = method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE';
    const isWebhook = pathname === '/webhooks/mpesa' || pathname === '/webhooks/stripe';
    if (isMutating && !isWebhook) {
      if (!verifyOrigin(req, allowedOrigins)) {
        return sendErr(res, 403, 'CSRF_FORBIDDEN', 'Cross-origin request blocked.');
      }
      if (!verifyCsrfDoubleSubmit(req, resolvedSessionSecret, { required: enforceCsrf })) {
        return sendErr(res, 403, 'CSRF_FORBIDDEN', 'Invalid or missing CSRF token.');
      }
    }

    // GET /health, /health/live, /health/ready
    if (method === 'GET' && pathname === '/health') {
      return sendOk(res, { status: 'ok', uptimeSec: Math.round(process.uptime()) });
    }
    if (method === 'GET' && pathname === '/health/live') {
      return handleHealthLive(res);
    }
    if (method === 'GET' && pathname === '/health/ready') {
      return handleHealthReady(res);
    }

    // GET /products
    if (method === 'GET' && pathname === '/products') {
      const currency = resolveCurrency(url.searchParams.get('currency') || DEFAULT_CURRENCY);
      const category = url.searchParams.get('category') || '';
      const qCheck = sanitizeSearchQuery(url.searchParams.get('q') || '');
      const qLower = qCheck.value.toLowerCase();
      const sort = url.searchParams.get('sort') || '';

      const rows = db
        .prepare(
          `SELECT p.*, c.slug AS category_slug
           FROM products p
           JOIN categories c ON c.category_id = p.category_id
           WHERE p.is_active = 1 AND p.deleted_at IS NULL`
        )
        .all();

      let items = rows.map((r) => mapProductRow(r, currency));
      if (qLower) {
        items = items.filter(
          (p) =>
            p.name.toLowerCase().includes(qLower) ||
            p.shortName.toLowerCase().includes(qLower) ||
            p.category.toLowerCase().includes(qLower) ||
            p.sku.toLowerCase().includes(qLower)
        );
      }
      items = items.filter((p) => matchesCategoryFilter(p, category));
      if (sort === 'price-asc') items.sort((a, b) => a.priceCents - b.priceCents);
      if (sort === 'price-desc') items.sort((a, b) => b.priceCents - a.priceCents);

      return sendOk(res, { items, total: items.length, currency });
    }

    // GET /products/:id
    const prodMatch = pathname.match(/^\/products\/([^/]+)$/);
    if (method === 'GET' && prodMatch) {
      const idOrSku = decodeURIComponent(prodMatch[1]);
      const currency = resolveCurrency(url.searchParams.get('currency') || DEFAULT_CURRENCY);
      const row = db
        .prepare(
          `SELECT p.*, c.slug AS category_slug
           FROM products p
           JOIN categories c ON c.category_id = p.category_id
           WHERE (p.product_id = ? OR p.sku = ?) AND p.deleted_at IS NULL`
        )
        .get(idOrSku, idOrSku);
      if (!row) return sendErr(res, 404, 'NOT_FOUND', `Product "${idOrSku}" not found.`);
      return sendOk(res, mapProductRow(row, currency));
    }

    // GET /playlist
    if (method === 'GET' && pathname === '/playlist') {
      const rows = db
        .prepare('SELECT * FROM playlist_tracks WHERE is_active = 1 ORDER BY track_number ASC')
        .all();
      const tracks = rows.map((t) => ({
        id: t.track_id,
        num: String(t.track_number).padStart(2, '0'),
        title: t.title,
        artist: t.artist,
        durationSec: t.duration_sec,
        duration: `${Math.floor(t.duration_sec / 60)}:${String(t.duration_sec % 60).padStart(2, '0')}`,
        audioUrl: t.audio_url,
      }));
      return sendOk(res, { tracks });
    }

    // GET /messages/latest
    if (method === 'GET' && pathname === '/messages/latest') {
      return sendOk(res, {
        id: 'msg_y2k_drop',
        title: 'new message!',
        body: 'you have (1) new message',
        promoCode: 'Y2KBABE10',
        promoLabel: '10% off ur whole cart ♡',
      });
    }

    // Blog helper (hydrates real featured catalog SKUs in requested currency)
    const mapBlogRow = (row, currency = DEFAULT_CURRENCY) => {
      let featuredIds = [];
      try {
        const parsed = JSON.parse(row.featured_product_ids_json || '[]');
        featuredIds = Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
      } catch {
        featuredIds = [];
      }
      const featuredProducts = [];
      for (const pid of featuredIds.slice(0, 6)) {
        const prodRow = db
          .prepare(
            `SELECT p.*, c.slug AS category_slug
             FROM products p
             JOIN categories c ON c.category_id = p.category_id
             WHERE (p.product_id = ? OR p.sku = ?) AND p.is_active = 1 AND p.deleted_at IS NULL`
          )
          .get(pid, pid);
        if (prodRow) featuredProducts.push(mapProductRow(prodRow, currency));
      }
      const bodyText = String(row.body_markdown || '');
      return {
        postId: row.post_id,
        slug: row.slug,
        title: row.title,
        excerpt: row.excerpt,
        body: bodyText,
        paragraphs: bodyText
          .split(/\n\n+/)
          .map((p) => p.trim())
          .filter(Boolean),
        category: row.category,
        authorName: row.author_name,
        isPublished: Boolean(row.is_published),
        publishedAt: row.published_at,
        updatedAt: row.updated_at,
        featuredProductIds: featuredIds,
        featuredProducts,
      };
    };

    // GET /blog
    if (method === 'GET' && pathname === '/blog') {
      const currency = resolveCurrency(url.searchParams.get('currency') || DEFAULT_CURRENCY);
      const qCheck = sanitizeSearchQuery(url.searchParams.get('q') || '');
      const qLower = qCheck.value.toLowerCase();
      const cat = String(url.searchParams.get('category') || '').trim().toLowerCase();
      const includeDraftsParam = url.searchParams.get('includeDrafts') === '1';
      const viewer = includeDraftsParam ? getAuthUser(req) : null;
      const allowDrafts = Boolean(viewer && hasPermission(viewer.role, 'blog:write'));

      const sql = allowDrafts
        ? 'SELECT * FROM blog_posts WHERE deleted_at IS NULL ORDER BY published_at DESC'
        : 'SELECT * FROM blog_posts WHERE deleted_at IS NULL AND is_published = 1 ORDER BY published_at DESC';
      let rows = db.prepare(sql).all();
      if (cat && cat !== 'all') {
        rows = rows.filter((r) => String(r.category || '').toLowerCase() === cat);
      }
      if (qLower) {
        rows = rows.filter(
          (r) =>
            String(r.title || '').toLowerCase().includes(qLower) ||
            String(r.excerpt || '').toLowerCase().includes(qLower) ||
            String(r.body_markdown || '').toLowerCase().includes(qLower)
        );
      }
      const items = rows.map((r) => mapBlogRow(r, currency));
      return sendOk(res, { items, total: items.length });
    }

    // GET /blog/:slug
    const blogGetMatch = pathname.match(/^\/blog\/([^/]+)$/);
    if (method === 'GET' && blogGetMatch) {
      const slugOrId = decodeURIComponent(blogGetMatch[1]);
      const currency = resolveCurrency(url.searchParams.get('currency') || DEFAULT_CURRENCY);
      const viewer = getAuthUser(req);
      const canDraft = Boolean(viewer && hasPermission(viewer.role, 'blog:write'));
      const row = canDraft
        ? db
            .prepare('SELECT * FROM blog_posts WHERE (slug = ? OR post_id = ?) AND deleted_at IS NULL')
            .get(slugOrId, slugOrId)
        : db
            .prepare('SELECT * FROM blog_posts WHERE (slug = ? OR post_id = ?) AND deleted_at IS NULL AND is_published = 1')
            .get(slugOrId, slugOrId);
      if (!row) return sendErr(res, 404, 'NOT_FOUND', `Blog post "${slugOrId}" not found.`);
      return sendOk(res, mapBlogRow(row, currency));
    }

    // Parse raw body for all mutating endpoints
    const rawBody = await readRawBody(req);

    // Stripe Webhook (MUST verify raw bytes BEFORE JSON parse)
    if (method === 'POST' && pathname === '/webhooks/stripe') {
      const sigHeader = req.headers['stripe-signature'];
      if (!verifyStripeSignature(rawBody, sigHeader, stripeWebhookSecret)) {
        return sendErr(res, 400, 'INVALID_SIGNATURE', 'Invalid Stripe webhook signature.');
      }
      const event = parseJsonSafe(rawBody);
      if (!event || !event.id || !event.type) {
        return sendErr(res, 400, 'BAD_REQUEST', 'Malformed Stripe event payload.');
      }

      db.exec('BEGIN IMMEDIATE;');
      try {
        const ins = db
          .prepare(
            `INSERT OR IGNORE INTO payment_events (event_id, provider, provider_event_id, idempotency_key, payload_json, status)
             VALUES (?, 'stripe', ?, ?, ?, 'PROCESSING')`
          )
          .run(genId('pe'), event.id, event.id, rawBody.toString('utf8'));
        if (ins.changes === 0) {
          db.exec('COMMIT;');
          return sendJson(res, 200, { status: 'noop', message: 'Event already recorded' });
        }

        if (event.type === 'payment_intent.succeeded') {
          const obj = event.data?.object || {};
          const orderId = obj.metadata?.orderId;
          const payment = db
            .prepare("SELECT * FROM payments WHERE order_id = ? AND provider = 'stripe' ORDER BY created_at DESC LIMIT 1")
            .get(orderId);
          const order = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderId);
          if (!payment || !order || obj.amount_received !== order.total_cents) {
            throw new Error('INCONSISTENT_LEDGER_STATE');
          }
          const nextStatus = transitionPaymentStatus(payment.status, 'paid');
          db.prepare("UPDATE payments SET status = ?, provider_reference = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE payment_id = ?").run(
            nextStatus,
            obj.id || payment.provider_reference,
            payment.payment_id
          );
          db.prepare("UPDATE orders SET status = 'paid' WHERE order_id = ?").run(orderId);
        }

        db.prepare("UPDATE payment_events SET status = 'PROCESSED' WHERE provider = 'stripe' AND provider_event_id = ?").run(event.id);
        db.exec('COMMIT;');
        return sendOk(res, { received: true });
      } catch (err) {
        db.exec('ROLLBACK;');
        return sendErr(res, 400, err.message === 'INCONSISTENT_LEDGER_STATE' ? 'INCONSISTENT_LEDGER_STATE' : 'BAD_REQUEST', err.message);
      }
    }

    const body = parseJsonSafe(rawBody);
    if (body === null) {
      return sendErr(res, 400, 'BAD_REQUEST', 'Invalid JSON body.');
    }

    // M-PESA Webhook
    if (method === 'POST' && pathname === '/webhooks/mpesa') {
      const cb = body?.Body?.stkCallback;
      if (!cb || !cb.CheckoutRequestID) {
        return sendErr(res, 400, 'BAD_REQUEST', 'Malformed M-PESA callback.');
      }
      const eventKey = `${cb.CheckoutRequestID}:${cb.ResultCode}`;

      db.exec('BEGIN IMMEDIATE;');
      try {
        const ins = db
          .prepare(
            `INSERT OR IGNORE INTO payment_events (event_id, provider, provider_event_id, idempotency_key, payload_json, status)
             VALUES (?, 'mpesa', ?, ?, ?, 'PROCESSING')`
          )
          .run(genId('pe'), eventKey, eventKey, JSON.stringify(body));
        if (ins.changes === 0) {
          db.exec('COMMIT;');
          return sendJson(res, 200, { status: 'noop', message: 'Event already recorded' });
        }

        const payment = db
          .prepare("SELECT * FROM payments WHERE provider = 'mpesa' AND provider_reference = ?")
          .get(cb.CheckoutRequestID);

        if (payment) {
          if (cb.ResultCode === 0) {
            const nextStatus = transitionPaymentStatus(payment.status, 'paid');
            db.prepare("UPDATE payments SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE payment_id = ?").run(
              nextStatus,
              payment.payment_id
            );
            db.prepare("UPDATE orders SET status = 'paid' WHERE order_id = ?").run(payment.order_id);
          } else {
            const nextStatus = transitionPaymentStatus(payment.status, 'failed');
            db.prepare("UPDATE payments SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE payment_id = ?").run(
              nextStatus,
              payment.payment_id
            );
            db.prepare("UPDATE orders SET status = 'cancelled' WHERE order_id = ?").run(payment.order_id);
            const items = db.prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ?').all(payment.order_id);
            for (const it of items) {
              db.prepare('UPDATE products SET stock_qty = stock_qty + ? WHERE product_id = ?').run(it.quantity, it.product_id);
            }
          }
        }

        db.prepare("UPDATE payment_events SET status = 'PROCESSED' WHERE provider = 'mpesa' AND provider_event_id = ?").run(eventKey);
        db.exec('COMMIT;');
        if (payment && cb.ResultCode !== 0) {
          comms.publishEvent({
            eventType: 'PAYMENT_FAILED',
            correlationId: `pay_fail_${eventKey}`,
            recipient: payment.order_id,
            payload: { orderId: payment.order_id, resultCode: cb.ResultCode, resultDesc: cb.ResultDesc },
          });
          await comms.drainQueue();
        }
        return sendJson(res, 200, { ResultCode: 0, ResultDesc: 'Accepted' });
      } catch (err) {
        db.exec('ROLLBACK;');
        return sendErr(res, 500, 'SERVER_ERROR', err.message);
      }
    }

    // AUTH: Register (distinct codes, strict password/name validation)
    if (method === 'POST' && pathname === '/auth/register') {
      const nameCheck = sanitizeFullName(body.fullName === undefined ? 'Dollhouse Babe' : body.fullName);
      if (!nameCheck.valid) return sendErr(res, 400, 'INVALID_NAME', nameCheck.error);
      const emailCheck = sanitizeEmail(body.email);
      if (!emailCheck.valid) return sendErr(res, 400, 'INVALID_EMAIL', emailCheck.error);
      const pwCheck = sanitizePassword(body.password, { isRegister: true });
      if (!pwCheck.valid) return sendErr(res, 400, pwCheck.code, pwCheck.error);

      const existing = db.prepare('SELECT user_id, deleted_at FROM users WHERE email = ?').get(emailCheck.value);
      if (existing) {
        return sendErr(res, 409, 'EMAIL_EXISTS', 'An account with this email already exists.');
      }

      const userId = genId('u');
      const fullName = nameCheck.value;
      const pwHash = hashPassword(pwCheck.value);
      db.prepare('INSERT INTO users (user_id, email, password_hash, full_name, role) VALUES (?, ?, ?, ?, \'customer\')').run(
        userId,
        emailCheck.value,
        pwHash,
        fullName
      );

      const cookies = parseCookies(req.headers.cookie);
      const guestToken = verifySignedToken(cookies[GUEST_COOKIE], resolvedSessionSecret);
      mergeGuestCartIntoUser(guestToken, userId);

      const sess = createSessionForUser(userId);
      pendingCookies.push(sess.cookie);
      return sendOk(res, { user: { userId, email: emailCheck.value, fullName, role: 'customer' } }, 201, cookieHeaders());
    }

    // AUTH: Login (rejects deactivated soft-deleted users & returns distinct codes)
    if (method === 'POST' && pathname === '/auth/login') {
      const emailCheck = sanitizeEmail(body.email);
      if (!emailCheck.valid) return sendErr(res, 400, 'INVALID_EMAIL', emailCheck.error);
      const pwCheck = sanitizePassword(body.password, { isRegister: false });
      if (!pwCheck.valid) return sendErr(res, 400, pwCheck.code, pwCheck.error);

      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(emailCheck.value);
      if (!user) {
        return sendErr(res, 401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
      }
      if (user.deleted_at) {
        return sendErr(res, 401, 'ACCOUNT_DEACTIVATED', 'This account has been deactivated.');
      }
      if (!verifyPassword(pwCheck.value, user.password_hash)) {
        return sendErr(res, 401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
      }

      const cookies = parseCookies(req.headers.cookie);
      const guestToken = verifySignedToken(cookies[GUEST_COOKIE], resolvedSessionSecret);
      mergeGuestCartIntoUser(guestToken, user.user_id);

      const sess = createSessionForUser(user.user_id);
      pendingCookies.push(sess.cookie);
      return sendOk(
        res,
        { user: { userId: user.user_id, email: user.email, fullName: user.full_name, role: user.role } },
        200,
        cookieHeaders()
      );
    }

    // AUTH: Logout
    if (method === 'POST' && pathname === '/auth/logout') {
      const user = getAuthUser(req);
      if (user) {
        db.prepare("UPDATE user_sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE session_id = ?").run(
          user.sessionId
        );
      }
      pendingCookies.push(buildSetCookie(SESSION_COOKIE, '', { maxAge: 0 }));
      return sendOk(res, { loggedOut: true }, 200, cookieHeaders());
    }

    // AUTH: Me
    if (method === 'GET' && pathname === '/auth/me') {
      const user = getAuthUser(req);
      if (!user) return sendErr(res, 401, 'UNAUTHORIZED', 'Authentication required.');
      return sendOk(res, {
        user: { userId: user.userId, email: user.email, fullName: user.fullName, role: user.role },
      });
    }

    // DPA / GDPR: GET /me/export?format=json|csv (IMP-05)
    if (method === 'GET' && pathname === '/me/export') {
      const user = getAuthUser(req);
      if (!user) return sendErr(res, 401, 'UNAUTHORIZED', 'Authentication required.');
      const profile = db
        .prepare('SELECT user_id, email, full_name, role, created_at FROM users WHERE user_id = ?')
        .get(user.userId);
      const orders = db
        .prepare('SELECT order_id, status, currency, subtotal_cents, discount_cents, shipping_cents, tax_cents, total_cents, tax_rate_bps, total_refunded_cents, created_at FROM orders WHERE user_id = ? ORDER BY created_at DESC')
        .all(user.userId);
      const sessRow = db
        .prepare('SELECT COUNT(*) AS cnt FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL')
        .get(user.userId);
      const exportedAt = new Date().toISOString();
      const format = (url.searchParams.get('format') || 'json').toLowerCase();

      if (format === 'csv') {
        const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const lines = [
          'record_type,id,email,full_name,status,currency,total_cents,created_at',
          ['user', profile.user_id, profile.email, profile.full_name, profile.role, '', '', profile.created_at]
            .map(csvCell)
            .join(','),
          ...orders.map((o) =>
            ['order', o.order_id, profile.email, profile.full_name, o.status, o.currency, o.total_cents, o.created_at]
              .map(csvCell)
              .join(',')
          ),
        ];
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="dollhouse-export-${user.userId}.csv"`,
        });
        res.end(lines.join('\n') + '\n');
        return;
      }

      return sendOk(res, {
        user: profile,
        orders,
        sessionsCount: Number(sessRow?.cnt || 0),
        exportedAt,
      });
    }

    // DPA / GDPR: DELETE /me — TRUE SOFT DELETE ONLY (never permanently deletes records)
    if (method === 'DELETE' && pathname === '/me') {
      const user = getAuthUser(req);
      if (!user) return sendErr(res, 401, 'UNAUTHORIZED', 'Authentication required.');
      const deletedAt = new Date().toISOString();

      db.exec('BEGIN IMMEDIATE;');
      try {
        db.prepare('UPDATE users SET deleted_at = ?, updated_at = ? WHERE user_id = ?').run(
          deletedAt,
          deletedAt,
          user.userId
        );
        db.prepare(
          "UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL"
        ).run(deletedAt, user.userId);
        db.prepare('UPDATE carts SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND deleted_at IS NULL').run(
          deletedAt,
          deletedAt,
          user.userId
        );
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        return sendErr(res, 500, 'SERVER_ERROR', err.message);
      }

      pendingCookies.push(buildSetCookie(SESSION_COOKIE, '', { maxAge: 0 }));
      return sendOk(res, { softDeleted: true, userId: user.userId, deletedAt }, 200, cookieHeaders());
    }

    // ADMIN: Create Product (RBAC protected)
    if (method === 'POST' && pathname === '/admin/products') {
      const user = getAuthUser(req);
      if (!user) return sendErr(res, 401, 'UNAUTHORIZED', 'Authentication required.');
      if (!hasPermission(user.role, 'products:write')) {
        return sendErr(res, 403, 'FORBIDDEN', 'Admin role required.');
      }
      const { sku, title, categoryId = 'bags', priceCentsKes, priceCentsUsd, stockQty = 0, description = '' } = body;
      if (!sku || !title || !Number.isInteger(priceCentsKes) || !Number.isInteger(priceCentsUsd)) {
        return sendErr(res, 400, 'BAD_REQUEST', 'Invalid product fields.');
      }
      const productId = genId('prod');
      db.prepare(
        `INSERT INTO products (product_id, sku, category_id, title, description, price_cents, price_cents_usd, stock_qty, image_url, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      ).run(productId, sku, categoryId, title, description, priceCentsKes, priceCentsUsd, stockQty, `/assets/products/${productId}.webp`);
      const row = db.prepare('SELECT p.*, c.slug AS category_slug FROM products p JOIN categories c ON c.category_id = p.category_id WHERE p.product_id = ?').get(productId);
      return sendOk(res, mapProductRow(row, 'KES'), 201);
    }

    // ADMIN: Comms Dead-Letter Queue (RBAC: dlq:replay)
    if (method === 'GET' && pathname === '/admin/comms/dlq') {
      const authUser = getAuthUser(req);
      if (!authUser) return sendErr(res, 401, 'UNAUTHORIZED', 'Authentication required.');
      if (!hasPermission(authUser.role, 'dlq:replay')) {
        return sendErr(res, 403, 'FORBIDDEN', 'Admin role required.');
      }
      return sendOk(res, { items: comms.getDlq() });
    }

    if (method === 'POST' && pathname === '/admin/comms/dlq/replay') {
      const authUser = getAuthUser(req);
      if (!authUser) return sendErr(res, 401, 'UNAUTHORIZED', 'Authentication required.');
      if (!hasPermission(authUser.role, 'dlq:replay')) {
        return sendErr(res, 403, 'FORBIDDEN', 'Admin role required.');
      }
      const result = await comms.replayDlq(body.messageId || null);
      return sendOk(res, result);
    }

    // BLOG ADMIN CRUD (RBAC: blog:write; soft-delete ONLY on DELETE)
    if (method === 'POST' && pathname === '/blog') {
      const authUser = getAuthUser(req);
      if (!authUser) return sendErr(res, 401, 'UNAUTHORIZED', 'Authentication required.');
      if (!hasPermission(authUser.role, 'blog:write')) {
        return sendErr(res, 403, 'FORBIDDEN', 'Admin role required.');
      }
      const title = stripInvisibleChars(String(body.title || '')).trim();
      const excerpt = stripInvisibleChars(String(body.excerpt || '')).trim();
      const bodyText = stripInvisibleChars(String(body.body || '')).trim();
      const slug = slugifyBlogTitle(body.slug || title);
      const category = String(body.category || 'style').trim().toLowerCase();
      if (title.length < 3 || title.length > 140) {
        return sendErr(res, 400, 'BAD_REQUEST', 'Title must be 3–140 characters.');
      }
      if (excerpt.length < 3 || excerpt.length > 300) {
        return sendErr(res, 400, 'BAD_REQUEST', 'Excerpt must be 3–300 characters.');
      }
      if (bodyText.length < 10 || bodyText.length > 10000) {
        return sendErr(res, 400, 'BAD_REQUEST', 'Article body must be 10–10,000 characters.');
      }
      if (slug.length < 3 || !/^[a-z0-9-]+$/.test(slug)) {
        return sendErr(res, 400, 'BAD_REQUEST', 'Slug must be at least 3 alphanumeric characters.');
      }
      if (!BLOG_CATEGORIES.includes(category)) {
        return sendErr(res, 400, 'BAD_REQUEST', `Category must be one of: ${BLOG_CATEGORIES.join(', ')}.`);
      }
      const existing = db.prepare('SELECT 1 FROM blog_posts WHERE slug = ?').get(slug);
      if (existing) {
        return sendErr(res, 409, 'SLUG_EXISTS', 'A blog post with this slug already exists.');
      }
      const featuredIds = Array.isArray(body.featuredProductIds)
        ? body.featuredProductIds.filter((id) => typeof id === 'string' && id.trim()).slice(0, 6)
        : [];
      const isPublished = body.isPublished === false ? 0 : 1;
      const postId = genId('post');
      const authorName = stripInvisibleChars(String(body.authorName || authUser.fullName || 'dollhouse editorial')).trim().slice(0, 80) || 'dollhouse editorial';
      db.prepare(
        `INSERT INTO blog_posts
          (post_id, slug, title, excerpt, body_markdown, category, featured_product_ids_json, author_name, is_published)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(postId, slug, title, excerpt, bodyText, category, JSON.stringify(featuredIds), authorName, isPublished);
      const created = db.prepare('SELECT * FROM blog_posts WHERE post_id = ?').get(postId);
      const currency = resolveCurrency(body.currency || DEFAULT_CURRENCY);
      return sendOk(res, mapBlogRow(created, currency), 201);
    }

    const blogMutMatch = pathname.match(/^\/blog\/([^/]+)$/);
    if (blogMutMatch && (method === 'PATCH' || method === 'DELETE')) {
      const authUser = getAuthUser(req);
      if (!authUser) return sendErr(res, 401, 'UNAUTHORIZED', 'Authentication required.');
      if (!hasPermission(authUser.role, 'blog:write')) {
        return sendErr(res, 403, 'FORBIDDEN', 'Admin role required.');
      }
      const slugOrId = decodeURIComponent(blogMutMatch[1]);
      const row = db
        .prepare('SELECT * FROM blog_posts WHERE (slug = ? OR post_id = ?) AND deleted_at IS NULL')
        .get(slugOrId, slugOrId);
      if (!row) return sendErr(res, 404, 'NOT_FOUND', `Blog post "${slugOrId}" not found.`);

      if (method === 'DELETE') {
        const deletedAt = new Date().toISOString();
        db.prepare(
          "UPDATE blog_posts SET deleted_at = ?, is_published = 0, updated_at = ? WHERE post_id = ? AND deleted_at IS NULL"
        ).run(deletedAt, deletedAt, row.post_id);
        return sendOk(res, { softDeleted: true, postId: row.post_id, slug: row.slug, deletedAt });
      }

      const nextTitle = body.title !== undefined ? stripInvisibleChars(String(body.title)).trim() : row.title;
      const nextExcerpt = body.excerpt !== undefined ? stripInvisibleChars(String(body.excerpt)).trim() : row.excerpt;
      const nextBody = body.body !== undefined ? stripInvisibleChars(String(body.body)).trim() : row.body_markdown;
      const nextCategory = body.category !== undefined ? String(body.category).trim().toLowerCase() : row.category;
      const nextFeatured =
        body.featuredProductIds !== undefined && Array.isArray(body.featuredProductIds)
          ? JSON.stringify(body.featuredProductIds.filter((id) => typeof id === 'string' && id.trim()).slice(0, 6))
          : row.featured_product_ids_json;
      const nextPublished = body.isPublished !== undefined ? (body.isPublished ? 1 : 0) : row.is_published;
      if (nextTitle.length < 3 || nextTitle.length > 140) {
        return sendErr(res, 400, 'BAD_REQUEST', 'Title must be 3–140 characters.');
      }
      if (nextExcerpt.length < 3 || nextExcerpt.length > 300) {
        return sendErr(res, 400, 'BAD_REQUEST', 'Excerpt must be 3–300 characters.');
      }
      if (nextBody.length < 10 || nextBody.length > 10000) {
        return sendErr(res, 400, 'BAD_REQUEST', 'Article body must be 10–10,000 characters.');
      }
      if (!BLOG_CATEGORIES.includes(nextCategory)) {
        return sendErr(res, 400, 'BAD_REQUEST', `Category must be one of: ${BLOG_CATEGORIES.join(', ')}.`);
      }
      const updatedAt = new Date().toISOString();
      db.prepare(
        `UPDATE blog_posts
         SET title = ?, excerpt = ?, body_markdown = ?, category = ?, featured_product_ids_json = ?, is_published = ?, updated_at = ?
         WHERE post_id = ?`
      ).run(nextTitle, nextExcerpt, nextBody, nextCategory, nextFeatured, nextPublished, updatedAt, row.post_id);
      const updated = db.prepare('SELECT * FROM blog_posts WHERE post_id = ?').get(row.post_id);
      return sendOk(res, mapBlogRow(updated, resolveCurrency(body.currency || DEFAULT_CURRENCY)));
    }

    // ANALYTICS: Record TPS telemetry event
    if (method === 'POST' && pathname === '/analytics/events') {
      if (!body.sessionId || !body.eventName) {
        return sendErr(res, 400, 'BAD_REQUEST', 'sessionId and eventName are required.');
      }
      const authUser = getAuthUser(req);
      const eventId = recordAnalyticsEvent(db, {
        sessionId: String(body.sessionId).slice(0, 64),
        userId: authUser ? authUser.userId : null,
        eventName: String(body.eventName).slice(0, 64),
        entityType: body.entityType ? String(body.entityType).slice(0, 64) : null,
        entityId: body.entityId ? String(body.entityId).slice(0, 64) : null,
        metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : {},
      });
      return sendOk(res, { eventId }, 201);
    }

    // ADMIN: MIS / DSS KPIs (RBAC: mis:read)
    if (method === 'GET' && pathname === '/admin/mis/kpis') {
      const authUser = getAuthUser(req);
      if (!authUser) return sendErr(res, 401, 'UNAUTHORIZED', 'Authentication required.');
      if (!hasPermission(authUser.role, 'mis:read')) {
        return sendErr(res, 403, 'FORBIDDEN', 'Admin role required.');
      }
      const currency = url.searchParams.get('currency') || DEFAULT_CURRENCY;
      return sendOk(res, buildMisSnapshotFromDb(db, { currency }));
    }

    // CART Endpoints
    const user = getAuthUser(req);
    const guestToken = user ? null : getOrCreateGuestToken(req, pendingCookies);

    // GET /cart
    if (method === 'GET' && pathname === '/cart') {
      const cart = getOrCreateCart(user, guestToken, url.searchParams.get('currency') || DEFAULT_CURRENCY);
      return sendOk(res, serializeDbCart(cart, url.searchParams.get('currency')), 200, cookieHeaders());
    }

    // POST /cart/items
    if (method === 'POST' && pathname === '/cart/items') {
      const cart = getOrCreateCart(user, guestToken, body.currency || DEFAULT_CURRENCY);
      const product = db
        .prepare('SELECT * FROM products WHERE (product_id = ? OR sku = ?) AND deleted_at IS NULL')
        .get(body.productId, body.productId);
      if (!product) return sendErr(res, 404, 'NOT_FOUND', 'Product not found.', [], cookieHeaders());

      const qtyCheck = sanitizeQuantity(body.quantity ?? 1, product.stock_qty);
      if (!qtyCheck.valid || qtyCheck.remove) {
        const code = qtyCheck.error?.includes('stock') ? 'OUT_OF_STOCK' : 'INVALID_QUANTITY';
        return sendErr(res, code === 'OUT_OF_STOCK' ? 409 : 400, code, qtyCheck.error, [], cookieHeaders());
      }
      const existing = db
        .prepare('SELECT cart_item_id, quantity FROM cart_items WHERE cart_id = ? AND product_id = ?')
        .get(cart.cart_id, product.product_id);
      const nextQty = (existing ? existing.quantity : 0) + qtyCheck.value;
      if (nextQty > product.stock_qty) {
        return sendErr(res, 409, 'OUT_OF_STOCK', `Only ${product.stock_qty} left in stock.`, [], cookieHeaders());
      }

      if (existing) {
        db.prepare('UPDATE cart_items SET quantity = ? WHERE cart_item_id = ?').run(nextQty, existing.cart_item_id);
      } else {
        db.prepare('INSERT INTO cart_items (cart_item_id, cart_id, product_id, quantity) VALUES (?, ?, ?, ?)').run(
          genId('ci'),
          cart.cart_id,
          product.product_id,
          qtyCheck.value
        );
      }
      return sendOk(res, serializeDbCart(cart, body.currency), 200, cookieHeaders());
    }

    // PATCH / DELETE /cart/items/:productId
    const cartItemMatch = pathname.match(/^\/cart\/items\/([^/]+)$/);
    if (cartItemMatch && (method === 'PATCH' || method === 'DELETE')) {
      const productId = decodeURIComponent(cartItemMatch[1]);
      const cart = getOrCreateCart(user, guestToken, body.currency || DEFAULT_CURRENCY);
      const existing = db
        .prepare(
          `SELECT ci.cart_item_id, ci.product_id, p.stock_qty
           FROM cart_items ci
           JOIN products p ON p.product_id = ci.product_id
           WHERE ci.cart_id = ? AND ci.product_id = ?`
        )
        .get(cart.cart_id, productId);
      if (!existing) return sendErr(res, 404, 'NOT_FOUND', 'Item is not in your cart.', [], cookieHeaders());

      if (method === 'DELETE') {
        db.prepare('DELETE FROM cart_items WHERE cart_item_id = ?').run(existing.cart_item_id);
        return sendOk(res, serializeDbCart(cart, url.searchParams.get('currency')), 200, cookieHeaders());
      }

      const qtyCheck = sanitizeQuantity(body.quantity, existing.stock_qty);
      if (!qtyCheck.valid) {
        const code = qtyCheck.error?.includes('stock') ? 'OUT_OF_STOCK' : 'INVALID_QUANTITY';
        return sendErr(res, code === 'OUT_OF_STOCK' ? 409 : 400, code, qtyCheck.error, [], cookieHeaders());
      }
      if (qtyCheck.remove) {
        db.prepare('DELETE FROM cart_items WHERE cart_item_id = ?').run(existing.cart_item_id);
      } else {
        db.prepare('UPDATE cart_items SET quantity = ? WHERE cart_item_id = ?').run(qtyCheck.value, existing.cart_item_id);
      }
      return sendOk(res, serializeDbCart(cart, body.currency), 200, cookieHeaders());
    }

    // POST /cart/promo
    if (method === 'POST' && pathname === '/cart/promo') {
      const cart = getOrCreateCart(user, guestToken, body.currency || DEFAULT_CURRENCY);
      const raw = typeof body.code === 'string' ? stripInvisibleChars(body.code).trim() : '';
      if (!raw.length) return sendErr(res, 400, 'EMPTY_PROMO', 'enter a code', [], cookieHeaders());
      const check = sanitizePromoCode(body.code);
      if (!check.valid) return sendErr(res, 422, 'INVALID_PROMO', 'invalid or expired code', [], cookieHeaders());
      const promo = db.prepare('SELECT * FROM promo_codes WHERE code = ? AND is_active = 1').get(check.value);
      if (!promo) return sendErr(res, 422, 'INVALID_PROMO', 'invalid or expired code', [], cookieHeaders());

      db.prepare('UPDATE carts SET promo_id = ? WHERE cart_id = ?').run(promo.promo_id, cart.cart_id);
      const updated = db.prepare('SELECT * FROM carts WHERE cart_id = ?').get(cart.cart_id);
      return sendOk(res, serializeDbCart(updated, body.currency), 200, cookieHeaders());
    }

    // DELETE /cart/promo
    if (method === 'DELETE' && pathname === '/cart/promo') {
      const cart = getOrCreateCart(user, guestToken, url.searchParams.get('currency') || DEFAULT_CURRENCY);
      db.prepare('UPDATE carts SET promo_id = NULL WHERE cart_id = ?').run(cart.cart_id);
      const updated = db.prepare('SELECT * FROM carts WHERE cart_id = ?').get(cart.cart_id);
      return sendOk(res, serializeDbCart(updated, url.searchParams.get('currency')), 200, cookieHeaders());
    }

    // POST /newsletter/subscribe
    if (method === 'POST' && pathname === '/newsletter/subscribe') {
      const check = sanitizeEmail(body.email);
      if (!check.valid) return sendErr(res, 400, 'INVALID_EMAIL', check.error);
      const exists = db.prepare('SELECT 1 FROM newsletter_subscribers WHERE email = ?').get(check.value);
      if (exists) return sendErr(res, 409, 'ALREADY_SUBSCRIBED', 'already subscribed');
      db.prepare("INSERT INTO newsletter_subscribers (subscriber_id, email, status) VALUES (?, ?, 'active')").run(
        genId('sub'),
        check.value
      );
      comms.publishEvent({
        eventType: 'NEWSLETTER_SUBSCRIBED',
        correlationId: `nl_${check.value}`,
        recipient: check.value,
        payload: { email: check.value },
      });
      await comms.drainQueue();
      return sendOk(res, { email: check.value, message: 'welcome 2 the club!' }, 201);
    }

    // POST /checkout/session (ATOMIC TRANSACTION)
    if (method === 'POST' && pathname === '/checkout/session') {
      const cart = getOrCreateCart(user, guestToken, body.currency || DEFAULT_CURRENCY);
      const currency = resolveCurrency(body.currency || cart.currency);

      db.exec('BEGIN IMMEDIATE;');
      try {
        const snapshot = serializeDbCart(cart, currency);
        if (!snapshot.itemCount) {
          db.exec('ROLLBACK;');
          return sendErr(res, 400, 'EMPTY_CART', 'Add something cute first!', [], cookieHeaders());
        }

        // Verify live stock inside transaction
        for (const item of snapshot.items) {
          const live = db.prepare('SELECT stock_qty FROM products WHERE product_id = ?').get(item.productId);
          if (!live || live.stock_qty < item.quantity) {
            db.exec('ROLLBACK;');
            return sendErr(res, 409, 'OUT_OF_STOCK', `Only ${live ? live.stock_qty : 0} left of ${item.name}.`, [], cookieHeaders());
          }
        }

        const resolvedZone = resolveShippingZone(body.shippingZone, currency);
        const shippingCents = calculateShippingCents({
          subtotalCents: snapshot.subtotalCents,
          discountCents: snapshot.discountCents,
          currency,
          zoneId: resolvedZone.id,
        });
        const totals = computeCartTotals({
          items: snapshot.items,
          discountRate: snapshot.promo ? snapshot.promo.discountRate : 0,
          shippingCents,
          taxCents: 0, // Inclusive VAT for KES per Doc 08 §4.3
        });
        const { taxRateBps, vatIncludedCents } = calculateVatSnapshot(totals.totalCents, currency);

        const orderId = genId('ord');
        db.prepare(
          `INSERT INTO orders (order_id, user_id, promo_id, status, currency, subtotal_cents, discount_cents, shipping_cents, tax_cents, total_cents, tax_rate_bps, total_refunded_cents)
           VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, 0)`
        ).run(
          orderId,
          user ? user.userId : null,
          cart.promo_id || null,
          currency,
          totals.subtotalCents,
          totals.discountCents,
          totals.shippingCents,
          totals.taxCents,
          totals.totalCents,
          taxRateBps
        );

        for (const item of snapshot.items) {
          db.prepare(
            `INSERT INTO order_items (order_item_id, order_id, product_id, unit_price_cents_snapshot, quantity)
             VALUES (?, ?, ?, ?, ?)`
          ).run(genId('oi'), orderId, item.productId, item.unitPriceCents, item.quantity);

          db.prepare('UPDATE products SET stock_qty = stock_qty - ? WHERE product_id = ?').run(
            item.quantity,
            item.productId
          );
        }

        db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cart.cart_id);
        db.prepare('UPDATE carts SET promo_id = NULL WHERE cart_id = ?').run(cart.cart_id);

        db.exec('COMMIT;');
        comms.publishEvent({
          eventType: 'ORDER_CREATED',
          correlationId: `ord_created_${orderId}`,
          recipient: user ? user.email : 'guest',
          payload: { orderId, currency, totalCents: totals.totalCents },
        });
        for (const item of snapshot.items) {
          const updatedStock = db.prepare('SELECT stock_qty FROM products WHERE product_id = ?').get(item.productId)?.stock_qty ?? 0;
          if (updatedStock <= 5) {
            comms.publishEvent({
              eventType: 'STOCK_LOW',
              correlationId: `stock_low_${item.productId}_${orderId}`,
              recipient: 'ops',
              payload: { productId: item.productId, sku: item.sku, stockQty: updatedStock },
            });
          }
        }
        await comms.drainQueue();
        return sendOk(
          res,
          {
            orderId,
            status: 'pending',
            currency,
            shippingZone: resolvedZone.id,
            ...totals,
            taxRateBps,
            vatIncludedCents,
            formattedSubtotal: formatMoney(totals.subtotalCents, currency),
            formattedDiscount: formatMoney(totals.discountCents, currency),
            formattedShipping: totals.shippingCents === 0 ? 'FREE' : formatMoney(totals.shippingCents, currency),
            formattedTotal: formatMoney(totals.totalCents, currency),
            itemCount: snapshot.itemCount,
          },
          201,
          cookieHeaders()
        );
      } catch (err) {
        db.exec('ROLLBACK;');
        return sendErr(res, 500, 'SERVER_ERROR', err.message, [], cookieHeaders());
      }
    }

    // PAYMENTS: M-PESA Daraja STK Push initiation
    if (method === 'POST' && pathname === '/payments/mpesa/stk-push') {
      const order = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(body.orderId);
      if (!order) return sendErr(res, 404, 'NOT_FOUND', 'Order not found.');
      if (order.user_id && (!user || (user.userId !== order.user_id && !hasPermission(user.role, 'orders:refund')))) {
        return sendErr(res, 403, 'FORBIDDEN', 'You do not have permission to pay for this order.');
      }
      if (order.status !== 'pending') {
        return sendErr(res, 409, 'ORDER_NOT_PAYABLE', 'This order can no longer be paid.');
      }
      if (order.currency !== 'KES') {
        return sendErr(res, 400, 'INVALID_PAYMENT_CURRENCY', 'M-PESA STK Push is only available for KES orders.');
      }
      const phone = normalizeKenyaPhone(body.phoneE164);
      if (!phone) {
        return sendErr(
          res,
          400,
          'INVALID_PHONE',
          'Enter a valid Kenyan M-PESA number (e.g. 0712345678 or +254712345678).'
        );
      }
      if (body.amountCents !== order.total_cents) {
        return sendErr(res, 400, 'INCONSISTENT_LEDGER_STATE', 'Payment amount must match order total.');
      }

      const gwResult = await gateways.initiateMpesaStkPush({
        orderId: order.order_id,
        phoneE164: phone,
        amountCents: order.total_cents,
      });
      const checkoutRequestId = gwResult.checkoutRequestId;
      const paymentId = genId('pay');
      db.prepare(
        `INSERT INTO payments (payment_id, order_id, provider, provider_reference, currency, amount_cents, status)
         VALUES (?, ?, 'mpesa', ?, ?, ?, 'awaiting_stk')`
      ).run(paymentId, order.order_id, checkoutRequestId, order.currency, order.total_cents);

      return sendOk(res, {
        paymentId,
        orderId: order.order_id,
        checkoutRequestId,
        phone,
        status: 'awaiting_stk',
        providerMode: gwResult.providerMode,
      });
    }

    // PAYMENTS: Stripe Checkout Session initiation
    if (method === 'POST' && pathname === '/payments/stripe/session') {
      const order = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(body.orderId);
      if (!order) return sendErr(res, 404, 'NOT_FOUND', 'Order not found.');
      if (order.user_id && (!user || (user.userId !== order.user_id && !hasPermission(user.role, 'orders:refund')))) {
        return sendErr(res, 403, 'FORBIDDEN', 'You do not have permission to pay for this order.');
      }
      if (order.status !== 'pending') {
        return sendErr(res, 409, 'ORDER_NOT_PAYABLE', 'This order can no longer be paid.');
      }
      const gwResult = await gateways.createStripeCheckoutSession({
        orderId: order.order_id,
        amountCents: order.total_cents,
        currency: order.currency,
      });
      const { paymentIntentId, sessionUrl } = gwResult;
      const paymentId = genId('pay');
      db.prepare(
        `INSERT INTO payments (payment_id, order_id, provider, provider_reference, currency, amount_cents, status)
         VALUES (?, ?, 'stripe', ?, ?, ?, 'authorized')`
      ).run(paymentId, order.order_id, paymentIntentId, order.currency, order.total_cents);

      return sendOk(
        res,
        {
          paymentId,
          orderId: order.order_id,
          paymentIntentId,
          paymentStatus: 'authorized',
          sessionUrl,
          providerMode: gwResult.providerMode,
        },
        201
      );
    }

    // REFUNDS: POST /orders/:orderId/refunds (RBAC: support/admin)
    const refundMatch = pathname.match(/^\/orders\/([^/]+)\/refunds$/);
    if (method === 'POST' && refundMatch) {
      if (!user) return sendErr(res, 401, 'UNAUTHORIZED', 'Authentication required.');
      if (!hasPermission(user.role, 'orders:refund')) {
        return sendErr(res, 403, 'FORBIDDEN', 'Support or Admin role required.');
      }
      const orderId = decodeURIComponent(refundMatch[1]);
      const order = db.prepare('SELECT * FROM orders WHERE order_id = ?').get(orderId);
      if (!order) return sendErr(res, 404, 'NOT_FOUND', 'Order not found.');
      const payment = db
        .prepare("SELECT * FROM payments WHERE order_id = ? AND status IN ('paid', 'partially_refunded') ORDER BY created_at DESC LIMIT 1")
        .get(orderId);
      if (!payment) return sendErr(res, 400, 'BAD_REQUEST', 'No settled payment found to refund.');

      const amountCents = body.amountCents;
      const remaining = order.total_cents - order.total_refunded_cents;
      if (!Number.isInteger(amountCents) || amountCents <= 0 || amountCents > remaining) {
        return sendErr(res, 400, 'BAD_REQUEST', `Refund must be between 1 and ${remaining} cents.`);
      }

      const newRefundedTotal = order.total_refunded_cents + amountCents;
      const targetPayStatus = newRefundedTotal === order.total_cents ? 'refunded' : 'partially_refunded';
      const nextPayStatus = transitionPaymentStatus(payment.status, targetPayStatus);
      const refundId = genId('ref');

      db.exec('BEGIN IMMEDIATE;');
      try {
        db.prepare(
          `INSERT INTO refunds (refund_id, order_id, payment_id, amount_cents, reason, provider_refund_id, created_by_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(refundId, orderId, payment.payment_id, amountCents, String(body.reason || 'Refund').slice(0, 200), genId('re'), user.userId);
        db.prepare('UPDATE orders SET total_refunded_cents = ? WHERE order_id = ?').run(newRefundedTotal, orderId);
        db.prepare("UPDATE payments SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE payment_id = ?").run(
          nextPayStatus,
          payment.payment_id
        );
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      return sendOk(res, { refundId, orderId, amountCents, totalRefundedCents: newRefundedTotal, paymentStatus: nextPayStatus }, 201);
    }

    return sendErr(res, 404, 'NOT_FOUND', `Route ${method} ${pathname} not found.`);
  }

  const server = http.createServer((req, res) => {
    const startMs = Date.now();
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const requestId = String(req.headers['x-request-id'] || genId('req'));
    const correlationId = String(req.headers['x-correlation-id'] || requestId);
    res.setHeader('X-Request-Id', requestId);

    res.on('finish', () => {
      logger.info({
        requestId,
        correlationId,
        method: (req.method || 'GET').toUpperCase(),
        route: url.pathname,
        statusCode: res.statusCode,
        latencyMs: Date.now() - startMs,
      });
    });

    if (req.method === 'GET' && url.pathname === '/runtime-config.js') {
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(
        "window.DOLLHOUSE_CONFIG = Object.assign({ apiBaseUrl: '/api/v1', useMockApi: false, timeoutMs: 8000 }, window.DOLLHOUSE_CONFIG || {});\n"
      );
      return;
    }

    if (req.method === 'GET' && url.pathname === '/health/live') {
      return handleHealthLive(res);
    }
    if (req.method === 'GET' && url.pathname === '/health/ready') {
      return handleHealthReady(res);
    }
    if (req.method === 'GET' && url.pathname === '/robots.txt') {
      res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(buildRobotsTxt());
      return;
    }
    if (req.method === 'GET' && url.pathname === '/sitemap.xml') {
      res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/xml; charset=utf-8' });
      res.end(buildSitemapXml());
      return;
    }

    if (url.pathname.startsWith('/api/v1')) {
      handleApi(req, res, url).catch((err) => {
        sendErr(res, 500, 'SERVER_ERROR', err.message || 'Internal error');
      });
      return;
    }
    if (serveStatic) {
      serveStaticFile(url.pathname, res);
      return;
    }
    res.writeHead(404, SECURITY_HEADERS);
    res.end('Not Found');
  });

  return {
    server,
    db,
    comms,
    listen(port = 0, host = '127.0.0.1') {
      return new Promise((resolve) => {
        server.listen(port, host, () => {
          const addr = server.address();
          resolve({ port: addr.port, host, url: `http://${host}:${addr.port}` });
        });
      });
    },
    close() {
      return new Promise((resolve) => {
        if (typeof server.closeAllConnections === 'function') {
          server.closeAllConnections();
        }
        server.close(() => {
          db.close();
          resolve();
        });
      });
    },
  };
}
