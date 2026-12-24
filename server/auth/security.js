import crypto from 'node:crypto';

const ARGON2_MEMORY = 16384; // 16 MiB
const ARGON2_PASSES = 2;
const ARGON2_PARALLELISM = 1;
const ARGON2_TAG_LENGTH = 32;

export function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 6 || password.trim().length === 0 || password.length > 128) {
    throw new RangeError('Password must be 6–128 non-blank characters');
  }
  const salt = crypto.randomBytes(16);
  const key = crypto.argon2Sync('argon2id', {
    message: password,
    nonce: salt,
    parallelism: ARGON2_PARALLELISM,
    tagLength: ARGON2_TAG_LENGTH,
    memory: ARGON2_MEMORY,
    passes: ARGON2_PASSES,
  });
  return `$argon2id$m=${ARGON2_MEMORY},t=${ARGON2_PASSES},p=${ARGON2_PARALLELISM}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const match = storedHash.match(/^\$argon2id\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/);
  if (!match) return false;

  const memory = Number(match[1]);
  const passes = Number(match[2]);
  const parallelism = Number(match[3]);
  const salt = Buffer.from(match[4], 'base64');
  const expected = Buffer.from(match[5], 'base64');

  const derived = crypto.argon2Sync('argon2id', {
    message: password,
    nonce: salt,
    parallelism,
    tagLength: expected.length,
    memory,
    passes,
  });
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashSessionToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken), 'utf8').digest('hex');
}

export function signToken(value, secret) {
  const sig = crypto.createHmac('sha256', secret).update(String(value), 'utf8').digest('base64url');
  return `${value}.${sig}`;
}

export function verifySignedToken(signed, secret) {
  if (typeof signed !== 'string' || !secret) return null;
  const idx = signed.lastIndexOf('.');
  if (idx <= 0) return null;
  const value = signed.slice(0, idx);
  const sig = signed.slice(idx + 1);
  const expected = crypto.createHmac('sha256', secret).update(value, 'utf8').digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return null;
  return crypto.timingSafeEqual(a, b) ? value : null;
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function buildSetCookie(name, value, { maxAge, httpOnly = true, sameSite = 'Lax', path = '/', secure = false } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, `SameSite=${sameSite}`];
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  if (typeof maxAge === 'number') parts.push(`Max-Age=${maxAge}`);
  return parts.join('; ');
}

export const RBAC_PERMISSIONS = Object.freeze({
  guest: new Set(['catalog:read', 'cart:manage']),
  customer: new Set(['catalog:read', 'cart:manage', 'orders:read_own']),
  support: new Set(['catalog:read', 'cart:manage', 'orders:read_own', 'orders:refund', 'support:manage']),
  admin: new Set([
    'catalog:read',
    'cart:manage',
    'orders:read_own',
    'orders:refund',
    'support:manage',
    'products:write',
    'mis:read',
    'dlq:replay',
    'blog:write',
  ]),
});

export function hasPermission(role, permission) {
  const set = RBAC_PERMISSIONS[role] || RBAC_PERMISSIONS.guest;
  return set.has(permission);
}

export function verifyOrigin(req, allowedOrigins = []) {
  const originHeader = req.headers?.origin || '';
  const refererHeader = req.headers?.referer || '';
  if (!originHeader && !refererHeader) return true;

  const host = String(req.headers?.host || '').toLowerCase();
  const candidate = originHeader || refererHeader;
  try {
    const parsed = new URL(candidate);
    if (host && parsed.host.toLowerCase() === host) return true;
    const originStr = parsed.origin.toLowerCase();
    return allowedOrigins.some((o) => String(o).toLowerCase() === originStr);
  } catch {
    return false;
  }
}

export function verifyCsrfDoubleSubmit(req, secret, { required = false } = {}) {
  const cookies = parseCookies(req.headers?.cookie);
  const cookieToken = cookies.dh_csrf;
  if (!cookieToken) {
    return !required;
  }
  const verifiedCookieVal = verifySignedToken(cookieToken, secret);
  if (!verifiedCookieVal) return false;

  const headerToken = String(req.headers?.['x-csrf-token'] || '');
  if (!headerToken) return false;

  const a = Buffer.from(cookieToken, 'utf8');
  const b = Buffer.from(headerToken, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createRateLimiter(overrides = {}, { db = null, nowFn = Date.now } = {}) {
  const limits = {
    auth: { max: 20, windowMs: 60_000 },
    promo: { max: 15, windowMs: 60_000 },
    newsletter: { max: 10, windowMs: 60_000 },
    api: { max: 120, windowMs: 60_000 },
    ...overrides,
  };
  const buckets = new Map();

  let countStmt = null;
  let insertStmt = null;
  if (db) {
    try {
      countStmt = db.prepare(
        'SELECT COUNT(*) AS c FROM rate_limit_hits WHERE bucket_key = ? AND created_at_ms > ?'
      );
      insertStmt = db.prepare(
        'INSERT INTO rate_limit_hits (bucket_key, created_at_ms) VALUES (?, ?)'
      );
    } catch {
      countStmt = null;
      insertStmt = null;
    }
  }

  return {
    check(bucketName, key) {
      const rule = limits[bucketName] || limits.api;
      const now = nowFn();
      const mapKey = `${bucketName}:${key}`;
      if (countStmt && insertStmt) {
        const cutoff = now - rule.windowMs;
        const count = countStmt.get(mapKey, cutoff)?.c ?? 0;
        if (count >= rule.max) {
          return false;
        }
        insertStmt.run(mapKey, now);
        return true;
      }
      const existing = buckets.get(mapKey);
      const timestamps = existing ? existing.filter((t) => now - t < rule.windowMs) : [];
      if (timestamps.length >= rule.max) {
        buckets.set(mapKey, timestamps);
        return false;
      }
      timestamps.push(now);
      buckets.set(mapKey, timestamps);
      return true;
    },
  };
}
