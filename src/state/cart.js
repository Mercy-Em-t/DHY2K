import { ACTIVE_PROMOS } from '../data/catalog.js';
import {
  DEFAULT_CURRENCY,
  resolveCurrency,
  getProductPriceCents,
  computeCartTotals,
  formatMoney,
  isFreeShippingEligible,
} from '../utils/currency.js';
import { sanitizePromoCode, sanitizeQuantity } from '../utils/sanitize.js';

export function createCartState(currency = DEFAULT_CURRENCY) {
  return {
    currency: resolveCurrency(currency),
    items: [],
    promo: null,
  };
}

export function addCartItem(state, product, qty = 1) {
  if (!product || !product.id) return state;
  const existing = state.items.find((i) => i.id === product.id);
  const nextQty = (existing ? existing.quantity : 0) + qty;
  const check = sanitizeQuantity(nextQty, product.stock);
  if (!check.valid || check.remove) return state;

  const items = existing
    ? state.items.map((i) => (i.id === product.id ? { ...i, quantity: check.value } : i))
    : [
        ...state.items,
        {
          id: product.id,
          sku: product.sku,
          name: product.shortName || product.name,
          fullName: product.name,
          emoji: product.emoji || '🛍️',
          stock: product.stock,
          priceCentsKes: product.priceCentsKes,
          priceCentsUsd: product.priceCentsUsd,
          quantity: check.value,
        },
      ];

  const next = { ...state, items };
  selectCartSummary(next); // enforce currency invariant on every mutation
  return next;
}

export function updateCartItemQty(state, productId, quantity) {
  const existing = state.items.find((i) => i.id === productId);
  if (!existing) return state;
  const check = sanitizeQuantity(quantity, existing.stock);
  if (!check.valid) return state;
  if (check.remove) {
    return removeCartItem(state, productId);
  }
  const next = {
    ...state,
    items: state.items.map((i) => (i.id === productId ? { ...i, quantity: check.value } : i)),
  };
  selectCartSummary(next);
  return next;
}

export function removeCartItem(state, productId) {
  const next = {
    ...state,
    items: state.items.filter((i) => i.id !== productId),
  };
  selectCartSummary(next);
  return next;
}

export function applyCartPromo(state, rawCode, promoRegistry = ACTIVE_PROMOS) {
  const check = sanitizePromoCode(rawCode);
  if (!check.valid) {
    return { ok: false, state, error: check.error };
  }
  const record = promoRegistry[check.value];
  if (!record || !record.active) {
    return { ok: false, state, error: 'invalid or expired code' };
  }
  const next = {
    ...state,
    promo: {
      code: record.code,
      discountRate: record.discountRate,
      label: record.label,
    },
  };
  selectCartSummary(next);
  return { ok: true, state: next, promo: next.promo };
}

export function removeCartPromo(state) {
  return { ...state, promo: null };
}

export function clearCart(state) {
  return { ...state, items: [], promo: null };
}

export function setCartCurrency(state, currency) {
  const next = { ...state, currency: resolveCurrency(currency) };
  selectCartSummary(next);
  return next;
}

export function selectCartSummary(state) {
  const currency = resolveCurrency(state.currency);
  const pricedItems = state.items.map((item) => {
    const unitPriceCents = getProductPriceCents(item, currency);
    const lineTotalCents = unitPriceCents * item.quantity;
    return {
      ...item,
      unitPriceCents,
      lineTotalCents,
      formattedUnitPrice: formatMoney(unitPriceCents, currency),
      formattedLineTotal: formatMoney(lineTotalCents, currency),
    };
  });

  const itemCount = pricedItems.reduce((acc, item) => acc + item.quantity, 0);
  const discountRate = state.promo ? state.promo.discountRate : 0;
  const totals = computeCartTotals({
    items: pricedItems,
    discountRate,
    shippingCents: 0,
    taxCents: 0,
  });

  return {
    currency,
    items: pricedItems,
    itemCount,
    promo: state.promo,
    ...totals,
    freeShippingEligible: isFreeShippingEligible(totals.subtotalCents, currency),
    formattedSubtotal: formatMoney(totals.subtotalCents, currency),
    formattedDiscount: formatMoney(-totals.discountCents, currency),
    formattedTotal: formatMoney(totals.totalCents, currency),
  };
}
