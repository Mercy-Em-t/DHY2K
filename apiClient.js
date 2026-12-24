import { SEED_CATALOG, ACTIVE_PROMOS, filterProducts } from './src/data/catalog.js';
import { PLAYLIST_TRACKS } from './src/data/playlist.js';
import { SEED_BLOG_POSTS, BLOG_CATEGORIES } from './src/data/blog.js';
import {
  CURRENCY_CONFIG,
  DEFAULT_CURRENCY,
  resolveCurrency,
  getProductPriceCents,
  computeCartTotals,
  formatMoney,
} from './src/utils/currency.js';
import {
  resolveShippingZone,
  calculateShippingCents,
  calculateVatSnapshot,
} from './src/utils/shipping.js';
import {
  stripInvisibleChars,
  sanitizePromoCode,
  sanitizeEmail,
  sanitizeQuantity,
  sanitizeFullName,
  sanitizePassword,
  sanitizeKenyaPhone,
} from './src/utils/sanitize.js';
import {
  createCartState,
  addCartItem as addCartItemState,
  updateCartItemQty,
  removeCartItem as removeCartItemState,
  applyCartPromo,
  removeCartPromo,
  clearCart,
  setCartCurrency,
  selectCartSummary,
} from './src/state/cart.js';

export const DEFAULT_DOLLHOUSE_CONFIG = Object.freeze({
  apiBaseUrl: '/api/v1',
  useMockApi: true,
  timeoutMs: 8000,
});

export const API_ERROR_MESSAGES = Object.freeze({
  BAD_REQUEST: 'hmm, that request looked a bit off. check ur input & try again!',
  INVALID_PROMO: 'invalid or expired code',
  EMPTY_PROMO: 'enter a code',
  OUT_OF_STOCK: 'oops! not enough left in stock babe.',
  INVALID_QUANTITY: 'quantity must be a whole number between 0 and 99.',
  EMPTY_CART: 'Add something cute first!',
  RATE_LIMITED: 'whoa slow down! too many tries, wait a sec & retry.',
  INVALID_EMAIL: 'please enter a valid email',
  INVALID_NAME: 'Please enter your name (1–120 characters).',
  PASSWORD_TOO_SHORT: 'Password must be at least 6 characters.',
  INVALID_PASSWORD: 'Please enter a valid password.',
  INVALID_CREDENTIALS: 'Invalid email or password.',
  EMAIL_EXISTS: 'An account with this email already exists.',
  ACCOUNT_DEACTIVATED: 'This account has been deactivated.',
  INVALID_PHONE: 'Enter a valid Kenyan M-PESA number (e.g. 0712345678 or +254712345678).',
  INVALID_PAYMENT_CURRENCY: 'M-PESA STK Push is only available for KES orders.',
  ORDER_NOT_PAYABLE: 'This order can no longer be paid.',
  INCONSISTENT_LEDGER_STATE: 'Payment amount must match order total.',
  SLUG_EXISTS: 'A blog post with this slug already exists.',
  CSRF_FORBIDDEN: 'Security token expired — please refresh and try again.',
  ALREADY_SUBSCRIBED: 'already subscribed',
  UNAUTHORIZED: 'please sign in to continue ♡',
  NOT_FOUND: 'we couldn’t find that item.',
  REQUEST_TIMEOUT: 'connection timed out — ur cart is safe!',
  SERVER_ERROR: 'oops! our server hiccuped. ur cart is safe, try again!',
  NETWORK_ERROR: 'network hiccup! check ur connection — ur cart is safe.',
});

const PRESERVE_SERVER_MESSAGE_CODES = new Set([
  'OUT_OF_STOCK',
  'BAD_REQUEST',
  'UNAUTHORIZED',
  'INVALID_EMAIL',
  'INVALID_NAME',
  'PASSWORD_TOO_SHORT',
  'INVALID_PASSWORD',
  'INVALID_CREDENTIALS',
  'EMAIL_EXISTS',
  'ACCOUNT_DEACTIVATED',
  'INVALID_PHONE',
  'INVALID_PAYMENT_CURRENCY',
  'ORDER_NOT_PAYABLE',
  'INCONSISTENT_LEDGER_STATE',
  'SLUG_EXISTS',
  'CSRF_FORBIDDEN',
]);

export function formatApiError(errorObj) {
  if (!errorObj) return API_ERROR_MESSAGES.SERVER_ERROR;
  if (errorObj.code && PRESERVE_SERVER_MESSAGE_CODES.has(errorObj.code) && errorObj.message) {
    return errorObj.message;
  }
  if (errorObj.code && API_ERROR_MESSAGES[errorObj.code]) {
    return API_ERROR_MESSAGES[errorObj.code];
  }
  return errorObj.message || API_ERROR_MESSAGES.SERVER_ERROR;
}

