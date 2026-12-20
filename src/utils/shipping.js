import { CURRENCY_CONFIG, resolveCurrency } from './currency.js';

export const SHIPPING_ZONES = Object.freeze({
  ZONE_NRB_STD: Object.freeze({
    id: 'ZONE_NRB_STD',
    label: 'Nairobi Outskirts / Metros (KSh 250)',
    currency: 'KES',
    baseRateCents: 25000,
    freeEligible: true,
  }),
  ZONE_NRB_SAME_DAY: Object.freeze({
    id: 'ZONE_NRB_SAME_DAY',
    label: 'Nairobi Core Same-Day (KSh 400)',
    currency: 'KES',
    baseRateCents: 40000,
    freeEligible: true,
  }),
  ZONE_KE_REGIONAL: Object.freeze({
    id: 'ZONE_KE_REGIONAL',
    label: 'Rest of Kenya Regional (KSh 450)',
    currency: 'KES',
    baseRateCents: 45000,
    freeEligible: true,
  }),
  ZONE_INTL_STD: Object.freeze({
    id: 'ZONE_INTL_STD',
    label: 'International Standard ($25.00)',
    currency: 'USD',
    baseRateCents: 2500,
    freeEligible: true,
  }),
  ZONE_INTL_EXP: Object.freeze({
    id: 'ZONE_INTL_EXP',
    label: 'International Express DHL ($45.00)',
    currency: 'USD',
    baseRateCents: 4500,
    freeEligible: false,
  }),
});

export function getShippingZonesForCurrency(currency = 'KES') {
  const code = resolveCurrency(currency);
  return Object.values(SHIPPING_ZONES).filter((zone) => zone.currency === code);
}

export function resolveShippingZone(zoneId, currency = 'KES') {
  const code = resolveCurrency(currency);
  const candidate = zoneId ? SHIPPING_ZONES[zoneId] : null;
  if (candidate && candidate.currency === code) {
    return candidate;
  }
  return code === 'USD' ? SHIPPING_ZONES.ZONE_INTL_STD : SHIPPING_ZONES.ZONE_NRB_STD;
}

export function calculateShippingCents({ subtotalCents, discountCents = 0, currency = 'KES', zoneId = null }) {
  const code = resolveCurrency(currency);
  const netCents = Math.max(0, subtotalCents - discountCents);
  const zone = resolveShippingZone(zoneId, code);
  const threshold = CURRENCY_CONFIG[code].freeShippingThresholdCents;

  if (zone.freeEligible && netCents >= threshold) {
    return 0;
  }
  return zone.baseRateCents;
}

// Doc 08 §4.3: 16% inclusive VAT for domestic Kenya (KES), 0% zero-rated for USD export
export function calculateVatSnapshot(totalCents, currency = 'KES') {
  const code = resolveCurrency(currency);
  if (code === 'USD') {
    return { taxRateBps: 0, vatIncludedCents: 0 };
  }
  const taxRateBps = 1600;
  const vatIncludedCents = totalCents - Math.round(totalCents / (1 + taxRateBps / 10000));
  return { taxRateBps, vatIncludedCents };
}
