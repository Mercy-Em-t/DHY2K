import { describe, it, expect } from 'vitest';
import { SEED_CATALOG, ACTIVE_PROMOS } from '../../src/data/catalog.js';
import {
  createCartState,
  addCartItem,
  updateCartItemQty,
  removeCartItem,
  applyCartPromo,
  removeCartPromo,
  setCartCurrency,
  selectCartSummary,
} from '../../src/state/cart.js';
import { formatMoney, isFreeShippingEligible } from '../../src/utils/currency.js';

const starletBag = SEED_CATALOG.find((p) => p.sku === 'BAG-001');
const angelNecklace = SEED_CATALOG.find((p) => p.sku === 'ACC-001');
const bubbleBoots = SEED_CATALOG.find((p) => p.sku === 'FTW-001');

describe('T1 — Shopping Cart & Promo Code (TC-01 to TC-05) + Dual Currency', () => {
  it('loads all 12 SKUs from Phase 3 Seed Catalog with integer KES & USD cents', () => {
    expect(SEED_CATALOG).toHaveLength(12);
    for (const p of SEED_CATALOG) {
      expect(Number.isInteger(p.priceCentsKes)).toBe(true);
      expect(Number.isInteger(p.priceCentsUsd)).toBe(true);
      expect(p.priceCentsKes).toBeGreaterThanOrEqual(100);
      expect(p.priceCentsUsd).toBeGreaterThanOrEqual(100);
    }
    expect(starletBag.priceCentsKes).toBe(180000);
    expect(starletBag.priceCentsUsd).toBe(3600);
    expect(ACTIVE_PROMOS.Y2KBABE10.discountRate).toBe(0.1);
  });

  it('TC-01: adds single product with default KES currency and switches to USD cleanly', () => {
    const cart = addCartItem(createCartState(), starletBag);
    const kesSummary = selectCartSummary(cart);
    expect(kesSummary.currency).toBe('KES');
    expect(kesSummary.itemCount).toBe(1);
    expect(kesSummary.subtotalCents).toBe(180000);
    expect(kesSummary.formattedSubtotal).toBe('KSh 1,800');
    expect(kesSummary.items[0].unitPriceCents).toBe(180000);

    const usdCart = setCartCurrency(cart, 'USD');
    const usdSummary = selectCartSummary(usdCart);
    expect(usdSummary.currency).toBe('USD');
    expect(usdSummary.subtotalCents).toBe(3600);
    expect(usdSummary.formattedSubtotal).toBe('$36.00');
  });

  it('TC-02: aggregates duplicate items without floating-point drift', () => {
    let cart = createCartState('USD');
    cart = addCartItem(cart, starletBag);
    cart = addCartItem(cart, starletBag);
    cart = addCartItem(cart, angelNecklace);
    const summary = selectCartSummary(cart);
    expect(summary.itemCount).toBe(3);
    expect(summary.items).toHaveLength(2);
    expect(summary.items.find((i) => i.sku === 'BAG-001').quantity).toBe(2);
    expect(summary.subtotalCents).toBe(9600); // 2*3600 + 2400
    expect(summary.subtotalCents - summary.discountCents + summary.shippingCents + summary.taxCents).toBe(summary.totalCents);
  });

  it('TC-03: removes item / decrements to 0 and returns empty state totals', () => {
    let cart = addCartItem(createCartState('KES'), starletBag);
    cart = updateCartItemQty(cart, starletBag.id, 0);
    let summary = selectCartSummary(cart);
    expect(summary.itemCount).toBe(0);
    expect(summary.items).toEqual([]);
    expect(summary.subtotalCents).toBe(0);
    expect(formatMoney(summary.subtotalCents, 'KES')).toBe('KSh 0');

    cart = addCartItem(cart, bubbleBoots);
    cart = removeCartItem(cart, bubbleBoots.id);
    summary = selectCartSummary(cart);
    expect(summary.itemCount).toBe(0);
    expect(summary.totalCents).toBe(0);
  });

  it('TC-04: applies Y2KBABE10 case-insensitively with trimmed/zero-width normalization', () => {
    let cart = createCartState('USD');
    cart = addCartItem(cart, starletBag);
    cart = addCartItem(cart, angelNecklace);
    cart = addCartItem(cart, bubbleBoots);

    const res = applyCartPromo(cart, '  y2k\u200Bbabe10  ');
    expect(res.ok).toBe(true);
    const summary = selectCartSummary(res.state);
    expect(summary.promo.code).toBe('Y2KBABE10');
    expect(summary.subtotalCents).toBe(12800);
    expect(summary.discountCents).toBe(1280);
    expect(summary.totalCents).toBe(11520);
    expect(summary.formattedTotal).toBe('$115.20');

    const cleared = selectCartSummary(removeCartPromo(res.state));
    expect(cleared.promo).toBeNull();
    expect(cleared.discountCents).toBe(0);
    expect(cleared.totalCents).toBe(12800);
  });

  it('TC-05: rejects blank, invalid, or XSS promo strings without altering cart contents', () => {
    let cart = addCartItem(createCartState('KES'), starletBag);
    for (const bad of ['', '   ', 'EXPIRED99', '<script>alert(1)</script>']) {
      const res = applyCartPromo(cart, bad);
      expect(res.ok).toBe(false);
      const summary = selectCartSummary(res.state);
      expect(summary.itemCount).toBe(1);
      expect(summary.discountCents).toBe(0);
      expect(summary.subtotalCents).toBe(180000);
    }
  });

  it('checks dual-currency free shipping thresholds (KES 250000 / USD 5000)', () => {
    expect(isFreeShippingEligible(249999, 'KES')).toBe(false);
    expect(isFreeShippingEligible(250000, 'KES')).toBe(true);
    expect(isFreeShippingEligible(4999, 'USD')).toBe(false);
    expect(isFreeShippingEligible(5000, 'USD')).toBe(true);
  });
});