export function getDollhouseConfig(overrides = {}) {
  const globalCfg =
    typeof globalThis !== 'undefined' && globalThis.window && globalThis.window.DOLLHOUSE_CONFIG
      ? globalThis.window.DOLLHOUSE_CONFIG
      : {};
  return {
    ...DEFAULT_DOLLHOUSE_CONFIG,
    ...globalCfg,
    ...overrides,
  };
}

let reqCounter = 1;
function nextRequestId() {
  reqCounter += 1;
  return `req_${Date.now().toString(36)}_${reqCounter.toString(36)}`;
}

function okEnvelope(data, status = 200) {
  return {
    ok: true,
    status,
    data,
    meta: { requestId: nextRequestId() },
  };
}

function errorEnvelope(status, code, message, details = []) {
  return {
    ok: false,
    status,
    error: {
      code,
      message: message || API_ERROR_MESSAGES[code] || API_ERROR_MESSAGES.SERVER_ERROR,
      details,
    },
    meta: { requestId: nextRequestId() },
  };
}

function statusToDefaultCode(status) {
  if (status === 400) return 'BAD_REQUEST';
  if (status === 401) return 'UNAUTHORIZED';
  if (status === 404) return 'NOT_FOUND';
  if (status === 408) return 'REQUEST_TIMEOUT';
  if (status === 409) return 'OUT_OF_STOCK';
  if (status === 422) return 'INVALID_PROMO';
  if (status === 429) return 'RATE_LIMITED';
  return 'SERVER_ERROR';
}

function serializeProduct(product, currency) {
  const code = resolveCurrency(currency);
  const priceCents = getProductPriceCents(product, code);
  return {
    id: product.id,
    sku: product.sku,
    title: product.shortName || product.name,
    name: product.name,
    shortName: product.shortName,
    description: product.description,
    priceCents,
    priceCentsKes: product.priceCentsKes,
    priceCentsUsd: product.priceCentsUsd,
    currency: code,
    category: product.category,
    stock: product.stock,
    featured: product.featured,
    active: product.active,
    emoji: product.emoji,
    bg: product.bg,
    badge: product.badge,
    imageUrl: `/assets/products/${product.id}.webp`,
  };
}

function serializeCart(cartState, cartId = 'c_local_mock') {
  const summary = selectCartSummary(cartState);
  const cfg = CURRENCY_CONFIG[summary.currency];
  const remaining = Math.max(0, cfg.freeShippingThresholdCents - summary.subtotalCents);
  return {
    cartId,
    currency: summary.currency,
    itemCount: summary.itemCount,
    items: summary.items.map((item) => ({
      productId: item.id,
      id: item.id,
      sku: item.sku,
      title: item.name,
      name: item.name,
      fullName: item.fullName,
      emoji: item.emoji,
      stock: item.stock,
      unitPriceCents: item.unitPriceCents,
      priceCentsKes: item.priceCentsKes,
      priceCentsUsd: item.priceCentsUsd,
      quantity: item.quantity,
      lineTotalCents: item.lineTotalCents,
      formattedUnitPrice: item.formattedUnitPrice,
      formattedLineTotal: item.formattedLineTotal,
    })),
    promo: summary.promo
      ? {
          code: summary.promo.code,
          discountRate: summary.promo.discountRate,
          label: summary.promo.label,
          discountCents: summary.discountCents,
        }
      : null,
    subtotalCents: summary.subtotalCents,
    discountCents: summary.discountCents,
    shippingCents: summary.shippingCents,
    taxCents: summary.taxCents,
    totalCents: summary.totalCents,
    freeShippingEligible: summary.freeShippingEligible,
    freeShippingThresholdCents: cfg.freeShippingThresholdCents,
    freeShippingRemainingCents: remaining,
    formattedSubtotal: summary.formattedSubtotal,
    formattedDiscount: summary.formattedDiscount,
    formattedTotal: summary.formattedTotal,
  };
}

function matchesCategory(product, rawCategory) {
  if (!rawCategory) return true;
  const cat = String(rawCategory).trim().toLowerCase();
  if (!cat || cat === 'all') return true;
  if (cat === 'new-arrivals') return Boolean(product.featured || product.badge === 'NEW');
  if (cat === 'best-sellers') return product.badge === 'HOT' || product.featured;
  if (cat === 'sale') return product.priceCentsUsd <= 2400 || product.badge === 'Y2K';
  if (cat === 'accessories') {
    return product.category === 'accessories' || product.category === 'jewelry' || product.category === 'bags';
  }
  return product.category.toLowerCase() === cat;
}

