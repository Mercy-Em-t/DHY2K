export const CURRENCY_CONFIG = Object.freeze({
  KES: Object.freeze({
    code: 'KES',
    symbol: 'KSh',
    freeShippingThresholdCents: 250000,
    freeShippingLabel: 'KSh 2,500',
  }),
  USD: Object.freeze({
    code: 'USD',
    symbol: '$',
    freeShippingThresholdCents: 5000,
    freeShippingLabel: '$50',
  }),
});

export const DEFAULT_CURRENCY = 'KES';

export function resolveCurrency(currency) {
  return currency === 'USD' ? 'USD' : 'KES';
}

export function getProductPriceCents(product, currency = DEFAULT_CURRENCY) {
  const code = resolveCurrency(currency);
  const value = code === 'USD' ? product.priceCentsUsd : product.priceCentsKes;
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`CURRENCY_INVARIANT_VIOLATION: invalid ${code} priceCents for ${product?.sku || 'unknown'}`);
  }
  return value;
}

export function calculateDiscountCents(subtotalCents, discountRate = 0) {
  if (!Number.isInteger(subtotalCents) || subtotalCents < 0) {
    throw new RangeError('CURRENCY_INVARIANT_VIOLATION: subtotalCents must be a non-negative integer');
  }
  if (!discountRate || discountRate <= 0) return 0;
  const clampedRate = Math.min(discountRate, 1);
  return Math.round(subtotalCents * clampedRate);
}

export function computeCartTotals({
  items = [],
  discountRate = 0,
  shippingCents = 0,
  taxCents = 0,
} = {}) {
  let subtotalCents = 0;
  for (const item of items) {
    const unit = item.unitPriceCents;
    const qty = item.quantity;
    if (!Number.isInteger(unit) || unit < 0 || !Number.isInteger(qty) || qty < 0) {
      throw new RangeError('CURRENCY_INVARIANT_VIOLATION: line item unitPriceCents and quantity must be non-negative integers');
    }
    subtotalCents += unit * qty;
  }

  if (!Number.isInteger(shippingCents) || shippingCents < 0) {
    throw new RangeError('CURRENCY_INVARIANT_VIOLATION: shippingCents must be a non-negative integer');
  }
  if (!Number.isInteger(taxCents) || taxCents < 0) {
    throw new RangeError('CURRENCY_INVARIANT_VIOLATION: taxCents must be a non-negative integer');
  }

  const discountCents = calculateDiscountCents(subtotalCents, discountRate);
  const totalCents = subtotalCents - discountCents + shippingCents + taxCents;

  if (subtotalCents - discountCents + shippingCents + taxCents !== totalCents) {
    throw new Error('CURRENCY_INVARIANT_VIOLATION: balance equation mismatch');
  }

  return {
    subtotalCents,
    discountCents,
    shippingCents,
    taxCents,
    totalCents,
  };
}

export function formatMoney(cents, currency = DEFAULT_CURRENCY) {
  if (!Number.isInteger(cents)) {
    throw new RangeError('CURRENCY_INVARIANT_VIOLATION: formatMoney requires integer cents');
  }
  const code = resolveCurrency(currency);
  const negative = cents < 0;
  const absCents = Math.abs(cents);
  const major = Math.floor(absCents / 100);
  const minor = absCents % 100;
  const formattedMajor = major.toLocaleString('en-US');

  if (code === 'KES') {
    const minorPart = minor > 0 ? `.${String(minor).padStart(2, '0')}` : '';
    return `${negative ? '-' : ''}KSh ${formattedMajor}${minorPart}`;
  }
  return `${negative ? '-' : ''}$${formattedMajor}.${String(minor).padStart(2, '0')}`;
}

export function isFreeShippingEligible(subtotalCents, currency = DEFAULT_CURRENCY) {
  const code = resolveCurrency(currency);
  return subtotalCents >= CURRENCY_CONFIG[code].freeShippingThresholdCents;
}
