import crypto from 'node:crypto';

export class IdempotencyStore {
  constructor({ ttlMs = 86_400_000, nowFn = Date.now } = {}) {
    this.ttlMs = ttlMs;
    this.nowFn = nowFn;
    this._entries = new Map();
  }

  prune() {
    const now = this.nowFn();
    for (const [key, entry] of this._entries.entries()) {
      if (now - entry.recordedAt > this.ttlMs) {
        this._entries.delete(key);
      }
    }
  }

  has(key) {
    if (!key) return false;
    const entry = this._entries.get(key);
    if (!entry) return false;
    if (this.nowFn() - entry.recordedAt > this.ttlMs) {
      this._entries.delete(key);
      return false;
    }
    return true;
  }

  record(key, status = 'QUEUED') {
    if (!key) return;
    this._entries.set(key, { status, recordedAt: this.nowFn() });
  }

  get(key) {
    if (!this.has(key)) return null;
    return this._entries.get(key) || null;
  }
}

export function computeBackoffMs(
  retryCount,
  { baseMs = 100, maxBackoffMs = 10_000, jitterMs = 100, rng = Math.random } = {}
) {
  const exp = Math.min(baseMs * Math.pow(2, retryCount), maxBackoffMs);
  const jitter = Math.round(rng() * jitterMs);
  return exp + jitter;
}

export class CircuitBreaker {
  constructor({
    failureThreshold = 5,
    windowMs = 30_000,
    cooldownMs = 30_000,
    nowFn = Date.now,
  } = {}) {
    this.failureThreshold = failureThreshold;
    this.windowMs = windowMs;
    this.cooldownMs = cooldownMs;
    this.nowFn = nowFn;
    this._state = 'CLOSED';
    this._failures = [];
    this._openedAt = 0;
  }

  getState() {
    if (this._state === 'OPEN' && this.nowFn() - this._openedAt >= this.cooldownMs) {
      this._state = 'HALF_OPEN';
    }
    return this._state;
  }

  canExecute() {
    const state = this.getState();
    return state === 'CLOSED' || state === 'HALF_OPEN';
  }

  recordSuccess() {
    this._state = 'CLOSED';
    this._failures = [];
    this._openedAt = 0;
  }

  recordFailure() {
    const now = this.nowFn();
    this._failures = this._failures.filter((ts) => now - ts <= this.windowMs);
    this._failures.push(now);
    if (this._state === 'HALF_OPEN' || this._failures.length >= this.failureThreshold) {
      this._state = 'OPEN';
      this._openedAt = now;
    }
  }

  reset() {
    this.recordSuccess();
  }
}

export function signOutboundWebhook(body, secret, timestamp = Math.floor(Date.now() / 1000)) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const sig = crypto.createHmac('sha256', secret).update(`${timestamp}.${raw}`, 'utf8').digest('hex');
  return `t=${timestamp},v1=${sig}`;
}

export function verifyOutboundWebhook(body, header, secret, toleranceSec = 300) {
  if (!header || typeof header !== 'string' || !secret) return false;
  const parts = Object.fromEntries(
    header.split(',').map((kv) => {
      const idx = kv.indexOf('=');
      return idx > 0 ? [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()] : ['', ''];
    })
  );
  const timestamp = Number(parts.t);
  const sigHex = parts.v1;
  if (!Number.isFinite(timestamp) || !sigHex) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (toleranceSec > 0 && Math.abs(nowSec - timestamp) > toleranceSec) return false;

  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const expectedHex = crypto.createHmac('sha256', secret).update(`${timestamp}.${raw}`, 'utf8').digest('hex');
  const a = Buffer.from(sigHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}