export function createApiClient(configOverrides = {}, { fetchImpl } = {}) {
  const config = getDollhouseConfig(configOverrides);
  let mockCart = createCartState(DEFAULT_CURRENCY);
  const mockSubscribers = new Set();
  const mockFaults = new Map();
  const mockOrders = new Map();
  const mockBlogPosts = SEED_BLOG_POSTS.map((p) => ({
    ...p,
    featuredProductIds: [...(p.featuredProductIds || [])],
    updatedAt: p.publishedAt,
    deletedAt: null,
  }));
  let orderCounter = 1000;

  function serializeMockBlogPost(post, currency = mockCart.currency) {
    const cur = resolveCurrency(currency);
    const featuredProducts = (post.featuredProductIds || [])
      .map((pid) => SEED_CATALOG.find((p) => p.id === pid || p.sku === pid))
      .filter(Boolean)
      .map((p) => serializeProduct(p, cur));
    return {
      postId: post.postId,
      slug: post.slug,
      title: post.title,
      excerpt: post.excerpt,
      body: post.body,
      paragraphs: String(post.body || '').split(/\n\n+/).map((s) => s.trim()).filter(Boolean),
      category: post.category,
      authorName: post.authorName,
      isPublished: Boolean(post.isPublished),
      publishedAt: post.publishedAt,
      updatedAt: post.updatedAt || post.publishedAt,
      featuredProductIds: [...(post.featuredProductIds || [])],
      featuredProducts,
    };
  }

  if (config.mockFaults && typeof config.mockFaults === 'object') {
    for (const [key, fault] of Object.entries(config.mockFaults)) {
      mockFaults.set(key, fault);
    }
  }

  function setMockFault(key, fault) {
    mockFaults.set(key, fault);
  }

  function clearMockFaults() {
    mockFaults.clear();
  }

  function findFault(method, path) {
    const exactKey = `${method.toUpperCase()} ${path}`;
    if (mockFaults.has(exactKey)) return mockFaults.get(exactKey);
    if (mockFaults.has(path)) return mockFaults.get(path);
    const wildcardMatch = [...mockFaults.keys()].find((k) => {
      if (!k.endsWith('*')) return false;
      const prefix = k.slice(0, -1);
      return exactKey.startsWith(prefix) || path.startsWith(prefix);
    });
    if (wildcardMatch) return mockFaults.get(wildcardMatch);
    if (mockFaults.has('*')) return mockFaults.get('*');
    return null;
  }

  async function maybeDelay() {
    const ms = Number(config.mockDelayMs || 0);
    if (ms > 0) {
      await new Promise((resolve) => setTimeout(resolve, ms));
    }
  }

  let cachedCsrfToken = null;
  let mockUser = null;
  const mockAccounts = new Map(); // email -> { userId, email, fullName, role, password, deletedAt }

  function readBrowserCsrfCookie() {
    const cookieStr = typeof globalThis !== 'undefined' && globalThis.document?.cookie;
    if (!cookieStr) return '';
    for (const part of cookieStr.split(';')) {
      const eq = part.indexOf('=');
      if (eq <= 0) continue;
      if (part.slice(0, eq).trim() === 'dh_csrf') {
        try {
          return decodeURIComponent(part.slice(eq + 1).trim());
        } catch {
          return part.slice(eq + 1).trim();
        }
      }
    }
    return '';
  }

  async function liveRequest(method, path, body = undefined, { retriedCsrf = false } = {}) {
    const fetcher = fetchImpl || globalThis.fetch;
    if (typeof fetcher !== 'function') {
      return errorEnvelope(500, 'NETWORK_ERROR', 'fetch is unavailable in this environment');
    }

    const upper = String(method || 'GET').toUpperCase();
    const isMutating = upper === 'POST' || upper === 'PATCH' || upper === 'PUT' || upper === 'DELETE';

    if (isMutating && path !== '/auth/csrf' && !retriedCsrf) {
      const existingToken = readBrowserCsrfCookie() || cachedCsrfToken;
      if (!existingToken) {
        const seedRes = await liveRequest('GET', '/auth/csrf');
        if (seedRes.ok && seedRes.data?.csrfToken) {
          cachedCsrfToken = seedRes.data.csrfToken;
        }
      }
    }

    const base = String(config.apiBaseUrl || '/api/v1').replace(/\/+$/, '');
    const url = `${base}${path}`;
    const controller = new AbortController();
    const timeoutMs = Number(config.timeoutMs) > 0 ? Number(config.timeoutMs) : 8000;
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const opts = {
        method,
        credentials: 'include',
        headers: {
          Accept: 'application/json',
        },
        signal: controller.signal,
      };
      if (isMutating) {
        const csrfToken = retriedCsrf
          ? cachedCsrfToken || readBrowserCsrfCookie()
          : readBrowserCsrfCookie() || cachedCsrfToken;
        if (csrfToken) {
          opts.headers['X-CSRF-Token'] = csrfToken;
        }
      }
      if (body !== undefined) {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
      }

      const response = await fetcher(url, opts);
      if (response.status === 204) {
        return okEnvelope(null, 204);
      }

      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }

      if (response.ok) {
        if (payload && typeof payload === 'object' && 'ok' in payload) {
          return {
            ok: Boolean(payload.ok),
            status: response.status,
            data: payload.data ?? null,
            error: payload.error,
            meta: payload.meta || { requestId: nextRequestId() },
          };
        }
        return okEnvelope(payload, response.status);
      }

      const errPayload = payload && payload.error ? payload.error : null;
      const code = errPayload?.code || statusToDefaultCode(response.status);
      const message = errPayload?.message || API_ERROR_MESSAGES[code] || API_ERROR_MESSAGES.SERVER_ERROR;

      if (
        response.status === 403 &&
        code === 'CSRF_FORBIDDEN' &&
        isMutating &&
        !retriedCsrf &&
        path !== '/auth/csrf' &&
        message !== 'Cross-origin request blocked.'
      ) {
        const refresh = await liveRequest('GET', '/auth/csrf');
        if (refresh.ok && refresh.data?.csrfToken) {
          cachedCsrfToken = refresh.data.csrfToken;
          return liveRequest(method, path, body, { retriedCsrf: true });
        }
      }

      return errorEnvelope(response.status, code, message, errPayload?.details || []);
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return errorEnvelope(408, 'REQUEST_TIMEOUT', API_ERROR_MESSAGES.REQUEST_TIMEOUT);
      }
      return errorEnvelope(0, 'NETWORK_ERROR', API_ERROR_MESSAGES.NETWORK_ERROR);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async function request(method, path, body = undefined, mockHandler) {
    if (!config.useMockApi) {
      return liveRequest(method, path, body);
    }
    await maybeDelay();
    const fault = findFault(method, path);
    if (fault) {
      if (fault.status === 204) {
        return okEnvelope(null, 204);
      }
      const status = fault.status || 500;
      const code = fault.code || statusToDefaultCode(status);
      return errorEnvelope(status, code, fault.message || API_ERROR_MESSAGES[code], fault.details || []);
    }
    return mockHandler();
  }

  function syncCurrency(currency) {
    if (currency) {
      mockCart = setCartCurrency(mockCart, currency);
    }
    return mockCart.currency;
  }

  function buildQueryString(params) {
    const search = new URLSearchParams();
    for (const [k, v] of Object.entries(params || {})) {
      if (v !== undefined && v !== null && String(v).length > 0) {
        search.set(k, String(v));
      }
    }
    const qs = search.toString();
    return qs ? `?${qs}` : '';
  }

  return {
    config,
    setMockFault,
    clearMockFaults,
    setCurrency(currency) {
      return syncCurrency(currency);
    },

    // 1. GET /api/v1/products
    getProducts({ category, q, sort, currency } = {}) {
      const qs = buildQueryString({ category, q, sort, currency });
      return request('GET', `/products${qs}`, undefined, () => {
        const cur = resolveCurrency(currency || mockCart.currency);
        let items = filterProducts(SEED_CATALOG, q || '').filter((p) => matchesCategory(p, category));
        if (sort === 'price-asc') {
          items = [...items].sort((a, b) => getProductPriceCents(a, cur) - getProductPriceCents(b, cur));
        } else if (sort === 'price-desc') {
          items = [...items].sort((a, b) => getProductPriceCents(b, cur) - getProductPriceCents(a, cur));
        }
        return okEnvelope({
          items: items.map((p) => serializeProduct(p, cur)),
          total: items.length,
          currency: cur,
        });
      });
    },

    // 2. GET /api/v1/products/:id
    getProduct(productId, { currency } = {}) {
      const qs = buildQueryString({ currency });
      return request('GET', `/products/${encodeURIComponent(productId)}${qs}`, undefined, () => {
        const cur = resolveCurrency(currency || mockCart.currency);
        const product = SEED_CATALOG.find((p) => p.id === productId || p.sku === productId);
        if (!product) {
          return errorEnvelope(404, 'NOT_FOUND', `Product "${productId}" not found.`);
        }
        return okEnvelope(serializeProduct(product, cur));
      });
    },

    // 3. GET /api/v1/cart
    getCart({ currency } = {}) {
      const qs = buildQueryString({ currency });
      return request('GET', `/cart${qs}`, undefined, () => {
        syncCurrency(currency);
        return okEnvelope(serializeCart(mockCart));
      });
    },

    // 4. POST /api/v1/cart/items
    addCartItem({ productId, quantity = 1, currency } = {}) {
      return request('POST', '/cart/items', { productId, quantity, currency }, () => {
        syncCurrency(currency);
        const product = SEED_CATALOG.find((p) => p.id === productId || p.sku === productId);
        if (!product) {
          return errorEnvelope(404, 'NOT_FOUND', 'Product not found.');
        }
        const qtyCheck = sanitizeQuantity(quantity, product.stock);
        if (!qtyCheck.valid || qtyCheck.remove) {
          const code = qtyCheck.error && qtyCheck.error.includes('stock') ? 'OUT_OF_STOCK' : 'INVALID_QUANTITY';
          const status = code === 'OUT_OF_STOCK' ? 409 : 400;
          return errorEnvelope(status, code, qtyCheck.error);
        }
        const existing = mockCart.items.find((i) => i.id === product.id);
        const combinedQty = (existing ? existing.quantity : 0) + qtyCheck.value;
        if (combinedQty > product.stock) {
          return errorEnvelope(409, 'OUT_OF_STOCK', `Only ${product.stock} left in stock.`);
        }
        mockCart = addCartItemState(mockCart, product, qtyCheck.value);
        return okEnvelope(serializeCart(mockCart));
      });
    },

    // 5. PATCH /api/v1/cart/items/:productId
    updateCartItem(productId, { quantity, currency } = {}) {
      return request('PATCH', `/cart/items/${encodeURIComponent(productId)}`, { quantity, currency }, () => {
        syncCurrency(currency);
        const existing = mockCart.items.find((i) => i.id === productId);
        if (!existing) {
          return errorEnvelope(404, 'NOT_FOUND', 'Item is not in your cart.');
        }
        const qtyCheck = sanitizeQuantity(quantity, existing.stock);
        if (!qtyCheck.valid) {
          const code = qtyCheck.error && qtyCheck.error.includes('stock') ? 'OUT_OF_STOCK' : 'INVALID_QUANTITY';
          const status = code === 'OUT_OF_STOCK' ? 409 : 400;
          return errorEnvelope(status, code, qtyCheck.error);
        }
        mockCart = updateCartItemQty(mockCart, productId, qtyCheck.value);
        return okEnvelope(serializeCart(mockCart));
      });
    },

    // 6. DELETE /api/v1/cart/items/:productId
    removeCartItem(productId, { currency } = {}) {
      return request('DELETE', `/cart/items/${encodeURIComponent(productId)}`, undefined, () => {
        syncCurrency(currency);
        const existing = mockCart.items.find((i) => i.id === productId);
        if (!existing) {
          return errorEnvelope(404, 'NOT_FOUND', 'Item is not in your cart.');
        }
        mockCart = removeCartItemState(mockCart, productId);
        return okEnvelope(serializeCart(mockCart));
      });
    },

    // 7. POST /api/v1/cart/promo
    applyPromo({ code, currency } = {}) {
      return request('POST', '/cart/promo', { code, currency }, () => {
        syncCurrency(currency);
        const raw = typeof code === 'string' ? stripInvisibleChars(code).trim() : '';
        if (!raw.length) {
          return errorEnvelope(400, 'EMPTY_PROMO', 'enter a code');
        }
        const check = sanitizePromoCode(code);
        if (!check.valid) {
          return errorEnvelope(422, 'INVALID_PROMO', 'invalid or expired code');
        }
        const res = applyCartPromo(mockCart, check.value, ACTIVE_PROMOS);
        if (!res.ok) {
          return errorEnvelope(422, 'INVALID_PROMO', res.error || 'invalid or expired code');
        }
        mockCart = res.state;
        return okEnvelope(serializeCart(mockCart));
      });
    },

    // 8. DELETE /api/v1/cart/promo
    removePromo({ currency } = {}) {
      return request('DELETE', '/cart/promo', undefined, () => {
        syncCurrency(currency);
        mockCart = removeCartPromo(mockCart);
        return okEnvelope(serializeCart(mockCart));
      });
    },

    // 9. POST /api/v1/newsletter/subscribe
    subscribeNewsletter({ email } = {}) {
      return request('POST', '/newsletter/subscribe', { email }, () => {
        const check = sanitizeEmail(email);
        if (!check.valid) {
          return errorEnvelope(400, 'INVALID_EMAIL', check.error);
        }
        if (mockSubscribers.has(check.value)) {
          return errorEnvelope(409, 'ALREADY_SUBSCRIBED', 'already subscribed');
        }
        mockSubscribers.add(check.value);
        return okEnvelope({ email: check.value, message: 'welcome 2 the club!' }, 201);
      });
    },

    // 10. GET /api/v1/playlist
    getPlaylist() {
      return request('GET', '/playlist', undefined, () =>
        okEnvelope({
          tracks: PLAYLIST_TRACKS.map((t) => ({
            ...t,
            audioUrl: `/assets/audio/${t.num}-${t.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.mp3`,
          })),
        })
      );
    },

    // 11. GET /api/v1/messages/latest
    getLatestMessage() {
      return request('GET', '/messages/latest', undefined, () =>
        okEnvelope({
          id: 'msg_y2k_drop',
          title: 'new message!',
          body: 'you have (1) new message',
          promoCode: 'Y2KBABE10',
          promoLabel: '10% off ur whole cart ♡',
        })
      );
    },

    // 12. POST /api/v1/checkout/session
    createCheckoutSession({ currency, shippingZone } = {}) {
      return request('POST', '/checkout/session', { currency, shippingZone }, () => {
        syncCurrency(currency);
        const summary = selectCartSummary(mockCart);
        if (!summary.itemCount) {
          return errorEnvelope(400, 'EMPTY_CART', 'Add something cute first!');
        }
        const resolvedZone = resolveShippingZone(shippingZone, summary.currency);
        const shippingCents = calculateShippingCents({
          subtotalCents: summary.subtotalCents,
          discountCents: summary.discountCents,
          currency: summary.currency,
          zoneId: resolvedZone.id,
        });
        const totals = computeCartTotals({
          items: summary.items,
          discountRate: summary.promo ? summary.promo.discountRate : 0,
          shippingCents,
          taxCents: 0,
        });
        const vat = calculateVatSnapshot(totals.totalCents, summary.currency);
        orderCounter += 1;
        const orderId = `ord_${orderCounter}`;
        const orderPayload = {
          orderId,
          status: 'pending',
          currency: summary.currency,
          shippingZone: resolvedZone.id,
          ...totals,
          ...vat,
          formattedSubtotal: formatMoney(totals.subtotalCents, summary.currency),
          formattedDiscount: formatMoney(totals.discountCents, summary.currency),
          formattedShipping: totals.shippingCents === 0 ? 'FREE' : formatMoney(totals.shippingCents, summary.currency),
          formattedTotal: formatMoney(totals.totalCents, summary.currency),
          itemCount: summary.itemCount,
        };
        mockOrders.set(orderId, orderPayload);
        mockCart = clearCart(mockCart);
        return okEnvelope(orderPayload, 201);
      });
    },

    // 13. POST /api/v1/analytics/events (consent-gated telemetry, IMP-06)
    trackAnalyticsEvent({ eventType, payload = {} } = {}) {
      return request('POST', '/analytics/events', { eventType, payload }, () =>
        okEnvelope({ recorded: true, eventType: String(eventType || 'page_view') }, 201)
      );
    },

    // 14. GET /api/v1/auth/csrf (double-submit CSRF bootstrap, IMP-04)
    async getCsrfToken() {
      const res = await request('GET', '/auth/csrf', undefined, () =>
        okEnvelope({ csrfToken: 'mock_csrf_token' })
      );
      if (res.ok && res.data?.csrfToken) {
        cachedCsrfToken = res.data.csrfToken;
      }
      return res;
    },

    // 15. Auth & Account Data Rights (IMP-01, IMP-05 & Soft Delete)
    register({ email, password, fullName } = {}) {
      return request('POST', '/auth/register', { email, password, fullName }, () => {
        const nameCheck = sanitizeFullName(fullName);
        if (!nameCheck.valid) return errorEnvelope(400, 'INVALID_NAME', nameCheck.error);
        const check = sanitizeEmail(email);
        if (!check.valid) return errorEnvelope(400, 'INVALID_EMAIL', check.error);
        const pwCheck = sanitizePassword(password, { isRegister: true });
        if (!pwCheck.valid) return errorEnvelope(400, pwCheck.code, pwCheck.error);
        if (mockAccounts.has(check.value)) {
          return errorEnvelope(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
        }
        const acct = {
          userId: `u_mock_${mockAccounts.size + 1}`,
          email: check.value,
          fullName: nameCheck.value,
          role: 'customer',
          password: pwCheck.value,
          deletedAt: null,
        };
        mockAccounts.set(check.value, acct);
        mockUser = { userId: acct.userId, email: acct.email, fullName: acct.fullName, role: acct.role };
        return okEnvelope({ user: mockUser }, 201);
      });
    },

    login({ email, password } = {}) {
      return request('POST', '/auth/login', { email, password }, () => {
        const check = sanitizeEmail(email);
        if (!check.valid) return errorEnvelope(400, 'INVALID_EMAIL', check.error);
        const pwCheck = sanitizePassword(password, { isRegister: false });
        if (!pwCheck.valid) return errorEnvelope(400, pwCheck.code, pwCheck.error);
        const acct = mockAccounts.get(check.value);
        if (!acct) {
          return errorEnvelope(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
        }
        if (acct.deletedAt) {
          return errorEnvelope(401, 'ACCOUNT_DEACTIVATED', 'This account has been deactivated.');
        }
        if (acct.password !== pwCheck.value) {
          return errorEnvelope(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
        }
        mockUser = { userId: acct.userId, email: acct.email, fullName: acct.fullName, role: acct.role };
        return okEnvelope({ user: mockUser });
      });
    },

    logout() {
      return request('POST', '/auth/logout', undefined, () => {
        mockUser = null;
        return okEnvelope({ loggedOut: true });
      });
    },

    getMe() {
      return request('GET', '/auth/me', undefined, () => {
        if (!mockUser) return errorEnvelope(401, 'UNAUTHORIZED', 'Authentication required.');
        return okEnvelope({ user: mockUser });
      });
    },

    exportMyData({ format = 'json' } = {}) {
      return request('GET', `/me/export?format=${encodeURIComponent(format)}`, undefined, () => {
        if (!mockUser) return errorEnvelope(401, 'UNAUTHORIZED', 'Authentication required.');
        return okEnvelope({
          user: mockUser,
          orders: [],
          sessionsCount: 1,
          exportedAt: new Date().toISOString(),
        });
      });
    },

    deleteMyAccount() {
      return request('DELETE', '/me', undefined, () => {
        if (!mockUser) return errorEnvelope(401, 'UNAUTHORIZED', 'Authentication required.');
        const deletedAt = new Date().toISOString();
        const userId = mockUser.userId;
        const acct = mockAccounts.get(mockUser.email);
        if (acct) {
          acct.deletedAt = deletedAt; // soft-delete only; record preserved
        }
        mockUser = null;
        return okEnvelope({ softDeleted: true, userId, deletedAt });
      });
    },

    // 16. Payments: M-PESA Daraja STK Push & Stripe Checkout Session (IMP-01 & IMP-02)
    initiateMpesaStkPush({ orderId, phoneE164, amountCents } = {}) {
      return request('POST', '/payments/mpesa/stk-push', { orderId, phoneE164, amountCents }, () => {
        const order = mockOrders.get(orderId);
        if (order && order.currency !== 'KES') {
          return errorEnvelope(400, 'INVALID_PAYMENT_CURRENCY', 'M-PESA STK Push is only available for KES orders.');
        }
        const phoneCheck = sanitizeKenyaPhone(phoneE164);
        if (!phoneCheck.valid) {
          return errorEnvelope(400, phoneCheck.code, phoneCheck.error);
        }
        if (order && amountCents !== order.totalCents) {
          return errorEnvelope(400, 'INCONSISTENT_LEDGER_STATE', 'Payment amount must match order total.');
        }
        return okEnvelope({
          paymentId: 'pay_mock_mpesa',
          orderId,
          checkoutRequestId: `ws_CO_mock_${Date.now().toString(36)}`,
          phone: phoneCheck.value,
          status: 'awaiting_stk',
          providerMode: 'stub',
        });
      });
    },

    createStripeSession({ orderId } = {}) {
      return request('POST', '/payments/stripe/session', { orderId }, () => {
        const paymentIntentId = `pi_mock_${Date.now().toString(36)}`;
        return okEnvelope(
          {
            paymentId: 'pay_mock_stripe',
            orderId,
            paymentIntentId,
            paymentStatus: 'authorized',
            sessionUrl: `https://checkout.stripe.test/pay/${paymentIntentId}`,
            providerMode: 'stub',
          },
          201
        );
      });
    },

    // 17. DB-Backed Blog (Option B — soft-delete only)
    getBlogPosts({ q, category, currency, includeDrafts } = {}) {
      const qs = buildQueryString({
        q,
        category,
        currency,
        includeDrafts: includeDrafts ? '1' : undefined,
      });
      return request('GET', `/blog${qs}`, undefined, () => {
        const cur = resolveCurrency(currency || mockCart.currency);
        const allowDrafts = Boolean(includeDrafts && mockUser?.role === 'admin');
        let items = mockBlogPosts.filter((p) => !p.deletedAt && (allowDrafts || p.isPublished));
        if (category && category !== 'all') {
          const cat = String(category).trim().toLowerCase();
          items = items.filter((p) => p.category.toLowerCase() === cat);
        }
        if (q) {
          const ql = String(q).trim().toLowerCase();
          items = items.filter(
            (p) =>
              p.title.toLowerCase().includes(ql) ||
              p.excerpt.toLowerCase().includes(ql) ||
              p.body.toLowerCase().includes(ql)
          );
        }
        items = [...items].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
        return okEnvelope({
          items: items.map((p) => serializeMockBlogPost(p, cur)),
          total: items.length,
        });
      });
    },

    getBlogPost(slug, { currency } = {}) {
      const qs = buildQueryString({ currency });
      return request('GET', `/blog/${encodeURIComponent(slug)}${qs}`, undefined, () => {
        const cur = resolveCurrency(currency || mockCart.currency);
        const post = mockBlogPosts.find(
          (p) => (p.slug === slug || p.postId === slug) && !p.deletedAt && (p.isPublished || mockUser?.role === 'admin')
        );
        if (!post) return errorEnvelope(404, 'NOT_FOUND', `Blog post "${slug}" not found.`);
        return okEnvelope(serializeMockBlogPost(post, cur));
      });
    },

    createBlogPost(payload = {}) {
      return request('POST', '/blog', payload, () => {
        if (!mockUser) return errorEnvelope(401, 'UNAUTHORIZED', 'Authentication required.');
        if (mockUser.role !== 'admin') return errorEnvelope(403, 'FORBIDDEN', 'Admin role required.');
        const title = String(payload.title || '').trim();
        const excerpt = String(payload.excerpt || '').trim();
        const bodyText = String(payload.body || '').trim();
        const slug = String(payload.slug || title)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 80);
        const category = String(payload.category || 'style').trim().toLowerCase();
        if (title.length < 3 || excerpt.length < 3 || bodyText.length < 10 || slug.length < 3) {
          return errorEnvelope(400, 'BAD_REQUEST', 'Title, excerpt, and body are required.');
        }
        if (!BLOG_CATEGORIES.includes(category)) {
          return errorEnvelope(400, 'BAD_REQUEST', 'Invalid blog category.');
        }
        if (mockBlogPosts.some((p) => p.slug === slug)) {
          return errorEnvelope(409, 'SLUG_EXISTS', 'A blog post with this slug already exists.');
        }
        const now = new Date().toISOString();
        const post = {
          postId: `post_mock_${mockBlogPosts.length + 1}`,
          slug,
          title,
          excerpt,
          body: bodyText,
          category,
          featuredProductIds: Array.isArray(payload.featuredProductIds) ? payload.featuredProductIds.slice(0, 6) : [],
          authorName: mockUser.fullName || 'dollhouse editorial',
          isPublished: payload.isPublished !== false,
          publishedAt: now,
          updatedAt: now,
          deletedAt: null,
        };
        mockBlogPosts.unshift(post);
        return okEnvelope(serializeMockBlogPost(post, payload.currency), 201);
      });
    },

    updateBlogPost(slug, payload = {}) {
      return request('PATCH', `/blog/${encodeURIComponent(slug)}`, payload, () => {
        if (!mockUser) return errorEnvelope(401, 'UNAUTHORIZED', 'Authentication required.');
        if (mockUser.role !== 'admin') return errorEnvelope(403, 'FORBIDDEN', 'Admin role required.');
        const post = mockBlogPosts.find((p) => (p.slug === slug || p.postId === slug) && !p.deletedAt);
        if (!post) return errorEnvelope(404, 'NOT_FOUND', `Blog post "${slug}" not found.`);
        if (payload.title !== undefined) post.title = String(payload.title).trim();
        if (payload.excerpt !== undefined) post.excerpt = String(payload.excerpt).trim();
        if (payload.body !== undefined) post.body = String(payload.body).trim();
        if (payload.category !== undefined) post.category = String(payload.category).trim().toLowerCase();
        if (Array.isArray(payload.featuredProductIds)) post.featuredProductIds = payload.featuredProductIds.slice(0, 6);
        if (payload.isPublished !== undefined) post.isPublished = Boolean(payload.isPublished);
        post.updatedAt = new Date().toISOString();
        return okEnvelope(serializeMockBlogPost(post, payload.currency));
      });
    },

    deleteBlogPost(slug) {
      return request('DELETE', `/blog/${encodeURIComponent(slug)}`, undefined, () => {
        if (!mockUser) return errorEnvelope(401, 'UNAUTHORIZED', 'Authentication required.');
        if (mockUser.role !== 'admin') return errorEnvelope(403, 'FORBIDDEN', 'Admin role required.');
        const post = mockBlogPosts.find((p) => (p.slug === slug || p.postId === slug) && !p.deletedAt);
        if (!post) return errorEnvelope(404, 'NOT_FOUND', `Blog post "${slug}" not found.`);
        const deletedAt = new Date().toISOString();
        post.deletedAt = deletedAt;
        post.isPublished = false;
        post.updatedAt = deletedAt;
        return okEnvelope({ softDeleted: true, postId: post.postId, slug: post.slug, deletedAt });
      });
    },
  };
}

export const apiClient = createApiClient();
