import { describe, it, expect } from 'vitest';
import {
  stripInvisibleChars,
  sanitizeSearchQuery,
  sanitizePromoCode,
  sanitizeEmail,
  sanitizeQuantity,
  validatePriceCents,
  normalizeTrackIndex,
} from '../../src/utils/sanitize.js';
import {
  calculateDiscountCents,
  computeCartTotals,
  formatMoney,
} from '../../src/utils/currency.js';

describe('T4 — Input & Output Domain Specification (EP, BVA & XSS)', () => {
  describe('Search query (q)', () => {
    it('accepts "", 1 char, and 100 chars; rejects > 100 chars', () => {
      expect(sanitizeSearchQuery('')).toEqual({ valid: true, value: '' });
      expect(sanitizeSearchQuery('a')).toEqual({ valid: true, value: 'a' });
      expect(sanitizeSearchQuery('x'.repeat(100))).toEqual({ valid: true, value: 'x'.repeat(100) });
      expect(sanitizeSearchQuery('x'.repeat(101)).valid).toBe(false);
    });

    it('strips ASCII control chars, trims, and collapses internal spaces', () => {
      expect(sanitizeSearchQuery('  starlet\u0000   bag\t\n ')).toEqual({ valid: true, value: 'starlet bag' });
    });

    it('keeps XSS payloads as inert plain text strings', () => {
      const payload = '<script>alert(1)</script>';
      const res = sanitizeSearchQuery(payload);
      expect(res.valid).toBe(true);
      expect(res.value).toBe(payload);
    });
  });

  describe('Promo code (code)', () => {
    it('enforces BVA length bounds (4..20 chars) and alphanumeric format', () => {
      expect(sanitizePromoCode('ABC').valid).toBe(false); // 3 chars
      expect(sanitizePromoCode('ABCD')).toEqual({ valid: true, value: 'ABCD' }); // 4 chars
      expect(sanitizePromoCode('A'.repeat(20)).valid).toBe(true); // 20 chars
      expect(sanitizePromoCode('A'.repeat(21)).valid).toBe(false); // 21 chars
      expect(sanitizePromoCode('<script>alert(1)</script>').valid).toBe(false);
      expect(sanitizePromoCode('   ').valid).toBe(false);
    });

    it('strips zero-width/non-breaking spaces and normalizes to uppercase', () => {
      expect(stripInvisibleChars('y2k\u200B\u00A0\u200Cbabe10')).toBe('y2kbabe10');
      expect(sanitizePromoCode('  y2k\u200Bbabe10\u200C ')).toEqual({ valid: true, value: 'Y2KBABE10' });
    });
  });

  describe('Newsletter email (email)', () => {
    it('enforces BVA length bounds (6..254 chars) and RFC structure', () => {
      expect(sanitizeEmail('a@b.co')).toEqual({ valid: true, value: 'a@b.co' }); // 6 chars
      expect(`${'a'.repeat(248)}@b.co`.length).toBe(253);
      expect(`${'a'.repeat(249)}@b.co`.length).toBe(254);
      expect(`${'a'.repeat(250)}@b.co`.length).toBe(255);
      expect(sanitizeEmail(`${'a'.repeat(248)}@b.co`).valid).toBe(true); // 253
      expect(sanitizeEmail(`${'a'.repeat(249)}@b.co`).valid).toBe(true); // 254
      expect(sanitizeEmail(`${'a'.repeat(250)}@b.co`).valid).toBe(false); // 255
    });

    it('rejects malformed emails and strips zero-width characters', () => {
      expect(sanitizeEmail('')).toMatchObject({ valid: false });
      expect(sanitizeEmail('missing-at.com')).toMatchObject({ valid: false });
      expect(sanitizeEmail('a@@b.co')).toMatchObject({ valid: false });
      expect(sanitizeEmail('a@domain')).toMatchObject({ valid: false });
      expect(sanitizeEmail('a b@c.co')).toMatchObject({ valid: false });
      expect(sanitizeEmail('  Babe\u200B@Doll.CO  ')).toEqual({ valid: true, value: 'babe@doll.co' });
    });
  });

  describe('Cart quantity (quantity)', () => {
    it('handles BVA 0 (remove), 1, 99, 100, and rejects invalid types', () => {
      expect(sanitizeQuantity(0, 10)).toEqual({ valid: true, value: 0, remove: true });
      expect(sanitizeQuantity(1, 10)).toEqual({ valid: true, value: 1, remove: false });
      expect(sanitizeQuantity(99, 99)).toEqual({ valid: true, value: 99, remove: false });
      expect(sanitizeQuantity(100, 150).valid).toBe(false);
      expect(sanitizeQuantity(5, 3).valid).toBe(false);
      expect(sanitizeQuantity(-1, 10).valid).toBe(false);
      expect(sanitizeQuantity(1.5, 10).valid).toBe(false);
      expect(sanitizeQuantity(Number.NaN, 10).valid).toBe(false);
      expect(sanitizeQuantity(null, 10).valid).toBe(false);
      expect(sanitizeQuantity('two', 10).valid).toBe(false);
    });
  });

  describe('Product price (priceCents)', () => {
    it('enforces strict integer bounds 100..9999900', () => {
      expect(validatePriceCents(100)).toBe(true);
      expect(validatePriceCents(9999900)).toBe(true);
      expect(validatePriceCents(0)).toBe(false);
      expect(validatePriceCents(-100)).toBe(false);
      expect(validatePriceCents(3600.5)).toBe(false);
      expect(validatePriceCents('3600')).toBe(false);
    });
  });

  describe('Playlist track index (trackIndex)', () => {
    it('wraps cyclically and falls back to 0 on NaN/float/invalid', () => {
      expect(normalizeTrackIndex(0, 8)).toBe(0);
      expect(normalizeTrackIndex(7, 8)).toBe(7);
      expect(normalizeTrackIndex(-1, 8)).toBe(7);
      expect(normalizeTrackIndex(8, 8)).toBe(0);
      expect(normalizeTrackIndex(Number.NaN, 8)).toBe(0);
      expect(normalizeTrackIndex(1.5, 8)).toBe(0);
      expect(normalizeTrackIndex('3', 8)).toBe(0);
    });
  });

  describe('Integer-cent currency rounding invariant', () => {
    it('computes USD $36 + $24 + $68 with 10% off = $115.20 with zero float drift', () => {
      const totals = computeCartTotals({
        items: [
          { unitPriceCents: 3600, quantity: 1 },
          { unitPriceCents: 2400, quantity: 1 },
          { unitPriceCents: 6800, quantity: 1 },
        ],
        discountRate: 0.1,
      });
      expect(totals).toEqual({
        subtotalCents: 12800,
        discountCents: 1280,
        shippingCents: 0,
        taxCents: 0,
        totalCents: 11520,
      });
      expect(formatMoney(totals.totalCents, 'USD')).toBe('$115.20');
    });

    it('computes KES 180000 + 85000 + 380000 with 10% off = KSh 5,805', () => {
      const totals = computeCartTotals({
        items: [
          { unitPriceCents: 180000, quantity: 1 },
          { unitPriceCents: 85000, quantity: 1 },
          { unitPriceCents: 380000, quantity: 1 },
        ],
        discountRate: 0.1,
      });
      expect(totals.subtotalCents).toBe(645000);
      expect(totals.discountCents).toBe(64500);
      expect(totals.totalCents).toBe(580500);
      expect(formatMoney(totals.totalCents, 'KES')).toBe('KSh 5,805');
    });

    it('maintains subtotalCents - discountCents + shippingCents + taxCents === totalCents on odd cents', () => {
      for (const subtotal of [1001, 333, 9999, 105]) {
        const discount = calculateDiscountCents(subtotal, 0.1);
        const totals = computeCartTotals({
          items: [{ unitPriceCents: subtotal, quantity: 1 }],
          discountRate: 0.1,
          shippingCents: 500,
          taxCents: 160,
        });
        expect(totals.discountCents).toBe(discount);
        expect(totals.subtotalCents - totals.discountCents + totals.shippingCents + totals.taxCents).toBe(totals.totalCents);
      }
    });
  });
});
